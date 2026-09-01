'use strict';

const { isAdjacent } = require('./regions');
const { toNum, m2ToPy, clamp, parseJson, daysSince, grossYield, round } = require('./util');

const BASE_WEIGHTS = { price: 30, region: 25, yield: 15, size: 15, use: 8, condition: 7 };

// 매수 목적별 가중치 보정 계수
const PURPOSE_FACTOR = {
  임대수익: { yield: 1.7, price: 1.0, region: 0.9, size: 0.8, use: 0.9, condition: 1.0 },
  시세차익: { yield: 0.4, price: 1.1, region: 1.4, size: 1.1, use: 0.9, condition: 0.9 },
  사옥: { yield: 0.3, price: 1.0, region: 1.2, size: 1.3, use: 1.6, condition: 1.3 },
  자산배분: { yield: 1.1, price: 1.1, region: 1.0, size: 0.9, use: 0.9, condition: 1.0 },
  개발: { yield: 0.2, price: 1.1, region: 1.3, size: 1.5, use: 0.8, condition: 0.6 },
};

const normalize = (w) => {
  const sum = Object.values(w).reduce((a, b) => a + b, 0) || 1;
  const out = {};
  for (const [k, v] of Object.entries(w)) out[k] = (v / sum) * 100;
  return out;
};

const weightsFor = (buyer, baseWeights) => {
  const base = { ...BASE_WEIGHTS, ...(baseWeights || {}) };
  const f = PURPOSE_FACTOR[buyer.purpose];
  if (!f) return normalize(base);
  const adj = {};
  for (const k of Object.keys(base)) adj[k] = base[k] * (f[k] ?? 1);
  return normalize(adj);
};

/* ---------- 개별 항목 점수 (0~100) ---------- */

function scorePrice(prop, buyer) {
  const price = toNum(prop.price_manwon);
  const min = toNum(buyer.budget_min_manwon);
  const max = toNum(buyer.budget_max_manwon);
  if (price === null) return { score: 45, label: '매매가 미입력', level: 'na' };
  if (max === null && min === null) return { score: 60, label: '예산 미입력', level: 'na' };
  const hi = max ?? min * 1.3;
  const lo = min ?? hi * 0.6;
  if (price > hi) {
    const over = (price - hi) / hi;
    return {
      score: clamp(100 - over * 250, 0, 100),
      label: `예산 대비 ${Math.round(over * 100)}% 초과`,
      level: over <= 0.1 ? 'warn' : 'bad',
    };
  }
  if (price < lo) {
    const under = (lo - price) / lo;
    return {
      score: clamp(100 - under * 90, 30, 100),
      label: `예산 하한보다 ${Math.round(under * 100)}% 저렴`,
      level: 'ok',
    };
  }
  return { score: 100, label: '예산 범위 내', level: 'good' };
}

function scoreRegion(prop, buyer) {
  const prefs = parseJson(buyer.pref_regions, []) || [];
  if (!prefs.length) return { score: 60, label: '선호지역 미입력', level: 'na' };
  let best = { score: 0, label: '선호지역 밖', level: 'bad' };
  for (const p of prefs) {
    const gu = (p.sigungu || '').trim();
    const dong = (p.dong || '').trim();
    let s = 0; let label = '';
    if (dong && prop.dong && prop.dong === dong && (!gu || prop.sigungu === gu)) {
      s = 100; label = `${dong} 선호지역 일치`;
    } else if (gu && prop.sigungu === gu) {
      s = dong ? 78 : 100; label = dong ? `${gu} 내 (희망 ${dong} 아님)` : `${gu} 선호지역 일치`;
    } else if (gu && isAdjacent(gu, prop.sigungu)) {
      s = 52; label = `${gu} 인접 (${prop.sigungu || '-'})`;
    } else if (prop.sido && prop.sido === '서울') {
      s = 18; label = '서울 내 다른 지역';
    }
    if (s > best.score) best = { score: s, label, level: s >= 90 ? 'good' : s >= 50 ? 'ok' : 'bad' };
  }
  return best;
}

