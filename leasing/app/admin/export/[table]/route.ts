import { NextResponse, type NextRequest } from 'next/server';
import { requireAdmin, staffDb } from '@/lib/auth';
import { EXPORT_TABLES } from '@/lib/export-tables';

const csvCell = (v: unknown) => {
  if (v === null || v === undefined) return '';
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  // 스프레드시트 수식 주입 방지
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export async function GET(req: NextRequest, ctx: RouteContext<'/admin/export/[table]'>) {
  const s = await requireAdmin();
  const { table } = await ctx.params;
  const def = EXPORT_TABLES[table];
  if (!def) return new NextResponse('Not found', { status: 404 });
  const rows = await staffDb(s, async (c) => {
    await c.query(`insert into bsn.tasks (kind, title, note, assigned_to, status, done_at, done_by)
      values ('other', $1, $2, bsn.current_staff_id(), 'done', now(), bsn.current_staff_id())`,
      [`데이터 내보내기: ${table}`, def.pii ? '개인정보 포함 데이터 내보내기 — 보관·파기 관리 필요' : null]);
    return (await c.query(`select ${def.cols} from bsn.${table}`)).rows;
  });
  const stamp = new Date().toISOString().slice(0, 10);
  if (req.nextUrl.searchParams.get('format') === 'json') {
    return new NextResponse(JSON.stringify(rows, null, 2), { headers: {
      'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="bsn_${table}_${stamp}.json"`, 'Cache-Control': 'no-store' } });
  }
  const cols = rows[0] ? Object.keys(rows[0]) : [];
  const csv = '﻿' + [cols.join(','), ...rows.map((r) => cols.map((k) => csvCell(r[k])).join(','))].join('\r\n');
  return new NextResponse(csv, { headers: {
    'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="bsn_${table}_${stamp}.csv"`, 'Cache-Control': 'no-store' } });
}
