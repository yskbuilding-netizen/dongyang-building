import 'server-only';
import crypto from 'node:crypto';
import { env } from './env';

export const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

// 비밀번호: scrypt (N=2^15, r=8, p=1)
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export function hashPassword(pw: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  return new Promise((res, rej) =>
    crypto.scrypt(pw, salt, 32, SCRYPT, (e, key) =>
      e ? rej(e) : res(`scrypt$${SCRYPT.N}$${salt.toString('base64')}$${key.toString('base64')}`)));
}
export function verifyPassword(pw: string, stored: string | null): Promise<boolean> {
  // 계정이 없어도 같은 시간을 쓰도록 더미 해시로 계산
  const s = stored ?? 'scrypt$32768$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
  const [alg, n, salt, key] = s.split('$');
  if (alg !== 'scrypt') return Promise.resolve(false);
  const expected = Buffer.from(key, 'base64');
  return new Promise((res) =>
    crypto.scrypt(pw, Buffer.from(salt, 'base64'), expected.length, { ...SCRYPT, N: Number(n) }, (e, k) =>
      res(!e && stored !== null && crypto.timingSafeEqual(k, expected))));
}

function key(purpose: string) {
  return crypto.createHash('sha256').update(`${purpose}:${env.appSecret}`).digest();
}

export function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key('enc'), iv);
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString('base64url')).join('.');
}
export function decrypt(enc: string): string {
  const [iv, tag, data] = enc.split('.').map((s) => Buffer.from(s, 'base64url'));
  const d = crypto.createDecipheriv('aes-256-gcm', key('enc'), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(data), d.final()]).toString('utf8');
}

/** 중복 문의 확인용: 전화번호 원문 없이 비교할 수 있는 HMAC */
export function phoneHash(phone: string): string {
  return crypto.createHmac('sha256', key('phone')).update(phone.replace(/\D/g, '')).digest('hex');
}

/** 폼 발급 시각 서명 (스팸 방지: 너무 빠른 제출 거부) */
export function signFormIssue(ts: number): string {
  return `${ts}.${crypto.createHmac('sha256', key('form')).update(String(ts)).digest('base64url').slice(0, 22)}`;
}
export function verifyFormIssue(v: string): number | null {
  const [ts, sig] = v.split('.');
  const t = Number(ts);
  if (!Number.isFinite(t)) return null;
  const good = signFormIssue(t).split('.')[1];
  return sig && sig.length === good.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good)) ? t : null;
}

/** 공유용 단기 서명 (비공개 파일 만료 링크) */
export function signExpiring(payload: string, ttlSeconds: number): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = crypto.createHmac('sha256', key('file')).update(`${payload}.${exp}`).digest('base64url');
  return `${exp}.${sig}`;
}
export function verifyExpiring(payload: string, token: string): boolean {
  const [exp, sig] = token.split('.');
  if (!exp || !sig || Number(exp) < Date.now() / 1000) return false;
  const good = crypto.createHmac('sha256', key('file')).update(`${payload}.${exp}`).digest('base64url');
  return sig.length === good.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good));
}

// ─── TOTP (RFC 6238, SHA-1, 30초, 6자리) ───
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32Encode(buf: Buffer): string {
  let bits = 0, value = 0, out = '';
  for (const b of buf) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
function base32Decode(s: string): Buffer {
  let bits = 0, value = 0; const out: number[] = [];
  for (const ch of s.replace(/=+$/, '').toUpperCase()) {
    const i = B32.indexOf(ch); if (i < 0) continue;
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
export function totpCode(secretB32: string, t = Date.now(), step = 0): string {
  const counter = Math.floor(t / 1000 / 30) + step;
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', base32Decode(secretB32)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const code = ((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).toString();
  return code.padStart(6, '0');
}
export function verifyTotp(secretB32: string, code: string): boolean {
  const c = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return false;
  return [-1, 0, 1].some((s) => crypto.timingSafeEqual(Buffer.from(totpCode(secretB32, Date.now(), s)), Buffer.from(c)));
}
export const newTotpSecret = () => base32Encode(crypto.randomBytes(20));
