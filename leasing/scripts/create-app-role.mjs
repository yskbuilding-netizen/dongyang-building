// 앱 접속 전용 로그인 역할(bsn_web)을 만들거나 비밀번호를 갱신한다.
// bsn_web 자체는 권한이 없고(NOINHERIT), 트랜잭션마다 bsn_anon / bsn_staff 로 전환해야만 데이터에 접근한다.
import pg from 'pg';
import { loadEnv, requireEnv } from './_env.mjs';

loadEnv();
const url = requireEnv('DATABASE_URL_OWNER');
const password = requireEnv('APP_DB_PASSWORD');
if (password.length < 16) { console.error('APP_DB_PASSWORD 는 16자 이상이어야 합니다.'); process.exit(1); }
const client = new pg.Client({ connectionString: url });
await client.connect();
const lit = (s) => `'${s.replace(/'/g, "''")}'`;
const exists = (await client.query("select 1 from pg_roles where rolname = 'bsn_web'")).rowCount > 0;
await client.query(`${exists ? 'alter' : 'create'} role bsn_web login noinherit password ${lit(password)}`);
await client.query('grant bsn_anon, bsn_staff to bsn_web');
await client.query("alter role bsn_web set search_path = bsn, public");
console.log(exists ? 'bsn_web 비밀번호를 갱신했습니다.' : 'bsn_web 역할을 만들었습니다.');
await client.end();
