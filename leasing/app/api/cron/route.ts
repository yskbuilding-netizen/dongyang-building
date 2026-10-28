import { NextResponse, type NextRequest } from 'next/server';
import crypto from 'node:crypto';
import { env } from '@/lib/env';
import { one, withAnon } from '@/lib/db';
import { processNotifications } from '@/lib/notify';

// 주기 작업: 알림 재시도, 보유기간 경과 문의 익명화(보유기간 확정 시에만 동작).
// 호출: Authorization: Bearer <CRON_SECRET> (Vercel Cron 은 CRON_SECRET 을 이 형식으로 보냄)
export async function GET(req: NextRequest) {
  const secret = env.cronSecret;
  const got = req.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
  if (!secret || got.length !== secret.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(secret))) {
    return new NextResponse('Unauthorized', { status: 401 });
  }
  const notifications = await processNotifications(50);
  const anonymized = (await withAnon((c) => one<{ n: number }>(c, 'select bsn.anonymize_expired_inquiries() as n')))!.n;
  return NextResponse.json({ notifications, anonymized });
}
