// 流浪动物领养匹配平台 · 上线版（获奖级编辑排版 + 真实数据 + 科普库）
import { createTianaFetch } from '@tianacloud/serverless';
import CSS from './style.css?inline';

/* ---------- 匹配引擎：纯函数模块，见 src/matching.js ---------- */
import { matchOne, EXAMPLE, GRADE_NAME } from './matching.js';
import { api, API_MODE, assetUrl, setToken, clearToken } from './api.js';

/* ---------- 运行时 / DB ---------- */
let conn = null, session = null, execute = null;
let cacheEpoch = 0;
const dataCache = new Map();
const arg = v => v == null ? { type: 'null' } : typeof v === 'number' ? (Number.isInteger(v) ? { type: 'integer', value: String(v) } : { type: 'float', value: v }) : typeof v === 'boolean' ? { type: 'integer', value: v ? '1' : '0' } : { type: 'text', value: String(v) };
const parseRows = r => { const c = (r.cols || []).map(x => x.name); return (r.rows || []).map(row => { const o = {}; c.forEach((k, i) => { const cell = row[i]; o[k] = !cell || cell.type === 'null' ? null : cell.type === 'integer' ? Number(cell.value) : cell.value; }); return o; }); };
function invalidateDataCache() { cacheEpoch += 1; dataCache.clear(); }
async function cached(key, loader, ttl = 15000) {
  const epoch = cacheEpoch;
  const hit = dataCache.get(key);
  if (hit?.expiresAt > Date.now()) return hit.value;
  if (hit?.promise) return hit.promise;
  const promise = Promise.resolve().then(loader);
  dataCache.set(key, { promise, expiresAt: 0 });
  try {
    const value = await promise;
    if (epoch === cacheEpoch) dataCache.set(key, { value, expiresAt: Date.now() + ttl });
    return value;
  } catch (err) {
    if (epoch === cacheEpoch && dataCache.get(key)?.promise === promise) dataCache.delete(key);
    throw err;
  }
}
async function initDb() {
  if (API_MODE) {
    execute = null;
    return;
  }
  const auth = window.tiana.auth;
  if (typeof auth?.getAccessToken !== 'function') throw new Error('auth runtime not ready');
  conn = await window.tiana.connection();
  if (conn.sql_api !== 'hrana-v3') throw new Error('unsupported sql api');
  const f = createTianaFetch({ origin: conn.origin, auth, requestBodyMode: 'buffered' });
  execute = async (sql, args = []) => {
    const res = await f(`${conn.origin}/v3/pipeline`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ requests: [{ type: 'execute', stmt: { sql, args: args.map(arg), want_rows: true } }, { type: 'close' }] }) });
    if (!res.ok) throw new Error('SQL outcome unavailable');
    const b = await res.json(); const st = b.results?.[0];
    if (st?.type === 'error') throw new Error(st.error?.message || 'db rejected');
    if (st?.type !== 'ok' || st.response?.type !== 'execute') throw new Error('SQL outcome unavailable');
    const rows = parseRows(st.response.result);
    if (/^\s*(INSERT|UPDATE|DELETE|REPLACE|ALTER|CREATE|DROP)\b/i.test(sql)) invalidateDataCache();
    return rows;
  };
  const columns = async table => {
    try { return new Set((await execute(`SELECT name FROM pragma_table_info('${table}')`)).map(r => r.name)); }
    catch { return new Set(); }
  };
  const [userCols, applicationCols, animalCols] = await Promise.all([
    columns('app_user'), columns('adoption_application'), columns('animal')
  ]);
  const migrations = [];
  if (!userCols.has('avatar')) migrations.push('ALTER TABLE app_user ADD COLUMN avatar INTEGER DEFAULT 0');
  if (!applicationCols.has('profile_snapshot')) migrations.push('ALTER TABLE adoption_application ADD COLUMN profile_snapshot TEXT');
  if (!applicationCols.has('reject_reason')) migrations.push('ALTER TABLE adoption_application ADD COLUMN reject_reason TEXT');
  if (!animalCols.has('size')) migrations.push('ALTER TABLE animal ADD COLUMN size TEXT');
  if (!animalCols.has('neutered')) migrations.push('ALTER TABLE animal ADD COLUMN neutered INTEGER DEFAULT 0');
  if (!animalCols.has('vaccinated')) migrations.push('ALTER TABLE animal ADD COLUMN vaccinated INTEGER DEFAULT 0');
  for (const sql of migrations) { try { await execute(sql); } catch (e) { /* 列已存在 */ } }
}
const one = async (s, a) => (await execute(s, a))[0] || null;

/* ---------- 状态 ---------- */
const DEFAULT_HOME = { kicker: 'ADOPT · DON\'T SHOP — VOL.07', title_line1: '给流浪的它，\n一个', title_accent: '家', title_line2: '。', subtitle: '真实救助档案 · 七维加权智能匹配 · 先审后发全程可追溯。我们用设计与算法，让每一次领养都透明、高效、有温度。', primary_cta: '浏览待领养', secondary_cta: '智能匹配', notice: '', featured_animal_id: null };
const emptyPublishMedia = () => ({ photo: '', photos: [], video_url: '', uploading: false });
const S = { route: 'home', animals: [], all: [], filter: { species: '', city: '', gender: '', care: '', neutered: '', vaccinated: '', size: '', window: '' }, q: '', favOnly: false, compare: [], detail: null, detailOrg: null, match: null, profile: null, profileLoaded: false, myapps: [], leads: [], articles: [], sciCat: '', sciQ: '', article: null, orgapps: [], reviews: [], stats: null, home: { ...DEFAULT_HOME }, adminArticles: [], editingArticleId: null, publishMedia: emptyPublishMedia(), collab: {}, collabLoading: {}, followups: [], collabDirty: false, role: 'none', nickname: '', toast: null, counts: null, uid: null, avatar: 0, accounts: [], amenu: false, nopen: false, notifs: [], unread: 0, routeLoaded: {}, moreOpen: false, routeBlocked: false, guardPortal: '' };
const FLOW = { submitted: 'first_passed', first_passed: 'interview', interview: 'home_check', home_check: 'signing', signing: 'adopted', adopted: 'followup', followup: 'archived' };
const FAV_KEY = 'gj_favs';
const FAV_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.7-9.3-9C1.4 8.3 3.2 5 6.4 5c2 0 3.4 1.1 4.1 2.3h3c.7-1.2 2.1-2.3 4.1-2.3 3.2 0 5 3.3 3.7 6.5-1.8 4.3-9.3 9-9.3 9z"/></svg>';
const getFavs = () => { try { return JSON.parse(localStorage.getItem(FAV_KEY) || '[]'); } catch { return []; } };
const isFav = id => getFavs().includes(id);
function toggleFav(id) { const f = getFavs(); const i = f.indexOf(id); let added; if (i >= 0) { f.splice(i, 1); added = false; } else { f.push(id); added = true; } localStorage.setItem(FAV_KEY, JSON.stringify(f)); return added; }
const favBtn = (id, big = false) => big
  ? `<button class="favtoggle ${isFav(id) ? 'on' : ''}" data-fav="${id}">${FAV_SVG}<span>${isFav(id) ? '已收藏' : '收藏'}</span></button>`
  : `<span class="favbtn ${isFav(id) ? 'on' : ''}" data-fav="${id}" role="button" aria-label="收藏">${FAV_SVG}</span>`;
const CMP_KEY = 'gj_compare';
const getCompare = () => { try { return JSON.parse(localStorage.getItem(CMP_KEY) || '[]').slice(0, 3); } catch { return []; } };
const setCompare = ids => { S.compare = ids.slice(0, 3); localStorage.setItem(CMP_KEY, JSON.stringify(S.compare)); };
const toggleCompare = id => {
  const ids = getCompare(); const i = ids.indexOf(id);
  if (i >= 0) { ids.splice(i, 1); setCompare(ids); return false; }
  if (ids.length >= 3) { toast('最多同时对比 3 只', 'err', '可先移除一只再加入'); return null; }
  ids.push(id); setCompare(ids); return true;
};
S.compare = getCompare();
const isNeutered = a => a.neutered != null ? !!a.neutered : /已绝育/.test(a.health || '');
const isVaccinated = a => a.vaccinated != null ? !!a.vaccinated : /已免疫/.test(a.health || '');
const needWindow = a => a.species === '猫' || /封窗|坠楼/.test(`${a.health || ''}${a.descr || ''}`);
function animalSize(a) {
  if (a.size) return a.size;
  if (a.species === '猫') return '小型';
  const t = `${a.breed || ''}${a.descr || ''}`;
  if (/肩高超限|体型虽大|大型|拉布拉多|金毛|阿拉斯加|哈士奇|牧羊犬/.test(t)) return '中大型';
  if (/梗犬|泰迪|柯基|比熊|博美|吉娃娃|小型/.test(t)) return '小型';
  return '中型';
}
const YESNO = v => v ? '是' : '否';
function visibleAnimals() {
  const f = S.filter;
  let list = S.favOnly ? S.all.filter(a => isFav(a.id)) : S.animals;
  return list.filter(a => {
    if (f.gender && a.gender !== f.gender) return false;
    if (f.care && a.care_level !== f.care) return false;
    if (f.neutered === '1' && !isNeutered(a)) return false;
    if (f.neutered === '0' && isNeutered(a)) return false;
    if (f.vaccinated === '1' && !isVaccinated(a)) return false;
    if (f.vaccinated === '0' && isVaccinated(a)) return false;
    if (f.size && animalSize(a) !== f.size) return false;
    if (f.window === 'need' && !needWindow(a)) return false;
    if (f.window === 'free' && needWindow(a)) return false;
    return true;
  });
}
const activeFilterCount = () => Object.values(S.filter).filter(Boolean).length + (S.favOnly ? 1 : 0) + (S.q ? 1 : 0);
const FILTER_KEYS = ['species', 'city', 'gender', 'care', 'neutered', 'vaccinated', 'size', 'window'];
const SSEARCH_KEY = 'gj_saved_searches';
const currentSearch = () => ({ q: S.q, favOnly: S.favOnly, filter: { ...S.filter } });
function applySearchState(s = {}) {
  S.q = s.q || '';
  S.favOnly = !!s.favOnly;
  S.filter = Object.fromEntries(FILTER_KEYS.map(k => [k, s.filter?.[k] || '']));
}
function writeAnimalQuery() {
  if (S.route !== 'animals') return;
  const p = new URLSearchParams();
  if (S.q) p.set('q', S.q);
  if (S.favOnly) p.set('fav', '1');
  FILTER_KEYS.forEach(k => { if (S.filter[k]) p.set(k, S.filter[k]); });
  const qs = p.toString();
  const hash = '#/animals' + (qs ? '?' + qs : '');
  if (location.hash !== hash) history.replaceState(null, '', hash);
}
function applyAnimalQuery(qs = '') {
  const p = new URLSearchParams(qs);
  applySearchState({ q: p.get('q') || '', favOnly: p.get('fav') === '1', filter: Object.fromEntries(FILTER_KEYS.map(k => [k, p.get(k) || ''])) });
}
const getSavedSearches = () => { try { return JSON.parse(localStorage.getItem(SSEARCH_KEY) || '[]').slice(0, 8); } catch { return []; } };
const setSavedSearches = list => localStorage.setItem(SSEARCH_KEY, JSON.stringify(list.slice(0, 8)));
function searchLabel(s) {
  const f = s.filter || {};
  const map = [f.species, f.city, f.gender, f.care && `${f.care}难度`, f.neutered === '1' ? '已绝育' : f.neutered === '0' ? '待绝育' : '', f.vaccinated === '1' ? '已免疫' : f.vaccinated === '0' ? '待免疫' : '', f.size, f.window === 'need' ? '建议封窗' : f.window === 'free' ? '无强制封窗' : '', s.favOnly ? '收藏' : '', s.q].filter(Boolean);
  return map.join(' · ') || '全部动物';
}
function saveCurrentSearch() {
  if (!activeFilterCount()) return toast('先设置筛选条件', 'err', '保存后可一键恢复常用搜索');
  const list = getSavedSearches();
  const item = { id: Date.now(), label: searchLabel(currentSearch()), state: currentSearch() };
  if (list.some(x => x.label === item.label)) return toast('该筛选组合已保存');
  setSavedSearches([item, ...list]); toast('搜索条件已保存在本机'); render();
}
function applySavedSearch(id) {
  const item = getSavedSearches().find(x => x.id === id); if (!item) return;
  applySearchState(item.state);
  const ready = S.all.length ? Promise.resolve(deriveAnimalList()) : loadAnimals();
  ready.then(() => { render(); writeAnimalQuery(); });
}
function removeSavedSearch(id) { setSavedSearches(getSavedSearches().filter(x => x.id !== id)); render(); }
const STATUS_NAME = { submitted: '已提交', first_passed: '初审通过', interview: '面谈', home_check: '家访', signing: '签约', adopted: '已领养', followup: '回访', archived: '归档', rejected: '已驳回', withdrawn: '已撤回', pending: '待审核', approved: '已通过', claimed: '已认领', processing: '处理中', resolved: '已解决', closed: '已关闭', available: '待领养', reserved: '已预订', off: '暂不开放' };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const tags = a => { try { return JSON.parse(a.tags || '[]'); } catch { return []; } };
const staticUrl = p => API_MODE
  ? assetUrl(p)
  : (/^(https?:|data:|blob:|\/)/.test(p) ? p : 'assets/' + p);
