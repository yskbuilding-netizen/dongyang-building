import 'server-only';
import { headers } from 'next/headers';
import { z } from 'zod';
import { one, withAnon } from './db';
import { phoneHash, sha256, verifyFormIssue } from './crypto';
import { logError } from './log';
import { classifyUA } from './ua';
import { processNotifications } from './notify';

export type InquiryState =
  | { ok: true; number: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string>; values?: Record<string, string> }
  | null;

const touch = z.object({
  source: z.string().max(60), medium: z.string().max(60), campaign: z.string().max(60).optional(),
  content: z.string().max(60).optional(), qr: z.string().max(20).optional(), landing: z.string().max(200).optional(),
  referrer_host: z.string().max(100).optional(), at: z.string().max(40).optional(),
}).transform((t) => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, typeof v === 'string' ? v.replace(/[^A-Za-z0-9_\-./:]/g, '').slice(0, 60) : v])));

const opt = (max: number) => z.string().trim().max(max, `${max}자 이내로 입력해 주세요`).optional().transform((v) => v || undefined);

const schema = z.object({
  idempotency_key: z.uuid(),
  kind: z.enum(['listing', 'building', 'general', 'visit_request']),
  building_id: z.string().regex(/^BSN-\d+$/).optional().or(z.literal('')),
  listing_id: z.string().regex(/^L-\d+$/).optional().or(z.literal('')),
  contact_phone: z.string().trim().max(20).optional().transform((v) => v || undefined)
    .refine((v) => !v || /^0\d{1,2}-?\d{3,4}-?\d{4}$/.test(v.replace(/\s/g, '')), '전화번호 형식을 확인해 주세요 (예: 010-1234-5678)'),
  contact_email: z.string().trim().max(254).optional().transform((v) => v || undefined)
    .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), '이메일 형식을 확인해 주세요'),
  contact_name: opt(40), desired_use: opt(100), desired_area: opt(50), desired_move_in: opt(50),
  message: opt(2000), visit_preference: opt(200),
  consent_required: z.literal('on', { error: '개인정보 수집·이용(상담 처리)에 동의해야 접수할 수 있습니다' }),
  consent_version: z.string().max(40),
  marketing_consent: z.literal('on').optional(),
  form_issued: z.string().max(80),
  website: z.string().max(0).optional().or(z.literal('')), // 허니팟
  first_touch: z.string().max(1000).optional(),
  last_touch: z.string().max(1000).optional(),
}).refine((d) => d.contact_phone || d.contact_email, { message: '전화번호 또는 이메일 중 하나는 입력해 주세요', path: ['contact_phone'] });

const DB_ERRORS: Record<string, string> = {
  consent_version_mismatch: '개인정보 안내가 갱신되었습니다. 페이지를 새로고침한 뒤 다시 접수해 주세요.',
  listing_not_available: '이 공간은 현재 모집 중이 아닙니다. 건물 문의 또는 일반 상담으로 접수해 주세요.',
  listing_not_accepting: '이 공간은 현재 협의 중이라 추가 문의를 받지 않습니다.',
  building_not_available: '이 건물은 현재 임대 안내를 하지 않습니다.',
  contact_required: '전화번호 또는 이메일 중 하나는 입력해 주세요.',
};

function parseTouch(s: string | undefined) {
  if (!s) return null;
  try { const r = touch.safeParse(JSON.parse(s)); return r.success ? r.data : null; } catch { return null; }
}

/**
 * 접수 순서: 입력 검증 → 빈도 제한·스팸 확인 → DB 저장(+담당자 배정+알림 아웃박스, 단일 트랜잭션) → 커밋 성공 시에만 접수번호 반환 → 알림 발송 시도
 */
export async function submitInquiryForm(fd: FormData): Promise<InquiryState> {
  const r = await submitInner(fd);
  if (r && !r.ok) {
    // React 폼 액션은 제출 후 입력값을 초기화하므로, 오류 시 사용자가 입력한 값을 같은 브라우저로 돌려준다
    const keep = ['contact_phone', 'contact_email', 'contact_name', 'desired_use', 'desired_area', 'desired_move_in', 'message', 'visit_preference'];
    r.values = Object.fromEntries(keep.map((k) => [k, String(fd.get(k) ?? '').slice(0, 2000)]));
  }
  return r;
}

