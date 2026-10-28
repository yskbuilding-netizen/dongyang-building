'use server';
import { amountField, bool, date, dec, int, oneOf, runAction, str } from '@/lib/admin';
import { one } from '@/lib/db';

const RELS = ['managed', 'brokerage', 'managed_and_brokerage'] as const;
const VIOL = ['none', 'violation', 'unconfirmed'] as const;

function buildingValues(fd: FormData) {
  const features = (str(fd, 'features', 600) ?? '').split(/[\n,]/).map((x) => x.trim()).filter(Boolean).slice(0, 12);
  return [
    str(fd, 'name', 80), str(fd, 'address_display', 200), str(fd, 'region_sido', 30), str(fd, 'region_sigungu', 30), str(fd, 'region_dong', 30),
    dec(fd, 'lat'), dec(fd, 'lng'), int(fd, 'floors_above'), int(fd, 'floors_below'), date(fd, 'approval_date'),
    str(fd, 'approval_date_kind', 20) ?? '사용승인일', str(fd, 'register_use', 100), str(fd, 'structure', 100),
    int(fd, 'parking_count'), str(fd, 'parking_note', 300), int(fd, 'elevator_count'), str(fd, 'restroom_note', 300),
    oneOf(str(fd, 'violation'), VIOL, 'unconfirmed'), oneOf(str(fd, 'relationship'), RELS, 'brokerage'), features,
    str(fd, 'transport_note', 500), str(fd, 'surroundings_note', 500), str(fd, 'naver_map_url', 300), str(fd, 'kakao_map_url', 300),
    bool(fd, 'intro_allowed'), str(fd, 'seo_title', 70), str(fd, 'seo_description', 160),
  ];
}
const COLS = `name, address_display, region_sido, region_sigungu, region_dong, lat, lng, floors_above, floors_below, approval_date,
  approval_date_kind, register_use, structure, parking_count, parking_note, elevator_count, restroom_note, violation, relationship,
  features, transport_note, surroundings_note, naver_map_url, kakao_map_url, intro_allowed, seo_title, seo_description`;

function requireBasics(fd: FormData) {
  for (const [k, l] of [['name', '건물명'], ['address_display', '공개 주소'], ['region_sido', '시·도'], ['region_sigungu', '시·군·구']]) {
    if (!str(fd, k)) throw Object.assign(new Error(`${l}은(는) 필수입니다.`), { code: 'P0001' });
  }
}

export async function createBuilding(fd: FormData) {
  await runAction('/admin/buildings', async (c) => {
    requireBasics(fd);
    const vals = buildingValues(fd);
    const ph = vals.map((_, i) => `$${i + 1}`).join(',');
    const r = await one<{ id: string }>(c, `insert into bsn.buildings (${COLS}) values (${ph}) returning id`, vals);
    return { redirect: `/admin/buildings/${r!.id}`, msg: `건물 ${r!.id} 를 등록했습니다. 고정 주소: /buildings/${r!.id}` };
  });
}

export async function updateBuilding(fd: FormData) {
  const id = str(fd, 'id')!;
  await runAction(`/admin/buildings/${id}`, async (c) => {
    requireBasics(fd);
    const vals = buildingValues(fd);
    const sets = COLS.split(',').map((col, i) => `${col.trim()} = $${i + 2}`).join(', ');
    const r = await c.query(`update bsn.buildings set ${sets} where id = $1`, [id, ...vals]);
    if (!r.rowCount) throw Object.assign(new Error('수정 권한이 없습니다 (담당 건물이 아님).'), { code: '42501' });
  });
}

export async function updateBuildingPrivate(fd: FormData) {
  const id = str(fd, 'id')!;
  await runAction(`/admin/buildings/${id}`, async (c) => {
    const r = await c.query(
      `update bsn.building_private set owner_name=$2, owner_phone=$3, owner_email=$4, management_contract_note=$5,
       commission_terms=$6, internal_memo=$7, address_full=$8 where building_id=$1`,
      [id, str(fd, 'owner_name', 60), str(fd, 'owner_phone', 30), str(fd, 'owner_email', 254), str(fd, 'management_contract_note'),
       str(fd, 'commission_terms'), str(fd, 'internal_memo'), str(fd, 'address_full', 300)]);
    if (!r.rowCount) throw Object.assign(new Error('내부 정보 수정 권한이 없습니다.'), { code: '42501' });
    return '내부 정보를 저장했습니다.';
  });
}

