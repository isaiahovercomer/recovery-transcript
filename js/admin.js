// 管理後台：金鑰、模型、全體月上限、價格、使用者核准
import { h, toast, confirmBox } from './ui.js';
import { api, loadMe, currentUser, googleButton, lineLogin, resumeLineLogin, logout } from './auth.js';
import { VERSION as APP_VERSION } from './version.js';

const ADMIN_VERSION = '1.1.0';
const $main = () => document.getElementById('main');
let S = null; // 後端狀態

const KEYS = [
  { k: 'gemini', name: 'Gemini（必填）', ph: 'AIza…', url: 'https://aistudio.google.com/apikey', hint: '綱要辨識、逐字稿、校正、翻譯、標註都用它。要用 Gemini 4 Neon 需在 AI Studio 綁定帳單。' },
  { k: 'groq', name: 'Groq（選填，免費語音辨識）', ph: 'gsk_…', url: 'https://console.groq.com/keys', hint: '只用在「逐字辨識」。免費，但每小時、每天的錄音長度有限。' },
  { k: 'anthropic', name: 'Claude（選填，書報原文搜尋）', ph: 'sk-ant-…', url: 'https://platform.claude.com/settings/keys', hint: '只在指定網站搜尋並讀整頁，比 Gemini 的 Google 搜尋準。需在 Claude Console 儲值。' },
];
const PRESETS = {
  best: { models: { ocr: 'gemini-4-neon', transcribe: 'gemini-3.5-transcribe', light: 'gemini-4-hydrogen', analyze: 'gemini-4-neon' }, engine: 'transcribe', quoteEngine: 'auto' },
  free: { models: { ocr: 'gemini-3.8-flash', transcribe: 'gemini-3.5-transcribe', light: 'gemini-3.5-flash-lite', analyze: 'gemini-3.8-flash' }, engine: 'llm', quoteEngine: 'gemini' },
};
const usd = n => '$' + (+n || 0).toFixed(2);
const fmtDate = t => t ? new Date(t).toLocaleDateString('zh-TW') : '';
const PNAME = { google: 'Google', line: 'LINE' };

async function load() { S = await api('/admin/state'); render(); }
async function post(path, body, msg = '已儲存') {
  try { S = await api(path, { method: 'POST', body }); toast(msg); render(); }
  catch (e) { toast(e.message, 'err'); }
}

function render() {
  const el = $main(); el.replaceChildren();
  const pending = S.users.filter(u => u.status === 'pending').length;
  el.append(
    h('h1.pagetitle', null, '管理後台'),
    h('p.hint', null, '這裏的金鑰與模型會套用到所有使用者；前台不需要貼金鑰、也不能選模型。金鑰加密存在後端，這頁只顯示末 4 碼。'),
    ...(pending ? [h('div.notice.warn', null, `有 ${pending} 位使用者等待核准。`, h('a', { href: '#users' }, '前往 →'))] : []),
    keysCard(), quotaCard(), modelsCard(), vocabCard(), usersCard(), pricesCard());
  document.getElementById('ver').textContent = `前台 v${APP_VERSION}・後台 v${ADMIN_VERSION}・伺服器 v${S.version}`;
}

/* ---------- 金鑰 ---------- */
function keysCard() {
  return h('div.card', null, h('h2.sec.m0', null, '金鑰'),
    KEYS.map(K => {
      const inp = h('input.inp', { type: 'password', placeholder: K.ph, autocomplete: 'off' });
      const cur = S.keys[K.k];
      return h('div.keyrow', null,
        h('div.row.wrap', null, h('b', null, K.name), cur ? h('span.chip.ok', null, '已設定 ' + cur) : h('span.chip', null, '未設定'),
          h('a.link', { href: K.url, target: '_blank', rel: 'noopener' }, '申請金鑰 ↗')),
        h('small.hint', null, K.hint),
        h('div.row.wrap', null, inp,
          h('button.btn.sm.primary', { type: 'button', onclick: () => { if (!inp.value.trim()) return toast('請先貼上金鑰', 'err'); post('/admin/keys', { [K.k]: inp.value.trim() }, '金鑰已儲存（已加密）'); } }, '儲存'),
          cur ? h('button.btn.sm', { type: 'button', onclick: async e => { e.target.disabled = true; try { await api('/admin/test', { method: 'POST', body: { name: K.k } }); toast('可以用'); } catch (er) { toast('有問題：' + er.message, 'err'); } e.target.disabled = false; } }, '測試') : null,
          cur ? h('button.btn.sm', { type: 'button', onclick: async () => { if (await confirmBox('刪除金鑰？', `刪除後所有人都不能用 ${K.name}。`, '刪除')) post('/admin/keys', { [K.k]: '' }, '已刪除'); } }, '刪除') : null));
    }));
}

