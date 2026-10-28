import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { anon, fixtureBuilding, fixtureListing, inquiryPayload, makeStaff, owner, resetDb, staff } from './_helpers.mjs';

let admin, agentA, agentB, B, L;
before(async () => {
  await resetDb();
  const o = await owner();
  admin = await makeStaff(o, { email: 'admin@t', role: 'admin' });
  agentA = await makeStaff(o, { email: 'a@t' });
  agentB = await makeStaff(o, { email: 'b@t' });
  await o.end();
  const f = await fixtureBuilding(admin.hash, agentA.id);
  B = f.b;
  L = await fixtureListing(admin.hash, B, f.sp);
});
const submit = (p) => anon(async (c) => (await c.query('select * from bsn.submit_inquiry($1)', [p])).rows[0]);
const row = async (num) => { const o = await owner(); const r = (await o.query('select * from bsn.inquiries where number = $1', [num])).rows[0]; await o.end(); return r; };

test('문의 저장 + 건물 담당자 자동 배정 + 알림 아웃박스 생성', async () => {
  const r = await submit(inquiryPayload({ kind: 'listing', listing_id: L }));
  assert.match(r.inquiry_number, /^INQ-\d{6}-\d{5}$/);
  const i = await row(r.inquiry_number);
  assert.equal(i.building_id, B, '모집건에서 건물 자동 첨부');
  assert.equal(i.assigned_to, agentA.id);
  assert.equal(i.status, 'assigned');
  const o = await owner();
  assert.equal((await o.query('select count(*)::int as n from bsn.notifications where inquiry_id = $1', [i.id])).rows[0].n, 1);
  await o.end();
});

test('같은 접수 키로 반복 제출(중복 클릭)해도 문의는 1건', async () => {
  const p = inquiryPayload({ building_id: B });
  const rs = await Promise.all([submit(p), submit(p), submit(p)]);
  assert.equal(new Set(rs.map((r) => r.inquiry_number)).size, 1);
  const o = await owner();
  assert.equal((await o.query('select count(*)::int as n from bsn.inquiries where idempotency_key = $1', [p.idempotency_key])).rows[0].n, 1);
  await o.end();
});

test('주 담당 부재 시 대체 담당자에게 배정, 모두 부재면 지정 팀 → 관리자', async () => {
  const o = await owner();
  await o.query("insert into bsn.building_assignments (building_id, staff_id, kind) values ($1, $2, 'backup')", [B, agentB.id]);
  await o.query('update bsn.staff set available = false where id = $1', [agentA.id]);
  let i = await row((await submit(inquiryPayload({ building_id: B }))).inquiry_number);
  assert.equal(i.assigned_to, agentB.id);
  await o.query('update bsn.staff set available = false where id = $1', [agentB.id]);
  i = await row((await submit(inquiryPayload({ building_id: B }))).inquiry_number);
  assert.equal(i.assigned_to, admin.id);
  await o.query('update bsn.staff set available = true');
  await o.end();
});

test('일반 상담은 지정 팀에 배정 (미처리 적은 순)', async () => {
  const o = await owner();
  const t = (await o.query("insert into bsn.teams (name) values ('일반') returning id")).rows[0].id;
  await o.query('insert into bsn.team_members values ($1, $2)', [t, agentB.id]);
  await o.query('update bsn.settings set general_team_id = $1', [t]);
  await o.end();
  const i = await row((await submit(inquiryPayload({ kind: 'general' }))).inquiry_number);
  assert.equal(i.assigned_to, agentB.id);
  assert.equal(i.building_id, null);
});

test('모집 종료된 공간 문의는 거부 (접수 성공으로 처리하지 않음)', async () => {
  const extra = await staff(admin.hash, async (c) => (await c.query("insert into bsn.spaces (building_id, floor_label, floor_order, exclusive_area_m2) values ($1, '4F', 4, 10) returning id", [B])).rows[0].id);
  const L2 = await fixtureListing(admin.hash, B, [extra]);
  await staff(admin.hash, (c) => c.query("select bsn.set_recruit_state($1, 'withdrawn')", [L2]));
  await assert.rejects(submit(inquiryPayload({ kind: 'listing', listing_id: L2 })), /listing_not_available/);
  // 같은 건물의 남은 모집건 문의는 계속 가능
  assert.ok((await submit(inquiryPayload({ kind: 'listing', listing_id: L }))).inquiry_number);
});

