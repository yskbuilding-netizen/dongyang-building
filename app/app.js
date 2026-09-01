'use strict';
/* ============================================================
   매물·고객 매칭 시스템 - 프론트엔드
   ============================================================ */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const state = { me: null, settings: null, meta: null, filters: {}, cache: {} };

/* ---------- API ---------- */
async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    method: opts.method || 'GET',
    headers: opts.body ? { 'Content-Type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) showLogin();
    throw new Error(data.error || '요청 실패');
  }
  return data;
}

function toast(msg, isErr) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'show' + (isErr ? ' err' : '');
  clearTimeout(t._t);
  t._t = setTimeout(() => { t.className = ''; }, 2600);
}

/* ---------- 포맷 ---------- */
const nf = (n, d = 0) => (n === null || n === undefined || n === '' ? '-' : Number(n).toLocaleString('ko-KR', { maximumFractionDigits: d }));

// 만원 단위 금액 → "45억 3,000"
function money(manwon) {
  if (manwon === null || manwon === undefined || manwon === '') return '-';
  const n = Number(manwon);
  if (!Number.isFinite(n)) return '-';
  if (Math.abs(n) < 10000) return nf(n) + '만';
  const eok = Math.floor(n / 10000);
  const rest = Math.round(n % 10000);
  return rest ? `${nf(eok)}억 ${nf(rest)}` : `${nf(eok)}억`;
}
const py = (v) => (v === null || v === undefined ? '-' : nf(v, 1) + '평');
const pct = (v) => (v === null || v === undefined ? '-' : nf(v, 2) + '%');
const dash = (v) => (v === null || v === undefined || v === '' ? '-' : esc(v));

function scoreHtml(score) {
  const s = Number(score) || 0;
  const cls = s >= 80 ? 's-hi' : s >= 65 ? 's-mid' : 's-low';
  return `<span class="score ${cls}"><span class="n">${nf(s, 1)}</span><span class="bar"><i style="width:${Math.min(100, s)}%"></i></span></span>`;
}
const chipsHtml = (breakdown, adjustments = []) => {
  const LBL = { price: '가격', region: '지역', yield: '수익률', size: '규모', use: '용도', condition: '조건' };
  const a = (breakdown || []).map((b) => `<span class="chip ${b.level}">${LBL[b.key]} ${b.score} · ${esc(b.label)}</span>`);
  const b = (adjustments || []).map((x) => `<span class="chip ${x.delta > 0 ? 'good' : 'bad'}">${x.delta > 0 ? '+' : ''}${x.delta} ${esc(x.label)}</span>`);
  return `<div class="chips">${a.concat(b).join('')}</div>`;
};
const regionText = (list) => (list || []).map((r) => [r.sigungu, r.dong].filter(Boolean).join(' ')).join(', ') || '-';

/* ---------- 모달 / 드로어 ---------- */
function openModal(html) {
  $('#modal').innerHTML = html;
  $('#modalBg').classList.add('show');
}
const closeModal = () => $('#modalBg').classList.remove('show');
$('#modalBg').addEventListener('click', (e) => { if (e.target.id === 'modalBg') closeModal(); });

function openDrawer(html) {
  $('#drawer').innerHTML = html;
  $('#drawer').classList.add('show');
  $('#drawerBg').classList.add('show');
}
const closeDrawer = () => { $('#drawer').classList.remove('show'); $('#drawerBg').classList.remove('show'); };
$('#drawerBg').addEventListener('click', closeDrawer);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeDrawer(); closeModal(); } });

/* ---------- 라우팅 ---------- */
const PAGES = {};
function go(page) {
  $$('nav button').forEach((b) => b.classList.toggle('on', b.dataset.page === page));
  $$('.page').forEach((p) => p.classList.toggle('on', p.id === 'page-' + page));
  location.hash = page;
  if (PAGES[page]) PAGES[page]();
}
$$('nav button').forEach((b) => b.addEventListener('click', () => go(b.dataset.page)));

/* ---------- 로그인 ---------- */
function showLogin() { $('#login').classList.add('show'); $('#app').classList.remove('show'); }
function showApp() { $('#login').classList.remove('show'); $('#app').classList.add('show'); }

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    await api('/login', { method: 'POST', body: { login_id: fd.get('login_id'), password: fd.get('password') } });
    await boot();
  } catch (err) { $('#loginErr').textContent = err.message; }
});
$('#logoutBtn').addEventListener('click', async () => { await api('/logout', { method: 'POST' }); location.reload(); });

async function boot() {
  try {
    const me = await api('/me');
    state.me = me.user;
    state.settings = me.settings;
    state.meta = await api('/meta');
    $('#whoName').innerHTML = `<b>${esc(me.user.name)}</b> ${me.user.role === 'admin' ? '(관리자)' : ''}`;
    showApp();
    go((location.hash || '#dash').slice(1) || 'dash');
  } catch { showLogin(); }
}

/* ============================================================
   대시보드
   ============================================================ */
PAGES.dash = async () => {
  const box = $('#page-dash');
  box.innerHTML = '<div class="empty">불러오는 중…</div>';
  const d = await api('/dashboard');
  state.settings = d.settings;

  const stat = (k, v, unit, hi) => `<div class="stat ${hi ? 'hi' : ''}"><div class="k">${k}</div><div class="v">${v}<small>${unit || ''}</small></div></div>`;

  const oppRows = d.opportunities.length ? d.opportunities.map((m) => `
    <div class="match" style="margin-bottom:8px">
      <div class="side">
        <div class="t">${esc(m.property.name || m.property.address || '이름 없음')}</div>
        <div class="d">${dash(m.property.sigungu)} ${dash(m.property.dong)} · ${money(m.property.price_manwon)} · ${py(m.property.land_area_py)} · 수익률 ${pct(m.property.gross_yield)}</div>
        ${chipsHtml(m.breakdown, m.adjustments)}
      </div>
      <div class="mid"><div class="big ${m.score >= 80 ? 's-hi' : 's-mid'}">${nf(m.score, 0)}</div><div class="lbl">매칭점수</div></div>
      <div class="side">
        <div class="t">${esc(m.buyer.name)} ${m.buyer.company ? `<span class="badge">${esc(m.buyer.company)}</span>` : ''}</div>
        <div class="d">예산 ${money(m.buyer.budget_min_manwon)}~${money(m.buyer.budget_max_manwon)} · ${dash(m.buyer.purpose)} · 담당 ${dash(m.buyer.agent_name)}</div>
        <div class="d" style="color:${(m.buyer.days_since_contact ?? 0) >= 21 ? 'var(--bad)' : 'var(--gray)'}">최근 접촉 ${m.buyer.days_since_contact ?? '-'}일 전</div>
      </div>
      <div class="row" style="gap:6px">
        <button class="btn gold sm" data-propose="${m.property.id}:${m.buyer.id}:${m.score}">제안 등록</button>
        <button class="btn ghost sm" data-openprop="${m.property.id}">매물</button>
        <button class="btn ghost sm" data-openbuyer="${m.buyer.id}">고객</button>
      </div>
    </div>`).join('') : '<div class="empty">아직 제안하지 않은 고득점 조합이 없습니다. 매물이나 고객을 더 등록해 보세요.</div>';

  const listCard = (title, hint, rows, emptyMsg) => `
    <div class="card">
      <div class="card-h"><h3>${title}</h3><span class="hint">${hint}</span></div>
      ${rows.length ? `<div class="tbl-wrap"><table><tbody>${rows.join('')}</tbody></table></div>` : `<div class="empty">${emptyMsg}</div>`}
    </div>`;

  box.innerHTML = `
    <div class="spread">
      <div><h2 class="title">오늘의 매칭 기회</h2>
        <div class="sub">${esc(state.me.name)}님, 아직 연결하지 않은 매물–고객 조합 ${nf(d.opportunities_total)}건이 있습니다.</div></div>
      <div class="row"><button class="btn ghost" id="goMatch">매칭보드 전체보기</button></div>
    </div>

    <div class="stats">
      ${stat('진행 중 매물', nf(d.stats.properties_active), '건')}
      ${stat('활성 매수고객', nf(d.stats.buyers_active), '명')}
      ${stat('미제안 매칭', nf(d.opportunities_total), '건', true)}
      ${stat('진행 중 제안', nf(d.stats.proposals_open), '건')}
      ${stat('계약 완료', nf(d.stats.contracts), '건')}
      ${stat('최근 7일 신규매물', nf(d.stats.new_properties_7d), '건')}
    </div>

    <div class="card" style="margin-bottom:16px">
      <div class="card-h"><h3>놓치고 있던 매칭 (점수 ${d.settings.minMatchScore}점 이상 · 미제안)</h3>
        <span class="hint">클릭해서 바로 제안 이력을 남길 수 있습니다</span></div>
      <div class="card-b">${oppRows}</div>
    </div>

    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(340px,1fr))">
      ${listCard('오래 연락 못 한 고객', `${d.settings.staleBuyerDays}일 이상 미접촉`,
        d.stale_buyers.map((b) => `<tr data-openbuyer="${b.id}"><td><div class="main">${esc(b.name)}</div>
          <div class="sub2">${money(b.budget_min_manwon)}~${money(b.budget_max_manwon)} · ${dash(b.purpose)}</div></td>
          <td class="num" style="color:var(--bad);font-weight:700">${b.days_since_contact}일</td></tr>`),
        '최근 접촉이 잘 관리되고 있습니다.')}

      ${listCard('재확인이 필요한 매물', `${d.settings.stalePropertyDays}일 이상 미확인`,
        d.stale_properties.map((p) => `<tr data-openprop="${p.id}"><td><div class="main">${esc(p.name || p.address || '-')}</div>
          <div class="sub2">${dash(p.sigungu)} ${dash(p.dong)} · ${money(p.price_manwon)}</div></td>
          <td class="num" style="color:var(--warn);font-weight:700">${p.days_since_verified}일</td></tr>`),
        '모든 매물이 최근에 확인되었습니다.')}

      ${listCard('수요를 못 찾은 매물', '매칭되는 고객이 없는 매물',
        d.orphan_properties.map((p) => `<tr data-openprop="${p.id}"><td><div class="main">${esc(p.name || p.address || '-')}</div>
          <div class="sub2">${dash(p.sigungu)} ${dash(p.dong)} · ${money(p.price_manwon)} · 최고 ${nf(p.best_score, 0)}점</div></td>
          <td class="num"><span class="badge">고객 발굴 필요</span></td></tr>`),
        '모든 매물에 후보 고객이 있습니다.')}
    </div>`;

  $('#goMatch').addEventListener('click', () => go('match'));
  bindRowActions(box);
};

