import { NextResponse, type NextRequest } from 'next/server';
import { one, withAnon } from '@/lib/db';
import { classifyUA } from '@/lib/ua';
import { env } from '@/lib/env';
import { logError } from '@/lib/log';

// 고정 QR 연결 주소: 등록된 내부 건물 페이지로만 307 리디렉트한다 (임의 외부 주소 이동 불가).
// 건물·모집이 종료되어도 같은 건물 페이지로 보내며, 페이지가 종료 사실을 먼저 안내한다.
export async function GET(req: NextRequest, ctx: RouteContext<'/q/[code]'>) {
  const { code } = await ctx.params;
  const notFound = () => NextResponse.redirect(new URL('/lease?qr=unknown', env.baseUrl), 307);
  if (!/^Q-\d{3,}$/.test(code)) return notFound();
  try {
    const q = await withAnon((c) => one<{ code: string; building_id: string; listing_id: string | null; active: boolean;
      utm_source: string; utm_medium: string; utm_campaign: string; utm_content: string }>(c, 'select * from bsn.pub_qr where code = $1', [code]));
    if (!q) return notFound();
    const ua = classifyUA(req.headers.get('user-agent'));
    await withAnon((c) => c.query(
      `insert into bsn.page_events (kind, path, building_id, listing_id, qr_code, utm_source, utm_medium, utm_campaign, utm_content, is_bot, is_staff)
       values ('qr_scan', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [`/q/${code}`, q.building_id, q.listing_id, code, q.utm_source, q.utm_medium, q.utm_campaign, q.utm_content, ua.isBot,
       req.cookies.has('bsn_session')])).catch((e) => logError('qr.event', e));
    const target = new URL(`/buildings/${q.building_id}`, env.baseUrl);
    if (q.listing_id) target.searchParams.set('listing', q.listing_id);
    target.searchParams.set('utm_source', q.utm_source);
    target.searchParams.set('utm_medium', q.utm_medium);
    target.searchParams.set('utm_campaign', q.utm_campaign);
    target.searchParams.set('utm_content', q.utm_content);
    target.searchParams.set('qr', code);
    const res = NextResponse.redirect(target, 307);
    res.headers.set('Cache-Control', 'no-store');
    res.headers.set('X-Robots-Tag', 'noindex');
    return res;
  } catch (e) {
    logError('qr', e);
    return NextResponse.redirect(new URL('/lease', env.baseUrl), 307);
  }
}
