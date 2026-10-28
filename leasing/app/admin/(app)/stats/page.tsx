import { requireStaff, staffDb } from '@/lib/auth';
import { many } from '@/lib/db';
import { defaultPeriod, metrics } from '@/lib/metrics';
import { MetricsTable } from '@/components/admin/MetricsTable';

export const metadata = { title: '성과 집계' };

export default async function Stats({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; b?: string }> }) {
  const sp = await searchParams;
  const s = await requireStaff();
  const { from, to } = defaultPeriod(sp);
  const b = sp.b && /^BSN-\d+$/.test(sp.b) ? sp.b : null;
  const d = await staffDb(s, async (c) => ({
    m: await metrics(c, from, to, b),
    buildings: await many<{ id: string; name: string }>(c, 'select id, name from bsn.buildings order by id'),
    bySource: await many<{ source: string; medium: string; n: number; valid: number }>(c,
      `select coalesce(first_touch->>'source','(unknown)') as source, coalesce(first_touch->>'medium','(unknown)') as medium, count(*)::int as n,
         count(*) filter (where is_valid)::int as valid
       from bsn.inquiries where created_at >= $1::date and created_at < $2::date + 1 and ($3::text is null or building_id = $3)
       group by 1, 2 order by 3 desc`, [from, to, b]),
    byBuilding: await many<{ building_id: string; views: number; inquiries: number }>(c,
      `select b.id as building_id,
         (select count(*)::int from bsn.page_events e where e.building_id = b.id and e.kind = 'page_view' and not e.is_bot and not e.is_staff and e.at >= $1::date and e.at < $2::date + 1) as views,
         (select count(*)::int from bsn.inquiries i where i.building_id = b.id and i.created_at >= $1::date and i.created_at < $2::date + 1) as inquiries
       from bsn.buildings b order by b.id`, [from, to]),
  }));
  return (
    <>
      <h1>성과 집계</h1>
      <form className="row" method="get">
        <label className="small">기간 <input name="from" type="date" defaultValue={from} style={{ maxWidth: 170 }} /></label>
        <label className="small">~ <input name="to" type="date" defaultValue={to} style={{ maxWidth: 170 }} /></label>
        <select name="b" defaultValue={b ?? ''} style={{ maxWidth: 220 }}><option value="">전체 건물</option>{d.buildings.map((x) => <option key={x.id} value={x.id}>{x.id} {x.name}</option>)}</select>
        <button className="btn small" type="submit">조회</button>
      </form>
      {!s.isAdmin && <p className="tiny muted">문의 지표는 내가 볼 수 있는 문의만 집계됩니다.</p>}
      <MetricsTable m={d.m} />
      <h2>최초 유입 경로별 문의</h2>
      <div className="scroll-x"><table className="t"><thead><tr><th>source / medium</th><th>문의</th><th>유효</th></tr></thead>
        <tbody>{d.bySource.map((r) => <tr key={r.source + r.medium}><td>{r.source} / {r.medium}</td><td className="num">{r.n}</td><td className="num">{r.valid}</td></tr>)}</tbody></table></div>
      <h2>건물별</h2>
      <div className="scroll-x"><table className="t"><thead><tr><th>건물</th><th>페이지 방문</th><th>문의</th><th></th></tr></thead>
        <tbody>{d.byBuilding.map((r) => <tr key={r.building_id}><td>{r.building_id}</td><td className="num">{r.views}</td><td className="num">{r.inquiries}</td>
          <td><a href={`/admin/reports/${r.building_id}?from=${from}&to=${to}`}>건물주 보고서</a></td></tr>)}</tbody></table></div>
    </>
  );
}