/* 공통 행 액션 바인딩 */
function bindRowActions(root) {
  $$('[data-openprop]', root).forEach((el) => el.addEventListener('click', (e) => {
    e.stopPropagation(); openPropertyDrawer(el.dataset.openprop);
  }));
  $$('[data-openbuyer]', root).forEach((el) => el.addEventListener('click', (e) => {
    e.stopPropagation(); openBuyerDrawer(el.dataset.openbuyer);
  }));
  $$('[data-propose]', root).forEach((el) => el.addEventListener('click', async (e) => {
    e.stopPropagation();
    const [pid, bid, score] = el.dataset.propose.split(':');
    openProposalModal(pid, bid, score);
  }));
}

/* ============================================================
   공통 폼 빌더
   ============================================================ */
const BOOL_OPTS = [['', '미상'], ['1', '예'], ['0', '아니오']];

function field(f, data) {
  const v = data ? data[f.k] : undefined;
  const val = v === null || v === undefined ? '' : v;
  const id = 'f_' + f.k;
  let input;
  if (f.t === 'select') {
    input = `<select id="${id}" name="${f.k}">${f.opts.map((o) => {
      const [ov, ol] = Array.isArray(o) ? o : [o, o];
      return `<option value="${esc(ov)}" ${String(val) === String(ov) ? 'selected' : ''}>${esc(ol)}</option>`;
    }).join('')}</select>`;
  } else if (f.t === 'bool') {
    input = `<select id="${id}" name="${f.k}">${BOOL_OPTS.map(([ov, ol]) =>
      `<option value="${ov}" ${String(val) === ov ? 'selected' : ''}>${ol}</option>`).join('')}</select>`;
  } else if (f.t === 'textarea') {
    input = `<textarea id="${id}" name="${f.k}">${esc(val)}</textarea>`;
  } else {
    const type = f.t === 'date' ? 'date' : 'text';
    input = `<input id="${id}" name="${f.k}" type="${type}" value="${esc(val)}" ${f.ph ? `placeholder="${esc(f.ph)}"` : ''} ${f.py ? 'data-py="1"' : ''}>`;
  }
  return `<div class="f" ${f.wide ? 'style="grid-column:1/-1"' : ''}>
    <label for="${id}">${f.l}</label>${input}
    ${f.hint ? `<div class="hintline">${f.hint}</div>` : ''}
    ${f.py ? `<div class="hintline" data-pyout="${f.k}"></div>` : ''}</div>`;
}

const fieldset = (title, fields, data) =>
  `<fieldset class="fs"><legend>${title}</legend><div class="fgrid">${fields.map((f) => field(f, data)).join('')}</div></fieldset>`;

function collectForm(form) {
  const out = {};
  for (const el of form.querySelectorAll('input,select,textarea')) {
    if (!el.name) continue;
    out[el.name] = el.value === '' ? null : el.value;
  }
  return out;
}

function bindPyHints(root) {
  $$('[data-py]', root).forEach((inp) => {
    const out = $(`[data-pyout="${inp.name}"]`, root);
    const upd = () => {
      const n = parseFloat(String(inp.value).replace(/,/g, ''));
      out.textContent = Number.isFinite(n) ? `= ${(n / 3.305785).toFixed(1)}평` : '';
    };
    inp.addEventListener('input', upd); upd();
  });
}

const PROPERTY_FORM = (d) => [
  fieldset('기본 정보', [
    { k: 'code', l: '매물번호', ph: 'DY-001' },
    { k: 'name', l: '건물명', ph: '동양빌딩' },
    { k: 'status', l: '상태', t: 'select', opts: ['진행', '보류', '거래완료', '철회'] },
    { k: 'address', l: '소재지', ph: '서울시 강남구 논현동 200-6', wide: true, hint: '주소만 입력해도 구·동을 자동 인식합니다' },
    { k: 'sigungu', l: '구', ph: '강남구' },
    { k: 'dong', l: '동', ph: '논현동' },
    { k: 'main_use', l: '주용도', ph: '근린생활시설' },
    { k: 'zoning', l: '용도지역', ph: '제3종일반주거지역' },
  ], d),
  fieldset('규모', [
    { k: 'land_area_m2', l: '대지면적(㎡)', py: true },
    { k: 'total_floor_area_m2', l: '연면적(㎡)', py: true },
    { k: 'building_area_m2', l: '건축면적(㎡)', py: true },
    { k: 'bcr', l: '건폐율(%)' },
    { k: 'far', l: '용적률(%)' },
    { k: 'floors_above', l: '지상 층수' },
    { k: 'floors_below', l: '지하 층수' },
    { k: 'built_year', l: '준공년도', ph: '2005' },
    { k: 'elevator', l: '엘리베이터', t: 'bool' },
    { k: 'parking', l: '주차 대수' },
  ], d),
  fieldset('금액 (만원 단위)', [
    { k: 'price_manwon', l: '매매가', ph: '450000', hint: '45억 = 450000 (또는 "45억" 입력)' },
    { k: 'deposit_manwon', l: '보증금' },
    { k: 'monthly_rent_manwon', l: '월 임대료' },
    { k: 'maintenance_manwon', l: '월 관리비' },
    { k: 'loan_manwon', l: '융자(근저당)' },
    { k: 'vacancy_rate', l: '공실률(%)' },
  ], d),
  fieldset('입지·조건', [
    { k: 'subway_min', l: '역 도보(분)' },
    { k: 'road_type', l: '접도', ph: '대로변 / 이면도로' },
    { k: 'corner', l: '코너', t: 'bool' },
    { k: 'vacant_possible', l: '명도 가능', t: 'bool' },
    { k: 'negotiable', l: '가격 협의 가능', t: 'bool' },
    { k: 'urgent', l: '급매', t: 'bool' },
  ], d),
  fieldset('매도인·관리', [
    { k: 'seller_name', l: '매도인' },
    { k: 'seller_phone', l: '매도인 연락처' },
    { k: 'sell_reason', l: '매도 사유' },
    { k: 'received_at', l: '접수일', t: 'date' },
    { k: 'last_verified_at', l: '최종 확인일', t: 'date' },
    { k: 'memo', l: '비고', t: 'textarea', wide: true },
  ], d),
].join('');

