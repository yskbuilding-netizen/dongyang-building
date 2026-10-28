import { notFound } from 'next/navigation';
import { requireStaff, staffDb } from '@/lib/auth';
import { many, one } from '@/lib/db';
import { amount, area, dateK } from '@/lib/format';
import { RECRUIT } from '@/lib/labels';
import { defaultPeriod, metrics } from '@/lib/metrics';
import { MetricsTable } from '@/components/admin/MetricsTable';
import { Flash } from '@/components/admin/Flash';
import { Submit } from '@/components/admin/Submit';
import { saveReportNotes } from '@/lib/actions/misc';

export const metadata = { title: '건물주 보고서' };

// 수동 보고서: 문의자 이름·연락처는 포함하지 않는다.
export default async function Report({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string; to?: string; ok?: string; err?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const s = await requireStaff();
  const { from, to } = defaultPeriod(sp);
  const d = await staffDb(s, async (c) => {
    const b = await one<{ id: string; name: string; address_display: string }>(c, 'select id, name, address_display from bsn.buildings where id = $1', [id]);
    if (!b) return null;
    return {
      b,
      m: await metrics(c, from, to, id),
      listings: await many<any>(c, `select l.id, l.title, l.recruit_state, l.deposit_status, l.deposit_krw, l.rent_status, l.rent_krw, l.mgmt_status, l.mgmt_krw, l.last_verified_at, vs.is_live,
          (select sum(s.exclusive_area_m2) from bsn.listing_spaces ls join bsn.spaces s on s.id = ls.space_id where ls.listing_id = l.id) as area,
          (select string_agg(s.floor_label, '·' order by s.floor_order) from bsn.listing_spaces ls join bsn.spaces s on s.id = ls.space_id where ls.listing_id = l.id) as floors
        from bsn.listings l join bsn.v_listing_state vs on vs.id = l.id where l.building_id = $1 and l.publish_state <> 'archived'
          and (vs.is_live or l.recruit_state in ('contracted','withdrawn') and coalesce(l.contracted_at, l.withdrawn_at) >= $2::date) order by l.id`, [id, from]),
      campaigns: await many<any>(c, `select name, utm_source, utm_medium, starts_on, ends_on, spend_krw from bsn.campaigns where building_id = $1
        and coalesce(starts_on, '-infinity'::date) <= $3::date and coalesce(ends_on, 'infinity'::date) >= $2::date`, [id, from, to]),
      qrs: await many<any>(c, `select q.code, q.placement, (select count(*)::int from bsn.page_events e where e.qr_code = q.code and e.kind = 'qr_scan' and not e.is_bot and e.at >= $2::date and e.at < $3::date + 1) as scans
        from bsn.qr_links q where q.building_id = $1`, [id, from, to]),
      notes: await one<any>(c, 'select * from bsn.owner_report_notes where building_id = $1 and period_from = $2 and period_to = $3', [id, from, to]),
      canEdit: (await one<{ ok: boolean }>(c, 'select bsn.can_edit_building($1) as ok', [id]))!.ok,
    };
  });
  if (!d) notFound();
  return (
    <>
      <div className="no-print"><p className="small"><a href={`/admin/buildings/${id}`}>← {id}</a></p>
        <Flash sp={sp} />
        <form className="row" method="get"><label className="small">기간 <input name="from" type="date" defaultValue={from} style={{ maxWidth: 170 }} /></label>
          <label className="small">~ <input name="to" type="date" defaultValue={to} style={{ maxWidth: 170 }} /></label><button className="btn small" type="submit">조회</button>
          <span className="small muted">브라우저 인쇄(PDF 저장)로 전달하세요.</span></form></div>
      <h1>임대 홍보 진행 보고</h1>
      <p><b>{d.b.name}</b> ({d.b.id}) · {d.b.address_display}<br />보고 기간 {dateK(from)} ~ {dateK(to)} · 작성일 {dateK(new Date())}</p>

      <h2>모집 공간과 현재 조건</h2>
      <div className="scroll-x"><table className="t"><thead><tr><th>공간</th><th>전용</th><th>보증금 / 월세 / 관리비</th><th>상태</th><th>최종 확인</th></tr></thead>
        <tbody>{d.listings.map((l) => <tr key={l.id}><td>{l.title ?? l.floors}</td><td className="num">{area(l.area)}</td>
          <td className="small">{amount(l.deposit_status, l.deposit_krw)} / {amount(l.rent_status, l.rent_krw)} / {amount(l.mgmt_status, l.mgmt_krw)}</td>
          <td>{RECRUIT[l.recruit_state]}{l.is_live ? ' (공개 중)' : ''}</td><td className="small">{dateK(l.last_verified_at)}</td></tr>)}</tbody></table></div>
      {d.listings.length === 0 && <p className="muted">해당 기간 모집 공간 없음</p>}

      <h2>진행한 홍보 활동</h2>
      <ul className="small">
        {d.qrs.map((q) => <li key={q.code}>현장 QR {q.code} ({q.placement}) — 기간 내 스캔 {q.scans}회</li>)}
        {d.campaigns.map((c, i) => <li key={i}>{c.name} ({c.utm_source}/{c.utm_medium}) {c.starts_on ?? ''}~{c.ends_on ?? ''}</li>)}
        {d.notes?.promotion_activities && <li style={{ whiteSpace: 'pre-line' }}>{d.notes.promotion_activities}</li>}
      </ul>

      <h2>반응과 진행 현황</h2>
      <MetricsTable m={d.m} showCost={false} />

      {d.notes?.repeated_questions && <><h2>임차 희망자 반복 질문</h2><p style={{ whiteSpace: 'pre-line' }}>{d.notes.repeated_questions}</p></>}
      {d.notes?.next_actions && <><h2>다음 조치</h2><p style={{ whiteSpace: 'pre-line' }}>{d.notes.next_actions}</p></>}
      <p className="tiny muted">문의자의 이름·연락처는 개인정보 보호를 위해 보고서에 포함하지 않습니다. 본 보고는 임대 계약 성사를 보장하지 않습니다.</p>

      {d.canEdit && (
        <form action={saveReportNotes} className="stack card card-body no-print" style={{ marginTop: 20 }}>
          <input type="hidden" name="building_id" value={id} /><input type="hidden" name="from" value={from} /><input type="hidden" name="to" value={to} />
          <div><label className="f">추가 홍보 활동 (수동 입력)</label><textarea name="promotion_activities" defaultValue={d.notes?.promotion_activities ?? ''} /></div>
          <div><label className="f">임차 희망자 반복 질문</label><textarea name="repeated_questions" defaultValue={d.notes?.repeated_questions ?? ''} /></div>
          <div><label className="f">다음 조치</label><textarea name="next_actions" defaultValue={d.notes?.next_actions ?? ''} /></div>
          <Submit className="btn small">메모 저장</Submit>
        </form>)}
    </>
  );
}