export async function setBuildingPublish(fd: FormData) {
  const id = str(fd, 'id')!;
  const state = str(fd, 'state')!;
  await runAction(`/admin/buildings/${id}`, async (c) => {
    const r = await c.query('update bsn.buildings set publish_state = $2 where id = $1', [id, state]);
    if (!r.rowCount) throw Object.assign(new Error('권한이 없습니다.'), { code: '42501' });
    return `건물 게시 상태를 변경했습니다.`;
  });
}

export async function endMandate(fd: FormData) {
  const id = str(fd, 'id')!;
  await runAction(`/admin/buildings/${id}`, async (c) => {
    const keepIntro = bool(fd, 'keep_intro');
    await c.query('update bsn.buildings set intro_allowed = $2 where id = $1', [id, keepIntro]);
    const r = await c.query("update bsn.buildings set mandate_status = 'ended' where id = $1 and mandate_status = 'active'", [id]);
    if (!r.rowCount) throw Object.assign(new Error('이미 종료되었거나 권한이 없습니다.'), { code: 'P0001' });
    return '의뢰 종료 처리: 모집건 철회, 광고·인쇄물 정리 작업을 생성했습니다.';
  });
}

export async function setAssignment(fd: FormData) {
  const id = str(fd, 'id')!;
  await runAction(`/admin/buildings/${id}`, async (c) => {
    const primary = str(fd, 'primary');
    const backups = fd.getAll('backup').map(String).filter((x) => x && x !== primary);
    await c.query('delete from bsn.building_assignments where building_id = $1', [id]);
    if (primary) await c.query("insert into bsn.building_assignments (building_id, staff_id, kind) values ($1, $2, 'primary')", [id, primary]);
    for (const b of backups) await c.query("insert into bsn.building_assignments (building_id, staff_id, kind) values ($1, $2, 'backup')", [id, b]);
    const n = await one<{ n: number }>(c, 'select count(*)::int as n from bsn.building_assignments where building_id = $1', [id]);
    if (n!.n !== (primary ? 1 : 0) + backups.length) throw Object.assign(new Error('담당자 지정은 운영 관리자만 할 수 있습니다.'), { code: '42501' });
    return '담당자를 저장했습니다.';
  });
}

// ─── 공간 ───
export async function saveSpace(fd: FormData) {
  const bid = str(fd, 'building_id')!;
  const sid = str(fd, 'space_id');
  await runAction(`/admin/buildings/${bid}#spaces`, async (c) => {
    const floor = str(fd, 'floor_label', 20);
    if (!floor) throw Object.assign(new Error('층 표시는 필수입니다.'), { code: 'P0001' });
    const order = int(fd, 'floor_order') ?? (/^B(\d+)/i.test(floor) ? -Number(floor.match(/^B(\d+)/i)![1]) : Number(floor.match(/\d+/)?.[0] ?? 0));
    const vals = [floor, order, str(fd, 'unit_name', 40), dec(fd, 'exclusive_area_m2'), dec(fd, 'contract_area_m2'),
      str(fd, 'direction', 50), str(fd, 'restroom_note', 200), str(fd, 'spec_note', 500)];
    if (sid) {
      const r = await c.query(`update bsn.spaces set floor_label=$2, floor_order=$3, unit_name=$4, exclusive_area_m2=$5, contract_area_m2=$6,
        direction=$7, restroom_note=$8, spec_note=$9 where id=$1`, [sid, ...vals]);
      if (!r.rowCount) throw Object.assign(new Error('수정 권한이 없습니다.'), { code: '42501' });
      return `공간 ${sid} 를 저장했습니다.`;
    }
    const r = await one<{ id: string }>(c, `insert into bsn.spaces (building_id, floor_label, floor_order, unit_name, exclusive_area_m2,
      contract_area_m2, direction, restroom_note, spec_note) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`, [bid, ...vals]);
    return `공간 ${r!.id} 를 등록했습니다.`;
  });
}