const ph = p => !p ? '' : staticUrl(p);
let toastBox = null;
const EMO = p => staticUrl('emoji/' + p + '.svg');
const PAW = '<img class="paw" src="' + EMO('paw-prints') + '" alt="">';
const HEART = '<img class="paw" src="' + EMO('red-heart') + '" alt="">';
const CUR_PAW = '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="#2F9E6E" stroke="#F6F2EA" stroke-width="1.5"><ellipse cx="6.4" cy="8" rx="2.5" ry="3.2"/><ellipse cx="12" cy="6.2" rx="2.5" ry="3.2"/><ellipse cx="17.6" cy="8" rx="2.5" ry="3.2"/><path d="M12 11c-3.8 0-6.9 2.8-6.9 5.7 0 1.9 1.5 3.2 3.4 3.2 1.2 0 2.3-.5 3.5-.5s2.3.5 3.5.5c1.9 0 3.4-1.3 3.4-3.2C18.9 13.8 15.8 11 12 11z"/></g><circle cx="9.6" cy="14.6" r="1.2" fill="rgba(255,255,255,.5)"/></svg>';
const CUR_HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.7-9.3-9C1.4 8.3 3.2 5 6.4 5c2 0 3.4 1.1 4.1 2.3h3c.7-1.2 2.1-2.3 4.1-2.3 3.2 0 5 3.3 3.7 6.5-1.8 4.3-9.3 9-9.3 9z"/></svg>';
function toast(m, k = 'ok', desc) {
  if (!toastBox) { toastBox = document.createElement('div'); toastBox.id = 'toasts'; document.body.appendChild(toastBox); }
  const el = document.createElement('div'); el.className = 'tst ' + k;
  el.innerHTML = `<span class="ti">${k === 'err' ? ic('x', 12) : ic('check', 12)}</span><div><b>${esc(m)}</b>${desc ? `<p>${esc(desc)}</p>` : ''}</div><i class="tp"></i>`;
  toastBox.appendChild(el); while (toastBox.children.length > 3) toastBox.firstChild.remove();
  setTimeout(() => { el.style.transition = '.3s'; el.style.opacity = '0'; el.style.transform = 'translateY(8px)'; setTimeout(() => el.remove(), 320); }, 4000);
}
/* 图标 / 标识 / 空态 / FAQ（线性 SVG，替代 emoji） */
function ic(n, s = 16) { if (n === 'paw') return '<img src="' + EMO('paw-prints') + '" width="' + s + '" height="' + s + '" alt="">'; const p = { search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', paw: '<circle cx="7" cy="8" r="2.2"/><circle cx="12" cy="6" r="2.2"/><circle cx="17" cy="8" r="2.2"/><path d="M12 12c-3 0-5.5 2.4-5.5 5 0 1.6 1.2 2.6 2.7 2.6 1 0 1.8-.4 2.8-.4s1.8.4 2.8.4c1.5 0 2.7-1 2.7-2.6 0-2.6-2.5-5-5.5-5z"/>', arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>', check: '<path d="m5 12 5 5 9-10"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', doc: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/>', heart: '<path d="M12 20s-7-4.6-9-9c-1.2-2.8.6-6 3.8-6 2 0 3.4 1.2 4.2 2.6C11.8 6.2 13.2 5 15.2 5c3.2 0 5 3.2 3.8 6-2 4.4-9 9-9 9z"/>', moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/>', sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2m-3.5-6.5-1.4 1.4M6.9 17.1l-1.4 1.4m0-13 1.4 1.4m10.2 10.2 1.4 1.4"/>', bell: '<path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>', home: '<path d="m3 11 9-7 9 7"/><path d="M5.5 10v10h13V10"/><path d="M9.5 20v-6h5v6"/>', grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/>', user: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/>', brief: '<rect x="4" y="7" width="16" height="13" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M4 12.5h16"/>', chart: '<path d="M4 20V4"/><path d="M4 20h16"/><path d="M8 16v-4M12.5 16V8M17 16v-6"/>', dots: '<circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/>' }[n] || ''; return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`; }
const LOGO = `<img class="logo-mark" src="${staticUrl('logo.png')}" width="34" height="34" alt="归家 logo">`;
const emptyState = (t, d, btn) => `<div class="emptyx"><svg width="72" height="52" viewBox="0 0 72 52" fill="none" stroke="#7A857C" stroke-width="1.6" stroke-linecap="round"><path d="M10 40c0-14 11-24 26-24s26 10 26 24"/><path d="M10 40h52"/><path d="M22 16l-3-8 8 3M50 16l3-8-8 3"/><path d="M28 32h.01M44 32h.01"/><path d="M32 38c1.5 1.4 6.5 1.4 8 0"/><path d="M6 46h60"/></svg><b>${t}</b><span>${d || ''}</span>${btn || ''}</div>`;
const FAQ = [['领养需要满足什么硬性条件？', '成年、有稳定住所与收入；租房需房东书面许可；养猫需封窗；家人同意且无严重过敏。平台会在初审与家访逐项核对。'], ['为什么匹配分数高仍可能被拒？', '分数只是排序参考，机构面谈与家访拥有一票否决权；在途申请、跨城安置条件不足等都会导致驳回。'], ['领养后还要接受回访吗？', '要。签约后进入回访期，机构按约定上门或视频回访；虐待、遗弃、转卖将追责并列入黑名单。'], ['可以只助养不领养吗？', '可以。助养承担部分口粮与医疗，动物仍由机构照护；助养期满可优先转为领养。']];
const faq = () => `<div class="faq">${FAQ.map(f => `<details><summary>${f[0]}</summary><div class="fa">${f[1]}</div></details>`).join('')}</div>`;
/* 平台公益资讯 / 公告（平台自身运营信息） */
const NEWS = [
  { pin: 1, date: '2026-12-15', title: '平台上线公告：领养流程与审核说明', sum: '机构资质、求助线索、动物信息一律先审后发；领养经初审、面谈、家访、签约、回访五阶段闭环。', href: '#/science' },
  { pin: 0, date: '2026-12-13', title: '审核时效承诺：线索与申请 48 小时内初审', sum: '求助线索与领养申请提交后，机构须在 48 小时内完成初审并反馈；超时由管理员督办。', href: '#/leads' },
  { pin: 0, date: '2026-12-10', title: '冬季流浪猫救助指南：保温窝与介入判断', sum: '如何为流浪猫搭建保温窝、何时需要人为介入、TNR 与领养的区别，详见科普库专题。', href: '#/science' },
];
const newsList = () => {
  const dynamic = (S.articles || []).slice(0, 4).map(a => ({
    pin: a.top,
    title: a.title,
    sum: a.summary || a.body || a.content || '',
    meta: `${a.category || '平台资讯'} · 约${a.read_min || 5}分钟`,
    href: `#/article/${a.id}`
  }));
  const items = dynamic.length ? dynamic : NEWS.map(n => ({ ...n, meta: n.date }));
  return `<div class="news">${items.map(n => `<a class="nitem reveal" href="${n.href}">${n.pin ? '<span class="pin">置顶</span>' : ''}<div class="nb"><b>${esc(n.title)}</b><p>${esc(n.sum)}</p><span class="nd">${esc(n.meta || '')}</span></div>${ic('arrow', 14)}</a>`).join('')}</div>`;
};
function vNews() { return `<div class="phead"><span class="idx">NEWS / 公益资讯</span><h1>平台公告与救助资讯</h1><p>平台运营公告、审核时效承诺与季节性救助指南。科普长文见科普知识库。</p></div>${newsList()}<section class="sec"><div class="sechead"><div><span class="idx">LINK</span><h2>科普知识库</h2></div><a class="btn ghost sm" href="#/science">进入科普库</a></div><div class="sci">${S.articles.slice(0, 3).map(scard).join('')}</div></section>`; }
/* Dialog / Command（Radix & shadcn 语义的 vanilla 移植） */
function closeDlg() { const o = document.getElementById('ovl'); if (o) o.remove(); }
function openDlg(html) { closeDlg(); const o = document.createElement('div'); o.className = 'ovl'; o.id = 'ovl'; o.innerHTML = `<div class="dlg" role="dialog" aria-modal="true">${html}</div>`; o.addEventListener('pointerdown', e => { if (e.target === o) closeDlg(); }); document.body.appendChild(o); const f = o.querySelector('textarea,input,select,button'); if (f) f.focus(); return o; }
function openApplyDialog(a) {
  openDlg(`<h3>申请领养 · ${esc(a.name)}</h3><div class="dsub">${esc(a.species)} · ${esc(a.breed)} · ${esc(a.city)}</div>
  <label>领养理由<textarea id="dReason">希望领养</textarea></label>
  <label class="ck"><input type="checkbox" class="sw" id="dAgree" checked>我承诺科学喂养、不离不弃、接受回访</label>
  <div class="drow"><button class="btn ghost" id="dCancel">取消</button><button class="btn" id="dOk">提交申请</button></div>`);
  $('dCancel').onclick = closeDlg;
  $('dOk').onclick = () => { if (!$('dAgree').checked) return toast('需先勾选领养承诺', 'err'); const r = val('dReason'); closeDlg(); apply(a, r); };
}
function openLeadDialog() {
  openDlg(`<h3>上报求助线索</h3><div class="dsub">RESCUE LEAD · 先审后发</div>
  <label>分类<select id="lCat"><option>伤病</option><option>被困</option><option>流浪母幼</option><option>遗弃</option><option>其他</option></select></label>
  <label>紧急度<select id="lUrg"><option>一般</option><option>紧急</option><option>危急</option></select></label>
  <label>城市<input id="lCity" value="北京"></label>
  <label>地点<input id="lAddr" placeholder="尽量精确到小区/路口"></label>
  <label>说明<textarea id="lDesc" placeholder="动物状态、数量、是否可接近…"></textarea></label>
  <div class="drow"><button class="btn ghost" id="dCancel">取消</button><button class="btn" id="dOk">提交审核</button></div>`);
  $('dCancel').onclick = closeDlg;
  $('dOk').onclick = () => { const f = { category: val('lCat'), urgency: val('lUrg'), city: val('lCity'), address: val('lAddr'), descr: val('lDesc') }; if (!f.address) return toast('请填写地点', 'err'); closeDlg(); submitLead(f); };
}
function openReasonDialog(r) {
  openDlg(`<h3>驳回审核</h3><div class="dsub">REVIEW #${r.id} · 驳回必须填写原因</div>
  <label>驳回原因<textarea id="dReason" placeholder="例如：照片不清晰 / 信息不全 / 不符合领养条件"></textarea></label>
  <div class="drow"><button class="btn ghost" id="dCancel">取消</button><button class="btn" id="dOk">确认驳回</button></div>`);
  $('dCancel').onclick = closeDlg;
  $('dOk').onclick = () => { const reason = val('dReason'); if (!reason) return toast('驳回必须填写原因', 'err'); closeDlg(); decide(r, false, reason); };
}
function openCompare() {
  const animals = getCompare().map(id => S.all.find(a => a.id === id)).filter(Boolean);
  if (animals.length < 2) return toast('至少选择 2 只动物', 'err', '在卡片底部点「对比」加入，最多 3 只');
  const rows = [
    ['品种', a => `${a.species} · ${a.breed || '—'}`],
    ['年龄 / 性别', a => `${a.age || '—'} · ${a.gender || '—'}`],
    ['所在城市', a => a.city || '—'],
    ['估算体型', a => `${animalSize(a)}（按品种/描述估算）`],
    ['照护难度', a => `${a.care_level || '—'}难度`],
    ['预估月开销', a => a.monthly_cost ? `${a.monthly_cost} 元` : '—'],
    ['绝育', a => YESNO(isNeutered(a))],
    ['免疫', a => YESNO(isVaccinated(a))],
    ['封窗要求', a => needWindow(a) ? '建议封窗 / 封闭阳台' : '无强制封窗提示'],
    ['性格标签', a => tags(a).join('、') || '—'],
    ['健康状况', a => a.health || '—'],
    ['救助故事', a => a.descr || '—']
  ];
  const html = `<div class="cmpwrap"><div class="cmphead"><div><span class="idx">COMPARE</span><h3>动物对比</h3></div><button class="xbtn" id="cmpClose" aria-label="关闭">${ic('x', 16)}</button></div>
  <div class="cmpscroll"><table class="cmptable"><thead><tr><th></th>${animals.map(a => `<th><div class="cmpanimal">${a.photo ? `<img src="${ph(a.photo)}" alt="${esc(a.name)}">` : `<span class="athumb">${PAW}</span>`}<b>${esc(a.name)}</b><span>${esc(a.breed || a.species)}</span><button class="btn sm" data-cmpapply="${a.id}">申请领养</button></div></th>`).join('')}</tr></thead>
  <tbody>${rows.map(([label, fn]) => { const vals = animals.map(fn); const diff = new Set(vals).size > 1; return `<tr class="${diff ? 'diff' : ''}"><th>${label}${diff ? '<i>有差异</i>' : ''}</th>${vals.map(v => `<td>${esc(v)}</td>`).join('')}</tr>`; }).join('')}</tbody></table></div>
  <p class="cmpnote">体型为依据品种与救助描述的估算值；绝育、免疫与健康信息来自救助机构档案。</p></div>`;
  const o = openDlg(html);
  o.querySelector('#cmpClose').onclick = closeDlg;
  o.querySelectorAll('[data-cmpapply]').forEach(b => b.onclick = () => { const a = animals.find(x => x.id === +b.dataset.cmpapply); closeDlg(); if (needLogin()) return; openApplyDialog(a); });
}
let cmdSel = 0, cmdItems = [];
function closeCmd() { const o = document.getElementById('cmdovl'); if (o) o.remove(); }
function openCmd() {
  closeCmd(); const o = document.createElement('div'); o.className = 'ovl'; o.id = 'cmdovl';
  o.innerHTML = `<div class="cmd" role="dialog" aria-modal="true"><div class="cin">${ic('search', 16)}<input id="cmdq" placeholder="搜索动物 / 科普 / 页面…"><span class="ck2">ESC</span></div><div class="clist" id="cmdlist"></div><div class="cfoot"><span>↑↓ 选择</span><span>↵ 打开</span><span>ESC 关闭</span></div></div>`;
  o.addEventListener('pointerdown', e => { if (e.target === o) closeCmd(); }); document.body.appendChild(o);
  const q = o.querySelector('#cmdq');
  q.addEventListener('input', () => renderCmd(q.value));
  q.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { cmdSel = Math.min(cmdSel + 1, cmdItems.length - 1); paintCmd(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { cmdSel = Math.max(cmdSel - 1, 0); paintCmd(); e.preventDefault(); }
    else if (e.key === 'Enter') { const it = cmdItems[cmdSel]; if (it) { closeCmd(); location.hash = it.href; } }
  });
  renderCmd(''); q.focus();
}
function renderCmd(q) {
  q = q.trim().toLowerCase();
  const animals = (S.all || []).filter(a => !q || (a.name + a.breed + a.species).toLowerCase().includes(q)).slice(0, 6).map(a => ({ g: '动物', t: a.name + ' · ' + a.breed, href: '#/animal/' + a.id, k: a.species }));
  const arts = (S.articles || []).filter(a => !q || (a.title + a.category).toLowerCase().includes(q)).slice(0, 5).map(a => ({ g: '科普', t: a.title, href: '#/article/' + a.id, k: a.category }));
  const pages = nav().filter(([k, t]) => !q || t.toLowerCase().includes(q)).map(([k, t]) => ({ g: '页面', t, href: '#/' + k, k: '跳转' }));
  cmdItems = [...animals, ...arts, ...pages]; cmdSel = 0; paintCmd();
}
function paintCmd() {
  const L = document.getElementById('cmdlist'); if (!L) return; let g = '';
  L.innerHTML = cmdItems.map((it, i) => { const h = it.g !== g ? `<div class="cg">${it.g}</div>` : ''; g = it.g; return h + `<div class="ci ${i === cmdSel ? 'sel' : ''}" data-i="${i}">${ic(it.g === '动物' ? 'paw' : it.g === '科普' ? 'doc' : 'arrow', 14)}<span>${esc(it.t)}</span><span class="ck2">${esc(it.k)}</span></div>`; }).join('') || '<div class="cg">无结果</div>';
  L.querySelectorAll('.ci').forEach(el => el.addEventListener('click', () => { const it = cmdItems[+el.dataset.i]; closeCmd(); location.hash = it.href; }));
}
addEventListener('keydown', e => {
  if (e.key === 'Escape') { closeDlg(); closeCmd(); }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openCmd(); }
});

/* ---------- 加载 ---------- */
async function loadCounts() {
  S.counts = await cached('counts', async () => {
    if (API_MODE) return api.get('/public/overview');
    const row = await one(`SELECT
      (SELECT COUNT(*) FROM animal) AS animals,
      (SELECT COUNT(*) FROM animal WHERE status="available") AS available,
      (SELECT COUNT(*) FROM rescue_lead) AS leads,
      (SELECT COUNT(*) FROM adoption_application) AS apps,
      (SELECT COUNT(*) FROM adoption_application WHERE status IN ("adopted","followup","archived")) AS adopted,
      (SELECT COUNT(*) FROM article) AS articles,
      (SELECT COUNT(*) FROM review_record WHERE status="pending") AS pending`);
    return {
      animals: row.animals, available: row.available, leads: row.leads, apps: row.apps,
      adopted: row.adopted, articles: row.articles, pending: row.pending
    };
  }, 15000);
}
function matchBaseAnimal(a) {
  const f = S.filter;
  if (a.status !== 'available') return false;
  if (f.species && a.species !== f.species) return false;
  if (f.city && a.city !== f.city) return false;
  if (S.q) {
    const q = S.q.trim().toLowerCase();
    if (q && !`${a.name || ''} ${a.breed || ''}`.toLowerCase().includes(q)) return false;
  }
  return true;
}
function deriveAnimalList() { S.animals = (S.all || []).filter(matchBaseAnimal); }
function normalizeAnimal(a) {
  if (!a) return a;
  let photos = [];
  try { photos = typeof a.photos === 'string' ? JSON.parse(a.photos || '[]') : (a.photos || []); } catch { photos = []; }
  if (!Array.isArray(photos)) photos = [];
  if (a.photo && !photos.includes(a.photo)) photos.unshift(a.photo);
  return {
    ...a,
    photos,
    video_url: a.video_url || '',
    tags: typeof a.tags === 'string' ? a.tags : JSON.stringify(a.tags || [])
  };
}
async function loadAnimals() {
  S.all = await cached('animals', async () => {
    if (API_MODE) {
      const rows = await api.get('/animals', { status: 'all' });
      return rows.map(normalizeAnimal);
    }
    return execute('SELECT * FROM animal ORDER BY id');
  }, 15000);
  deriveAnimalList();
}
async function loadProfile() {
  S.profileLoaded = false;
  if (!uid()) S.profile = null;
  else if (API_MODE) S.profile = await api.get('/profile');
  else S.profile = await one('SELECT * FROM adopter_profile WHERE user_id=?', [uid()]);
  S.profileLoaded = true;
}
async function loadOrganizations() {
  return cached('organizations', async () => {
    if (API_MODE) return api.get('/organizations');
    return execute('SELECT * FROM organization');
  }, 30000);
}
async function loadMatch() {
  await loadProfile();
  if (!S.profile) { S.match = { cold: true, items: [] }; return; }
  if (API_MODE) {
    const result = await api.get('/match');
    S.match = {
      cold: result.cold,
      items: (result.items || []).map(item => ({ ...item, animal: normalizeAnimal(item.animal) })),
    };
    return;
  }
  if (!S.all.length) await loadAnimals();
  const p = { ...S.profile, pref_tags: JSON.parse(S.profile.pref_tags || '[]') };['sealed_window', 'landlord_ok', 'family_agree', 'no_allergy', 'has_infant', 'cross_city_ok'].forEach(k => p[k] = !!p[k]);
  const [orgs, activeApplications] = await Promise.all([
    loadOrganizations(),
    uid() ? execute('SELECT animal_id FROM adoption_application WHERE user_id=? AND status NOT IN ("rejected","withdrawn","archived")', [uid()]) : []
  ]);
  const orgMap = new Map(orgs.map(o => [o.id, o]));
  const pendingAnimalIds = new Set(activeApplications.map(x => x.animal_id));
  const items = [];
  for (const a of S.all) {
    if (a.status !== 'available') continue;
    const org = orgMap.get(a.org_id) || {};
    const pend = pendingAnimalIds.has(a.id);
    const r = matchOne(p, { ...a, tags: tags(a) }, org, p.city === a.city ? 8 : 50, pend);
    if (r) { r.animal = { ...a, tags: tags(a) }; items.push(r); }
  }
  items.sort((x, y) => y.total - x.total); S.match = { cold: false, items };
}
async function loadMyApps() {
  if (!uid()) { S.myapps = []; return; }
  S.myapps = API_MODE
    ? await api.get('/applications/mine')
    : await execute('SELECT * FROM adoption_application WHERE user_id=? ORDER BY id DESC', [uid()]);
}
async function loadLeads() {
  S.leads = await cached('leads', async () => {
    if (API_MODE) return api.get('/leads');
    return execute('SELECT * FROM rescue_lead WHERE status IN ("approved","claimed","processing","resolved") ORDER BY CASE urgency WHEN "危急" THEN 0 WHEN "紧急" THEN 1 ELSE 2 END, id DESC');
  }, 10000);
}
async function loadArticles() {
  S.articles = await cached('articles', async () => {
    if (API_MODE) return api.get('/articles');
    return execute('SELECT * FROM article WHERE status="published" ORDER BY top DESC, id');
  }, 30000);
}
async function loadSiteContent() {
  if (!API_MODE) { S.home = { ...DEFAULT_HOME }; return; }
  try { S.home = { ...DEFAULT_HOME, ...(await api.get('/site-content')) }; }
  catch { S.home = { ...DEFAULT_HOME }; }
}
async function loadAdminArticles() {
  if (!API_MODE) { S.adminArticles = S.articles; return; }
  S.adminArticles = await api.get('/admin/articles');
}
async function loadOrgApps() {
  if (API_MODE) {
    const [apps, tasks] = await Promise.all([
      api.get('/applications'),
      api.get('/applications/followups/tasks').catch(() => []),
    ]);
    S.orgapps = apps;
    S.followups = Array.isArray(tasks) ? tasks : [];
    return;
  }
  if (!S.all.length) await loadAnimals();
  const [apps, users, profiles] = await Promise.all([
    execute('SELECT * FROM adoption_application ORDER BY id DESC'),
    execute('SELECT user_id,nickname,avatar FROM app_user'),
    execute('SELECT * FROM adopter_profile')
  ]);
  const animalMap = new Map(S.all.map(a => [a.id, a]));
  const userMap = new Map(users.map(u => [u.user_id, u]));
  const profileMap = new Map(profiles.map(p => [p.user_id, p]));
  for (const ap of apps) {
    ap.animal = animalMap.get(ap.animal_id) || { id: ap.animal_id };
    ap.applicant = userMap.get(ap.user_id) || { nickname: ap.user_id, avatar: 0 };
    ap.profile = profileMap.get(ap.user_id) || null;
  }
  S.orgapps = apps;
}
async function loadReviews() {
  S.reviews = API_MODE
    ? await api.get('/reviews')
    : await execute('SELECT * FROM review_record WHERE status="pending" ORDER BY id');
}
async function loadStats() {
  if (API_MODE) {
    const stats = await api.get('/stats/overview');
    S.counts = { ...S.counts, ...stats };
    S.stats = {
      byStatus: stats.byStatus,
      bySpecies: stats.bySpecies,
      byCare: stats.byCare,
    };
    return;
  }
  await loadCounts();
  const [byStatus, bySpecies, byCare] = await Promise.all([
    execute('SELECT status, COUNT(*) c FROM adoption_application GROUP BY status'),
    execute('SELECT species, COUNT(*) c FROM animal GROUP BY species'),
    execute('SELECT care_level, COUNT(*) c FROM animal GROUP BY care_level')
  ]);
  S.stats = { byStatus, bySpecies, byCare };
}
/* ---------- 账号体系：显式登录 / 注册 / 切换 / 退出，默认不登录 ---------- */
const ACC_KEY = 'gj_accounts', CUR_KEY = 'gj_current', GUEST_KEY = 'gj_guest';
const ROLE_NAME = { citizen: '市民', org: '机构', admin: '管理员', guest: '访客', none: '未登录' };
const getAccounts = () => { try { return JSON.parse(localStorage.getItem(ACC_KEY) || '[]'); } catch (e) { return []; } };
const setAccounts = a => localStorage.setItem(ACC_KEY, JSON.stringify(a));
const uid = () => S.uid;
const FACE_FILES = ['cat-face', 'dog-face', 'rabbit-face', 'bear-face'];
const faceSVG = (i, s = 30) => `<img src="${EMO(FACE_FILES[(+i || 0) % 4])}" width="${s}" height="${s}" alt="">`;
async function apiDevLogin(id, meta = {}) {
  const data = await api.post('/auth/dev-token', {
    user_id: id,
    nickname: meta.nickname,
    role: meta.role === 'org' || meta.role === 'admin' ? meta.role : 'citizen',
    avatar: Number(meta.avatar || 0),
  });
  setToken(data.access_token);
  return data.user;
}
function applyCurrentUser(u) {
  S.uid = u.user_id;
  S.role = u.role;
  S.nickname = u.nickname;
  S.avatar = u.avatar || 0;
}
async function loadAccount() {
  S.accounts = getAccounts();
  S.notifs = []; S.unread = 0; S.myapps = []; S.profile = null; S.profileLoaded = false;
  S.orgapps = []; S.reviews = []; S.match = null; S.routeLoaded = {};
  const cur = localStorage.getItem(CUR_KEY);
  if (cur) {
    try {
      if (API_MODE) {
        const local = S.accounts.find(a => a.user_id === cur) || {};
        const u = await apiDevLogin(cur, local);
        applyCurrentUser(u);
        return;
      }
      const u = await one('SELECT * FROM app_user WHERE user_id=?', [cur]);
      if (u) { applyCurrentUser(u); return; }
    } catch (err) {
      clearToken();
      localStorage.removeItem(CUR_KEY);
    }
  }
  S.uid = null; S.avatar = 0;
  S.role = localStorage.getItem(GUEST_KEY) === '1' ? 'guest' : 'none';
  S.nickname = S.role === 'guest' ? '访客' : '';
}
function needLogin() { if (S.uid) return false; openLogin(); toast('请先登录或注册', 'err'); return true; }
async function doLogin(id) {
  localStorage.setItem(CUR_KEY, id); localStorage.removeItem(GUEST_KEY);
  S.amenu = false; S.viewRole = null;
  if (API_MODE) {
    try {
      const meta = getAccounts().find(a => a.user_id === id) || {};
      applyCurrentUser(await apiDevLogin(id, meta));
    } catch (err) {
      toast(err.message || '登录失败', 'err');
      return;
    }
  } else {
    await loadAccount();
  }
  closeDlg(); toast('欢迎回来，' + S.nickname); go(S.route);
}
const portOkFor = (role, r) => r === 'citizen' ? true : r === 'org' ? ['org', 'admin'].includes(role) : role === 'admin';
const portOk = r => portOkFor(S.role, r);
function routeAccess(r) {
  if (['organimal', 'orgapps', 'stats'].includes(r)) {
    return portOkFor(S.role, 'org') ? { ok: true } : { ok: false, portal: 'org' };
  }
  if (['review', 'cms'].includes(r)) {
    return portOkFor(S.role, 'admin') ? { ok: true } : { ok: false, portal: 'admin' };
  }
  if (['match', 'profile', 'myapps'].includes(r) && !S.uid) {
    return { ok: false, login: true };
  }
  return { ok: true };
}
function openPortDialog(r) {
  const need = { org: '机构', admin: '管理员' }[r];
  const match = S.accounts.filter(a => portOkFor(a.role, r));
  const o = openDlg(`<h3>需要${need}账号</h3><div class="dsub">当前账号：${esc(S.nickname)}（${ROLE_NAME[S.role] || '市民'}）· ${{ org: '机构工作台', admin: '管理后台' }[r]}仅限${need}身份进入</div>
  ${match.length ? `<label>切换到有权限的账号</label>${match.map(a => `<button class="accrow big" data-pacc="${esc(a.user_id)}">${faceSVG(a.avatar, 26)}<span>${esc(a.nickname)}<em>${ROLE_NAME[a.role] || '市民'}</em></span></button>`).join('')}` : '<div class="lhint">本机暂无具备该身份的账号，可注册一个。</div>'}
  <div class="drow"><button class="btn ghost" id="pCancel">取消</button><button class="btn" id="pReg">注册 / 登录${need}账号</button></div>`);
  o.querySelector('#pCancel').onclick = closeDlg;
  o.querySelectorAll('[data-pacc]').forEach(b => b.onclick = async () => { await doLogin(b.dataset.pacc); S.viewRole = r; render(); });
  o.querySelector('#pReg').onclick = () => { openLogin('reg'); const sel = document.getElementById('rRole'); if (sel && r === 'org') { sel.value = 'org'; if (sel.onchange) sel.onchange(); } };
}
async function doLogout() {
  localStorage.removeItem(CUR_KEY); localStorage.removeItem(GUEST_KEY);
  if (API_MODE) clearToken();
  S.amenu = false; await loadAccount(); render(); openLogin(); toast('已退出登录');
}
async function importOwner() {
  const id = session.user.user_id; const nick = session.user.display_name || session.user.username || '所有者';
  const u = await one('SELECT * FROM app_user WHERE user_id=?', [id]);
  if (u) await execute('UPDATE app_user SET role="admin" WHERE user_id=?', [id]);
  else await execute('INSERT INTO app_user(user_id,role,nickname,avatar) VALUES(?,?,?,0)', [id, 'admin', nick]);
  const accs = getAccounts().filter(a => a.user_id !== id); accs.unshift({ user_id: id, nickname: nick, role: 'admin', avatar: 0 }); setAccounts(accs);
  await doLogin(id); confetti();
}
function openLogin(tab = 'login') {
  const savedAccs = getAccounts();
  const demoAccs = API_MODE ? [
    { user_id: 'demo-citizen', nickname: '演示市民', role: 'citizen', avatar: 0 },
    { user_id: 'demo-org', nickname: '演示救助站', role: 'org', avatar: 1 },
    { user_id: 'demo-admin', nickname: '演示管理员', role: 'admin', avatar: 2 },
  ].filter(demo => !savedAccs.some(a => a.user_id === demo.user_id)) : [];
  const accs = [...savedAccs, ...demoAccs];
  const list = accs.length ? accs.map(a => `<button class="accrow big" data-lacc="${esc(a.user_id)}">${faceSVG(a.avatar, 26)}<span>${esc(a.nickname)}<em>${ROLE_NAME[a.role] || '市民'}${String(a.user_id).startsWith('demo-') ? ' · 本地演示' : ''}</em></span></button>`).join('') : '<div class="lhint">本机暂无已保存账号，注册一个开始吧。</div>';
  const reg = `<label>昵称<input id="rNick" maxlength="12" placeholder="2-12 个字符"></label>
   <label>身份<select id="rRole"><option value="citizen">市民（领养 / 上报）</option><option value="org">机构（发布动物，需审核）</option></select></label>
   <div id="rOrgBox" style="display:none"><label>机构名称<input id="rOrgName" placeholder="如：西安爱心救助站"></label><label>城市<input id="rOrgCity" value="西安"></label></div>
   <label>选一个卡通头像</label><div class="faces">${[0, 1, 2, 3].map(i => `<button class="facepick ${i === 0 ? 'on' : ''}" data-face="${i}">${faceSVG(i, 34)}</button>`).join('')}</div>
   <div class="drow"><button class="btn ghost" id="lBack">返回登录</button><button class="btn" id="lReg">注册并登录</button></div>`;
  const o = openDlg(`<div class="loginbox">
   <div class="loginmascot"><span class="lm"><img src="${EMO('cat')}" width="72" height="72" alt=""></span><span class="lm d2"><img src="${EMO('dog')}" width="72" height="72" alt=""></span></div>
   <div class="loginhi"><img src="${EMO('sparkles')}" width="16" height="16" alt="">嗨，我是归归！领养代替购买，从登录开始。</div>
   <img class="login-logo" src="${staticUrl('logo.png')}" width="60" height="60" alt="">
   <h3>欢迎来到归家</h3><div class="dsub">领养代替购买 · 登录后可申请 / 上报 / 管理</div>
   <div class="ltabs"><button class="ltab ${tab !== 'reg' ? 'on' : ''}" data-ltab="login">登录</button><button class="ltab ${tab === 'reg' ? 'on' : ''}" data-ltab="reg">注册</button></div>
   <div class="lbody">${tab === 'reg' ? reg : list}</div>
   ${tab === 'reg' ? '' : `<div class="drow"><button class="btn ghost" id="lGuest">先逛逛（不登录）</button>${session.is_app_owner && !accs.some(a => a.user_id === session.user.user_id) ? '<button class="btn ghost" id="lOwner">导入所有者账号</button>' : ''}</div>`}
  </div>`);
  if (tab === 'reg') { const nk = o.querySelector('#rNick'); if (nk) nk.focus(); o.addEventListener('keydown', e => { if (e.key === 'Enter') { const b = o.querySelector('#lReg'); if (b) b.click(); } }); }
  o.querySelectorAll('[data-ltab]').forEach(b => b.onclick = () => openLogin(b.dataset.ltab));
  o.querySelectorAll('[data-lacc]').forEach(b => b.onclick = () => doLogin(b.dataset.lacc));
  const g = o.querySelector('#lGuest'); if (g) g.onclick = async () => { localStorage.setItem(GUEST_KEY, '1'); localStorage.removeItem(CUR_KEY); await loadAccount(); closeDlg(); toast('以访客身份浏览，申请 / 上报需登录'); go(S.route); };
  const ow = o.querySelector('#lOwner'); if (ow) ow.onclick = importOwner;
  const bk = o.querySelector('#lBack'); if (bk) bk.onclick = () => openLogin('login');
  const rs = o.querySelector('#rRole'); if (rs) rs.onchange = () => { o.querySelector('#rOrgBox').style.display = rs.value === 'org' ? '' : 'none'; };
  let face = 0;
  o.querySelectorAll('[data-face]').forEach(b => b.onclick = () => { face = +b.dataset.face; o.querySelectorAll('.facepick').forEach(x => x.classList.toggle('on', x === b)); });
  const rg = o.querySelector('#lReg'); if (rg) rg.onclick = async () => {
    const nick = val('rNick').trim(); if (nick.length < 2) return toast('昵称至少 2 个字符', 'err');
    const role = rs.value;
    try {
      let id;
      if (API_MODE) {
        const result = await api.post('/auth/register', {
          nickname: nick,
          role,
          org_name: val('rOrgName').trim(),
          org_city: val('rOrgCity') || '西安',
          avatar: face,
        });
        id = result.user.user_id;
        setToken(result.access_token);
        applyCurrentUser(result.user);
      } else {
        id = 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        await execute('INSERT INTO app_user(user_id,role,nickname,avatar) VALUES(?,?,?,?)', [id, 'citizen', nick, face]);
        if (role === 'org') { const on = val('rOrgName').trim() || nick + '的救助站'; await execute('INSERT INTO organization(user_id,name,city,status) VALUES(?,?,?,?)', [id, on, val('rOrgCity') || '西安', 'pending']); const oid = (await one('SELECT MAX(id) m FROM organization')).m; await enqueue('org', oid); }
      }
      const accs2 = getAccounts().filter(a => a.user_id !== id);
      accs2.unshift({ user_id: id, nickname: nick, role: 'citizen', avatar: face, orgPending: role === 'org' });
      setAccounts(accs2);
      localStorage.setItem(CUR_KEY, id); localStorage.removeItem(GUEST_KEY);
      S.amenu = false; S.viewRole = null;
      closeDlg(); confetti(); go(S.route);
      toast(role === 'org' ? '注册成功，机构资质待审核' : '注册成功，欢迎加入');
    } catch (err) {
      toast(err.message || '注册失败', 'err');
    }
  };
  return o;
}
const notify = (u, e, b) => execute('INSERT INTO notification(user_id,event,biz_id) VALUES(?,?,?)', [u, e, b]);
const enqueue = (t, i) => execute('INSERT INTO review_record(target_type,target_id) VALUES(?,?)', [t, i]);
const NOTIF_META = {
  application_submitted: ['申请已提交', '机构将在 48 小时内完成初审', '#/myapps'],
  application_first_passed: ['初审通过', '请留意机构的面谈安排', '#/myapps'],
  application_interview: ['进入面谈环节', '保持电话畅通，确认面谈时间', '#/myapps'],
  application_home_check: ['进入家访环节', '请提前确认封窗、居住与同住人条件', '#/myapps'],
  application_signing: ['进入签约环节', '动物将为你保留，准备领养协议与材料', '#/myapps'],
  application_adopted: ['领养成功', '欢迎给它一个真正的家，记得按时回访', '#/myapps'],
  application_rejected: ['申请未通过', '可查看原因，完善资料后重新提交', '#/myapps'],
  application_record: ['申请有新的跟进记录', '机构更新了面谈、家访或回访信息', '#/myapps'],
  application_message: ['申请留言有新回复', '可在申请详情中继续沟通', '#/myapps'],
  agreement_signed: ['领养协议签署更新', '协议双方签署状态已更新', '#/myapps'],
  lead_claimed: ['求助线索已被认领', '救助机构会尽快联系你核实情况', '#/leads']
};
async function loadNotifs() {
  if (!uid()) { S.notifs = []; S.unread = 0; return; }
  S.notifs = await cached(`notifs:${uid()}`, async () => {
    if (API_MODE) return api.get('/notifications');
    return execute('SELECT * FROM notification WHERE user_id=? ORDER BY id DESC LIMIT 20', [uid()]);
  }, 5000);
  S.unread = S.notifs.filter(n => !n.read).length;
}
async function readNotif(n) {
  if (!n.read) {
    if (API_MODE) await api.post(`/notifications/${n.id}/read`);
    else await execute('UPDATE notification SET read=1 WHERE id=?', [n.id]);
    n.read = 1; S.unread = Math.max(0, S.unread - 1);
  }
  S.nopen = false;
  const href = NOTIF_META[n.event]?.[2];
  if (href) {
    if (location.hash === href) await go(href.slice(2).split('/')[0]);
    else location.hash = href;
  } else render();
}
async function readAllNotifs() {
  if (!uid() || !S.unread) return;
  if (API_MODE) await api.post('/notifications/read-all');
  else await execute('UPDATE notification SET read=1 WHERE user_id=? AND read=0', [uid()]);
  S.notifs.forEach(n => { n.read = 1; }); S.unread = 0; render(); toast('全部通知已读');
}

/* ---------- 动作 ---------- */
async function saveProfile(f) {
  if (needLogin()) return;
  try {
    if (API_MODE) await api.put('/profile', f);
    else await execute('INSERT OR REPLACE INTO adopter_profile(user_id,city,housing_type,sealed_window,landlord_ok,hours_per_day,monthly_budget,exp_years,family_agree,no_allergy,has_infant,cross_city_ok,preferred_species,pref_tags) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)', [uid(), f.city, f.housing_type, f.sealed_window, f.landlord_ok, f.hours_per_day, f.monthly_budget, f.exp_years, f.family_agree, f.no_allergy, f.has_infant, f.cross_city_ok, f.preferred_species, JSON.stringify(f.pref_tags)]);
    toast('档案已保存'); go('match');
  } catch (err) { toast(err.message || '档案保存失败', 'err'); }
}
async function apply(a, reason = '希望领养') {
  if (needLogin()) return;
  try {
    if (API_MODE) {
      await api.post('/applications', { animal_id: a.id, reason: reason || '希望领养' });
    } else {
      const u = uid();
      const an = await one('SELECT * FROM animal WHERE id=?', [a.id]);
      if (!an || an.status !== 'available') return toast('该动物不可申请', 'err');
      if (await one('SELECT id FROM adoption_application WHERE user_id=? AND animal_id=? AND status NOT IN ("rejected","withdrawn","archived")', [u, a.id])) return toast('存在在途申请', 'err');
      const profile = await one('SELECT * FROM adopter_profile WHERE user_id=?', [u]);
      if (!profile) return toast('请先完善领养人档案', 'err', '前往「我的档案」填写后再申请');
      const snapshot = JSON.stringify({ ...profile, pref_tags: (() => { try { return JSON.parse(profile.pref_tags || '[]'); } catch { return []; } })() });
      await execute('INSERT INTO adoption_application(user_id,animal_id,reason,profile_snapshot) VALUES(?,?,?,?)', [u, a.id, reason || '希望领养', snapshot]);
      const aid = (await one('SELECT MAX(id) m FROM adoption_application WHERE user_id=?', [u])).m;
      await notify(u, 'application_submitted', aid);
    }
    toast('申请已提交', 'ok', '机构将在初审后与你联系'); confetti(); go('myapps');
  } catch (err) {
    if (err.status === 400 && /档案/.test(err.message)) toast('请先完善领养人档案', 'err', '前往「我的档案」填写后再申请');
    else toast(err.message || '申请提交失败', 'err');
  }
}
async function trans(ap, act, reason = '') {
  if (!ap) return;
  try {
    if (API_MODE) {
      await api.post(`/applications/${ap.id}/transition`, act === 'reject'
        ? { action: 'reject', reason }
        : { action: 'approve' });
    } else if (act === 'reject') {
      if (!reason.trim()) return toast('驳回必须填写原因', 'err');
      await execute('UPDATE adoption_application SET status="rejected",reject_reason=? WHERE id=?', [reason.trim(), ap.id]);
      await execute('UPDATE animal SET status="available" WHERE id=?', [ap.animal_id]);
      await notify(ap.user_id, 'application_rejected', ap.id);
    } else {
      const n = FLOW[ap.status];
      if (!n) return toast('当前状态不可流转', 'err');
      await execute('UPDATE adoption_application SET status=? WHERE id=?', [n, ap.id]);
      if (n === 'signing') await execute('UPDATE animal SET status="reserved" WHERE id=?', [ap.animal_id]);
      if (n === 'adopted') await execute('UPDATE animal SET status="adopted" WHERE id=?', [ap.animal_id]);
      await notify(ap.user_id, 'application_' + n, ap.id);
    }
    toast(act === 'reject' ? '已驳回并通知申请人' : '申请状态已更新');
    await loadOrgApps();
    if (S.route === 'orgapps') render();
  } catch (err) { toast(err.message || '状态更新失败', 'err'); }
}
async function withdrawApp(id) {
  try {
    if (API_MODE) await api.post(`/applications/${id}/withdraw`);
    else await execute('UPDATE adoption_application SET status="withdrawn" WHERE id=? AND user_id=? AND status IN ("submitted","first_passed","interview","home_check")', [id, uid()]);
    toast('申请已撤回');
    await loadMyApps(); render();
  } catch (err) { toast(err.message || '撤回失败', 'err'); }
}
async function resubmitApp(id) {
  const ap = S.myapps.find(x => x.id === id);
  if (!ap || (ap.resubmit_count || 0) >= 3) return toast('重提次数已达上限', 'err');
  try {
    if (API_MODE) await api.post(`/applications/${id}/resubmit`);
    else {
      await execute('UPDATE adoption_application SET status="submitted",reject_reason="",resubmit_count=resubmit_count+1 WHERE id=? AND user_id=? AND status IN ("rejected","withdrawn")', [id, uid()]);
      await notify(uid(), 'application_submitted', id);
    }
    toast('已重新提交，等待机构初审');
    await loadMyApps(); render();
  } catch (err) { toast(err.message || '重新提交失败', 'err'); }
}
function openWithdrawDialog(ap) {
  openDlg(`<h3>撤回申请 #${ap.id}</h3><div class="dsub">撤回后机构将停止处理，之后可重新提交。</div><div class="drow"><button class="btn ghost" id="dCancel">再想想</button><button class="btn" id="dOk">确认撤回</button></div>`);
  $('dCancel').onclick = closeDlg;
  $('dOk').onclick = () => { closeDlg(); withdrawApp(ap.id); };
}

const RECORD_TYPE_OPTIONS = [
  ['interview', '面谈记录'], ['home_check', '家访记录'], ['signing', '签约记录'],
  ['followup', '回访记录'], ['general', '其他跟进']
];
async function refreshCollab(id) {
  if (!API_MODE) throw new Error('协同记录需要 FastAPI 后端模式');
  const data = await api.get(`/applications/${id}/collaboration`);
  S.collab[id] = data;
  return data;
}
function collabAgreementHTML(data, staff) {
  const a = data.agreement;
  if (!a) {
    return `<section class="collab-block"><h4>领养协议</h4><div class="collab-empty">申请推进到「签约」阶段后，系统会自动生成协议文本。</div></section>`;
  }
  return `<section class="collab-block agreement">
    <div class="collab-title"><h4>领养协议 ${a.status === 'signed' ? '<span class="st adopted">双方已签署</span>' : '<span class="st signing">待签署</span>'}</h4><span class="collab-title-actions"><span class="meta">${esc(a.template_version || 'v1')}</span><button class="btn ghost sm" type="button" data-collab-print>打印 / 另存 PDF</button></span></div>
    <pre class="agreement-text">${esc(a.content)}</pre>
    <div class="sign-grid">
      <div><b>领养人</b><span>${a.citizen_signature ? `${esc(a.citizen_signature)} · ${esc(a.citizen_signed_at || '')}` : '尚未签署'}</span></div>
      <div><b>机构确认</b><span>${a.org_signature ? `${esc(a.org_signature)} · ${esc(a.org_signed_at || '')}` : '尚未签署'}</span></div>
    </div>
    ${staff && !a.org_signed_at ? '<button class="btn sm" data-collab-sign="org">机构确认签署</button>' : ''}
    ${!staff && !a.citizen_signed_at ? '<button class="btn sm" data-collab-sign="citizen">我已阅读并签署协议</button>' : ''}
  </section>`;
}
function collabRecordsHTML(data, staff) {
  const records = data.records || [];
  return `<section class="collab-block">
    <h4>家访 / 回访记录</h4>
    <div class="record-list">${records.map(r => `<article>
      <div class="record-head"><b>${esc(r.type_name || '跟进记录')}</b>${r.result ? `<span class="tag">${esc(r.result)}</span>` : ''}<time>${esc(r.created_at || '')}</time></div>
      <p>${esc(r.content)}</p><span class="meta">记录人：${esc(r.staff_name || '机构')}</span>
    </article>`).join('') || '<div class="collab-empty">暂无面谈、家访或回访记录。</div>'}</div>
    ${staff ? `<form id="recordForm" class="record-form">
      <div class="cms-pair">
        <select id="recordType">${RECORD_TYPE_OPTIONS.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select>
        <input id="recordResult" maxlength="20" placeholder="结论，如：通过 / 待整改">
      </div>
      <textarea id="recordContent" maxlength="1000" placeholder="填写家访情况、回访结果或跟进说明"></textarea>
      <button class="btn sm" type="submit">添加跟进记录</button>
    </form>` : ''}
  </section>`;
}
function collabMessagesHTML(data) {
  const messages = data.messages || [];
  return `<section class="collab-block">
    <h4>申请留言</h4>
    <div class="msg-list">${messages.map(m => `<div class="msg ${m.sender_role === 'citizen' ? 'mine' : 'staff'}">
      <div class="msg-meta"><b>${esc(m.sender_name || m.sender_role)}</b><time>${esc(m.created_at || '')}</time></div>
      <p>${esc(m.content)}</p>
    </div>`).join('') || '<div class="collab-empty">暂无留言，可在此沟通面谈、家访和材料准备事项。</div>'}</div>
    <form id="messageForm" class="msg-form">
      <textarea id="messageContent" maxlength="1000" placeholder="输入留言，提交后对方会收到通知"></textarea>
      <button class="btn sm" type="submit">发送留言</button>
    </form>
  </section>`;
}
function collabHTML(id, staff) {
  const data = S.collab[id];
  if (!data) return '<div class="boot"><div class="spin"></div><p>正在加载协议与跟进记录…</p></div>';
  return `<div class="collab-grid">
    ${collabAgreementHTML(data, staff)}
    <div class="collab-side">${collabRecordsHTML(data, staff)}${collabMessagesHTML(data)}</div>
  </div>`;
}
function bindCollabActions(id, staff) {
  const root = document.getElementById('collabBody');
  if (!root) return;
  root.querySelectorAll('[data-collab-print]').forEach(b => {
    b.onclick = () => printAgreement(id);
  });
  root.querySelectorAll('[data-collab-sign]').forEach(b => {
    b.onclick = async () => {
      b.disabled = true;
      try {
        await api.post(`/applications/${id}/agreement/sign`, { signature: '' });
        await refreshCollab(id); paintCollab(id, staff); toast('签署状态已更新');
      } catch (err) { b.disabled = false; toast(err.message || '签署失败', 'err'); }
    };
  });
  const recordForm = root.querySelector('#recordForm');
  if (recordForm) recordForm.onsubmit = async e => {
    e.preventDefault();
    const content = val('recordContent').trim();
    if (!content) return toast('请填写记录内容', 'err');
    const btn = e.submitter || recordForm.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    try {
      const recordType = val('recordType');
      await api.post(`/applications/${id}/records`, {
        type: recordType, result: val('recordResult'), content
      });
      if (staff && recordType === 'followup') S.collabDirty = true;
      await refreshCollab(id); paintCollab(id, staff); toast('跟进记录已保存，回访计划已更新');
    } catch (err) {
      if (btn) btn.disabled = false;
      toast(err.message || '保存记录失败', 'err');
    }
  };
  const messageForm = root.querySelector('#messageForm');
  if (messageForm) messageForm.onsubmit = async e => {
    e.preventDefault();
    const content = val('messageContent').trim();
    if (!content) return toast('请输入留言内容', 'err');
    const btn = e.submitter || messageForm.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    try {
      await api.post(`/applications/${id}/messages`, { content });
      await refreshCollab(id); paintCollab(id, staff);
    } catch (err) {
      if (btn) btn.disabled = false;
      toast(err.message || '发送失败', 'err');
    }
  };
}
function paintCollab(id, staff) {
  const body = document.getElementById('collabBody');
  if (!body || body.dataset.appId !== String(id)) return;
  body.innerHTML = collabHTML(id, staff);
  bindCollabActions(id, staff);
}
function printAgreement(id) {
  const agreement = S.collab[id]?.agreement;
  if (!agreement) return toast('协议尚未生成', 'err');
  const win = window.open('', '_blank', 'width=900,height=1000');
  if (!win) return toast('浏览器拦截了打印窗口，请允许弹出窗口', 'err');
  const signedText = value => value ? esc(value) : '未签署';
  win.document.write(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>领养协议 #${id}</title>
  <style>
    *{box-sizing:border-box} body{margin:0;padding:42px;color:#1f2d27;font-family:"Microsoft YaHei","PingFang SC",sans-serif;line-height:1.9}
    h1{text-align:center;font-size:26px;margin:0 0 8px;letter-spacing:3px}.no{text-align:center;color:#667;font-size:13px;margin-bottom:28px}
    pre{white-space:pre-wrap;word-break:break-word;font-family:inherit;font-size:14px;margin:0 0 34px}
    .sign{display:grid;grid-template-columns:1fr 1fr;gap:34px;margin-top:42px;font-size:14px}
    .sign div{border-top:1px solid #333;padding-top:10px}.sign b{display:block;margin-bottom:8px}
    .tip{margin-top:34px;color:#778;font-size:12px;text-align:center}
    @media print{body{padding:24px} .tip{display:none}}
  </style></head><body>
  <h1>流浪动物领养协议</h1><div class="no">申请编号 #${id} · ${esc(agreement.template_version || 'v1')}</div>
  <pre>${esc(agreement.content)}</pre>
  <div class="sign">
    <div><b>领养人签署：${signedText(agreement.citizen_signature)}</b>${esc(agreement.citizen_signed_at || '')}</div>
    <div><b>机构签署：${signedText(agreement.org_signature)}</b>${esc(agreement.org_signed_at || '')}</div>
  </div>
  <div class="tip">在打印对话框中选择“另存为 PDF”即可导出。</div>
  <script>window.onload=function(){setTimeout(function(){window.focus();window.print();},250);};<\/script>
  </body></html>`);
  win.document.close();
}
async function openCollabDialog(id, source) {
  if (!API_MODE) return toast('当前本地演示模式未启用协同记录表', 'err');
  const staff = source === 'org';
  S.collabDirty = false;
  const app = (staff ? S.orgapps : S.myapps).find(x => x.id === id);
  const title = app?.animal?.name || app?.animal_name || `申请 #${id}`;
  openDlg(`<div class="collab-dialog">
    <div class="ad-head"><div><span class="idx">APPLICATION #${id}</span><h3>${esc(title)} · 协同记录</h3></div>${app ? `<span class="st ${app.status}">${STATUS_NAME[app.status] || app.status}</span>` : ''}</div>
    <div id="collabBody" data-app-id="${id}">${collabHTML(id, staff)}</div>
    <div class="drow"><button class="btn ghost" id="dClose">关闭</button></div>
  </div>`);
  $('dClose').onclick = () => {
    closeDlg();
    if (staff && S.collabDirty) {
      S.collabDirty = false;
      go('orgapps');
    }
  };
  bindCollabActions(id, staff);
  try {
    await refreshCollab(id);
    paintCollab(id, staff);
  } catch (err) {
    const body = $('collabBody');
    if (body && body.dataset.appId === String(id)) {
      body.innerHTML = `<div class="collab-empty">${esc(err.message || '协同记录加载失败')}</div>`;
    }
  }
}
function openAppRejectDialog(ap) {
  openDlg(`<h3>驳回申请 #${ap.id}</h3><div class="dsub">${ap.animal?.name ? esc(ap.animal.name) : '动物 #' + ap.animal_id} · 驳回原因会展示给申请人</div>
  <label>驳回原因<textarea id="dReason" placeholder="例如：住房未封窗 / 陪伴时间不足 / 资料不完整"></textarea></label>
  <div class="drow"><button class="btn ghost" id="dCancel">取消</button><button class="btn" id="dOk">确认驳回</button></div>`);
  $('dCancel').onclick = closeDlg;
  $('dOk').onclick = () => { const reason = val('dReason'); if (!reason.trim()) return toast('驳回必须填写原因', 'err'); closeDlg(); trans(ap, 'reject', reason); };
}
async function decide(r, pass, reason) {
  if (!pass && !reason) return toast('驳回必须填写原因', 'err');
  try {
    if (API_MODE) {
      await api.post(`/reviews/${r.id}/decision`, { approved: pass, reason: reason || '' });
    } else {
      await execute('UPDATE review_record SET status=?,reason=? WHERE id=?', [pass ? 'approved' : 'rejected', reason || '', r.id]);
      if (r.target_type === 'animal') await execute('UPDATE animal SET status=? WHERE id=?', [pass ? 'available' : 'off', r.target_id]);
      if (r.target_type === 'lead') await execute('UPDATE rescue_lead SET status=? WHERE id=?', [pass ? 'approved' : 'closed', r.target_id]);
      if (r.target_type === 'org') {
        await execute('UPDATE organization SET status=? WHERE id=?', [pass ? 'approved' : 'rejected', r.target_id]);
        if (pass) { const o = await one('SELECT * FROM organization WHERE id=?', [r.target_id]); await execute('UPDATE app_user SET role="org" WHERE user_id=?', [o.user_id]); }
      }
    }
    toast(pass ? '审核通过' : '已驳回'); if (pass) confetti(); loadReviews();
  } catch (err) { toast(err.message || '审核操作失败', 'err'); }
}
async function claim(l) {
  try {
    if (API_MODE) await api.post(`/leads/${l.id}/claim`);
    else {
      const org = (uid() && await one('SELECT * FROM organization WHERE user_id=? AND status="approved"', [uid()])) || await one('SELECT * FROM organization WHERE status="approved" LIMIT 1');
      await execute('UPDATE rescue_lead SET status="claimed",org_id=? WHERE id=? AND status="approved"', [org?.id || 1, l.id]);
      const c = await one('SELECT status FROM rescue_lead WHERE id=?', [l.id]);
      if (c.status !== 'claimed') return toast('线索已被认领', 'err');
      await notify(l.user_id, 'lead_claimed', l.id);
    }
    toast('认领成功'); loadLeads();
  } catch (err) { toast(err.message || '认领失败', 'err'); }
}
async function submitLead(f) {
  if (needLogin()) return;
  try {
    if (API_MODE) await api.post('/leads', f);
    else {
      await execute('INSERT INTO rescue_lead(user_id,category,urgency,city,address,descr,status) VALUES(?,?,?,?,?,?,?)', [uid(), f.category, f.urgency, f.city, f.address, f.descr, 'pending']);
      const id = (await one('SELECT MAX(id) m FROM rescue_lead')).m;
      await enqueue('lead', id);
    }
    toast('线索已提交，待审核'); go('leads');
  } catch (err) { toast(err.message || '线索提交失败', 'err'); }
}
async function publishAnimal(f) {
  if (!f.name?.trim()) return toast('请填写动物名字', 'err');
  try {
    if (API_MODE) {
      await api.post('/animals', f);
    } else {
      const org = (uid() && await one('SELECT * FROM organization WHERE user_id=? AND status="approved"', [uid()])) || await one('SELECT * FROM organization WHERE status="approved" LIMIT 1');
      const health = [f.health, f.neutered ? '已绝育' : '待绝育', f.vaccinated ? '已免疫' : '待免疫'].filter(Boolean).join('；');
      await execute(`INSERT INTO animal(org_id,name,species,breed,age,gender,city,care_level,monthly_cost,tags,status,health,descr,size,neutered,vaccinated)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [org?.id || 1, f.name.trim(), f.species, f.breed, f.age, f.gender, f.city || org?.city || '西安', f.care_level, f.monthly_cost, JSON.stringify(f.tags), 'pending', health, f.descr, f.size, f.neutered ? 1 : 0, f.vaccinated ? 1 : 0]);
      const id = (await one('SELECT MAX(id) m FROM animal')).m;
      await enqueue('animal', id);
    }
    S.publishMedia = emptyPublishMedia();
    toast('已提交审核', 'ok', '照片、视频和资料已进入管理员审核队列');
    go('orgapps');
  } catch (err) { toast(err.message || '发布失败', 'err'); }
}
async function uploadAnimalPhotos(fileList) {
  if (!API_MODE) return toast('当前离线演示模式不支持文件上传', 'err');
  const files = Array.from(fileList || []).slice(0, 9 - S.publishMedia.photos.length);
  if (!files.length) return;
  S.publishMedia.uploading = true;
  const input = $('aPhotos'); const button = $('pubAnimal');
  if (input) input.disabled = true;
  if (button) button.textContent = '媒体上传中…';
  try {
    for (const file of files) {
      if (file.size > 10 * 1024 * 1024) { toast(`${file.name} 超过 10MB`, 'err'); continue; }
      const fd = new FormData(); fd.append('file', file);
      const result = await api.upload('/uploads', fd);
      S.publishMedia.photos.push(result.url);
      if (!S.publishMedia.photo) S.publishMedia.photo = result.url;
      const preview = $('photoPreview'); if (preview) preview.innerHTML = publishPhotoPreview();
    }
  } catch (err) { toast(err.message || '照片上传失败', 'err'); }
  finally {
    S.publishMedia.uploading = false;
    if (input) { input.disabled = false; input.value = ''; }
    if (button) button.textContent = '提交审核';
  }
}
async function uploadAnimalVideo(file) {
  if (!file) return;
  if (!API_MODE) return toast('当前离线演示模式不支持文件上传', 'err');
  if (file.size > 100 * 1024 * 1024) return toast('视频不能超过 100MB', 'err');
  S.publishMedia.uploading = true;
  try {
    const fd = new FormData(); fd.append('file', file);
    const result = await api.upload('/uploads', fd);
    S.publishMedia.video_url = result.url;
    const preview = $('videoPreview'); if (preview) preview.innerHTML = publishVideoPreview();
    toast('视频上传成功');
  } catch (err) { toast(err.message || '视频上传失败', 'err'); }
  finally {
    S.publishMedia.uploading = false;
    const input = $('aVideo'); if (input) { input.disabled = false; input.value = ''; }
  }
}
function removeAnimalPhoto(index) {
  S.publishMedia.photos.splice(index, 1);
  S.publishMedia.photo = S.publishMedia.photos[0] || '';
  const preview = $('photoPreview'); if (preview) preview.innerHTML = publishPhotoPreview();
}
function removeAnimalVideo() {
  S.publishMedia.video_url = '';
  const preview = $('videoPreview'); if (preview) preview.innerHTML = '';
}
function switchGalleryPhoto(src) {
  const main = document.querySelector('#galleryMain');
  if (!main || !src) return;
  main.innerHTML = `<img class="detail-main-media" id="detailMainImage" src="${src}" alt="动物照片">`;
  document.querySelectorAll('.mediathumbs button').forEach(b => b.classList.toggle('on', b.dataset.galleryPhoto === src));
}
async function saveHomeContent(event) {
  event.preventDefault();
  if (!API_MODE) return toast('离线模式不支持保存首页配置', 'err');
  const payload = {
    kicker: val('homeKicker'), title_line1: val('homeLine1'), title_accent: val('homeAccent'),
    title_line2: val('homeLine2'), subtitle: val('homeSubtitle'), primary_cta: val('homePrimary'),
    secondary_cta: val('homeSecondary'), notice: val('homeNotice'),
    featured_animal_id: val('homeFeatured') ? +val('homeFeatured') : null
  };
  try {
    const result = await api.put('/admin/site-content', payload);
    S.home = result.content;
    S.routeLoaded.home = false;
    toast('首页配置已保存');
    await loadSiteContent();
  } catch (err) { toast(err.message || '保存失败', 'err'); }
}
function articlePayload() {
  return {
    title: val('artTitle'), category: val('artCategory'), summary: val('artSummary'),
    body: val('artBody'), cover: val('artCover'), read_min: +val('artReadMin') || 5,
    top: ck('artTop'), status: val('artStatus')
  };
}
async function saveArticle(event) {
  event.preventDefault();
  if (!API_MODE) return toast('离线模式不支持资讯管理', 'err');
  const id = val('artId');
  try {
    if (id) await api.put(`/admin/articles/${id}`, articlePayload());
    else await api.post('/admin/articles', articlePayload());
    S.editingArticleId = null;
    await Promise.all([loadAdminArticles(), loadArticles()]);
    toast(id ? '资讯已更新' : '资讯已发布');
    render();
  } catch (err) { toast(err.message || '保存失败', 'err'); }
}
function resetArticleForm() { S.editingArticleId = null; render(); }
function editArticle(id) { S.editingArticleId = id; render(); }
async function deleteArticle(id) {
  if (!confirm('确认删除这条资讯？')) return;
  try {
    await api.delete(`/admin/articles/${id}`);
    if (S.editingArticleId === id) S.editingArticleId = null;
    await Promise.all([loadAdminArticles(), loadArticles()]);
    toast('资讯已删除'); render();
  } catch (err) { toast(err.message || '删除失败', 'err'); }
}
async function uploadArticleCover(file) {
  if (!file) return;
  try {
    const fd = new FormData(); fd.append('file', file);
    const result = await api.upload('/uploads', fd);
    const input = $('artCover'); if (input) input.value = result.url;
    const preview = $('artCoverPreview');
    if (preview) preview.innerHTML = `<span class="media-chip"><img src="${ph(result.url)}" alt="封面预览"></span>`;
  } catch (err) { toast(err.message || '封面上传失败', 'err'); }
}

/* ---------- 组件 ---------- */
const vr = () => S.viewRole || (S.role === 'guest' || S.role === 'none' ? 'citizen' : S.role);
const nav = () => { const b = [['home', '首页'], ['animals', '待领养'], ['science', '科普库'], ['news', '公益资讯'], ['leads', '线索大厅']]; const e = vr() === 'citizen' ? [['match', '智能匹配'], ['profile', '我的档案'], ['myapps', '我的申请']] : vr() === 'org' ? [['match', '智能匹配'], ['organimal', '发布动物'], ['orgapps', '申请处理']] : [['match', '智能匹配'], ['organimal', '发布动物'], ['orgapps', '申请处理'], ['review', '审核'], ['cms', '首页内容'], ['stats', '看板']]; return [...b, ...e]; };
const mobileItems = () => vr() === 'citizen'
  ? [['home', '首页', 'home'], ['animals', '领养', 'grid'], ['match', '匹配', 'paw'], ['myapps', '申请', 'doc'], ['profile', '我的', 'user']]
  : [['home', '首页', 'home'], ['animals', '动物', 'grid'], ['orgapps', '申请', 'doc'], ['organimal', '发布', 'brief'], ['stats', '看板', 'chart']];
const MOBILE_MORE_ICONS = { science: 'doc', news: 'doc', leads: 'bell', match: 'paw', profile: 'user', myapps: 'doc', organimal: 'brief', orgapps: 'doc', review: 'check', cms: 'doc', stats: 'chart' };
const mobileNav = () => {
  const items = mobileItems();
  return `<nav class="mtab has-more" aria-label="移动端主导航">${items.map(([r, t, i]) => `<a href="#/${r}" class="${S.route === r ? 'on' : ''}" ${S.route === r ? 'aria-current="page"' : ''}>${ic(i, 20)}<span>${t}</span></a>`).join('')}<button type="button" class="mtab-more ${S.moreOpen ? 'on' : ''}" data-mmore aria-label="打开全部功能" aria-expanded="${S.moreOpen}" aria-controls="mMoreSheet">${ic('dots', 20)}<span>更多</span></button></nav>`;
};
const mobileMoreSheet = () => {
  if (!S.moreOpen) return '';
  const primary = new Set(mobileItems().map(([r]) => r));
  const extra = nav().filter(([r]) => !primary.has(r));
  const ports = S.uid ? [['citizen', '市民门户'], ['org', '机构工作台'], ['admin', '管理后台']].map(([r, t]) => {
    const ok = portOk(r);
    return `<button type="button" data-port="${r}" class="${vr() === r ? 'on' : ''} ${ok ? '' : 'lock'}">${ok ? '' : `<img src="${EMO('lock')}" width="13" height="13" alt="">`}${t}</button>`;
  }).join('') : '';
  return `<div class="msheet-layer">
    <button class="mscrim" type="button" data-mclose aria-label="关闭更多功能"></button>
    <section class="msheet" id="mMoreSheet" role="dialog" aria-modal="true" aria-label="更多功能与工作台切换">
      <div class="msgrab"></div>
      <div class="mshead"><div><span>ALL PAGES</span><b>更多功能</b></div><button type="button" class="msclose" data-mclose aria-label="关闭">${ic('x', 16)}</button></div>
      <div class="mgrid">${extra.map(([r, t]) => `<a href="#/${r}" class="${S.route === r ? 'on' : ''}" ${S.route === r ? 'aria-current="page"' : ''}>${ic(MOBILE_MORE_ICONS[r] || 'doc', 21)}<span>${esc(t)}</span></a>`).join('')}</div>
      ${ports ? `<div class="mportlabel">切换工作台</div><div class="mports">${ports}</div>` : ''}
    </section>
  </div>`;
};
const ring = t => `<div class="ring" style="--p:${t}"><span class="num" data-count="${t}">0</span></div>`;
const bars = d => `<div class="dims">${d.map(x => `<div class="dim"><span class="dl">${x.label}</span><span class="bar"><i data-w="${x.score}"></i></span><span class="dv">${x.score}</span></div>`).join('')}</div>`;
function radar(d) {
  const n = d.length, R = 78, cx = 95, cy = 92;
  const pt = (i, r) => { const a = -Math.PI / 2 + i * 2 * Math.PI / n; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };
  const grid = [0.25, 0.5, 0.75, 1].map(g => `<polygon points="${d.map((_, i) => pt(i, R * g).join(',')).join(' ')}" fill="none" stroke="#E0D8C8" stroke-width="1"/>`).join('');
  const axes = d.map((_, i) => { const [ex, ey] = pt(i, R); return `<line x1="${cx}" y1="${cy}" x2="${ex}" y2="${ey}" stroke="#E0D8C8" stroke-width="1"/>`; }).join('');
  const poly = d.map((x, i) => pt(i, R * x.score / 100).join(',')).join(' ');
  const labs = d.map((x, i) => { const [x2, y2] = pt(i, R + 15); return `<text x="${x2}" y="${y2}" font-size="9.5" fill="#7A857C" text-anchor="middle">${x.label}</text>`; }).join('');
  return `<svg class="radar" width="190" height="190" viewBox="0 0 190 190">${grid}${axes}<polygon points="${poly}" fill="rgba(47,158,110,.28)" stroke="#2F9E6E" stroke-width="2"/>${labs}</svg>`;
}
const orgName = a => (a.source_url || '').includes('cawabj') ? '首都爱护动物协会' : '西安爱心救助站';
const acard = a => `<a class="acard reveal" href="#/animal/${a.id}"><span data-tip="${a.sponsor ? '已获助养承诺，仍可领养' : a.status === 'off' ? '机构暂不开放申请' : '可直接提交领养申请'}" class="ribbon ${a.status === 'off' ? 'off' : a.sponsor ? 'spon' : ''}">${a.status === 'off' ? '暂不开放' : a.sponsor ? '已助养' : '待领养'}</span>${favBtn(a.id)}<div class="ph">${a.photo ? `<img src="${ph(a.photo)}" alt="${esc(a.name)}">` : ''}</div><div class="bd"><h3>${esc(a.name)}<span class="sex">${esc(a.gender || '')}</span></h3><div class="meta">${esc(a.species)} · ${esc(a.breed)} · ${esc(a.age)} · ${esc(a.city)}</div><div class="tg">${tags(a).slice(0, 2).map(t => `<span class="tag">${esc(t)}</span>`).join('')}<span class="tag lv-${esc(a.care_level)}">${esc(a.care_level)}难度</span></div><div class="cfoot2"><span>${esc(orgName(a))}</span><span class="cacts"><span class="cmpmin ${S.compare.includes(a.id) ? 'on' : ''}" data-cmp="${a.id}" role="button">${S.compare.includes(a.id) ? ic('check', 11) : '+'}对比</span><span class="more">详情 ${ic('arrow', 12)}</span></span></div></div></a>`;
const scard = a => `<a class="scard reveal" href="#/article/${a.id}"><div class="cov" style="background-image:url('${ph(a.cover)}')"></div><div class="bd"><span class="tag">${esc(a.category)}</span><h3>${esc(a.title)}</h3><div class="read">约 ${a.read_min} 分钟阅读</div></div></a>`;
const marquee = () => { const items = [`<b>${S.counts?.available ?? 0}</b> 只正在等家`, `每一次领养都是生命的重启`, `<b>7</b> 维加权智能匹配`, `领养代替购买 · 绝育代替扑杀`, `先审后发 · 全程可追溯`, `<b>${S.counts?.articles ?? 0}</b> 篇科普指南`, `理性领养 · 负责到底`]; const half = items.map(t => `<span>${t}</span>`).join(''); return `<div class="marquee"><div class="track">${half}${half}</div></div>`; };
const steps = () => `<div class="steps">${[['浏览匹配', '筛选+七维推荐'], ['提交申请', '档案快照留存'], ['初审面谈', '机构双向了解'], ['家访签约', '动物置已预订'], ['交接领养', '状态置已领养'], ['回访归档', '长期责任跟踪']].map((s, i) => `<div class="step reveal"><div class="n">0${i + 1}</div><b>${s[0]}</b><span>${s[1]}</span></div>`).join('')}</div>`;

function shell() {
  return `<div id="progress"></div>
  <header class="top"><div class="wrap topin"><a class="brand" href="#/home">${LOGO} 归家 · 领养匹配</a>
  <nav class="menu">${nav().map(([k, t]) => `<a href="#/${k}" class="${S.route === k ? 'on' : ''}">${t}</a>`).join('')}</nav>
  <button class="sbtn" data-cmd>${ic('search', 14)}<span>搜索</span><span class="ck2">⌘K</span></button>
  ${S.uid ? `<div class="ports">${[['citizen', '市民门户'], ['org', '机构工作台'], ['admin', '管理后台']].map(([r, t]) => { const ok = portOk(r); return `<button data-port="${r}" class="${vr() === r ? 'on' : ''} ${ok ? '' : 'lock'}">${ok ? '' : `<img src="${EMO('lock')}" width="12" height="12" alt="">`}${t}</button>`; }).join('')}</div>` : ''}
  ${S.uid ? `<div class="nbox"><button class="nbell ${S.nopen ? 'on' : ''}" data-bell aria-label="通知">${ic('bell', 17)}${S.unread ? `<i>${S.unread > 99 ? '99+' : S.unread}</i>` : ''}</button>${S.nopen ? `<div class="nmenu"><div class="nhead"><b>消息通知</b><button id="nReadAll" ${S.unread ? '' : 'disabled'}>全部已读</button></div><div class="nlist">${S.notifs.map(n => { const m = NOTIF_META[n.event] || ['状态更新', '点击查看详情', '#/myapps']; return `<button class="nitem2 ${n.read ? '' : 'unread'}" data-nid="${n.id}"><span class="ndot"></span><span><b>${esc(m[0])}</b><p>${esc(m[1])}</p><em>业务编号 #${n.biz_id || '—'}</em></span></button>`; }).join('') || '<div class="nempty">还没有通知，申请进度会在这里提醒</div>'}</div></div>` : ''}</div>` : ''}
  <div class="whobox">${S.uid ? `<button class="who" data-who aria-label="账号菜单"><span class="avatar">${faceSVG(S.avatar, 30)}</span><span class="nick">${esc(S.nickname)}<em>${ROLE_NAME[vr()] || '市民'}</em></span></button>${S.amenu ? `<div class="amenu"><div class="acur">${faceSVG(S.avatar, 26)}<span>${esc(S.nickname)}<em>${ROLE_NAME[S.role] || '市民'}</em></span></div>${S.accounts.filter(a => a.user_id !== S.uid).map(a => `<button class="accrow" data-acc="${esc(a.user_id)}">${faceSVG(a.avatar, 24)}<span>${esc(a.nickname)}<em>${ROLE_NAME[a.role] || '市民'}</em></span></button>`).join('')}<button class="accrow" data-newacc>${ic('paw', 16)}<span>登录 / 注册其他账号</span></button><button class="accrow out" data-logout>${ic('x', 16)}<span>退出登录</span></button></div>` : ''}` : `<button class="btn sm" data-login>${ic('paw', 14)} 登录 / 注册</button>`}</div></div></header>
  <main class="wrap" id="view"></main>
  ${mobileNav()}
  ${mobileMoreSheet()}
  <footer class="foot">
    <div class="fin">
      <section class="fbrand">
        <a class="flogo" href="#/home" aria-label="返回归家首页"><img class="foot-logo" src="${staticUrl('logo.png')}" width="34" height="34" alt=""><span><b>归家</b><em>领养匹配平台</em></span></a>
        <p class="ftagline">让每一个等待的生命，都被温柔以待。</p>
        <div class="fpills"><span>真实档案</span><span>七维匹配</span><span>申请可追踪</span></div>
        <p class="fnote">毕业设计与商业化流程演示。公开救助资料仅用于课程设计与算法验证；机构、审核和申请流转数据为演示数据。</p>
      </section>
      <nav class="fcol" aria-label="平台导航">
        <h5>探索平台</h5>
        <a class="flink" href="#/animals"><span>待领养动物</span>${ic('arrow', 13)}</a>
        <a class="flink" href="#/science"><span>科普知识库</span>${ic('arrow', 13)}</a>
        <a class="flink" href="#/match"><span>智能匹配</span>${ic('arrow', 13)}</a>
        <a class="flink" href="#/leads"><span>求助线索</span>${ic('arrow', 13)}</a>
      </nav>
      <section class="fcol fsources">
        <h5>数据与参考来源</h5>
        <a class="fsrc" href="https://www.cawabj.cn/adopt" target="_blank" rel="noreferrer"><b>首都爱护动物协会</b><em>公开领养档案与救助信息</em><i>↗</i></a>
        <a class="fsrc" href="https://www.petfinder.com/" target="_blank" rel="noreferrer"><b>Petfinder</b><em>成熟领养产品流程参考</em><i>↗</i></a>
        <p class="fdisclaimer">动物资料整理自公开领养页面；如涉及照片或信息权属，将按权利人要求及时移除。</p>
      </section>
      <section class="fcol fvalues">
        <h5>领养原则</h5>
        <div class="fvalue"><b>01</b><span>领养代替购买</span></div>
        <div class="fvalue"><b>02</b><span>绝育代替扑杀</span></div>
        <div class="fvalue"><b>03</b><span>理性领养，负责到底</span></div>
      </section>
    </div>
    <div class="fbottom">
      <span>© 2026 归家领养匹配平台</span>
      <span>${API_MODE ? 'FastAPI + SQLite 本地后端 · 毕业设计演示版本' : '数据存于 Tiana SQLite · 毕业设计演示版本'}</span>
    </div>
  </footer>
  <button class="petpill" data-pet aria-label="云吸一口">${PAW}<span>云吸一口</span><i data-petn>0</i></button>
  <button class="totop" data-totop aria-label="回到顶部"><svg class="ring" viewBox="0 0 40 40"><circle class="tr" cx="20" cy="20" r="17"/><circle class="tp" cx="20" cy="20" r="17"/></svg>${PAW}</button>`;
}
function vHome() {
  const h = S.home || DEFAULT_HOME;
  const selectedFeat = h.featured_animal_id ? S.all.find(a => a.id === +h.featured_animal_id && a.status === 'available') : null;
  const feat = selectedFeat || S.all.find(a => a.status === 'available' && a.photo) || S.all[0];
  const hero = S.all.find(a => a.photo && a.species === '狗') || feat;
  const slides = S.all.filter(a => a.photo && a.status === 'available').slice(0, 5);
  if (!slides.length && hero) slides.push(hero);
  return `<section class="hero"><div class="slides">${slides.map((s, i) => `<div class="slide ${i === 0 ? 'on' : ''}" style="background-image:url('${ph(s.photo)}')"></div>`).join('')}</div><div class="scrim"></div>
  <div class="herofloat" aria-hidden="true">${Array.from({ length: 8 }, (_, i) => `<span class="hf" style="--d:${(i * 1.6).toFixed(1)}s;--x:${6 + i * 11}%">${i % 2 ? PAW : HEART}</span>`).join('')}</div>
  <div class="in">${h.notice ? `<div class="heronotice">${esc(h.notice)}</div>` : ''}<span class="kicker">${esc(h.kicker)}</span><h1>${esc(h.title_line1).replace(/\n/g, '<br>')}<em>${esc(h.title_accent)}</em>${esc(h.title_line2)}</h1>
  <p>${esc(h.subtitle)}</p>
  <div class="hercta"><a class="btn light" href="#/animals">${esc(h.primary_cta)}</a><a class="btn ghost" style="color:#F6F2EA;border-color:#F6F2EA" href="#/match">${esc(h.secondary_cta)}</a></div>
  <div class="hmeta"><a href="#/animals"><i>${S.counts?.available ?? 0}</i> 只可领养</a><a href="#/animals"><i>${S.counts?.animals ?? 0}</i> 份真实档案</a><a href="#/science"><i>48h</i> 初审时效承诺</a><a href="https://www.cawabj.cn/adopt" target="_blank" rel="noreferrer">源 · cawabj.cn/adopt ↗</a></div></div>
  <button class="hnav prev" data-slide="-1" aria-label="上一张">‹</button><button class="hnav next" data-slide="1" aria-label="下一张">›</button>
  <div class="hdots">${slides.map((s, i) => `<button class="hdot ${i === 0 ? 'on' : ''}" data-dot="${i}" aria-label="${esc(s.name)}"></button>`).join('')}</div>
  <div class="scrollcue">SCROLL</div></section>
  ${marquee()}
  <section class="sec"><div class="bento">
  <a class="b big tone-available" href="#/animals" aria-label="查看正在等待家庭的动物"><span class="bgo">${ic('arrow', 15)}</span><div class="num" data-count="${S.counts?.available ?? 0}">0</div><div class="lbl">只正在等家 · AVAILABLE</div><span class="bcta">立即浏览</span></a>
  <a class="b tone-archive" href="#/animals" aria-label="查看全部动物档案"><span class="bgo">${ic('arrow', 14)}</span><div class="num" data-count="${S.counts?.animals ?? 0}">0</div><div class="lbl">真实档案</div></a>
  <a class="b tone-match" href="#/match" aria-label="进入七维智能匹配"><span class="bgo">${ic('arrow', 14)}</span><div class="num" data-count="7">0</div><div class="lbl">匹配维度</div></a>
  <a class="b ph" style="background-image:url('${ph(hero?.photo)}')" href="${hero?.id ? `#/animal/${hero.id}` : '#/animals'}" aria-label="查看 ${esc(hero?.name || '推荐动物')} 详情"><span class="bgo light">${ic('arrow', 14)}</span><span class="ph-label">${esc(hero?.name || '')} · 实拍</span></a>
  <a class="b tone-science" href="#/science" aria-label="进入科普知识库"><span class="bgo">${ic('arrow', 14)}</span><div class="num" data-count="${S.counts?.articles ?? 0}">0</div><div class="lbl">科普指南</div></a>
  <a class="b tone-promise" href="#/science" aria-label="了解初审与领养流程"><span class="bgo">${ic('arrow', 14)}</span><div class="num" data-count="48">0</div><div class="lbl">小时初审时效承诺</div></a>
  <a class="b quote tone-quote" href="#/science" aria-label="阅读领养前科普与平台公约"><span>"领养代替购买，绝育代替扑杀。" —— 平台公约</span><i class="qgo">阅读领养须知 ${ic('arrow', 14)}</i></a>
  </div></section>
  ${feat ? `<section class="sec"><div class="sechead"><div><span class="idx">01 / FEATURED</span><h2>本周之星</h2></div><a class="btn ghost sm" href="#/animal/${feat.id}">查看档案</a></div>
  <div class="feature reveal beam"><div class="fph" style="background-image:url('${ph(feat.photo)}')"></div><div class="fbd"><span class="idx">编辑精选 · EDITOR'S PICK</span><span class="tag">${esc(feat.species)}</span><h3>${esc(feat.name)}</h3><p>${esc(feat.descr)}</p><div class="meta">${esc(feat.breed)} · ${esc(feat.age)} · ${esc(feat.city)} · ${esc(feat.health)}</div><div class="tg">${tags(feat).map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div><div style="margin-top:18px"><button class="btn" data-apply="${feat.id}">申请领养</button></div></div></div></section>` : ''}
  <section class="sec"><div class="sechead"><div><span class="idx">02 / ADOPT</span><h2>待领养动物</h2></div><a class="btn ghost sm" href="#/animals">全部 ${S.counts?.available ?? 0} 只</a></div>
  <div class="grid">${S.animals.slice(0, 8).map(acard).join('')}</div></section>
  <section class="sec"><div class="sechead"><div><span class="idx">03 / PROCESS</span><h2>领养六阶段</h2></div></div>${steps()}</section>
  <section class="sec"><div class="sechead"><div><span class="idx">04 / KNOWLEDGE</span><h2>科普知识库</h2></div><a class="btn ghost sm" href="#/science">进入科普库</a></div>
  <div class="sci">${S.articles.slice(0, 3).map(scard).join('')}</div></section>
  <section class="sec"><div class="sechead"><div><span class="idx">05 / FAQ</span><h2>领养前必读</h2></div></div>${faq()}</section>
  <section class="sec"><div class="sechead"><div><span class="idx">06 / NEWS</span><h2>公益资讯</h2></div><a class="btn ghost sm" href="#/news">更多资讯</a></div>${newsList()}</section>
  <section class="sec filmsec"><div class="sechead"><div><span class="idx">07 / FILM</span><h2>领养故事影片</h2></div><div class="filmswitch">${['01 相遇', '02 陪伴', '03 回家'].map((t, i) => `<button class="fsw ${i === 0 ? 'on' : ''}" data-film="${i}">${t}</button>`).join('')}</div></div>
  <div class="filmplayer"><video id="filmvideo" muted playsinline preload="metadata" controls src="${staticUrl('film.mp4')}" poster="${ph('animals/a05.jpg')}"></video><button class="playbig" data-play aria-label="播放影片"><i><svg viewBox="0 0 24 24" width="26" height="26"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg></i></button></div>
  <div class="filmnote"><img src="${EMO('sparkles')}" width="18" height="18" alt=""><span data-filmcap>${FILM_CAPS[0]}</span><span class="fnhint">点击画面播放 · 右上切换影片</span></div></section>`;
}
const fSelect = (id, value, options) => `<select id="${id}">${options.map(([v, t]) => `<option value="${esc(v)}" ${String(value) === String(v) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
function compareDock() {
  const animals = S.compare.map(id => S.all.find(a => a.id === id)).filter(Boolean);
  if (!animals.length) return '';
  return `<div class="cmpdock"><div class="cmpitems">${animals.map(a => `<span class="cmpchip">${a.photo ? `<img src="${ph(a.photo)}" alt="">` : PAW}<b>${esc(a.name)}</b><i data-cmp-remove="${a.id}" role="button" aria-label="移除">${ic('x', 11)}</i></span>`).join('')}</div>
  <button class="btn sm" id="cmpGo" ${animals.length < 2 ? 'disabled' : ''}>开始对比 ${animals.length}/3</button><button class="cmpclear" id="cmpClear">清空</button></div>`;
}
function vAnimals() {
  const list = visibleAnimals();
  const f = S.filter;
  const filtering = activeFilterCount() > 0;
  return `<section class="sec"><div class="phead"><span class="idx">ADOPT</span><h2>待领养动物</h2><p>按健康状态、照护难度与居住条件筛选；勾选 2–3 只进行横向对比。</p></div>
  <div class="filterpanel">
    <div class="filters">
      <button class="favchip ${S.favOnly ? 'on' : ''}" id="fFav">${FAV_SVG}<span>收藏 ${getFavs().length}</span></button>
      ${fSelect('fSpecies', f.species, [['', '全部物种'], ['猫', '猫'], ['狗', '狗']])}
      ${fSelect('fGender', f.gender, [['', '性别不限'], ['公', '公'], ['母', '母']])}
      ${fSelect('fCare', f.care, [['', '照护难度不限'], ['低', '低难度'], ['中', '中难度'], ['高', '高难度']])}
      ${fSelect('fNeutered', f.neutered, [['', '绝育不限'], ['1', '已绝育'], ['0', '待绝育']])}
      ${fSelect('fVaccinated', f.vaccinated, [['', '免疫不限'], ['1', '已免疫'], ['0', '待免疫']])}
      ${fSelect('fSize', f.size, [['', '体型不限'], ['小型', '小型'], ['中型', '中型'], ['中大型', '中大型']])}
      ${fSelect('fWindow', f.window, [['', '封窗要求不限'], ['need', '建议封窗'], ['free', '无强制封窗']])}
      <input id="fCity" placeholder="城市" value="${esc(f.city)}"><input id="fQ" placeholder="搜索名字/品种" value="${esc(S.q)}">
      ${filtering ? '<button class="filterreset" id="fReset">清空筛选</button>' : ''}
    </div>
    <div class="filtermeta"><span>共 <b>${list.length}</b> 只${S.favOnly ? '收藏' : '可领养'}动物</span><span>体型为品种/描述估算，健康字段来自救助档案</span></div>
  </div>
  ${getSavedSearches().length || filtering ? `<div class="savedrow">
    <button class="save-search" id="saveSearch">${ic('doc', 13)} 保存当前筛选</button>
    <div class="savedchips">${getSavedSearches().map(s => `<span class="schip"><button data-search-apply="${s.id}">${esc(s.label)}</button><i data-search-del="${s.id}" role="button" aria-label="删除">${ic('x', 10)}</i></span>`).join('')}</div>
  </div>` : ''}
  <div class="grid">${list.map(acard).join('') || emptyState(S.favOnly ? '还没有收藏的动物' : filtering ? '没有符合全部条件的动物' : '暂无可领养动物', S.favOnly ? '在卡片右上角点爱心，把心动的它收藏起来' : filtering ? '试试减少几个筛选条件，或清空筛选查看全部' : '新的救助档案审核通过后会出现在这里')}</div>
  ${compareDock()}</section>`;
}
function similarAnimals(a) {
  if (!a || !S.all.length) return [];
  const at = tags(a);
  return S.all.filter(x => x.id !== a.id && x.species === a.species && x.status === 'available').map(x => {
    const overlap = tags(x).filter(t => at.includes(t)).length;
    return { x, score: overlap * 3 + (x.city === a.city ? 2 : 0) + (x.care_level === a.care_level ? 1 : 0) };
  }).sort((x, y) => y.score - x.score || x.id - y.id).slice(0, 3).map(d => d.x);
}
function adoptionRequirements(a, org) {
  const windowRequired = needWindow(a);
  const items = [
    '年满 18 周岁，提供真实身份与联系方式',
    '稳定住所和经济来源，租房需房东同意养宠',
    '家人同意、无严重过敏，愿意接受初审、面谈与家访',
    windowRequired ? '养猫家庭需安装牢固纱窗/防护网，防止坠楼走失' : '保证每日陪伴、牵引出行与合规养犬登记',
    '接受签约、领养后回访；不得虐待、遗弃、转卖'
  ];
  return `<div class="reqlist">${items.map(t => `<div><i>${ic('check', 12)}</i><span>${t}</span></div>`).join('')}</div>
  <div class="flowmini">${APP_STEPS.map(([k, t], i) => `<span><b>${i + 1}</b>${t}</span>`).join('')}</div>
  <p class="meta">${org?.name ? `救助机构：${esc(org.name)}。` : ''}领养费用、押金、疫苗/绝育包含项与送养方式以机构公示和沟通为准；平台不代收领养费用。</p>`;
}
function animalGallery(a) {
  const photos = (a.photos || []).filter(Boolean);
  if (!photos.length && a.photo) photos.push(a.photo);
  const cover = photos[0] || '';
  const main = a.video_url
    ? `<video class="detail-main-media" src="${ph(a.video_url)}" controls playsinline preload="metadata" poster="${ph(cover)}"></video>`
    : cover ? `<img class="detail-main-media" id="detailMainImage" src="${ph(cover)}" alt="${esc(a.name)}">` : `<span class="athumb lg">${PAW}</span>`;
  const thumbs = photos.length > 1 || a.video_url ? `<div class="mediathumbs">
    ${photos.map((p, i) => `<button type="button" class="${!a.video_url && i === 0 ? 'on' : ''}" data-gallery-photo="${ph(p)}" aria-label="查看第${i + 1}张照片"><img src="${ph(p)}" alt=""></button>`).join('')}
    ${a.video_url ? `<span class="videothumb">视频</span>` : ''}
  </div>` : '';
  return `<div id="galleryMain" class="gallery-main">${main}</div>${thumbs}`;
}
function vDetail() {
  const a = S.detail; if (!a) return '<div class="empty">加载中…</div>';
  const org = S.detailOrg;
  const tl = [['已救助进站', '收容建档'], ['免疫驱虫', a.vaccinated ? '已完成' : '待完成'], ['绝育', a.neutered ? '已完成' : '待完成'], ['开放领养', a.status === 'available' ? '当前可领养' : '暂不开放'], ['助养支持', a.sponsor ? '助养至 ' + a.sponsor : '待助养']];
  const similar = similarAnimals(a);
  return `<section class="sec"><a class="back" href="#/animals">← 返回列表</a><div class="detail">
  <div class="dph reveal media-gallery">${animalGallery(a)}</div>
  <div class="dbody"><span class="idx">ANIMAL PROFILE</span><h2>${esc(a.name)}</h2>
  <div class="meta">${esc(a.species)} · ${esc(a.breed)} · ${esc(a.gender)} · ${esc(a.age)} · ${esc(a.city)}</div>
  <div class="badges"><span class="badge ${a.neutered ? 'ok' : ''}">${a.neutered ? '已绝育' : '待绝育'}</span><span class="badge ${a.vaccinated ? 'ok' : ''}">${a.vaccinated ? '已免疫' : '待免疫'}</span><span class="badge">照护${esc(a.care_level)}</span><span class="badge">预估月开销 ${a.monthly_cost} 元</span>${a.sponsor ? `<span class="badge ok">助养至 ${esc(a.sponsor)}</span>` : ''}</div>
  <p class="story">${esc(a.descr)}</p><div class="tg">${tags(a).map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>
  <ul class="timeline">${tl.map((t, i) => `<li class="${i < 3 ? 'done' : ''}"><b>${t[0]}</b><span>${t[1]}</span></li>`).join('')}</ul>
  <div class="actrow">${a.status === 'available' ? `<button class="btn" data-apply="${a.id}">申请领养</button>` : `<span class="badge">暂不开放领养</span>`}${favBtn(a.id, true)}<button class="btn ghost" data-share="${a.id}">分享</button></div>
  <div class="src">数据来源：<a href="${esc(a.source_url)}" target="_blank" rel="noreferrer">首都爱护动物协会</a> · 真实档案</div></div></div>
  <div class="dextra">
    <article class="panel reqpanel"><span class="idx">ADOPTION RULES</span><h3>申请前需要确认</h3>${adoptionRequirements(a, org)}</article>
    ${similar.length ? `<article class="similarpanel"><div class="sechead"><div><span class="idx">YOU MAY ALSO LIKE</span><h3>相似的等待家庭</h3></div><a class="btn ghost sm" href="#/animals">查看全部</a></div><div class="grid">${similar.map(acard).join('')}</div></article>` : ''}
  </div></section>`;
}
function vMatch() {
  if (!S.match) return '<div class="empty">加载中…</div>';
  if (S.match.cold) return `<section class="sec"><span class="idx">MATCH</span><h2>智能匹配推荐</h2><div class="panel empty" style="margin-top:20px">请先完善领养人档案，或 <button class="btn" id="fillExample">一键填充示例档案</button> 体验表 8 算例。</div></section>`;
  return `<section class="sec"><div class="sechead"><div><span class="idx">MATCH</span><h2>智能匹配推荐</h2></div><button class="btn ghost sm" id="rematch">重新计算</button></div>
  <p class="lead">七维加权评分（居住20% 陪伴20% 经济15% 经验15% 家庭10% 距离10% 偏好10%），硬性过滤后排序。</p>
  <div class="mgrid">${S.match.items.map(m => `<div class="mcard reveal">${ring(m.total)}<div class="mbody"><h3>${esc(m.animal.name)}<span class="grade ${m.grade}">${GRADE_NAME[m.grade]}</span></h3><div class="meta">${esc(m.animal.species)} · ${esc(m.animal.city)} · 照护${esc(m.animal.care_level)}</div>${radar(m.dims)}${bars(m.dims)}<button class="btn sm" data-apply="${m.animal.id}">申请领养</button></div></div>`).join('') || '<div class="empty">暂无可推荐动物</div>'}</div>
  <div class="panel example"><h3 style="font-family:var(--serif);color:var(--green)">表 8 算例自检</h3><p class="meta">自有住房已封窗 · 日陪伴6h · 月预算600 · 经验3年 · 家人同意无过敏 · 西安 · 偏好{亲人,安静,粘人}</p><div class="exrow">${(() => { const r = matchOne(EXAMPLE.profile, EXAMPLE.animal, EXAMPLE.org, 8, false); return ring(r.total) + radar(r.dims) + bars(r.dims); })()}</div></div></section>`;
}
function vScience() {
  let list = S.articles;
  if (S.sciCat) list = list.filter(a => a.category === S.sciCat);
  if (S.sciQ) list = list.filter(a => (a.title + a.body).includes(S.sciQ));
  const cats = [...new Set(S.articles.map(a => a.category))];
  return `<section class="sec"><div class="sechead"><div><span class="idx">KNOWLEDGE</span><h2>科普知识库</h2></div>
  <div class="filters"><select id="sciCat"><option value="">全部分类</option>${cats.map(c => `<option ${S.sciCat === c ? 'selected' : ''}>${c}</option>`).join('')}</select><input id="sciQ" placeholder="搜索科普" value="${esc(S.sciQ)}"></div></div>
  <div class="sci">${list.map(scard).join('') || '<div class="empty">暂无内容</div>'}</div></section>`;
}
function vArticle() {
  const a = S.article; if (!a) return '<div class="empty">加载中…</div>';
  return `<section class="sec"><a class="back" href="#/science">← 科普库</a><div class="article"><span class="tag">${esc(a.category)}</span><h2>${esc(a.title)}</h2><div class="read">约 ${a.read_min} 分钟阅读 · 科普指南</div><div class="cov" style="background-image:url('${ph(a.cover)}')"></div><div class="body">${esc(a.body)}</div></div></section>`;
}
function vProfile() { const p = S.profile || {}; const v = (k, d) => p[k] ?? d;
  return `<section class="sec"><span class="idx">PROFILE</span><h2>领养人档案</h2><div class="panel form" style="margin-top:20px">
  <label>所在城市<input id="pCity" value="${esc(v('city', '西安'))}"></label>
  <label>居住类型<select id="pHousing"><option value="own" ${v('housing_type', 'own') === 'own' ? 'selected' : ''}>自有住房</option><option value="rent" ${v('housing_type') === 'rent' ? 'selected' : ''}>租房</option></select></label>
  <label class="ck"><input type="checkbox" class="sw" id="pSealed" ${v('sealed_window', 1) ? 'checked' : ''}>已封窗</label>
  <label class="ck"><input type="checkbox" class="sw" id="pLandlord" ${v('landlord_ok', 1) ? 'checked' : ''}>房东许可</label>
  <label>日均可陪伴(h)<input type="number" id="pHours" value="${v('hours_per_day', 6)}"></label>
  <label>月预算(元)<input type="number" id="pBudget" value="${v('monthly_budget', 600)}"></label>
  <label>养宠经验(年)<input type="number" id="pExp" value="${v('exp_years', 3)}"></label>
  <label class="ck"><input type="checkbox" class="sw" id="pAgree" ${v('family_agree', 1) ? 'checked' : ''}>家人同意</label>
  <label class="ck"><input type="checkbox" class="sw" id="pAllergy" ${v('no_allergy', 1) ? 'checked' : ''}>无过敏</label>
  <label class="ck"><input type="checkbox" class="sw" id="pInfant" ${v('has_infant', 0) ? 'checked' : ''}>家有幼儿</label>
  <label>偏好物种<select id="pSpecies"><option value="">不限</option><option ${v('preferred_species') === '猫' ? 'selected' : ''}>猫</option><option ${v('preferred_species') === '狗' ? 'selected' : ''}>狗</option></select></label>
  <label>偏好标签<input id="pTags" value="${esc((() => { try { return JSON.parse(p.pref_tags || '[]').join(','); } catch { return ''; } })())}"></label>
  <button class="btn" id="saveProfile">保存并匹配</button></div></section>`;
}
const APP_STEPS = [['submitted', '提交申请'], ['first_passed', '初审'], ['interview', '面谈'], ['home_check', '家访'], ['signing', '签约'], ['adopted', '领养']];
const parseSnapshot = a => { try { return a?.profile_snapshot ? JSON.parse(a.profile_snapshot) : null; } catch { return null; } };
function profileRows(p) {
  if (!p) return '<div class="meta">未找到领养人档案。</div>';
  const tags = Array.isArray(p.pref_tags) ? p.pref_tags.join('、') : (() => { try { return JSON.parse(p.pref_tags || '[]').join('、'); } catch { return ''; } })();
  const rows = [
    ['城市', p.city], ['居住', p.housing_type === 'own' ? '自有住房' : '租房'], ['封窗', YESNO(+p.sealed_window)], ['房东许可', YESNO(+p.landlord_ok)],
    ['日陪伴', `${p.hours_per_day ?? '—'} h`], ['月预算', `${p.monthly_budget ?? '—'} 元`], ['经验', `${p.exp_years ?? '—'} 年`],
    ['家人同意', YESNO(+p.family_agree)], ['无过敏', YESNO(+p.no_allergy)], ['家有幼儿', YESNO(+p.has_infant)], ['偏好物种', p.preferred_species || '不限'], ['偏好标签', tags || '—']
  ];
  return `<dl class="pgrid">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v ?? '—')}</dd></div>`).join('')}</dl>`;
}
function appTimeline(a) {
  if (a.status === 'rejected') return `<div class="arej"><b>申请未通过</b><span>${esc(a.reject_reason || '机构未填写具体原因，可联系机构或完善资料后重提。')}${a.resubmit_count ? `（已重提 ${a.resubmit_count} 次）` : ''}</span></div>`;
  if (a.status === 'withdrawn') return `<div class="awith"><b>申请已撤回</b><span>可重新提交，机构会再次进入初审。</span></div>`;
  const idx = APP_STEPS.findIndex(([k]) => k === a.status);
  const done = (a.status === 'followup' || a.status === 'archived') ? APP_STEPS.length : Math.max(0, idx);
  const cur = (a.status === 'followup' || a.status === 'archived') ? -1 : (idx < 0 ? 0 : idx);
  return `<ol class="steps">${APP_STEPS.map(([k, t], i) => `<li class="${i < done || (a.status === 'adopted' && i === 5) ? 'done' : ''} ${i === cur ? 'cur' : ''}"><i>${(i < done || (a.status === 'adopted' && i === 5)) ? ic('check', 12) : i + 1}</i><span>${t}</span></li>`).join('')}</ol>`;
}
function appActions(a) {
  const early = ['submitted', 'first_passed', 'interview', 'home_check'].includes(a.status);
  const canResubmit = ['rejected', 'withdrawn'].includes(a.status) && (a.resubmit_count || 0) < 3;
  return `<div class="aacts"><button class="btn ghost sm" data-app-collab="${a.id}">协议 / 跟进 / 留言</button>${early ? `<button class="btn ghost sm" data-app-withdraw="${a.id}">撤回申请</button>` : ''}${canResubmit ? `<button class="btn sm" data-app-resubmit="${a.id}">重新提交</button>` : ''}</div>`;
}
function vMyApps() {
  return `<section class="sec"><span class="idx">APPLICATIONS</span><h2>我的领养申请</h2>
  <div class="applist" style="margin-top:20px">${S.myapps.map(a => { const an = S.all.find(x => x.id === a.animal_id); const snap = parseSnapshot(a) || S.profile; return `<article class="appcard panel">
    <div class="ah">${an && an.photo ? `<img src="${ph(an.photo)}" alt="">` : `<span class="athumb">${PAW}</span>`}<div class="ahinfo"><h3>${an ? esc(an.name) : '动物 #' + a.animal_id}</h3><div class="meta">编号 ${a.id} · ${esc(a.created_at || '')}</div></div><span class="st ${a.status}">${STATUS_NAME[a.status] || a.status}</span></div>
    ${appTimeline(a)}
    <details class="asnap"><summary>申请理由与档案快照</summary><p class="areason"><b>领养理由：</b>${esc(a.reason || '希望领养')}</p>${profileRows(snap)}</details>
    ${appActions(a)}
  </article>`; }).join('') || '<div class="panel empty">还没有申请，去 <a href="#/animals">待领养列表</a> 看看吧</div>'}</div></section>`;
}
function vLeads() { return `<section class="sec"><div class="sechead"><div><span class="idx">RESCUE</span><h2>求助线索大厅</h2></div>${S.role === 'citizen' || S.role === 'guest' || S.role === 'none' ? '<button class="btn" id="newLead">上报线索</button>' : ''}</div><div class="panel"><table><thead><tr><th>分类</th><th>紧急度</th><th>城市</th><th>地点</th><th>状态</th><th></th></tr></thead><tbody>${S.leads.map(l => `<tr><td>${esc(l.category)}</td><td><span class="urg ${l.urgency}">${esc(l.urgency)}</span></td><td>${esc(l.city)}</td><td>${esc(l.address)}</td><td><span class="st ${l.status}">${STATUS_NAME[l.status] || l.status}</span></td><td>${(S.role === 'org' || S.role === 'admin') && l.status === 'approved' ? `<button class="btn ghost sm" data-claim="${l.id}">认领</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">暂无线索</td></tr>'}</tbody></table></div></section>`; }
function vOrgAnimal() { return `<section class="sec"><span class="idx">PUBLISH</span><h2>发布待领养动物</h2><div class="panel form pubform" style="margin-top:20px">
  <label>名字<input id="aName" placeholder="例如：黄嘻嘻"></label>
  <label>物种<select id="aSpecies"><option>猫</option><option>狗</option></select></label>
  <label>品种<input id="aBreed" placeholder="例如：中华田园猫"></label>
  <label>年龄<input id="aAge" placeholder="例如：1岁"></label>
  <label>性别<select id="aGender"><option>母</option><option>公</option></select></label>
  <label>估算体型<select id="aSize"><option value="">按品种/描述估算</option><option>小型</option><option>中型</option><option>中大型</option></select></label>
  <label>所在城市<input id="aCity" placeholder="默认机构城市"></label>
  <label>照护难度<select id="aCare"><option>低</option><option selected>中</option><option>高</option></select></label>
  <label>预估月开销(元)<input type="number" id="aCost" value="500"></label>
  <label>性格标签<input id="aTags" placeholder="亲人,安静,粘人"></label>
  <label class="ck"><input type="checkbox" class="sw" id="aNeutered">已绝育</label>
  <label class="ck"><input type="checkbox" class="sw" id="aVaccinated">已免疫</label>
  <label class="full">健康说明<input id="aHealth" placeholder="驱虫、伤病、特殊照护需求等"></label>
  <label class="full">救助故事 / 简介<textarea id="aDescr" placeholder="它的来历、性格、适合的家庭……"></textarea></label>
  <div class="full media-uploader">
    <label>动物照片（必传，最多 9 张）
      <input type="file" id="aPhotos" accept="image/jpeg,image/png,image/webp,image/gif" multiple ${S.publishMedia.uploading ? 'disabled' : ''}>
    </label>
    <div class="media-preview" id="photoPreview">${publishPhotoPreview()}</div>
    <label>介绍视频（可选，MP4/WebM/MOV，最大 100MB）
      <input type="file" id="aVideo" accept="video/mp4,video/webm,video/quicktime" ${S.publishMedia.uploading ? 'disabled' : ''}>
    </label>
    <div class="media-preview" id="videoPreview">${publishVideoPreview()}</div>
    <p class="meta">照片和视频会随审核单提交给管理员；未上传照片不能提交。</p>
  </div>
  <div class="full"><button class="btn" id="pubAnimal" ${S.publishMedia.uploading ? 'disabled' : ''}>${S.publishMedia.uploading ? '媒体上传中…' : '提交审核'}</button><p class="meta">先审后发：管理员通过后上架；绝育/免疫会同时写入结构化字段与健康说明。</p></div>
</div></section>`; }
function publishPhotoPreview() {
  const m = S.publishMedia;
  return m.photos.map((url, i) => `<span class="media-chip"><img src="${ph(url)}" alt="待审核照片${i + 1}"><button type="button" data-remove-photo="${i}" aria-label="移除照片">×</button>${i === 0 ? '<em>封面</em>' : ''}</span>`).join('');
}
function publishVideoPreview() {
  const m = S.publishMedia;
  if (!m.video_url) return '';
  return `<span class="media-chip video"><video src="${ph(m.video_url)}" controls preload="metadata"></video><button type="button" data-remove-video aria-label="移除视频">×</button><em>介绍视频</em></span>`;
}
function orgAppActions(a, compact = true) {
  const active = ['submitted', 'first_passed', 'interview', 'home_check', 'signing'].includes(a.status);
  return `<div class="rowacts">
    <button class="btn ghost sm" data-appdetail="${a.id}">详情</button>
    <button class="btn ghost sm" data-org-collab="${a.id}">协议/记录</button>
    ${active && FLOW[a.status] ? `<button class="btn sm" data-trans="${a.id}" data-action="next">${STATUS_NAME[FLOW[a.status]] || '推进'}</button>` : ''}
    ${active ? `<button class="btn danger sm" data-trans="${a.id}" data-action="reject">驳回</button>` : ''}
    ${compact ? '' : ''}
  </div>`;
}
function openOrgAppDetail(id) {
  const a = S.orgapps.find(x => x.id === id); if (!a) return;
  const an = a.animal || {}; const p = parseSnapshot(a) || a.profile;
  const dlg = openDlg(`<div class="adetail">
    <div class="ad-head">
      ${an.photo ? `<img src="${ph(an.photo)}" alt="">` : `<span class="athumb lg">${PAW}</span>`}
      <div><span class="idx">APPLICATION #${a.id}</span><h3>${esc(an.name || '动物 #' + a.animal_id)}</h3><div class="meta">${esc(a.applicant?.nickname || a.user_id)} · ${esc(a.created_at || '')}</div></div>
      <span class="st ${a.status}">${STATUS_NAME[a.status] || a.status}</span>
    </div>
    ${appTimeline(a)}
    <div class="ad-grid">
      <section><h4>领养理由</h4><p class="areason">${esc(a.reason || '希望领养')}</p>${a.reject_reason ? `<div class="arej"><b>驳回原因</b><span>${esc(a.reject_reason)}</span></div>` : ''}</section>
      <section><h4>${a.profile_snapshot ? '申请时档案快照' : '申请人当前档案'}</h4>${profileRows(p)}</section>
    </div>
    <div class="drow">${orgAppActions(a, false)}<button class="btn ghost" id="dClose">关闭</button></div>
  </div>`);
  $('dClose').onclick = closeDlg;
  dlg.querySelectorAll('[data-trans]').forEach(b => b.onclick = () => {
    const act = b.dataset.action;
    closeDlg();
    if (act === 'reject') openAppRejectDialog(a);
    else trans(a, act);
  });
}
function followupDate(value) { return value ? String(value).replace('T', ' ').slice(0, 10) : '待安排'; }
function followupPanelHTML() {
  const tasks = S.followups || [];
  if (!tasks.length) return '';
  const meta = {
    overdue: ['已逾期', 'danger'],
    due_soon: ['3天内到期', 'warn'],
    scheduled: ['已排期', 'ok'],
  };
  return `<section class="panel followup-panel" id="followupPanel">
    <div class="followup-head"><div><h3>领养回访待办</h3><p>首次回访默认在领养后 7 天；每次登记回访后自动顺延 30 天。</p></div><b>${tasks.length}</b></div>
    <div class="followup-list">${tasks.map(t => {
      const [label, tone] = meta[t.urgency] || meta.scheduled;
      const photo = t.animal_photo || t.photo;
      return `<article class="followup-item ${t.urgency}">
        ${photo ? `<img src="${ph(photo)}" alt="">` : `<span class="athumb sm">${PAW}</span>`}
        <div class="followup-main"><b>${esc(t.animal_name || `动物 #${t.animal_id}`)}</b><span>${esc(t.applicant_name || t.user_id)} · #${t.id}</span><p>${esc(t.latest_result || (t.last_followup_at ? '已完成回访' : '等待首次回访'))}</p></div>
        <div class="followup-date"><em class="fu-badge ${tone}">${label}</em><b>${followupDate(t.due_at)}</b><span>上次：${followupDate(t.last_followup_at)}</span></div>
        <button class="btn sm" type="button" data-org-collab="${t.id}">登记回访</button>
      </article>`;
    }).join('')}</div>
  </section>`;
}
function vOrgApps() { return `<section class="sec"><span class="idx">PROCESS</span><h2>领养申请处理</h2>
  ${followupPanelHTML()}
  <div class="panel" style="margin-top:20px"><table class="orgtable"><thead><tr><th>编号</th><th>动物</th><th>申请人</th><th>城市</th><th>状态</th><th>提交时间</th><th>操作</th></tr></thead>
  <tbody>${S.orgapps.map(a => `<tr>
    <td>#${a.id}</td>
    <td><button class="linkbtn" data-appdetail="${a.id}">${a.animal?.photo ? `<img class="mini-animal" src="${ph(a.animal.photo)}" alt="">` : ''}${esc(a.animal?.name || '动物 #' + a.animal_id)}</button></td>
    <td>${esc(a.applicant?.nickname || a.user_id)}</td>
    <td>${esc(parseSnapshot(a)?.city || a.profile?.city || '—')}</td>
    <td><span class="st ${a.status}">${STATUS_NAME[a.status] || a.status}</span></td>
    <td class="meta">${esc(a.created_at || '')}</td>
    <td>${orgAppActions(a)}</td>
  </tr>`).join('') || '<tr><td colspan="7" class="empty">暂无申请</td></tr>'}</tbody></table></div></section>`; }
function reviewTarget(r) {
  const t = r.target;
  if (r.target_type === 'animal' && t) {
    const photo = t.photos?.[0] || t.photo_url || t.photo;
    return `<div class="review-target">${photo ? `<img src="${ph(photo)}" alt="">` : `<span class="athumb">${PAW}</span>`}<div><b>${esc(t.name)}</b><p>${esc(t.species || '')} · ${esc(t.breed || '')} · ${esc(t.city || '')}</p><p class="meta">${esc(t.descr || '')}</p>${t.video_url ? `<video src="${ph(t.video_url)}" controls preload="metadata"></video>` : ''}</div></div>`;
  }
  if (r.target_type === 'lead' && t) return `<div class="review-text"><b>${esc(t.category || '救助线索')} · ${esc(t.urgency || '')}</b><p>${esc(t.city || '')} ${esc(t.address || '')}</p><p>${esc(t.descr || '')}</p></div>`;
  if (r.target_type === 'org' && t) return `<div class="review-text"><b>${esc(t.name || '机构')}</b><p>${esc(t.city || '')} ${esc(t.address || '')}</p><p>${esc(t.intro || '')}</p></div>`;
  return `对象 #${r.target_id}`;
}
function vReview() { return `<section class="sec"><span class="idx">REVIEW</span><h2>内容审核队列</h2><div class="panel review-panel" style="margin-top:20px">${S.reviews.map(r => `<article class="review-card">
  <div class="review-head"><span class="tag">${{ animal: '动物档案', lead: '救助线索', org: '机构资质' }[r.target_type] || r.target_type} #${r.target_id}</span><span class="meta">${esc(r.created_at || '')}</span></div>
  ${reviewTarget(r)}
  <div class="review-actions"><button class="btn sm" data-decide="${r.id}" data-pass="1">审核通过</button><button class="btn ghost sm" data-decide="${r.id}" data-pass="0">驳回并填写原因</button></div>
</article>`).join('') || emptyState('审核队列已清空', '新发布的动物、线索和机构申请会出现在这里')}</div></section>`; }
function donut(data, colors) { const tot = data.reduce((t, d) => t + d.c, 0) || 1; let acc = 0; const segs = data.map((d, i) => { const a0 = acc / tot * 360; acc += d.c; const a1 = acc / tot * 360; const large = a1 - a0 > 180 ? 1 : 0; const r = 70, cx = 90, cy = 90; const p0 = [cx + r * Math.cos((a0 - 90) * Math.PI / 180), cy + r * Math.sin((a0 - 90) * Math.PI / 180)]; const p1 = [cx + r * Math.cos((a1 - 90) * Math.PI / 180), cy + r * Math.sin((a1 - 90) * Math.PI / 180)]; return `<path d="M${cx},${cy} L${p0} A${r},${r} 0 ${large} 1 ${p1} Z" fill="${colors[i % colors.length]}"/>`; }).join(''); return `<svg width="180" height="180" viewBox="0 0 180 180">${segs}<circle cx="90" cy="90" r="42" fill="#FFFDF8"/><text x="90" y="96" text-anchor="middle" font-size="22" font-weight="800" fill="#123B2C">${tot}</text></svg>`; }
function hbar(data, colors) { const max = Math.max(...data.map(d => d.c), 1); return `<div class="dims">${data.map((d, i) => `<div class="dim"><span class="dl" style="width:80px">${esc(d.label)}</span><span class="bar"><i data-w="${d.c / max * 100}" style="background:${colors[i % colors.length]}"></i></span><span class="dv">${d.c}</span></div>`).join('')}</div>`; }
function funnelData(byStatus = []) {
  const total = byStatus.reduce((sum, x) => sum + x.c, 0);
  const stageKeys = ['submitted', 'first_passed', 'interview', 'home_check', 'signing', 'adopted'];
  const rank = { submitted: 0, first_passed: 1, interview: 2, home_check: 3, signing: 4, adopted: 5, followup: 5, archived: 5 };
  return stageKeys.map((key, i) => {
    const count = i === 0 ? total : byStatus.reduce((sum, x) => sum + ((rank[x.status] ?? -1) >= i ? x.c : 0), 0);
    return { key, label: STATUS_NAME[key], count, rate: total ? count / total * 100 : 0, stepRate: i === 0 || !funnelPrevCount(i) ? null : count / funnelPrevCount(i) * 100 };
    function funnelPrevCount(index) {
      if (index === 1) return total;
      const prevKey = stageKeys[index - 1];
      return byStatus.reduce((sum, x) => sum + ((rank[x.status] ?? -1) >= index - 1 ? x.c : 0), 0) || (prevKey === 'submitted' ? total : 0);
    }
  });
}
function funnelHTML(byStatus) {
  const rows = funnelData(byStatus); const top = Math.max(...rows.map(r => r.count), 1);
  return `<div class="funnel">${rows.map((r, i) => `<div class="frow">
    <span class="flabel"><i>${i + 1}</i>${r.label}</span>
    <span class="ftrack"><b data-w="${r.count / top * 100}" style="width:${Math.max(r.count ? 4 : 0, r.count / top * 100)}%"></b></span>
    <span class="fnum">${r.count}</span>
    <em>${i === 0 ? '总申请' : `留存 ${r.rate.toFixed(0)}%`}</em>
  </div>`).join('')}</div><p class="meta">漏斗按当前所处阶段统计；驳回、撤回申请计入总申请，但不计入后续通过阶段。</p>`;
}
function vStats() { const s = S.stats || { byStatus: [], bySpecies: [], byCare: [] }; const C = ['#2F9E6E', '#D98E32', '#C4553B', '#123B2C', '#6FC79C', '#7A857C'];
  const adopted = s.byStatus.filter(x => ['adopted', 'followup', 'archived'].includes(x.status)).reduce((n, x) => n + x.c, 0);
  const totalApps = s.byStatus.reduce((n, x) => n + x.c, 0);
  const conversion = totalApps ? (adopted / totalApps * 100).toFixed(1) : '0.0';
  return `<section class="sec"><span class="idx">DASHBOARD</span><h2>运营看板</h2>
  <div class="band" style="margin:20px 0"><div class="cell"><div class="num" data-count="${S.counts?.leads ?? 0}">0</div><div class="lbl">求助线索</div></div><div class="cell"><div class="num" data-count="${S.counts?.animals ?? 0}">0</div><div class="lbl">动物档案</div></div><div class="cell"><div class="num" data-count="${S.counts?.adopted ?? 0}">0</div><div class="lbl">完成领养</div></div><div class="cell"><div class="num" data-count="${S.counts?.apps ?? 0}">0</div><div class="lbl">领养申请</div></div><div class="cell"><div class="num">${conversion}%</div><div class="lbl">申请领养转化率</div></div></div>
  <div class="charts"><div class="chart wide"><h4>领养转化漏斗</h4>${funnelHTML(s.byStatus)}</div>
  <div class="chart"><h4>物种构成</h4>${donut(s.bySpecies.map(d => ({ ...d, label: d.species })), C)}<div class="legend">${s.bySpecies.map((d, i) => `<span><i style="background:${C[i % C.length]}"></i>${esc(d.species)} ${d.c}</span>`).join('')}</div></div>
  <div class="chart"><h4>照护难度分布</h4>${hbar(s.byCare.map(d => ({ label: d.care_level, c: d.c })), C)}</div>
  <div class="chart"><h4>申请状态分布</h4>${hbar(s.byStatus.map(d => ({ label: STATUS_NAME[d.status] || d.status, c: d.c })), C)}</div></div></section>`;
}
function vCms() {
  const h = S.home || DEFAULT_HOME;
  const a = S.editingArticleId ? S.adminArticles.find(x => x.id === S.editingArticleId) : null;
  const animalOptions = S.all.filter(x => x.status === 'available').map(x => `<option value="${x.id}" ${+h.featured_animal_id === x.id ? 'selected' : ''}>#${x.id} ${esc(x.name)}</option>`).join('');
  return `<section class="sec"><span class="idx">CMS</span><h2>首页内容管理</h2>
  <div class="cms-grid">
    <form class="panel form cms-form" id="homeForm">
      <h3>首屏文案与精选动物</h3>
      <label>顶部公告（留空不显示）<input id="homeNotice" value="${esc(h.notice || '')}" placeholder="例如：本周六开放日，可预约面对面互动"></label>
      <label>眉标<input id="homeKicker" value="${esc(h.kicker || '')}"></label>
      <label>主标题第一行（可用换行）<textarea id="homeLine1">${esc(h.title_line1 || '')}</textarea></label>
      <div class="cms-pair"><label>强调字<input id="homeAccent" value="${esc(h.title_accent || '')}"></label><label>结尾<input id="homeLine2" value="${esc(h.title_line2 || '')}"></label></div>
      <label>简介<textarea id="homeSubtitle">${esc(h.subtitle || '')}</textarea></label>
      <div class="cms-pair"><label>主按钮<input id="homePrimary" value="${esc(h.primary_cta || '')}"></label><label>次按钮<input id="homeSecondary" value="${esc(h.secondary_cta || '')}"></label></div>
      <label>本周之星
        <select id="homeFeatured"><option value="">自动选择有照片的动物</option>${animalOptions}</select>
      </label>
      <button class="btn" id="saveHome" type="submit">保存首页配置</button>
    </form>
    <form class="panel form cms-form" id="articleForm">
      <h3>${a ? `编辑资讯 #${a.id}` : '发布首页资讯 / 公告'}</h3>
      <input type="hidden" id="artId" value="${a?.id || ''}">
      <label>标题<input id="artTitle" value="${esc(a?.title || '')}" placeholder="例如：冬季救助物资募集公告"></label>
      <div class="cms-pair"><label>分类<input id="artCategory" value="${esc(a?.category || '平台公告')}"></label><label>阅读分钟<input id="artReadMin" type="number" min="1" value="${a?.read_min || 5}"></label></div>
      <label>摘要<textarea id="artSummary" placeholder="首页资讯列表展示的一段话">${esc(a?.summary || '')}</textarea></label>
      <label>正文<textarea id="artBody" placeholder="资讯详情正文">${esc(a?.body || a?.content || '')}</textarea></label>
      <label>封面图（可选）<input type="file" id="artCoverFile" accept="image/*"><input type="hidden" id="artCover" value="${esc(a?.cover || '')}"></label>
      <div id="artCoverPreview" class="media-preview">${a?.cover ? `<span class="media-chip"><img src="${ph(a.cover)}" alt=""></span>` : ''}</div>
      <div class="cms-pair cms-options"><label class="ck"><input type="checkbox" class="sw" id="artTop" ${a?.top ? 'checked' : ''}>置顶</label><label>状态<select id="artStatus"><option value="published" ${a?.status !== 'draft' ? 'selected' : ''}>发布</option><option value="draft" ${a?.status === 'draft' ? 'selected' : ''}>草稿</option></select></label></div>
      <div class="form-actions"><button class="btn" id="saveArticle" type="submit">${a ? '保存修改' : '发布资讯'}</button><button class="btn ghost" id="resetArticle" type="button">清空表单</button></div>
    </form>
  </div>
  <div class="panel" style="margin-top:20px"><h3>已发布 / 草稿资讯</h3><div class="cms-list">${S.adminArticles.map(x => `<article><div><b>${x.top ? '【置顶】' : ''}${esc(x.title)}</b><p>${esc(x.summary || x.body || '')}</p><span class="meta">${esc(x.category)} · ${x.status === 'published' ? '已发布' : '草稿'} · ${x.views || 0} 阅读</span></div><span class="rowacts"><button class="btn ghost sm" data-art-edit="${x.id}">编辑</button><button class="btn danger sm" data-art-del="${x.id}">删除</button></span></article>`).join('') || '<div class="empty">暂无资讯</div>'}</div></div>
  </section>`;
}
function vGuard() {
  const portal = S.guardPortal === 'admin' ? '管理员后台' : S.guardPortal === 'org' ? '机构工作台' : '登录后';
  return `<section class="sec guard-panel"><span class="idx">ACCESS</span><h2>暂时无法进入该页面</h2>
    <div class="panel guard-card"><div class="guard-icon">${ic('brief', 28)}</div>
    <p>该区域属于${portal}。后端接口仍会独立校验权限，不会展示或保存越权数据。</p>
    <div class="form-actions"><a class="btn" href="#/home">返回首页</a><button class="btn ghost" id="guardSwitch">切换账号</button></div>
    </div></section>`;
}
const VIEWS = { home: vHome, animals: vAnimals, animal: vDetail, match: vMatch, science: vScience, article: vArticle, news: vNews, profile: vProfile, myapps: vMyApps, leads: vLeads, organimal: vOrgAnimal, orgapps: vOrgApps, review: vReview, cms: vCms, stats: vStats };

/* ---------- 渲染 / 动效 ---------- */
let root = null;
function initCarousel() {
  clearInterval(window.__heroTimer);
  const slides = [...document.querySelectorAll('.hero .slide')]; if (!slides.length) return;
  let idx = 0;
  const show = i => { idx = (i + slides.length) % slides.length; slides.forEach((s, k) => s.classList.toggle('on', k === idx)); document.querySelectorAll('.hdot').forEach((d, k) => d.classList.toggle('on', k === idx)); };
  const arm = () => { clearInterval(window.__heroTimer); window.__heroTimer = setInterval(() => show(idx + 1), 5000); };
  document.querySelectorAll('[data-slide]').forEach(b => b.addEventListener('click', () => { show(idx + (+b.dataset.slide)); arm(); }));
  document.querySelectorAll('[data-dot]').forEach(d => d.addEventListener('click', () => { show(+d.dataset.dot); arm(); }));
  const hero = document.querySelector('.hero');
  hero.addEventListener('pointerenter', () => clearInterval(window.__heroTimer));
  hero.addEventListener('pointerleave', arm);
  arm();
}
/* 趣味：标题解码揭示（Magic UI text-animate 等价） */
function scramble(el) {
  if (el.dataset.done) return; el.dataset.done = '1';
  const target = el.textContent; if (document.hidden || matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  const pool = '领养匹配归家▮▯·+*／'; const t0 = performance.now(); const dur = 700;
  const step = n => { const k = Math.min(1, (n - t0) / dur); const keep = Math.floor(target.length * k);
    el.textContent = target.slice(0, keep) + [...target.slice(keep)].map(c => c === ' ' || c === '，' ? c : pool[Math.floor(Math.random() * pool.length)]).join('');
    if (k < 1) requestAnimationFrame(step); else el.textContent = target; };
  requestAnimationFrame(step);
}
/* 趣味：彩带 confetti（申请提交 / 审核通过时） */
function confetti() {
  if (matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  const cv = document.createElement('canvas'); cv.id = 'confetti'; document.body.appendChild(cv);
  const ctx = cv.getContext('2d'); cv.width = innerWidth; cv.height = innerHeight;
  const cols = ['#35B583', '#7FD6AE', '#E3B054', '#E2705A', '#E9E4D8'];
  const ps = Array.from({ length: 140 }, () => ({ x: innerWidth / 2 + (Math.random() - .5) * innerWidth * .5, y: innerHeight * .35, vx: (Math.random() - .5) * 9, vy: -Math.random() * 11 - 3, w: 6 + Math.random() * 6, h: 4 + Math.random() * 6, r: Math.random() * Math.PI, vr: (Math.random() - .5) * .3, c: cols[Math.floor(Math.random() * cols.length)] }));
  const t0 = performance.now();
  const tick = n => { const t = (n - t0) / 1000; ctx.clearRect(0, 0, cv.width, cv.height);
    ps.forEach(p => { p.vy += .28; p.x += p.vx; p.y += p.vy; p.r += p.vr; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.globalAlpha = Math.max(0, 1 - t / 2.4); ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore(); });
    if (t < 2.5) requestAnimationFrame(tick); else cv.remove(); };
  requestAnimationFrame(tick);
}
/* 滚轮驱动影片：有 film.mp4 时 scrub 视频 currentTime，否则用真实照片帧兜底 */
const FILM_CAPS = ['它曾在街头流浪，直到一束暖光照进来。', '窗台边的陪伴，从一次轻挠开始。', '黄昏的公园里，它扑进了家人的怀里。'];
const FILM_POSTERS = ['animals/a05.jpg', 'animals/a14.jpg', 'animals/a08.jpg'];
function initFilm() {
  const sec = document.querySelector('.filmsec'); if (!sec) return;
  const v = sec.querySelector('video'); const play = sec.querySelector('[data-play]'); const cap = sec.querySelector('[data-filmcap]');
  const FILES = ['film.mp4', 'film2.mp4', 'film3.mp4'];
  const sync = () => { play.style.display = v.paused ? '' : 'none'; };
  v.addEventListener('play', sync); v.addEventListener('pause', sync); v.addEventListener('ended', sync);
  play.onclick = () => { v.play(); };
  v.addEventListener('click', () => { if (v.paused) v.play(); });
  sec.querySelectorAll('.fsw').forEach((b, i) => b.onclick = () => {
    sec.querySelectorAll('.fsw').forEach((x, k) => x.classList.toggle('on', k === i));
    v.pause(); v.poster = staticUrl(FILM_POSTERS[i]); v.src = staticUrl(FILES[i]); sync(); if (cap) cap.textContent = FILM_CAPS[i];
  });
  sync();
}
function render() {
  root.innerHTML = shell();
  const v = document.getElementById('view');
  v.innerHTML = S.routeLoading
    ? '<div class="boot" role="status" aria-live="polite"><div class="spin"></div><p>正在加载…</p></div>'
    : S.routeBlocked
      ? vGuard()
      : (VIEWS[S.route] || vHome)();
  v.classList.remove('enter'); void v.offsetWidth; v.classList.add('enter');
  bind();
  initFun();
  const fx = () => {
    v.querySelectorAll('[data-count]').forEach(el => countUp(el, parseFloat(el.dataset.count)));
    v.querySelectorAll('.bar i').forEach(el => { el.style.width = (el.dataset.w || 0) + '%'; });
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: .1 });
    v.querySelectorAll('.reveal').forEach(el => {
      const r = el.getBoundingClientRect();
      if (r.top < innerHeight && r.bottom > 0) el.classList.add('in'); else io.observe(el);
    });
    v.querySelectorAll('.grid .reveal,.mgrid .reveal,.sci .reveal,.steps .reveal').forEach((el, i) => { el.style.transitionDelay = (i % 8) * 55 + 'ms'; });
    v.querySelectorAll('.sechead h2,.phead h1').forEach(el => { const r = el.getBoundingClientRect(); if (r.top < innerHeight && r.bottom > 0) scramble(el); });
  };
  fx(); setTimeout(fx, 400);
  initCarousel();
  initFilm();
  if (S._lastRoute !== S.route) { window.scrollTo({ top: 0 }); S._lastRoute = S.route; }
}
function countUp(el, t) { const dec = String(t).includes('.') ? 1 : 0; el.textContent = t.toFixed(dec); if (document.hidden) return; const t0 = performance.now(); const step = n => { const k = Math.min(1, (n - t0) / 950); const e = 1 - Math.pow(1 - k, 3); el.textContent = (t * e).toFixed(dec); if (k < 1) requestAnimationFrame(step); }; requestAnimationFrame(step); }
const $ = id => document.getElementById(id); const val = id => $(id)?.value ?? ''; const ck = id => $(id)?.checked ? 1 : 0;
function bind() {
  document.querySelectorAll('.acard,.mcard,.scard,.feature,.chart').forEach(c => { if (!c.querySelector(':scope > .glare')) c.insertAdjacentHTML('beforeend', '<i class="glare"></i>'); });
  const on = (s, ev, fn) => document.querySelectorAll(s).forEach(el => el.addEventListener(ev, fn));
  on('#fSpecies', 'change', e => { S.filter.species = e.target.value; deriveAnimalList(); render(); writeAnimalQuery(); });
  on('#fCity', 'change', e => { S.filter.city = e.target.value; deriveAnimalList(); render(); writeAnimalQuery(); });
  on('#fQ', 'change', e => { S.q = e.target.value; deriveAnimalList(); render(); writeAnimalQuery(); });
  const facetMap = { fGender: 'gender', fCare: 'care', fNeutered: 'neutered', fVaccinated: 'vaccinated', fSize: 'size', fWindow: 'window' };
  Object.keys(facetMap).forEach(id => on('#' + id, 'change', e => { S.filter[facetMap[id]] = e.target.value; render(); writeAnimalQuery(); }));
  on('#fReset', 'click', () => { applySearchState(); deriveAnimalList(); render(); writeAnimalQuery(); });
  on('#fFav', 'click', () => { S.favOnly = !S.favOnly; render(); writeAnimalQuery(); });
  on('#saveSearch', 'click', saveCurrentSearch);
  on('[data-search-apply]', 'click', e => applySavedSearch(+e.currentTarget.dataset.searchApply));
  on('[data-search-del]', 'click', e => { e.stopPropagation(); removeSavedSearch(+e.currentTarget.dataset.searchDel); });
  on('[data-share]', 'click', async e => {
    const url = location.href;
    try {
      if (navigator.share) await navigator.share({ title: document.title, url });
      else { await navigator.clipboard.writeText(url); toast('动物链接已复制', 'ok', '可分享给朋友或发到救助群'); }
    } catch { toast('复制失败，请手动复制地址栏链接', 'err'); }
  });
  on('[data-cmp]', 'click', e => {
    e.preventDefault(); e.stopPropagation();
    const changed = toggleCompare(+e.currentTarget.dataset.cmp);
    if (changed === null) return;
    toast(changed ? '已加入对比栏' : '已移出对比');
    render();
  });
  on('[data-cmp-remove]', 'click', e => { setCompare(getCompare().filter(id => id !== +e.currentTarget.dataset.cmpRemove)); render(); });
  on('#cmpClear', 'click', () => { setCompare([]); render(); });
  on('#cmpGo', 'click', openCompare);
  on('[data-bell]', 'click', e => { e.stopPropagation(); S.nopen = !S.nopen; S.amenu = false; render(); });
  on('#nReadAll', 'click', readAllNotifs);
  on('[data-nid]', 'click', e => { const n = S.notifs.find(x => x.id === +e.currentTarget.dataset.nid); if (n) readNotif(n); });
  on('[data-fav]', 'click', e => {
    e.preventDefault(); e.stopPropagation();
    const id = +e.currentTarget.dataset.fav; const added = toggleFav(id);
    if (added) {
      const r = e.currentTarget.getBoundingClientRect();
      for (let i = 0; i < 5; i++) { const b = document.createElement('span'); b.className = 'pawburst favburst'; b.innerHTML = FAV_SVG; b.style.left = (r.left + r.width / 2) + 'px'; b.style.top = (r.top + r.height / 2) + 'px'; b.style.setProperty('--dx', (Math.random() * 90 - 45) + 'px'); b.style.setProperty('--dy', (-40 - Math.random() * 60) + 'px'); document.body.appendChild(b); setTimeout(() => b.remove(), 900); }
      toast('已加入收藏');
    } else toast('已取消收藏');
    render();
  });
  on('#sciCat', 'change', e => { S.sciCat = e.target.value; render(); });
  on('#sciQ', 'change', e => { S.sciQ = e.target.value; render(); });
  on('[data-apply]', 'click', e => { if (needLogin()) return; const id = +e.currentTarget.dataset.apply; const a = S.all.find(x => x.id === id) || S.detail || S.match?.items.find(m => m.animal.id === id)?.animal; if (a) openApplyDialog(a); });
  on('[data-cmd]', 'click', openCmd);
  on('[data-port]', 'click', e => { const r = e.currentTarget.dataset.port; if (!S.uid) { needLogin(); return; } if (!portOk(r)) { S.moreOpen = false; openPortDialog(r); return; } S.viewRole = r; S.moreOpen = false; render(); });
  on('#guardSwitch', 'click', () => { if (S.guardPortal) openPortDialog(S.guardPortal); else openLogin(); });
  on('[data-mmore]', 'click', () => { S.moreOpen = !S.moreOpen; render(); });
  on('[data-mclose]', 'click', () => { S.moreOpen = false; render(); });
  on('.msheet a', 'click', e => {
    S.moreOpen = false;
    const href = e.currentTarget.getAttribute('href') || '';
    if (href === location.hash) render();
  });
  on('#rematch', 'click', () => loadMatch().then(render));
  on('#fillExample', 'click', async () => { if (needLogin()) return; await saveProfile(EXAMPLE.profile); });
  on('#saveProfile', 'click', () => saveProfile({ city: val('pCity'), housing_type: val('pHousing'), sealed_window: ck('pSealed'), landlord_ok: ck('pLandlord'), hours_per_day: +val('pHours'), monthly_budget: +val('pBudget'), exp_years: +val('pExp'), family_agree: ck('pAgree'), no_allergy: ck('pAllergy'), has_infant: ck('pInfant'), cross_city_ok: 0, preferred_species: val('pSpecies'), pref_tags: val('pTags').split(',').map(x => x.trim()).filter(Boolean) }));
  on('#newLead', 'click', () => { if (needLogin()) return; openLeadDialog(); });
  on('[data-who]', 'click', () => { S.amenu = !S.amenu; S.nopen = false; render(); });
  on('[data-login]', 'click', () => openLogin());
  on('[data-newacc]', 'click', () => { S.amenu = false; openLogin(); });
  on('[data-logout]', 'click', doLogout);
  on('[data-acc]', 'click', e => doLogin(e.currentTarget.dataset.acc));
  on('[data-claim]', 'click', e => claim(S.leads.find(l => l.id === +e.currentTarget.dataset.claim)));
  on('#pubAnimal', 'click', () => publishAnimal({ name: val('aName'), species: val('aSpecies'), breed: val('aBreed'), age: val('aAge'), gender: val('aGender'), size: val('aSize'), city: val('aCity'), care_level: val('aCare'), monthly_cost: +val('aCost'), tags: val('aTags').split(',').map(x => x.trim()).filter(Boolean), neutered: ck('aNeutered'), vaccinated: ck('aVaccinated'), health: val('aHealth'), descr: val('aDescr'), photo: S.publishMedia.photo, photos: S.publishMedia.photos, video_url: S.publishMedia.video_url }));
  on('#aPhotos', 'change', e => uploadAnimalPhotos(e.target.files));
  on('#aVideo', 'change', e => uploadAnimalVideo(e.target.files?.[0]));
  on('[data-remove-photo]', 'click', e => removeAnimalPhoto(+e.currentTarget.dataset.removePhoto));
  on('[data-remove-video]', 'click', removeAnimalVideo);
  on('[data-gallery-photo]', 'click', e => switchGalleryPhoto(e.currentTarget.dataset.galleryPhoto));
  on('#homeForm', 'submit', saveHomeContent);
  on('#articleForm', 'submit', saveArticle);
  on('#resetArticle', 'click', resetArticleForm);
  on('#artCoverFile', 'change', e => uploadArticleCover(e.target.files?.[0]));
  on('[data-art-edit]', 'click', e => editArticle(+e.currentTarget.dataset.artEdit));
  on('[data-art-del]', 'click', e => deleteArticle(+e.currentTarget.dataset.artDel));
  on('[data-trans]', 'click', e => {
    const ap = S.orgapps.find(a => a.id === +e.currentTarget.dataset.trans);
    if (!ap) return;
    if (e.currentTarget.dataset.action === 'reject') openAppRejectDialog(ap);
    else trans(ap, e.currentTarget.dataset.action);
  });
  on('[data-appdetail]', 'click', e => openOrgAppDetail(+e.currentTarget.dataset.appdetail));
  on('[data-app-collab]', 'click', e => openCollabDialog(+e.currentTarget.dataset.appCollab, 'mine'));
  on('[data-org-collab]', 'click', e => openCollabDialog(+e.currentTarget.dataset.orgCollab, 'org'));
  on('[data-app-withdraw]', 'click', e => { const ap = S.myapps.find(a => a.id === +e.currentTarget.dataset.appWithdraw); if (ap) openWithdrawDialog(ap); });
  on('[data-app-resubmit]', 'click', e => resubmitApp(+e.currentTarget.dataset.appResubmit));
  on('[data-decide]', 'click', e => { const r = S.reviews.find(x => x.id === +e.currentTarget.dataset.decide); const pass = e.currentTarget.dataset.pass === '1'; if (pass) decide(r, true, ''); else openReasonDialog(r); });
}
let routeSeq = 0, detailSeq = 0, articleSeq = 0;
function routeHasImmediateData(r) {
  if (S.routeLoaded[r]) return true;
  switch (r) {
    case 'home': return !!(S.counts && S.all.length && S.articles.length);
    case 'animals': return S.all.length > 0;
    case 'match': return !!S.match;
    case 'profile': return S.profileLoaded;
    case 'leads': return S.leads.length > 0;
    case 'science': return S.articles.length > 0;
    case 'stats': return !!S.stats;
    default: return false;
  }
}
async function go(r) {
  const seq = ++routeSeq;
  const access = routeAccess(r);
  S.route = r;
  S.nopen = false;
  S.routeBlocked = !access.ok;
  S.guardPortal = access.portal || (access.login ? 'citizen' : '');
  S.routeLoading = access.ok && !routeHasImmediateData(r);
  render();
  if (!access.ok) {
    if (access.login) openLogin();
    else openPortDialog(access.portal);
    return;
  }
  try {
    const jobs = [];
    if (S.uid) jobs.push(loadNotifs().catch(() => {}));
    const loaders = {
      home: () => Promise.all([loadCounts(), loadAnimals(), loadArticles(), loadSiteContent()]),
      animals: loadAnimals,
      match: loadMatch,
      profile: loadProfile,
      myapps: async () => {
        if (!S.all.length) await loadAnimals();
        await Promise.all([loadMyApps(), loadProfile()]);
      },
      leads: loadLeads,
      science: loadArticles,
      orgapps: loadOrgApps,
      review: loadReviews,
      cms: async () => {
        if (!S.all.length) await loadAnimals();
        await Promise.all([loadSiteContent(), loadAdminArticles()]);
      },
      stats: loadStats
    };
    if (loaders[r]) jobs.push(Promise.resolve().then(loaders[r]));
    await Promise.all(jobs);
    if (seq !== routeSeq) return;
    S.routeLoaded[r] = true;
  } catch (err) {
    if (seq !== routeSeq) return;
    console.error('route load failed', r, err);
    toast('页面数据加载失败，请稍后重试', 'err');
  } finally {
    if (seq === routeSeq) {
      S.routeLoading = false;
      render();
    }
  }
}
async function parseHash() {
  S.moreOpen = false;
  const raw = (location.hash || '#/home').slice(2);
  const [path, query] = raw.split('?');
  const [r, id] = path.split('/');
  if (r === 'animals') applyAnimalQuery(query || '');
  if (r === 'animal' && id) {
    const animalId = +id;
    const seq = ++detailSeq;
    const cachedAnimal = S.all.find(a => a.id === animalId) || null;
    S.route = 'animal';
    S.detail = S.detail?.id === animalId ? S.detail : cachedAnimal;
    S.detailOrg = S.detailOrg?.id && S.detail?.org_id === S.detailOrg.id ? S.detailOrg : null;
    S.routeLoading = !S.detail;
    render();
    try {
      const [freshRaw, orgs] = await Promise.all([
        API_MODE ? api.get(`/animals/${animalId}`).catch(() => null) : one('SELECT * FROM animal WHERE id=?', [animalId]),
        loadOrganizations().catch(() => []),
        S.all.length ? Promise.resolve() : loadAnimals().catch(() => {})
      ]);
      if (seq !== detailSeq) return;
      const fresh = API_MODE ? normalizeAnimal(freshRaw) : freshRaw;
      S.detail = fresh || S.detail;
      const orgId = S.detail?.org_id;
      S.detailOrg = orgs.find(o => o.id === orgId) || null;
    } catch (err) {
      if (seq !== detailSeq) return;
      console.error('animal load failed', err);
      toast('动物详情加载失败，请稍后重试', 'err');
    } finally {
      if (seq === detailSeq) {
        S.routeLoading = false;
        render();
      }
    }
    return;
  }
  if (r === 'article' && id) {
    const articleId = +id;
    const seq = ++articleSeq;
    const cachedArticle = S.articles.find(a => a.id === articleId) || null;
    S.route = 'article';
    S.article = S.article?.id === articleId ? S.article : cachedArticle;
    S.routeLoading = !S.article;
    render();
    try {
      const fresh = API_MODE
        ? await api.get(`/articles/${articleId}`).catch(() => null)
        : await one('SELECT * FROM article WHERE id=?', [articleId]);
      if (seq !== articleSeq) return;
      S.article = fresh || S.article;
    } catch (err) {
      if (seq !== articleSeq) return;
      console.error('article load failed', err);
      toast('文章加载失败，请稍后重试', 'err');
    } finally {
      if (seq === articleSeq) {
        S.routeLoading = false;
        render();
      }
    }
    return;
  }
  go(VIEWS[r] ? r : 'home');
}
/* 趣味组件：点击爪印盖章 / 云吸计数 / 圆形进度回顶 */
function initFun() {
  const fine = matchMedia('(pointer:fine)').matches;
  const rm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pet = document.querySelector('[data-pet]');
  if (pet) {
    const nn = pet.querySelector('[data-petn]'); if (nn) nn.textContent = localStorage.getItem('petn') || 0;
    pet.onclick = () => {
      const n = +(localStorage.getItem('petn') || 0) + 1; localStorage.setItem('petn', n);
      if (nn) nn.textContent = n;
      pet.classList.remove('pop'); void pet.offsetWidth; pet.classList.add('pop');
      const r = pet.getBoundingClientRect();
      for (let i = 0; i < 6; i++) { const b = document.createElement('span'); b.className = 'pawburst'; b.innerHTML = PAW; b.style.left = (r.left + r.width / 2) + 'px'; b.style.top = r.top + 'px'; b.style.setProperty('--dx', (Math.random() * 140 - 70) + 'px'); b.style.setProperty('--dy', (-50 - Math.random() * 90) + 'px'); document.body.appendChild(b); setTimeout(() => b.remove(), 950); }
      toast('云吸 +1，它收到你的温柔了');
    };
  }
  const tt = document.querySelector('[data-totop]');
  if (tt) tt.onclick = () => window.scrollTo({ top: 0, behavior: 'smooth' });
  if (window.__funBound) return; window.__funBound = 1;
  if (fine && !rm) document.addEventListener('pointerdown', e => {
    if (e.target.closest('button,a,input,textarea,select')) return;
    const s = document.createElement('span'); s.className = 'pawstamp'; s.innerHTML = PAW;
    s.style.left = e.clientX + 'px'; s.style.top = e.clientY + 'px';
    document.body.appendChild(s); setTimeout(() => s.remove(), 850);
  }, { passive: true });
  window.addEventListener('scroll', () => {
    const t = document.querySelector('.totop'); if (!t) return;
    const h = document.documentElement; const p = h.scrollTop / ((h.scrollHeight - h.clientHeight) || 1);
    t.classList.toggle('show', h.scrollTop > 400);
    const c = t.querySelector('.tp'); if (c) { const C = 2 * Math.PI * 17; c.style.strokeDasharray = C; c.style.strokeDashoffset = C * (1 - p); }
  }, { passive: true });
}
function initMotion() {
  if (!matchMedia('(pointer:fine)').matches || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  document.body.classList.add('cur-on');
  const cur = document.createElement('div'); cur.id = 'cur';
  cur.innerHTML = '<i class="pawcur">' + CUR_PAW + '</i><i class="mood">' + CUR_HEART + '</i><i class="bub"><span>查看</span></i>';
  document.body.appendChild(cur);
  const paw = cur.querySelector('.pawcur'), bub = cur.querySelector('.bub');
  let mx = innerWidth / 2, my = innerHeight / 2, rx = mx, ry = my, tilt = 0, tiltT = 0, sc = 1, px = mx, py = my, lfx = mx, lfy = my, lft = 0, side = 1;
  const paint = () => { paw.style.left = mx + 'px'; paw.style.top = my + 'px'; paw.style.transform = 'translate(-50%,-50%) rotate(' + tilt.toFixed(1) + 'deg) scale(' + sc + ')'; };
  const loop = () => { rx += (mx - rx) * .18; ry += (my - ry) * .18; tiltT *= .86; tilt += (tiltT - tilt) * .25; bub.style.left = rx + 'px'; bub.style.top = ry + 'px'; paint(); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  const TILT = '.acard,.mcard,.scard,.feature,.chart', MAG = '.btn,.menu a,.avatar';
  let tiltEl = null, magEl = null, lastSt = '';
  addEventListener('pointermove', e => {
    mx = e.clientX; my = e.clientY;
    if (!(e.target.closest && e.target.closest('input,textarea,select'))) document.body.classList.remove('typing');
    const dx = mx - px, dy = my - py; px = mx; py = my;
    tiltT = Math.max(-26, Math.min(26, dx * 1.2));
    const now = performance.now();
    if (now - lft > 110 && Math.hypot(mx - lfx, my - lfy) > 52) {
      lft = now; lfx = mx; lfy = my; side = -side;
      const f = document.createElement('span'); f.className = 'footprint'; f.innerHTML = PAW;
      const ang = Math.atan2(dy, dx) * 180 / Math.PI + 90; const rad = ang * Math.PI / 180;
      f.style.left = (mx + Math.cos(rad) * 10 * side) + 'px'; f.style.top = (my + Math.sin(rad) * 10 * side) + 'px';
      f.style.setProperty('--rot', (ang + side * 16) + 'deg');
      document.body.appendChild(f); setTimeout(() => f.remove(), 760);
    }
    if (document.hidden) { bub.style.left = mx + 'px'; bub.style.top = my + 'px'; }
    paint();
    const t = e.target.closest ? e.target.closest(TILT) : null;
    if (t !== tiltEl) { if (tiltEl) { tiltEl.style.transform = ''; tiltEl.classList.remove('lit'); } tiltEl = t; if (t) t.classList.add('lit'); }
    if (t) { const r = t.getBoundingClientRect(); const px2 = (e.clientX - r.left) / r.width, py2 = (e.clientY - r.top) / r.height; t.style.setProperty('--gx', (px2 * 100) + '%'); t.style.setProperty('--gy', (py2 * 100) + '%'); t.style.transform = `perspective(900px) rotateX(${(0.5 - py2) * 5}deg) rotateY(${(px2 - 0.5) * 7}deg) translateY(-4px)`; }
    const m = e.target.closest ? e.target.closest(MAG) : null;
    if (m !== magEl) { if (magEl) magEl.style.transform = ''; magEl = m; }
    if (m) { const r = m.getBoundingClientRect(); m.style.transform = `translate(${(e.clientX - (r.left + r.width / 2)) * 0.12}px, ${(e.clientY - (r.top + r.height / 2)) * 0.18}px)`; }
    const view = e.target.closest ? e.target.closest('.acard,.scard') : null;
    const hot = e.target.closest ? e.target.closest('a,button,select,input,label.ck') : null;
    const st = view ? 'view' : hot ? 'hot' : '';
    if (st !== lastSt) {
      lastSt = st; sc = st === 'view' ? 1.28 : st === 'hot' ? 1.12 : 1;
      cur.classList.toggle('view', !!view); cur.classList.toggle('hot', !!hot && !view); paint();
    }
  }, { passive: true });
  addEventListener('pointerdown', () => { cur.classList.add('down'); sc = .78; paint(); });
  addEventListener('pointerup', () => { cur.classList.remove('down'); sc = lastSt === 'view' ? 1.28 : lastSt === 'hot' ? 1.12 : 1; paint(); });
  document.addEventListener('focusin', e => { if (e.target.matches && e.target.matches('input,textarea,select')) document.body.classList.add('typing'); });
  document.addEventListener('focusout', e => { if (e.target.matches && e.target.matches('input,textarea,select')) document.body.classList.remove('typing'); });
  document.addEventListener('pointerleave', () => { if (tiltEl) { tiltEl.style.transform = ''; tiltEl.classList.remove('lit'); } if (magEl) magEl.style.transform = ''; tiltEl = magEl = null; });
  addEventListener('click', e => {
    const b = e.target.closest ? e.target.closest('.btn') : null; if (!b) return;
    const r = b.getBoundingClientRect(); const s = document.createElement('span'); s.className = 'ripple';
    const d = Math.max(r.width, r.height) * 2; s.style.width = s.style.height = d + 'px';
    s.style.left = (e.clientX - r.left) + 'px'; s.style.top = (e.clientY - r.top) + 'px';
    b.appendChild(s); setTimeout(() => s.remove(), 650);
  });
}
let lastY = 0;
export async function mount(el) {
  root = el;
  el.style.setProperty('visibility', 'visible', 'important');
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  el.innerHTML = '<div class="wrap" style="padding-top:24px"><div class="sk" style="height:46vh"></div><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-top:18px"><div class="sk" style="height:120px"></div><div class="sk" style="height:120px"></div><div class="sk" style="height:120px"></div><div class="sk" style="height:120px"></div></div></div>';
  if (API_MODE) {
    session = { is_app_owner: false, user: {} };
  } else {
    const resp = await fetch('./_tiana/session', { credentials: 'same-origin', cache: 'no-store' });
    if (!resp.ok) { el.innerHTML = '<div class="boot">请重新登录 Tiana 后刷新。</div>'; return; }
    session = await resp.json();
  }
  await initDb(); await loadAccount(); if (S.uid) await loadNotifs();
  window.addEventListener('hashchange', parseHash);
  window.addEventListener('scroll', () => { const p = document.getElementById('progress'); if (p) { const h = document.documentElement; p.style.width = (h.scrollTop / (h.scrollHeight - h.clientHeight) * 100) + '%'; } document.querySelectorAll('.reveal:not(.in)').forEach(el => { const r = el.getBoundingClientRect(); if (r.top < innerHeight && r.bottom > 0) el.classList.add('in'); }); const y = scrollY; const top = document.querySelector('.top'); if (top) { if (y > lastY && y > 300) top.classList.add('hide'); else top.classList.remove('hide'); } lastY = y; if (window.__filmScrub) window.__filmScrub(); document.querySelectorAll('.sechead h2,.phead h1').forEach(el => { const r = el.getBoundingClientRect(); if (r.top < innerHeight && r.bottom > 0) scramble(el); }); }, { passive: true });
  parseHash();
  if (S.uid) loadNotifs().then(() => render()).catch(() => {});
  if (S.role === 'none') openLogin();
  const hideBoot = () => { const s = document.getElementById('tiana-startup'); if (s) s.remove(); };
  hideBoot(); setTimeout(hideBoot, 300); setTimeout(hideBoot, 1200);
  initMotion();
  addEventListener('keydown', e => { if (e.key === 'Escape') closeDlg(); });
}