import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { anon, fixtureBuilding, fixtureListing, makeStaff, owner, resetDb, staff } from './_helpers.mjs';

let admin, agent, B, s2, s3, s5, L2, L3, L23, L5;
before(async () => {
  await resetDb();
  const o = await owner();
  admin = await makeStaff(o, { email: 'admin@t', role: 'admin' });
  agent = await makeStaff(o, { email: 'a@t' });
  await o.end();
  const f = await fixtureBuilding(admin.hash, agent.id, { spaces: [['2F', 2, 100], ['3F', 3, 100], ['5F', 5, 300]] });
  B = f.b; [s2, s3, s5] = f.sp;
  // 2층: 저렴·좁음, 5층: 넓음·비쌈
  L2 = await fixtureListing(admin.hash, B, [s2], { rent: 1_000_000, deposit: 10_000_000 });
  L3 = await fixtureListing(admin.hash, B, [s3], { rent: 1_100_000, deposit: 10_000_000 });
  L23 = await fixtureListing(admin.hash, B, [s2, s3], { rent: 2_000_000, deposit: 20_000_000 });
  L5 = await fixtureListing(admin.hash, B, [s5], { rent: 5_000_000, deposit: 50_000_000 });
});

const live = () => anon(async (c) => (await c.query('select id from bsn.pub_listings order by id')).rows.map((r) => r.id));

test('통임대 면적은 포함 공간 합계, 공간 수는 중복 없이 집계', async () => {
  const r = await anon(async (c) => ({
    l: (await c.query('select exclusive_area_m2, space_count from bsn.pub_listings where id = $1', [L23])).rows[0],
    b: (await c.query('select live_listing_count, live_space_count from bsn.pub_buildings where id = $1', [B])).rows[0],
  }));
  assert.equal(r.l.exclusive_area_m2, '200.00');
  assert.equal(r.l.space_count, 2);
  assert.equal(r.b.live_listing_count, 4);
  assert.equal(r.b.live_space_count, 3, '2F·3F 개별 + 2~3F 통임대 + 5F = 물리 공간 3개');
});

test('검색: 월세와 면적 조건이 같은 모집건에 함께 적용됨 (2층 월세 + 5층 면적 혼합 금지)', async () => {
  // 월세 150만 이하 AND 전용 250㎡ 이상 → 어떤 단일 모집건도 만족하지 않음
  const rows = await anon(async (c) => (await c.query(
    "select id from bsn.pub_listings where rent_status = 'entered' and rent_krw <= 1500000 and exclusive_area_m2 >= 250")).rows);
  assert.equal(rows.length, 0);
});

test('계약 확정 시 겹치는 모집건은 같은 트랜잭션에서 재확인 보류, 무관한 모집건은 유지', async () => {
  await staff(agent.hash, (c) => c.query("select bsn.set_recruit_state($1, 'contracted')", [L2]));
  const o = await owner();
  const st = Object.fromEntries((await o.query('select id, recruit_state from bsn.listings where building_id = $1', [B])).rows.map((r) => [r.id, r.recruit_state]));
  assert.equal(st[L2], 'contracted');
  assert.equal(st[L23], 'hold', '2~3층 통임대는 2층이 계약되어 보류');
  assert.equal(st[L3], 'recruiting', '3층 단독은 공간이 겹치지 않아 유지');
  assert.equal(st[L5], 'recruiting');
  const tasks = (await o.query("select kind from bsn.tasks where listing_id = $1", [L23])).rows.map((r) => r.kind);
  assert.ok(tasks.includes('recheck_listing'));
  await o.end();
  assert.deepEqual(await live(), [L3, L5].sort(), '계약·보류 모집건은 활성 목록에서 제외');
});

test('계약된 공간을 포함한 모집건은 다시 모집 중이 될 수 없음', async () => {
  await assert.rejects(staff(agent.hash, (c) => c.query("select bsn.set_recruit_state($1, 'recruiting')", [L23])), /이미 계약된 모집건/);
  await assert.rejects(staff(agent.hash, async (c) => {
    const l = (await c.query("insert into bsn.listings (building_id, space_type) values ($1, 'office') returning id", [B])).rows[0].id;
    await c.query('insert into bsn.listing_spaces values ($1, $2)', [l, s2]);
  }), /이미 계약된 공간/);
});

