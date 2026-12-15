// 流浪动物领养匹配平台 · 上线版入口（Tiana Web CSR + SQLite 直连）
import { createTianaFetch } from '@tianacloud/serverless';
import CSS from './style.css?inline';

/* ---------------- 匹配引擎（与设计方案表7/表8一致） ---------------- */
const WEIGHTS = { housing: .20, companionship: .20, economy: .15, experience: .15, family: .10, distance: .10, preference: .10 };
const DIM_LABEL = { housing: '居住条件', companionship: '陪伴时间', economy: '经济能力', experience: '养宠经验', family: '家庭支持', distance: '地理距离', preference: '偏好契合' };
const CARE_NEED = { 低: 2, 中: 4, 高: 6 };
const jaccard = (a, b) => { a = new Set(a || []); b = new Set(b || []); const u = new Set([...a, ...b]); if (!u.size) return 0; let i = 0; a.forEach(x => { if (b.has(x)) i++; }); return i / u.size; };
const housingScore = (h, sealed, landlord, needSealed) => { const eff = !!sealed || !needSealed; if (h === 'own') return eff ? 100 : 80; return landlord ? (eff ? 85 : 65) : 30; };
const compScore = (hrs, care) => Math.min(100, hrs / (CARE_NEED[care] || 4) * 100);
const econScore = (b, c) => c <= 0 ? 100 : Math.min(100, b / c * 100);
const expScore = (y, care) => { const t = y >= 3 ? { 低: 100, 中: 90, 高: 75 } : y >= 1 ? { 低: 90, 中: 75, 高: 55 } : { 低: 70, 中: 40, 高: 20 }; return t[care] ?? 40; };
const famScore = (agree, noAllergy) => !agree ? 20 : (noAllergy ? 100 : 40);
const distScore = (same, km, cross) => !same ? (cross ? 30 : 0) : km <= 5 ? 100 : km <= 20 ? 80 : 60;
const prefScore = (ut, at) => !ut || !ut.length ? 60 : jaccard(ut, at) * 100;
function hardFilter(p, a, org, pending) {
  if (a.status !== 'available') return false;
  if (org.limit_same_city && p.city !== a.city) return false;
  if (p.preferred_species && a.species !== p.preferred_species) return false;
  if (org.need_sealed_window && !p.sealed_window) return false;
  if (org.no_infant && p.has_infant) return false;
  if (org.need_experience && (p.exp_years || 0) < 1) return false;
  if (pending) return false;
  return true;
}
function subScores(p, a, org, km) {
  return {
    housing: housingScore(p.housing_type, p.sealed_window, p.landlord_ok, org.need_sealed_window),
    companionship: compScore(p.hours_per_day || 0, a.care_level),
    economy: econScore(p.monthly_budget || 0, a.monthly_cost || 0),
    experience: expScore(p.exp_years || 0, a.care_level),
    family: famScore(p.family_agree, p.no_allergy),
    distance: distScore(p.city === a.city, km, p.cross_city_ok),
    preference: prefScore(p.pref_tags, a.tags),
  };
}
const totalScore = s => Math.round(Object.keys(WEIGHTS).reduce((t, k) => t + WEIGHTS[k] * s[k], 0) * 100) / 100;
const grade = s => s >= 80 ? 'high' : s >= 60 ? 'recommend' : 'none';
const GRADE_NAME = { high: '高度推荐', recommend: '推荐', none: '可检索' };
function matchOne(p, a, org, km, pending) {
  if (!hardFilter(p, a, org, pending)) return null;
  const s = subScores(p, a, org, km);
  const total = totalScore(s);
  return { animal_id: a.id, total, grade: grade(total), dims: Object.keys(WEIGHTS).map(k => ({ key: k, label: DIM_LABEL[k], score: Math.round(s[k] * 10) / 10, weight: WEIGHTS[k] })) };
}
const EXAMPLE = {
  profile: { housing_type: 'own', sealed_window: true, landlord_ok: true, hours_per_day: 6, monthly_budget: 600, exp_years: 3, family_agree: true, no_allergy: true, city: '西安', pref_tags: ['亲人', '安静', '粘人'], preferred_species: '猫', has_infant: false, cross_city_ok: false },
  animal: { id: 1, species: '猫', city: '西安', care_level: '中', monthly_cost: 500, tags: ['亲人', '安静', '独立'], status: 'available' },
  org: { limit_same_city: 1, need_sealed_window: 1, no_infant: 0, need_experience: 0 },
};

