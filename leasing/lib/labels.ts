export const SPACE_TYPE: Record<string, string> = {
  office: '사무실', retail: '상가', medical: '병·의원', warehouse: '창고', whole_building: '통건물', other: '기타',
};
export const RELATIONSHIP: Record<string, string> = {
  managed: 'BSN 관리 건물', brokerage: 'BSN 임대 중개', managed_and_brokerage: 'BSN 관리 · 임대 중개',
};
export const PUBLISH: Record<string, string> = {
  draft: '초안', review: '검토 대기', public: '공개', private: '비공개', archived: '보관',
};
export const RECRUIT: Record<string, string> = {
  recruiting: '모집 중', negotiating: '협의 중', contracted: '계약 완료', withdrawn: '모집 철회', hold: '재확인 보류',
};
export const INQ_STATUS: Record<string, string> = {
  new: '신규', assigned: '배정', contacted: '연락 완료', visit_scheduled: '방문 예정', visit_done: '방문 완료',
  negotiating: '협의', contracted: '계약', closed: '종료',
};
export const INQ_KIND: Record<string, string> = {
  listing: '공간 문의', building: '건물 문의', general: '일반 조건 상담', visit_request: '방문 상담 요청',
};
export const MEDIA_CATEGORY: Record<string, string> = {
  exterior: '건물 외관', entrance: '출입구', lobby: '로비', common: '공용부', interior: '내부', facility: '주요 시설', floorplan: '도면', other: '기타',
};
export const USAGE_RIGHTS: Record<string, string> = {
  bsn_owned: 'BSN 촬영·소유', owner_permitted: '건물주 제공(사용 허락)', unconfirmed: '사용 권한 미확인',
};
export const QR_PLACEMENT: Record<string, string> = {
  front_banner: '건물 전면 현수막', lobby_notice: '로비 안내문', brochure: '브로셔', other: '기타 인쇄물',
};
export const LICENSE: Record<string, string> = {
  broker_owner: '개업공인중개사', broker_affiliated: '소속공인중개사', assistant: '중개보조원', none: '해당 없음',
};
export const PERMIT: Record<string, string> = {
  unchecked: '인허가 미확인', confirmed_possible: '담당 기관 확인: 가능', confirmed_impossible: '담당 기관 확인: 불가', conditional: '조건부 (상세 참고)',
};
export const VIOLATION: Record<string, string> = { none: '해당 없음', violation: '위반건축물 해당', unconfirmed: '확인 중' };
export const TASK_KIND: Record<string, string> = {
  stop_external_ads: '외부 광고 중지', remove_print: '인쇄물 정리', recheck_listing: '조건 재확인',
  building_vacancy_cleared: '공실 소진', mandate_ended: '의뢰 종료', other: '기타',
};
export const SIDO = ['서울특별시', '경기도', '인천광역시', '부산광역시', '대구광역시', '광주광역시', '대전광역시', '울산광역시', '세종특별자치시', '강원특별자치도', '충청북도', '충청남도', '전북특별자치도', '전라남도', '경상북도', '경상남도', '제주특별자치도'];
