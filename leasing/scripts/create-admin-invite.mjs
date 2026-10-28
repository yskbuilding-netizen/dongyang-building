// 최초 운영 관리자 초대 링크 발급 (소유자 계정으로 실행). 이후 직원 초대는 관리자 화면에서 한다.
// 사용: npm run admin:invite -- 이메일 이름
import crypto from 'node:crypto';
import pg from 'pg';
import { loadEnv, requireEnv } from './_env.mjs';

loadEnv();
const [email, ...nameParts] = process.argv.slice(2);
const name = nameParts.join(' ');
if (!email || !name) { console.error('사용법: npm run admin:invite -- admin@bsn.co.kr 홍길동'); process.exit(1); }
const c = new pg.Client({ connectionString: requireEnv('DATABASE_URL_OWNER') });
await c.connect();
const token = crypto.randomBytes(32).toString('base64url');
const hash = crypto.createHash('sha256').update(token).digest('hex');
await c.query('begin');
const s = (await c.query(`insert into bsn.staff (email, name, role, license) values (lower($1), $2, 'admin', 'none')
  on conflict (email) do update set name = excluded.name returning id, status`, [email, name])).rows[0];
if (s.status !== 'invited') { console.error('이미 활성화된 계정입니다.'); await c.query('rollback'); process.exit(1); }
await c.query("update bsn.staff_invites set revoked_at = now() where staff_id = $1 and accepted_at is null and revoked_at is null", [s.id]);
await c.query("insert into bsn.staff_invites (staff_id, token_hash, expires_at) values ($1, $2, now() + interval '3 days')", [s.id, hash]);
await c.query("insert into bsn.staff_account_events (staff_id, event, detail) values ($1, 'invited', '{\"by\":\"cli\",\"role\":\"admin\"}')", [s.id]);
await c.query('commit');
await c.end();
console.log(`초대 링크 (3일 유효, 1회용): ${(process.env.PUBLIC_BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '')}/admin/invite/${token}`);
