'use strict';

const crypto = require('node:crypto');
const { db, hashPassword, verifyPassword, getSettings, setSetting } = require('./db');
const { PROPERTY_FIELDS, BUYER_FIELDS, pickFields, guessMapping } = require('./fields');
const { scoreMatch, BASE_WEIGHTS, LABELS } = require('./matching');
const U = require('./util');

const SESSION_DAYS = 14;

/* ------------------------- 공통 헬퍼 ------------------------- */

const bindable = (v) => {
  if (v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number' && !Number.isFinite(v)) return null;
  return v;
};

function insertRow(table, data) {
  const cols = Object.keys(data);
  const sql = `INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`;
  const info = db.prepare(sql).run(...cols.map((c) => bindable(data[c])));
  return Number(info.lastInsertRowid);
}

function updateRow(table, id, data) {
  const cols = Object.keys(data);
  if (!cols.length) return;
  const sql = `UPDATE ${table} SET ${cols.map((c) => `${c}=?`).join(',')} WHERE id=?`;
  db.prepare(sql).run(...cols.map((c) => bindable(data[c])), id);
}

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/* ------------------------- 인증 ------------------------- */

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const exp = new Date(now.getTime() + SESSION_DAYS * 86400000);
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?,?,?,?)')
    .run(token, userId, now.toISOString(), exp.toISOString());
  return { token, expires: exp };
}

function userFromToken(token) {
  if (!token) return null;
  const row = db.prepare(
    `SELECT s.expires_at, u.id, u.login_id, u.name, u.role, u.phone, u.active
     FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`
  ).get(token);
  if (!row) return null;
  if (Date.parse(row.expires_at) < Date.now() || !row.active) {
    db.prepare('DELETE FROM sessions WHERE token=?').run(token);
    return null;
  }
  return { id: row.id, login_id: row.login_id, name: row.name, role: row.role, phone: row.phone };
}

/* ------------------------- 조회/가공 ------------------------- */

const AGENT_JOIN = 'LEFT JOIN users au ON au.id = t.agent_id';

function decorateProperty(p) {
  if (!p) return p;
  return {
    ...p,
    land_area_py: U.round(U.m2ToPy(p.land_area_m2), 1),
    total_floor_area_py: U.round(U.m2ToPy(p.total_floor_area_m2), 1),
    gross_yield: U.round(U.grossYield(p), 2),
    price_per_py: U.round(U.pricePerPy(p), 0),
    days_since_verified: U.daysSince(p.last_verified_at || p.updated_at),
  };
}

function decorateBuyer(b) {
  if (!b) return b;
  return {
    ...b,
    pref_regions: U.parseJson(b.pref_regions, []),
    pref_uses: U.parseJson(b.pref_uses, []),
    days_since_contact: U.daysSince(b.last_contact_at || b.updated_at),
  };
}

const listProperties = (f = {}) => {
  const where = [];
  const args = [];
  if (f.status) { where.push('t.status = ?'); args.push(f.status); }
  if (f.sigungu) { where.push('t.sigungu = ?'); args.push(f.sigungu); }
  if (f.dong) { where.push('t.dong = ?'); args.push(f.dong); }
  if (f.agent_id) { where.push('t.agent_id = ?'); args.push(Number(f.agent_id)); }
  if (f.priceMin) { where.push('t.price_manwon >= ?'); args.push(Number(f.priceMin)); }
  if (f.priceMax) { where.push('t.price_manwon <= ?'); args.push(Number(f.priceMax)); }
  if (f.landMinPy) { where.push('t.land_area_m2 >= ?'); args.push(Number(f.landMinPy) * U.PY); }
  if (f.landMaxPy) { where.push('t.land_area_m2 <= ?'); args.push(Number(f.landMaxPy) * U.PY); }
  if (f.q) {
    where.push('(COALESCE(t.name,\'\') LIKE ? OR COALESCE(t.address,\'\') LIKE ? OR COALESCE(t.code,\'\') LIKE ? OR COALESCE(t.memo,\'\') LIKE ?)');
    const like = `%${f.q}%`;
    args.push(like, like, like, like);
  }
  const sortMap = {
    recent: 't.updated_at DESC',
    price_desc: 't.price_manwon DESC',
    price_asc: 't.price_manwon ASC',
    yield_desc: '(t.monthly_rent_manwon * 12.0) / NULLIF(t.price_manwon - COALESCE(t.deposit_manwon,0), 0) DESC',
    area_desc: 't.land_area_m2 DESC',
  };
  const order = sortMap[f.sort] || sortMap.recent;
  const sql = `SELECT t.*, au.name AS agent_name FROM properties t ${AGENT_JOIN}
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order} LIMIT ? OFFSET ?`;
  const rows = db.prepare(sql).all(...args, Number(f.limit || 200), Number(f.offset || 0));
  const total = db.prepare(`SELECT COUNT(*) AS c FROM properties t ${where.length ? 'WHERE ' + where.join(' AND ') : ''}`).get(...args).c;
  let list = rows.map(decorateProperty);
  if (f.yieldMin) list = list.filter((p) => p.gross_yield !== null && p.gross_yield >= Number(f.yieldMin));
  return { items: list, total };
};