const BUYER_FORM = (d) => [
  fieldset('기본 정보', [
    { k: 'name', l: '고객명 *', ph: '홍길동' },
    { k: 'phone', l: '연락처' },
    { k: 'company', l: '회사/법인' },
    { k: 'status', l: '상태', t: 'select', opts: ['활성', '보류', '계약완료', '종료'] },
    { k: 'grade', l: '등급', t: 'select', opts: [['', '-'], 'A', 'B', 'C'] },
    { k: 'purpose', l: '매수 목적', t: 'select', opts: [['', '-'], '임대수익', '시세차익', '사옥', '자산배분', '개발'], hint: '목적에 따라 매칭 가중치가 자동 조정됩니다' },
    { k: 'urgency', l: '시급도', t: 'select', opts: [['', '-'], '높음', '보통', '낮음'] },
    { k: 'last_contact_at', l: '최근 접촉일', t: 'date' },
  ], d),
  fieldset('예산 (만원 단위)', [
    { k: 'budget_min_manwon', l: '예산 하한', ph: '300000' },
    { k: 'budget_max_manwon', l: '예산 상한', ph: '500000', hint: '50억 = 500000' },
    { k: 'equity_manwon', l: '자기자본' },
    { k: 'loan_ok', l: '대출 활용', t: 'bool' },
    { k: 'target_yield', l: '목표 수익률(%)', ph: '3.5' },
  ], d),
  fieldset('희망 조건', [
    { k: 'pref_regions', l: '선호 지역', wide: true, ph: '강남구 논현동, 서초구, 성동구 성수동', hint: '쉼표로 구분. "구"만 적어도 됩니다' },
    { k: 'pref_uses', l: '선호 용도', wide: true, ph: '근린생활시설, 업무시설' },
    { k: 'land_area_min_py', l: '대지 최소(평)' },
    { k: 'land_area_max_py', l: '대지 최대(평)' },
    { k: 'total_area_min_py', l: '연면적 최소(평)' },
    { k: 'total_area_max_py', l: '연면적 최대(평)' },
    { k: 'need_elevator', l: '엘리베이터 필요', t: 'bool' },
    { k: 'need_parking', l: '필요 주차 대수' },
    { k: 'max_built_age', l: '최대 연식(년)', ph: '20' },
    { k: 'need_vacant', l: '명도 필요', t: 'bool' },
    { k: 'memo', l: '요구사항 메모', t: 'textarea', wide: true },
  ], d),
].join('');

function openEditModal(kind, data) {
  const isProp = kind === 'property';
  if (!isProp && data) {
    data = { ...data,
      pref_regions: Array.isArray(data.pref_regions) ? regionText(data.pref_regions) : data.pref_regions,
      pref_uses: Array.isArray(data.pref_uses) ? data.pref_uses.join(', ') : data.pref_uses };
    if (data.pref_regions === '-') data.pref_regions = '';
  }
  const title = `${isProp ? '매물' : '매수고객'} ${data ? '수정' : '등록'}`;
  openModal(`<form id="editForm">
    <div class="modal-h"><h3>${title}</h3><button type="button" class="x" onclick="closeModalFn()">×</button></div>
    <div class="modal-b">${isProp ? PROPERTY_FORM(data) : BUYER_FORM(data)}</div>
    <div class="modal-f">
      ${data ? `<button type="button" class="btn danger" id="delBtn">삭제</button>` : ''}
      <button type="button" class="btn ghost" onclick="closeModalFn()">취소</button>
      <button class="btn gold">저장</button>
    </div></form>`);
  bindPyHints($('#modal'));
  $('#editForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = collectForm(e.target);
    const base = isProp ? '/properties' : '/buyers';
    try {
      if (data) await api(`${base}/${data.id}`, { method: 'PUT', body });
      else await api(base, { method: 'POST', body });
      closeModal();
      toast(`${title} 완료`);
      state.meta = await api('/meta');
      go(isProp ? 'props' : 'buyers');
    } catch (err) { toast(err.message, true); }
  });
  if (data) {
    $('#delBtn').addEventListener('click', async () => {
      if (!confirm('정말 삭제할까요? 관련 제안·기록도 함께 삭제됩니다.')) return;
      await api(`${isProp ? '/properties' : '/buyers'}/${data.id}`, { method: 'DELETE' });
      closeModal(); closeDrawer(); toast('삭제되었습니다');
      go(isProp ? 'props' : 'buyers');
    });
  }
}
window.closeModalFn = closeModal;

/* ============================================================
   매물 목록
   ============================================================ */
