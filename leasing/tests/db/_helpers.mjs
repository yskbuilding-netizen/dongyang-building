// DB 통합 테스트 공용: 테스트 전용 DB(bsn_test)를 매번 초기화하고 실제 마이그레이션을 적용한다.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import pg from 'pg';

export const OWNER_URL = process.env.TEST_DATABASE_URL_OWNER ?? 'postgres://bsn_owner:owner_dev_pw@127.0.0.1:5432/bsn_test';
export const WEB_URL = process.env.TEST_DATABASE_URL ?? 'postgres://bsn_web:web_dev_password_123456@127.0.0.1:5432/bsn_test';

export async function resetDb() {
  const c = new pg.Client({ connectionString: OWNER_URL });
  await c.connect();
  if (!/bsn_test/.test(OWNER_URL)) throw new Error('테스트는 bsn_test DB 에서만 실행');
  await c.query('drop schema if exists bsn cascade; drop table if exists public.bsn_schema_migrations;');
  await c.end();
  execFileSync('node', ['scripts/migrate.mjs'], { env: { ...process.env, DATABASE_URL_OWNER: OWNER_URL }, stdio: 'pipe' });
}

export async function owner() {
  const c = new pg.Client({ connectionString: OWNER_URL });
  await c.connect();
  await c.query('set search_path = bsn, public');
  return c;
}

/** 앱과 같은 방식: bsn_web 로 접속 → 트랜잭션마다 역할 전환 + 세션 해시 설정 */
export async function asRole(role, sessionHash, fn) {
  const c = new pg.Client({ connectionString: WEB_URL });
  await c.connect();
  try {
    await c.query('begin');
    await c.query(`set local role ${role}`);
    await c.query("select set_config('app.session_hash', $1, true)", [sessionHash ?? '']);
    const r = await fn(c);
    await c.query('commit');
    return r;
  } catch (e) { await c.query('rollback').catch(() => {}); throw e; }
  finally { await c.end(); }
}
export const anon = (fn) => asRole('bsn_anon', null, fn);
export const staff = (hash, fn) => asRole('bsn_staff', hash, fn);

export async function makeStaff(o, { email, role = 'agent', mfa = role === 'admin', license = 'broker_affiliated', available = true }) {
  const s = (await o.query(`insert into bsn.staff (email, name, role, status, license, mfa_enabled, mfa_secret_enc, available, activated_at)
    values ($1, $1, $2, 'active', $3, $4, $5, $6, now()) returning id`, [email, role, license, mfa, mfa ? 'x' : null, available])).rows[0].id;
  const hash = crypto.randomBytes(16).toString('hex');
  await o.query("insert into bsn.sessions (token_hash, staff_id, mfa_verified, expires_at) values ($1, $2, $3, now() + interval '1 hour')", [hash, s, mfa]);
  return { id: s, hash };
}

/** 공개 가능한 건물 + 공간 + 모집건 픽스처 (관리자 세션으로 승인) */
export async function fixtureBuilding(adminHash, agentId, { spaces = [['2F', 2, 100]], name = 'T빌딩', gu = '테스트구' } = {}) {
  return staff(adminHash, async (c) => {
    const b = (await c.query(`insert into bsn.buildings (name, address_display, region_sido, region_sigungu, relationship, floors_above, approval_date,
      register_use, parking_count, restroom_note, violation) values ($1, '테스트 주소', '서울특별시', $2, 'brokerage', 5, '2010-01-01', '업무시설', 1, '공용', 'none') returning id`, [name, gu])).rows[0].id;
    await c.query("delete from bsn.building_assignments where building_id = $1", [b]);
    if (agentId) await c.query("insert into bsn.building_assignments (building_id, staff_id, kind) values ($1, $2, 'primary')", [b, agentId]);
    await c.query("update bsn.buildings set publish_state = 'review' where id = $1", [b]);
    await c.query("update bsn.buildings set publish_state = 'public' where id = $1", [b]);
    const sp = [];
    for (const [f, o, a] of spaces) sp.push((await c.query("insert into bsn.spaces (building_id, floor_label, floor_order, exclusive_area_m2, direction) values ($1,$2,$3,$4,'남') returning id", [b, f, o, a])).rows[0].id);
    return { b, sp };
  });
}

export async function fixtureListing(adminHash, b, spaceIds, { deposit = 10_000_000, rent = 1_000_000, type = 'office' } = {}) {
  return staff(adminHash, async (c) => {
    const l = (await c.query(`insert into bsn.listings (building_id, space_type, deposit_status, deposit_krw, rent_status, rent_krw, move_in_kind, mgmt_status)
      values ($1, $2, 'entered', $3, 'entered', $4, 'immediate', 'free') returning id`, [b, type, deposit, rent])).rows[0].id;
    for (const s of spaceIds) await c.query('insert into bsn.listing_spaces (listing_id, space_id) values ($1, $2)', [l, s]);
    await c.query("update bsn.listings set ad_mandate_confirmed = true, last_verified_at = now(), publish_state = 'review' where id = $1", [l]);
    await c.query("update bsn.listings set publish_state = 'public' where id = $1", [l]);
    return l;
  });
}

export function inquiryPayload(o = {}) {
  return { idempotency_key: crypto.randomUUID(), kind: 'building', contact_phone: '010-0000-0000', consent_version: 'draft-0', ...o };
}