const listBuyers = (f = {}) => {
  const where = [];
  const args = [];
  if (f.status) { where.push('t.status = ?'); args.push(f.status); }
  if (f.purpose) { where.push('t.purpose = ?'); args.push(f.purpose); }
  if (f.agent_id) { where.push('t.agent_id = ?'); args.push(Number(f.agent_id)); }
  if (f.budgetMin) { where.push('COALESCE(t.budget_max_manwon, t.budget_min_manwon) >= ?'); args.push(Number(f.budgetMin)); }
  if (f.budgetMax) { where.push('COALESCE(t.budget_min_manwon, t.budget_max_manwon) <= ?'); args.push(Number(f.budgetMax)); }
  if (f.region) { where.push('COALESCE(t.pref_regions,\'\') LIKE ?'); args.push(`%${f.region}%`); }
  if (f.q) {
    where.push('(COALESCE(t.name,\'\') LIKE ? OR COALESCE(t.phone,\'\') LIKE ? OR COALESCE(t.company,\'\') LIKE ? OR COALESCE(t.memo,\'\') LIKE ?)');
    const like = `%${f.q}%`;
    args.push(like, like, like, like);
  }
  const sortMap = {
    recent: 't.updated_at DESC',
    budget_desc: 'COALESCE(t.budget_max_manwon,0) DESC',
    contact_old: 'COALESCE(t.last_contact_at, t.created_at) ASC',
  };
  const order = sortMap[f.sort] || sortMap.recent;
  const sql = `SELECT t.*, au.name AS agent_name FROM buyers t ${AGENT_JOIN}
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order} LIMIT ? OFFSET ?`;
  const rows = db.prepare(sql).all(...args, Number(f.limit || 200), Number(f.offset || 0));
  const total = db.prepare(`SELECT COUNT(*) AS c FROM buyers t ${where.length ? 'WHERE ' + where.join(' AND ') : ''}`).get(...args).c;
  return { items: rows.map(decorateBuyer), total };
};

const getProperty = (id) => decorateProperty(
  db.prepare(`SELECT t.*, au.name AS agent_name FROM properties t ${AGENT_JOIN} WHERE t.id=?`).get(Number(id))
);
const getBuyer = (id) => decorateBuyer(
  db.prepare(`SELECT t.*, au.name AS agent_name FROM buyers t ${AGENT_JOIN} WHERE t.id=?`).get(Number(id))
);

const proposalMap = () => {
  const map = new Map();
  for (const r of db.prepare('SELECT * FROM proposals').all()) map.set(`${r.property_id}:${r.buyer_id}`, r);
  return map;
};

/* ------------------------- 매칭 ------------------------- */

function activeProperties() {
  return db.prepare("SELECT t.*, au.name AS agent_name FROM properties t " + AGENT_JOIN + " WHERE t.status IN ('진행','보류')").all();
}
function activeBuyers() {
  return db.prepare("SELECT t.*, au.name AS agent_name FROM buyers t " + AGENT_JOIN + " WHERE t.status IN ('활성','보류')").all();
}

