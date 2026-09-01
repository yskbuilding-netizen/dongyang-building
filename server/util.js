'use strict';

const PY = 3.305785; // 1평 = 3.305785 m2

const toNum = (v) => {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v).replace(/[,\s원]/g, '');
  if (s === '') return null;
  // "12억3000" / "12억" / "3000만" 형태 지원 (만원 단위로 환산)
  const eok = /^(\d+(?:\.\d+)?)억(?:\s*(\d+(?:\.\d+)?)(?:만)?)?$/.exec(s);
  if (eok) return Number(eok[1]) * 10000 + (eok[2] ? Number(eok[2]) : 0);
  const man = /^(\d+(?:\.\d+)?)만$/.exec(s);
  if (man) return Number(man[1]);
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

const toInt = (v) => {
  const n = toNum(v);
  return n === null ? null : Math.round(n);
};

const toBool = (v) => {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  const s = String(v).trim().toLowerCase();
  if (['1', 'y', 'yes', 'true', 'o', '유', '있음', '가능', '예', '필요'].includes(s)) return 1;
  if (['0', 'n', 'no', 'false', 'x', '무', '없음', '불가', '아니오', '불필요'].includes(s)) return 0;
  return null;
};

const m2ToPy = (m2) => (m2 === null || m2 === undefined ? null : m2 / PY);
const pyToM2 = (py) => (py === null || py === undefined ? null : py * PY);

const nowIso = () => new Date().toISOString();
const today = () => new Date().toISOString().slice(0, 10);

const daysSince = (iso) => {
  if (!iso) return null;
  const t = Date.parse(iso.length <= 10 ? iso + 'T00:00:00Z' : iso);
  if (Number.isNaN(t)) return null;
  return Math.floor((Date.now() - t) / 86400000);
};

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

const parseJson = (s, fallback) => {
  if (s === null || s === undefined || s === '') return fallback;
  if (typeof s !== 'string') return s;
  try { return JSON.parse(s); } catch { return fallback; }
};

// "강남구 논현동", "서울시 강남구 신사동 123-4" 등에서 구/동 추출
const parseRegion = (text) => {
  const out = { sido: null, sigungu: null, dong: null };
  if (!text) return out;
  const s = String(text).trim();
  const sido = /(서울특별시|서울시|서울|경기도|경기|인천광역시|인천|부산광역시|부산|대구|대전|광주|울산|세종|강원|충북|충남|전북|전남|경북|경남|제주)/.exec(s);
  if (sido) out.sido = sido[1].startsWith('서울') ? '서울' : sido[1];
  const SIDO_WORDS = /^(서울시|서울특별시|인천광역시|부산광역시|대구광역시|대전광역시|광주광역시|울산광역시|세종특별자치시)$/;
  const cands = [...s.matchAll(/([가-힣]{1,6}(?:구|시|군))(?![가-힣])/g)]
    .map((m) => m[1]).filter((w) => !SIDO_WORDS.test(w));
  out.sigungu = cands.find((w) => w.endsWith('구')) || cands[0] || null;
  const dong = /([가-힣0-9]{1,8}(?:동|가|읍|면))(?:\s|$|\d)/.exec(s);
  if (dong) out.dong = dong[1];
  return out;
};

// 표면수익률(%) = 연 월세 / (매매가 - 보증금) * 100
const grossYield = (p) => {
  const price = toNum(p.price_manwon);
  const rent = toNum(p.monthly_rent_manwon);
  if (!price || price <= 0 || rent === null) return null;
  const base = price - (toNum(p.deposit_manwon) || 0);
  if (base <= 0) return null;
  return (rent * 12) / base * 100;
};

// 대지 평당가(만원/평)
const pricePerPy = (p) => {
  const price = toNum(p.price_manwon);
  const py = m2ToPy(toNum(p.land_area_m2));
  if (!price || !py || py <= 0) return null;
  return price / py;
};

const round = (n, d = 1) => (n === null || n === undefined ? null : Math.round(n * 10 ** d) / 10 ** d);

module.exports = {
  PY, toNum, toInt, toBool, m2ToPy, pyToM2, nowIso, today, daysSince,
  clamp, parseJson, parseRegion, grossYield, pricePerPy, round,
};
