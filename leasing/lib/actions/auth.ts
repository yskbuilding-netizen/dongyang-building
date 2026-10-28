'use server';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { one, withAnon } from '@/lib/db';
import { decrypt, hashPassword, sha256, verifyPassword, verifyTotp } from '@/lib/crypto';
import { endSession, readSession, startSession } from '@/lib/auth';
import { logError } from '@/lib/log';

async function ipKey() {
  const h = await headers();
  return sha256((h.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown').slice(0, 24);
}
const back = (path: string, err: string) => redirect(`${path}?err=${encodeURIComponent(err)}`);

export async function login(fd: FormData) {
  const email = String(fd.get('email') ?? '').trim().toLowerCase().slice(0, 254);
  const password = String(fd.get('password') ?? '').slice(0, 200);
  const ip = await ipKey();
  const allowed = await withAnon(async (c) =>
    (await one<{ ok: boolean }>(c, 'select bsn.rate_limit_hit($1, 10, 900) as ok', [`login:${ip}:${sha256(email).slice(0, 16)}`]))!.ok);
  if (!allowed) back('/admin/login', '시도 횟수가 많습니다. 15분 후 다시 시도해 주세요.');
  const row = await withAnon((c) => one<{ id: string; role: string; status: string; password_hash: string | null; mfa_enabled: boolean }>(
    c, 'select * from bsn.auth_lookup($1)', [email]));
  const ok = await verifyPassword(password, row?.password_hash ?? null);
  if (!row || !ok || row.status !== 'active') back('/admin/login', '이메일 또는 비밀번호가 올바르지 않거나 사용할 수 없는 계정입니다.');
  await startSession(row!.id, false);
  redirect(row!.role === 'admin' || row!.mfa_enabled ? '/admin/mfa' : '/admin');
}

export async function logout() {
  await endSession();
  redirect('/admin/login');
}

export async function verifyMfa(fd: FormData) {
  const s = await readSession();
  if (!s) redirect('/admin/login');
  const code = String(fd.get('code') ?? '');
  const allowed = await withAnon(async (c) =>
    (await one<{ ok: boolean }>(c, 'select bsn.rate_limit_hit($1, 10, 900) as ok', [`mfa:${s.staffId}`]))!.ok);
  if (!allowed) back('/admin/mfa', '시도 횟수가 많습니다. 15분 후 다시 시도해 주세요.');
  const enc = await withAnon((c) => one<{ s: string | null }>(c, 'select bsn.auth_mfa_secret($1) as s', [s.tokenHash]));
  let valid = false;
  try { valid = !!enc?.s && verifyTotp(decrypt(enc.s), code); } catch (e) { logError('mfa', e); }
  if (!valid) back('/admin/mfa', '인증 코드가 올바르지 않습니다. 휴대전화 시간이 정확한지 확인해 주세요.');
  await withAnon((c) => c.query('select bsn.auth_mark_mfa_verified($1)', [s.tokenHash]));
  redirect('/admin');
}

export async function acceptInvite(fd: FormData) {
  const token = String(fd.get('token') ?? '');
  const pw = String(fd.get('password') ?? '');
  const pw2 = String(fd.get('password2') ?? '');
  const path = `/admin/invite/${encodeURIComponent(token)}`;
  if (pw.length < 12) back(path, '비밀번호는 12자 이상이어야 합니다.');
  if (pw !== pw2) back(path, '비밀번호 확인이 일치하지 않습니다.');
  const hash = await hashPassword(pw);
  const sid = await withAnon((c) => one<{ id: string | null }>(c, 'select bsn.auth_accept_invite($1, $2) as id', [sha256(token), hash]));
  if (!sid?.id) back(path, '초대 링크가 만료되었거나 이미 사용되었습니다.');
  await startSession(sid!.id!, false);
  redirect('/admin/mfa');
}