/* ---------- 額度 ---------- */
function quotaCard() {
  const c = S.config;
  const cap = h('input.inp.sm', { type: 'number', min: 0, step: 1, value: c.cap });
  const pct = c.cap > 0 ? Math.min(100, S.total / c.cap * 100) : 0;
  return h('div.card', null, h('h2.sec.m0', null, '全體每月總上限'),
    h('div.row.wrap', null, h('span', null, '每月最多'), cap, h('span', null, '美元（0 = 不限制）'),
      h('button.btn.sm.primary', { type: 'button', onclick: () => post('/admin/config', { cap: +cap.value }) }, '儲存')),
    h('p', null, `本月（${S.month}，台北時間）已用 `, h('b', null, usd(S.total)), c.cap > 0 ? `／${usd(c.cap)}（${pct.toFixed(0)}%）` : '',
      c.cap > 0 && S.total >= c.cap ? h('b', { style: { color: 'var(--danger)' } }, '　已暫停，所有人都不能再送出新的工作') : null),
    c.cap > 0 ? h('div.bar', null, h('i', { style: { width: pct + '%' } })) : null,
    h('small.hint', null, '費用是依下面「價格」表與各模型回傳的 tokens 估算，實際以 Google／Anthropic 帳單為準。到達上限後，等下個月 1 日（台北時間）或調高上限就會恢復。'),
    S.byModel.length ? h('table.tbl', null,
      h('tr', null, ['服務', '模型', '次數', '輸入 tokens', '輸出 tokens', '估算費用'].map(t => h('th', null, t))),
      S.byModel.map(m => h('tr', null, h('td', null, m.provider), h('td', null, m.model), h('td', null, m.calls), h('td', null, (m.in_tokens || 0).toLocaleString()), h('td', null, (m.out_tokens || 0).toLocaleString()), h('td', null, usd(m.cost))))) : h('p.hint', null, '本月還沒有用量。'),
    S.months.length > 1 ? h('p.hint', null, '近幾個月：', S.months.map(m => `${m.month} ${usd(m.cost)}`).join('、')) : null);
}

/* ---------- 模型 ---------- */
function modelsCard() {
  const c = S.config;
  const t = (v, list) => { const i = h('input.inp', { value: v, list }); return i; };
  const m = { ocr: t(c.models.ocr, 'gmodels'), transcribe: t(c.models.transcribe, 'gmodels'), light: t(c.models.light, 'gmodels'), analyze: t(c.models.analyze, 'gmodels') };
  const sel = (v, opts) => h('select.inp', null, opts.map(([k, n]) => h('option', { value: k, selected: k === v }, n)));
  const engine = sel(c.engine, [['transcribe', 'Gemini 專用語音辨識（' + c.models.transcribe + '）'], ['llm', 'Gemini 聽寫（困難工作的模型）'], ['groq', 'Groq 免費辨識' + (S.keys.groq ? '' : '（要先設定 Groq 金鑰）')]]);
  const groqModel = sel(c.groqModel, [['whisper-large-v3', 'whisper-large-v3（較準，建議）'], ['whisper-large-v3-turbo', 'whisper-large-v3-turbo（較快）']]);
  const claudeModel = h('input.inp', { value: c.claudeModel });
  const qe = sel(c.quoteEngine, [['auto', '自動（有 Claude 金鑰就用 Claude）'], ['claude', 'Claude：只搜指定網站並讀整頁'], ['gemini', 'Gemini：Google 搜尋（無法限定網站）']]);
  const domains = h('textarea.inp', { rows: 4, value: c.quoteDomains });
  const fld = (label, input, hint) => h('label.fld', null, h('span', null, label), input, hint ? h('small.hint', null, hint) : null);
  const save = () => post('/admin/config', {
    models: Object.fromEntries(Object.entries(m).map(([k, i]) => [k, i.value.trim()])),
    engine: engine.value, groqModel: groqModel.value, claudeModel: claudeModel.value.trim(), quoteEngine: qe.value, quoteDomains: domains.value,
  });
  const preset = k => { const p = PRESETS[k]; for (const key in p.models) m[key].value = p.models[key]; engine.value = k === 'free' && S.keys.groq ? 'groq' : p.engine; qe.value = p.quoteEngine; toast('已填入，按「儲存」才會生效'); };
  return h('div.card', null, h('h2.sec.m0', null, '模型（所有使用者共用）'),
    h('datalist#gmodels', null, Object.keys(c.prices).filter(x => x.startsWith('gemini')).map(x => h('option', { value: x }))),
    h('div.row.wrap', null, h('span.hint', null, '一鍵填入：'),
      h('button.btn.sm', { type: 'button', onclick: () => preset('best') }, '品質優先（建議）'),
      h('button.btn.sm', { type: 'button', onclick: () => preset('free') }, '省錢（Gemini 3.8 Flash）')),
    fld('綱要 OCR', m.ocr), fld('語音辨識（專用）', m.transcribe, '每次最多 1 小時（會議分辨發言者時 30 分鐘）'),
    fld('簡單工作（去贅字、分段）', m.light), fld('困難工作（校正、引用、翻譯、標註、聽寫）', m.analyze),
    fld('逐字辨識用', engine, '交通會議一律用 Gemini 專用語音辨識（要分辨發言者）'),
    fld('Groq 模型', groqModel), fld('書報原文搜尋', qe), fld('Claude 模型', claudeModel),
    fld('只搜這些網站（每行一個網域）', domains),
    h('button.btn.primary', { type: 'button', onclick: save }, '儲存模型設定'));
}

