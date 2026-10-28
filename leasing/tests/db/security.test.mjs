import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { anon, fixtureBuilding, fixtureListing, inquiryPayload, makeStaff, owner, resetDb, staff } from './_helpers.mjs';

let admin, agentA, agentB, B1, L1;
before(async () => {
  await resetDb();
  const o = await owner();
  admin = await makeStaff(o, { email: 'admin@t', role: 'admin' });
  agentA = await makeStaff(o, { email: 'a@t' });
  agentB = await makeStaff(o, { email: 'b@t' });
  await o.end();
  const f = await fixtureBuilding(admin.hash, agentA.id);
  B1 = f.b;
  L1 = await fixtureListing(admin.hash, B1, f.sp);
  await staff(admin.hash, async (c) => {
    await c.query("update bsn.building_private set owner_phone = '010-9999-9999', internal_memo = 'SECRET-MEMO' where building_id = $1", [B1]);
    await c.query("insert into bsn.listing_private (listing_id, negotiation_floor_note) values ($1, 'FLOOR-SECRET')", [L1]);
  });
});

test('비로그인(anon): 내부 테이블 직접 조회 불가', async () => {
  for (const t of ['buildings', 'building_private', 'listing_private', 'inquiries', 'staff', 'listings', 'sessions', 'audit_logs']) {
    await assert.rejects(anon((c) => c.query(`select * from bsn.${t} limit 1`)), /permission denied/, t);
  }
});

test('비로그인(anon): 공개 뷰에 내부 메모·소유주 연락처가 없음', async () => {
  const rows = await anon(async (c) => [
    ...(await c.query('select * from bsn.pub_buildings')).rows, ...(await c.query('select * from bsn.pub_listings')).rows]);
  const dump = JSON.stringify(rows);
  assert.ok(rows.length >= 2);
  assert.ok(!dump.includes('SECRET-MEMO') && !dump.includes('010-9999-9999') && !dump.includes('FLOOR-SECRET'));
});

test('문의 내용은 다른 고객(anon)에게 조회되지 않음', async () => {
  await anon((c) => c.query('select * from bsn.submit_inquiry($1)', [inquiryPayload({ building_id: B1, message: 'PRIVATE-MSG' })]));
  await assert.rejects(anon((c) => c.query('select message from bsn.inquiries')), /permission denied/);
});

test('세션 해시 위조: 존재하지 않는 세션은 직원으로 인정되지 않음', async () => {
  const n = await staff('forged-hash', async (c) => (await c.query('select count(*)::int as n from bsn.buildings')).rows[0].n);
  assert.equal(n, 0);
});

test('직원: 비밀번호 해시·MFA 비밀값 컬럼 조회 불가', async () => {
  await assert.rejects(staff(agentA.hash, (c) => c.query('select password_hash from bsn.staff')), /permission denied/);
  await assert.rejects(staff(agentA.hash, (c) => c.query('select * from bsn.staff')), /permission denied/);
});

test('담당 외 직원: 건물·모집건 수정 불가, 내부 정보 조회 불가', async () => {
  const r = await staff(agentB.hash, async (c) => ({
    upd: (await c.query("update bsn.buildings set name = 'hack' where id = $1", [B1])).rowCount,
    lupd: (await c.query('update bsn.listings set rent_krw = 1 where id = $1', [L1])).rowCount,
    priv: (await c.query('select * from bsn.building_private where building_id = $1', [B1])).rowCount,
  }));
  assert.deepEqual(r, { upd: 0, lupd: 0, priv: 0 });
});

test('담당 외 직원: 남의 건물에 공간·모집건 추가 불가 (RLS)', async () => {
  await assert.rejects(staff(agentB.hash, (c) => c.query("insert into bsn.spaces (building_id, floor_label, floor_order) values ($1, '9F', 9)", [B1])), /row-level security/);
});

