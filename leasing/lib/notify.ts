import 'server-only';
import { env } from './env';
import { many, withAnon } from './db';
import { logError, logInfo } from './log';

// 문의 알림: DB 아웃박스(notifications)에서 꺼내 발송한다. 발송 실패해도 문의는 이미 저장되어 있다.
// 알림 본문에는 접수번호·건물만 넣고 연락처·문의 내용은 넣지 않는다 (관리자 화면에서 확인).
type Claimed = {
  id: number; inquiry_number: string; building_id: string | null; building_name: string | null; kind: string;
  recipient_name: string | null; recipient_email: string | null; attempts: number;
};

async function deliver(n: Claimed): Promise<void> {
  const text = `[BSN 임대] 새 문의 ${n.inquiry_number}` +
    (n.building_id ? ` · ${n.building_id} ${n.building_name ?? ''}` : ' · 일반 상담') +
    ` · 담당: ${n.recipient_name ?? '미배정(관리자 확인 필요)'}\n${env.baseUrl}/admin/inquiries?q=${n.inquiry_number}`;
  if (env.notifyDriver === 'log') {
    logInfo('notify(log)', { inquiry: n.inquiry_number, recipient: n.recipient_name ?? null });
    return;
  }
  const url = process.env.NOTIFY_WEBHOOK_URL;
  if (!url) throw new Error('NOTIFY_WEBHOOK_URL 미설정');
  const res = await fetch(url, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text }), signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`webhook ${res.status}`);
}

export async function processNotifications(max = 20): Promise<{ sent: number; failed: number }> {
  const items = await withAnon((c) => many<Claimed>(c, 'select * from bsn.claim_notifications($1)', [max]));
  let sent = 0, failed = 0;
  for (const n of items) {
    try {
      await deliver(n);
      await withAnon((c) => c.query('select bsn.finish_notification($1, true, null)', [n.id]));
      sent++;
    } catch (e) {
      failed++;
      logError('notify', e);
      await withAnon((c) => c.query('select bsn.finish_notification($1, false, $2)', [n.id, String((e as Error).message)]))
        .catch((e2) => logError('notify.finish', e2));
    }
  }
  return { sent, failed };
}