PAGES.props = async () => {
  const box = $('#page-props');
  const f = state.filters.props || (state.filters.props = { status: '진행', sort: 'recent' });
  const guOpts = ['', ...(state.meta?.sigungu || [])];

  box.innerHTML = `
    <div class="spread">
      <div><h2 class="title">매물 관리</h2><div class="sub">행을 클릭하면 상세와 매칭 고객을 볼 수 있습니다</div></div>
      <div class="row"><button class="btn gold" id="newProp">+ 매물 등록</button></div>
    </div>
    <div class="filters">
      <div class="f"><label>검색</label><input id="fq" placeholder="건물명·주소·매물번호" value="${esc(f.q || '')}"></div>
      <div class="f"><label>상태</label><select id="fstatus">${['', '진행', '보류', '거래완료', '철회'].map((s) => `<option value="${s}" ${f.status === s ? 'selected' : ''}>${s || '전체'}</option>`).join('')}</select></div>
      <div class="f"><label>지역(구)</label><select id="fgu">${guOpts.map((s) => `<option value="${esc(s)}" ${f.sigungu === s ? 'selected' : ''}>${esc(s) || '전체'}</option>`).join('')}</select></div>
      <div class="f"><label>매매가 최소(억)</label><input id="fpmin" value="${f.priceMinEok || ''}" placeholder="30"></div>
      <div class="f"><label>매매가 최대(억)</label><input id="fpmax" value="${f.priceMaxEok || ''}" placeholder="60"></div>
      <div class="f"><label>대지 최소(평)</label><input id="flmin" value="${f.landMinPy || ''}"></div>
      <div class="f"><label>수익률 이상(%)</label><input id="fymin" value="${f.yieldMin || ''}" placeholder="3"></div>
      <div class="f"><label>정렬</label><select id="fsort">
        ${[['recent', '최근 수정순'], ['price_desc', '매매가 높은순'], ['price_asc', '매매가 낮은순'], ['yield_desc', '수익률 높은순'], ['area_desc', '대지 넓은순']]
          .map(([v, l]) => `<option value="${v}" ${f.sort === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="row"><button class="btn ghost" id="fapply">조회</button><button class="btn ghost" id="freset">초기화</button></div>
    </div>
    <div class="card"><div id="propTable"><div class="empty">불러오는 중…</div></div></div>`;

  const load = async () => {
    const q = new URLSearchParams();
    if (f.q) q.set('q', f.q);
    if (f.status) q.set('status', f.status);
    if (f.sigungu) q.set('sigungu', f.sigungu);
    if (f.priceMinEok) q.set('priceMin', String(Number(f.priceMinEok) * 10000));
    if (f.priceMaxEok) q.set('priceMax', String(Number(f.priceMaxEok) * 10000));
    if (f.landMinPy) q.set('landMinPy', f.landMinPy);
    if (f.yieldMin) q.set('yieldMin', f.yieldMin);
    if (f.sort) q.set('sort', f.sort);
    const d = await api('/properties?' + q.toString());
    $('#propTable').innerHTML = d.items.length ? `
      <div class="tbl-wrap"><table>
        <thead><tr><th>매물</th><th>지역</th><th>용도</th><th class="num">매매가</th><th class="num">평당가</th>
          <th class="num">수익률</th><th class="num">대지</th><th class="num">연면적</th><th>상태</th><th>담당</th><th class="num">확인</th></tr></thead>
        <tbody>${d.items.map((p) => `<tr data-openprop="${p.id}">
          <td><div class="main">${esc(p.name || p.address || '(이름 없음)')}</div><div class="sub2">${dash(p.code)} ${p.address ? '· ' + esc(p.address) : ''}</div></td>
          <td>${dash(p.sigungu)} ${dash(p.dong)}</td>
          <td>${dash(p.main_use)}</td>
          <td class="num"><b>${money(p.price_manwon)}</b></td>
          <td class="num">${p.price_per_py ? nf(p.price_per_py) + '만' : '-'}</td>
          <td class="num">${pct(p.gross_yield)}</td>
          <td class="num">${py(p.land_area_py)}</td>
          <td class="num">${py(p.total_floor_area_py)}</td>
          <td><span class="badge ${esc(p.status)}">${esc(p.status)}</span></td>
          <td>${dash(p.agent_name)}</td>
          <td class="num" style="color:${(p.days_since_verified ?? 0) > 30 ? 'var(--warn)' : 'var(--gray2)'}">${p.days_since_verified ?? '-'}일</td>
        </tr>`).join('')}</tbody>
      </table></div>
      <div class="card-b" style="border-top:1px solid var(--line);color:var(--gray);font-size:12.5px">총 ${nf(d.total)}건 중 ${d.items.length}건 표시</div>`
      : '<div class="empty">조건에 맞는 매물이 없습니다.</div>';
    bindRowActions($('#propTable'));
  };

  $('#fapply').addEventListener('click', () => {
    Object.assign(f, {
      q: $('#fq').value.trim(), status: $('#fstatus').value, sigungu: $('#fgu').value,
      priceMinEok: $('#fpmin').value.trim(), priceMaxEok: $('#fpmax').value.trim(),
      landMinPy: $('#flmin').value.trim(), yieldMin: $('#fymin').value.trim(), sort: $('#fsort').value,
    });
    load();
  });
  $('#freset').addEventListener('click', () => { state.filters.props = { status: '진행', sort: 'recent' }; PAGES.props(); });
  $('#fq').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#fapply').click(); });
  $('#newProp').addEventListener('click', () => openEditModal('property', null));
  load();
};

/* ============================================================
   매수고객 목록
   ============================================================ */
PAGES.buyers = async () => {
  const box = $('#page-buyers');
  const f = state.filters.buyers || (state.filters.buyers = { status: '활성', sort: 'recent' });

  box.innerHTML = `
    <div class="spread">
      <div><h2 class="title">매수고객 관리</h2><div class="sub">고객을 클릭하면 조건에 맞는 매물을 바로 확인할 수 있습니다</div></div>
      <div class="row"><button class="btn gold" id="newBuyer">+ 고객 등록</button></div>
    </div>
    <div class="filters">
      <div class="f"><label>검색</label><input id="bq" placeholder="이름·연락처·메모" value="${esc(f.q || '')}"></div>
      <div class="f"><label>상태</label><select id="bstatus">${['', '활성', '보류', '계약완료', '종료'].map((s) => `<option value="${s}" ${f.status === s ? 'selected' : ''}>${s || '전체'}</option>`).join('')}</select></div>
      <div class="f"><label>목적</label><select id="bpurpose">${['', '임대수익', '시세차익', '사옥', '자산배분', '개발'].map((s) => `<option value="${s}" ${f.purpose === s ? 'selected' : ''}>${s || '전체'}</option>`).join('')}</select></div>
      <div class="f"><label>선호지역 포함</label><input id="bregion" value="${esc(f.region || '')}" placeholder="강남구"></div>
      <div class="f"><label>정렬</label><select id="bsort">
        ${[['recent', '최근 수정순'], ['budget_desc', '예산 큰순'], ['contact_old', '오래 미접촉순']]
          .map(([v, l]) => `<option value="${v}" ${f.sort === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="row"><button class="btn ghost" id="bapply">조회</button><button class="btn ghost" id="breset">초기화</button></div>
    </div>
    <div class="card"><div id="buyerTable"><div class="empty">불러오는 중…</div></div></div>`;

  const load = async () => {
    const q = new URLSearchParams();
    ['q', 'status', 'purpose', 'region', 'sort'].forEach((k) => { if (f[k]) q.set(k, f[k]); });
    const d = await api('/buyers?' + q.toString());
    $('#buyerTable').innerHTML = d.items.length ? `
      <div class="tbl-wrap"><table>
        <thead><tr><th>고객</th><th class="num">예산</th><th>목적</th><th class="num">목표수익률</th>
          <th>선호지역</th><th class="num">희망 대지</th><th>상태</th><th>담당</th><th class="num">최근접촉</th></tr></thead>
        <tbody>${d.items.map((b) => `<tr data-openbuyer="${b.id}">
          <td><div class="main">${esc(b.name)} ${b.grade ? `<span class="badge ${esc(b.grade)}">${esc(b.grade)}</span>` : ''}</div>
              <div class="sub2">${dash(b.company)} ${b.phone ? '· ' + esc(b.phone) : ''}</div></td>
          <td class="num"><b>${money(b.budget_min_manwon)}~${money(b.budget_max_manwon)}</b></td>
          <td>${dash(b.purpose)}</td>
          <td class="num">${b.target_yield ? nf(b.target_yield, 2) + '%' : '-'}</td>
          <td>${esc(regionText(b.pref_regions))}</td>
          <td class="num">${b.land_area_min_py || b.land_area_max_py ? `${nf(b.land_area_min_py)}~${nf(b.land_area_max_py)}평` : '-'}</td>
          <td><span class="badge ${esc(b.status)}">${esc(b.status)}</span></td>
          <td>${dash(b.agent_name)}</td>
          <td class="num" style="color:${(b.days_since_contact ?? 0) >= (state.settings?.staleBuyerDays || 21) ? 'var(--bad)' : 'var(--gray2)'}">${b.days_since_contact ?? '-'}일</td>
        </tr>`).join('')}</tbody></table></div>
      <div class="card-b" style="border-top:1px solid var(--line);color:var(--gray);font-size:12.5px">총 ${nf(d.total)}명 중 ${d.items.length}명 표시</div>`
      : '<div class="empty">조건에 맞는 고객이 없습니다.</div>';
    bindRowActions($('#buyerTable'));
  };

  $('#bapply').addEventListener('click', () => {
    Object.assign(f, {
      q: $('#bq').value.trim(), status: $('#bstatus').value, purpose: $('#bpurpose').value,
      region: $('#bregion').value.trim(), sort: $('#bsort').value,
    });
    load();
  });
  $('#breset').addEventListener('click', () => { state.filters.buyers = { status: '활성', sort: 'recent' }; PAGES.buyers(); });
  $('#bq').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#bapply').click(); });
  $('#newBuyer').addEventListener('click', () => openEditModal('buyer', null));
  load();
};

/* ============================================================
   상세 패널 (드로어)
   ============================================================ */
const STAGES = ['제안', '관심', '임장', '협상', '계약', '거절', '보류'];

async function openPropertyDrawer(id) {
  openDrawer('<div class="drawer-b"><div class="empty">불러오는 중…</div></div>');
  const d = await api('/properties/' + id);
  const p = d.property;
  const kv = (k, v) => `<div><div class="k">${k}</div><div class="v">${v}</div></div>`;

  openDrawer(`
    <div class="drawer-h">
      <div><h3>${esc(p.name || p.address || '(이름 없음)')}</h3>
        <div class="meta">${dash(p.code)} · ${dash(p.address)} · <span class="badge ${esc(p.status)}">${esc(p.status)}</span></div></div>
      <div class="row"><button class="btn gold sm" id="editProp">수정</button>
        <button class="btn ghost sm" id="verifyProp">확인 완료</button><button class="x" id="closeD">×</button></div>
    </div>
    <div class="drawer-b">
      <div class="card"><div class="card-b kv">
        ${kv('매매가', `<b style="font-size:16px">${money(p.price_manwon)}</b>`)}
        ${kv('대지 평당가', p.price_per_py ? nf(p.price_per_py) + '만원/평' : '-')}
        ${kv('표면 수익률', pct(p.gross_yield))}
        ${kv('보증금 / 월세', `${money(p.deposit_manwon)} / ${money(p.monthly_rent_manwon)}`)}
        ${kv('대지면적', `${py(p.land_area_py)} (${nf(p.land_area_m2, 1)}㎡)`)}
        ${kv('연면적', `${py(p.total_floor_area_py)} (${nf(p.total_floor_area_m2, 1)}㎡)`)}
        ${kv('규모', `지하 ${dash(p.floors_below)} / 지상 ${dash(p.floors_above)}층`)}
        ${kv('준공', p.built_year ? `${p.built_year}년 (${new Date().getFullYear() - p.built_year}년차)` : '-')}
        ${kv('용도 / 용도지역', `${dash(p.main_use)} / ${dash(p.zoning)}`)}
        ${kv('E/V · 주차', `${p.elevator ? '있음' : p.elevator === 0 ? '없음' : '-'} · ${dash(p.parking)}대`)}
        ${kv('명도 / 협의', `${p.vacant_possible ? '가능' : '-'} / ${p.negotiable ? '가능' : '-'}`)}
        ${kv('담당 · 최종확인', `${dash(p.agent_name)} · ${dash(p.last_verified_at)} (${p.days_since_verified ?? '-'}일 전)`)}
        ${p.memo ? `<div style="grid-column:1/-1"><div class="k">비고</div><div class="v" style="font-weight:500;white-space:pre-wrap">${esc(p.memo)}</div></div>` : ''}
      </div></div>

      <div class="card">
        <div class="card-h"><h3>이 매물에 맞는 고객 ${d.matches.length}명</h3><span class="hint">${state.settings?.minMatchScore || 65}점 이상</span></div>
        <div class="card-b" style="display:grid;gap:8px">
          ${d.matches.length ? d.matches.map((m) => `
            <div class="match compact">
              <div class="side"><div class="t">${esc(m.buyer.name)} ${m.buyer.company ? `<span class="badge">${esc(m.buyer.company)}</span>` : ''}
                ${m.proposal ? `<span class="badge ${esc(m.proposal.stage)}">${esc(m.proposal.stage)}</span>` : ''}</div>
                <div class="d">예산 ${money(m.buyer.budget_min_manwon)}~${money(m.buyer.budget_max_manwon)} · ${dash(m.buyer.purpose)} · 담당 ${dash(m.buyer.agent_name)}</div>
                ${chipsHtml(m.breakdown, m.adjustments)}</div>
              <div class="mid"><div class="big ${m.score >= 80 ? 's-hi' : 's-mid'}">${nf(m.score, 0)}</div><div class="lbl">점</div></div>
              <div class="row" style="gap:6px">
                <button class="btn ${m.proposal ? 'ghost' : 'gold'} sm" data-propose="${p.id}:${m.buyer.id}:${m.score}">${m.proposal ? '진행 변경' : '제안 등록'}</button>
                <button class="btn ghost sm" data-openbuyer="${m.buyer.id}">고객</button>
              </div>
            </div>`).join('')
            : '<div class="empty">조건에 맞는 고객이 없습니다. 매칭 기준 점수를 낮추거나 고객을 더 등록해 보세요.</div>'}
        </div>
      </div>

      <div class="card">
        <div class="card-h"><h3>제안 이력</h3></div>
        ${d.proposals.length ? `<div class="tbl-wrap"><table><tbody>${d.proposals.map((pr) => `
          <tr data-openbuyer="${pr.buyer_id}"><td><div class="main">${esc(pr.buyer_name)}</div><div class="sub2">${esc(pr.memo || '')}</div></td>
          <td><span class="badge ${esc(pr.stage)}">${esc(pr.stage)}</span></td>
          <td class="num sub2">${esc((pr.updated_at || '').slice(0, 10))}</td></tr>`).join('')}</tbody></table></div>`
          : '<div class="empty">아직 제안 이력이 없습니다.</div>'}
      </div>

      ${activityCard('property', p.id, d.activities)}
    </div>`);

  $('#closeD').addEventListener('click', closeDrawer);
  $('#editProp').addEventListener('click', () => openEditModal('property', p));
  $('#verifyProp').addEventListener('click', async () => {
    await api(`/properties/${p.id}/verify`, { method: 'POST' });
    toast('확인일이 오늘로 갱신되었습니다'); openPropertyDrawer(p.id);
  });
  bindRowActions($('#drawer'));
  bindActivityForm('property', p.id);
}

async function openBuyerDrawer(id) {
  openDrawer('<div class="drawer-b"><div class="empty">불러오는 중…</div></div>');
  const d = await api('/buyers/' + id);
  const b = d.buyer;
  const kv = (k, v) => `<div><div class="k">${k}</div><div class="v">${v}</div></div>`;

  openDrawer(`
    <div class="drawer-h">
      <div><h3>${esc(b.name)} ${b.grade ? `<span class="badge ${esc(b.grade)}">${esc(b.grade)}</span>` : ''}</h3>
        <div class="meta">${dash(b.company)} · ${dash(b.phone)} · <span class="badge ${esc(b.status)}">${esc(b.status)}</span></div></div>
      <div class="row"><button class="btn gold sm" id="editBuyer">수정</button><button class="x" id="closeD">×</button></div>
    </div>
    <div class="drawer-b">
      <div class="card"><div class="card-b kv">
        ${kv('예산', `<b style="font-size:16px">${money(b.budget_min_manwon)} ~ ${money(b.budget_max_manwon)}</b>`)}
        ${kv('자기자본 / 대출', `${money(b.equity_manwon)} / ${b.loan_ok ? '활용' : b.loan_ok === 0 ? '미활용' : '-'}`)}
        ${kv('매수 목적', dash(b.purpose))}
        ${kv('목표 수익률', b.target_yield ? nf(b.target_yield, 2) + '%' : '-')}
        ${kv('선호 지역', esc(regionText(b.pref_regions)))}
        ${kv('선호 용도', esc((b.pref_uses || []).join(', ') || '-'))}
        ${kv('희망 대지', b.land_area_min_py || b.land_area_max_py ? `${nf(b.land_area_min_py)}~${nf(b.land_area_max_py)}평` : '-')}
        ${kv('희망 연면적', b.total_area_min_py || b.total_area_max_py ? `${nf(b.total_area_min_py)}~${nf(b.total_area_max_py)}평` : '-')}
        ${kv('필수 조건', [b.need_elevator ? 'E/V' : '', b.need_parking ? `주차 ${b.need_parking}대` : '', b.max_built_age ? `${b.max_built_age}년 이내` : '', b.need_vacant ? '명도 필요' : ''].filter(Boolean).join(', ') || '-')}
        ${kv('시급도 · 담당', `${dash(b.urgency)} · ${dash(b.agent_name)}`)}
        ${kv('최근 접촉', `${dash(b.last_contact_at)} (${b.days_since_contact ?? '-'}일 전)`)}
        ${b.memo ? `<div style="grid-column:1/-1"><div class="k">요구사항</div><div class="v" style="font-weight:500;white-space:pre-wrap">${esc(b.memo)}</div></div>` : ''}
      </div></div>

      <div class="card">
        <div class="card-h"><h3>추천 매물 ${d.matches.length}건</h3><span class="hint">${state.settings?.minMatchScore || 65}점 이상 · 목적별 가중치 반영</span></div>
        <div class="card-b" style="display:grid;gap:8px">
          ${d.matches.length ? d.matches.map((m) => `
            <div class="match compact">
              <div class="side"><div class="t">${esc(m.property.name || m.property.address || '(이름 없음)')}
                ${m.proposal ? `<span class="badge ${esc(m.proposal.stage)}">${esc(m.proposal.stage)}</span>` : ''}</div>
                <div class="d">${dash(m.property.sigungu)} ${dash(m.property.dong)} · ${money(m.property.price_manwon)} · ${py(m.property.land_area_py)} · 수익률 ${pct(m.property.gross_yield)}</div>
                ${chipsHtml(m.breakdown, m.adjustments)}</div>
              <div class="mid"><div class="big ${m.score >= 80 ? 's-hi' : 's-mid'}">${nf(m.score, 0)}</div><div class="lbl">점</div></div>
              <div class="row" style="gap:6px">
                <button class="btn ${m.proposal ? 'ghost' : 'gold'} sm" data-propose="${m.property.id}:${b.id}:${m.score}">${m.proposal ? '진행 변경' : '제안 등록'}</button>
                <button class="btn ghost sm" data-openprop="${m.property.id}">매물</button>
              </div>
            </div>`).join('')
            : '<div class="empty">조건에 맞는 매물이 없습니다. 이 고객 조건에 맞는 매물을 발굴해야 합니다.</div>'}
        </div>
      </div>

      <div class="card">
        <div class="card-h"><h3>제안 이력</h3></div>
        ${d.proposals.length ? `<div class="tbl-wrap"><table><tbody>${d.proposals.map((pr) => `
          <tr data-openprop="${pr.property_id}"><td><div class="main">${esc(pr.property_name || pr.property_address || '-')}</div>
          <div class="sub2">${money(pr.price_manwon)} ${pr.memo ? '· ' + esc(pr.memo) : ''}</div></td>
          <td><span class="badge ${esc(pr.stage)}">${esc(pr.stage)}</span></td>
          <td class="num sub2">${esc((pr.updated_at || '').slice(0, 10))}</td></tr>`).join('')}</tbody></table></div>`
          : '<div class="empty">아직 제안 이력이 없습니다.</div>'}
      </div>

      ${activityCard('buyer', b.id, d.activities)}
    </div>`);

  $('#closeD').addEventListener('click', closeDrawer);
  $('#editBuyer').addEventListener('click', () => openEditModal('buyer', b));
  bindRowActions($('#drawer'));
  bindActivityForm('buyer', b.id);
}

const activityCard = (kind, id, list) => `
  <div class="card">
    <div class="card-h"><h3>접촉·활동 기록</h3></div>
    <div class="card-b">
      <form id="actForm" class="row" style="margin-bottom:10px">
        <select id="actType" style="width:110px">${['전화', '문자', '미팅', '임장', '메모'].map((t) => `<option>${t}</option>`).join('')}</select>
        <input id="actContent" placeholder="내용을 입력하고 Enter" style="flex:1">
        <button class="btn sm">기록</button>
      </form>
      ${list.length ? list.map((a) => `<div style="padding:8px 0;border-top:1px solid #f0f2f6">
        <span class="badge">${esc(a.type)}</span> ${esc(a.content)}
        <span class="sub2" style="float:right">${esc(a.agent_name || '')} ${esc((a.created_at || '').slice(0, 10))}</span></div>`).join('')
        : '<div class="sub2">기록이 없습니다.</div>'}
    </div>
  </div>`;

function bindActivityForm(kind, id) {
  const form = $('#actForm', $('#drawer'));
  if (!form) return;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const content = $('#actContent').value.trim();
    if (!content) return;
    await api('/activities', { method: 'POST', body: { [kind === 'buyer' ? 'buyer_id' : 'property_id']: id, type: $('#actType').value, content } });
    toast('기록되었습니다');
    kind === 'buyer' ? openBuyerDrawer(id) : openPropertyDrawer(id);
  });
}

/* ---------- 제안 등록 모달 ---------- */
async function openProposalModal(propertyId, buyerId, score) {
  openModal(`<form id="propForm">
    <div class="modal-h"><h3>제안 등록 / 진행 상태</h3><button type="button" class="x" onclick="closeModalFn()">×</button></div>
    <div class="modal-b">
      <div class="fgrid">
        <div class="f"><label>진행 단계</label><select name="stage">${STAGES.map((s) => `<option>${s}</option>`).join('')}</select></div>
        <div class="f"><label>매칭 점수</label><input value="${nf(score, 1)}" disabled></div>
      </div>
      <div class="f"><label>메모</label><textarea name="memo" placeholder="제안 방식, 고객 반응, 다음 액션 등"></textarea></div>
    </div>
    <div class="modal-f"><button type="button" class="btn ghost" onclick="closeModalFn()">취소</button><button class="btn gold">저장</button></div>
  </form>`);
  $('#propForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = { ...collectForm(e.target), property_id: Number(propertyId), buyer_id: Number(buyerId), score: Number(score) };
    await api('/proposals', { method: 'POST', body });
    closeModal(); toast('제안이 기록되었습니다');
    const page = (location.hash || '#dash').slice(1);
    if (PAGES[page]) PAGES[page]();
    if ($('#drawer').classList.contains('show')) closeDrawer();
  });
}

