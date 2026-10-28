import { requireStaff, staffDb } from '@/lib/auth';
import { many, one } from '@/lib/db';
import { dateTimeK, dateK } from '@/lib/format';
import { INQ_STATUS, PUBLISH, RECRUIT, TASK_KIND } from '@/lib/labels';
import { Flash } from '@/components/admin/Flash';

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; denied?: string }> }) {
  const sp = await searchParams;
  const s = await requireStaff();
  const d = await staffDb(s, async (c) => {
    const st = (await one<{ response_target_minutes: number }>(c, 'select response_target_minutes from bsn.settings'))!;
    const mine = s.isAdmin ? 'true' : 'i.assigned_to = bsn.current_staff_id()';
    return {
      target: st.response_target_minutes,
      unassigned: await many<{ id: string; number: string; created_at: string; building_id: string | null }>(c,
        `select id, number, created_at, building_id from bsn.inquiries i where assigned_to is null and status not in ('contracted','closed') order by created_at`),
      unanswered: await many<{ id: string; number: string; created_at: string; building_id: string | null; status: string; assignee: string | null }>(c,
        `select i.id, i.number, i.created_at, i.building_id, i.status, st.name as assignee from bsn.inquiries i left join bsn.staff st on st.id = i.assigned_to
         where i.status in ('new','assigned') and ${mine} order by i.created_at limit 50`),
      recheck: await many<{ id: string; building_id: string; name: string; next_verify_due: string; stale_hidden: boolean; publish_state: string; recruit_state: string }>(c,
        `select l.id, l.building_id, b.name, l.next_verify_due, vs.stale_hidden, l.publish_state, l.recruit_state
         from bsn.listings l join bsn.v_listing_state vs on vs.id = l.id join bsn.buildings b on b.id = l.building_id
         where (vs.verify_overdue or vs.mandate_expired or l.recruit_state = 'hold') and l.publish_state <> 'archived'
           and l.recruit_state not in ('contracted','withdrawn')
           and (${s.isAdmin ? 'true' : 'bsn.can_edit_building(l.building_id)'}) order by l.next_verify_due nulls first limit 50`),
      review: await many<{ kind: string; id: string; name: string; changed: boolean }>(c,
        `select 'listing' as kind, l.id, b.name, l.changed_since_approval as changed from bsn.listings l join bsn.buildings b on b.id = l.building_id
          where l.publish_state = 'review' or (l.publish_state = 'public' and l.changed_since_approval)
         union all select 'building', b.id, b.name, false from bsn.buildings b where b.publish_state = 'review' order by 2`),
      tasks: await many<{ id: number; kind: string; title: string; created_at: string; assignee: string | null }>(c,
        `select t.id, t.kind, t.title, t.created_at, st.name as assignee from bsn.tasks t left join bsn.staff st on st.id = t.assigned_to
         where t.status = 'open' and (${s.isAdmin ? 'true' : 't.assigned_to = bsn.current_staff_id()'}) order by t.created_at limit 30`),
      notifyFailed: (await one<{ n: number }>(c, "select count(*)::int as n from bsn.notifications where status = 'failed'"))!.n,
    };
  });
  const overdue = (t: string) => (Date.now() - new Date(t).getTime()) / 60000 > d.target;

  return (
    <>
      <h1>대시보드</h1>
      <Flash sp={sp} />
      <div className="stat-grid">
        <div className="stat"><b>{d.unassigned.length}</b><span>미배정 문의</span></div>
        <div className="stat"><b>{d.unanswered.length}</b><span>{s.isAdmin ? '미응답 문의 (전체)' : '내 미응답 문의'}</span></div>
        <div className="stat"><b>{d.recheck.length}</b><span>재확인 필요 모집건</span></div>
        <div className="stat"><b>{d.review.length}</b><span>공개 검수 대기</span></div>
        <div className="stat"><b>{d.tasks.length}</b><span>열린 작업</span></div>
        {s.isAdmin && <div className="stat"><b>{d.notifyFailed}</b><span>알림 발송 실패</span></div>}
      </div>
      <p className="tiny muted">첫 응답 목표 {d.target}분은 내부 운영 목표이며 고객에게 보장하는 기준이 아닙니다.</p>

      <h2>미응답 문의</h2>
      {d.unanswered.length === 0 && d.unassigned.length === 0 ? <p className="muted">없음</p> : (
        <div className="scroll-x"><table className="t">
          <thead><tr><th>접수번호</th><th>건물</th><th>상태</th><th>담당</th><th>접수 시각</th></tr></thead>
          <tbody>{[...d.unassigned.map((x) => ({ ...x, status: 'new', assignee: null })), ...d.unanswered.filter((x) => !d.unassigned.some((u) => u.id === x.id))].map((i) => (
            <tr key={i.id}>
              <td><a href={`/admin/inquiries/${i.id}`}>{i.number}</a></td><td>{i.building_id ?? '일반'}</td>
              <td>{INQ_STATUS[i.status]}</td><td>{i.assignee ?? <span className="badge bad">미배정</span>}</td>
              <td>{dateTimeK(i.created_at)} {overdue(i.created_at) && <span className="badge warn">목표 초과</span>}</td>
            </tr>))}</tbody>
        </table></div>
      )}

      <h2>조건 재확인 필요</h2>
      {d.recheck.length === 0 ? <p className="muted">없음</p> : (
        <div className="scroll-x"><table className="t">
          <thead><tr><th>모집건</th><th>건물</th><th>상태</th><th>확인 예정일</th><th></th></tr></thead>
          <tbody>{d.recheck.map((l) => (
            <tr key={l.id}>
              <td><a href={`/admin/listings/${l.id}`}>{l.id}</a></td><td>{l.building_id} {l.name}</td>
              <td>{PUBLISH[l.publish_state]} · {RECRUIT[l.recruit_state]}</td>
              <td>{l.next_verify_due ? dateK(l.next_verify_due) : '확인 기록 없음'}</td>
              <td>{l.stale_hidden ? <span className="badge bad">허용 기간 초과 — 공개 노출 보류 중</span> : l.recruit_state === 'hold' ? <span className="badge warn">재확인 보류</span> : <span className="badge warn">확인 예정일 경과</span>}</td>
            </tr>))}</tbody>
        </table></div>
      )}

      <h2>공개 검수</h2>
      {d.review.length === 0 ? <p className="muted">없음</p> : (
        <ul>{d.review.map((r) => (
          <li key={r.kind + r.id}><a href={r.kind === 'listing' ? `/admin/listings/${r.id}` : `/admin/buildings/${r.id}`}>{r.id}</a> {r.name}{' '}
            {r.changed ? <span className="badge warn">공개 후 조건 변경 — 사후 검토</span> : <span className="badge">검토 대기</span>}</li>))}</ul>
      )}

      <h2>열린 작업</h2>
      {d.tasks.length === 0 ? <p className="muted">없음</p> : (
        <ul>{d.tasks.map((t) => <li key={t.id}><span className="badge">{TASK_KIND[t.kind]}</span> <a href="/admin/tasks">{t.title}</a> <span className="tiny muted">{t.assignee ?? '담당 미지정'} · {dateK(t.created_at)}</span></li>)}</ul>
      )}
    </>
  );
}