/* ---------- 共用詞彙 ---------- */
function vocabCard() {
  if (!('sharedVocab' in S.config)) return h('div.card', null, h('h2.sec.m0', null, '共用詞彙（所有使用者）'),
    h('p.hint', null, '這個功能要等後端更新到 v1.1.0 才能使用（目前伺服器 v' + S.version + '）。前台已內建約 980 個職事常用詞。'));
  const ta = h('textarea.inp', { rows: 8, value: S.config.sharedVocab || '', placeholder: '每行一個，例如：\n台中市召會\n七會所\n某位弟兄的名字' });
  const count = () => (ta.value.split(/[\n,，、;；]+/).filter(x => x.trim()).length);
  const info = h('small.hint', null, `目前 ${count()} 個`);
  ta.oninput = () => { info.textContent = `目前 ${count()} 個`; };
  return h('div.card', null, h('h2.sec.m0', null, '共用詞彙（所有使用者）'),
    h('p.hint', null, '語音辨識與用字校正時會優先參考這些詞：地方召會、會所、人名、地名、書名、特會名稱等容易聽錯的詞。系統已內建約 980 個職事常用詞（取自歷年特會綱目、講臺信息與晨興聖言），這裏不必重複。順序越前面越優先；詞太多時，辨識引擎只會用前面幾百個。'),
    ta, info,
    h('button.btn.primary', { type: 'button', onclick: () => post('/admin/config', { sharedVocab: ta.value }) }, '儲存共用詞彙'));
}

/* ---------- 使用者 ---------- */
function usersCard() {
  const me = currentUser();
  return h('div.card#users', null, h('h2.sec.m0', null, `使用者（${S.users.length}）`),
    h('p.hint', null, '新使用者用 Google 或 LINE 登入後會出現在這裏，按「核准」才能使用。同一個人綁定兩種登入方式只算一個人。'),
    S.users.length ? h('div.ulist', null, S.users.map(u => {
      const note = h('input.inp.sm', { value: u.note || '', placeholder: '備註（例：哪個會所）' });
      note.onchange = () => post('/admin/user', { id: u.id, note: note.value });
      const chip = { approved: h('span.chip.ok', null, '已核准'), pending: h('span.chip.warn', null, '等待核准'), disabled: h('span.chip', null, '已停用') }[u.status];
      const self = me && me.id === u.id;
      return h('div.urow' + (u.status === 'pending' ? '.pending' : ''), null,
        h('div.row.wrap', null, u.picture ? h('img.avatar', { src: u.picture, alt: '', referrerpolicy: 'no-referrer' }) : null,
          h('b', null, u.name || '（未命名）'), chip, u.role === 'admin' ? h('span.chip.ok', null, '管理者') : null, self ? h('span.hint', null, '（你）') : null),
        h('div.muted', null, u.identities.map(i => `${PNAME[i.provider] || i.provider}${i.email ? '：' + i.email : i.name ? '：' + i.name : ''}`).join('　'),
          `　加入 ${fmtDate(u.created_at)}・最近 ${fmtDate(u.last_seen)}・本月 ${u.usage.calls} 次 ${usd(u.usage.cost)}`),
        h('div.row.wrap', null, note,
          u.status !== 'approved' ? h('button.btn.sm.primary', { type: 'button', onclick: () => post('/admin/user', { id: u.id, status: 'approved' }, '已核准') }, '核准') : null,
          u.status !== 'disabled' && !self ? h('button.btn.sm', { type: 'button', onclick: () => post('/admin/user', { id: u.id, status: 'disabled' }, '已停用') }, '停用') : null,
          !self ? h('button.btn.sm', { type: 'button', onclick: () => post('/admin/user', { id: u.id, role: u.role === 'admin' ? 'user' : 'admin' }) }, u.role === 'admin' ? '取消管理者' : '設為管理者') : null,
          !self ? h('button.link', { type: 'button', onclick: async () => { if (await confirmBox('刪除這位使用者？', '會刪掉他的登入方式；用量紀錄保留。他之後再登入會變成新的申請。', '刪除')) post('/admin/user', { id: u.id, delete: true }, '已刪除'); } }, '刪除') : null));
    })) : h('p.hint', null, '還沒有使用者。'));
}

