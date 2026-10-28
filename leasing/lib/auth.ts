import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { env } from './env';
import { one, withAnon, withStaffSession, type Db } from './db';
import { randomToken, sha256 } from './crypto';

export const SESSION_COOKIE = 'bsn_session';
export const SESSION_HOURS = 12;

export type StaffSession = {
  tokenHash: string;
  staffId: string;
  email: string;
  name: string;
  role: 'admin' | 'agent';
  mfaEnabled: boolean;
  mfaVerified: boolean;
  /** 관리자 권한은 다중 인증을 마친 세션에서만 유효 (DB is_admin() 과 동일 기준) */
  isAdmin: boolean;
};

export async function readSession(): Promise<StaffSession | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const tokenHash = sha256(token);
  const row = await withAnon((c) =>
    one<{ staff_id: string; email: string; name: string; role: 'admin' | 'agent'; mfa_enabled: boolean; mfa_verified: boolean }>(
      c, 'select * from bsn.auth_session($1)', [tokenHash]));
  if (!row) return null;
  return {
    tokenHash, staffId: row.staff_id, email: row.email, name: row.name, role: row.role,
    mfaEnabled: row.mfa_enabled, mfaVerified: row.mfa_verified,
    isAdmin: row.role === 'admin' && row.mfa_enabled && row.mfa_verified,
  };
}

/** 관리자 화면 접근: 로그인 + (관리자 역할이면) 다중 인증 완료 필수 */
export async function requireStaff(): Promise<StaffSession> {
  const s = await readSession();
  if (!s) redirect('/admin/login');
  if ((s.role === 'admin' || s.mfaEnabled) && !s.mfaVerified) redirect('/admin/mfa');
  return s;
}

export async function requireAdmin(): Promise<StaffSession> {
  const s = await requireStaff();
  if (!s.isAdmin) redirect('/admin?denied=1');
  return s;
}

export function staffDb<T>(s: StaffSession, fn: (c: Db) => Promise<T>): Promise<T> {
  return withStaffSession(s.tokenHash, fn);
}

export async function startSession(staffId: string, mfaVerified: boolean) {
  const token = randomToken();
  await withAnon((c) => c.query('select bsn.auth_create_session($1, $2, $3, $4)', [staffId, sha256(token), mfaVerified, SESSION_HOURS]));
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true, secure: env.secureCookies, sameSite: 'lax', path: '/', maxAge: SESSION_HOURS * 3600,
  });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await withAnon((c) => c.query('select bsn.auth_delete_session($1)', [sha256(token)]));
  jar.delete(SESSION_COOKIE);
}