test('동시에 겹치는 두 모집건을 계약하면 하나만 성공 (공간 잠금)', async () => {
  const f = await fixtureBuilding(admin.hash, agent.id, { spaces: [['1F', 1, 50], ['2F', 2, 50]] });
  const a = await fixtureListing(admin.hash, f.b, [f.sp[0]]);
  const b = await fixtureListing(admin.hash, f.b, [f.sp[0], f.sp[1]]);
  const results = await Promise.allSettled([
    staff(agent.hash, (c) => c.query("select bsn.set_recruit_state($1, 'contracted')", [a])),
    staff(agent.hash, (c) => c.query("select bsn.set_recruit_state($1, 'contracted')", [b])),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1, JSON.stringify(results.map((r) => r.reason?.message)));
  const o = await owner();
  const n = (await o.query("select count(*)::int as n from bsn.listings where building_id = $1 and recruit_state = 'contracted'", [f.b])).rows[0].n;
  await o.end();
  assert.equal(n, 1);
});

test('조건 변경이 공개 목록·건물 집계에 즉시 반영됨', async () => {
  await staff(agent.hash, (c) => c.query('update bsn.listings set rent_krw = 777000 where id = $1', [L3]));
  const r = await anon(async (c) => (await c.query('select rent_krw from bsn.pub_listings where id = $1', [L3])).rows[0]);
  assert.equal(r.rent_krw, '777000');
});

test('재확인 허용 기간이 지나면 공개 노출 보류, 재확인하면 복귀', async () => {
  const o = await owner();
  await o.query("alter table bsn.listings disable trigger t_listing_guard");
  await o.query("update bsn.listings set next_verify_due = now() - interval '10 days' where id = $1", [L5]);
  await o.query("alter table bsn.listings enable trigger t_listing_guard");
  await o.end();
  assert.ok(!(await live()).includes(L5));
  await staff(agent.hash, (c) => c.query('update bsn.listings set last_verified_at = now() where id = $1', [L5]));
  assert.ok((await live()).includes(L5));
  const v = await staff(agent.hash, async (c) => (await c.query('select verified_by from bsn.listings where id = $1', [L5])).rows[0].verified_by);
  assert.equal(v, agent.id, '확인 담당자는 DB 가 세션에서 기록');
});

test('공개 필수값 없이 공개 불가 (보증금 미확인)', async () => {
  const l = await staff(admin.hash, async (c) => {
    const id = (await c.query("insert into bsn.listings (building_id, space_type, rent_status, rent_krw) values ($1, 'office', 'entered', 1) returning id", [B])).rows[0].id;
    await c.query('insert into bsn.listing_spaces values ($1, $2)', [id, s5]);
    await c.query("update bsn.listings set ad_mandate_confirmed = true, last_verified_at = now(), publish_state = 'review' where id = $1", [id]);
    return id;
  });
  await assert.rejects(staff(admin.hash, (c) => c.query("update bsn.listings set publish_state = 'public' where id = $1", [l])), /보증금/);
});

test('값 없음과 0원 구분: 상태 없이 0 저장 불가', async () => {
  await assert.rejects(staff(admin.hash, (c) => c.query("insert into bsn.listings (building_id, space_type, deposit_status, deposit_krw) values ($1, 'office', 'unentered', 0)", [B])), /check constraint/);
});

test('의뢰 종료: 모집 철회, 소개 권한 없으면 비공개, 종료 안내 stub 제공', async () => {
  await staff(admin.hash, (c) => c.query("update bsn.buildings set mandate_status = 'ended' where id = $1", [B]));
  const r = await anon(async (c) => ({
    pub: (await c.query('select 1 from bsn.pub_buildings where id = $1', [B])).rowCount,
    stub: (await c.query('select * from bsn.pub_building_stub where id = $1', [B])).rows[0],
    listings: (await c.query('select count(*)::int as n from bsn.pub_listings where building_id = $1', [B])).rows[0].n,
  }));
  assert.equal(r.pub, 0);
  assert.equal(r.stub.mandate_ended, true);
  assert.equal(r.listings, 0);
  const o = await owner();
  const kinds = (await o.query('select distinct kind from bsn.tasks where building_id = $1', [B])).rows.map((x) => x.kind);
  assert.ok(kinds.includes('mandate_ended'));
  await o.end();
});