/* ============================================================
   매칭보드
   ============================================================ */
PAGES.match = async () => {
  const box = $('#page-match');
  const f = state.filters.match || (state.filters.match = { minScore: state.settings?.minMatchScore || 65, onlyNew: true, mine: false });

  box.innerHTML = `
    <div class="spread">
      <div><h2 class="title">매칭보드</h2><div class="sub">전체 매물 × 전체 고객을 점수순으로 정렬합니다. 아직 제안하지 않은 조합이 위로 옵니다.</div></div>
    </div>
    <div class="filters">
      <div class="f"><label>최소 점수</label><input id="mmin" value="${f.minScore}"></div>
      <div class="f"><label>표시</label><select id="mnew"><option value="1" ${f.onlyNew ? 'selected' : ''}>미제안만</option><option value="0" ${!f.onlyNew ? 'selected' : ''}>전체</option></select></div>
      <div class="f"><label>담당</label><select id="magent"><option value="">전체</option>${(state.meta?.agents || []).map((a) => `<option value="${a.id}" ${String(f.agent_id) === String(a.id) ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></div>
      <div class="f"><label>표시 건수</label><select id="mlimit">${[50, 100, 200, 500].map((n) => `<option ${Number(f.limit || 100) === n ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div class="row"><button class="btn ghost" id="mapply">조회</button></div>
    </div>
    <div id="matchList"><div class="empty">불러오는 중…</div></div>`;

  const load = async () => {
    const q = new URLSearchParams({ minScore: f.minScore, limit: f.limit || 100 });
    if (f.onlyNew) q.set('onlyNew', '1');
    if (f.agent_id) q.set('agent_id', f.agent_id);
    const d = await api('/matches?' + q.toString());
    $('#matchList').innerHTML = `
      <div class="sub" style="margin-bottom:10px">조건에 맞는 조합 <b>${nf(d.total)}</b>건 (상위 ${d.items.length}건 표시)</div>
      <div class="grid" style="gap:8px">${d.items.map((m) => `
        <div class="match">
          <div class="side">
            <div class="t">${esc(m.property.name || m.property.address || '(이름 없음)')}
              <span class="badge ${esc(m.property.status)}">${esc(m.property.status)}</span></div>
            <div class="d">${dash(m.property.sigungu)} ${dash(m.property.dong)} · ${money(m.property.price_manwon)} · ${py(m.property.land_area_py)} · 수익률 ${pct(m.property.gross_yield)} · 담당 ${dash(m.property.agent_name)}</div>
            ${chipsHtml(m.breakdown, m.adjustments)}
          </div>
          <div class="mid"><div class="big ${m.score >= 80 ? 's-hi' : 's-mid'}">${nf(m.score, 0)}</div><div class="lbl">매칭점수</div></div>
          <div class="side">
            <div class="t">${esc(m.buyer.name)} ${m.buyer.company ? `<span class="badge">${esc(m.buyer.company)}</span>` : ''}
              ${m.proposal ? `<span class="badge ${esc(m.proposal.stage)}">${esc(m.proposal.stage)}</span>` : ''}</div>
            <div class="d">예산 ${money(m.buyer.budget_min_manwon)}~${money(m.buyer.budget_max_manwon)} · ${dash(m.buyer.purpose)} · 담당 ${dash(m.buyer.agent_name)}</div>
            <div class="d">최근 접촉 ${m.buyer.days_since_contact ?? '-'}일 전</div>
          </div>
          <div class="row" style="gap:6px">
            <button class="btn ${m.proposal ? 'ghost' : 'gold'} sm" data-propose="${m.property.id}:${m.buyer.id}:${m.score}">${m.proposal ? '진행 변경' : '제안 등록'}</button>
            <button class="btn ghost sm" data-openprop="${m.property.id}">매물</button>
            <button class="btn ghost sm" data-openbuyer="${m.buyer.id}">고객</button>
          </div>
        </div>`).join('') || '<div class="empty">조건에 맞는 조합이 없습니다. 최소 점수를 낮춰 보세요.</div>'}
      </div>`;
    bindRowActions($('#matchList'));
  };

  $('#mapply').addEventListener('click', () => {
    Object.assign(f, {
      minScore: $('#mmin').value.trim() || 0, onlyNew: $('#mnew').value === '1',
      agent_id: $('#magent').value, limit: $('#mlimit').value,
    });
    load();
  });
  load();
};

/* ============================================================
   진행현황 (제안 파이프라인)
   ============================================================ */
PAGES.pipeline = async () => {
  const box = $('#page-pipeline');
  box.innerHTML = '<div class="empty">불러오는 중…</div>';
  const d = await api('/proposals');
  const byStage = {};
  for (const s of STAGES) byStage[s] = [];
  for (const p of d.items) (byStage[p.stage] || (byStage[p.stage] = [])).push(p);

  box.innerHTML = `
    <div class="spread"><div><h2 class="title">진행현황</h2>
      <div class="sub">제안 → 계약까지의 단계별 현황입니다. 단계를 변경하면 계약 확률 분석의 기초 데이터가 쌓입니다.</div></div></div>
    <div class="stats">${STAGES.map((s) => `<div class="stat"><div class="k">${s}</div><div class="v">${byStage[s].length}<small>건</small></div></div>`).join('')}</div>
    <div class="card"><div class="card-h"><h3>전체 제안 이력</h3></div>
      ${d.items.length ? `<div class="tbl-wrap"><table>
        <thead><tr><th>매물</th><th>고객</th><th class="num">매매가</th><th class="num">점수</th><th>단계</th><th>담당</th><th>메모</th><th class="num">수정일</th></tr></thead>
        <tbody>${d.items.map((p) => `<tr>
          <td data-openprop="${p.property_id}"><div class="main">${esc(p.property_name || p.property_address || '-')}</div></td>
          <td data-openbuyer="${p.buyer_id}"><div class="main">${esc(p.buyer_name)}</div></td>
          <td class="num">${money(p.price_manwon)}</td>
          <td class="num">${p.score ? nf(p.score, 0) : '-'}</td>
          <td><select data-stage="${p.id}" style="width:96px">${STAGES.map((s) => `<option ${s === p.stage ? 'selected' : ''}>${s}</option>`).join('')}</select></td>
          <td>${dash(p.agent_name)}</td>
          <td class="sub2" style="white-space:normal;max-width:280px">${esc(p.memo || '')}</td>
          <td class="num sub2">${esc((p.updated_at || '').slice(0, 10))}</td></tr>`).join('')}</tbody></table></div>`
        : '<div class="empty">아직 제안 이력이 없습니다. 매칭보드에서 제안을 등록해 보세요.</div>'}
    </div>`;

  bindRowActions(box);
  $$('[data-stage]', box).forEach((sel) => sel.addEventListener('change', async () => {
    await api('/proposals/' + sel.dataset.stage, { method: 'PUT', body: { stage: sel.value } });
    toast('단계가 변경되었습니다');
  }));
};

/* ============================================================
   데이터 (엑셀 가져오기 / 내보내기)
   ============================================================ */
const FIELD_LABELS = {
  property: {
    code: '매물번호', name: '건물명', status: '상태', sido: '시도', sigungu: '구', dong: '동', address: '소재지',
    zoning: '용도지역', main_use: '주용도', land_area_m2: '대지면적', building_area_m2: '건축면적',
    total_floor_area_m2: '연면적', bcr: '건폐율', far: '용적률', floors_above: '지상층수', floors_below: '지하층수',
    elevator: '엘리베이터', parking: '주차대수', built_year: '준공년도', price_manwon: '매매가', deposit_manwon: '보증금',
    monthly_rent_manwon: '월임대료', maintenance_manwon: '관리비', loan_manwon: '융자', vacancy_rate: '공실률',
    vacant_possible: '명도가능', subway_min: '역도보(분)', road_type: '접도', corner: '코너', seller_name: '매도인',
    seller_phone: '매도인연락처', sell_reason: '매도사유', negotiable: '협의가능', urgent: '급매', memo: '비고',
    received_at: '접수일', last_verified_at: '최종확인일',
  },
  buyer: {
    name: '고객명', phone: '연락처', company: '회사', status: '상태', grade: '등급',
    budget_min_manwon: '예산하한', budget_max_manwon: '예산상한', equity_manwon: '자기자본', loan_ok: '대출활용',
    purpose: '매수목적', target_yield: '목표수익률', pref_regions: '선호지역', pref_uses: '선호용도',
    land_area_min_py: '대지최소(평)', land_area_max_py: '대지최대(평)', total_area_min_py: '연면적최소(평)',
    total_area_max_py: '연면적최대(평)', need_elevator: '엘리베이터필요', need_parking: '필요주차', max_built_age: '최대연식',
    need_vacant: '명도필요', urgency: '시급도', memo: '메모', last_contact_at: '최근접촉일',
  },
};
const MONEY_FIELDS = new Set(['price_manwon', 'deposit_manwon', 'monthly_rent_manwon', 'maintenance_manwon', 'loan_manwon', 'budget_min_manwon', 'budget_max_manwon', 'equity_manwon']);
const AREA_M2_FIELDS = new Set(['land_area_m2', 'building_area_m2', 'total_floor_area_m2']);

PAGES.data = () => {
  const box = $('#page-data');
  box.innerHTML = `
    <div class="spread"><div><h2 class="title">데이터 가져오기 / 내보내기</h2>
      <div class="sub">기존에 쓰던 엑셀 파일을 그대로 올리면 컬럼을 자동으로 인식합니다.</div></div></div>

    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(360px,1fr))">
      <div class="card">
        <div class="card-h"><h3>엑셀·CSV 가져오기</h3><span class="hint">.xlsx / .xls / .csv</span></div>
        <div class="card-b grid" style="gap:12px">
          <div class="row">
            <div class="f" style="width:140px"><label>가져올 종류</label>
              <select id="impType"><option value="property">매물</option><option value="buyer">매수고객</option></select></div>
            <div class="f" style="width:190px"><label>중복 처리</label>
              <select id="impMode"><option value="append">모두 새로 추가</option><option value="upsert">기존 항목은 덮어쓰기</option></select></div>
            <div class="f" style="flex:1"><label>파일</label><input type="file" id="impFile" accept=".xlsx,.xls,.csv"></div>
          </div>
          <div class="hintline">덮어쓰기 기준: 매물 = 매물번호 또는 소재지 / 고객 = 연락처</div>
          <div id="impArea"></div>
        </div>
      </div>

      <div class="card">
        <div class="card-h"><h3>내보내기</h3><span class="hint">백업 · 보고용</span></div>
        <div class="card-b row">
          <button class="btn ghost" data-export="property">매물 전체 엑셀 다운로드</button>
          <button class="btn ghost" data-export="buyer">고객 전체 엑셀 다운로드</button>
        </div>
      </div>

      <div class="card">
        <div class="card-h"><h3>양식 내려받기</h3><span class="hint">처음 시작할 때</span></div>
        <div class="card-b row">
          <button class="btn ghost" data-template="property">매물 입력양식</button>
          <button class="btn ghost" data-template="buyer">고객 입력양식</button>
        </div>
      </div>
    </div>`;

  $('#impFile').addEventListener('change', handleImportFile);
  $$('[data-export]', box).forEach((b) => b.addEventListener('click', () => exportData(b.dataset.export)));
  $$('[data-template]', box).forEach((b) => b.addEventListener('click', () => downloadTemplate(b.dataset.template)));
};

let importRows = [];

/* 엑셀 라이브러리(CDN)를 못 쓰는 환경을 위한 CSV 대체 경로 */
const hasXLSX = () => typeof XLSX !== 'undefined';

function parseCsv(text) {
  const rows = [];
  let row = []; let cell = ''; let quoted = false;
  const t = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < t.length; i += 1) {
    const c = t[i];
    if (quoted) {
      if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false; }
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  if (!rows.length) return [];
  const head = rows.shift().map((h) => h.trim());
  return rows.filter((r) => r.some((v) => String(v).trim() !== ''))
    .map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? null])));
}

