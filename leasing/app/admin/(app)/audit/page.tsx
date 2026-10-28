import { requireAdmin, staffDb } from '@/lib/auth';
import { many } from '@/lib/db';
import { dateTimeK } from '@/lib/format';

export const metadata = { title: '변경 이력' };

export default async function Audit({ searchParams }: { searchParams: Promise<{ entity?: string; id?: string }> }) {
  const sp = await searchParams;
  const s = await requireAdmin();
  const p: unknown[] = []; const w: string[] = [];
  if (sp.entity) { p.push(sp.entity); w.push(`entity = $${p.length}`); }
  if (sp.id) { p.push(`${sp.id}%`); w.push(`entity_id like $${p.length}`); }
  const rows = await staffDb(s, (c) => many<any>(c, `select a.*, st.name from bsn.audit_logs a left join bsn.staff st on st.id = a.staff_id
    ${w.length ? 'where ' + w.join(' and ') : ''} order by a.at desc limit 300`, p));
  return (
    <>
      <h1>변경 이력</h1>
      <p className="small muted">건물·공간·모집건·미디어·QR·캠페인·설정·직원·담당자·문의 처리 필드의 변경이 DB 트리거로 자동 기록됩니다. 고객 연락처·문의 내용은 이력에 남기지 않습니다.</p>
      <form className="row" method="get">
        <select name="entity" defaultValue={sp.entity ?? ''} style={{ maxWidth: 200 }}><option value="">전체</option>
          {['buildings', 'building_private', 'building_assignments', 'spaces', 'listings', 'listing_private', 'listing_spaces', 'media', 'qr_links', 'campaigns', 'settings', 'staff', 'inquiries'].map((x) => <option key={x}>{x}</option>)}</select>
        <input name="id" type="search" placeholder="ID" defaultValue={sp.id ?? ''} style={{ maxWidth: 160 }} /><button className="btn small" type="submit">조회</button>
      </form>
      <div className="scroll-x"><table className="t">
        <thead><tr><th>시각</th><th>직원</th><th>대상</th><th>동작</th><th>변경 (이전 → 이후)</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id}><td className="small">{dateTimeK(r.at)}</td><td className="small">{r.name ?? '시스템'}</td><td className="small">{r.entity} {r.entity_id}</td><td className="small">{r.action}</td>
            <td className="tiny">{Object.entries(r.changes as Record<string, [unknown, unknown]>).slice(0, 12).map(([k, [a, b]]) => <div key={k}><b>{k}</b>: {JSON.stringify(a)?.slice(0, 80)} → {JSON.stringify(b)?.slice(0, 80)}</div>)}</td></tr>))}</tbody>
      </table></div>
    </>
  );
}
