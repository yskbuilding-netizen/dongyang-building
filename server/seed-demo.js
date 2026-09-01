'use strict';
/* 데모 데이터 생성기 — 실제 데이터와 섞이지 않도록 매물번호에 DEMO- 접두어를 씁니다.
   실행: node server/seed-demo.js   /   삭제: node server/seed-demo.js --clear */

const { db } = require('./db');
const { nowIso, today, parseRegion } = require('./util');

const clear = process.argv.includes('--clear');
if (clear) {
  db.exec("DELETE FROM properties WHERE code LIKE 'DEMO-%'");
  db.exec("DELETE FROM buyers WHERE memo LIKE '[데모]%'");
  console.log('데모 데이터를 삭제했습니다.');
  process.exit(0);
}

const now = nowIso();
const agent = db.prepare('SELECT id FROM users ORDER BY id LIMIT 1').get()?.id || null;

const P = [
  ['DEMO-001', '논현 코너빌딩', '서울시 강남구 논현동 200-6', '근린생활시설', '제3종일반주거지역', 330, 980, 5, 1, 2005, 450000, 20000, 1500, 1, 6, 1, 5],
  ['DEMO-002', '신사 가로수길빌딩', '서울시 강남구 신사동 545-12', '근린생활시설', '제2종일반주거지역', 264, 720, 4, 1, 1998, 620000, 30000, 1900, 1, 4, 3, 2],
  ['DEMO-003', '역삼 대로변빌딩', '서울시 강남구 역삼동 823-4', '업무시설', '일반상업지역', 495, 2400, 10, 3, 2012, 1350000, 80000, 5200, 1, 3, 20, 8],
  ['DEMO-004', '삼성동 소형빌딩', '서울시 강남구 삼성동 111-9', '근린생활시설', '제3종일반주거지역', 198, 560, 4, 1, 2001, 380000, 15000, 1150, 1, 7, 2, 0],
  ['DEMO-005', '성수 리모델링빌딩', '서울시 성동구 성수동2가 302-5', '근린생활시설', '준공업지역', 396, 1100, 5, 1, 1994, 520000, 25000, 1600, 0, 8, 4, 3],
  ['DEMO-006', '서초 법조타운빌딩', '서울시 서초구 서초동 1573-2', '업무시설', '일반상업지역', 462, 2100, 9, 3, 2008, 1180000, 70000, 4600, 1, 5, 18, 6],
  ['DEMO-007', '방배 주택가빌딩', '서울시 서초구 방배동 812-3', '근린생활시설', '제2종일반주거지역', 231, 610, 4, 1, 2003, 330000, 12000, 980, 0, 10, 3, 0],
  ['DEMO-008', '한남 언덕빌딩', '서울시 용산구 한남동 738-11', '근린생활시설', '제2종일반주거지역', 297, 800, 4, 1, 2016, 750000, 30000, 2100, 1, 9, 5, 0],
  ['DEMO-009', '청담 명품거리빌딩', '서울시 강남구 청담동 89-6', '근린생활시설', '일반상업지역', 363, 1250, 6, 2, 2010, 980000, 50000, 3400, 1, 6, 8, 0],
  ['DEMO-010', '마포 홍대상권빌딩', '서울시 마포구 서교동 358-14', '근린생활시설', '제2종일반주거지역', 264, 790, 5, 1, 2007, 420000, 18000, 1450, 1, 3, 2, 0],
  ['DEMO-011', '송파 문정동빌딩', '서울시 송파구 문정동 645-7', '업무시설', '일반상업지역', 429, 1800, 8, 2, 2015, 690000, 40000, 2500, 1, 5, 14, 0],
  ['DEMO-012', '논현 이면 소형', '서울시 강남구 논현동 118-3', '근린생활시설', '제2종일반주거지역', 165, 430, 4, 1, 1996, 280000, 8000, 780, 0, 11, 1, 0],
];

