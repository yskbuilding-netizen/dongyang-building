import { NextResponse, type NextRequest } from 'next/server';
import { withAnon } from '@/lib/db';
import { classifyUA } from '@/lib/ua';

// 방문·연락 버튼 클릭 기록 (개인정보 없음). 실패해도 사용자 화면에는 영향 없음.
const KINDS = new Set(['page_view', 'click_phone', 'click_kakao']);
const tok = (v: unknown, max = 60) => (typeof v === 'string' ? v.replace(/[^A-Za-z0-9_\-.]/g, '').slice(0, max) || null : null);

export async function POST(req: NextRequest) {
  let b: Record<string, unknown>;
  try { b = JSON.parse((await req.text()).slice(0, 4000)); } catch { return new NextResponse(null, { status: 204 }); }
  if (!KINDS.has(String(b.kind))) return new NextResponse(null, { status: 204 });
  const ua = classifyUA(req.headers.get('user-agent'));
  const path = typeof b.path === 'string' && b.path.startsWith('/') ? b.path.split('?')[0].slice(0, 300) : null;
  const building = typeof b.building_id === 'string' && /^BSN-\d+$/.test(b.building_id) ? b.building_id : null;
  const listing = typeof b.listing_id === 'string' && /^L-\d+$/.test(b.listing_id) ? b.listing_id : null;
  const vid = typeof b.visitor_id === 'string' && /^[a-f0-9-]{8,40}$/.test(b.visitor_id) ? b.visitor_id : null;
  await withAnon((c) => c.query(
    `insert into bsn.page_events (kind, path, building_id, listing_id, qr_code, visitor_id, utm_source, utm_medium, utm_campaign, utm_content, referrer_host, is_bot, is_staff)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [b.kind, path, building, listing, tok(b.qr, 20), vid, tok(b.utm_source), tok(b.utm_medium), tok(b.utm_campaign), tok(b.utm_content),
     tok(b.referrer_host, 100), ua.isBot, req.cookies.has('bsn_session')])).catch(() => {});
  return new NextResponse(null, { status: 204 });
}
