import { requireAdmin, staffDb } from '@/lib/auth';
import { many, one } from '@/lib/db';
import { dateTimeK } from '@/lib/format';
import { LICENSE } from '@/lib/labels';
import { Flash } from '@/components/admin/Flash';
import { Submit } from '@/components/admin/Submit';
import { deactivateStaff, inviteStaff, reactivateStaff, resetMfa, saveTeam, updateStaff } from '@/lib/actions/misc';

export const metadata = { title: '직원·권한' };
const STATUS: Record<string, string> = { invited: '초대됨', active: '활성', suspended: '휴직·정지', left: '퇴사(회수)' };

export default async function Staff({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const s = await requireAdmin();
  const d = await staffDb(s, async (c) => ({
    staff: await many<any>(c, `select st.id, st.email, st.name, st.role, st.status, st.license, st.public_phone, st.available, st.backup_staff_id, st.mfa_enabled, st.created_at, st.activated_at, st.deactivated_at, (select count(*)::int from bsn.building_assignments a where a.staff_id = st.id) as buildings,
      (select count(*)::int from bsn.inquiries i where i.assigned_to = st.id and i.status not in ('contracted','closed')) as open_inq from bsn.staff st order by st.status, st.name`),
    team: await many<{ staff_id: string }>(c, 'select tm.staff_id from bsn.settings se join bsn.team_members tm on tm.team_id = se.general_team_id'),
    events: await many<any>(c, `select e.*, (select name from bsn.staff where id = e.staff_id) as who, (select name from bsn.staff where id = e.actor_id) as actor
      from bsn.staff_account_events e order by e.at desc limit 40`),
    pendingInvites: (await one<{ n: number }>(c, 'select count(*)::int as n from bsn.staff_invites where accepted_at is null and revoked_at is null and expires_at > now()'))!.n,
  }));
  const active = d.staff.filter((x) => x.status === 'active');
  return (
    <>
      <h1>직원·권한</h1>
      <Flash sp={sp} />
      <p className="small muted">계정은 초대 기반입니다. 운영 관리자는 다중 인증이 필수이며, 권한은 화면뿐 아니라 데이터베이스 정책으로도 적용됩니다. 대기 중 초대 {d.pendingInvites}건.</p>
      <div className="scroll-x"><table className="t">
        <thead><tr><th>이름</th><th>역할·자격</th><th>상태</th><th>MFA</th><th>담당 건물/미처리 문의</th><th>관리</th></tr></thead>
        <tbody>{d.staff.map((x) => (
          <tr key={x.id}>
            <td>{x.name}<br /><span className="tiny muted">{x.email}</span></td>
            <td>
              <form action={updateStaff} className="stack" style={{ minWidth: 200 }}>
                <input type="hidden" name="id" value={x.id} />
                <select name="role" defaultValue={x.role}><option value="agent">담당 직원</option><option value="admin">운영 관리자</option></select>
                <select name="license" defaultValue={x.license}>{Object.entries(LICENSE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                <select name="backup_staff_id" defaultValue={x.backup_staff_id ?? ''}><option value="">대체 담당자 없음</option>{active.filter((y) => y.id !== x.id).map((y) => <option key={y.id} value={y.id}>대체: {y.name}</option>)}</select>
                <Submit className="btn small secondary">저장</Submit>
              </form>
            </td>
            <td>{STATUS[x.status]}{!x.available && x.status === 'active' && <span className="badge warn">부재</span>}</td>
            <td>{x.mfa_enabled ? '등록' : <span className="badge warn">미등록</span>}</td>
            <td className="num">{x.buildings} / {x.open_inq}</td>
            <td>
              {x.status === 'active' && x.id !== s.staffId && (
                <form action={deactivateStaff} className="stack" style={{ minWidth: 200 }}>
                  <input type="hidden" name="id" value={x.id} />
                  <select name="status" defaultValue="left"><option value="left">퇴사 (계정 회수)</option><option value="suspended">휴직·정지</option></select>
                  <select name="reassign_to" defaultValue=""><option value="">재배정 없음</option>{active.filter((y) => y.id !== x.id).map((y) => <option key={y.id} value={y.id}>재배정 → {y.name}</option>)}</select>
                  <Submit className="btn small danger" confirm="계정을 회수하고 세션을 종료합니다. 진행할까요?">계정 회수</Submit>
                </form>)}
              {x.status === 'suspended' && <form action={reactivateStaff}><input type="hidden" name="id" value={x.id} /><Submit className="btn small secondary">재활성화</Submit></form>}
              {x.mfa_enabled && x.id !== s.staffId && <form action={resetMfa} style={{ marginTop: 6 }}><input type="hidden" name="id" value={x.id} /><Submit className="btn ghost small" confirm="다중 인증을 초기화할까요?">MFA 초기화</Submit></form>}
            </td>
          </tr>))}</tbody>
      </table></div>
      <p className="tiny muted">광고에 담당자 이름을 표시하려면 자격을 개업·소속공인중개사로 지정하세요. 중개보조원은 공개 페이지에 표시되지 않습니다.</p>

      <h2>직원 초대</h2>
      <form action={inviteStaff} className="form-grid three card card-body">
        <div><label className="f">이메일</label><input name="email" type="email" required /></div>
        <div><label className="f">이름</label><input name="name" type="text" required /></div>
        <div><label className="f">역할</label><select name="role" defaultValue="agent"><option value="agent">담당 직원</option><option value="admin">운영 관리자</option></select></div>
        <div><label className="f">자격</label><select name="license" defaultValue="none">{Object.entries(LICENSE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        <div style={{ alignSelf: 'end' }}><Submit>초대 링크 만들기</Submit></div>
      </form>

      <h2>일반 상담 지정 팀</h2>
      <p className="small muted">건물이 정해지지 않은 조건 상담과, 건물 담당·대체 담당이 모두 부재일 때 배정되는 팀입니다. 미처리 건이 적은 순으로 배정됩니다. 팀이 비어 있으면 운영 관리자에게 배정됩니다.</p>
      <form action={saveTeam} className="row">
        {active.map((x) => <label key={x.id} className="check"><input type="checkbox" name="member" value={x.id} defaultChecked={d.team.some((t) => t.staff_id === x.id)} /> {x.name}</label>)}
        <Submit className="btn small">저장</Submit>
      </form>

      <h2>계정 부여·회수 이력</h2>
      <ul className="small">{d.events.map((e) => <li key={e.id}>{dateTimeK(e.at)} · {e.who} · {e.event}{e.actor && e.actor !== e.who ? ` (처리: ${e.actor})` : ''}{e.detail ? ` ${JSON.stringify(e.detail)}` : ''}</li>)}</ul>
    </>
  );
}
