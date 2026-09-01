'use strict';

const { toNum, toInt, toBool } = require('./util');

const S = (v) => (v === null || v === undefined || v === '' ? null : String(v).trim());

// [컬럼명, 변환기, 엑셀 가져오기 시 인식할 한글 헤더들]
const PROPERTY_FIELDS = [
  ['code', S, ['매물번호', '관리번호', '번호']],
  ['name', S, ['건물명', '매물명', '명칭']],
  ['status', S, ['상태', '진행상태']],
  ['sido', S, ['시도', '시/도']],
  ['sigungu', S, ['구', '시군구', '자치구']],
  ['dong', S, ['동', '법정동', '행정동']],
  ['address', S, ['주소', '소재지', '지번', '도로명주소']],
  ['zoning', S, ['용도지역']],
  ['main_use', S, ['주용도', '용도', '건물용도']],
  ['land_area_m2', toNum, ['대지면적', '대지면적(㎡)', '토지면적']],
  ['building_area_m2', toNum, ['건축면적', '건축면적(㎡)']],
  ['total_floor_area_m2', toNum, ['연면적', '연면적(㎡)']],
  ['bcr', toNum, ['건폐율']],
  ['far', toNum, ['용적률']],
  ['floors_above', toInt, ['지상층수', '지상', '층수']],
  ['floors_below', toInt, ['지하층수', '지하']],
  ['elevator', toBool, ['엘리베이터', 'E/V', '승강기']],
  ['parking', toInt, ['주차', '주차대수']],
  ['built_year', toInt, ['준공년도', '준공연도', '사용승인']],
  ['price_manwon', toNum, ['매매가', '매매가격', '희망가', '가격', '매도가']],
  ['deposit_manwon', toNum, ['보증금']],
  ['monthly_rent_manwon', toNum, ['월세', '월임대료', '임대료']],
  ['maintenance_manwon', toNum, ['관리비']],
  ['loan_manwon', toNum, ['융자', '대출', '근저당']],
  ['vacancy_rate', toNum, ['공실률']],
  ['vacant_possible', toBool, ['명도', '명도가능', '명도여부']],
  ['subway_min', toInt, ['역세권', '도보', '역도보']],
  ['road_type', S, ['접도', '도로', '도로조건']],
  ['corner', toBool, ['코너', '코너여부']],
  ['seller_name', S, ['매도인', '소유자', '소유주']],
  ['seller_phone', S, ['매도인연락처', '소유자연락처', '연락처']],
  ['sell_reason', S, ['매도사유', '매각사유']],
  ['negotiable', toBool, ['협의가능', '가격협의', '네고']],
  ['urgent', toBool, ['급매', '급매여부']],
  ['memo', S, ['비고', '메모', '특이사항']],
  ['agent_id', toInt, []],
  ['received_at', S, ['접수일', '등록일']],
  ['last_verified_at', S, ['확인일', '최종확인일']],
];

const BUYER_FIELDS = [
  ['name', S, ['고객명', '성함', '이름', '매수인']],
  ['phone', S, ['연락처', '전화', '휴대폰']],
  ['company', S, ['회사', '법인', '소속']],
  ['status', S, ['상태']],
  ['grade', S, ['등급']],
  ['budget_min_manwon', toNum, ['예산최소', '최소예산', '예산하한']],
  ['budget_max_manwon', toNum, ['예산최대', '최대예산', '예산', '예산상한']],
  ['equity_manwon', toNum, ['자기자본', '현금', '보유자금']],
  ['loan_ok', toBool, ['대출', '대출활용', '레버리지']],
  ['purpose', S, ['목적', '매수목적', '투자목적']],
  ['target_yield', toNum, ['목표수익률', '희망수익률', '수익률']],
  ['pref_regions', null, ['선호지역', '희망지역', '관심지역']],
  ['pref_uses', null, ['선호용도', '희망용도']],
  ['land_area_min_py', toNum, ['대지최소', '희망대지최소', '대지최소평']],
  ['land_area_max_py', toNum, ['대지최대', '희망대지최대', '대지최대평']],
  ['total_area_min_py', toNum, ['연면적최소']],
  ['total_area_max_py', toNum, ['연면적최대']],
  ['need_elevator', toBool, ['엘리베이터필요', '엘리베이터']],
  ['need_parking', toInt, ['필요주차', '주차']],
  ['max_built_age', toInt, ['최대연식', '연식']],
  ['need_vacant', toBool, ['명도필요', '명도']],
  ['urgency', S, ['시급도', '급함']],
  ['memo', S, ['비고', '메모', '요구사항']],
  ['agent_id', toInt, []],
  ['last_contact_at', S, ['최근접촉일', '최근연락', '접촉일']],
];

// "강남구 논현동, 서초구" → [{sigungu:'강남구',dong:'논현동'},{sigungu:'서초구'}]
const parseRegionList = (value) => {
  if (value === null || value === undefined || value === '') return [];
  if (Array.isArray(value)) {
    return value
      .map((v) => (typeof v === 'string' ? parseRegionList(v)[0] : v))
      .filter((v) => v && (v.sigungu || v.dong));
  }
  const { parseRegion } = require('./util');
  return String(value)
    .split(/[,/·|]+/)
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk) => {
      const r = parseRegion(chunk);
      if (!r.sigungu && !r.dong) return { sigungu: null, dong: null, raw: chunk };
      return { sigungu: r.sigungu, dong: r.dong };
    })
    .filter((r) => r.sigungu || r.dong);
};

const parseList = (value) => {
  if (value === null || value === undefined || value === '') return [];
  if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean);
  return String(value).split(/[,/·|]+/).map((s) => s.trim()).filter(Boolean);
};

// 요청 body → DB 컬럼값 (허용된 필드만)
function pickFields(body, fields) {
  const out = {};
  for (const [col, conv] of fields) {
    if (!(col in body)) continue;
    const raw = body[col];
    if (col === 'pref_regions') out[col] = JSON.stringify(parseRegionList(raw));
    else if (col === 'pref_uses') out[col] = JSON.stringify(parseList(raw));
    else out[col] = conv ? conv(raw) : S(raw);
  }
  return out;
}

// 엑셀/CSV 헤더 → 내부 컬럼명 자동 매핑
function guessMapping(headers, fields) {
  const norm = (s) => String(s || '').replace(/[\s()㎡\/·.]/g, '').toLowerCase();
  const map = {};
  for (const h of headers) {
    const nh = norm(h);
    if (!nh) continue;
    let hit = null;
    for (const [col, , aliases] of fields) {
      if (nh === norm(col)) { hit = col; break; }
      if (aliases.some((a) => norm(a) === nh)) { hit = col; break; }
    }
    if (!hit) {
      for (const [col, , aliases] of fields) {
        if (aliases.some((a) => nh.includes(norm(a)) || norm(a).includes(nh))) { hit = col; break; }
      }
    }
    if (hit && !Object.values(map).includes(hit)) map[h] = hit;
  }
  return map;
}

module.exports = { PROPERTY_FIELDS, BUYER_FIELDS, pickFields, guessMapping, parseRegionList, parseList };