test('동의 문구 버전 불일치·연락처 없음·길이 초과는 거부', async () => {
  await assert.rejects(submit(inquiryPayload({ building_id: B, consent_version: 'old' })), /consent_version_mismatch/);
  await assert.rejects(submit(inquiryPayload({ building_id: B, contact_phone: '' })), /contact_required/);
  await assert.rejects(submit(inquiryPayload({ building_id: B, message: 'x'.repeat(2001) })), /check constraint/);
});

test('유입 정보 저장: 최초·직전 유입 분리', async () => {
  const r = await submit(inquiryPayload({ building_id: B, first_touch: { source: 'instagram', medium: 'paid_social' }, last_touch: { source: 'building', medium: 'qr' } }));
  const i = await row(r.inquiry_number);
  assert.equal(i.first_touch.source, 'instagram');
  assert.equal(i.last_touch.medium, 'qr');
});

test('알림 실패 시에도 문의는 남고, 실패 기록·재시도 가능', async () => {
  const r = await submit(inquiryPayload({ building_id: B }));
  const claimed = await anon(async (c) => (await c.query('select * from bsn.claim_notifications(100)')).rows);
  const mine = claimed.find((n) => n.inquiry_number === r.inquiry_number);
  assert.ok(mine);
  assert.ok(!JSON.stringify(mine).includes('010-0000-0000'), '알림 데이터에 연락처 없음');
  await anon((c) => c.query("select bsn.finish_notification($1, false, 'webhook 500')", [mine.id]));
  const o = await owner();
  const n = (await o.query('select status, last_error from bsn.notifications where id = $1', [mine.id])).rows[0];
  assert.deepEqual(n, { status: 'failed', last_error: 'webhook 500' });
  assert.ok((await row(r.inquiry_number)), '문의는 그대로 저장');
  await o.end();
  await staff(admin.hash, (c) => c.query('select bsn.retry_notification($1)', [mine.id]));
});

test('같은 연락처 중복 문의는 표시만 하고 병합하지 않음', async () => {
  const h = crypto.randomBytes(8).toString('hex');
  const a = await submit(inquiryPayload({ building_id: B, contact_phone_hash: h }));
  const b = await submit(inquiryPayload({ kind: 'general', contact_phone_hash: h }));
  const ia = await row(a.inquiry_number);
  const d = await staff(admin.hash, async (c) => (await c.query('select * from bsn.inquiry_duplicates($1)', [ia.id])).rows);
  assert.equal(d.length, 1);
  assert.equal(d[0].number, b.inquiry_number);
});

test('계정 회수 시 담당 건물·미처리 문의 재배정, 세션 종료', async () => {
  const r = await staff(admin.hash, async (c) => (await c.query("select bsn.admin_deactivate_staff($1, 'left', $2) as r", [agentA.id, agentB.id])).rows[0].r);
  assert.ok(r.buildings >= 1 && r.inquiries >= 1);
  const o = await owner();
  assert.equal((await o.query("select count(*)::int as n from bsn.inquiries where assigned_to = $1 and status not in ('contracted','closed')", [agentA.id])).rows[0].n, 0);
  assert.equal((await o.query('select count(*)::int as n from bsn.sessions where staff_id = $1', [agentA.id])).rows[0].n, 0);
  assert.equal((await o.query("select staff_id from bsn.building_assignments where building_id = $1 and kind = 'primary'", [B])).rows[0].staff_id, agentB.id);
  await o.end();
  await assert.rejects(staff(agentB.hash, (c) => c.query("select bsn.admin_deactivate_staff($1, 'left', null)", [admin.id])), /운영 관리자 권한/);
});

test('보유기간 미확정이면 익명화하지 않음, 확정 후 경과 문의만 익명화', async () => {
  assert.equal(await anon(async (c) => (await c.query('select bsn.anonymize_expired_inquiries() as n')).rows[0].n), 0);
  const o = await owner();
  await o.query("update bsn.inquiries set status = 'closed', updated_at = now() - interval '400 days' where id = (select id from bsn.inquiries order by created_at limit 1)");
  await o.query('alter table bsn.inquiries disable trigger t_touch');
  await o.query("update bsn.inquiries set updated_at = now() - interval '400 days' where status = 'closed'");
  await o.query('alter table bsn.inquiries enable trigger t_touch');
  await o.query('update bsn.settings set inquiry_retention_days = 365');
  await o.end();
  assert.equal(await anon(async (c) => (await c.query('select bsn.anonymize_expired_inquiries() as n')).rows[0].n), 1);
});
