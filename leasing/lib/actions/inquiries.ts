'use server';
import { bool, oneOf, runAction, str } from '@/lib/admin';
import { one } from '@/lib/db';

const STATUSES = ['new', 'assigned', 'contacted', 'visit_scheduled', 'visit_done', 'negotiating', 'contracted', 'closed'] as const;

export async function updateInquiry(fd: FormData) {
  const id = str(fd, 'id')!;
  await runAction(`/admin/inquiries/${id}`, async (c) => {
    const cur = await one<{ status: string; is_valid: boolean | null }>(c, 'select status, is_valid from bsn.inquiries where id = $1', [id]);
    if (!cur) throw Object.assign(new Error('문의를 찾을 수 없거나 권한이 없습니다.'), { code: '42501' });
    const status = oneOf(str(fd, 'status'), STATUSES, cur.status as (typeof STATUSES)[number]);
    const validRaw = str(fd, 'is_valid');
    const isValid = validRaw === 'yes' ? true : validRaw === 'no' ? false : null;
    const visitAt = str(fd, 'visit_scheduled_at');
    if (status === 'closed' && !str(fd, 'close_reason')) throw Object.assign(new Error('종료 시 종료 사유를 입력하세요.'), { code: 'P0001' });
    const r = await c.query(`update bsn.inquiries set status=$2, is_valid=$3, close_reason=$4, visit_scheduled_at=$5,
      final_building_id=$6, final_listing_id=$7, contract_result=$8 where id=$1`,
      [id, status, isValid, str(fd, 'close_reason', 300), visitAt ? new Date(`${visitAt}:00+09:00`) : null,
       str(fd, 'final_building_id'), str(fd, 'final_listing_id'), str(fd, 'contract_result', 300)]);
    if (!r.rowCount) throw Object.assign(new Error('수정 권한이 없습니다.'), { code: '42501' });
    if (status !== cur.status) await c.query("insert into bsn.inquiry_events (inquiry_id, staff_id, kind, from_value, to_value) values ($1, bsn.current_staff_id(), 'status', $2, $3)", [id, cur.status, status]);
    if (isValid !== cur.is_valid) await c.query("insert into bsn.inquiry_events (inquiry_id, staff_id, kind, from_value, to_value) values ($1, bsn.current_staff_id(), 'valid', $2, $3)", [id, String(cur.is_valid), String(isValid)]);
    const note = str(fd, 'note', 2000);
    if (note) await c.query('insert into bsn.inquiry_events (inquiry_id, staff_id, kind, note) values ($1, bsn.current_staff_id(), $2, $3)',
      [id, oneOf(str(fd, 'note_kind'), ['note', 'call', 'visit', 'kakao'] as const, 'note'), note]);
    return '상담 기록을 저장했습니다.';
  });
}

export async function assignInquiry(fd: FormData) {
  const id = str(fd, 'id')!;
  await runAction(bool(fd, 'to_list') ? '/admin/inquiries' : `/admin/inquiries/${id}`, async (c) => {
    await c.query('select bsn.assign_inquiry($1, $2, $3)', [id, str(fd, 'staff_id'), str(fd, 'note', 200)]);
    return '담당자를 배정했습니다.';
  });
}