function scoreYield(prop, buyer) {
  const y = grossYield(prop);
  const target = toNum(buyer.target_yield);
  if (y === null) return { score: 45, label: '임대수익 정보 없음', level: 'na' };
  if (target === null) {
    return { score: clamp((y / 4.5) * 100, 20, 100), label: `수익률 ${round(y, 2)}%`, level: y >= 4 ? 'good' : 'ok' };
  }
  if (y >= target) return { score: 100, label: `수익률 ${round(y, 2)}% (목표 ${target}% 충족)`, level: 'good' };
  const gap = (target - y) / target;
  return {
    score: clamp(100 - gap * 200, 0, 100),
    label: `수익률 ${round(y, 2)}% (목표 ${target}% 미달)`,
    level: gap <= 0.15 ? 'warn' : 'bad',
  };
}

function rangeScore(value, min, max, underPenalty, overPenalty) {
  if (value === null || value === undefined) return null;
  if (min === null && max === null) return null;
  if (min !== null && value < min) return clamp(100 - ((min - value) / min) * underPenalty, 0, 100);
  if (max !== null && value > max) return clamp(100 - ((value - max) / max) * overPenalty, 0, 100);
  return 100;
}

function scoreSize(prop, buyer) {
  const landPy = m2ToPy(toNum(prop.land_area_m2));
  const totalPy = m2ToPy(toNum(prop.total_floor_area_m2));
  const parts = [];
  const land = rangeScore(landPy, toNum(buyer.land_area_min_py), toNum(buyer.land_area_max_py), 200, 110);
  const total = rangeScore(totalPy, toNum(buyer.total_area_min_py), toNum(buyer.total_area_max_py), 180, 100);
  if (land !== null) parts.push({ s: land, w: 1.4, t: `대지 ${Math.round(landPy)}평` });
  if (total !== null) parts.push({ s: total, w: 1, t: `연면적 ${Math.round(totalPy)}평` });
  if (!parts.length) {
    if (landPy === null && (buyer.land_area_min_py || buyer.land_area_max_py)) {
      return { score: 45, label: '면적 정보 없음', level: 'na' };
    }
    return { score: 65, label: '희망 면적 미입력', level: 'na' };
  }
  const sum = parts.reduce((a, p) => a + p.s * p.w, 0) / parts.reduce((a, p) => a + p.w, 0);
  return {
    score: sum,
    label: parts.map((p) => p.t).join(' / ') + (sum >= 95 ? ' 조건 충족' : ' 조건 일부 벗어남'),
    level: sum >= 95 ? 'good' : sum >= 60 ? 'ok' : 'bad',
  };
}

function scoreUse(prop, buyer) {
  const uses = parseJson(buyer.pref_uses, []) || [];
  if (!uses.length) return { score: 70, label: '선호 용도 미입력', level: 'na' };
  const use = (prop.main_use || '').trim();
  if (!use) return { score: 50, label: '매물 용도 미입력', level: 'na' };
  if (uses.some((u) => use.includes(u) || u.includes(use))) {
    return { score: 100, label: `희망 용도(${use}) 일치`, level: 'good' };
  }
  return { score: 30, label: `희망 용도 불일치 (${use})`, level: 'bad' };
}