function summarizeProperty(p) {
  return {
    id: p.id, code: p.code, name: p.name, status: p.status,
    address: p.address, sigungu: p.sigungu, dong: p.dong, main_use: p.main_use,
    price_manwon: p.price_manwon, land_area_py: U.round(U.m2ToPy(p.land_area_m2), 1),
    total_floor_area_py: U.round(U.m2ToPy(p.total_floor_area_m2), 1),
    gross_yield: U.round(U.grossYield(p), 2), price_per_py: U.round(U.pricePerPy(p), 0),
    agent_name: p.agent_name, agent_id: p.agent_id,
  };
}
function summarizeBuyer(b) {
  return {
    id: b.id, name: b.name, phone: b.phone, company: b.company, status: b.status, grade: b.grade,
    budget_min_manwon: b.budget_min_manwon, budget_max_manwon: b.budget_max_manwon,
    purpose: b.purpose, target_yield: b.target_yield,
    pref_regions: U.parseJson(b.pref_regions, []),
    agent_name: b.agent_name, agent_id: b.agent_id,
    days_since_contact: U.daysSince(b.last_contact_at || b.updated_at),
  };
}

function matchesForProperty(id, opts = {}) {
  const settings = getSettings();
  const prop = db.prepare('SELECT * FROM properties WHERE id=?').get(Number(id));
  if (!prop) throw new HttpError(404, '매물을 찾을 수 없습니다');
  const props = proposalMap();
  const min = opts.minScore !== undefined ? Number(opts.minScore) : settings.minMatchScore;
  const out = [];
  for (const b of activeBuyers()) {
    const r = scoreMatch(prop, b, settings);
    if (r.excluded || r.score < min) continue;
    out.push({ buyer: summarizeBuyer(b), ...r, proposal: props.get(`${prop.id}:${b.id}`) || null });
  }
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, Number(opts.limit || 30));
}

function matchesForBuyer(id, opts = {}) {
  const settings = getSettings();
  const buyer = db.prepare('SELECT * FROM buyers WHERE id=?').get(Number(id));
  if (!buyer) throw new HttpError(404, '고객을 찾을 수 없습니다');
  const props = proposalMap();
  const min = opts.minScore !== undefined ? Number(opts.minScore) : settings.minMatchScore;
  const out = [];
  for (const p of activeProperties()) {
    const r = scoreMatch(p, buyer, settings);
    if (r.excluded || r.score < min) continue;
    out.push({ property: summarizeProperty(p), ...r, proposal: props.get(`${p.id}:${buyer.id}`) || null });
  }
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, Number(opts.limit || 30));
}

// 전체 매칭 보드: 아직 제안하지 않은 조합 위주로 상위 노출
function matchBoard(opts = {}) {
  const settings = getSettings();
  const min = opts.minScore !== undefined && opts.minScore !== '' ? Number(opts.minScore) : settings.minMatchScore;
  const props = proposalMap();
  const properties = activeProperties();
  const buyers = activeBuyers();
  const rows = [];
  for (const p of properties) {
    if (opts.agent_id && String(p.agent_id) !== String(opts.agent_id) ) {
      // 담당자 필터는 매물/고객 중 하나만 일치해도 통과 (아래에서 재확인)
    }
    for (const b of buyers) {
      const r = scoreMatch(p, b, settings);
      if (r.excluded || r.score < min) continue;
      if (opts.agent_id && String(p.agent_id) !== String(opts.agent_id) && String(b.agent_id) !== String(opts.agent_id)) continue;
      const proposal = props.get(`${p.id}:${b.id}`) || null;
      if (opts.onlyNew === true && proposal) continue;
      rows.push({
        property: summarizeProperty(p),
        buyer: summarizeBuyer(b),
        score: r.score,
        breakdown: r.breakdown,
        adjustments: r.adjustments,
        proposal,
      });
    }
  }
  rows.sort((a, b) => (a.proposal ? 1 : 0) - (b.proposal ? 1 : 0) || b.score - a.score);
  return { total: rows.length, items: rows.slice(0, Number(opts.limit || 100)) };
}

/* ------------------------- 대시보드 ------------------------- */

