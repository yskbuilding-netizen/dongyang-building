import 'server-only';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireStaff, staffDb, type StaffSession } from './auth';
import { businessError, type Db } from './db';
import { logError } from './log';

export function flashUrl(back: string, ok: boolean, msg: string) {
  const u = new URL(back, 'http://x');
  u.searchParams.delete('ok'); u.searchParams.delete('err');
  u.searchParams.set(ok ? 'ok' : 'err', msg.slice(0, 300));
  return u.pathname + u.search + u.hash;
}

/**
 * 관리자 폼 처리 공통: 로그인 확인 → 직원 역할(RLS 적용) 트랜잭션 실행 → 결과 메시지와 함께 되돌아가기.
 * 권한 판단은 DB 정책·트리거가 최종 수행하므로, 화면에서 버튼을 숨기지 않은 경우에도 거부된다.
 */
export async function runAction(back: string, fn: (c: Db, s: StaffSession) => Promise<string | void | { redirect: string; msg?: string }>) {
  const s = await requireStaff();
  let dest = back, ok = true, msg = '저장했습니다.';
  try {
    const r = await staffDb(s, (c) => fn(c, s));
    if (typeof r === 'string') msg = r;
    else if (r && typeof r === 'object') { dest = r.redirect; if (r.msg) msg = r.msg; }
  } catch (e) {
    ok = false;
    msg = businessError(e) ?? '처리하지 못했습니다. 입력값과 권한을 확인해 주세요.';
    if (!businessError(e)) logError(`admin:${back}`, e);
  }
  // 공개 화면은 요청마다 DB 를 읽으므로(캐시 없음) 즉시 반영되며, 혹시 모를 라우터 캐시도 무효화한다
  revalidatePath('/', 'layout');
  redirect(flashUrl(dest, ok, msg));
}

// ─── FormData 파싱 ───
export const str = (fd: FormData, k: string, max = 2000): string | null => {
  const v = fd.get(k);
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
};
export const int = (fd: FormData, k: string): number | null => {
  const v = str(fd, k);
  if (v === null) return null;
  const n = Number(v.replace(/[,\s원]/g, ''));
  if (!Number.isFinite(n)) throw Object.assign(new Error(`${k}: 숫자가 아닙니다`), { code: 'P0001' });
  return Math.round(n);
};
export const dec = (fd: FormData, k: string): number | null => {
  const v = str(fd, k);
  if (v === null) return null;
  const n = Number(v.replace(/[,\s]/g, ''));
  if (!Number.isFinite(n)) throw Object.assign(new Error(`${k}: 숫자가 아닙니다`), { code: 'P0001' });
  return n;
};
export const bool = (fd: FormData, k: string) => fd.get(k) === 'on' || fd.get(k) === 'true';
export const date = (fd: FormData, k: string) => {
  const v = str(fd, k);
  return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
};

/** 금액: 상태 + 원 단위 값. '입력됨' 이면 숫자 필수(0 허용), 그 외 상태면 값은 비운다. */
export function amountField(fd: FormData, prefix: string): [string, number | null] {
  const status = str(fd, `${prefix}_status`) ?? 'unentered';
  if (!['entered', 'free', 'unconfirmed', 'unentered'].includes(status)) throw Object.assign(new Error('금액 상태 오류'), { code: 'P0001' });
  const v = int(fd, `${prefix}_krw`);
  if (status === 'entered') {
    if (v === null) throw Object.assign(new Error('금액을 "입력됨"으로 선택했으면 원 단위 금액을 입력해야 합니다 (0원도 입력).'), { code: 'P0001' });
    if (v < 0) throw Object.assign(new Error('금액은 0 이상이어야 합니다.'), { code: 'P0001' });
    return [status, v];
  }
  return [status, null];
}

export function oneOf<T extends string>(v: string | null, allowed: readonly T[], fallback: T): T {
  return v && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}
