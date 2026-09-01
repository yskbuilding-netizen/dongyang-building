'use strict';

const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { nowIso } = require('./util');

const DATA_DIR = process.env.DY_DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_PATH = path.join(DATA_DIR, 'matching.db');

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  login_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'agent',
  phone TEXT,
  password_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS properties (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT,
  name TEXT,
  status TEXT NOT NULL DEFAULT '진행',
  sido TEXT, sigungu TEXT, dong TEXT,
  address TEXT,
  zoning TEXT,
  main_use TEXT,
  land_area_m2 REAL,
  building_area_m2 REAL,
  total_floor_area_m2 REAL,
  bcr REAL,
  far REAL,
  floors_above INTEGER,
  floors_below INTEGER,
  elevator INTEGER,
  parking INTEGER,
  built_year INTEGER,
  price_manwon REAL,
  deposit_manwon REAL,
  monthly_rent_manwon REAL,
  maintenance_manwon REAL,
  loan_manwon REAL,
  vacancy_rate REAL,
  vacant_possible INTEGER,
  subway_min INTEGER,
  road_type TEXT,
  corner INTEGER,
  seller_name TEXT,
  seller_phone TEXT,
  sell_reason TEXT,
  negotiable INTEGER,
  urgent INTEGER,
  memo TEXT,
  agent_id INTEGER REFERENCES users(id),
  received_at TEXT,
  last_verified_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS buyers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT,
  company TEXT,
  status TEXT NOT NULL DEFAULT '활성',
  grade TEXT,
  budget_min_manwon REAL,
  budget_max_manwon REAL,
  equity_manwon REAL,
  loan_ok INTEGER,
  purpose TEXT,
  target_yield REAL,
  pref_regions TEXT,
  pref_uses TEXT,
  land_area_min_py REAL,
  land_area_max_py REAL,
  total_area_min_py REAL,
  total_area_max_py REAL,
  need_elevator INTEGER,
  need_parking INTEGER,
  max_built_age INTEGER,
  need_vacant INTEGER,
  urgency TEXT,
  memo TEXT,
  agent_id INTEGER REFERENCES users(id),
  last_contact_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS proposals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  buyer_id INTEGER NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
  stage TEXT NOT NULL DEFAULT '제안',
  score REAL,
  agent_id INTEGER REFERENCES users(id),
  memo TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(property_id, buyer_id)
);

CREATE TABLE IF NOT EXISTS activities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  property_id INTEGER REFERENCES properties(id) ON DELETE CASCADE,
  buyer_id INTEGER REFERENCES buyers(id) ON DELETE CASCADE,
  agent_id INTEGER REFERENCES users(id),
  type TEXT,
  content TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_prop_status ON properties(status);
CREATE INDEX IF NOT EXISTS idx_prop_region ON properties(sigungu, dong);
CREATE INDEX IF NOT EXISTS idx_prop_price ON properties(price_manwon);
CREATE INDEX IF NOT EXISTS idx_buyer_status ON buyers(status);
CREATE INDEX IF NOT EXISTS idx_prop_sessions ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_act_buyer ON activities(buyer_id);
CREATE INDEX IF NOT EXISTS idx_act_prop ON activities(property_id);
`;

db.exec(SCHEMA);

const hashPassword = (pw) => {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
};

const verifyPassword = (pw, stored) => {
  if (!stored) return false;
  const [alg, salt, hash] = stored.split('$');
  if (alg !== 'scrypt' || !salt || !hash) return false;
  const calc = crypto.scryptSync(pw, salt, 64);
  const known = Buffer.from(hash, 'hex');
  return calc.length === known.length && crypto.timingSafeEqual(calc, known);
};

// 최초 실행 시 관리자 계정 생성
const seedAdmin = () => {
  const row = db.prepare('SELECT COUNT(*) AS c FROM users').get();
  if (row.c > 0) return null;
  const pw = process.env.DY_ADMIN_PW || 'admin1234';
  db.prepare(
    'INSERT INTO users (login_id, name, role, password_hash, active, created_at) VALUES (?,?,?,?,1,?)'
  ).run('admin', '관리자', 'admin', hashPassword(pw), nowIso());
  return pw;
};

const DEFAULT_SETTINGS = {
  weights: JSON.stringify({ price: 30, region: 25, yield: 15, size: 15, use: 8, condition: 7 }),
  budget_over_limit: '0.3',      // 예산 초과 허용 상한 (30%)
  stale_property_days: '30',     // 매물 재확인 알림 기준
  stale_buyer_days: '21',        // 고객 미접촉 알림 기준
  min_match_score: '70',         // 추천 최소 점수
};

const initSettings = () => {
  const ins = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?,?)');
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) ins.run(k, v);
};

const getSettings = () => {
  const out = { ...DEFAULT_SETTINGS };
  for (const r of db.prepare('SELECT key, value FROM settings').all()) out[r.key] = r.value;
  return {
    weights: JSON.parse(out.weights),
    budgetOverLimit: Number(out.budget_over_limit),
    stalePropertyDays: Number(out.stale_property_days),
    staleBuyerDays: Number(out.stale_buyer_days),
    minMatchScore: Number(out.min_match_score),
  };
};

const setSetting = (key, value) => {
  db.prepare('INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
    .run(key, typeof value === 'string' ? value : JSON.stringify(value));
};

initSettings();
const initialAdminPw = seedAdmin();

module.exports = { db, DB_PATH, hashPassword, verifyPassword, getSettings, setSetting, initialAdminPw };