const toCsv = (rows) => {
  if (!rows.length) return '';
  const head = Object.keys(rows[0]);
  const q = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [head.join(','), ...rows.map((r) => head.map((h) => q(r[h])).join(','))].join('\n');
};

function downloadFile(name, content, mime) {
  const blob = new Blob(['\uFEFF' + content], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function saveTable(rows, sheetName, baseName) {
  if (hasXLSX()) {
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    XLSX.writeFile(wb, baseName + '.xlsx');
  } else {
    downloadFile(baseName + '.csv', toCsv(rows), 'text/csv;charset=utf-8');
    toast('엑셀 라이브러리를 쓸 수 없어 CSV로 저장했습니다');
  }
}

async function handleImportFile(e) {
  const file = e.target.files[0];
  if (!file) return;
  const isCsv = /\.csv$/i.test(file.name);
  if (isCsv || !hasXLSX()) {
    if (!isCsv) { toast('엑셀 라이브러리를 불러오지 못했습니다. CSV로 저장해 올려주세요.', true); return; }
    importRows = parseCsv(await file.text());
  } else {
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    importRows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: null, raw: false });
  }
  if (!importRows.length) { toast('데이터가 없습니다', true); return; }

  const type = $('#impType').value;
  const headers = Object.keys(importRows[0]);
  const { mapping } = await api('/import/preview', { method: 'POST', body: { type, headers } });
  const labels = FIELD_LABELS[type];

  $('#impArea').innerHTML = `
    <div class="card" style="box-shadow:none">
      <div class="card-h"><h3>컬럼 매핑 (${nf(importRows.length)}행)</h3>
        <span class="hint">자동 인식된 항목을 확인하고 필요하면 바꿔주세요</span></div>
      <div class="tbl-wrap" style="max-height:340px;overflow-y:auto">
        <table><thead><tr><th>엑셀 컬럼</th><th>예시 값</th><th>저장할 항목</th><th>단위</th></tr></thead><tbody>
        ${headers.map((h) => {
          const sel = mapping[h] || '';
          return `<tr style="cursor:default"><td><b>${esc(h)}</b></td>
            <td class="sub2">${esc(String(importRows[0][h] ?? '').slice(0, 22))}</td>
            <td><select data-map="${esc(h)}" style="width:170px">
              <option value="">— 무시 —</option>
              ${Object.entries(labels).map(([k, l]) => `<option value="${k}" ${sel === k ? 'selected' : ''}>${l}</option>`).join('')}
            </select></td>
            <td><select data-unit="${esc(h)}" style="width:110px"></select></td></tr>`;
        }).join('')}
        </tbody></table>
      </div>
      <div class="card-b row" style="justify-content:flex-end">
        <span class="sub2" style="margin-right:auto">매핑되지 않은 컬럼은 저장되지 않습니다</span>
        <button class="btn gold" id="doImport">가져오기 실행</button>
      </div>
    </div>`;

  const syncUnits = () => {
    $$('[data-map]').forEach((sel) => {
      const unitSel = $(`[data-unit="${CSS.escape(sel.dataset.map)}"]`);
      const k = sel.value;
      if (MONEY_FIELDS.has(k)) unitSel.innerHTML = '<option value="1">만원</option><option value="10000">억</option>';
      else if (AREA_M2_FIELDS.has(k)) unitSel.innerHTML = '<option value="1">㎡</option><option value="3.305785">평</option>';
      else unitSel.innerHTML = '<option value="1">-</option>';
    });
  };
  $$('[data-map]').forEach((s) => s.addEventListener('change', syncUnits));
  syncUnits();

  $('#doImport').addEventListener('click', async () => {
    const map = {}; const units = {};
    $$('[data-map]').forEach((s) => { if (s.value) { map[s.dataset.map] = s.value; units[s.dataset.map] = Number($(`[data-unit="${CSS.escape(s.dataset.map)}"]`).value) || 1; } });
    if (!Object.keys(map).length) { toast('매핑된 컬럼이 없습니다', true); return; }
    const rows = importRows.map((r) => {
      const o = {};
      for (const [h, k] of Object.entries(map)) {
        let v = r[h];
        if (v !== null && v !== undefined && v !== '' && units[h] !== 1) {
          const n = parseFloat(String(v).replace(/[,\s]/g, ''));
          if (Number.isFinite(n)) v = n * units[h];
        }
        o[k] = v;
      }
      return o;
    });
    try {
      const res = await api('/import', { method: 'POST', body: { type: $('#impType').value, mode: $('#impMode').value, rows } });
      $('#impArea').innerHTML = `<div class="card" style="box-shadow:none"><div class="card-b">
        <div style="font-weight:800;font-size:15px;margin-bottom:6px">가져오기 완료</div>
        <div>신규 ${nf(res.created)}건 · 갱신 ${nf(res.updated)}건 · 오류 ${nf(res.errors.length)}건</div>
        ${res.errors.length ? `<div class="chips" style="margin-top:8px">${res.errors.slice(0, 15).map((e) => `<span class="chip bad">${e.row}행: ${esc(e.message)}</span>`).join('')}</div>` : ''}
      </div></div>`;
      state.meta = await api('/meta');
      toast(`${nf(res.created + res.updated)}건 반영되었습니다`);
    } catch (err) { toast(err.message, true); }
  });
}