async function submitInner(fd: FormData): Promise<InquiryState> {
  const raw = Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string')) as Record<string, string>;
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const i of parsed.error.issues) fieldErrors[String(i.path[0] ?? 'form')] ??= i.message;
    return { ok: false, error: '입력 내용을 확인해 주세요.', fieldErrors };
  }
  const d = parsed.data;
  if (d.website) return { ok: false, error: '접수할 수 없습니다.' };
  const issued = verifyFormIssue(d.form_issued);
  const age = issued ? Date.now() - issued : -1;
  if (!issued || age < 2500 || age > 48 * 3600_000) {
    return { ok: false, error: '페이지를 새로고침한 뒤 다시 시도해 주세요.' };
  }

  const h = await headers();
  const ip = (h.get('x-forwarded-for') ?? '').split(',')[0].trim() || h.get('x-real-ip') || 'unknown';
  const ipKey = sha256(`inq:${ip}`).slice(0, 32);
  try {
    const ok = await withAnon(async (c) => {
      const a = await one<{ ok: boolean }>(c, 'select bsn.rate_limit_hit($1, 5, 600) as ok', [`inq10m:${ipKey}`]);
      const b = await one<{ ok: boolean }>(c, 'select bsn.rate_limit_hit($1, 30, 86400) as ok', [`inq1d:${ipKey}`]);
      return a!.ok && b!.ok;
    });
    if (!ok) return { ok: false, error: '짧은 시간에 접수가 많아 잠시 제한되었습니다. 전화로 문의해 주세요.' };
  } catch (e) {
    logError('inquiry.rate', e);
    return { ok: false, error: '일시적인 오류로 접수하지 못했습니다. 전화로 문의해 주세요.' };
  }

  const firstTouch = parseTouch(d.first_touch) ?? { source: '(unknown)', medium: '(unknown)' };
  const lastTouch = parseTouch(d.last_touch);
  const payload = {
    idempotency_key: d.idempotency_key, kind: d.kind, building_id: d.building_id || null, listing_id: d.listing_id || null,
    contact_phone: d.contact_phone?.replace(/\s/g, ''), contact_email: d.contact_email?.toLowerCase(), contact_name: d.contact_name,
    contact_phone_hash: d.contact_phone ? phoneHash(d.contact_phone) : null,
    desired_use: d.desired_use, desired_area: d.desired_area, desired_move_in: d.desired_move_in, message: d.message,
    visit_preference: d.kind === 'visit_request' ? d.visit_preference : undefined,
    consent_version: d.consent_version, marketing_consent: d.marketing_consent === 'on',
    first_touch: firstTouch, last_touch: lastTouch, landing_path: (firstTouch as { landing?: string }).landing ?? null,
    qr_code: (lastTouch as { qr?: string } | null)?.qr ?? (firstTouch as { qr?: string }).qr ?? null,
  };

  let number: string;
  let replayed = false;
  try {
    const r = await withAnon((c) => one<{ inquiry_number: string; replayed: boolean }>(c, 'select * from bsn.submit_inquiry($1)', [payload]));
    if (!r?.inquiry_number) throw new Error('no inquiry number returned');
    number = r.inquiry_number;
    replayed = r.replayed;
  } catch (e) {
    const err = e as { code?: string; message?: string };
    if (err.code === 'P0002' && err.message && DB_ERRORS[err.message]) return { ok: false, error: DB_ERRORS[err.message] };
    logError('inquiry.save', e);
    return { ok: false, error: '저장 중 오류가 발생해 접수되지 않았습니다. 다시 시도하거나 전화로 문의해 주세요.' };
  }

  if (!replayed) {
    const ua = classifyUA(h.get('user-agent'));
    await withAnon((c) => c.query(
      `insert into bsn.page_events (kind, path, building_id, listing_id, is_bot, utm_source, utm_medium, utm_campaign, utm_content)
       values ('inquiry_submitted', null, $1, $2, $3, $4, $5, $6, $7)`,
      [payload.building_id, payload.listing_id, ua.isBot, lastTouch?.source ?? firstTouch.source, lastTouch?.medium ?? firstTouch.medium,
       (lastTouch ?? firstTouch).campaign ?? null, (lastTouch ?? firstTouch).content ?? null])).catch((e) => logError('inquiry.event', e));
    // 알림 발송 실패는 접수 결과에 영향을 주지 않는다 (아웃박스에 남아 재시도)
    await processNotifications(5).catch((e) => logError('inquiry.notify', e));
  }
  return { ok: true, number };
}
