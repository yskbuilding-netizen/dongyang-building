// 끝단(E2E) 검증: 테스트 DB 초기화 → 샘플 데이터 → 운영 빌드 서버 실행 → 브라우저로 시나리오 수행
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import pg from 'pg';
import sharp from 'sharp';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { resetDb, OWNER_URL, WEB_URL } from '../db/_helpers.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const PORT = 3100, BASE = `http://localhost:${PORT}`;
const SECRET = 'e2e-secret-0123456789abcdef0123456789abcdef';
const env = { ...process.env, APP_ENV: 'staging', PUBLIC_BASE_URL: BASE, DATABASE_URL: WEB_URL, DATABASE_URL_OWNER: OWNER_URL, APP_SECRET: SECRET,
  STORAGE_DRIVER: 'local', STORAGE_LOCAL_DIR: './.storage-e2e', NOTIFY_DRIVER: 'webhook', NOTIFY_WEBHOOK_URL: 'http://127.0.0.1:9/unreachable',
  CRON_SECRET: 'e2e-cron-secret', SAMPLE_PASSWORD: 'E2e-Password-1', PORT: String(PORT) };
let server, browser, db;
const q = async (sql, p = []) => (await db.query(sql, p)).rows;

// TOTP (lib/crypto.ts 와 동일)
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const b32d = (s) => { let bits = 0, v = 0; const o = []; for (const ch of s) { v = (v << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { o.push((v >>> (bits - 8)) & 255); bits -= 8; } } return Buffer.from(o); };
const totp = (sec) => { const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = crypto.createHmac('sha1', b32d(sec)).update(m).digest(); const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0'); };

before(async () => {
  await resetDb();
  const out = execFileSync('node', ['scripts/seed-sample.mjs'], { env, encoding: 'utf8' });
  env.TOTP = out.match(/TOTP 키 ([A-Z2-7]+)/)[1];
  db = new pg.Client({ connectionString: OWNER_URL }); await db.connect(); await db.query('set search_path = bsn, public');
  server = spawn('npx', ['next', 'start', '-p', String(PORT)], { env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  server.stderr.on('data', (d) => process.env.E2E_DEBUG && process.stderr.write(d));
  for (let i = 0; i < 60; i++) { try { if ((await fetch(`${BASE}/lease`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); try { process.kill(-server.pid, 'SIGTERM'); } catch {} await db?.end(); });

async function login(page, email, mfa) {
  await page.goto(`${BASE}/admin/login`);
  await page.fill('#email', email); await page.fill('#pw', 'E2e-Password-1');
  await page.click('button[type=submit]');
  if (mfa) { await page.waitForURL(/\/admin\/mfa/); await page.fill('#code', totp(env.TOTP)); await page.click('form button[type=submit]'); }
  await page.waitForURL(`${BASE}/admin`);
}

test('통합 목록: 샘플 건물 4곳, 공간 중복 없이 집계, 샘플 표시', async () => {
  const p = await browser.newPage();
  await p.goto(`${BASE}/lease`);
  const txt = await p.textContent('.result-count');
  assert.match(txt, /건물 4곳 · 임대 모집건 7건 · 물리적 공간 6개/);
  assert.ok(await p.locator('text=샘플').first().isVisible());
  await p.close();
});

test('검색: 서로 다른 층의 월세·면적을 섞어 매칭하지 않음, 결과 없음 안내', async () => {
  const p = await browser.newPage();
  // 나래타워: 2F 월 450만(210㎡), 5F 월 900만(420㎡). "월 500만 이하 + 400㎡ 이상" 은 어떤 단일 모집건도 아님
  await p.goto(`${BASE}/lease?rmax=500&amin=400`);
  assert.match(await p.textContent('main'), /조건에 맞는 공개 모집 공간이 없습니다/);
  assert.ok(await p.locator('a:has-text("필터 초기화")').isVisible());
  assert.ok(await p.locator('a:has-text("일반 조건 상담 신청")').isVisible());
  await p.goto(`${BASE}/lease?rmax=500`);
  const t = await p.textContent('main');
  assert.ok(!t.includes('5F') || !/5F[^]*월 900만/.test(t), '5층(월 900만)은 월 500만 이하 결과에 없음');
  await p.close();
});

test('공개 화면에 내부 메모·협상 하한·건물주 정보가 노출되지 않음', async () => {
  for (const path of ['/lease', '/buildings/BSN-001', '/buildings/BSN-002']) {
    const html = await (await fetch(BASE + path)).text();
    assert.ok(!html.includes('샘플 내부 메모') && !html.includes('샘플 협상 하한'), path);
  }
  // 중개보조원(담당 B)은 공개 페이지에 이름이 표시되지 않음
  assert.ok(!(await (await fetch(`${BASE}/buildings/BSN-003`)).text()).includes('담당 B'));
});

test('QR: 고정 주소 → 같은 건물 페이지로 307, 유입값 부착, 알 수 없는 코드는 목록으로', async () => {
  const r = await fetch(`${BASE}/q/Q-001`, { redirect: 'manual' });
  assert.equal(r.status, 307);
  const loc = new URL(r.headers.get('location'));
  assert.equal(loc.origin, BASE);
  assert.equal(loc.pathname, '/buildings/BSN-001');
  assert.equal(loc.searchParams.get('utm_medium'), 'qr');
  assert.equal(loc.searchParams.get('utm_content'), 'front_banner');
  const u = await fetch(`${BASE}/q/Q-999`, { redirect: 'manual' });
  assert.match(u.headers.get('location'), /\/lease\?qr=unknown/);
  const scans = await q("select count(*)::int as n from bsn.page_events where kind = 'qr_scan' and qr_code = 'Q-001'");
  assert.equal(scans[0].n, 1);
});

test('canonical·robots: 추적 매개변수 제외, 검수 환경은 검색 제외', async () => {
  const html = await (await fetch(`${BASE}/buildings/BSN-001?utm_source=x&listing=L-001`)).text();
  assert.match(html, /<link rel="canonical" href="http:\/\/localhost:3100\/buildings\/BSN-001"\/>/);
  const r = await fetch(`${BASE}/lease`);
  assert.match(r.headers.get('x-robots-tag') ?? '', /noindex/);
  assert.match(await (await fetch(`${BASE}/robots.txt`)).text(), /Disallow: \//);
});

test('모바일 문의: QR 유입 → 이중 클릭에도 1건, 접수번호 표시, 유입 기록·알림 실패에도 저장', async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/q/Q-002`);
  await p.waitForURL(/buildings\/BSN-002/);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 390, '가로 스크롤 없음');
  await p.click('.contact-bar a:has-text("상담 신청")');
  await p.focus('#inq-phone');
  assert.ok(await p.locator('.contact-bar').evaluate((e) => getComputedStyle(e).display === 'none'), '입력 중에는 하단 바 숨김');
  await p.fill('#inq-phone', '010-1234-5678');
  await p.fill('#inq-msg', 'E2E 문의 내용');
  await p.check('input[name=consent_required]');
  await p.waitForTimeout(2700);
  await p.locator('form button[type=submit]').dblclick();
  await p.waitForSelector('text=문의가 접수되었습니다');
  const num = (await p.textContent('.notice.ok b:nth-of-type(1) ~ p b, .notice.ok p b')).trim();
  assert.match(num, /^INQ-/);
  await p.waitForTimeout(1500);
  const rows = await q("select * from bsn.inquiries where message = 'E2E 문의 내용'");
  assert.equal(rows.length, 1, '중복 생성 없음');
  assert.equal(rows[0].number, num);
  assert.equal(rows[0].first_touch.source, 'building');
  assert.equal(rows[0].first_touch.medium, 'qr');
  assert.equal(rows[0].qr_code, 'Q-002');
  assert.ok(rows[0].assigned_to, '담당자 배정');
  const n = await q('select status, attempts from bsn.notifications where inquiry_id = $1', [rows[0].id]);
  assert.equal(n[0].status, 'failed', '알림 실패가 기록됨 (웹훅 미도달)');
  // 내부 이동 후에도 최초 유입이 덮어써지지 않음
  await p.goto(`${BASE}/lease`); await p.goto(`${BASE}/buildings/BSN-001`);
  const ft = await p.evaluate(() => JSON.parse(localStorage.getItem('bsn_ft')));
  assert.equal(ft.medium, 'qr');
  const urlEvents = await q("select path from bsn.page_events where path like '%010%' or path like '%@%'");
  assert.equal(urlEvents.length, 0, '이용 기록에 개인정보 없음');
  await ctx.close();
});

test('저장 실패는 접수 성공으로 표시하지 않음', async () => {
  const p = await browser.newPage();
  await p.goto(`${BASE}/inquiry`);
  await q("update bsn.settings set privacy_consent_version = 'v-changed'");
  await p.fill('#inq-phone', '010-2222-3333'); await p.check('input[name=consent_required]');
  await p.waitForTimeout(2700);
  await p.click('form button[type=submit]');
  await p.waitForSelector('[role=alert]');
  assert.ok(!(await p.textContent('main')).includes('접수되었습니다'));
  assert.equal((await p.inputValue('#inq-phone')), '010-2222-3333', '입력값 유지');
  assert.equal((await q("select count(*)::int as n from bsn.inquiries where contact_phone = '010-2222-3333'"))[0].n, 0);
  await q("update bsn.settings set privacy_consent_version = 'draft-0'");
  await p.close();
});

test('관리자(MFA) 조건 변경 → 목록·상세 동시 반영, 계약 확정 → 겹치는 통임대 보류·QR 종료 안내', async () => {
  const p = await browser.newPage();
  await login(p, 'sample-admin@example.com', true);
  // L-002 = 나래타워 2F, L-004 = 2~3층 통임대, Q-003 = L-002 브로셔 QR
  await p.goto(`${BASE}/admin/listings/L-002`);
  await p.fill('#rent_krw', '4300000');
  await p.click('button:has-text("조건 저장")');
  await p.waitForSelector('text=저장했습니다');
  const t0 = Date.now();
  const list = await (await fetch(`${BASE}/lease`)).text();
  const detail = await (await fetch(`${BASE}/buildings/BSN-002`)).text();
  assert.ok(list.includes('430만원') && detail.includes('430만원'), '목록과 상세 모두 반영');
  assert.ok(Date.now() - t0 < 60_000);

  p.on('dialog', (d) => d.accept());
  await p.click('form:has(input[name=state][value=contracted]) button');
  await p.waitForSelector('text=계약 완료 처리했습니다');
  assert.match(await p.textContent('.flash'), /L-004/);
  const st = Object.fromEntries((await q("select id, recruit_state from bsn.listings where building_id = 'BSN-002'")).map((r) => [r.id, r.recruit_state]));
  assert.deepEqual(st, { 'L-002': 'contracted', 'L-003': 'recruiting', 'L-004': 'hold', 'L-005': 'recruiting' });
  const tasks = (await q("select kind from bsn.tasks where building_id = 'BSN-002' and status = 'open'")).map((r) => r.kind);
  assert.ok(tasks.includes('stop_external_ads') && tasks.includes('remove_print') && tasks.includes('recheck_listing'));

  const v = await browser.newPage();
  await v.goto(`${BASE}/q/Q-003`);
  const first = await v.locator('main .notice.bad').first().textContent();
  assert.match(first, /2F 모집은 종료되었습니다/);
  assert.ok((await v.textContent('main')).includes('같은 건물의 다른 모집 공간'));
  const lease = await (await fetch(`${BASE}/lease`)).text();
  assert.ok(!lease.includes('L-002') && !lease.includes('2~3층 통임대'), '계약·보류 모집건은 활성 목록에서 제외');
  await v.close(); await p.close();
});

test('담당 직원 권한: 관리자 화면 차단, 담당 외 건물 수정 불가', async () => {
  const p = await browser.newPage();
  await login(p, 'sample-agent-b@example.com', false);
  await p.goto(`${BASE}/admin/staff`);
  assert.match(p.url(), /denied=1/);
  const r = await p.request.get(`${BASE}/admin/export/inquiries?format=json`, { maxRedirects: 0 });
  assert.notEqual(r.status(), 200);
  await p.goto(`${BASE}/admin/buildings/BSN-001`);
  assert.ok(await p.locator('text=담당 건물이 아니어서 조회만 가능').isVisible());
  assert.equal(await p.locator('button:has-text("건물 정보 저장")').count(), 0);
  // 화면을 우회해 서버 액션 대신 업로드 경로로 직접 요청해도 거부
  const fd = new FormData(); fd.append('building_id', 'BSN-001');
  const up = await p.request.post(`${BASE}/admin/upload`, { multipart: { building_id: 'BSN-001', kind: 'photo', file: { name: 'a.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([0xff, 0xd8, 0xff, 0]) } }, maxRedirects: 0 });
  assert.match(up.headers()['location'] ?? '', /err=/);
  await p.close();
});

test('사진 업로드: 원본 비공개 보관, 공개본은 EXIF 제거, 공개 전환 전에는 노출 안 됨', async () => {
  const p = await browser.newPage();
  await login(p, 'sample-admin@example.com', true);
  const jpg = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#888' } })
    .withExif({ IFD0: { Make: 'TestCam', Artist: 'secret-person' } }).jpeg().toBuffer();
  await p.goto(`${BASE}/admin/buildings/BSN-001#media`);
  await p.setInputFiles('input[type=file][name=file]', { name: 'test.jpg', mimeType: 'image/jpeg', buffer: jpg });
  await p.click('button:has-text("업로드")');
  await p.waitForSelector('text=내부 자료로 업로드했습니다');
  const m = (await q("select * from bsn.media where caption = 'test' order by created_at desc limit 1"))[0];
  assert.equal(m.visibility, 'internal');
  assert.equal((await fetch(`${BASE}/media/${m.id}`)).status, 404, '공개 전환 전');
  await q("update bsn.media set visibility = 'public', usage_rights = 'bsn_owned' where id = $1", [m.id]);
  const pub = Buffer.from(await (await fetch(`${BASE}/media/${m.id}`)).arrayBuffer());
  const meta = await sharp(pub).metadata();
  assert.equal(meta.format, 'webp');
  assert.ok(!meta.exif && !pub.includes(Buffer.from('secret-person')), 'EXIF 제거');
  assert.equal((await fetch(`${BASE}/media/${m.id}?internal=1`)).status, 401, '원본은 로그인 필요');
  await p.close();
});

test('QR PNG·SVG 다운로드: 디코딩하면 고정 주소', async () => {
  const p = await browser.newPage();
  await login(p, 'sample-admin@example.com', true);
  const png = await p.request.get(`${BASE}/admin/qr-download/Q-001?format=png`);
  const img = PNG.sync.read(Buffer.from(await png.body()));
  const code = jsQR(new Uint8ClampedArray(img.data), img.width, img.height);
  assert.equal(code.data, `${BASE}/q/Q-001`);
  const svg = await p.request.get(`${BASE}/admin/qr-download/Q-001?format=svg`);
  assert.match(await svg.text(), /<svg/);
  await p.close();
});

test('주기 작업: 비밀값 없으면 거부, 있으면 알림 재시도 실행', async () => {
  assert.equal((await fetch(`${BASE}/api/cron`)).status, 401);
  const r = await fetch(`${BASE}/api/cron`, { headers: { authorization: 'Bearer e2e-cron-secret' } });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.ok('notifications' in j && j.anonymized === 0);
});

test('관리자 전 화면이 오류 없이 열림 (운영 관리자·담당 직원)', async () => {
  const paths = ['/admin', '/admin/inquiries', '/admin/buildings', '/admin/buildings/BSN-002', '/admin/listings/L-004', '/admin/tasks', '/admin/qr',
    '/admin/campaigns', '/admin/stats', '/admin/reports/BSN-002', '/admin/me', '/admin/staff', '/admin/settings', '/admin/notifications', '/admin/audit', '/admin/export'];
  for (const [email, mfa] of [['sample-admin@example.com', true], ['sample-agent-a@example.com', false]]) {
    const p = await browser.newPage();
    await login(p, email, mfa);
    for (const path of paths) {
      const r = await p.goto(BASE + path);
      assert.equal(r.status(), 200, `${email} ${path}`);
    }
    await p.close();
  }
});
