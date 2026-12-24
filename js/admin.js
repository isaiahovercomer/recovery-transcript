// 管理後台：金鑰、模型、全體月上限、價格、使用者核准
import { h, toast, confirmBox, modal, fmtBytes, withBusy, loadingEl } from './ui.js';
import { fmtTime } from './text.js';
import { api, apiRaw, loadMe, currentUser, googleButton, lineLogin, resumeLineLogin, logout } from './auth.js';
import { VERSION as APP_VERSION } from './version.js';
import { labTotalText, labLangText, labZeroNote } from './lab-view.js';
import { lessonsPanel } from './admin-lessons.js';
import { selfCheckSummary, selfCheckRows, selfCheckNotifyText } from './selfcheck-view.js';
import { textOrder } from './ai-chain.js';

const ADMIN_VERSION = '1.10.0';
const $main = () => document.getElementById('main');
let S = null; // 後端狀態

// 金鑰分三組：文字工作（Claude → OpenAI → Gemini）、錄音辨識（ElevenLabs → Cloudflare，兩個都不在這裏貼）、舊的辨識備用（預設不用）
const KEYS = [
  { g: 'text', k: 'anthropic', name: 'Claude（文字工作第一順位）', ph: 'sk-ant-…', url: 'https://platform.claude.com/settings/keys', hint: '去贅字、校正、分段、翻譯、標註、綱要都先用它；也負責指定網站的書報原文搜尋。要到 Claude Console 儲值。' },
  { g: 'text', k: 'openai', name: 'OpenAI（選填，文字工作第二順位）', ph: 'sk-…', url: 'https://platform.openai.com/api-keys', hint: 'Claude 額度不足或出錯時接手；沒有設定就直接跳到 Gemini。需綁付款方式並儲值。' },
  { g: 'text', k: 'gemini', name: 'Gemini（必填：綱要辨識＋文字工作最後備援）', ph: 'AIza…', url: 'https://aistudio.google.com/apikey', hint: '綱要辨識（OCR）固定用它；文字工作排在 Claude、OpenAI 之後。要用 Gemini 4 Neon 需在 AI Studio 綁定帳單。' },
  { g: 'stt', k: 'deepgram', name: 'Deepgram（選填，錄音辨識第二備援）', ph: '金鑰（一長串英數字）', url: 'https://console.deepgram.com/', hint: 'ElevenLabs 失敗或額度不足時，先換 Deepgram，再不行才用 Cloudflare Whisper；沒有設定就直接用 Cloudflare。也可以改放後端 secret（DEEPGRAM_API_KEY）。' },
  { g: 'old', k: 'xai', name: 'Grok（選填，舊的辨識備用）', ph: 'xai-…', url: 'https://console.x.ai/', hint: '只有在「進階：舊的辨識引擎」手動選 Grok 或打開「手動備援」時才會用；預設不用。' },
  { g: 'old', k: 'groq', name: 'Groq（選填，舊的辨識備用）', ph: 'gsk_…', url: 'https://console.groq.com/keys', hint: '免費語音辨識（品質普通），只有手動選 Groq 才會用；預設不用。' },
];
const PRESETS = {
  best: { models: { ocr: 'gemini-4-neon', transcribe: 'gemini-3.5-transcribe', light: 'gemini-4-hydrogen', analyze: 'gemini-4-neon' }, engine: 'scribe', quoteEngine: 'auto' },
  free: { models: { ocr: 'gemini-3.8-flash', transcribe: 'gemini-3.5-transcribe', light: 'gemini-3.5-flash-lite', analyze: 'gemini-3.8-flash' }, engine: 'scribe', quoteEngine: 'gemini' },
};
const usd = n => '$' + (+n || 0).toFixed(2);
const fmtDate = t => t ? new Date(t).toLocaleDateString('zh-TW') : '';
const fmtStamp = t => t ? new Date(t).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false }) : '';
let meetState = { q: '', pub: 'all', web: 'all' };
const PNAME = { google: 'Google', line: 'LINE' };

async function load() { S = await api('/admin/state'); render(); }
/** 送出後台設定。給 btn 時按鈕立刻變成「轉圈＋label」並鎖住，成功失敗都會還原；失敗一定 toast，不會沒反應 */
async function post(path, body, msg = '已儲存', btn = null, label = '正在儲存…') {
  const run = async () => { S = await api(path, { method: 'POST', body }); toast(msg); render(); };
  try { if (btn) await withBusy(btn, label, run, { rethrow: true }); else await run(); }
  catch (e) { toast('沒有儲存成功：' + e.message, 'err'); }
}

