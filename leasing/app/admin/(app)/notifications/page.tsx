import { requireAdmin, staffDb } from '@/lib/auth';
import { many } from '@/lib/db';
import { env } from '@/lib/env';
import { dateTimeK } from '@/lib/format';
import { Flash } from '@/components/admin/Flash';
import { Submit } from '@/components/admin/Submit';
import { retryNotification, runNotificationsNow } from '@/lib/actions/misc';

export const metadata = { title: '알림 발송' };

export default async function Notifications({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const s = await requireAdmin();
  const rows = await staffDb(s, (c) => many<any>(c, `select n.*, i.number, st.name from bsn.notifications n join bsn.inquiries i on i.id = n.inquiry_id
    left join bsn.staff st on st.id = n.recipient_staff_id order by (n.status = 'sent'), n.created_at desc limit 100`));
  return (
    <>
      <h1>알림 발송</h1>
      <Flash sp={sp} />
      <p className="small">현재 발송 방식: <b>{env.notifyDriver === 'webhook' ? '웹훅 (NOTIFY_WEBHOOK_URL)' : '로그 기록만 (실제 발송 미연동)'}</b>. 알림이 실패해도 문의는 접수함에 저장되어 있습니다. 실패 건은 주기 작업(/api/cron)에서 자동 재시도됩니다.</p>
      <form action={runNotificationsNow}><Submit className="btn small">대기·실패 건 지금 발송</Submit></form>
      <div className="scroll-x" style={{ marginTop: 12 }}><table className="t">
        <thead><tr><th>문의</th><th>수신</th><th>상태</th><th>시도</th><th>오류</th><th>생성</th><th></th></tr></thead>
        <tbody>{rows.map((n) => (
          <tr key={n.id}><td>{n.number}</td><td>{n.name ?? '관리자(미배정)'}</td>
            <td>{n.status === 'sent' ? <span className="badge ok">발송</span> : n.status === 'failed' ? <span className="badge bad">실패</span> : <span className="badge">대기</span>}</td>
            <td className="num">{n.attempts}</td><td className="tiny">{n.last_error ?? ''}</td><td className="small">{dateTimeK(n.created_at)}</td>
            <td>{n.status !== 'sent' && <form action={retryNotification}><input type="hidden" name="id" value={n.id} /><Submit className="btn ghost small">재시도</Submit></form>}</td></tr>))}</tbody>
      </table></div>
    </>
  );
}