function dashboard(user) {
  const settings = getSettings();
  const one = (sql, ...a) => db.prepare(sql).get(...a);
  const stats = {
    properties_active: one("SELECT COUNT(*) c FROM properties WHERE status='진행'").c,
    properties_total: one('SELECT COUNT(*) c FROM properties').c,
    buyers_active: one("SELECT COUNT(*) c FROM buyers WHERE status='활성'").c,
    buyers_total: one('SELECT COUNT(*) c FROM buyers').c,
    proposals_open: one("SELECT COUNT(*) c FROM proposals WHERE stage NOT IN ('계약','거절')").c,
    contracts: one("SELECT COUNT(*) c FROM proposals WHERE stage='계약'").c,
    new_properties_7d: one("SELECT COUNT(*) c FROM properties WHERE created_at >= ?", new Date(Date.now() - 7 * 86400000).toISOString()).c,
  };

  const board = matchBoard({ minScore: settings.minMatchScore, onlyNew: true, limit: 12 });

  const staleBuyers = db.prepare(
    `SELECT t.*, au.name AS agent_name FROM buyers t ${AGENT_JOIN}
     WHERE t.status='활성' ORDER BY COALESCE(t.last_contact_at, t.created_at) ASC LIMIT 40`
  ).all().map(decorateBuyer)
    .filter((b) => (b.days_since_contact ?? 999) >= settings.staleBuyerDays)
    .slice(0, 10);

  const staleProperties = db.prepare(
    `SELECT t.*, au.name AS agent_name FROM properties t ${AGENT_JOIN}
     WHERE t.status='진행' ORDER BY COALESCE(t.last_verified_at, t.created_at) ASC LIMIT 40`
  ).all().map(decorateProperty)
    .filter((p) => (p.days_since_verified ?? 999) >= settings.stalePropertyDays)
    .slice(0, 10);

  // 고득점 고객이 하나도 없는 매물 (= 수요를 못 찾은 매물)
  const buyers = activeBuyers();
  const orphanProperties = [];
  for (const p of db.prepare("SELECT * FROM properties WHERE status='진행'").all()) {
    let best = 0;
    for (const b of buyers) {
      const r = scoreMatch(p, b, settings);
      if (!r.excluded && r.score > best) best = r.score;
    }
    if (best < settings.minMatchScore) orphanProperties.push({ ...summarizeProperty(p), best_score: U.round(best, 1) });
  }
  orphanProperties.sort((a, b) => b.best_score - a.best_score);

  const pipeline = db.prepare('SELECT stage, COUNT(*) c FROM proposals GROUP BY stage').all();

  return {
    stats,
    settings,
    opportunities: board.items,
    opportunities_total: board.total,
    stale_buyers: staleBuyers,
    stale_properties: staleProperties,
    orphan_properties: orphanProperties.slice(0, 10),
    pipeline,
    me: user,
  };
}

/* ------------------------- 가져오기 ------------------------- */