function render() {
  const el = $main(); el.replaceChildren();
  const tab = location.hash === '#meetings' ? 'meetings' : location.hash === '#lessons' ? 'lessons' : 'settings';
  document.querySelectorAll('.nav a[data-tab]').forEach(a => a.classList.toggle('on', a.dataset.tab === tab));
  const pending = S.users.filter(u => u.status === 'pending').length;
  el.append(h('div.tabs.admin-tabs', null,
    h('a.btn.sm' + (tab === 'settings' ? '.primary' : ''), { href: '#settings' }, '系統設定'),
    h('a.btn.sm' + (tab === 'meetings' ? '.primary' : ''), { href: '#meetings' }, '聚會管理'),
    h('a.btn.sm' + (tab === 'lessons' ? '.primary' : ''), { href: '#lessons' }, '翻譯學習')));
  if (tab === 'lessons') { el.append(lessonsPanel()); }
  else if (tab === 'meetings') { el.append(meetingsPanel()); }
  else el.append(
    h('h1.pagetitle', null, '管理後台'),
    h('p.hint', null, '這裏的金鑰與模型會套用到所有使用者；前台不需要貼金鑰、也不能選模型。金鑰加密存在後端，這頁只顯示末 4 碼。'),
    ...(pending ? [h('div.notice.warn', null, `有 ${pending} 位使用者等待核准。`, h('a', { href: '#settings', onclick: e => { e.preventDefault(); const u = document.getElementById('users'); if (u) { u.scrollIntoView({ behavior: 'smooth', block: 'start' }); u.classList.add('flash'); setTimeout(() => u.classList.remove('flash'), 1600); } } }, '前往 →'))] : []),
    ...(S.selfcheck && S.selfcheck.bad ? [h('div.notice.warn', null, `每日自我檢查：${S.selfcheck.bad} 項壞了。`, h('a', { href: '#settings', onclick: e => { e.preventDefault(); const c = document.getElementById('selfcheck'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, '看是哪幾項'))] : []),
    rulesCard(), keysCard(), modelsCard(), selfCheckCard(), quotaCard(), labCard(), vocabCard(), templatesCard(), notifyCard(), usersCard(), pricesCard());
  document.getElementById('ver').textContent = `前台 v${APP_VERSION}・管理後台 v${ADMIN_VERSION}・伺服器 v${S.version}`;
}

/* ---------- 規則檢查（0.43.1）：目前的設定符不符合「錄音 ElevenLabs → Cloudflare；文字 Claude → OpenAI → Gemini」 ---------- */
const RULE_CONFIG = { engine: 'scribe', segMode: 'scribe', geminiAudio: false, legacyDirectFallback: false, textOrder: 'claude,openai,gemini', quoteEngine: 'auto' };
const ENGINE_ZH = { scribe: 'ElevenLabs Scribe → Deepgram → Cloudflare', openai: 'OpenAI 語音', xai: 'Grok 語音', transcribe: 'Gemini 專用辨識', llm: 'Gemini 聽寫', groq: 'Groq' };
const SEG_ZH = { scribe: 'ElevenLabs Scribe → Cloudflare', openai: 'gpt-transcribe 為主', gemini: 'Gemini 聽小段為主', off: '整個原檔交給 Gemini' };
const ORDER_ZH = { claude: 'Claude', openai: 'OpenAI', gemini: 'Gemini' };
function ruleRows() {
  const c = S.config, stt = S.stt || {};
  const order = textOrder(c.textOrder);
  const yn = v => v ? '開' : '關';
  return [
    { label: '錄音辨識（網頁裝置切段）', now: ENGINE_ZH[c.engine || 'scribe'] || c.engine, ok: (c.engine || 'scribe') === 'scribe' },
    { label: '錄音辨識（雲端原檔）', now: SEG_ZH[c.segMode || 'scribe'] || c.segMode, ok: (c.segMode || 'scribe') === 'scribe' },
    { label: 'ElevenLabs 金鑰（後端）', now: stt.elevenlabs === false ? '沒設定' : '已設定', ok: stt.elevenlabs !== false, key: true },
    { label: 'Cloudflare Whisper 備援', now: stt.workersAi === false ? '沒綁定' : '已準備好', ok: stt.workersAi !== false, key: true },
    { label: 'Gemini 聽錄音', now: yn(c.geminiAudio === true), ok: c.geminiAudio !== true },
    { label: '手動備援（OpenAI／Grok 語音）', now: yn(c.legacyDirectFallback === true), ok: c.legacyDirectFallback !== true },
    { label: '文字工作順序', now: order.map(x => ORDER_ZH[x] || x).join(' → '), ok: order.join() === RULE_CONFIG.textOrder },
    { label: 'Claude 金鑰', now: S.keys.anthropic ? '已設定' : '未設定', ok: !!S.keys.anthropic, key: true },
    { label: 'Gemini 金鑰', now: S.keys.gemini ? '已設定' : '未設定', ok: !!S.keys.gemini, key: true },
    { label: '書報原文搜尋', now: { auto: '自動（有 Claude 就用 Claude）', claude: 'Claude', gemini: 'Gemini' }[c.quoteEngine] || c.quoteEngine, ok: c.quoteEngine === 'auto' || c.quoteEngine === 'claude' },
  ];
}
function rulesCard() {
  const rows = ruleRows();
  const badCfg = rows.filter(r => !r.ok && !r.key).length, badKey = rows.filter(r => !r.ok && r.key).length;
  return h('div.card', { id: 'rules' }, h('h2.sec.m0', null, '規則檢查'),
    h('p.hint', null, '規則：錄音辨識先用 ElevenLabs、再用 Cloudflare；文字工作先用 Claude、再用 OpenAI（有金鑰才用）、最後 Gemini。'),
    h('table.tbl', null, h('tr', null, ['項目', '目前', ''].map(t => h('th', null, t))),
      rows.map(r => h('tr', null, h('td', null, r.label), h('td', null, r.now), h('td', null, r.ok ? h('span.chip.ok', null, '符合') : h('span.chip', null, r.key ? '要補金鑰／設定' : '不符合'))))),
    badCfg ? h('div.row.wrap', null,
      h('button.btn.primary', { type: 'button', onclick: async e => {
        const btn = e.currentTarget;
        if (await confirmBox('套用建議設定？', '會把錄音辨識改成 ElevenLabs → Cloudflare、關掉 Gemini 聽錄音與手動備援、文字工作順序改成 Claude → OpenAI → Gemini、書報搜尋改自動。金鑰與模型名稱不動。', '套用'))
          post('/admin/config', RULE_CONFIG, '已套用建議設定', btn, '正在套用…');
      } }, `一鍵套用建議設定（${badCfg} 項不符合）`)) : h('p', null, badKey ? '設定都符合規則，只差上面標示的金鑰。' : '全部符合規則。'));
}

/* ---------- 金鑰 ---------- */
function keyRow(K) {
  const inp = h('input.inp', { type: 'password', placeholder: K.ph, autocomplete: 'off' });
  const cur = S.keys[K.k];
  return h('div.keyrow', null,
    // 名稱一行；狀態與申請連結固定在下一行（每個金鑰排版一致）
    h('b.keyname', null, K.name),
    h('div.row.wrap', null, cur ? h('span.chip.ok', null, '已設定 ' + cur) : h('span.chip', null, '未設定'),
      h('a.link', { href: K.url, target: '_blank', rel: 'noopener' }, '申請金鑰 ↗')),
    h('small.hint', null, K.hint),
    h('div.row.wrap', null, inp,
      h('button.btn.sm.primary', { type: 'button', onclick: e => { if (!inp.value.trim()) return toast('請先貼上金鑰', 'err'); post('/admin/keys', { [K.k]: inp.value.trim() }, '金鑰已儲存（已加密）', e.currentTarget, '正在加密儲存金鑰…'); } }, '儲存'),
      cur ? h('button.btn.sm', { type: 'button', onclick: e => withBusy(e.currentTarget, '正在測試金鑰…', async () => { await api('/admin/test', { method: 'POST', body: { name: K.k } }); }, { ok: `${K.name.replace(/（.*）/, '')} 的金鑰可以用`, err: `${K.name.replace(/（.*）/, '')} 的金鑰有問題：` }) }, '測試') : null,
      cur ? h('button.btn.sm.danger', { type: 'button', onclick: async e => { const btn = e.currentTarget; if (await confirmBox('刪除金鑰？', `刪除後所有人都不能用 ${K.name}。`, '刪除', { danger: true })) post('/admin/keys', { [K.k]: '' }, '金鑰已刪除', btn, '正在刪除金鑰…'); } }, '刪除') : null));
}
/** 錄音辨識的兩家不在這裏貼金鑰：ElevenLabs 是後端的 secret（ELEVENLABS_API_KEY），Cloudflare 是後端內建（Workers AI），只顯示有沒有準備好 */
function sttStatusRow(name, ok, okText, noText) {
  return h('div.keyrow', null, h('b.keyname', null, name),
    h('div.row.wrap', null, ok ? h('span.chip.ok', null, okText) : h('span.chip', null, noText)));
}
function keysCard() {
  const stt = S.stt || {};
  return h('div.card', null, h('h2.sec.m0', null, '金鑰'),
    h('h3.sec', null, '一、文字工作　Claude → OpenAI → Gemini'),
    h('p.hint', null, '有設定金鑰的才會用；前一家額度不足或出錯，自動換下一家。'),
    KEYS.filter(K => K.g === 'text').map(keyRow),
    h('h3.sec', null, '二、錄音辨識　ElevenLabs → Deepgram → Cloudflare'),
    h('p.hint', null, '這兩家的金鑰不在這頁貼：ElevenLabs 要由後端的 secret 設定（ELEVENLABS_API_KEY），Cloudflare Whisper 是後端內建的、不用金鑰。'),
    sttStatusRow('ElevenLabs Scribe（錄音辨識第一順位）', stt.elevenlabs !== false, '後端已設定', '後端還沒設定：辨識會直接用 Cloudflare'),
    sttStatusRow('Deepgram（錄音辨識第二備援，選填）', !!(S.keys && S.keys.deepgram) || stt.deepgram === true, '已設定', '還沒設定：ElevenLabs 失敗時直接用 Cloudflare'),
    sttStatusRow('Cloudflare Whisper（錄音辨識最後備援）', stt.workersAi !== false, '後端已準備好', '後端沒有綁定 Workers AI'),
    KEYS.filter(K => K.g === 'stt').map(keyRow),
    h('details', null, h('summary', null, '舊的辨識備用金鑰（Grok、Groq；預設不用）'), KEYS.filter(K => K.g === 'old').map(keyRow)));
}

/* ---------- 額度 ---------- */
function quotaCard() {
  const c = S.config;
  const cap = h('input.inp.sm', { type: 'number', min: 0, step: 1, value: c.cap });
  const pct = c.cap > 0 ? Math.min(100, S.total / c.cap * 100) : 0;
  return h('div.card', null, h('h2.sec.m0', null, '全體每月總上限'),
    h('div.row.wrap', null, h('span', null, '每月最多'), cap, h('span', null, '美元（0 = 不限制）'),
      h('button.btn.sm.primary', { type: 'button', onclick: e => post('/admin/config', { cap: +cap.value }, '已儲存每月總上限', e.currentTarget) }, '儲存')),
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
  // 0.43.0：網頁裝置端辨識預設 scribe（經後端 /stt/transcribe：ElevenLabs Scribe 為主、Cloudflare Whisper 備援）；其他選項保留，手動選用
  const engine = sel(c.engine || 'scribe', [['scribe', 'ElevenLabs Scribe v3（主）＋ Cloudflare Whisper（備援）（建議；每小時約 0.2 美元，備援約 0.03 美元）' + ((S.stt || {}).elevenlabs === false ? '（還沒設定 ElevenLabs 金鑰，會直接用備援）' : '')],
    ['openai', '手動選用：OpenAI 語音辨識（gpt-transcribe）（每小時約 0.27 美元）' + (S.keys.openai ? '' : '（要先設定 OpenAI 金鑰）')], ['xai', '手動選用：Grok 語音辨識（grok-voice-transcribe-2.0）' + (S.keys.xai ? '' : '（要先設定 Grok 金鑰）')],
    ['transcribe', '手動選用：Gemini 專用語音辨識（' + c.models.transcribe + '，會花較多錢）'], ['llm', '手動選用：Gemini 聽寫（困難工作的模型，會花較多錢）'], ['groq', '手動選用：Groq 免費辨識' + (S.keys.groq ? '' : '（要先設定 Groq 金鑰）')]]);
  const legacyDirectFallback = sel(c.legacyDirectFallback === true ? 'on' : 'off', [['off', '關閉（建議：Scribe／Cloudflare 都失敗就標成該段失敗，可以重做）'], ['on', '開啟（再依序試 OpenAI 語音、Grok 語音；有設定金鑰才會試，交通會議不用 OpenAI）']]);
  const groqModel = sel(c.groqModel, [['whisper-large-v3', 'whisper-large-v3（較準，建議）'], ['whisper-large-v3-turbo', 'whisper-large-v3-turbo（較快）']]);
  // 舊的 gpt-4o-transcribe／gpt-4o-mini-transcribe 在 2027-02-26 關閉：不再給選，後端一律先用 gpt-transcribe（不收才退回舊模型，見 worker/src/openai-stt.js）
  const openaiModel = sel('gpt-transcribe', [['gpt-transcribe', 'gpt-transcribe（OpenAI 現行的語音辨識模型）']]);
  // 後端 1.31.0：預設 scribe（ElevenLabs Scribe 為主、Cloudflare Whisper 備援）；Gemini 聽音訊要另外打開「Gemini 音訊」
  const stt = S.stt || {};
  const segMode = sel(c.segMode || 'scribe', [['scribe', 'ElevenLabs Scribe 為主、Cloudflare Whisper 備援（建議；每小時約 0.2 美元，備援約 0.03 美元）' + (stt.elevenlabs === false ? '（還沒設定 ElevenLabs 金鑰，會直接用備援）' : '')],
    ['openai', 'gpt-transcribe 為主（Gemini 音訊有開才用 Gemini 備援）' + (S.keys.openai ? '' : '（要先設定 OpenAI 金鑰）')], ['gemini', 'Gemini 聽小段為主、gpt-transcribe 備援（會花較多錢；要先打開 Gemini 音訊）'],
    ['off', '整個原檔交給 Gemini（舊方式，會花較多錢；Gemini 音訊沒開時照 Scribe 做）']]);
  const geminiAudio = sel(c.geminiAudio === true ? 'on' : 'off', [['off', '關閉（建議：後端辨識不會用 Gemini 聽錄音）'], ['on', '開啟（Gemini 聽音訊每小時約 8 美元，會花較多錢）']]);
  const liveMode = sel(c.liveMode || 'off', [['off', '關閉（照舊：錄完整個檔上傳，再開始辨識）'], ['admin', '只有管理者（實機測試用，其他人不受影響）'], ['all', '全部使用者']]);
  const claudeModel = h('input.inp', { value: c.claudeModel });
  const curOrder = textOrder(c.textOrder).join();   // 舊預設自動視為新預設
  const textOrderSel = sel(curOrder, [
    ['claude,openai,gemini', 'Claude → OpenAI → Gemini（建議）'], ['openai,claude,gemini', 'OpenAI → Claude → Gemini'],
    ['claude,gemini,openai', 'Claude → Gemini → OpenAI'], ['gemini,claude,openai', 'Gemini → Claude → OpenAI'],
    ['gemini', '只用 Gemini']]);
  const openaiTextModel = sel(c.openaiTextModel || 'gpt-6.2-sol', [['gpt-6.2-sol', 'gpt-6.2-sol（品質與費用平衡，建議）'], ['gpt-6.2-astra', 'gpt-6.2-astra（最強、較貴）']]);
  const geminiTier = sel(c.geminiTier || '1', [['1', 'Tier 1（每分鐘 10000 輸入 token：每段最長 3.5 分鐘，段與段錯開送出）'], ['2', 'Tier 2 以上（每段最長 10 分鐘，不事先限速）']]);
  const groqTextModel = h('input.inp', { value: c.groqTextModel || 'openai/gpt-oss-120b' });
  const qe = sel(c.quoteEngine, [['auto', '自動（有 Claude 金鑰就用 Claude）'], ['claude', 'Claude：只搜指定網站並讀整頁（額度不足會自動改用 Gemini）'], ['gemini', 'Gemini：Google 搜尋（無法限定網站）']]);
  const domains = h('textarea.inp', { rows: 5, value: c.quoteDomains });
  const fld = (label, input, hint) => h('label.fld', null, h('span', null, label), input, hint ? h('small.hint', null, hint) : null);
  const save = btn => post('/admin/config', {
    models: Object.fromEntries(Object.entries(m).map(([k, i]) => [k, i.value.trim()])),
    engine: engine.value, segMode: segMode.value, geminiAudio: geminiAudio.value === 'on', legacyDirectFallback: legacyDirectFallback.value === 'on', liveMode: liveMode.value, groqModel: groqModel.value, openaiModel: openaiModel.value, openaiTextModel: openaiTextModel.value, geminiTier: geminiTier.value, claudeModel: claudeModel.value.trim(), quoteEngine: qe.value, quoteDomains: domains.value,
    textOrder: textOrderSel.value, groqTextModel: groqTextModel.value.trim(),
  }, '模型設定已儲存', btn);
  const preset = k => { const p = PRESETS[k]; for (const key in p.models) m[key].value = p.models[key]; engine.value = p.engine; qe.value = p.quoteEngine; toast('已填入，按「儲存」才會生效'); };
  return h('div.card', null, h('h2.sec.m0', null, '引擎與模型設定（所有使用者共用）'),
    h('datalist', { id: 'gmodels' },   // h() 不認 '#id'：以前寫成 datalist#gmodels，做出來的不是真的 datalist，模型欄位沒有下拉建議
      Object.keys(c.prices).filter(x => x.startsWith('gemini')).map(x => h('option', { value: x }))),
    h('div.row.wrap', null, h('span.hint', null, '一鍵填入 Gemini 模型：'),
      h('button.btn.sm', { type: 'button', onclick: () => preset('best') }, '品質優先（建議）'),
      h('button.btn.sm', { type: 'button', onclick: () => preset('free') }, '省錢（Gemini 3.8 Flash）')),
    h('h3.sec', null, '一、錄音辨識　ElevenLabs Scribe → Cloudflare Whisper'),
    h('p.hint', null, '第一順位 ElevenLabs Scribe（交通會議也能分辨發言者），失敗才換 Cloudflare Whisper；Gemini 不聽錄音，除非下面「Gemini 音訊」特別打開。'),
    fld('逐字辨識用（網頁在這台裝置切段時）', engine, '建議選 ElevenLabs Scribe：裝置切好的每一段送到後端，用 Scribe 辨識（交通會議也能分辨發言者），失敗自動改用 Cloudflare Whisper；金鑰都在後端。Scribe／Cloudflare 都失敗時，只有下面「手動備援」打開才再試 OpenAI／Grok，只有「Gemini 音訊」打開才交給 Gemini。手動選用其他引擎時照舊：辨識失敗依序換 OpenAI → Grok → Gemini；交通會議選 Grok 用 Grok，其他情況用 Gemini 專用語音辨識（OpenAI 與 Groq 不能分辨發言者）。'),
    fld('後端語音辨識（雲端原檔的辨識方式）', segMode, '後端把雲端上的原檔無損切成 5 分鐘的小段，每一段只送那一小段聲音去辨識，各段同時進行。建議選 ElevenLabs Scribe：每小時約 0.2 美元，交通會議也能分辨發言者，並帶上職事詞彙當關鍵詞；Scribe 失敗時自動改用 Cloudflare Whisper（每小時約 0.03 美元，不分辨發言者）。辨識完照舊交給「文字工作」的 AI 校正成繁體中文。能切 m4a、mp3、wav；網頁錄的 WebM、影片檔等切不了的格式，整個檔送 Scribe 再依時間分段。ElevenLabs 金鑰放在 Worker secret（ELEVENLABS_API_KEY），不在這頁設定' + (stt.elevenlabs === undefined ? '。' : `（目前：${stt.elevenlabs ? '已設定' : '還沒設定'}；Cloudflare Workers AI：${stt.workersAi ? '可用' : '不可用'}）。`)),
    fld('Gemini 音訊（用 Gemini 聽錄音）', geminiAudio, '預設關閉。關閉時後端辨識完全不會用 Gemini 聽錄音（也不會自動改用 OpenAI 語音）；某一段辨識引擎都失敗就標成失敗，可以在網頁上重做。只有選了上面的 Gemini 方式、而且這裏打開，才會用 Gemini（會花較多錢）。網頁裝置端選 ElevenLabs Scribe 時也一樣：只有這裏打開，Scribe／Cloudflare 都失敗的段落才會交給 Gemini。'),
    fld('手動備援：Scribe／Cloudflare 都失敗時是否再試 OpenAI 語音／Grok 語音', legacyDirectFallback, '預設關閉。只影響上面選 ElevenLabs Scribe 時；選了其他引擎照舊。'),
    fld('邊錄邊傳（網頁錄音與已有的錄音檔）', liveMode, '開啟後：網頁錄音每 5 分鐘（Gemini 方案選 Tier 1 時是 3.5 分鐘）自動交出一小段，錄好就上傳、傳到就開始辨識，散會時逐字稿已大致完成；已有的 m4a／mp3／wav 也先在裝置上無損切成小段再傳。沒有網路時小段先存在裝置上，恢復後自動補傳。原本的整檔錄音與上傳照常進行（當作保底，重做與播放也用它），所以這個開關出任何狀況都不會影響錄音本身。小段的辨識引擎跟「後端語音辨識」同一個設定（預設 ElevenLabs Scribe、Cloudflare Whisper 備援，交通會議也一樣）。請先選「只有管理者」，用 iPhone 實際錄一次確認沒問題，再開放給全部使用者。'),
    h('h3.sec', null, '二、文字工作　Claude → OpenAI → Gemini'),
    h('p.hint', null, '去贅字、校正、分段、歸納、翻譯、標註與書報原文搜尋；有設定金鑰的才會用，前一家額度不足就換下一家。'),
    fld('文字工作先用哪一家 AI', textOrderSel, '去贅字、校正、分段、歸納總結、翻譯等純文字工作照這個順序；某一家額度不足、太忙（429）或出錯時，網頁上會自動換下一家繼續處理，並跳出醒目提醒（不用按確認）；後端自動處理也會自動換，並在 LINE 通知裏說明。查原文用 Claude 時額度不足，會自動改用 Gemini 的 Google 搜尋（Groq 不能上網搜尋）。只有設定了金鑰的才會用。綱要 OCR 固定用 Gemini；錄音辨識走上面第一區的 ElevenLabs → Cloudflare。'),
    fld('Claude 模型', claudeModel),
    fld('OpenAI 文字模型', openaiTextModel, '文字工作輪到 OpenAI 時用的模型（Claude 之後、Gemini 之前）'),
    fld('書報原文搜尋', qe),
    fld('只搜這些網站（每行一個網域）', domains),
    h('h3.sec', null, '三、Gemini 的模型'),
    h('p.hint', null, '綱要 OCR 固定用 Gemini；文字工作輪到 Gemini 時，簡單工作與困難工作各用下面的模型。'),
    fld('綱要 OCR', m.ocr),
    fld('簡單工作（去贅字、分段）', m.light),
    fld('困難工作（校正、引用、翻譯、標註、聽寫）', m.analyze),
    fld('語音辨識（專用）', m.transcribe, '每次最多 1 小時（會議分辨發言者時 30 分鐘）'),
    fld('Gemini 方案', geminiTier, 'Tier 1 的限制是每分鐘 10000 輸入 token（音檔約每秒 32 token）。選 Tier 1 時錄音自動切短、段與段錯開時間送出；碰到 Google 冷卻會自動等到時間到再繼續，不用手動重按。升級到 Tier 2 以上後改選 Tier 2。'),
    h('details', null, h('summary', null, '進階：舊的辨識引擎與備用模型（預設不用）'),
    fld('OpenAI 辨識模型', openaiModel, '用於「逐字辨識用」選 OpenAI 時；每段最多 25MB（預設每段 9 分鐘沒問題）。語言固定中文，輸出轉繁體。舊的 gpt-4o-transcribe 系列 OpenAI 將在 2027-02-26 關閉，已經改用 gpt-transcribe；萬一它不收某一段，後端會自動退回舊模型（到關閉日為止）。' + (c.openaiModel && c.openaiModel !== 'gpt-transcribe' ? `目前存的設定還是 ${c.openaiModel}，按下面的「儲存」就會改掉（不按也已經在用 gpt-transcribe）。` : '')),
    fld('Groq 模型', groqModel),
    fld('Groq 文字模型（額度不足時備用）', groqTextModel)),
    h('button.btn.primary', { type: 'button', onclick: e => save(e.currentTarget) }, '儲存設定'));
}

/* ---------- 每日自我檢查（後端 1.16.0） ---------- */
function selfCheckCard() {
  if (S.selfcheck === undefined) return h('div.card', { id: 'selfcheck' }, h('h2.sec.m0', null, '每日自我檢查'),
    h('p.hint', null, '這個功能要等後端更新到 v1.16.0 才能使用（目前伺服器 v' + S.version + '）。'));
  const box = h('div');
  const paint = last => {
    const sum = selfCheckSummary(last);
    const when = last && last.at ? new Date(last.at).toLocaleString('zh-TW', { hour12: false }) : '';
    const note = selfCheckNotifyText(last);
    box.replaceChildren(...[
      h('div.notice' + (sum.tone === 'bad' || sum.tone === 'warn' ? '.warn' : sum.tone === 'ok' ? '.info' : ''), null, sum.text + (when ? `・${when}` : '')),
      // 說明疊在項目名稱下面（手機上三欄會把最要緊的「哪裏壞了」擠出畫面）
      sum.tone === 'none' ? null : h('table.tbl', { style: 'width:100%' },
        ...selfCheckRows(last).map(([mark, label, detail]) => h('tr', null, h('td', { style: 'width:1.6em;vertical-align:top' }, mark),
          h('td', null, label, h('div.hint', { style: 'margin:2px 0 0;overflow-wrap:anywhere' }, detail))))),
      note ? h('p.hint', null, note) : null].filter(Boolean));
  };
  paint(S.selfcheck);
  const run = async e => {
    try {
      await withBusy(e.currentTarget, '正在檢查…', async () => {
        const r = await api('/admin/selfcheck', { method: 'POST', body: {} });
        S.selfcheck = r.last; paint(r.last);
        toast(r.last.bad ? `${r.last.bad} 項壞了` : '檢查完成');
      }, { rethrow: true });
    } catch (x) { toast('檢查沒有做完：' + x.message, 'err'); }
  };
  return h('div.card', { id: 'selfcheck' }, h('h2.sec.m0', null, '每日自我檢查'),
    h('p.hint', null, '每天早上 8 點左右（台北時間），後端會自己檢查下面這幾項：經文與詩歌語料、前台網站、各家金鑰、LINE 官方帳號。有壞掉的，會用下面「審核通知設定」的管道通知你（每天一次），修好時再通知一次；那裏沒有設 LINE 的話，會推給有綁 LINE 的管理者本人。金鑰只檢查有沒有效，不檢查額度；檢查不花 AI 的錢。'),
    box,
    h('div.row.wrap', null, h('button.btn', { type: 'button', onclick: run }, '現在檢查一次'), h('span.hint', null, '手動檢查不會發通知。')));
}

/* ---------- 辨識引擎小實驗（第 0.5 階段） ---------- */
function labCard() {
  const box = h('div', null, h('p.hint', null, '讀取中…'));
  const card = h('div.card', { id: 'lab' }, h('h2.sec.m0', null, '辨識引擎小實驗'),
    h('p.hint', null, '用真的金鑰，從你（管理者）雲端上的一段錄音切出最多 5 分鐘，同一小段各聽一次：gpt-transcribe 帶職事關鍵詞、不帶關鍵詞、Gemini 直接聽這一小段；再試「m4a 以影片型別交給 Gemini，能不能只算剪出來的那一分鐘」。一次約 0.05 美元，2～4 分鐘做完，可以離開這一頁。'),
    box);
  const pct = v => (v == null ? '—' : Math.round(v * 100) + '%');
  const sec = ms => (ms ? (ms / 1000).toFixed(1) + ' 秒' : '—');
  const rowA = (name, x) => h('tr', null, h('td', { style: 'white-space:normal;min-width:6.5em' }, name),
    ...(x && x.ok ? [h('td', null, sec(x.ms)), h('td', null, String(x.chars)), h('td', null, labTotalText(x)), h('td', null, labLangText(x)), h('td', null, `${x.glossary.kinds} 種／${x.glossary.n} 次`), h('td', null, pct(x.simToRef))] : [h('td', { colspan: 6 }, x ? '失敗：' + x.error : '還沒做')]));
  const textBlock = (title, text) => (text ? h('details', null, h('summary', null, title), h('p', { style: 'white-space:pre-wrap;line-height:1.7' }, text)) : null);
  const draw = d => {
    const run = d.runs[0], r = run && run.result, busy = run && (run.status === 'queued' || run.status === 'running');
    const fileSel = h('select.inp', null, h('option', { value: '' }, '自動挑一個（最近、切得動的）'), d.files.map(f => h('option', { value: f.id }, `${f.title}｜${f.name}（${fmtBytes(f.size)}）`)));
    const startMin = h('input.inp', { type: 'number', min: 0, step: 1, placeholder: '自動（已有逐字稿的中段）', style: 'max-width:16em' });
    const go = h('button.btn.primary', { type: 'button', disabled: busy || !d.files.length, onclick: async e => {
      try { await withBusy(e.currentTarget, '正在開始…', () => api('/admin/lab', { method: 'POST', body: { ...(fileSel.value ? { fileId: fileSel.value } : {}), ...(startMin.value !== '' ? { start: Number(startMin.value) * 60 } : {}) } }), { rethrow: true }); toast('已開始，約 2～4 分鐘'); refresh(); }
      catch (x) { toast('沒有開始：' + x.message, 'err'); }
    } }, busy ? '實驗進行中…' : '開始實驗');
    const kids = [d.files.length ? null : h('div.notice.warn', null, '你的聚會裏還沒有雲端錄音：請先用管理者帳號在前台上傳一段錄音（m4a 或 mp3），再回來按。'),
      h('label.fld', null, h('span', null, '用哪一段錄音'), fileSel), h('label.fld', null, h('span', null, '從第幾分鐘開始（選填）'), startMin), go];
    if (run) {
      const p = (r && r.pick) || {};
      kids.push(h('p.hint', null, `最近一次：${fmtStamp(run.createdAt)}・${{ queued: '排隊中', running: '進行中', done: '完成', error: '沒有做成' }[run.status] || run.status}`
        + (p.ok ? `・${p.title}｜${p.name}・從 ${fmtTime(p.start)} 起 ${Math.round(p.dur)} 秒（切出 ${fmtBytes(p.bytes)}）・帶 ${p.keywords} 個關鍵詞` : p.error ? '：' + p.error : '')));
      if (p.ok) {
        kids.push(h('h3', null, 'A　同一小段，三種聽法'),
          // 七欄在手機上排不下：欄位不折行，整張表可以左右滑（.tablewrap）
          h('div.tablewrap', null, h('table.tbl', { style: 'white-space:nowrap' }, h('tr', null, ['聽法', '花了', '中文字數', '總字數', '語言', '詞彙表命中', '和現有逐字稿相近'].map(t => h('th', null, t))),
            rowA('gpt-transcribe＋關鍵詞', r.a1), rowA('gpt-transcribe（不帶）', r.a2), rowA('Gemini 聽這一小段', r.a3))),
          labZeroNote(r) ? h('div.notice.warn', null, labZeroNote(r)) : null,
          h('p.hint', null, '「總字數」是中文字一個算一個、英文等一個詞算一個；「語言」只看字元種類（「英文等」是英文等拉丁字母）。中文字數是 0 時看這兩欄：總字數也是 0＝這一段沒有聲音，有字但不是中文＝有人講話但不是中文。手機上表格可以左右滑。'),
          h('p.hint', null, '「和現有逐字稿相近」是和這個檔之前做好的校正稿比（沒有做過就是 —）；那份稿本來就是 Gemini 聽的，所以這一欄對 Gemini 有利，只當參考。最準的判斷是打開下面的文字自己讀一段。'
            + (r.a1 && r.a1.ok && r.a1.simToA2 != null && r.a1.chars > 0 ? `帶與不帶關鍵詞的兩份有 ${pct(r.a1.simToA2)} 相同。` : '')));   // 只比中文字；沒有中文時會是 0%，不顯示免得誤會
        const b = r.b;
        if (b) kids.push(h('h3', null, 'B　m4a 以影片型別交給 Gemini 能不能剪輯'),
          b.skipped ? h('p.hint', null, b.skipped)
            : h('div.notice' + (b.clipWorks ? '' : '.warn'), null, b.clipWorks
              ? `可以。只聽 ${b.clip[0]}～${b.clip[1]} 秒時輸入 ${b.clipped.promptTokens.toLocaleString()} token；整段不剪是 ${b.full.promptTokens.toLocaleString()} token。`
              : '不行或沒有省到：' + ((b.clipped && !b.clipped.ok && `Gemini 回 ${b.clipped.status}：${b.clipped.error}`) || b.error || (b.clipped && b.full && b.full.ok ? `剪輯後 ${b.clipped.promptTokens.toLocaleString()} token，整段 ${b.full.promptTokens.toLocaleString()} token` : `停在 ${b.stage || '上傳'}`))));
        kids.push(textBlock('看文字：gpt-transcribe＋關鍵詞', r.a1 && r.a1.text), textBlock('看文字：gpt-transcribe（不帶）', r.a2 && r.a2.text), textBlock('看文字：Gemini 聽這一小段', r.a3 && r.a3.text),
          textBlock('看文字：現有的校正稿（同一段時間附近）', p.refText), textBlock('看文字：B 剪出來的那一分鐘', b && b.clipped && b.clipped.text));
      }
      if (run.summary && !busy) kids.push(h('button.btn.sm', { type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(JSON.stringify(run.summary)); toast('已複製（只有數字，沒有逐字稿內容）'); } catch { toast('複製失敗，請長按選取', 'err'); } } }, '複製結果摘要（只有數字）'));
    }
    box.replaceChildren(...kids.filter(Boolean));
    return busy;
  };
  const refresh = async () => {
    if (!card.isConnected && card.dataset.shown) return;   // 這張卡片已經被重畫掉了，不再輪詢
    card.dataset.shown = '1';
    try { if (draw(await api('/admin/lab'))) setTimeout(refresh, 6000); }
    catch (e) { box.replaceChildren(h('p.hint', null, S.version < '1.14' ? '這個功能要等後端更新到 v1.14.0 才能使用（目前伺服器 v' + S.version + '）。' : '讀不到實驗結果：' + e.message)); }
  };
  setTimeout(refresh, 0);
  return card;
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
    h('button.btn.primary', { type: 'button', onclick: e => post('/admin/config', { sharedVocab: ta.value }, '共用詞彙已儲存', e.currentTarget) }, '儲存共用詞彙'));
}

/* ---------- 會議記錄範本：共用申請（1.8.0／後端 1.25.0） ---------- */
function templatesCard() {
  const box = h('div', null, loadingEl('正在讀取…'));
  const card = h('div.card', { id: 'tpl-review' }, h('h2.sec.m0', null, '會議記錄範本：共用申請'),
    h('p.hint', null, '使用者建立的範本預設只有自己能選。申請共用、經你核准後，所有核准的使用者都能在「交通會議」選到。建立者之後再修改，要重新核准。'), box);
  const draw = async () => {
    let list;
    try { list = (await api('/admin/templates?status=pending')).templates || []; }
    catch (e) { box.replaceChildren(h('p.hint', null, /找不到|404/.test(e.message) ? `這個功能要等後端更新到 v1.25.0 才能使用（目前伺服器 v${S.version}）。` : '讀不到範本：' + e.message)); return; }
    if (!list.length) { box.replaceChildren(h('p.hint', null, '目前沒有等待核准的共用申請。')); return; }
    box.replaceChildren(...list.map(t => {
      const review = async (approve, btn) => {
        let note = '';
        if (!approve) { const raw = prompt('退回的原因（會給建立者看，可空白）：'); if (raw === null) return; note = raw.trim(); } // 0.37.1：按「取消」就不退回
        try { await withBusy(btn, approve ? '正在核准…' : '正在退回…', () => api(`/admin/templates/${encodeURIComponent(t.id)}/review`, { method: 'POST', body: { approve, note, rev: t.rev } }), { rethrow: true }); toast(approve ? `已核准「${t.name}」共用` : `已退回「${t.name}」`); draw(); }
        catch (e) { toast('沒有完成：' + e.message, 'err'); }
      };
      return h('div.tpl-pending', null,
        h('div', null, h('b', null, t.name), t.category ? h('span.muted', null, `・${t.category}`) : null, h('span.muted', null, `・建立者：${(t.owner && t.owner.name) || '未知'}・第 ${t.rev} 版`)),
        t.description ? h('p.hint', null, t.description) : null,
        t.shareNote ? h('p.hint', null, '申請說明：' + t.shareNote) : null,
        h('details', null, h('summary', null, '看範本內容'), h('pre.tpl-body', null, JSON.stringify(t.body, null, 2))),
        h('div.row.wrap', null,
          h('button.btn.primary.sm', { type: 'button', onclick: e => review(true, e.currentTarget) }, '核准共用'),
          h('button.btn.sm', { type: 'button', onclick: e => review(false, e.currentTarget) }, '退回')));
    }));
  };
  draw();
  return card;
}

/* ---------- 審核通知 ---------- */
function notifyCard() {
  const n = S.notify;
  if (!n) return h('div.card', null, h('h2.sec.m0', null, '審核通知設定'),
    h('p.hint', null, '這個功能要等後端更新到 v1.2.0 才能使用（目前伺服器 v' + S.version + '）。'));
  const lineToken = h('input.inp', { type: 'password', autocomplete: 'off', placeholder: n.lineToken ? '已設定 ' + n.lineToken + '，留白表示不改' : 'Channel Access Token' });
  const lineUser = h('input.inp', { value: n.lineUserId || '', placeholder: '管理者的 LINE User ID' });
  const resend = h('input.inp', { type: 'password', autocomplete: 'off', placeholder: n.resendKey ? '已設定 ' + n.resendKey + '，留白表示不改' : 're_…' });
  const from = h('input.inp', { value: n.from || '', placeholder: '逐字稿生成器 <notify@example.com>' });
  const to = h('input.inp', { value: n.to || '', placeholder: '管理者信箱，多個用逗號分開' });
  const hook = h('input.inp', { value: n.webhookUrl || '', placeholder: 'https://…' });
  const secret = h('input.inp', { type: 'password', autocomplete: 'off', placeholder: n.webhookSecret ? '已設定 ' + n.webhookSecret + '，留白表示不改' : '選填 Bearer Secret' });
  const save = btn => {
    const body = { lineUserId: lineUser.value.trim(), from: from.value.trim(), to: to.value.trim(), webhookUrl: hook.value.trim() };
    if (lineToken.value.trim()) body.lineToken = lineToken.value.trim();
    if (resend.value.trim()) body.resendKey = resend.value.trim();
    if (secret.value.trim()) body.webhookSecret = secret.value.trim();
    post('/admin/notify', body, '審核通知已儲存', btn);
  };
  const wipe = (field, label) => h('button.btn.sm', { type: 'button', onclick: e => post('/admin/notify', { [field]: '' }, '已清除' + label, e.currentTarget, '正在清除…') }, '清除');
  const test = async () => {
    try {
      const r = await api('/admin/notify-test', { method: 'POST', body: {} });
      const lines = (r.results || []).map(x => h('p', null, x.channel, '：', x.ok ? '已送出' : ('失敗：' + (x.error || '沒有送出'))));
      modal('測試通知', h('div', null, lines.length ? lines : h('p', null, '沒有送出')));
    } catch (e) { toast('測試通知失敗：' + e.message, 'err'); }
  };
  return h('div.card', null, h('h2.sec.m0', null, '審核通知設定'),
    h('p.hint', null, '新使用者第一次登入、成為待核准時，後端會在背景送出通知，不會拖慢登入，也不會因為通知失敗而讓登入失敗。同一人一小時內不會重複寄。三個管道可以一起用，有填完整就會寄。金鑰加密存在後端，這裏只顯示末 4 碼。'),
    h('h3.sec', null, 'LINE 推播通知'),
    h('label.fld', null, h('span', null, 'Channel Access Token'), lineToken, n.lineToken ? wipe('lineToken', ' LINE Token') : null),
    h('label.fld', null, h('span', null, '管理者 LINE User ID'), lineUser),
    h('h3.sec', null, 'Email 通知（Resend）'),
    h('label.fld', null, h('span', null, 'Resend API Key'), resend, n.resendKey ? wipe('resendKey', ' Resend 金鑰') : null),
    h('label.fld', null, h('span', null, '寄件人 From'), from),
    h('label.fld', null, h('span', null, '收件人 To'), to, h('small.hint', null, '預設可填管理者信箱。多個收件人用逗號分開。')),
    h('h3.sec', null, '自訂 Webhook'),
    h('p.hint', null, '可接到 AstrBot 或 Google Apps Script。以 POST 送 JSON，內含申請者資料與訊息文字。網址必須是公開的 https。'),
    h('label.fld', null, h('span', null, 'Webhook URL'), hook),
    h('label.fld', null, h('span', null, 'Bearer Secret（選填）'), secret, n.webhookSecret ? wipe('webhookSecret', ' Webhook Secret') : null),
    h('div.row.wrap', null,
      h('button.btn.primary', { type: 'button', onclick: e => save(e.currentTarget) }, '儲存通知設定'),
      h('button.btn', { type: 'button', onclick: e => withBusy(e.currentTarget, '正在送出測試通知…', test, { minMs: 600 }) }, '發送測試通知')));
}

/* ---------- 聚會管理 ---------- */
function meetingsPanel() {
  const q = h('input.inp', { value: meetState.q, placeholder: '搜尋標題、建立者、備註' });
  const pub = h('select.inp', null,
    h('option', { value: 'all', selected: meetState.pub === 'all' }, '協作：全部'),
    h('option', { value: '1', selected: meetState.pub === '1' }, '公開協作'),
    h('option', { value: '0', selected: meetState.pub === '0' }, '未開協作'));
  const web = h('select.inp', null,
    h('option', { value: 'all', selected: meetState.web === 'all' }, '網頁：全部'),
    h('option', { value: '1', selected: meetState.web === '1' }, '已發佈網頁'),
    h('option', { value: '0', selected: meetState.web === '0' }, '未發佈網頁'));
  const table = h('div');
  const detail = h('div.detailbox');
  const selected = new Set();
  async function reload(announce = false) {
    meetState = { q: q.value.trim(), pub: pub.value, web: web.value };
    table.replaceChildren(loadingEl(announce || meetState.q ? '正在搜尋聚會…' : '正在載入聚會清單…'));
    detail.replaceChildren();
    try {
      const d = await api('/admin/meetings?q=' + encodeURIComponent(meetState.q) + '&pub=' + encodeURIComponent(meetState.pub) + '&web=' + encodeURIComponent(meetState.web));
      selected.clear();
      table.replaceChildren(meetingTable(d.meetings || [], selected, { reload, detail, truncated: !!d.truncated }));
      if (announce === true) toast(`找到 ${(d.meetings || []).length} 場聚會`);
    } catch (e) { table.replaceChildren(h('div.notice.warn', null, '讀取聚會失敗：' + e.message)); if (announce === true) toast('搜尋失敗：' + e.message, 'err'); }
  }
  async function run(path, body, msg) {
    await api(path, { method: 'POST', body: { ...body, q: meetState.q, pub: meetState.pub, web: meetState.web } });
    toast(msg);
    await reload();
  }
  q.addEventListener('change', () => reload());
  pub.addEventListener('change', () => reload());
  web.addEventListener('change', () => reload());
  const box = h('div', null,
    h('h1.pagetitle', null, '聚會管理'),
    h('p.hint', null, '列出存在後端的聚會。可以搜尋、切換公開協作、上架或下架免登入閱讀頁、修改標題與備註，以及刪除個別錄音、照片或整場聚會。刪除會一併清掉關聯的檔案與資料列。只給自己參看、尚未發佈的聚會不會出現在公開列表。'),
    h('div.row.wrap.filters', null, q, pub, web, h('button.btn.sm.primary', { type: 'button', onclick: e => withBusy(e.currentTarget, '搜尋中…', () => reload(true)) }, '搜尋'),
      h('button.btn.sm', { type: 'button', onclick: e => batchVis(true, e.currentTarget) }, '設為公開協作'),
      h('button.btn.sm', { type: 'button', onclick: e => batchVis(false, e.currentTarget) }, '取消公開協作'),
      h('button.btn.sm', { type: 'button', onclick: e => batchPage(true, e.currentTarget) }, '上架公開網頁'),
      h('button.btn.sm', { type: 'button', onclick: e => batchPage(false, e.currentTarget) }, '下架公開網頁'),
      h('button.btn.sm', { type: 'button', onclick: e => batchDelete(e.currentTarget) }, '刪除選取')),
    table, detail);
  async function batchVis(on, btn) {
    const ids = [...selected];
    if (!ids.length) return toast('請先勾選聚會', 'err');
    const ok = await modal(on ? '設為公開協作' : '取消公開協作', h('p', null, on ? `把選取的 ${ids.length} 場聚會設為公開協作？已核准的使用者都可以查看並一起編輯。` : `取消選取的 ${ids.length} 場聚會的公開協作？其他使用者將看不到。`), [['取消', false], ['確定', true, 'primary']]);
    if (!ok) return;
    await withBusy(btn, on ? '正在設為公開協作…' : '正在取消公開協作…', () => run('/admin/meetings/visibility', { ids, public: on }, `${on ? '已設為公開協作' : '已取消公開協作'}（${ids.length} 場）`), { err: '操作失敗：' });
  }
  async function batchOnePage(m) {
    const on = !m.webPublished;
    const r = await api('/admin/meetings/page', { method: 'POST', body: { ids: [m.id], published: on } });
    if (on && r.skipped && r.skipped.length) toast('這場還沒有可上架的內容，請先由匯出區發佈為網頁', 'err');
    else toast(on ? '已上架公開網頁' : '已下架公開網頁');
    await reload();
  }
  async function batchPage(on, btn) {
    const ids = [...selected];
    if (!ids.length) return toast('請先勾選聚會', 'err');
    const ok = await modal(on ? '上架公開網頁' : '下架公開網頁', h('p', null, on ? `把選取的 ${ids.length} 場裏，已經有內容的公開頁上架？還沒發佈過內容的會略過。` : `下架選取的 ${ids.length} 場公開網頁？訪客將無法再免登入閱讀。`), [['取消', false], ['確定', true, 'primary']]);
    if (!ok) return;
    await withBusy(btn, on ? '正在上架公開網頁…' : '正在下架公開網頁…', async () => {
      const r = await api('/admin/meetings/page', { method: 'POST', body: { ids, published: on, q: meetState.q, pub: meetState.pub, web: meetState.web } });
      toast(on ? (r.skipped && r.skipped.length ? `已上架 ${r.published} 場，${r.skipped.length} 場還沒有內容` : '已上架公開網頁') : '已下架公開網頁');
      await reload();
    }, { err: '操作失敗：' });
  }
  async function batchDelete(btn) {
    const ids = [...selected];
    if (!ids.length) return toast('請先勾選聚會', 'err');
    const ok = await modal('刪除選取的聚會', h('p', null, `確定刪除選取的 ${ids.length} 場聚會？錄音、照片與資料列會一併刪除，無法復原。`), [['取消', false], ['刪除', true, 'primary']]);
    if (!ok) return;
    await withBusy(btn, '正在刪除…', () => run('/admin/meetings/delete', { ids }, `已刪除 ${ids.length} 場聚會`), { err: '刪除失敗：' });
  }
  reload();
  return box;

  function meetingTable(rows, picked, ctx) {
    const all = h('input', { type: 'checkbox' });
    all.addEventListener('change', () => {
      box.querySelectorAll('input.rowpick').forEach(x => {
        x.checked = all.checked;
        if (all.checked) picked.add(x.value); else picked.delete(x.value);
      });
    });
    const body = rows.map(m => {
      const cb = h('input.rowpick', { type: 'checkbox', value: m.id });
      cb.addEventListener('change', () => { if (cb.checked) picked.add(m.id); else picked.delete(m.id); });
      return h('tr', null,
        h('td', null, cb),
        h('td', null, h('b', null, m.title || '未命名聚會'), m.note ? h('div.muted', null, m.note) : null),
        h('td', null, m.ownerName || '（未知）'),
        h('td', null, fmtStamp(m.createdAt)),
        h('td', null, fmtStamp(m.updatedAt)),
        h('td', null, m.public ? h('span.chip.ok', null, '公開協作') : h('span.chip', null, '未公開')),
        h('td', null, m.webPublished ? h('span.chip.ok', null, '已發佈') : h('span.chip', null, '未發佈')),
        h('td', null, String(m.audioCount || 0)),
        h('td', null, String(m.photoCount || 0)),
        h('td', null, h('div.row.wrap', null,
          h('button.btn.sm', { type: 'button', onclick: e => withBusy(e.currentTarget, '載入中…', () => openMeeting(m.id)) }, '整理'),
          m.webPublished ? h('a.btn.sm', { href: 'page.html?id=' + encodeURIComponent(m.id), target: '_blank', rel: 'noopener' }, '開啟公開頁') : null,
          h('button.btn.sm', { type: 'button', onclick: e => withBusy(e.currentTarget, '正在更新…', () => run('/admin/meetings/visibility', { ids: [m.id], public: !m.public }, m.public ? '已取消公開協作' : '已設為公開協作'), { err: '操作失敗：' }) }, m.public ? '取消公開協作' : '設為公開協作'),
          h('button.btn.sm', { type: 'button', onclick: e => withBusy(e.currentTarget, m.webPublished ? '正在下架…' : '正在上架…', () => batchOnePage(m), { err: '操作失敗：' }) }, m.webPublished ? '下架網頁' : '上架網頁'))));
    });
    return h('div', null,
      ctx.truncated ? h('p.hint', null, '只顯示前 200 場，請用搜尋縮小範圍。') : null,
      rows.length ? h('div.tablewrap', null, h('table.mtable', null,
        h('thead', null, h('tr', null, h('th', null, all), ['標題', '建立者', '建立時間', '更新時間', '公開協作', '公開網頁', '錄音', '照片', '操作'].map(t => h('th', null, t)))),
        h('tbody', null, body))) : h('p.hint', null, '沒有符合的聚會。'));
  }
  async function openMeeting(id) {
    detail.replaceChildren(loadingEl('正在載入這場聚會…'));
    try {
      const m = await api('/admin/meetings/' + encodeURIComponent(id));
      detail.replaceChildren(meetingDetail(m));
      detail.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (e) { detail.replaceChildren(h('div.notice.warn', null, '載入失敗：' + e.message)); toast('載入失敗：' + e.message, 'err'); }
  }
  function meetingDetail(m) {
    const title = h('input.inp', { value: m.title || '' });
    const note = h('textarea.inp', { rows: 3, value: m.note || '' });
    const content = h('textarea.inp', { rows: 4, value: m.content || '' });
    const date = h('input.inp', { type: 'date', value: m.date || '' });
    const type = h('select.inp', null,
      h('option', { value: 'message', selected: m.type !== 'meeting' }, '聚會信息'),
      h('option', { value: 'meeting', selected: m.type === 'meeting' }, '交通會議'));
    const save = async btn => {
      await withBusy(btn, '正在儲存…', async () => {
        const next = await api('/admin/meetings/update', { method: 'POST', body: { id: m.id, title: title.value.trim(), note: note.value, content: content.value, date: date.value, type: type.value } });
        toast('已儲存');
        await reload();
        detail.replaceChildren(meetingDetail(next));
      }, { err: '儲存失敗：' });
    };
    const files = m.files || [];
    return h('section.card', null,
      h('h2.sec.m0', null, '整理聚會'),
      h('p.hint', null, '建立者：', m.ownerName || '（未知）', '　', m.public ? h('span.chip.ok', null, '公開協作') : h('span.chip', null, '未公開'), '　', m.webPublished ? h('span.chip.ok', null, '公開發佈頁面') : h('span.chip', null, '未發佈網頁'),
        m.webPublished ? h('a', { href: 'page.html?id=' + encodeURIComponent(m.id), target: '_blank', rel: 'noopener' }, '　開啟公開頁') : null),
      h('label.fld', null, h('span', null, '標題'), title),
      h('div.row.wrap', null, h('label.fld', null, h('span', null, '日期'), date), h('label.fld', null, h('span', null, '類型'), type)),
      h('label.fld', null, h('span', null, '備註'), note),
      h('label.fld', null, h('span', null, '共同筆記'), content),
      h('div.row.wrap', null, h('button.btn.sm.primary', { type: 'button', onclick: e => save(e.currentTarget) }, '儲存'), h('button.btn.sm', { type: 'button', onclick: () => detail.replaceChildren() }, '關閉')),
      h('h3.sec', null, '錄音與照片'),
      files.length ? h('div.filelist', null, files.map(f => h('div.filerow', null,
        h('div', null, h('b', null, (f.kind === 'photo' ? '照片　' : '錄音　') + (f.name || '')), h('div.muted', null, `上傳者 ${f.uploaderName || '使用者'}・${fmtStamp(f.createdAt)}${f.duration ? '・長 ' + fmtTime(f.duration) : ''}${f.size ? '・' + fmtBytes(f.size) : ''}`)),
        h('div.row.wrap', null,
          f.kind === 'photo' ? h('button.btn.sm', { type: 'button', onclick: e => withBusy(e.currentTarget, '正在載入照片…', ctl => previewAdminFile(m.id, f, ctl)) }, '預覽') : null,
          h('button.link.danger', { type: 'button', onclick: e => removeAdminFile(m, f, e.currentTarget) }, '刪除'))))) : h('p.hint', null, '沒有錄音或照片。'));
  }
  async function removeAdminFile(m, f, btn) {
    const ok = await modal('刪除' + (f.kind === 'photo' ? '照片' : '錄音'), h('p', null, '確定刪除「', f.name || '檔案', '」？'), [['取消', false], ['刪除', true, 'primary']]);
    if (!ok) return;
    await withBusy(btn, '正在刪除…', async () => {
      const next = await api('/admin/meetings/files/delete', { method: 'POST', body: { meetingId: m.id, fileIds: [f.id] } });
      toast('已刪除');
      detail.replaceChildren(meetingDetail(next));
    }, { err: '刪除失敗：' });
  }
}

async function previewAdminFile(meetingId, file, ctl = null) {
  try {
    const r = await apiRaw('/admin/meetings/' + encodeURIComponent(meetingId) + '/files/' + encodeURIComponent(file.id));
    const url = URL.createObjectURL(await r.blob());
    ctl && ctl.release(); // 下載好了、視窗要打開，按鈕先還原
    await modal(file.name || '照片', h('div', null, h('img.lightbox-img', { src: url, alt: file.name || '照片' })));
    URL.revokeObjectURL(url);
  } catch (e) { toast('無法預覽：' + e.message, 'err'); }
}

/* ---------- 使用者 ---------- */
function usersCard() {
  const me = currentUser();
  return h('div.card', { id: 'users' }, h('h2.sec.m0', null, `使用者（${S.users.length}）`),   // h() 不認 '#id' 的寫法：以前寫成 div.card#users，最上面「等待核准」的連結點了捲不過來
    h('p.hint', null, '新使用者用 Google 或 LINE 登入後會出現在這裏，按「核准」才能使用。同一個人綁定兩種登入方式只算一個人。'),
    S.users.length ? h('div.ulist', null, [...S.users].sort((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1)).map(u => { // 等待核准的排最前面
      const note = h('input.inp.sm', { value: u.note || '', placeholder: '備註（例：哪個會所）' });
      note.onchange = () => post('/admin/user', { id: u.id, note: note.value }, '已儲存備註');
      const chip = { approved: h('span.chip.ok', null, '已核准'), pending: h('span.chip.warn', null, '等待核准'), disabled: h('span.chip', null, '已停用') }[u.status];
      const self = me && me.id === u.id;
      return h('div.urow' + (u.status === 'pending' ? '.pending' : ''), null,
        h('div.row.wrap', null, u.picture ? h('img.avatar', { src: u.picture, alt: '', referrerpolicy: 'no-referrer' }) : h('span.avatar.avatar-initial', { 'aria-hidden': 'true' }, (u.name || '用').slice(0, 1)),
          h('b', null, u.name || '（未命名）'), chip, u.role === 'admin' ? h('span.chip.ok', null, '管理者') : null, self ? h('span.hint', null, '（你）') : null),
        h('div.muted', null, u.identities.map(i => `${PNAME[i.provider] || i.provider}${i.email ? '：' + i.email : i.name ? '：' + i.name : ''}`).join('　'),
          `　加入 ${fmtDate(u.created_at)}・最近 ${fmtDate(u.last_seen)}・本月 ${u.usage.calls} 次 ${usd(u.usage.cost)}`),
        h('div.row.wrap', null, note,
          u.status !== 'approved' ? h('button.btn.sm.primary', { type: 'button', onclick: e => post('/admin/user', { id: u.id, status: 'approved' }, `已核准 ${u.name || '使用者'}`, e.currentTarget, '正在核准…') }, '核准') : null,
          u.status !== 'disabled' && !self ? h('button.btn.sm', { type: 'button', onclick: e => post('/admin/user', { id: u.id, status: 'disabled' }, `已停用 ${u.name || '使用者'}`, e.currentTarget, '正在停用…') }, '停用') : null,
          !self ? h('button.btn.sm', { type: 'button', onclick: e => post('/admin/user', { id: u.id, role: u.role === 'admin' ? 'user' : 'admin' }, u.role === 'admin' ? '已取消管理者' : '已設為管理者', e.currentTarget, '正在更新…') }, u.role === 'admin' ? '取消管理者' : '設為管理者') : null,
          !self ? h('button.btn.sm.danger', { type: 'button', onclick: async e => { const btn = e.currentTarget; if (await confirmBox('刪除這位使用者？', '會刪掉他的登入方式；用量紀錄保留。他之後再登入會變成新的申請。', '刪除', { danger: true })) post('/admin/user', { id: u.id, delete: true }, '已刪除這位使用者', btn, '正在刪除…'); } }, '刪除') : null));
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
  const save = btn => {
    const prices = {};
    for (const tr of tbody.children) {
      const [m, i, o, w] = [...tr.querySelectorAll('input')].map(x => x.value.trim());
      if (m) prices[m] = { in: +i || 0, out: +o || 0, ...(+w ? { webSearch: +w } : {}) };
    }
    post('/admin/config', { prices }, '價格已儲存', btn);
  };
  return h('details.card', null, h('summary', null, h('b', null, '價格表（用來估算費用）')),
    h('p.hint', null, '美元／每百萬 tokens；搜尋為美元／每千次。Google 或 Anthropic 調價時在這裏改。新模型請按「加一列」。'),
    h('table.tbl', null, h('thead', null, h('tr', null, ['模型', '輸入', '輸出（含思考）', '網頁搜尋'].map(t => h('th', null, t)))), tbody),
    h('div.row.wrap', null,
      h('button.btn.sm', { type: 'button', onclick: () => addRow({ model: '', in: 0, out: 0, webSearch: 0 }) }, '加一列'),
      h('button.btn.sm.primary', { type: 'button', onclick: e => save(e.currentTarget) }, '儲存價格')));
}

/* ---------- 登入 ---------- */
function loginView(msg) {
  const el = $main(); el.replaceChildren();
  const g = h('div.gbtn');
  const done = () => start();
  googleButton(g, { onStart: () => toast('正在登入…'), onDone: done, onError: e => toast('登入失敗：' + e.message, 'err') }).catch(e => toast('Google 登入載入失敗：' + e.message, 'err'));
  el.append(h('h1.pagetitle', null, '管理後台'), h('div.card', null, h('p', null, msg),
    h('div.loginrow', null, g, h('button.btn.line', { type: 'button', onclick: e => withBusy(e.currentTarget, '正在前往 LINE 登入…', async () => { if (await lineLogin()) done(); }, { err: 'LINE 登入失敗：' }) }, '用 LINE 登入'))));
}
async function start() {
  try { await resumeLineLogin(); } catch (e) { toast('LINE 登入失敗：' + e.message, 'err'); }
  let me = null;
  try { me = await loadMe(true); } catch (e) { $main().replaceChildren(h('div.notice.warn', null, '連不上伺服器：' + e.message)); return; }
  if (!me) return loginView('請用管理者帳號登入。');
  if (me.role !== 'admin') {
    $main().replaceChildren(h('h1.pagetitle', null, '管理後台'), h('div.card', null, h('p', null, `${me.name}，你不是管理者。`),
      h('div.row.wrap', null, h('a.btn', { href: './' }, '回到逐字稿生成器'), h('button.btn.sm', { type: 'button', onclick: e => withBusy(e.currentTarget, '正在登出…', async () => { await logout(); start(); }, { err: '登出失敗：' }) }, '換帳號登入'))));
    return;
  }
  try { await load(); } catch (e) { $main().replaceChildren(h('div.notice.warn', null, '讀取管理後台資料失敗：' + e.message)); toast('讀取管理後台資料失敗：' + e.message, 'err'); }
}
document.getElementById('ver').textContent = `前台 v${APP_VERSION}・管理後台 v${ADMIN_VERSION}`;
addEventListener('hashchange', () => { if (S) render(); });
start();