/* ---------- 價格 ---------- */
function pricesCard() {
  const rows = Object.entries(S.config.prices).map(([model, p]) => ({ model, in: p.in || 0, out: p.out || 0, webSearch: p.webSearch || 0 }));
  const tbody = h('tbody');
  const addRow = r => {
    const cell = (v, w) => h('td', null, h('input.inp.sm', { value: v, style: { width: w } }));
    tbody.append(h('tr', null, cell(r.model, '15em'), cell(r.in, '6em'), cell(r.out, '6em'), cell(r.webSearch, '6em')));
  };
  rows.forEach(addRow);
  const save = () => {
    const prices = {};
    for (const tr of tbody.children) {
      const [m, i, o, w] = [...tr.querySelectorAll('input')].map(x => x.value.trim());
      if (m) prices[m] = { in: +i || 0, out: +o || 0, ...(+w ? { webSearch: +w } : {}) };
    }
    post('/admin/config', { prices });
  };
  return h('details.card', null, h('summary', null, h('b', null, '價格表（用來估算費用）')),
    h('p.hint', null, '美元／每百萬 tokens；搜尋為美元／每千次。Google 或 Anthropic 調價時在這裏改。新模型請按「加一列」。'),
    h('table.tbl', null, h('thead', null, h('tr', null, ['模型', '輸入', '輸出（含思考）', '網頁搜尋'].map(t => h('th', null, t)))), tbody),
    h('div.row.wrap', null,
      h('button.btn.sm', { type: 'button', onclick: () => addRow({ model: '', in: 0, out: 0, webSearch: 0 }) }, '加一列'),
      h('button.btn.sm.primary', { type: 'button', onclick: save }, '儲存價格')));
}

/* ---------- 登入 ---------- */
function loginView(msg) {
  const el = $main(); el.replaceChildren();
  const g = h('div.gbtn');
  const done = () => start();
  googleButton(g, { onDone: done, onError: e => toast(e.message, 'err') }).catch(e => toast(e.message, 'err'));
  el.append(h('h1.pagetitle', null, '管理後台'), h('div.card', null, h('p', null, msg),
    h('div.loginrow', null, g, h('button.btn.line', { type: 'button', onclick: async () => { try { if (await lineLogin()) done(); } catch (e) { toast(e.message, 'err'); } } }, '用 LINE 登入'))));
}
async function start() {
  try { await resumeLineLogin(); } catch (e) { toast('LINE 登入失敗：' + e.message, 'err'); }
  let me = null;
  try { me = await loadMe(true); } catch (e) { $main().replaceChildren(h('div.notice.warn', null, '連不上伺服器：' + e.message)); return; }
  if (!me) return loginView('請用管理者帳號登入。');
  if (me.role !== 'admin') {
    $main().replaceChildren(h('h1.pagetitle', null, '管理後台'), h('div.card', null, h('p', null, `${me.name}，你不是管理者。`),
      h('div.row.wrap', null, h('a.btn', { href: './' }, '回到逐字稿生成器'), h('button.btn.sm', { type: 'button', onclick: async () => { await logout(); start(); } }, '換帳號登入'))));
    return;
  }
  try { await load(); } catch (e) { toast(e.message, 'err'); }
}
document.getElementById('ver').textContent = `前台 v${APP_VERSION}・後台 v${ADMIN_VERSION}`;
start();
