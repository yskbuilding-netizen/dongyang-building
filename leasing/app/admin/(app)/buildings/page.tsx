import { requireStaff, staffDb } from '@/lib/auth';
import { many } from '@/lib/db';
import { PUBLISH, RELATIONSHIP } from '@/lib/labels';
import { Flash } from '@/components/admin/Flash';
import { BuildingFields } from '@/components/admin/BuildingFields';
import { createBuilding } from '@/lib/actions/buildings';
import { Submit } from '@/components/admin/Submit';

export const metadata = { title: '건물·모집' };

export default async function Buildings({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; mine?: string }> }) {
  const sp = await searchParams;
  const s = await requireStaff();
  const rows = await staffDb(s, (c) => many<{ id: string; name: string; region_sigungu: string; publish_state: string; relationship: string;
    mandate_status: string; is_sample: boolean; primary_name: string | null; mine: boolean; live: number; total: number }>(c,
    `select b.id, b.name, b.region_sigungu, b.publish_state, b.relationship, b.mandate_status, b.is_sample,
       (select st.name from bsn.building_assignments a join bsn.staff st on st.id = a.staff_id where a.building_id = b.id and a.kind = 'primary') as primary_name,
       bsn.can_edit_building(b.id) as mine,
       (select count(*)::int from bsn.v_listing_state v where v.building_id = b.id and v.is_live) as live,
       (select count(*)::int from bsn.listings l where l.building_id = b.id and l.publish_state <> 'archived') as total
     from bsn.buildings b order by b.id desc`));
  const list = sp.mine ? rows.filter((r) => r.mine) : rows;
  return (
    <>
      <h1>건물·모집 관리</h1>
      <Flash sp={sp} />
      <div className="tabs"><a href="/admin/buildings" className={sp.mine ? '' : 'on'}>전체</a><a href="/admin/buildings?mine=1" className={sp.mine ? 'on' : ''}>내 담당</a></div>
      <div className="scroll-x"><table className="t">
        <thead><tr><th>ID</th><th>건물명</th><th>지역</th><th>관계</th><th>게시</th><th>공개 모집/전체</th><th>주 담당</th></tr></thead>
        <tbody>{list.map((b) => (
          <tr key={b.id}>
            <td><a href={`/admin/buildings/${b.id}`}>{b.id}</a></td>
            <td>{b.name} {b.is_sample && <span className="badge warn">샘플</span>} {b.mandate_status === 'ended' && <span className="badge bad">의뢰 종료</span>}</td>
            <td>{b.region_sigungu}</td><td>{RELATIONSHIP[b.relationship]}</td><td>{PUBLISH[b.publish_state]}</td>
            <td>{b.live} / {b.total}</td><td>{b.primary_name ?? <span className="badge bad">미지정</span>}</td>
          </tr>))}</tbody>
      </table></div>

      <details className="box" style={{ marginTop: 24 }} open={rows.length === 0}>
        <summary>새 건물 등록</summary>
        <p className="small muted">등록하면 고정 ID(BSN-000)와 전용 페이지 주소가 생성됩니다. 건물명·주소가 바뀌어도 ID 와 주소는 유지됩니다. 등록자가 주 담당자로 지정됩니다.</p>
        <form action={createBuilding} className="stack">
          <BuildingFields />
          <Submit>건물 등록</Submit>
        </form>
      </details>
    </>
  );
}