// ─── 모집건 생성 ───
export async function createListing(fd: FormData) {
  const bid = str(fd, 'building_id')!;
  await runAction(`/admin/buildings/${bid}#listings`, async (c) => {
    const spaces = fd.getAll('space').map(String).filter(Boolean);
    if (!spaces.length) throw Object.assign(new Error('모집건에 포함할 공간을 하나 이상 선택하세요.'), { code: 'P0001' });
    const [ds, dv] = amountField(fd, 'deposit');
    const [rs, rv] = amountField(fd, 'rent');
    const r = await one<{ id: string }>(c, `insert into bsn.listings (building_id, title, space_type, deal_type, deposit_status, deposit_krw, rent_status, rent_krw)
      values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
      [bid, str(fd, 'title', 80), oneOf(str(fd, 'space_type'), ['office', 'retail', 'medical', 'warehouse', 'whole_building', 'other'] as const, 'office'),
       oneOf(str(fd, 'deal_type'), ['월세', '전세', '임대(기타)'] as const, '월세'), ds, dv, rs, rv]);
    for (const s of spaces) await c.query('insert into bsn.listing_spaces (listing_id, space_id) values ($1, $2)', [r!.id, s]);
    await c.query('insert into bsn.listing_private (listing_id) values ($1)', [r!.id]);
    return { redirect: `/admin/listings/${r!.id}`, msg: `모집건 ${r!.id} 를 초안으로 만들었습니다. 조건을 입력하고 검토 요청하세요.` };
  });
}

// ─── 미디어 메타 수정 ───
export async function updateMedia(fd: FormData) {
  const bid = str(fd, 'building_id')!;
  const mid = str(fd, 'media_id')!;
  await runAction(`/admin/buildings/${bid}#media`, async (c) => {
    if (bool(fd, 'delete')) {
      await c.query('delete from bsn.media where id = $1', [mid]);
      return '미디어 기록을 삭제했습니다. (원본 파일은 백업 보존을 위해 저장소에 남아 있습니다)';
    }
    const isRep = bool(fd, 'is_representative');
    if (isRep) await c.query('update bsn.media set is_representative = false where building_id = $1 and space_id is null', [bid]);
    const r = await c.query(`update bsn.media set caption=$2, category=$3, visibility=$4, usage_rights=$5, privacy_reviewed=$6,
      sort_order=$7, shot_date=$8, is_representative=$9, space_id=$10 where id=$1`,
      [mid, str(fd, 'caption', 200), str(fd, 'category'), oneOf(str(fd, 'visibility'), ['public', 'internal'] as const, 'internal'),
       oneOf(str(fd, 'usage_rights'), ['bsn_owned', 'owner_permitted', 'unconfirmed'] as const, 'unconfirmed'), bool(fd, 'privacy_reviewed'),
       int(fd, 'sort_order') ?? 0, date(fd, 'shot_date'), isRep, str(fd, 'space_id')]);
    if (!r.rowCount) throw Object.assign(new Error('수정 권한이 없습니다.'), { code: '42501' });
  });
}

export async function addVideoLink(fd: FormData) {
  const bid = str(fd, 'building_id')!;
  await runAction(`/admin/buildings/${bid}#media`, async (c) => {
    await c.query(`insert into bsn.media (building_id, space_id, kind, category, visibility, usage_rights, video_url, caption, uploaded_by)
      values ($1, $2, 'video_link', 'other', 'internal', 'unconfirmed', $3, $4, bsn.current_staff_id())`,
      [bid, str(fd, 'space_id'), str(fd, 'video_url', 300), str(fd, 'caption', 200)]);
    return '영상 링크를 추가했습니다. 공개 전 사용 권한과 공개 여부를 설정하세요.';
  });
}

// ─── QR ───
export async function createQr(fd: FormData) {
  const bid = str(fd, 'building_id')!;
  const back = str(fd, 'back') ?? `/admin/buildings/${bid}#qr`;
  await runAction(back, async (c) => {
    const r = await one<{ code: string }>(c, `insert into bsn.qr_links (building_id, listing_id, placement, placement_note, campaign_id, created_by)
      values ($1, $2, $3, $4, $5, bsn.current_staff_id()) returning code`,
      [bid, str(fd, 'listing_id'), oneOf(str(fd, 'placement'), ['front_banner', 'lobby_notice', 'brochure', 'other'] as const, 'other'),
       str(fd, 'placement_note', 200), str(fd, 'campaign_id')]);
    return `QR ${r!.code} 를 발급했습니다. 인쇄 전 실제 크기·거리에서 휴대전화로 연결을 확인하세요.`;
  });
}

export async function toggleQr(fd: FormData) {
  const code = str(fd, 'code')!;
  await runAction(str(fd, 'back') ?? '/admin/qr', async (c) => {
    await c.query('update bsn.qr_links set active = $2 where code = $1', [code, bool(fd, 'active')]);
    return `${code} 상태를 변경했습니다. (비활성 코드도 기존 건물로만 연결됩니다)`;
  });
}
