// DB 변경 파일(db/migrations/*.sql)을 순서대로 한 번씩 적용한다. 소유자 계정으로 실행.
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { loadEnv, requireEnv } from './_env.mjs';

loadEnv();
const url = requireEnv('DATABASE_URL_OWNER');
const dir = path.resolve('db/migrations');
const client = new pg.Client({ connectionString: url });
await client.connect();
await client.query(`create table if not exists public.bsn_schema_migrations (
  name text primary key, applied_at timestamptz not null default now())`);
const done = new Set((await client.query('select name from public.bsn_schema_migrations')).rows.map((r) => r.name));
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
for (const f of files) {
  if (done.has(f)) continue;
  const sql = fs.readFileSync(path.join(dir, f), 'utf8');
  process.stdout.write(`적용: ${f} ... `);
  try {
    await client.query('begin');
    await client.query(sql);
    await client.query('insert into public.bsn_schema_migrations (name) values ($1)', [f]);
    await client.query('commit');
    console.log('완료');
  } catch (e) {
    await client.query('rollback');
    console.log('실패');
    console.error(e.message, e.where ?? '', e.position ? `(position ${e.position})` : '');
    process.exit(1);
  }
}
console.log('마이그레이션 최신 상태입니다.');
await client.end();