async function exportData(type) {
  const d = await api('/export?type=' + type);
  const labels = FIELD_LABELS[type];
  const rows = d.items.map((it) => {
    const o = {};
    for (const [k, l] of Object.entries(labels)) {
      let v = it[k];
      if (Array.isArray(v)) v = v.map((x) => (typeof x === 'object' ? [x.sigungu, x.dong].filter(Boolean).join(' ') : x)).join(', ');
      o[l] = v ?? '';
    }
    if (type === 'property') { o['대지(평)'] = it.land_area_py ?? ''; o['수익률(%)'] = it.gross_yield ?? ''; o['평당가(만원)'] = it.price_per_py ?? ''; }
    return o;
  });
  saveTable(rows, type === 'buyer' ? '매수고객' : '매물',
    `${type === 'buyer' ? '매수고객' : '매물'}_${new Date().toISOString().slice(0, 10)}`);
}

function downloadTemplate(type) {
  const labels = FIELD_LABELS[type];
  const sample = type === 'property'
    ? { 매물번호: 'DY-001', 건물명: '동양빌딩', 소재지: '서울시 강남구 논현동 200-6', 주용도: '근린생활시설', 대지면적: 330, 연면적: 900, 매매가: 450000, 보증금: 20000, 월임대료: 1500, 엘리베이터: 'Y', 주차대수: 5, 준공년도: 2005 }
    : { 고객명: '홍길동', 연락처: '010-0000-0000', 예산하한: 300000, 예산상한: 500000, 매수목적: '임대수익', 목표수익률: 3.5, 선호지역: '강남구 논현동, 서초구', 선호용도: '근린생활시설', '대지최소(평)': 80, '대지최대(평)': 150 };
  const rows = [Object.fromEntries(Object.values(labels).map((l) => [l, '']))];
  Object.assign(rows[0], sample);
  saveTable(rows, '양식', `${type === 'buyer' ? '고객' : '매물'}_입력양식`);
}

