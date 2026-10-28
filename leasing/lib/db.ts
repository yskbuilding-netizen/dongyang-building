import 'server-only';
import pg from 'pg';
import { env } from './env';
import { logError } from './log';

// 앱은 권한 없는 로그인 역할(bsn_web)로 접속하고, 트랜잭션마다 다음 중 하나로 전환한다.
//  - bsn_anon : 공개 뷰 조회, 문의 접수 함수, 인증 보조 함수만 가능
//  - bsn_staff: RLS 정책 적용. 직원 신원은 app.session_hash 로 DB 가 직접 판정한다.
const globalForPool = globalThis as unknown as { __bsnPool?: pg.Pool };

function pool(): pg.Pool {
  if (!globalForPool.__bsnPool) {
    globalForPool.__bsnPool = new pg.Pool({
      connectionString: env.databaseUrl,
      max: Number(process.env.DB_POOL_MAX ?? 5),
      idleTimeoutMillis: 10_000,
      options: '-c search_path=bsn,public',
    });
    globalForPool.__bsnPool.on('error', (e) => logError('pg pool', e));
  }
  return globalForPool.__bsnPool;
}

pg.types.setTypeParser(20, (v) => Number(v)); // bigint(원 단위 금액)은 안전 범위 내 정수
pg.types.setTypeParser(1700, (v) => Number(v)); // numeric(면적)
pg.types.setTypeParser(1082, (v) => v); // date 는 'YYYY-MM-DD' 문자열 유지

export type Db = pg.PoolClient;

async function run<T>(role: 'bsn_anon' | 'bsn_staff', sessionHash: string | null, fn: (c: Db) => Promise<T>): Promise<T> {
  const c = await pool().connect();
  try {
    await c.query('begin');
    await c.query(`set local role ${role}`);
    await c.query("select set_config('app.session_hash', $1, true)", [sessionHash ?? '']);
    const r = await fn(c);
    await c.query('commit');
    return r;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

export function withAnon<T>(fn: (c: Db) => Promise<T>): Promise<T> {
  return run('bsn_anon', null, fn);
}

export function withStaffSession<T>(sessionHash: string, fn: (c: Db) => Promise<T>): Promise<T> {
  return run('bsn_staff', sessionHash, fn);
}

export async function one<T = Record<string, unknown>>(c: Db, sql: string, params: unknown[] = []): Promise<T | null> {
  const r = await c.query(sql, params);
  return (r.rows[0] as T) ?? null;
}

export async function many<T = Record<string, unknown>>(c: Db, sql: string, params: unknown[] = []): Promise<T[]> {
  const r = await c.query(sql, params);
  return r.rows as T[];
}

/** DB 트리거·함수가 던진 업무 규칙 오류 메시지를 사용자에게 보여줄 수 있는지 */
export function businessError(e: unknown): string | null {
  const err = e as { code?: string; message?: string };
  if (err?.code === '42501' && /row-level security|permission denied/.test(err.message ?? '')) return '권한이 없습니다 (DB 접근 정책에 의해 거부됨).';
  if (err?.code === 'P0001' || err?.code === '42501') return err.message ?? null;
  if (err?.code === '23505') return '이미 존재하는 값입니다.';
  if (err?.code === '23514') return '입력값이 허용 범위를 벗어났습니다.';
  return null;
}