/* ---------------- 运行时与数据库 ---------------- */
let sqlFetch = null, conn = null, session = null, execute = null;
const arg = v => v === null || v === undefined ? { type: 'null' } : typeof v === 'number' ? (Number.isInteger(v) ? { type: 'integer', value: String(v) } : { type: 'float', value: v }) : typeof v === 'boolean' ? { type: 'integer', value: v ? '1' : '0' } : { type: 'text', value: String(v) };
function parseRows(result) {
  const cols = (result.cols || []).map(c => c.name);
  return (result.rows || []).map(r => { const o = {}; cols.forEach((c, i) => { const cell = r[i]; o[c] = !cell || cell.type === 'null' ? null : cell.type === 'integer' ? Number(cell.value) : cell.type === 'float' ? cell.value : cell.value; }); return o; });
}
async function initDb() {
  const auth = window.tiana.auth;
  if (typeof auth?.getAccessToken !== 'function') throw new Error('Tiana account-auth runtime is not ready');
  conn = await window.tiana.connection();
  if (conn.sql_api !== 'hrana-v3') throw new Error('Unsupported SQL API: ' + conn.sql_api);
  sqlFetch = createTianaFetch({ origin: conn.origin, auth, requestBodyMode: 'buffered' });
  execute = async (sql, args = []) => {
    const res = await sqlFetch(`${conn.origin}/v3/pipeline`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ requests: [{ type: 'execute', stmt: { sql, args: args.map(arg), want_rows: true } }, { type: 'close' }] }) });
    if (!res.ok) throw new Error('SQL outcome unavailable');
    const body = await res.json();
    const st = body.results?.[0];
    if (st?.type === 'error') throw new Error(st.error?.message || 'Database rejected the statement');
    if (st?.type !== 'ok' || st.response?.type !== 'execute') throw new Error('SQL outcome unavailable');
    return parseRows(st.response.result);
  };
}
const one = async (sql, args) => (await execute(sql, args))[0] || null;

/* ---------------- 状态 ---------------- */
const S = { route: 'home', animals: [], filter: { species: '', city: '' }, detail: null, match: null, profile: null, myapps: [], leads: [], articles: [], orgapps: [], reviews: [], stats: null, role: 'citizen', nickname: '', toast: null };
const FLOW = { submitted: 'first_passed', first_passed: 'interview', interview: 'home_check', home_check: 'signing', signing: 'adopted', adopted: 'followup', followup: 'archived' };
const STATUS_NAME = { submitted: '已提交', first_passed: '初审通过', interview: '面谈', home_check: '家访', signing: '签约', adopted: '已领养', followup: '回访', archived: '归档', rejected: '已驳回', withdrawn: '已撤回', pending: '待审核', approved: '已通过', claimed: '已认领', processing: '处理中', resolved: '已解决', closed: '已关闭', available: '待领养', reserved: '已预订', off: '已下架' };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const tags = a => { try { return JSON.parse(a.tags || '[]'); } catch { return []; } };
function toast(msg, kind = 'ok') { S.toast = { msg, kind }; render(); setTimeout(() => { S.toast = null; render(); }, 2600); }

