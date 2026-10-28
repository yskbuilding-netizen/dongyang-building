// 검수용 샘플 데이터 (실제 매물 아님). 운영 환경에서는 실행 거부.
// - 주소·조건·사진은 모두 가상이며 is_sample=true 로 표시되어 공개 화면에 "샘플" 배너가 붙는다.
// - 중개사무소 등록정보·연락처는 생성하지 않는다 (BSN 이 실제 정보로 입력).
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import sharp from 'sharp';
import { loadEnv, requireEnv } from './_env.mjs';

loadEnv();
if (process.env.APP_ENV === 'production') { console.error('운영 환경에서는 샘플 데이터를 넣을 수 없습니다.'); process.exit(1); }
const secret = requireEnv('APP_SECRET');
const client = new pg.Client({ connectionString: requireEnv('DATABASE_URL_OWNER') });
await client.connect();
await client.query('set search_path = bsn, public');
const q = (sql, p = []) => client.query(sql, p);
const one = async (sql, p = []) => (await q(sql, p)).rows[0];

const exists = await one("select count(*)::int as n from bsn.buildings where is_sample");
if (exists.n > 0 && !process.argv.includes('--force')) { console.log('샘플 데이터가 이미 있습니다. (--force 로 추가 생성)'); process.exit(0); }

// ─── 암호화·해시 (lib/crypto.ts 와 동일 방식) ───
const key = (p) => crypto.createHash('sha256').update(`${p}:${secret}`).digest();
const encrypt = (plain) => { const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', key('enc'), iv);
  const d = Buffer.concat([c.update(plain, 'utf8'), c.final()]); return [iv, c.getAuthTag(), d].map((b) => b.toString('base64url')).join('.'); };
