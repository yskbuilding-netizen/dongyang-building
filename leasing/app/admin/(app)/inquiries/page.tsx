import { requireStaff, staffDb } from '@/lib/auth';
import { many } from '@/lib/db';
import { dateTimeK } from '@/lib/format';
import { INQ_KIND, INQ_STATUS } from '@/lib/labels';
import { Flash } from '@/components/admin/Flash';

export const metadata = { title: '문의' };
type SP = { ok?: string; err?: string; view?: string; status?: string; q?: string };

export default async function Inquiries({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const s = await requireStaff();
  const view = sp.view ?? 'open';
  const where: string[] = []; const p: unknown[] = [];
  if (view === 'open') where.push("i.status not in ('contracted','closed')");
  if (view === 'mine') where.push('i.assigned_to = bsn.current_staff_id()');
  if (view === 'unassigned') where.push('i.assigned_to is null');
  if (sp.status && INQ_STATUS[sp.status]) { p.push(sp.status); where.push(`i.status = $${p.length}`); }
  if (sp.q) { p.push(`%${sp.q.slice(0, 30)}%`); where.push(`(i.number ilike $${p.length} or i.building_id ilike $${p.length})`); }
  // RLS: 직원은 자신에게 배정됐거나 대체 담당·건물 담당인 문의만 조회됨
  const rows = await staffDb(s, (c) => many<{ id: string; number: string; kind: string; building_id: string | null; listing_id: string | null; status: string;
    assignee: string | null; created_at: string; is_valid: boolean | null; source: string | null; dup: number }>(c,
    `select i.id, i.number, i.kind, i.building_id, i.listing_id, i.status, st.name as assignee, i.created_at, i.is_valid,
       coalesce(i.first_touch->>'source', '(unknown)') || ' / ' || coalesce(i.first_touch->>'medium', '-') as source,
       (select count(*)::int from bsn.inquiries o where o.contact_phone_hash = i.contact_phone_hash and o.id <> i.id) as dup
     from bsn.inquiries i left join bsn.staff st on st.id = i.assigned_to
     ${where.length ? 'where ' + where.join(' and ') : ''} order by i.created_at desc limit 200`, p));
  const tab = (v: string, l: string) => <a href={`/admin/inquiries?view=${v}`} className={view === v ? 'on' : ''}>{l}</a>;
  return (
    <>
      <h1>문의 접수함</h1>
      <Flash sp={sp} />
      <div className="tabs">{tab('open', '진행 중')}{tab('mine', '내 담당')}{tab('unassigned', '미배정')}{tab('all', '전체')}</div>
      <form className="row" method="get"><input type="hidden" name="view" value={view} />
        <input name="q" type="search" placeholder="접수번호·건물 ID" defaultValue={sp.q ?? ''} style={{ maxWidth: 220 }} />
        <select name="status" defaultValue={sp.status ?? ''} style={{ maxWidth: 160 }}><option value="">모든 상태</option>{Object.entries(INQ_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <button className="btn small" type="submit">조회</button></form>
      <p className="tiny muted">{s.isAdmin ? '운영 관리자: 전체 문의 조회' : '배정·대체 담당·담당 건물 문의만 표시됩니다.'}</p>
      <div className="scroll-x"><table className="t">
        <thead><tr><th>접수번호</th><th>유형</th><th>건물/모집</th><th>상태</th><th>담당</th><th>최초 유입</th><th>접수</th></tr></thead>
        <tbody>{rows.map((i) => (
          <tr key={i.id}>
            <td><a href={`/admin/inquiries/${i.id}`}>{i.number}</a>{i.dup > 0 && <span className="badge warn">동일 연락처 {i.dup}</span>}</td>
            <td>{INQ_KIND[i.kind]}</td><td>{i.building_id ?? '-'}{i.listing_id ? ` / ${i.listing_id}` : ''}</td>
            <td>{INQ_STATUS[i.status]}{i.is_valid === true && <span className="badge ok">유효</span>}{i.is_valid === false && <span className="badge">무효</span>}</td>
            <td>{i.assignee ?? <span className="badge bad">미배정</span>}</td><td className="small">{i.source}</td><td className="small">{dateTimeK(i.created_at)}</td>
          </tr>))}</tbody>
      </table></div>
      {rows.length === 0 && <p className="muted">해당 문의가 없습니다.</p>}
    </>
  );
}