/* ---------------- 数据加载 ---------------- */
async function loadAnimals() { let sql = 'SELECT * FROM animal WHERE status="available"'; const args = []; if (S.filter.species) { sql += ' AND species=?'; args.push(S.filter.species); } if (S.filter.city) { sql += ' AND city=?'; args.push(S.filter.city); } S.animals = await execute(sql + ' ORDER BY id', args); }
async function loadProfile() { S.profile = await one('SELECT * FROM adopter_profile WHERE user_id=?', [session.user.user_id]); }
async function loadMatch() {
  await loadProfile();
  if (!S.profile) { S.match = { cold: true, items: [] }; return; }
  const p = { ...S.profile, pref_tags: JSON.parse(S.profile.pref_tags || '[]'), sealed_window: !!S.profile.sealed_window, landlord_ok: !!S.profile.landlord_ok, family_agree: !!S.profile.family_agree, no_allergy: !!S.profile.no_allergy, has_infant: !!S.profile.has_infant, cross_city_ok: !!S.profile.cross_city_ok };
  const animals = await execute('SELECT * FROM animal WHERE status="available"');
  const items = [];
  for (const a of animals) {
    const org = await one('SELECT * FROM organization WHERE id=?', [a.org_id]) || {};
    const pending = !!(await one('SELECT id FROM adoption_application WHERE user_id=? AND animal_id=? AND status NOT IN ("rejected","withdrawn","archived")', [session.user.user_id, a.id]));
    const km = p.city === a.city ? 8 : 50;
    const r = matchOne(p, { ...a, tags: tags(a) }, org, km, pending);
    if (r) { r.animal = { ...a, tags: tags(a) }; items.push(r); }
  }
  items.sort((x, y) => y.total - x.total);
  S.match = { cold: false, items };
}
async function loadMyApps() { S.myapps = await execute('SELECT * FROM adoption_application WHERE user_id=? ORDER BY id DESC', [session.user.user_id]); }
async function loadLeads() { S.leads = await execute('SELECT * FROM rescue_lead WHERE status IN ("approved","claimed","processing","resolved") ORDER BY CASE urgency WHEN "危急" THEN 0 WHEN "紧急" THEN 1 ELSE 2 END, id DESC'); }
async function loadArticles() { S.articles = await execute('SELECT * FROM article WHERE status="published" ORDER BY top DESC, id DESC'); }
async function loadOrgApps() { S.orgapps = await execute('SELECT * FROM adoption_application ORDER BY id DESC'); }
async function loadReviews() { S.reviews = await execute('SELECT * FROM review_record WHERE status="pending" ORDER BY id'); }
async function loadStats() {
  const c = async t => (await one(`SELECT COUNT(*) c FROM ${t}`)).c;
  S.stats = { leads: await c('rescue_lead'), animals: await c('animal'), adopted: (await one('SELECT COUNT(*) c FROM adoption_application WHERE status IN ("adopted","followup","archived")')).c, applications: await c('adoption_application'), pending: (await one('SELECT COUNT(*) c FROM review_record WHERE status="pending"')).c };
}
async function ensureUser() {
  const uid = session.user.user_id;
  let u = await one('SELECT * FROM app_user WHERE user_id=?', [uid]);
  if (!u) { await execute('INSERT INTO app_user(user_id,role,nickname) VALUES(?,?,?)', [uid, session.is_app_owner ? 'admin' : 'citizen', session.user.display_name || session.user.username]); u = await one('SELECT * FROM app_user WHERE user_id=?', [uid]); }
  if (session.is_app_owner && u.role !== 'admin') { await execute('UPDATE app_user SET role="admin" WHERE user_id=?', [uid]); u.role = 'admin'; }
  S.role = u.role; S.nickname = u.nickname;
}
const notify = (uid, event, biz) => execute('INSERT INTO notification(user_id,event,biz_id) VALUES(?,?,?)', [uid, event, biz]);
const enqueue = (tt, tid) => execute('INSERT INTO review_record(target_type,target_id) VALUES(?,?)', [tt, tid]);