function importRows(type, rows, opts, user) {
  const fields = type === 'buyer' ? BUYER_FIELDS : PROPERTY_FIELDS;
  const table = type === 'buyer' ? 'buyers' : 'properties';
  const now = U.nowIso();
  let created = 0; let updated = 0; const errors = [];

  const run = db.prepare('SELECT 1');
  db.exec('BEGIN');
  try {
    rows.forEach((raw, i) => {
      try {
        const data = pickFields(raw, fields);
        if (type === 'property') {
          // 주소만 있고 구/동이 비었으면 자동 파싱
          if ((!data.sigungu || !data.dong) && data.address) {
            const r = U.parseRegion(data.address);
            data.sigungu = data.sigungu || r.sigungu;
            data.dong = data.dong || r.dong;
            data.sido = data.sido || r.sido;
          }
          if (!data.status) data.status = '진행';
          if (!data.received_at) data.received_at = U.today();
          if (!data.last_verified_at) data.last_verified_at = U.today();
          if (!data.address && !data.name && !data.code) throw new Error('주소/건물명/매물번호가 모두 비어 있음');
        } else {
          if (!data.name) throw new Error('고객명이 비어 있음');
          if (!data.status) data.status = '활성';
        }
        if (data.agent_id === undefined || data.agent_id === null) data.agent_id = user.id;

        // upsert 키: 매물=매물번호 또는 주소, 고객=연락처 또는 이름
        let existing = null;
        if (opts.mode === 'upsert') {
          if (type === 'property') {
            if (data.code) existing = db.prepare('SELECT id FROM properties WHERE code=?').get(data.code);
            if (!existing && data.address) existing = db.prepare('SELECT id FROM properties WHERE address=?').get(data.address);
          } else {
            if (data.phone) existing = db.prepare('SELECT id FROM buyers WHERE phone=?').get(data.phone);
            if (!existing && data.name) existing = db.prepare('SELECT id FROM buyers WHERE name=? AND COALESCE(phone,\'\')=\'\'').get(data.name);
          }
        }
        if (existing) {
          updateRow(table, existing.id, { ...data, updated_at: now });
          updated += 1;
        } else {
          insertRow(table, { ...data, created_at: now, updated_at: now });
          created += 1;
        }
      } catch (e) {
        errors.push({ row: i + 1, message: e.message });
      }
    });
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  void run;
  return { created, updated, errors, total: rows.length };
}

/* ------------------------- 라우팅 ------------------------- */

const json = (data, status = 200, headers = {}) => ({ status, data, headers });

async function handleApi(ctx) {
  const { method, segments, query, body, user } = ctx;
  const [head, ...rest] = segments; // segments: ['properties','12']

  /* --- 인증 불필요 --- */
  if (head === 'login' && method === 'POST') {
    const row = db.prepare('SELECT * FROM users WHERE login_id=? AND active=1').get(String(body.login_id || '').trim());
    if (!row || !verifyPassword(String(body.password || ''), row.password_hash)) {
      throw new HttpError(401, '아이디 또는 비밀번호가 올바르지 않습니다');
    }
    const { token, expires } = createSession(row.id);
    return json({ user: { id: row.id, login_id: row.login_id, name: row.name, role: row.role } }, 200, {
      'Set-Cookie': `dy_session=${token}; HttpOnly; Path=/; SameSite=Lax; Expires=${expires.toUTCString()}`,
    });
  }
  if (head === 'me' && method === 'GET') {
    if (!user) throw new HttpError(401, '로그인이 필요합니다');
    return json({ user, settings: getSettings() });
  }

  if (!user) throw new HttpError(401, '로그인이 필요합니다');

  if (head === 'logout' && method === 'POST') {
    if (ctx.token) db.prepare('DELETE FROM sessions WHERE token=?').run(ctx.token);
    return json({ ok: true }, 200, { 'Set-Cookie': 'dy_session=; HttpOnly; Path=/; Max-Age=0' });
  }

  /* --- 사용자 --- */
  if (head === 'users') {
    if (method === 'GET') {
      return json({ items: db.prepare('SELECT id, login_id, name, role, phone, active FROM users ORDER BY id').all() });
    }
    if (method === 'POST') {
      if (user.role !== 'admin') throw new HttpError(403, '관리자만 가능합니다');
      const id = insertRow('users', {
        login_id: String(body.login_id || '').trim(),
        name: String(body.name || '').trim(),
        role: body.role === 'admin' ? 'admin' : 'agent',
        phone: body.phone || null,
        password_hash: hashPassword(String(body.password || '1234')),
        active: 1,
        created_at: U.nowIso(),
      });
      return json({ id });
    }
    if (method === 'PUT' && rest[0] === 'password') {
      const row = db.prepare('SELECT * FROM users WHERE id=?').get(user.id);
      if (!verifyPassword(String(body.current || ''), row.password_hash)) throw new HttpError(400, '현재 비밀번호가 다릅니다');
      if (String(body.next || '').length < 4) throw new HttpError(400, '새 비밀번호는 4자 이상이어야 합니다');
      updateRow('users', user.id, { password_hash: hashPassword(String(body.next)) });
      return json({ ok: true });
    }
  }

  /* --- 매물 --- */
  if (head === 'properties') {
    const id = rest[0];
    if (method === 'GET' && !id) return json(listProperties(query));
    if (method === 'GET' && id) {
      const p = getProperty(id);
      if (!p) throw new HttpError(404, '매물을 찾을 수 없습니다');
      return json({
        property: p,
        matches: matchesForProperty(id, { minScore: query.minScore, limit: 20 }),
        proposals: db.prepare(
          `SELECT pr.*, b.name AS buyer_name, b.phone AS buyer_phone FROM proposals pr
           JOIN buyers b ON b.id = pr.buyer_id WHERE pr.property_id=? ORDER BY pr.updated_at DESC`
        ).all(Number(id)),
        activities: db.prepare(
          `SELECT a.*, u.name AS agent_name FROM activities a LEFT JOIN users u ON u.id=a.agent_id
           WHERE a.property_id=? ORDER BY a.created_at DESC LIMIT 50`
        ).all(Number(id)),
      });
    }
    if (method === 'POST' && !id) {
      const data = pickFields(body, PROPERTY_FIELDS);
      if ((!data.sigungu || !data.dong) && data.address) {
        const r = U.parseRegion(data.address);
        data.sigungu = data.sigungu || r.sigungu;
        data.dong = data.dong || r.dong;
        data.sido = data.sido || r.sido;
      }
      const now = U.nowIso();
      const newId = insertRow('properties', {
        status: '진행', agent_id: user.id, received_at: U.today(), last_verified_at: U.today(),
        ...data, created_at: now, updated_at: now,
      });
      return json({ id: newId });
    }
    if (method === 'PUT' && id) {
      const data = pickFields(body, PROPERTY_FIELDS);
      updateRow('properties', Number(id), { ...data, updated_at: U.nowIso() });
      return json({ ok: true });
    }
    if (method === 'POST' && id && rest[1] === 'verify') {
      updateRow('properties', Number(id), { last_verified_at: U.today(), updated_at: U.nowIso() });
      return json({ ok: true });
    }
    if (method === 'DELETE' && id) {
      db.prepare('DELETE FROM properties WHERE id=?').run(Number(id));
      return json({ ok: true });
    }
  }

  /* --- 고객 --- */
  if (head === 'buyers') {
    const id = rest[0];
    if (method === 'GET' && !id) return json(listBuyers(query));
    if (method === 'GET' && id) {
      const b = getBuyer(id);
      if (!b) throw new HttpError(404, '고객을 찾을 수 없습니다');
      return json({
        buyer: b,
        matches: matchesForBuyer(id, { minScore: query.minScore, limit: 20 }),
        proposals: db.prepare(
          `SELECT pr.*, p.name AS property_name, p.address AS property_address, p.price_manwon
           FROM proposals pr JOIN properties p ON p.id = pr.property_id
           WHERE pr.buyer_id=? ORDER BY pr.updated_at DESC`
        ).all(Number(id)),
        activities: db.prepare(
          `SELECT a.*, u.name AS agent_name FROM activities a LEFT JOIN users u ON u.id=a.agent_id
           WHERE a.buyer_id=? ORDER BY a.created_at DESC LIMIT 50`
        ).all(Number(id)),
      });
    }
    if (method === 'POST' && !id) {
      const data = pickFields(body, BUYER_FIELDS);
      if (!data.name) throw new HttpError(400, '고객명은 필수입니다');
      const now = U.nowIso();
      const newId = insertRow('buyers', {
        status: '활성', agent_id: user.id, last_contact_at: U.today(),
        ...data, created_at: now, updated_at: now,
      });
      return json({ id: newId });
    }
    if (method === 'PUT' && id) {
      const data = pickFields(body, BUYER_FIELDS);
      updateRow('buyers', Number(id), { ...data, updated_at: U.nowIso() });
      return json({ ok: true });
    }
    if (method === 'DELETE' && id) {
      db.prepare('DELETE FROM buyers WHERE id=?').run(Number(id));
      return json({ ok: true });
    }
  }

  /* --- 매칭 --- */
  if (head === 'matches' && method === 'GET') {
    if (rest[0] === 'property') return json({ items: matchesForProperty(rest[1], query) });
    if (rest[0] === 'buyer') return json({ items: matchesForBuyer(rest[1], query) });
    return json(matchBoard({ ...query, onlyNew: query.onlyNew === '1' }));
  }

  /* --- 제안 이력 --- */
  if (head === 'proposals') {
    const id = rest[0];
    if (method === 'GET' && !id) {
      return json({
        items: db.prepare(
          `SELECT pr.*, p.name AS property_name, p.address AS property_address, p.price_manwon,
                  b.name AS buyer_name, u.name AS agent_name
           FROM proposals pr
           JOIN properties p ON p.id=pr.property_id
           JOIN buyers b ON b.id=pr.buyer_id
           LEFT JOIN users u ON u.id=pr.agent_id
           ORDER BY pr.updated_at DESC LIMIT 300`
        ).all(),
      });
    }
    if (method === 'POST' && !id) {
      const now = U.nowIso();
      const propertyId = Number(body.property_id);
      const buyerId = Number(body.buyer_id);
      const existing = db.prepare('SELECT id FROM proposals WHERE property_id=? AND buyer_id=?').get(propertyId, buyerId);
      if (existing) {
        updateRow('proposals', existing.id, {
          stage: body.stage || '제안', memo: body.memo ?? null, score: body.score ?? null, updated_at: now,
        });
        return json({ id: existing.id, updated: true });
      }
      const newId = insertRow('proposals', {
        property_id: propertyId, buyer_id: buyerId,
        stage: body.stage || '제안', score: body.score ?? null,
        agent_id: user.id, memo: body.memo || null, created_at: now, updated_at: now,
      });
      db.prepare('UPDATE buyers SET last_contact_at=? WHERE id=?').run(U.today(), buyerId);
      return json({ id: newId });
    }
    if (method === 'PUT' && id) {
      const patch = {};
      if (body.stage) patch.stage = body.stage;
      if ('memo' in body) patch.memo = body.memo;
      patch.updated_at = U.nowIso();
      updateRow('proposals', Number(id), patch);
      return json({ ok: true });
    }
    if (method === 'DELETE' && id) {
      db.prepare('DELETE FROM proposals WHERE id=?').run(Number(id));
      return json({ ok: true });
    }
  }

  /* --- 접촉 기록 --- */
  if (head === 'activities' && method === 'POST') {
    const now = U.nowIso();
    const id = insertRow('activities', {
      property_id: body.property_id ? Number(body.property_id) : null,
      buyer_id: body.buyer_id ? Number(body.buyer_id) : null,
      agent_id: user.id, type: body.type || '메모', content: body.content || '', created_at: now,
    });
    if (body.buyer_id) db.prepare('UPDATE buyers SET last_contact_at=? WHERE id=?').run(U.today(), Number(body.buyer_id));
    if (body.property_id) db.prepare('UPDATE properties SET last_verified_at=? WHERE id=?').run(U.today(), Number(body.property_id));
    return json({ id });
  }

  /* --- 대시보드 --- */
  if (head === 'dashboard' && method === 'GET') return json(dashboard(user));

  /* --- 가져오기 / 내보내기 --- */
  if (head === 'import') {
    if (method === 'POST' && rest[0] === 'preview') {
      const fields = body.type === 'buyer' ? BUYER_FIELDS : PROPERTY_FIELDS;
      return json({ mapping: guessMapping(body.headers || [], fields) });
    }
    if (method === 'POST') {
      const type = body.type === 'buyer' ? 'buyer' : 'property';
      return json(importRows(type, body.rows || [], { mode: body.mode || 'append' }, user));
    }
  }
  if (head === 'export' && method === 'GET') {
    if (query.type === 'buyer') return json({ items: listBuyers({ limit: 100000 }).items });
    return json({ items: listProperties({ limit: 100000 }).items });
  }

  /* --- 설정 --- */
  if (head === 'settings') {
    if (method === 'GET') return json({ settings: getSettings(), baseWeights: BASE_WEIGHTS, labels: LABELS });
    if (method === 'PUT') {
      if (user.role !== 'admin') throw new HttpError(403, '관리자만 변경할 수 있습니다');
      if (body.weights) setSetting('weights', JSON.stringify(body.weights));
      for (const k of ['budget_over_limit', 'stale_property_days', 'stale_buyer_days', 'min_match_score']) {
        if (body[k] !== undefined) setSetting(k, String(body[k]));
      }
      return json({ settings: getSettings() });
    }
  }

  /* --- 메타 --- */
  if (head === 'meta' && method === 'GET') {
    return json({
      sigungu: db.prepare('SELECT DISTINCT sigungu FROM properties WHERE sigungu IS NOT NULL ORDER BY sigungu').all().map((r) => r.sigungu),
      dong: db.prepare('SELECT DISTINCT dong FROM properties WHERE dong IS NOT NULL ORDER BY dong').all().map((r) => r.dong),
      uses: db.prepare('SELECT DISTINCT main_use FROM properties WHERE main_use IS NOT NULL ORDER BY main_use').all().map((r) => r.main_use),
      agents: db.prepare('SELECT id, name FROM users WHERE active=1 ORDER BY name').all(),
    });
  }

  throw new HttpError(404, '알 수 없는 요청입니다');
}

module.exports = { handleApi, userFromToken, HttpError };
