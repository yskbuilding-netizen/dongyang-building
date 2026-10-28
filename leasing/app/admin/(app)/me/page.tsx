import { requireStaff, staffDb } from '@/lib/auth';
import { many, one } from '@/lib/db';
import { Flash } from '@/components/admin/Flash';
import { Submit } from '@/components/admin/Submit';
import { updateMe } from '@/lib/actions/misc';

export const metadata = { title: '내 정보' };

export default async function Me({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const s = await requireStaff();
  const d = await staffDb(s, async (c) => ({
    me: (await one<any>(c, 'select id, email, name, role, status, license, public_phone, available, backup_staff_id, mfa_enabled, created_at, activated_at, deactivated_at from bsn.staff where id = bsn.current_staff_id()'))!,
    staff: await many<{ id: string; name: string }>(c, "select id, name from bsn.staff where status = 'active' and id <> bsn.current_staff_id() order by name"),
  }));
  return (
    <>
      <h1>내 정보</h1>
      <Flash sp={sp} />
      <p>{d.me.name} · {d.me.email} · {s.isAdmin ? '운영 관리자' : '담당 직원'} · 다중 인증 {d.me.mfa_enabled ? '등록됨' : '미등록'}</p>
      {!d.me.mfa_enabled && <p><a href="/admin/mfa">다중 인증 등록하기</a></p>}
      <form action={updateMe} className="stack card card-body" style={{ maxWidth: 520 }}>
        <label className="check"><input type="checkbox" name="available" defaultChecked={d.me.available} /> 문의 배정 가능 (휴가·부재 시 해제하면 대체 담당자에게 배정)</label>
        <div><label className="f">대체 담당자</label><select name="backup_staff_id" defaultValue={d.me.backup_staff_id ?? ''}><option value="">없음</option>{d.staff.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
        <div><label className="f">공개 연락처 (공인중개사 자격일 때 건물 페이지에 표시)</label><input name="public_phone" type="tel" defaultValue={d.me.public_phone ?? ''} /></div>
        <Submit>저장</Submit>
      </form>
    </>
  );
}
