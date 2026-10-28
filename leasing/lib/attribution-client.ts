// 브라우저 측 유입 경로 기록. 개인정보(이름·전화·이메일·문의 내용)는 절대 포함하지 않는다.
export type Touch = {
  source: string; medium: string; campaign?: string; content?: string; qr?: string;
  landing: string; referrer_host?: string; at: string;
};

const FT = 'bsn_ft';
const LT = 'bsn_lt';
const VID = 'bsn_vid';
const clean = (v: string | null) => (v ? v.replace(/[^A-Za-z0-9_\-.]/g, '').slice(0, 60) || undefined : undefined);

function safeGet(k: string): string | null { try { return localStorage.getItem(k); } catch { return null; } }
function safeSet(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* 저장 불가 환경 */ } }

export function visitorId(): string | null {
  let v = safeGet(VID);
  if (!v) {
    v = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : null;
    if (v) safeSet(VID, v);
  }
  return v;
}

/** 현재 URL·리퍼러로부터 유입 정보를 계산. 내부 이동이면 null (기존 값을 덮어쓰지 않음) */
export function currentTouch(): Touch | null {
  const u = new URL(window.location.href);
  const at = new Date().toISOString();
  const landing = u.pathname.slice(0, 200);
  const source = clean(u.searchParams.get('utm_source'));
  if (source) {
    return {
      source, medium: clean(u.searchParams.get('utm_medium')) ?? '(not set)',
      campaign: clean(u.searchParams.get('utm_campaign')), content: clean(u.searchParams.get('utm_content')),
      qr: clean(u.searchParams.get('qr')), landing, at,
    };
  }
  let refHost: string | undefined;
  try { refHost = document.referrer ? new URL(document.referrer).hostname : undefined; } catch { refHost = undefined; }
  if (refHost && refHost !== u.hostname) {
    return { source: clean(refHost) ?? 'referral', medium: 'referral', referrer_host: clean(refHost), landing, at };
  }
  return null;
}

export function recordTouch(): { first: Touch | null; last: Touch | null } {
  const t = currentTouch();
  if (t) {
    if (!safeGet(FT)) safeSet(FT, JSON.stringify(t)); // 최초 유입은 한 번만 기록
    safeSet(LT, JSON.stringify(t));                    // 문의 직전 유입은 새 외부 유입이 있을 때만 갱신
  } else if (!safeGet(FT)) {
    safeSet(FT, JSON.stringify({ source: '(direct)', medium: '(none)', landing: window.location.pathname.slice(0, 200), at: new Date().toISOString() }));
  }
  return readTouches();
}

export function readTouches(): { first: Touch | null; last: Touch | null } {
  const parse = (s: string | null) => { try { return s ? (JSON.parse(s) as Touch) : null; } catch { return null; } };
  return { first: parse(safeGet(FT)), last: parse(safeGet(LT)) };
}

export function sendEvent(kind: 'page_view' | 'click_phone' | 'click_kakao', extra: { building_id?: string; listing_id?: string } = {}) {
  const t = currentTouch();
  const body = JSON.stringify({
    kind, path: window.location.pathname.slice(0, 300), visitor_id: visitorId(),
    utm_source: t?.source, utm_medium: t?.medium, utm_campaign: t?.campaign, utm_content: t?.content,
    qr: t?.qr, referrer_host: t?.referrer_host, ...extra,
  });
  try {
    if (navigator.sendBeacon) navigator.sendBeacon('/api/events', new Blob([body], { type: 'application/json' }));
    else fetch('/api/events', { method: 'POST', body, headers: { 'content-type': 'application/json' }, keepalive: true });
  } catch { /* 측정 실패는 무시 (광고 차단 등으로 측정이 완전하지 않음) */ }
}