function scoreCondition(prop, buyer) {
  const items = [];
  if (buyer.need_elevator) {
    items.push(prop.elevator ? { s: 100, t: 'E/V 있음' } : { s: 20, t: 'E/V 없음(요구사항)' });
  }
  const needP = toNum(buyer.need_parking);
  if (needP) {
    const p = toNum(prop.parking);
    if (p === null) items.push({ s: 55, t: '주차 정보 없음' });
    else items.push(p >= needP ? { s: 100, t: `주차 ${p}대` } : { s: clamp((p / needP) * 100, 10, 95), t: `주차 ${p}대(희망 ${needP}대)` });
  }
  const maxAge = toNum(buyer.max_built_age);
  if (maxAge) {
    const by = toNum(prop.built_year);
    if (!by) items.push({ s: 55, t: '준공연도 없음' });
    else {
      const age = new Date().getFullYear() - by;
      items.push(age <= maxAge ? { s: 100, t: `준공 ${by}년(${age}년차)` } : { s: clamp(100 - (age - maxAge) * 6, 10, 95), t: `준공 ${by}년(희망 ${maxAge}년 이내)` });
    }
  }
  if (buyer.need_vacant) {
    items.push(prop.vacant_possible ? { s: 100, t: '명도 가능' } : { s: 25, t: '명도 어려움(요구사항)' });
  }
  if (!items.length) return { score: 75, label: '세부 조건 없음', level: 'na' };
  const avg = items.reduce((a, i) => a + i.s, 0) / items.length;
  return {
    score: avg,
    label: items.map((i) => i.t).join(', '),
    level: avg >= 90 ? 'good' : avg >= 60 ? 'ok' : 'bad',
  };
}

/* ---------- 보정 (가감점) ---------- */
function adjustments(prop, buyer, settings, parts) {
  const list = [];
  // 선호지역을 명시한 고객인데 지역이 크게 벗어나면 순위를 낮춘다
  if (parts && parts.region.level !== 'na' && parts.region.score < 40) {
    list.push({ delta: -6, label: '선호지역 벗어남' });
  }
  if (prop.urgent) list.push({ delta: 3, label: '급매' });
  if (prop.negotiable) list.push({ delta: 2, label: '가격 협의 가능' });
  if (buyer.urgency === '높음') list.push({ delta: 2, label: '고객 매수 시급' });
  const stale = daysSince(prop.last_verified_at || prop.updated_at);
  if (stale !== null && stale > (settings?.stalePropertyDays ?? 30) * 2) {
    list.push({ delta: -4, label: `매물 확인 ${stale}일 경과` });
  }
  if (prop.vacancy_rate !== null && prop.vacancy_rate !== undefined && toNum(prop.vacancy_rate) >= 30) {
    list.push({ delta: -3, label: `공실률 ${toNum(prop.vacancy_rate)}%` });
  }
  return list;
}

/* ---------- 종합 ---------- */
function scoreMatch(prop, buyer, settings) {
  const w = weightsFor(buyer, settings?.weights);
  const parts = {
    price: scorePrice(prop, buyer),
    region: scoreRegion(prop, buyer),
    yield: scoreYield(prop, buyer),
    size: scoreSize(prop, buyer),
    use: scoreUse(prop, buyer),
    condition: scoreCondition(prop, buyer),
  };
  let total = 0;
  const breakdown = [];
  for (const [key, part] of Object.entries(parts)) {
    const weighted = (part.score * w[key]) / 100;
    total += weighted;
    breakdown.push({ key, score: round(part.score, 0), weight: round(w[key], 1), weighted: round(weighted, 1), label: part.label, level: part.level });
  }
  const adjs = adjustments(prop, buyer, settings, parts);
  const adjSum = adjs.reduce((a, x) => a + x.delta, 0);
  const score = clamp(total + adjSum, 0, 100);

  // 하드 컷: 예산을 크게 초과하면 후보에서 제외
  const overLimit = settings?.budgetOverLimit ?? 0.3;
  const max = toNum(buyer.budget_max_manwon);
  const price = toNum(prop.price_manwon);
  const excluded = max !== null && price !== null && price > max * (1 + overLimit);

  return {
    score: round(score, 1),
    excluded,
    excludeReason: excluded ? `예산 상한 ${Math.round(overLimit * 100)}% 초과` : null,
    breakdown,
    adjustments: adjs,
    weights: w,
  };
}

const LABELS = { price: '가격', region: '지역', yield: '수익률', size: '규모', use: '용도', condition: '조건' };

module.exports = { scoreMatch, BASE_WEIGHTS, LABELS, weightsFor };
