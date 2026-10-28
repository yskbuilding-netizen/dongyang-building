import { NextResponse, type NextRequest } from 'next/server';
import { requireStaff, staffDb } from '@/lib/auth';
import { one } from '@/lib/db';
import { qrPng, qrSvg } from '@/lib/qr';

export async function GET(req: NextRequest, ctx: RouteContext<'/admin/qr-download/[code]'>) {
  const s = await requireStaff();
  const { code } = await ctx.params;
  const q = await staffDb(s, (c) => one<{ code: string; building_id: string }>(c, 'select code, building_id from bsn.qr_links where code = $1', [code]));
  if (!q) return new NextResponse('Not found', { status: 404 });
  const fmt = req.nextUrl.searchParams.get('format') === 'png' ? 'png' : 'svg';
  const name = `${q.building_id}_${q.code}.${fmt}`;
  const body = fmt === 'png' ? new Uint8Array(await qrPng(q.code)) : await qrSvg(q.code);
  return new NextResponse(body, { headers: {
    'Content-Type': fmt === 'png' ? 'image/png' : 'image/svg+xml',
    'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store',
  } });
}
