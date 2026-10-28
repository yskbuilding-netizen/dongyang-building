import { requireStaff, staffDb } from '@/lib/auth';
import { many } from '@/lib/db';
import { env } from '@/lib/env';
import { krw } from '@/lib/format';
import { Flash } from '@/components/admin/Flash';
import { Submit } from '@/components/admin/Submit';
import { CopyButton } from '@/components/CopyButton';
import { saveCampaign } from '@/lib/actions/misc';

export const metadata = { title: '캠페인' };

const PRESETS = [['instagram', 'paid_social', '인스타그램 광고'], ['owner_share', 'referral', '건물주 공유'], ['bsn_blog', 'referral', 'BSN 콘텐츠'], ['building', 'qr', '현장 QR']];

function linkFor(c: { building_id: string | null; listing_id: string | null; utm_source: string; utm_medium: string; utm_campaign: string; utm_content: string | null }) {
  const u = new URL(c.building_id ? `/buildings/${c.building_id}` : '/lease', env.baseUrl);
  if (c.listing_id) u.searchParams.set('listing', c.listing_id);
  u.searchParams.set('utm_source', c.utm_source); u.searchParams.set('utm_medium', c.utm_medium); u.searchParams.set('utm_campaign', c.utm_campaign);
  if (c.utm_content) u.searchParams.set('utm_content', c.utm_content);
  return u.toString();
}

export default async function Campaigns({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const s = await requireStaff();
  const rows = await staffDb(s, (c) => many<any>(c, 'select * from bsn.campaigns order by id desc'));
  return (
    <>
      <h1>캠페인 · 유입 링크</h1>
      <Flash sp={sp} />
      <p className="small muted">광고·공유 링크에 utm 값을 붙여 유입 경로를 구분합니다. campaign 에는 건물 ID, content 에는 배포 위치·소재를 넣으세요. 이름·전화번호 등 개인정보는 링크에 넣지 마세요. 외부 광고로 표시하면 모집 종료 시 광고 중지 작업이 생성됩니다(광고 플랫폼 자동 중지 아님).</p>
      <p className="tiny">권장 분류: {PRESETS.map(([a, b, l]) => `${l} = ${a} / ${b}`).join(' · ')}</p>
      <div className="stack">{rows.map((c) => (
        <details key={c.id} className="box">
          <summary>{c.id} {c.name} {c.active ? '' : '(종료)'} <span className="tiny muted">{c.utm_source}/{c.utm_medium}/{c.utm_campaign}{c.spend_krw !== null ? ` · 집행 ${krw(c.spend_krw)}` : ''}</span></summary>
          <p className="row small" style={{ marginTop: 8 }}><code style={{ wordBreak: 'break-all' }}>{linkFor(c)}</code> <CopyButton text={linkFor(c)} label="링크 복사" /></p>
          <form action={saveCampaign} className="stack"><input type="hidden" name="id" value={c.id} /><CampaignFields c={c} /><Submit className="btn small">저장</Submit></form>
        </details>))}</div>
      <details className="box" style={{ marginTop: 16 }} open={rows.length === 0}>
        <summary>새 캠페인</summary>
        <form action={saveCampaign} className="stack" style={{ marginTop: 10 }}><CampaignFields c={{ active: true }} /><Submit className="btn small">만들기</Submit></form>
      </details>
    </>
  );
}

function CampaignFields({ c }: { c: Record<string, any> }) {
  return (
    <div className="form-grid three">
      <div><label className="f">이름*</label><input name="name" type="text" defaultValue={c.name ?? ''} required /></div>
      <div><label className="f">건물 ID (선택)</label><input name="building_id" type="text" defaultValue={c.building_id ?? ''} placeholder="BSN-001" /></div>
      <div><label className="f">모집건 ID (선택)</label><input name="listing_id" type="text" defaultValue={c.listing_id ?? ''} placeholder="L-001" /></div>
      <div><label className="f">utm_source*</label><input name="utm_source" type="text" defaultValue={c.utm_source ?? ''} placeholder="instagram" /></div>
      <div><label className="f">utm_medium*</label><input name="utm_medium" type="text" defaultValue={c.utm_medium ?? ''} placeholder="paid_social" /></div>
      <div><label className="f">utm_campaign*</label><input name="utm_campaign" type="text" defaultValue={c.utm_campaign ?? ''} placeholder="BSN-001" /></div>
      <div><label className="f">utm_content</label><input name="utm_content" type="text" defaultValue={c.utm_content ?? ''} placeholder="reel_a" /></div>
      <div><label className="f">시작일</label><input name="starts_on" type="date" defaultValue={c.starts_on ?? ''} /></div>
      <div><label className="f">종료일</label><input name="ends_on" type="date" defaultValue={c.ends_on ?? ''} /></div>
      <div><label className="f">예산 (원)</label><input name="budget_krw" type="text" inputMode="numeric" defaultValue={c.budget_krw ?? ''} /></div>
      <div><label className="f">집행 광고비 (원)</label><input name="spend_krw" type="text" inputMode="numeric" defaultValue={c.spend_krw ?? ''} /></div>
      <div><label className="f">메모</label><input name="note" type="text" defaultValue={c.note ?? ''} /></div>
      <label className="check"><input type="checkbox" name="is_external_ad" defaultChecked={c.is_external_ad ?? false} /> 외부 광고 (SNS 등)</label>
      <label className="check"><input type="checkbox" name="active" defaultChecked={c.active ?? true} /> 진행 중</label>
    </div>
  );
}