const hashPw = (pw) => { const salt = crypto.randomBytes(16); const k = crypto.scryptSync(pw, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return `scrypt$32768$${salt.toString('base64')}$${k.toString('base64')}`; };
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const b32 = (buf) => { let bits = 0, v = 0, o = ''; for (const b of buf) { v = (v << 8) | b; bits += 8; while (bits >= 5) { o += B32[(v >>> (bits - 5)) & 31]; bits -= 5; } } if (bits) o += B32[(v << (5 - bits)) & 31]; return o; };

// ─── 샘플 직원 ───
const pw = process.env.SAMPLE_PASSWORD || crypto.randomBytes(9).toString('base64url');
const totp = b32(crypto.randomBytes(20));
async function staff(email, name, role, license, extra = {}) {
  const r = await one(`insert into bsn.staff (email, name, role, license, status, password_hash, activated_at, mfa_secret_enc, mfa_enabled, public_phone)
    values ($1,$2,$3,$4,'active',$5, now(), $6, $7, $8) on conflict (email) do update set name = excluded.name returning id`,
    [email, name, role, license, hashPw(pw), extra.mfa ? encrypt(totp) : null, !!extra.mfa, extra.phone ?? null]);
  return r.id;
}
const admin = await staff('sample-admin@example.com', '[샘플] 운영관리자', 'admin', 'broker_owner', { mfa: true });
const agentA = await staff('sample-agent-a@example.com', '[샘플] 담당 A', 'agent', 'broker_affiliated');
const agentB = await staff('sample-agent-b@example.com', '[샘플] 담당 B (중개보조원)', 'agent', 'assistant');
await q('update bsn.staff set backup_staff_id = $1 where id = $2', [agentA, agentB]);

// 시드 작업도 관리자 세션으로 수행 → 승인·상태 트리거와 변경 이력이 실제와 동일하게 동작
const tok = crypto.randomBytes(32).toString('base64url');
const th = crypto.createHash('sha256').update(tok).digest('hex');
await q("insert into bsn.sessions (token_hash, staff_id, mfa_verified, expires_at) values ($1, $2, true, now() + interval '10 minutes')", [th, admin]);
await q("select set_config('app.session_hash', $1, false)", [th]);

const team = await one("insert into bsn.teams (name) values ('일반 상담팀') on conflict (name) do update set name = excluded.name returning id");
await q('insert into bsn.team_members (team_id, staff_id) values ($1, $2) on conflict do nothing', [team.id, agentA]);
await q('update bsn.settings set general_team_id = $1', [team.id]);

// ─── 샘플 이미지 (실제 사진이 아님을 이미지 자체에 표기) ───
const storeDir = path.resolve(process.env.STORAGE_LOCAL_DIR ?? './.storage');
async function sampleImage(bid, label, kind = 'photo') {
  const w = 1600, h = 1200;
  const body = kind === 'floorplan'
    ? `<rect x="200" y="200" width="1200" height="800" fill="none" stroke="#333" stroke-width="10"/><line x1="800" y1="200" x2="800" y2="700" stroke="#333" stroke-width="6"/>
       <line x1="200" y1="700" x2="1000" y2="700" stroke="#333" stroke-width="6"/><rect x="1150" y="200" width="250" height="250" fill="#ddd" stroke="#333" stroke-width="6"/>
       <text x="500" y="460" font-size="48" text-anchor="middle" fill="#333">전용 공간</text><text x="1275" y="340" font-size="36" text-anchor="middle" fill="#333">WC</text>`
    : `<rect x="0" y="0" width="${w}" height="${h}" fill="#e9e9e9"/><rect x="420" y="250" width="760" height="800" fill="#cfcfcf"/>
       ${Array.from({ length: 6 }, (_, r) => Array.from({ length: 4 }, (_, c) => `<rect x="${470 + c * 175}" y="${290 + r * 125}" width="120" height="80" fill="#f5f5f5"/>`).join('')).join('')}`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#fff"/>${body}
    <rect x="0" y="${h - 170}" width="${w}" height="170" fill="#111"/>
    <text x="${w / 2}" y="${h - 100}" font-size="54" text-anchor="middle" fill="#fff" font-family="sans-serif">샘플 이미지 — 실제 사진 아님</text>
    <text x="${w / 2}" y="${h - 40}" font-size="36" text-anchor="middle" fill="#bbb" font-family="sans-serif">${label}</text></svg>`;
  const out = await sharp(Buffer.from(svg)).webp({ quality: 80 }).toBuffer();
  const id = crypto.randomUUID();
  const k = `public/${bid}/${id}.webp`;
  await fs.mkdir(path.join(storeDir, 'public', bid), { recursive: true });
  await fs.writeFile(path.join(storeDir, k), out);
  return { id, key: k };
}
async function media(bid, spaceId, kind, category, caption, rep = false) {
  const img = await sampleImage(bid, caption, kind);
  await q(`insert into bsn.media (id, building_id, space_id, kind, category, visibility, usage_rights, privacy_reviewed, is_representative, is_sample,
    caption, original_key, public_key, mime, width, height, uploaded_by) values ($1,$2,$3,$4,$5,'public','bsn_owned',true,$6,true,$7,$8,$8,'image/webp',1600,1200,$9)`,
    [img.id, bid, spaceId, kind, category, rep, caption, img.key, admin]);
}

// ─── 건물·공간·모집건 ───
async function building(b) {
  const r = await one(`insert into bsn.buildings (name, address_display, region_sido, region_sigungu, region_dong, floors_above, floors_below, approval_date,
    register_use, structure, parking_count, parking_note, elevator_count, restroom_note, violation, relationship, features, transport_note, intro_allowed, is_sample)
    values ($1,$2,'샘플시',$3,$4,$5,$6,$7,$8,'철근콘크리트구조',$9,$10,$11,$12,'none',$13,$14,$15,$16,true) returning id`,
    [b.name, b.addr, b.gu, b.dong, b.floors, b.below, b.approval, b.use, b.parking, b.parkingNote, b.elev, b.restroom, b.rel, b.features, b.transport ?? null, b.intro ?? false]);
  await q("delete from bsn.building_assignments where building_id = $1", [r.id]);
  await q("insert into bsn.building_assignments (building_id, staff_id, kind) values ($1, $2, 'primary')", [r.id, b.owner]);
  if (b.backup) await q("insert into bsn.building_assignments (building_id, staff_id, kind) values ($1, $2, 'backup')", [r.id, b.backup]);
  await q("update bsn.buildings set publish_state = 'review' where id = $1", [r.id]);
  await q("update bsn.buildings set publish_state = 'public' where id = $1", [r.id]);
  return r.id;
}
async function space(bid, floor, order, m2, contract, dir) {
  return (await one(`insert into bsn.spaces (building_id, floor_label, floor_order, exclusive_area_m2, contract_area_m2, direction, restroom_note)
    values ($1,$2,$3,$4,$5,$6,'층 내 공용 화장실') returning id`, [bid, floor, order, m2, contract, dir])).id;
}
async function listing(bid, spaces, l) {
  const r = await one(`insert into bsn.listings (building_id, title, space_type, deposit_status, deposit_krw, rent_status, rent_krw, rent_vat,
      mgmt_status, mgmt_krw, mgmt_vat, mgmt_basis, mgmt_included, mgmt_excluded, move_in_kind, move_in_date, description, allowed_use_note)
    values ($1,$2,$3,'entered',$4,'entered',$5,'separate',$6,$7,'separate',$8,'공용 전기·청소·승강기 유지','전용 전기·수도·냉난방',$9,$10,$11,$12) returning id`,
    [bid, l.title ?? null, l.type, l.deposit, l.rent, l.mgmt === null ? 'free' : 'entered', l.mgmt, l.mgmt === null ? null : '전용 3.3㎡당 정액 (샘플)',
     l.moveDate ? 'date' : 'immediate', l.moveDate ?? null, l.desc ?? '검수용 샘플 설명입니다.', l.use ?? null]);
  for (const s of spaces) await q('insert into bsn.listing_spaces (listing_id, space_id) values ($1, $2)', [r.id, s]);
  await q("insert into bsn.listing_private (listing_id, internal_memo, negotiation_floor_note) values ($1, '샘플 내부 메모 — 공개되면 안 됨', '샘플 협상 하한 — 공개되면 안 됨')", [r.id]);
  await q(`update bsn.listings set ad_mandate_confirmed = true, ad_mandate_ref = '샘플 의뢰 확인', last_verified_at = now(), publish_state = 'review' where id = $1`, [r.id]);
  await q("update bsn.listings set publish_state = 'public' where id = $1", [r.id]);
  if (l.state) await q('select bsn.set_recruit_state($1, $2)', [r.id, l.state]);
  return r.id;
}
const M = 10_000;

// 1) 단일 공실
const b1 = await building({ name: '[샘플] 가람빌딩', addr: '샘플시 예시구 검수로 10', gu: '예시구', dong: '검수동', floors: 7, below: 1, approval: '2008-05-20',
  use: '제2종 근린생활시설', parking: 6, parkingNote: '자주식', elev: 1, restroom: '층별 남녀 분리', rel: 'managed_and_brokerage', owner: agentA,
  features: ['대로변', '주차 6대', '엘리베이터'], transport: '샘플 데이터: 실제 교통 정보 아님' });
const b1s3 = await space(b1, '3F', 3, 132.23, 198.35, '남향(주 출입구 기준)');
await media(b1, null, 'photo', 'exterior', '건물 외관', true);
await media(b1, null, 'photo', 'lobby', '1층 로비');
await media(b1, b1s3, 'photo', 'interior', '3층 내부');
await media(b1, b1s3, 'floorplan', 'floorplan', '3층 평면도');
const l1 = await listing(b1, [b1s3], { type: 'office', deposit: 3000 * M, rent: 300 * M, mgmt: 40 * M, use: '사무실 (샘플 참고 설명)' });

// 2) 여러 층 + 2~3층 통임대 (같은 공간을 개별·통임대 모집건이 함께 포함)
const b2 = await building({ name: '[샘플] 나래타워', addr: '샘플시 검수구 확인대로 25', gu: '검수구', dong: '확인동', floors: 10, below: 2, approval: '2015-11-03',
  use: '업무시설', parking: 20, parkingNote: '자주식 12 · 기계식 8', elev: 2, restroom: '층별 남녀 분리', rel: 'brokerage', owner: agentA, backup: agentB,
  features: ['통임대 가능', '승강기 2대'], intro: true });
const b2s2 = await space(b2, '2F', 2, 210.5, 330.1, '동향(주 출입구 기준)');
const b2s3 = await space(b2, '3F', 3, 210.5, 330.1, '동향(주 출입구 기준)');
const b2s5 = await space(b2, '5F', 5, 420.0, 640.0, '동향(주 출입구 기준)');
await media(b2, null, 'photo', 'exterior', '건물 외관', true);
await media(b2, b2s2, 'photo', 'interior', '2층 내부');
await media(b2, b2s3, 'photo', 'interior', '3층 내부');
await media(b2, b2s5, 'photo', 'interior', '5층 내부');
const l2a = await listing(b2, [b2s2], { type: 'office', deposit: 5000 * M, rent: 450 * M, mgmt: 70 * M });
const l2b = await listing(b2, [b2s3], { type: 'office', deposit: 5000 * M, rent: 450 * M, mgmt: 70 * M, moveDate: '2027-01-02' });
const l2c = await listing(b2, [b2s2, b2s3], { title: '2~3층 통임대', type: 'office', deposit: 9000 * M, rent: 850 * M, mgmt: 140 * M });
const l2d = await listing(b2, [b2s5], { type: 'office', deposit: 8000 * M, rent: 900 * M, mgmt: 130 * M });

// 3) 상가 1층, 협의 중
const b3 = await building({ name: '[샘플] 다온상가', addr: '샘플시 예시구 시험길 7', gu: '예시구', dong: '시험동', floors: 4, below: 1, approval: '1999-03-15',
  use: '제1종 근린생활시설', parking: 2, parkingNote: '건물 뒤편', elev: 0, restroom: '1층 공용', rel: 'brokerage', owner: agentB,
  features: ['코너 1층', '유동 인구 (샘플)'] });
const b3s1 = await space(b3, '1F', 1, 66.1, null, '북향(주 출입구 기준)');
await media(b3, null, 'photo', 'exterior', '건물 외관', true);
const l3 = await listing(b3, [b3s1], { type: 'retail', deposit: 2000 * M, rent: 250 * M, mgmt: null, state: 'negotiating', use: '카페·소매 (인허가 미확인)' });

// 4) 조건 변경 사례: 공개 후 월세 인하
const b4 = await building({ name: '[샘플] 라온메디컬', addr: '샘플시 검수구 진료로 3', gu: '검수구', dong: '진료동', floors: 6, below: 1, approval: '2020-08-01',
  use: '제1종 근린생활시설', parking: 10, parkingNote: '자주식', elev: 1, restroom: '층별', rel: 'managed', owner: agentA,
  features: ['병·의원 밀집 (샘플)', '엘리베이터'] });
const b4s4 = await space(b4, '4F', 4, 165.0, 250.0, '서향(주 출입구 기준)');
await media(b4, null, 'photo', 'exterior', '건물 외관', true);
const l4 = await listing(b4, [b4s4], { type: 'medical', deposit: 6000 * M, rent: 550 * M, mgmt: 60 * M });
await q('update bsn.listings set rent_krw = $2 where id = $1', [l4, 520 * M]);

// QR · 캠페인
await q("insert into bsn.qr_links (building_id, placement, placement_note, created_by) values ($1, 'front_banner', '정문 (샘플)', $2)", [b1, admin]);
await q("insert into bsn.qr_links (building_id, placement, created_by) values ($1, 'lobby_notice', $2)", [b2, admin]);
await q("insert into bsn.qr_links (building_id, listing_id, placement, created_by) values ($1, $2, 'brochure', $3)", [b2, l2a, admin]);
await q(`insert into bsn.campaigns (name, building_id, utm_source, utm_medium, utm_campaign, utm_content, is_external_ad, spend_krw, starts_on, created_by)
  values ('[샘플] 나래타워 인스타 광고', $1, 'instagram', 'paid_social', $1, 'reel_a', true, 300000, current_date - 7, $2)`, [b2, admin]);

await q('delete from bsn.sessions where token_hash = $1', [th]);
await client.end();
console.log(`샘플 데이터 생성 완료: ${b1}, ${b2}, ${b3}, ${b4} / 모집건 ${[l1, l2a, l2b, l2c, l2d, l3, l4].join(', ')}`);
console.log('샘플 로그인 (검수 전용, 운영 사용 금지):');
console.log(`  운영관리자 sample-admin@example.com / ${pw} / TOTP 키 ${totp}`);
console.log(`  담당 A    sample-agent-a@example.com / ${pw}`);
console.log(`  담당 B    sample-agent-b@example.com / ${pw} (중개보조원 — 공개 페이지에 이름 미표시)`);
