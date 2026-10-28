'use server';
import { amountField, bool, date, oneOf, runAction, str } from '@/lib/admin';
import { many, one } from '@/lib/db';
import { blocking } from '@/lib/validation';
import { publishChecks } from '@/lib/listing-checks';

const VAT = ['separate', 'included', 'not_applicable', 'unconfirmed'] as const;
const back = (id: string) => `/admin/listings/${id}`;

export async function updateListing(fd: FormData) {
  const id = str(fd, 'id')!;
  await runAction(back(id), async (c) => {
    const [ds, dv] = amountField(fd, 'deposit');
    const [rs, rv] = amountField(fd, 'rent');
    const [ms, mv] = amountField(fd, 'mgmt');
    const moveKind = oneOf(str(fd, 'move_in_kind'), ['immediate', 'date', 'negotiable', 'unconfirmed'] as const, 'unconfirmed');
    const moveDate = moveKind === 'date' ? date(fd, 'move_in_date') : null;
    if (moveKind === 'date' && !moveDate) throw Object.assign(new Error('입주 가능일을 "날짜"로 선택했으면 날짜를 입력하세요.'), { code: 'P0001' });
    const r = await c.query(
      `update bsn.listings set title=$2, space_type=$3, deal_type=$4, deposit_status=$5, deposit_krw=$6, rent_status=$7, rent_krw=$8, rent_vat=$9,
         mgmt_status=$10, mgmt_krw=$11, mgmt_vat=$12, mgmt_basis=$13, mgmt_included=$14, mgmt_excluded=$15, price_negotiable=$16,
         move_in_kind=$17, move_in_date=$18, allowed_use_note=$19, permit_check=$20, permit_check_note=$21, description=$22,
         accept_inquiries_while_negotiating=$23, ad_mandate_confirmed=$24, ad_mandate_ref=$25, ad_mandate_valid_until=$26
       where id=$1`,
      [id, str(fd, 'title', 80), oneOf(str(fd, 'space_type'), ['office', 'retail', 'medical', 'warehouse', 'whole_building', 'other'] as const, 'office'),
       oneOf(str(fd, 'deal_type'), ['월세', '전세', '임대(기타)'] as const, '월세'), ds, dv, rs, rv, oneOf(str(fd, 'rent_vat'), VAT, 'unconfirmed'),
       ms, mv, oneOf(str(fd, 'mgmt_vat'), VAT, 'unconfirmed'), str(fd, 'mgmt_basis', 300), str(fd, 'mgmt_included', 300), str(fd, 'mgmt_excluded', 300),
       bool(fd, 'price_negotiable'), moveKind, moveDate, str(fd, 'allowed_use_note', 300),
       oneOf(str(fd, 'permit_check'), ['unchecked', 'confirmed_possible', 'confirmed_impossible', 'conditional'] as const, 'unchecked'),
       str(fd, 'permit_check_note', 300), str(fd, 'description', 2000), bool(fd, 'accept_inquiries_while_negotiating'),
       bool(fd, 'ad_mandate_confirmed'), str(fd, 'ad_mandate_ref', 300), date(fd, 'ad_mandate_valid_until')]);
    if (!r.rowCount) throw Object.assign(new Error('수정 권한이 없습니다 (담당 건물이 아님).'), { code: '42501' });
    if (bool(fd, 'verify_now')) await c.query('update bsn.listings set last_verified_at = now() where id = $1', [id]);
    return bool(fd, 'verify_now') ? '저장하고 조건 확인 기록을 남겼습니다. 공개 중이면 즉시 반영됩니다.' : '저장했습니다. 공개 중이면 즉시 반영됩니다.';
  });
}

export async function setListingSpaces(fd: FormData) {
  const id = str(fd, 'id')!;
  await runAction(back(id), async (c) => {
    const want = new Set(fd.getAll('space').map(String).filter(Boolean));
    if (!want.size) throw Object.assign(new Error('공간을 하나 이상 선택하세요.'), { code: 'P0001' });
    const have = new Set((await many<{ space_id: string }>(c, 'select space_id from bsn.listing_spaces where listing_id = $1', [id])).map((x) => x.space_id));
    for (const s of have) if (!want.has(s)) await c.query('delete from bsn.listing_spaces where listing_id = $1 and space_id = $2', [id, s]);
    for (const s of want) if (!have.has(s)) await c.query('insert into bsn.listing_spaces (listing_id, space_id) values ($1, $2)', [id, s]);
    return '공간 구성을 저장했습니다.';
  });
}

export async function updateListingPrivate(fd: FormData) {
  const id = str(fd, 'id')!;
  await runAction(back(id), async (c) => {
    await c.query(`insert into bsn.listing_private (listing_id, negotiation_floor_note, commission_note, internal_memo) values ($1,$2,$3,$4)
      on conflict (listing_id) do update set negotiation_floor_note=excluded.negotiation_floor_note, commission_note=excluded.commission_note, internal_memo=excluded.internal_memo`,
      [id, str(fd, 'negotiation_floor_note'), str(fd, 'commission_note'), str(fd, 'internal_memo')]);
    return '내부 정보를 저장했습니다.';
  });
}

export async function verifyListing(fd: FormData) {
  const id = str(fd, 'id')!;
  await runAction(back(id), async (c) => {
    await c.query('update bsn.listings set last_verified_at = now() where id = $1', [id]);
    const l = await one<{ recruit_state: string; next_verify_due: string }>(c, 'select recruit_state, next_verify_due from bsn.listings where id = $1', [id]);
    if (bool(fd, 'release_hold') && l?.recruit_state === 'hold') {
      await c.query("select bsn.set_recruit_state($1, 'recruiting')", [id]);
      return '조건을 재확인하고 보류를 해제했습니다.';
    }
    return '조건 확인을 기록했습니다.';
  });
}

export async function setListingPublish(fd: FormData) {
  const id = str(fd, 'id')!;
  const state = oneOf(str(fd, 'state'), ['draft', 'review', 'public', 'private', 'archived'] as const, 'draft');
  await runAction(back(id), async (c) => {
    if (state === 'public' || state === 'review') {
      const bad = blocking(await publishChecks(c, id));
      if (bad.length) throw Object.assign(new Error(`필수값이 부족해 ${state === 'public' ? '공개할' : '검토 요청할'} 수 없습니다: ${bad.map((x) => x.message).join(' / ')}`), { code: 'P0001' });
    }
    await c.query('update bsn.listings set publish_state = $2 where id = $1', [id, state]);
    return state === 'public' ? '승인·공개했습니다. 전체 목록과 건물 페이지에 즉시 반영됩니다.' : '게시 상태를 변경했습니다.';
  });
}

export async function setRecruitState(fd: FormData) {
  const id = str(fd, 'id')!;
  const state = oneOf(str(fd, 'state'), ['recruiting', 'negotiating', 'contracted', 'withdrawn', 'hold'] as const, 'recruiting');
  await runAction(back(id), async (c) => {
    await c.query('select bsn.set_recruit_state($1, $2, $3)', [id, state, str(fd, 'reason', 200)]);
    if (state === 'contracted') {
      const held = await many<{ id: string }>(c, "select id from bsn.listings where hold_reason like $1", [`%(${id})%`]);
      return `계약 완료 처리했습니다. 활성 목록에서 즉시 제외됩니다.${held.length ? ` 겹치는 모집건 ${held.map((h) => h.id).join(', ')} 은(는) 재확인 보류로 전환되었습니다.` : ''} 외부 광고·인쇄물 정리 작업을 확인하세요.`;
    }
    return '모집 상태를 변경했습니다.';
  });
}