const insP = db.prepare(`INSERT INTO properties
 (code,name,status,sido,sigungu,dong,address,main_use,zoning,land_area_m2,total_floor_area_m2,
  floors_above,floors_below,built_year,price_manwon,deposit_manwon,monthly_rent_manwon,elevator,
  subway_min,vacancy_rate,parking,agent_id,received_at,last_verified_at,vacant_possible,negotiable,created_at,updated_at)
 VALUES (?,?,'진행',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);

for (const r of P) {
  const [code, name, address, use, zoning, land, total, fa, fb, year, price, dep, rent, ev, sub, vac, park] = r;
  const g = parseRegion(address);
  insP.run(code, name, g.sido, g.sigungu, g.dong, address, use, zoning, land, total, fa, fb, year,
    price, dep, rent, ev, sub, vac, park, agent, today(), today(), 0, 1, now, now);
}

const B = [
  ['김도현', '010-1000-0001', '도현자산', 'A', 350000, 500000, 200000, '임대수익', 3.5, [{ sigungu: '강남구', dong: '논현동' }, { sigungu: '강남구', dong: '신사동' }], ['근린생활시설'], 80, 140, 1, 0, null, '높음'],
  ['박서연', '010-1000-0002', null, 'B', 550000, 800000, 400000, '자산배분', 3.0, [{ sigungu: '강남구' }, { sigungu: '서초구' }], ['근린생활시설', '업무시설'], 100, 200, 1, 3, 25, '보통'],
  ['이준호', '010-1000-0003', '준호메디칼', 'A', 900000, 1400000, 600000, '사옥', null, [{ sigungu: '강남구', dong: '역삼동' }, { sigungu: '서초구', dong: '서초동' }], ['업무시설'], 120, 250, 1, 10, 20, '높음'],
  ['최민아', '010-1000-0004', null, 'B', 250000, 400000, 180000, '임대수익', 4.0, [{ sigungu: '강남구' }, { sigungu: '송파구' }], ['근린생활시설'], 50, 110, 0, 0, null, '보통'],
  ['정우성', '010-1000-0005', '우성홀딩스', 'A', 600000, 1000000, 500000, '시세차익', null, [{ sigungu: '성동구', dong: '성수동2가' }, { sigungu: '용산구', dong: '한남동' }], ['근린생활시설'], 90, 180, 0, 0, null, '낮음'],
  ['한지민', '010-1000-0006', null, 'C', 300000, 450000, 150000, '임대수익', 3.8, [{ sigungu: '마포구' }, { sigungu: '서대문구' }], ['근린생활시설'], 60, 120, 1, 0, 30, '보통'],
  ['오세훈', '010-1000-0007', '세훈F&B', 'B', 400000, 700000, 300000, '사옥', null, [{ sigungu: '강남구', dong: '청담동' }, { sigungu: '강남구', dong: '삼성동' }], ['근린생활시설'], 80, 150, 1, 5, null, '높음'],
  ['신혜교', '010-1000-0008', null, 'A', 1000000, 1600000, 800000, '임대수익', 3.2, [{ sigungu: '강남구', dong: '역삼동' }, { sigungu: '강남구', dong: '청담동' }], ['업무시설', '근린생활시설'], 130, 300, 1, 8, null, '보통'],
];

const insB = db.prepare(`INSERT INTO buyers
 (name,phone,company,status,grade,budget_min_manwon,budget_max_manwon,equity_manwon,purpose,target_yield,
  pref_regions,pref_uses,land_area_min_py,land_area_max_py,need_elevator,need_parking,max_built_age,urgency,
  memo,agent_id,last_contact_at,created_at,updated_at)
 VALUES (?,?,?,'활성',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);

B.forEach((r, i) => {
  const [name, phone, company, grade, bmin, bmax, eq, purpose, ty, regions, uses, lmin, lmax, ev, park, age, urg] = r;
  const contact = new Date(Date.now() - (i * 9 + 3) * 86400000).toISOString().slice(0, 10);
  insB.run(name, phone, company, grade, bmin, bmax, eq, purpose, ty, JSON.stringify(regions), JSON.stringify(uses),
    lmin, lmax, ev, park, age, urg, '[데모] 샘플 고객', agent, contact, now, now);
});

console.log(`데모 데이터 생성 완료: 매물 ${P.length}건, 고객 ${B.length}명`);
console.log('삭제하려면: node server/seed-demo.js --clear');