/* ============================================================
   설정
   ============================================================ */
PAGES.settings = async () => {
  const box = $('#page-settings');
  const { settings, labels } = await api('/settings');
  const users = await api('/users');
  state.settings = settings;
  const isAdmin = state.me.role === 'admin';
  const W = settings.weights;

  box.innerHTML = `
    <div class="spread"><div><h2 class="title">설정</h2>
      <div class="sub">매칭 기준을 사무실 영업 스타일에 맞게 조정할 수 있습니다.</div></div></div>

    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(380px,1fr))">
      <div class="card">
        <div class="card-h"><h3>매칭 가중치</h3><span class="hint">합계 기준 상대 비중</span></div>
        <form class="card-b grid" style="gap:12px" id="wForm">
          ${Object.entries(W).map(([k, v]) => `
            <div class="row"><label style="width:70px;font-weight:700">${labels[k]}</label>
              <input type="range" name="${k}" min="0" max="50" value="${v}" style="flex:1;padding:0" ${isAdmin ? '' : 'disabled'}>
              <span style="width:34px;text-align:right;font-weight:700" data-wv="${k}">${v}</span></div>`).join('')}
          <div class="hintline">고객의 <b>매수 목적</b>에 따라 자동으로 재조정됩니다. (예: 임대수익 고객은 수익률 비중 ↑, 사옥 고객은 용도·지역 비중 ↑)</div>
          <div class="fgrid">
            <div class="f"><label>추천 최소 점수</label><input name="min_match_score" value="${settings.minMatchScore}" ${isAdmin ? '' : 'disabled'}></div>
            <div class="f"><label>예산 초과 허용(%)</label><input name="budget_over_limit_pct" value="${Math.round(settings.budgetOverLimit * 100)}" ${isAdmin ? '' : 'disabled'}></div>
            <div class="f"><label>매물 재확인 기준(일)</label><input name="stale_property_days" value="${settings.stalePropertyDays}" ${isAdmin ? '' : 'disabled'}></div>
            <div class="f"><label>고객 미접촉 기준(일)</label><input name="stale_buyer_days" value="${settings.staleBuyerDays}" ${isAdmin ? '' : 'disabled'}></div>
          </div>
          ${isAdmin ? '<div class="row" style="justify-content:flex-end"><button class="btn gold">저장</button></div>'
            : '<div class="hintline">변경은 관리자만 가능합니다.</div>'}
        </form>
      </div>

      <div class="card">
        <div class="card-h"><h3>내 비밀번호 변경</h3></div>
        <form class="card-b grid" style="gap:12px" id="pwForm">
          <div class="f"><label>현재 비밀번호</label><input type="password" name="current" required></div>
          <div class="f"><label>새 비밀번호</label><input type="password" name="next" required></div>
          <div class="row" style="justify-content:flex-end"><button class="btn">변경</button></div>
        </form>
      </div>

      <div class="card">
        <div class="card-h"><h3>사용자 (중개사)</h3><span class="hint">${users.items.length}명</span></div>
        <div class="tbl-wrap"><table><thead><tr><th>이름</th><th>아이디</th><th>권한</th><th>연락처</th></tr></thead>
          <tbody>${users.items.map((u) => `<tr style="cursor:default"><td class="main">${esc(u.name)}</td><td>${esc(u.login_id)}</td>
            <td><span class="badge">${u.role === 'admin' ? '관리자' : '중개사'}</span></td><td>${dash(u.phone)}</td></tr>`).join('')}</tbody></table></div>
        ${isAdmin ? `<form class="card-b fgrid" id="userForm">
          <div class="f"><label>이름</label><input name="name" required></div>
          <div class="f"><label>아이디</label><input name="login_id" required></div>
          <div class="f"><label>초기 비밀번호</label><input name="password" required></div>
          <div class="f"><label>권한</label><select name="role"><option value="agent">중개사</option><option value="admin">관리자</option></select></div>
          <div class="f" style="justify-content:flex-end"><button class="btn">사용자 추가</button></div>
        </form>` : ''}
      </div>
    </div>`;

  $$('#wForm input[type=range]').forEach((r) => r.addEventListener('input', () => { $(`[data-wv="${r.name}"]`).textContent = r.value; }));

  $('#wForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = collectForm(e.target);
    const weights = {};
    for (const k of Object.keys(W)) weights[k] = Number(f[k]);
    await api('/settings', { method: 'PUT', body: {
      weights,
      min_match_score: Number(f.min_match_score),
      budget_over_limit: Number(f.budget_over_limit_pct) / 100,
      stale_property_days: Number(f.stale_property_days),
      stale_buyer_days: Number(f.stale_buyer_days),
    } });
    toast('저장되었습니다'); PAGES.settings();
  });

  $('#pwForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/users/password', { method: 'PUT', body: collectForm(e.target) });
      toast('비밀번호가 변경되었습니다'); e.target.reset();
    } catch (err) { toast(err.message, true); }
  });

  if ($('#userForm')) {
    $('#userForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await api('/users', { method: 'POST', body: collectForm(e.target) }); toast('사용자가 추가되었습니다'); PAGES.settings(); }
      catch (err) { toast(err.message, true); }
    });
  }
};

boot();
