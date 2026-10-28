// 공개 승인 전 검증.
//  legal: 공인중개사법 제18조의2 · 시행령 제17조의2 · 국토부 「중개대상물의 표시·광고 명시사항 세부기준」에 따른 명시사항
//         (항목 구성은 개발 시점 지식 기반이며, 공개 전 BSN 이 현행 고시 원문으로 확인해야 함 — docs/legal-checklist.md)
//  ops  : BSN 운영 필수값
//  warn : 권장 (승인 차단하지 않음)
export type Check = { level: 'legal' | 'ops' | 'warn'; field: string; message: string };

type B = {
  address_display: string; floors_above: number | null; approval_date: string | null; register_use: string | null;
  parking_count: number | null; restroom_note: string | null; violation: string; publish_state: string; mandate_status: string;
};
type L = {
  deal_type: string; space_type: string; deposit_status: string; rent_status: string; mgmt_status: string; mgmt_basis: string | null;
  mgmt_included: string | null; mgmt_excluded: string | null; rent_vat: string; mgmt_vat: string; move_in_kind: string;
  ad_mandate_confirmed: boolean; ad_mandate_valid_until: string | null; last_verified_at: string | null; permit_check: string; allowed_use_note: string | null;
};
type S = { floor_label: string; exclusive_area_m2: number | null; direction: string | null; restroom_note: string | null };
type Settings = {
  brokerage_name: string | null; brokerage_address: string | null; brokerage_phone: string | null;
  brokerage_reg_no: string | null; brokerage_representative: string | null;
};

export function brokerageChecks(st: Settings, production: boolean): Check[] {
  const lvl = production ? 'legal' : 'warn';
  const out: Check[] = [];
  const need: [keyof Settings, string][] = [
    ['brokerage_name', '중개사무소 명칭'], ['brokerage_address', '중개사무소 소재지'], ['brokerage_phone', '중개사무소 연락처'],
    ['brokerage_reg_no', '중개사무소 등록번호'], ['brokerage_representative', '개업공인중개사(법인 대표자) 성명'],
  ];
  for (const [k, label] of need) if (!st[k]) out.push({ level: lvl, field: `settings.${k}`, message: `${label} 미입력 (운영 설정)` });
  return out;
}

export function listingChecks(b: B, l: L, spaces: S[], hasAssignee: boolean, publicPhotoCount: number): Check[] {
  const out: Check[] = [];
  const legal = (field: string, message: string) => out.push({ level: 'legal', field, message });
  const ops = (field: string, message: string) => out.push({ level: 'ops', field, message });
  const warn = (field: string, message: string) => out.push({ level: 'warn', field, message });

  if (!spaces.length) legal('spaces', '연결된 층·호실이 없습니다 (소재지·층 표시 불가)');
  if (!b.address_display?.trim()) legal('building.address_display', '소재지(공개 주소) 미입력');
  for (const s of spaces) {
    if (s.exclusive_area_m2 === null) legal('space.exclusive_area_m2', `${s.floor_label}: 전용면적 미입력`);
    if (!s.direction) legal('space.direction', `${s.floor_label}: 방향 미입력 (기준: 주된 출입구 등 — 고시 확인)`);
  }
  if (l.deposit_status !== 'entered') legal('deposit', '보증금: 확인된 금액 필요 (협의 문구로 대체 불가)');
  if (l.deal_type === '월세' && l.rent_status !== 'entered') legal('rent', '월 차임: 확인된 금액 필요');
  if (!b.register_use && !l.space_type) legal('building.register_use', '중개대상물 종류(용도) 미입력');
  if (!b.register_use) legal('building.register_use', '건축물대장상 용도 미입력');
  if (b.floors_above === null) legal('building.floors_above', '총 층수 미입력');
  if (!b.approval_date) legal('building.approval_date', '사용승인일 등 미입력');
  if (l.move_in_kind === 'unconfirmed') legal('move_in', '입주가능일 미확인');
  if (b.parking_count === null) legal('building.parking_count', '주차대수 미입력 (없으면 0)');
  if (!b.restroom_note && !spaces.some((s) => s.restroom_note)) legal('restroom', '화장실(욕실) 정보 미입력');
  if (l.mgmt_status === 'unentered') legal('mgmt', '관리비 미입력 (없으면 "없음" 선택)');
  if (b.violation === 'unconfirmed') legal('building.violation', '위반건축물 여부 미확인');

  if (!l.ad_mandate_confirmed) ops('ad_mandate', '광고 의뢰 확인 필요');
  if (l.ad_mandate_valid_until && l.ad_mandate_valid_until < new Date().toISOString().slice(0, 10)) ops('ad_mandate_valid_until', '의뢰 유효기간 만료');
  if (!l.last_verified_at) ops('verified', '조건 최종 확인 기록 필요');
  if (!hasAssignee) ops('assignee', '건물 담당자 미지정');
  if (b.mandate_status !== 'active') ops('building.mandate', '건물 의뢰 종료 상태');
  if (l.mgmt_status === 'entered' && !l.mgmt_basis) ops('mgmt_basis', '관리비 산정 방식 미입력 (BSN 운영 기준)');
  if (l.mgmt_status === 'entered' && !l.mgmt_included && !l.mgmt_excluded) ops('mgmt_items', '관리비 포함·별도 항목 미입력 (BSN 운영 기준)');
  if (l.rent_vat === 'unconfirmed') ops('rent_vat', '월세 부가세 적용 여부 미확인');
  if (l.mgmt_status === 'entered' && l.mgmt_vat === 'unconfirmed') ops('mgmt_vat', '관리비 부가세 적용 여부 미확인');
  if (l.allowed_use_note && l.permit_check === 'unchecked') warn('permit', '가능 업종 참고 설명은 "인허가 미확인"으로 함께 표시됩니다');
  if (!publicPhotoCount) warn('photos', '공개 가능한 건물 사진이 없습니다');
  if (b.publish_state !== 'public') warn('building.publish', '건물 페이지가 아직 공개 상태가 아닙니다 (건물도 승인해야 노출)');
  return out;
}

export const blocking = (checks: Check[]) => checks.filter((c) => c.level !== 'warn');
