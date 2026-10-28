import { NextResponse, type NextRequest } from 'next/server';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { readSession, staffDb } from '@/lib/auth';
import { businessError } from '@/lib/db';
import { storage } from '@/lib/storage';
import { flashUrl } from '@/lib/admin';
import { env } from '@/lib/env';
import { logError } from '@/lib/log';

export const runtime = 'nodejs';
const MAX = 20 * 1024 * 1024;

function sniff(b: Buffer): { mime: string; ext: string } | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (b.subarray(0, 4).toString('hex') === '89504e47') return { mime: 'image/png', ext: 'png' };
  if (b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  if (b.subarray(0, 5).toString() === '%PDF-') return { mime: 'application/pdf', ext: 'pdf' };
  return null;
}

// 사진·도면 업로드: 원본은 비공개 키로 보관, 공개용은 EXIF(위치정보 등) 제거·리사이즈한 WEBP 변환본
export async function POST(req: NextRequest) {
  const s = await readSession();
  if (!s || ((s.role === 'admin' || s.mfaEnabled) && !s.mfaVerified)) return NextResponse.redirect(new URL('/admin/login', env.baseUrl), 303);
  const fd = await req.formData();
  const bid = String(fd.get('building_id') ?? '');
  const back = `/admin/buildings/${bid}#media`;
  const go = (ok: boolean, msg: string) => NextResponse.redirect(new URL(flashUrl(back, ok, msg), env.baseUrl), 303);
  if (!/^BSN-\d+$/.test(bid)) return go(false, '잘못된 건물');
  const kind = ['photo', 'floorplan', 'document'].includes(String(fd.get('kind'))) ? String(fd.get('kind')) : 'photo';
  const spaceId = String(fd.get('space_id') ?? '') || null;
  const category = kind === 'floorplan' ? 'floorplan' : String(fd.get('category') ?? 'other');
  const shot = /^\d{4}-\d{2}-\d{2}$/.test(String(fd.get('shot_date'))) ? String(fd.get('shot_date')) : null;
  const rights = ['bsn_owned', 'owner_permitted', 'unconfirmed'].includes(String(fd.get('usage_rights'))) ? String(fd.get('usage_rights')) : 'unconfirmed';
  const files = fd.getAll('file').filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) return go(false, '파일을 선택하세요.');

  // 권한 먼저 확인 (DB 정책과 동일 기준)
  const can = await staffDb(s, async (c) => (await c.query('select bsn.can_edit_building($1) as ok', [bid])).rows[0].ok as boolean);
  if (!can) return go(false, '담당 건물이 아니어서 업로드할 수 없습니다.');

  let n = 0;
  for (const f of files) {
    if (f.size > MAX) return go(false, `${f.name}: 20MB 를 초과합니다.`);
    const buf = Buffer.from(await f.arrayBuffer());
    const t = sniff(buf);
    if (!t) return go(false, `${f.name}: 지원하지 않는 파일 형식입니다.`);
    const uid = crypto.randomUUID();
    const originalKey = `originals/${bid}/${uid}.${t.ext}`;
    let publicKey: string | null = null, w: number | null = null, h: number | null = null;
    try {
      await storage().put(originalKey, buf, t.mime);
      if (t.mime.startsWith('image/')) {
        const out = await sharp(buf).rotate().resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
        publicKey = `public/${bid}/${uid}.webp`;
        await storage().put(publicKey, out.data, 'image/webp');
        w = out.info.width; h = out.info.height;
      } else if (kind !== 'document') {
        // PDF 는 메타데이터 제거를 자동 보장하지 않음 → 개인정보 검토 체크 후에만 공개됨
        publicKey = `public/${bid}/${uid}.pdf`;
        await storage().put(publicKey, buf, t.mime);
      }
      await staffDb(s, (c) => c.query(
        `insert into bsn.media (id, building_id, space_id, kind, category, visibility, usage_rights, shot_date, original_key, public_key, mime, width, height, byte_size, uploaded_by, caption, sort_order)
         values ($1,$2,$3,$4,$5,'internal',$6,$7,$8,$9,$10,$11,$12,$13,bsn.current_staff_id(),$14,
                 (select coalesce(max(sort_order),0)+1 from bsn.media where building_id = $2))`,
        [uid, bid, spaceId, kind, category, rights, shot, originalKey, publicKey, publicKey?.endsWith('.webp') ? 'image/webp' : t.mime, w, h, buf.length,
         f.name.replace(/\.[^.]+$/, '').slice(0, 100)]));
      n++;
    } catch (e) {
      logError('upload', e);
      return go(false, businessError(e) ?? `${f.name}: 저장 실패`);
    }
  }
  return go(true, `${n}개 파일을 내부 자료로 업로드했습니다. 확인 후 공개로 전환하세요.`);
}