/* ---------------- 动作 ---------------- */
async function saveProfile(f) {
  const uid = session.user.user_id;
  await execute('INSERT OR REPLACE INTO adopter_profile(user_id,city,housing_type,sealed_window,landlord_ok,hours_per_day,monthly_budget,exp_years,family_agree,no_allergy,has_infant,cross_city_ok,preferred_species,pref_tags) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    [uid, f.city, f.housing_type, f.sealed_window, f.landlord_ok, f.hours_per_day, f.monthly_budget, f.exp_years, f.family_agree, f.no_allergy, f.has_infant, f.cross_city_ok, f.preferred_species, JSON.stringify(f.pref_tags)]);
  toast('档案已保存'); go('match');
}
async function apply(a) {
  const uid = session.user.user_id;
  const animal = await one('SELECT * FROM animal WHERE id=?', [a.id]);
  if (!animal || animal.status !== 'available') return toast('该动物不可申请', 'err');
  if (await one('SELECT id FROM adoption_application WHERE user_id=? AND animal_id=? AND status NOT IN ("rejected","withdrawn","archived")', [uid, a.id])) return toast('存在在途申请', 'err');
  if (!(await one('SELECT * FROM adopter_profile WHERE user_id=?', [uid]))) return toast('请先完善领养人档案', 'err');
  await execute('INSERT INTO adoption_application(user_id,animal_id,reason) VALUES(?,?,?)', [uid, a.id, '希望领养']);
  toast('申请已提交'); go('myapps');
}
async function trans(ap, action) {
  if (action === 'reject') { await execute('UPDATE adoption_application SET status="rejected" WHERE id=?', [ap.id]); await execute('UPDATE animal SET status="available" WHERE id=?', [ap.animal_id]); await notify(ap.user_id, 'application_rejected', ap.id); toast('已驳回'); }
  else if (action === 'resubmit') { if (ap.resubmit_count >= 3) return toast('重提次数已达上限', 'err'); await execute('UPDATE adoption_application SET status="submitted",resubmit_count=resubmit_count+1 WHERE id=?', [ap.id]); toast('已重新提交'); }
  else { const nxt = FLOW[ap.status]; if (!nxt) return toast('当前状态不可流转', 'err'); await execute('UPDATE adoption_application SET status=? WHERE id=?', [nxt, ap.id]); if (nxt === 'signing') await execute('UPDATE animal SET status="reserved" WHERE id=?', [ap.animal_id]); if (nxt === 'adopted') await execute('UPDATE animal SET status="adopted" WHERE id=?', [ap.animal_id]); await notify(ap.user_id, 'application_' + nxt, ap.id); toast('已推进到 ' + STATUS_NAME[nxt]); }
  loadOrgApps();
}
async function decide(r, passed, reason) {
  if (!passed && !reason) return toast('驳回必须填写原因', 'err');
  await execute('UPDATE review_record SET status=?,reason=? WHERE id=?', [passed ? 'approved' : 'rejected', reason || '', r.id]);
  if (r.target_type === 'animal') await execute('UPDATE animal SET status=? WHERE id=?', [passed ? 'available' : 'off', r.target_id]);
  if (r.target_type === 'lead') await execute('UPDATE rescue_lead SET status=? WHERE id=?', [passed ? 'approved' : 'closed', r.target_id]);
  if (r.target_type === 'org') { await execute('UPDATE organization SET status=? WHERE id=?', [passed ? 'approved' : 'rejected', r.target_id]); if (passed) { const o = await one('SELECT * FROM organization WHERE id=?', [r.target_id]); await execute('UPDATE app_user SET role="org" WHERE user_id=?', [o.user_id]); } }
  toast(passed ? '审核通过' : '已驳回'); loadReviews();
}
async function claim(l) {
  const org = await one('SELECT * FROM organization WHERE status="approved" LIMIT 1');
  const r = await execute('UPDATE rescue_lead SET status="claimed",org_id=? WHERE id=? AND status="approved"', [org?.id || 1, l.id]);
  const check = await one('SELECT status FROM rescue_lead WHERE id=?', [l.id]);
  if (check.status !== 'claimed') return toast('线索已被认领', 'err');
  await notify(l.user_id, 'lead_claimed', l.id); toast('认领成功'); loadLeads();
}
async function submitLead(f) { const uid = session.user.user_id; await execute('INSERT INTO rescue_lead(user_id,category,urgency,city,address,descr,status) VALUES(?,?,?,?,?,?,?)', [uid, f.category, f.urgency, f.city, f.address, f.descr, 'pending']); const id = (await one('SELECT MAX(id) m FROM rescue_lead')).m; await enqueue('lead', id); toast('线索已提交，待审核'); go('leads'); }
async function publishAnimal(f) { const org = await one('SELECT * FROM organization WHERE status="approved" LIMIT 1'); await execute('INSERT INTO animal(org_id,name,species,breed,age,gender,city,care_level,monthly_cost,tags,status,health,descr) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)', [org?.id || 1, f.name, f.species, f.breed, f.age, f.gender, f.city || org?.city, f.care_level, f.monthly_cost, JSON.stringify(f.tags), 'pending', f.health, f.descr]); const id = (await one('SELECT MAX(id) m FROM animal')).m; await enqueue('animal', id); toast('已提交审核'); }

/* ---------------- 视图 ---------------- */
const nav = () => {
  const base = [['home', '待领养'], ['leads', '线索大厅'], ['articles', '公益资讯']];
  const extra = S.role === 'citizen' ? [['match', '智能匹配'], ['profile', '我的档案'], ['myapps', '我的申请']]
    : S.role === 'org' ? [['organimal', '发布动物'], ['orgapps', '申请处理'], ['match', '智能匹配']]
      : [['organimal', '发布动物'], ['orgapps', '申请处理'], ['review', '内容审核'], ['stats', '运营看板'], ['match', '智能匹配']];
  return [...base, ...extra];
};
function shell() {
  return `
  <header class="top"><div class="wrap topin">
    <a class="brand" href="#/home"><span class="paw">🐾</span> 领养匹配平台</a>
    <nav class="menu">${nav().map(([k, t]) => `<a href="#/${k}" class="${S.route === k ? 'on' : ''}">${t}</a>`).join('')}</nav>
    <div class="who"><span class="avatar">${esc((S.nickname || '客')[0])}</span><span class="nick">${esc(S.nickname || '访客')}<em>${{ citizen: '市民', org: '机构', admin: '管理员' }[S.role]}</em></span></div>
  </div></header>
  <main class="wrap" id="view"></main>
  <footer class="foot">流浪动物领养匹配平台 · 毕业设计演示 · 数据存于 Tiana SQLite</footer>
  ${S.toast ? `<div class="toast ${S.toast.kind}">${esc(S.toast.msg)}</div>` : ''}`;
}
const scoreRing = t => `<div class="ring" style="--p:${t}"><span class="num" data-count="${t}">0</span></div>`;
const dimBars = dims => `<div class="dims">${dims.map(d => `<div class="dim"><span class="dl">${d.label}</span><span class="bar"><i data-w="${d.score}"></i></span><span class="dv">${d.score}</span></div>`).join('')}</div>`;
const animalCard = a => `<a class="acard reveal" href="#/animal/${a.id}"><div class="ph"><span>${a.species === '猫' ? '🐱' : '🐶'}</span></div><div class="bd"><h3>${esc(a.name)}</h3><div class="meta">${esc(a.species)} · ${esc(a.breed)} · ${esc(a.age)} · ${esc(a.city)}</div><div class="tg">${tags(a).map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div></div></a>`;

function viewHome() {
  return `<section class="hero reveal"><div class="blob b1"></div><div class="blob b2"></div>
    <h1>给流浪的它，<br>一个家。</h1><p>求助上报 · 救助发布 · 七维智能匹配 · 先审后发<br>让每一次领养都透明、高效、有温度。</p>
    <div class="herostat"><span><b data-count="${S.animals.length}">0</b>待领养</span><span><b>7</b>匹配维度</span><span><b>3</b>角色协同</span></div></section>
  <section class="sec"><div class="sechead"><h2>待领养动物</h2>
    <div class="filters"><select id="fSpecies"><option value="">全部物种</option><option ${S.filter.species === '猫' ? 'selected' : ''}>猫</option><option ${S.filter.species === '狗' ? 'selected' : ''}>狗</option></select>
    <input id="fCity" placeholder="城市" value="${esc(S.filter.city)}"></div></div>
    <div class="grid">${S.animals.map(animalCard).join('') || '<div class="empty">暂无符合条件的待领养动物</div>'}</div></section>`;
}
function viewMatch() {
  if (!S.match) return '<div class="empty">加载中…</div>';
  if (S.match.cold) return `<section class="sec"><h2>智能匹配推荐</h2><div class="panel empty">请先完善领养人档案，或<button class="btn" id="fillExample">一键填充示例档案</button>体验算例。</div></section>`;
  return `<section class="sec"><div class="sechead"><h2>智能匹配推荐</h2><button class="btn ghost" id="rematch">重新计算</button></div>
    <p class="lead">基于你的档案按七维加权评分排序，复现设计方案表 8 算例。</p>
    <div class="mgrid">${S.match.items.map(m => `<div class="mcard reveal">${scoreRing(m.total)}
      <div class="mbody"><h3>${esc(m.animal.name)} <span class="grade ${m.grade}">${GRADE_NAME[m.grade]}</span></h3>
      <div class="meta">${esc(m.animal.species)} · ${esc(m.animal.city)} · 照护${esc(m.animal.care_level)}</div>${dimBars(m.dims)}
      <button class="btn" data-apply="${m.animal.id}">申请领养</button></div></div>`).join('') || '<div class="empty">暂无可推荐动物</div>'}</div>
    <div class="panel example"><h3>表 8 算例自检</h3><p class="meta">自有住房已封窗 · 日陪伴6h · 月预算600 · 经验3年 · 家人同意无过敏 · 西安 · 偏好{亲人,安静,粘人}</p>
    <div class="exrow">${(() => { const r = matchOne(EXAMPLE.profile, EXAMPLE.animal, EXAMPLE.org, 8, false); return `${scoreRing(r.total)}${dimBars(r.dims)}`; })()}</div></div></section>`;
}
function viewProfile() {
  const p = S.profile || {};
  const v = (k, d) => p[k] ?? d;
  return `<section class="sec"><h2>领养人档案</h2><div class="panel form">
    <label>所在城市<input id="pCity" value="${esc(v('city', '西安'))}"></label>
    <label>居住类型<select id="pHousing"><option value="own" ${v('housing_type', 'own') === 'own' ? 'selected' : ''}>自有住房</option><option value="rent" ${v('housing_type') === 'rent' ? 'selected' : ''}>租房</option></select></label>
    <label class="ck"><input type="checkbox" id="pSealed" ${v('sealed_window', 1) ? 'checked' : ''}>已封窗</label>
    <label class="ck"><input type="checkbox" id="pLandlord" ${v('landlord_ok', 1) ? 'checked' : ''}>房东许可(租房)</label>
    <label>日均可陪伴(h)<input type="number" id="pHours" value="${v('hours_per_day', 6)}"></label>
    <label>月预算(元)<input type="number" id="pBudget" value="${v('monthly_budget', 600)}"></label>
    <label>养宠经验(年)<input type="number" id="pExp" value="${v('exp_years', 3)}"></label>
    <label class="ck"><input type="checkbox" id="pAgree" ${v('family_agree', 1) ? 'checked' : ''}>家人同意</label>
    <label class="ck"><input type="checkbox" id="pAllergy" ${v('no_allergy', 1) ? 'checked' : ''}>无过敏成员</label>
    <label class="ck"><input type="checkbox" id="pInfant" ${v('has_infant', 0) ? 'checked' : ''}>家有幼儿</label>
    <label>偏好物种<select id="pSpecies"><option value="">不限</option><option ${v('preferred_species') === '猫' ? 'selected' : ''}>猫</option><option ${v('preferred_species') === '狗' ? 'selected' : ''}>狗</option></select></label>
    <label>偏好标签<input id="pTags" value="${esc((() => { try { return JSON.parse(p.pref_tags || '[]').join(','); } catch { return ''; } })())}" placeholder="亲人,安静,粘人"></label>
    <button class="btn" id="saveProfile">保存并匹配</button></div></section>`;
}
function viewMyApps() {
  return `<section class="sec"><h2>我的领养申请</h2><div class="panel"><table><thead><tr><th>编号</th><th>动物</th><th>状态</th><th>重提</th><th>时间</th></tr></thead><tbody>
  ${S.myapps.map(a => `<tr><td>${a.id}</td><td>${a.animal_id}</td><td><span class="st ${a.status}">${STATUS_NAME[a.status] || a.status}</span></td><td>${a.resubmit_count}</td><td class="meta">${esc(a.created_at)}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">还没有申请记录</td></tr>'}</tbody></table></div></section>`;
}
function viewLeads() {
  return `<section class="sec"><div class="sechead"><h2>求助线索大厅</h2>${S.role === 'citizen' ? '<button class="btn" id="newLead">上报线索</button>' : ''}</div>
  <div class="panel"><table><thead><tr><th>分类</th><th>紧急度</th><th>城市</th><th>地点</th><th>状态</th><th></th></tr></thead><tbody>
  ${S.leads.map(l => `<tr><td>${esc(l.category)}</td><td><span class="urg ${l.urgency}">${esc(l.urgency)}</span></td><td>${esc(l.city)}</td><td>${esc(l.address)}</td><td><span class="st ${l.status}">${STATUS_NAME[l.status] || l.status}</span></td><td>${(S.role !== 'citizen' && l.status === 'approved') ? `<button class="btn ghost sm" data-claim="${l.id}">认领</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">暂无线索</td></tr>'}</tbody></table></div></section>`;
}
function viewArticles() {
  return `<section class="sec"><h2>公益资讯</h2><div class="grid arts">${S.articles.map(a => `<div class="panel art reveal"><div class="tg"><span class="tag">${esc(a.category)}</span>${a.top ? '<span class="tag top">置顶</span>' : ''}</div><h3>${esc(a.title)}</h3><p class="meta">${esc(a.content)}</p></div>`).join('')}</div></section>`;
}
function viewOrgAnimal() {
  return `<section class="sec"><h2>发布待领养动物</h2><div class="panel form">
  <label>名字<input id="aName"></label><label>物种<select id="aSpecies"><option>猫</option><option>狗</option></select></label>
  <label>品种<input id="aBreed"></label><label>年龄<input id="aAge"></label><label>性别<select id="aGender"><option>母</option><option>公</option></select></label>
  <label>照护难度<select id="aCare"><option>低</option><option selected>中</option><option>高</option></select></label>
  <label>预估月开销<input type="number" id="aCost" value="500"></label><label>性格标签<input id="aTags" placeholder="亲人,安静"></label>
  <label>健康情况<input id="aHealth"></label><label>简介<input id="aDescr"></label>
  <button class="btn" id="pubAnimal">提交审核</button><p class="meta">先审后发：管理员审核通过后上架。</p></div></section>`;
}
function viewOrgApps() {
  return `<section class="sec"><h2>领养申请处理</h2><div class="panel"><table><thead><tr><th>编号</th><th>动物</th><th>状态</th><th>操作</th></tr></thead><tbody>
  ${S.orgapps.map(a => `<tr><td>${a.id}</td><td>${a.animal_id}</td><td><span class="st ${a.status}">${STATUS_NAME[a.status] || a.status}</span></td><td><button class="btn ghost sm" data-trans="${a.id}" data-action="next">推进</button> <button class="btn ghost sm" data-trans="${a.id}" data-action="reject">驳回</button></td></tr>`).join('') || '<tr><td colspan="4" class="empty">暂无申请</td></tr>'}</tbody></table></div></section>`;
}
function viewReview() {
  return `<section class="sec"><h2>内容审核队列</h2><div class="panel"><table><thead><tr><th>编号</th><th>类型</th><th>目标</th><th>时间</th><th>操作</th></tr></thead><tbody>
  ${S.reviews.map(r => `<tr><td>${r.id}</td><td>${{ animal: '动物', lead: '线索', org: '机构' }[r.target_type] || r.target_type}</td><td>${r.target_id}</td><td class="meta">${esc(r.created_at)}</td><td><button class="btn sm" data-decide="${r.id}" data-pass="1">通过</button> <button class="btn ghost sm" data-decide="${r.id}" data-pass="0">驳回</button></td></tr>`).join('') || '<tr><td colspan="5" class="empty">审核队列已清空</td></tr>'}</tbody></table></div></section>`;
}
function viewStats() {
  const s = S.stats || {};
  const box = (n, l) => `<div class="box reveal"><div class="num" data-count="${n ?? 0}">0</div><div class="meta">${l}</div></div>`;
  return `<section class="sec"><h2>运营看板</h2><div class="stat">${box(s.leads, '求助线索')}${box(s.animals, '动物档案')}${box(s.adopted, '完成领养')}${box(s.applications, '领养申请')}${box(s.pending, '待审核')}</div></section>`;
}
function viewDetail() {
  const a = S.detail; if (!a) return '<div class="empty">加载中…</div>';
  return `<section class="sec"><a class="back" href="#/home">← 返回</a><div class="panel detail reveal"><div class="ph big"><span>${a.species === '猫' ? '🐱' : '🐶'}</span></div>
  <div class="dbody"><h2>${esc(a.name)}</h2><div class="meta">${esc(a.species)} · ${esc(a.breed)} · ${esc(a.age)} · ${esc(a.gender)} · ${esc(a.city)}</div>
  <p>照护难度 ${esc(a.care_level)} ｜ 预估月开销 ${a.monthly_cost} 元 ｜ 健康 ${esc(a.health)}</p>
  <div class="tg">${tags(a).map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div><p class="meta">${esc(a.descr)}</p>
  <button class="btn" data-apply="${a.id}">申请领养</button></div></div></section>`;
}
const VIEWS = { home: viewHome, match: viewMatch, profile: viewProfile, myapps: viewMyApps, leads: viewLeads, articles: viewArticles, organimal: viewOrgAnimal, orgapps: viewOrgApps, review: viewReview, stats: viewStats, animal: viewDetail };

/* ---------------- 渲染与动效 ---------------- */
let root = null;
function render() {
  root.innerHTML = shell();
  const v = document.getElementById('view');
  v.innerHTML = (VIEWS[S.route] || viewHome)();
  v.classList.remove('enter'); void v.offsetWidth; v.classList.add('enter');
  bind();
  requestAnimationFrame(() => {
    v.querySelectorAll('[data-count]').forEach(el => countUp(el, parseFloat(el.dataset.count)));
    v.querySelectorAll('.bar i').forEach(el => { el.style.width = '0%'; requestAnimationFrame(() => { el.style.width = el.dataset.w + '%'; }); });
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: .12 });
    v.querySelectorAll('.reveal').forEach(el => io.observe(el));
  });
}
function countUp(el, target) {
  const dec = String(target).includes('.') ? 1 : 0; const t0 = performance.now(); const dur = 900;
  const step = t => { const k = Math.min(1, (t - t0) / dur); const e = 1 - Math.pow(1 - k, 3); el.textContent = (target * e).toFixed(dec); if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
const $ = id => document.getElementById(id);
const val = id => $(id)?.value ?? '';
const ck = id => $(id)?.checked ? 1 : 0;
function bind() {
  const on = (sel, ev, fn) => document.querySelectorAll(sel).forEach(el => el.addEventListener(ev, fn));
  on('#fSpecies', 'change', e => { S.filter.species = e.target.value; loadAnimals().then(render); });
  on('#fCity', 'change', e => { S.filter.city = e.target.value; loadAnimals().then(render); });
  on('[data-apply]', 'click', e => { const id = +e.currentTarget.dataset.apply; const a = S.animals.find(x => x.id === id) || S.detail || (S.match?.items.find(m => m.animal.id === id)?.animal); apply(a); });
  on('#rematch', 'click', () => loadMatch().then(render));
  on('#fillExample', 'click', async () => { const f = EXAMPLE.profile; await execute('INSERT OR REPLACE INTO adopter_profile(user_id,city,housing_type,sealed_window,landlord_ok,hours_per_day,monthly_budget,exp_years,family_agree,no_allergy,has_infant,cross_city_ok,preferred_species,pref_tags) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)', [session.user.user_id, f.city, f.housing_type, f.sealed_window, f.landlord_ok, f.hours_per_day, f.monthly_budget, f.exp_years, f.family_agree, f.no_allergy, f.has_infant, f.cross_city_ok, f.preferred_species, JSON.stringify(f.pref_tags)]); loadMatch().then(render); });
  on('#saveProfile', 'click', () => saveProfile({ city: val('pCity'), housing_type: val('pHousing'), sealed_window: ck('pSealed'), landlord_ok: ck('pLandlord'), hours_per_day: +val('pHours'), monthly_budget: +val('pBudget'), exp_years: +val('pExp'), family_agree: ck('pAgree'), no_allergy: ck('pAllergy'), has_infant: ck('pInfant'), cross_city_ok: 0, preferred_species: val('pSpecies'), pref_tags: val('pTags').split(',').map(x => x.trim()).filter(Boolean) }));
  on('#newLead', 'click', () => { const f = { category: prompt('分类(伤病/被困/流浪母幼/遗弃/其他)', '伤病'), urgency: prompt('紧急度(一般/紧急/危急)', '一般'), city: prompt('城市', '西安'), address: prompt('地点'), descr: prompt('说明') }; if (f.category && f.address) submitLead(f); });
  on('[data-claim]', 'click', e => claim(S.leads.find(l => l.id === +e.currentTarget.dataset.claim)));
  on('#pubAnimal', 'click', () => publishAnimal({ name: val('aName'), species: val('aSpecies'), breed: val('aBreed'), age: val('aAge'), gender: val('aGender'), care_level: val('aCare'), monthly_cost: +val('aCost'), tags: val('aTags').split(',').map(x => x.trim()).filter(Boolean), health: val('aHealth'), descr: val('aDescr'), city: '' }));
  on('[data-trans]', 'click', e => trans(S.orgapps.find(a => a.id === +e.currentTarget.dataset.trans), e.currentTarget.dataset.action));
  on('[data-decide]', 'click', e => { const r = S.reviews.find(x => x.id === +e.currentTarget.dataset.decide); const pass = e.currentTarget.dataset.pass === '1'; const reason = pass ? '' : prompt('驳回原因'); if (pass || reason) decide(r, pass, reason); });
}
async function go(route) {
  S.route = route;
  if (route === 'home') await loadAnimals();
  if (route === 'match') await loadMatch();
  if (route === 'profile') await loadProfile();
  if (route === 'myapps') await loadMyApps();
  if (route === 'leads') await loadLeads();
  if (route === 'articles') await loadArticles();
  if (route === 'orgapps') await loadOrgApps();
  if (route === 'review') await loadReviews();
  if (route === 'stats') await loadStats();
  render();
}
function parseHash() {
  const h = (location.hash || '#/home').slice(2);
  const [r, id] = h.split('/');
  if (r === 'animal' && id) { S.route = 'animal'; one('SELECT * FROM animal WHERE id=?', [+id]).then(a => { S.detail = a; render(); }); return; }
  go(VIEWS[r] ? r : 'home');
}

export async function mount(el) {
  root = el;
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  root.innerHTML = '<div class="boot"><div class="spin"></div>正在连接平台…</div>';
  const resp = await fetch('./_tiana/session', { credentials: 'same-origin', cache: 'no-store' });
  if (!resp.ok) { root.innerHTML = '<div class="boot">请重新登录 Tiana 后刷新。</div>'; return; }
  session = await resp.json();
  await initDb();
  await ensureUser();
  window.addEventListener('hashchange', parseHash);
  parseHash();
}