test('담당 직원: 수정은 가능하지만 공개 승인은 불가', async () => {
  const L2 = await staff(agentA.hash, async (c) => {
    const s = (await c.query("insert into bsn.spaces (building_id, floor_label, floor_order, exclusive_area_m2) values ($1, '3F', 3, 50) returning id", [B1])).rows[0].id;
    const l = (await c.query("insert into bsn.listings (building_id, space_type, deposit_status, deposit_krw, rent_status, rent_krw) values ($1, 'office', 'entered', 1, 'entered', 1) returning id", [B1])).rows[0].id;
    await c.query('insert into bsn.listing_spaces values ($1, $2)', [l, s]);
    await c.query("update bsn.listings set ad_mandate_confirmed = true, last_verified_at = now(), publish_state = 'review' where id = $1", [l]);
    return l;
  });
  await assert.rejects(staff(agentA.hash, (c) => c.query("update bsn.listings set publish_state = 'public' where id = $1", [L2])), /권한이 없거나/);
  await staff(admin.hash, (c) => c.query("update bsn.listings set publish_state = 'public' where id = $1", [L2]));
});

test('관리자라도 MFA 미검증 세션이면 관리자 권한 없음', async () => {
  const o = await owner();
  await o.query("insert into bsn.sessions (token_hash, staff_id, mfa_verified, expires_at) values ('nomfa', $1, false, now() + interval '1 hour')", [admin.id]);
  await o.end();
  const isAdmin = await staff('nomfa', async (c) => (await c.query('select bsn.is_admin() as a')).rows[0].a);
  assert.equal(isAdmin, false);
});

test('담당 외 직원은 문의를 볼 수 없고, 담당자·대체 담당자는 볼 수 있음', async () => {
  const o = await owner();
  await o.query('update bsn.staff set backup_staff_id = $1 where id = $2', [agentB.id, agentA.id]);
  const agentC = await makeStaff(o, { email: 'c@t' });
  await o.end();
  const count = (h) => staff(h, async (c) => (await c.query('select count(*)::int as n from bsn.inquiries')).rows[0].n);
  assert.ok((await count(agentA.hash)) >= 1, '담당자');
  assert.ok((await count(agentB.hash)) >= 1, '대체 담당자');
  assert.equal(await count(agentC.hash), 0, '무관 직원');
});

test('변경 이력: 직원과 이전·이후 값 기록, 고객 연락처는 이력에 없음', async () => {
  await staff(agentA.hash, (c) => c.query('update bsn.listings set rent_krw = 2000000 where id = $1', [L1]));
  const o = await owner();
  const a = (await o.query("select * from bsn.audit_logs where entity = 'listings' and entity_id = $1 and changes ? 'rent_krw' order by id desc limit 1", [L1])).rows[0];
  assert.equal(a.staff_id, agentA.id);
  assert.deepEqual(a.changes.rent_krw, [1000000, 2000000]);
  const all = JSON.stringify((await o.query('select changes from bsn.audit_logs')).rows);
  assert.ok(!all.includes('010-0000-0000') && !all.includes('PRIVATE-MSG'));
  const l = (await o.query('select changed_since_approval from bsn.listings where id = $1', [L1])).rows[0];
  assert.equal(l.changed_since_approval, true, '공개 후 담당자 조건 변경은 사후 검토 표시');
  await o.end();
});

test('건물·모집건·QR 은 삭제 불가, QR 은 다른 건물로 재할당 불가', async () => {
  const other = await fixtureBuilding(admin.hash, agentA.id, { name: 'Other' });
  await assert.rejects(staff(admin.hash, (c) => c.query('delete from bsn.buildings where id = $1', [B1])));
  const code = await staff(admin.hash, async (c) => (await c.query("insert into bsn.qr_links (building_id, placement) values ($1, 'front_banner') returning code", [B1])).rows[0].code);
  await assert.rejects(staff(admin.hash, (c) => c.query('update bsn.qr_links set building_id = $2 where code = $1', [code, other.b])), /재할당/);
  await assert.rejects(staff(admin.hash, (c) => c.query('delete from bsn.qr_links where code = $1', [code])));
});
