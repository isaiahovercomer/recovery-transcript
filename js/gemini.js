// Gemini API：經後端轉送（金鑰只在後端，由管理者設定）
import { settings } from './store.js';
import { buildBody, parseJSONLoose } from './stages-core.js';
export { buildBody, parseJSONLoose };
import { API, session } from './auth.js';
import { modal } from './ui.js';
import { textOrder, isQuotaError, QuotaError, PROVIDER_ZH, claudeRequest, claudeText, groqRequest, groqText, textOnly, DEFAULT_GROQ_TEXT_MODEL } from './ai-chain.js';
import { isRequestTooLarge, friendlyErrorMessage, textTimeoutMs, inputTextLength } from './friendly-error.js';
import { waitForNetwork, isTransientNetError } from './net-resume.js';

const BASE = API + '/gemini';

function auth() {
  const t = session.get();
  if (!t) throw new Error('請先登入（右上角「登入」）。');
  return { Authorization: 'Bearer ' + t };
}

async function call(url, opts = {}, { retries = 3 } = {}) {
  let last;
  const headers = { ...auth(), ...(opts.headers || {}) }; // 沒登入就立刻告知，不要當成網路錯誤重試
  for (let i = 0; i <= retries; i++) {
    let r;
    try {
      r = await fetch(url, { ...opts, headers });
    } catch (e) { if (opts.signal && opts.signal.aborted) throw e; last = Object.assign(new Error('連線不穩，連不上伺服器'), { network: true }); await sleep(1500 * (i + 1)); continue; }
    if (r.ok) return r;
    const body = await r.text().catch(() => '');
    let msg = body;
    try { msg = JSON.parse(body).error.message; } catch {}
    last = new Error(r.status === 401 || r.status === 402 || r.status === 403 ? msg.slice(0, 300) : `Gemini ${r.status}：${msg.slice(0, 400)}`);
    last.status = r.status;
    if (r.status === 429 && isQuotaError('gemini', 429, msg) && /quota|RESOURCE_EXHAUSTED|billing/i.test(msg)) throw Object.assign(last, { quota: true, provider: 'gemini' }); // 額度用完：重試也沒用，直接丟出去讓上層換別家
    if (r.status === 429 || r.status >= 500) { await sleep(4000 * (i + 1)); continue; }
    throw last;
  }
  throw last;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- Files API：可續傳上傳（大檔分 8MB 傳；斷網時等網路恢復，從斷掉的地方接著傳） ---------- */
const MAX_OFFLINE = 2 * 3600e3; // 最多等網路 2 小時
/** 等網路恢復：離線就等 online 事件，有網路但連不上就慢慢再試 */
export function waitOnline(ms, signal) {
  return waitForNetwork({ backoff: ms, offlineCap: 10 * 60e3, signal, settle: 1500 });
}
export async function uploadFile(blob, { mime, name = 'upload', onProgress, signal } = {}) {
  mime = mime || blob.type || 'application/octet-stream';
  const start = await call(`${BASE}/upload/v1beta/files`, {
    method: 'POST', signal,
    headers: {
      'X-Goog-Upload-Protocol': 'resumable', 'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(blob.size),
      'X-Goog-Upload-Header-Content-Type': mime, 'Content-Type': 'application/json',
    },
    body: JSON.stringify({ file: { display_name: name.slice(0, 120) } }),
  });
  const url = start.headers.get('x-goog-upload-url');
  if (!url) throw new Error('上傳網址取得失敗（瀏覽器可能擋住了回應標頭）。');
  const CH = 8 * 1024 * 1024;
  let off = 0, res, lostAt = 0, wait = 5000;
  while (off < blob.size || blob.size === 0) {
    const end = Math.min(off + CH, blob.size);
    const last = end >= blob.size;
    try {
      res = await call(url, {
        method: 'POST', signal,
        headers: { 'X-Goog-Upload-Command': last ? 'upload, finalize' : 'upload', 'X-Goog-Upload-Offset': String(off) },
        body: blob.slice(off, end),
      }, { retries: 1 });
      off = end; lostAt = 0; wait = 5000;
      onProgress && onProgress(off / blob.size);
      if (last) break;
    } catch (e) {
      // 金鑰、權限、被取消等就停；斷網或伺服器暫時錯誤：等網路恢復，問後端收到多少，從那裏接著傳
      if (signal && signal.aborted) throw e;
      if (e.status && e.status !== 429 && e.status < 500) throw e;
      lostAt = lostAt || Date.now();
      if (Date.now() - lostAt > MAX_OFFLINE) throw new Error('網路斷線超過 2 小時，上傳停止；請重新上傳。');
      const pct = Math.round(off / blob.size * 100);
      onProgress && onProgress(off / blob.size, navigator.onLine === false
        ? `網路斷了：已傳 ${pct}%，網路恢復後會自動接著傳（不用重按）`
        : `連線不穩：已傳 ${pct}%，${Math.round(wait / 1000)} 秒後自動接著傳…`);
      await waitOnline(wait, signal); wait = Math.min(60000, wait * 1.6);
      try {
        const q = await call(url, { method: 'POST', signal, headers: { 'X-Goog-Upload-Command': 'query' } }, { retries: 0 });
        const status = q.headers.get('x-goog-upload-status');
        const got = parseInt(q.headers.get('x-goog-upload-size-received'), 10);
        if (status === 'final') { res = q; off = blob.size; break; } // 其實已經傳完
        if (status && status !== 'active') throw new Error('上傳工作已失效，請重新上傳。');
        if (Number.isFinite(got)) off = Math.min(got, blob.size);
      } catch (qe) { if (qe.message && qe.message.startsWith('上傳工作已失效')) throw qe; /* 還連不上：下一圈再試 */ }
    }
  }
  let file = (await res.json()).file;
  for (let i = 0; file.state === 'PROCESSING' && i < 120; i++) {
    await sleep(2500);
    file = await (await call(`${BASE}/v1beta/${file.name}`)).json();
  }
  if (file.state === 'FAILED') throw new Error('Gemini 處理檔案失敗。');
  return { uri: file.uri, name: file.name, mime: file.mimeType || mime, expires: file.expirationTime };
}

export async function testGeminiKey() {
  await call(`${BASE}/v1beta/models?pageSize=1`, {}, { retries: 0 });
  return true;
}

export async function fileAlive(name) {
  try { const f = await (await call(`${BASE}/v1beta/${name}`, {}, { retries: 0 })).json(); return f.state === 'ACTIVE'; }
  catch (e) {
    // 暫時斷線不要當成「檔案不在了」，否則會整段重傳
    if (isTransientNetError(e)) throw e;
    return false;
  }
}

/* ---------- generateContent ---------- */
/**
 * parts: [{text}|{inline:{mime,data}}|{file:{uri,mime}}]
 * opts: {model, system, json:boolean|schema, search:boolean, temperature, thinking}
 * 回傳 {text, sources:[{title,uri}]}
 */
/** 組成 generateContent 的請求內容（直接呼叫與背景工作共用） */
const GEMINI_TIMEOUT = 180000; // 串流請求最多等 3 分鐘，避免網路掛起時進度列永遠停住
async function generateGemini(parts, opts = {}) {
  const s = settings.get();
  const model = opts.model || s.models.analyze;
  const body = buildBody(parts, opts);
  const timeoutMs = opts.timeoutMs || GEMINI_TIMEOUT;
  const ac = new AbortController();
  let timedOut = false;
  const timer = timeoutMs > 0 ? setTimeout(() => { timedOut = true; ac.abort(); }, timeoutMs) : null;
  const onAbort = () => ac.abort();
  if (opts.signal) { if (opts.signal.aborted) ac.abort(); else opts.signal.addEventListener('abort', onAbort, { once: true }); }
  let raw;
  try {
    // 用串流（SSE）：模型想得久也不會被伺服器的 100 秒等待上限切斷（Cloudflare 524）
    const r = await call(`${BASE}/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
      method: 'POST', signal: ac.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    raw = await r.text();
  } catch (e) {
    if (timedOut) throw Object.assign(new Error(`Gemini 等待回應超過 ${Math.round(timeoutMs / 1000)} 秒（逾時）`), { status: 524, timeout: true, provider: 'gemini' });
    throw e;
  } finally {
    clearTimeout(timer);
    if (opts.signal) opts.signal.removeEventListener('abort', onAbort);
  }
  let text = '', finish = '', um = null, feedback = null, got = false; const chunks = [];
  for (const line of raw.split('\n')) {
    if (!line.startsWith('data:')) continue;
    let d; try { d = JSON.parse(line.slice(5)); } catch { continue; }
    if (d.error) throw new Error('Gemini：' + (d.error.message || JSON.stringify(d.error)).slice(0, 300));
    if (d.promptFeedback) feedback = d.promptFeedback;
    if (d.usageMetadata) um = d.usageMetadata;
    const c = d.candidates && d.candidates[0]; if (!c) continue;
    got = true;
    text += (c.content && c.content.parts || []).filter(p => !p.thought && p.text).map(p => p.text).join('');
    if (c.finishReason) finish = c.finishReason;
    if (c.groundingMetadata && c.groundingMetadata.groundingChunks) chunks.push(...c.groundingMetadata.groundingChunks);
  }
  if (!got) throw new Error('模型沒有回應' + (feedback ? `（${JSON.stringify(feedback)}）` : ''));
  if (!text && finish) throw new Error('模型停止：' + finish);
  if (!text || !text.trim()) throw new Error('Gemini 沒有回傳文字' + (finish ? `（${finish}）` : ''));
  const sources = chunks.map(g => g.web).filter(Boolean).map(w => ({ title: w.title, uri: w.uri }));
  usage.add(model, um);
  return { text, sources, finish };
}

/* ---------- 文字工作：照管理者設定的順序用 Claude → Gemini → Groq；額度不足或逾時自動換下一家並跳出提醒（不用等使用者按） ---------- */
const skipped = new Set();          // 這次開啟期間已經換掉的（額度不足或非串流逾時）
const shown = new Set();            // 已經提醒過的（同一家同時有好幾個請求失敗時，只提醒一次）
export const isSkipped = p => skipped.has(p);
/** 現在文字工作實際會先交給哪一家（進度列顯示用；已換掉的不算） */
export function currentTextProvider() { const l = chain(); return l.length ? PROVIDER_ZH[l[0]] : 'Gemini'; }
export const markSkipped = p => { skipped.add(p); };
function chain() {
  const s = settings.get();
  const have = { claude: !!s.anthropicKey, gemini: !!s.apiKey, groq: !!s.groqKey };
  return textOrder(s.textOrder).filter(x => have[x] && !skipped.has(x));
}
const esc = s => String(s || '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
/** 醒目提醒視窗：不等使用者按，呼叫後馬上回來，工作立刻用下一家接著做 */
export function notifyQuotaSwitch(from, to, why, { toLabel = PROVIDER_ZH[to], note = '', key = from + '>' + to, reason = '額度不足' } = {}) {
  if (shown.has(key)) return; shown.add(key);
  modal(`${reason}，已自動切換`,
    `<p><b>${PROVIDER_ZH[from]} ${esc(reason)}，已自動切換為 ${esc(toLabel)} 繼續處理。</b></p>${note}<p>不用再按任何東西，工作已經接著做了。這次開啟網頁期間都會改用 ${PROVIDER_ZH[to]}；重新整理後會再先試 ${PROVIDER_ZH[from]}。</p>`,
    [['知道了', true, 'primary']], { cls: 'alert' });
}
/** 沒有備援可換：清楚告知（不等使用者，錯誤本身仍會丟出去） */
export function notifyNoBackup(msg, { title = '額度不足，沒有可以改用的 AI' } = {}) {
  if (shown.has(msg)) return; shown.add(msg); setTimeout(() => shown.delete(msg), 4000);
  modal(title, `<p><b>${esc(friendlyErrorMessage(msg))}</b></p>`, [['關閉', true, 'primary']], { cls: 'alert' });
}
const POST_TIMEOUT = 35000; // 文字類非串流預設 35 秒；呼叫端可依字數傳 timeoutMs（25–45 秒），不必傻等 85 秒
const isTimeoutStatus = st => st === 408 || st === 502 || st === 503 || st === 504 || st === 522 || st === 524 || st === 529;
const isSwitchableTimeout = e => !!(e && (e.timeout || isTimeoutStatus(e.status) || /逾時|timeout|timed out|overloaded|HTTP 52[249]|HTTP 50[234]/i.test(e.message || '')));
async function postJSON(path, body, extraHeaders = {}, { signal, timeoutMs = POST_TIMEOUT } = {}) {
  const ac = new AbortController();
  let timedOut = false;
  const timer = timeoutMs > 0 ? setTimeout(() => { timedOut = true; ac.abort(); }, timeoutMs) : null;
  const onAbort = () => ac.abort();
  if (signal) { if (signal.aborted) ac.abort(); else signal.addEventListener('abort', onAbort, { once: true }); }
  let r, raw = '';
  try {
    r = await fetch(API + path, { method: 'POST', signal: ac.signal, headers: { ...auth(), 'content-type': 'application/json', ...extraHeaders }, body: JSON.stringify(body) });
    raw = await r.text();
  } catch (e) {
    if (timedOut) return { error: `等待回應超過 ${Math.round(timeoutMs / 1000)} 秒（逾時）`, status: 524, timeout: true };
    if (signal && signal.aborted) throw new Error('已取消');
    throw Object.assign(new Error('連線不穩，連不上伺服器'), { network: true });
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
  let d = {}; try { d = JSON.parse(raw); } catch {}
  if (!r.ok) {
    const msg = (d.error && (d.error.message || d.error)) || (r.status === 524 ? '伺服器等待回應逾時（HTTP 524）' : ('HTTP ' + r.status));
    return { error: String(msg), status: r.status, timeout: isTimeoutStatus(r.status) };
  }
  return { data: d };
}
async function generateWith(prov, parts, opts = {}) {
  const s = settings.get();
  if (prov === 'gemini') return generateGemini(parts, opts);
  if (prov === 'claude') {
    const { data, error, status, timeout } = await postJSON('/claude/v1/messages', claudeRequest(parts, opts, s.claudeModel), { 'anthropic-version': '2023-06-01' }, { signal: opts.signal, timeoutMs: opts.timeoutMs });
    if (error) { if (isQuotaError('claude', status, error)) throw new QuotaError('claude', error); throw Object.assign(new Error('Claude：' + error.slice(0, 300)), { status, timeout, provider: 'claude' }); }
    const o = claudeText(data); if (!o.text || !o.text.trim()) throw new Error('Claude 沒有回應' + (o.finish ? `（${o.finish}）` : ''));
    return { text: o.text, sources: [], finish: o.finish };
  }
  const { data, error, status, timeout } = await postJSON('/groq/chat/completions', groqRequest(parts, opts, s.groqTextModel || DEFAULT_GROQ_TEXT_MODEL), {}, { signal: opts.signal, timeoutMs: opts.timeoutMs });
  if (error) { if (isQuotaError('groq', status, error)) throw new QuotaError('groq', error); throw Object.assign(new Error('Groq：' + error.slice(0, 300)), { status, timeout, provider: 'groq' }); }
  const o = groqText(data); if (!o.text || !o.text.trim()) throw new Error('Groq 沒有回應' + (o.finish ? `（${o.finish}）` : ''));
  return { text: o.text, sources: [], finish: o.finish };
}
export async function generate(parts, opts = {}) {
  // 有錄音、圖片、PDF 或要上網搜尋的工作只能用 Gemini
  if (!textOnly(parts, opts)) return generateGemini(parts, opts);
  const timeoutMs = opts.timeoutMs != null
    ? opts.timeoutMs
    : textTimeoutMs(inputTextLength(parts, opts.system), opts.timeoutKind || 'text');
  opts = { ...opts, timeoutMs };
  const list = chain();
  if (!list.length) return generateGemini(parts, opts);
  for (let k = 0; k < list.length; k++) {
    const prov = list[k];
    if (skipped.has(prov)) continue;
    if (opts.onProvider) { try { opts.onProvider(PROVIDER_ZH[prov], prov); } catch {} }
    try { return await generateWith(prov, parts, opts); }
    catch (e) {
      const tooLarge = isRequestTooLarge(e);
      const quota = !tooLarge && (e.quota || isQuotaError(prov, e.status, e.message));
      const timedOut = !quota && !tooLarge && isSwitchableTimeout(e);
      if (!quota && !timedOut && !tooLarge) throw e;
      const reason = quota ? '額度不足' : tooLarge ? '這次請求太大' : '回應逾時或伺服器忙碌';
      const next = list.slice(k + 1).find(x => !skipped.has(x));
      if (!next) {
        if (tooLarge) throw Object.assign(new Error('這段文字太長，超過模型單次上限。'), { tooLarge: true, status: e.status, provider: prov });
        const m = quota
          ? `${PROVIDER_ZH[prov]} 額度不足，也沒有其他可以改用的 AI（請聯絡管理者加值或設定其他金鑰）。`
          : `${PROVIDER_ZH[prov]} 回應太久逾時，也沒有其他可以改用的備援 AI。`;
        notifyNoBackup(m, { title: quota ? '額度不足，沒有可以改用的 AI' : '模型回應逾時，沒有可以改用的 AI' });
        throw Object.assign(new Error(m), { quota: !!quota, timeout: !!timedOut, provider: prov });
      }
      if (!tooLarge) skipped.add(prov); // 單次太長不要把這家整場畫叉，下一段可能就過得了
      notifyQuotaSwitch(prov, next, e.message, { reason }); // 不 await：提醒歸提醒，下一圈立刻用下一家接著做
    }
  }
  throw new Error('沒有可以用的 AI');
}

export async function generateJSON(parts, opts = {}) {
  const { text, sources } = await generate(parts, { ...opts, json: opts.json || true });
  return { data: parseJSONLoose(text), sources };
}
/* ---------- 專用語音轉文字：Interactions API（gemini-3.5-transcribe） ---------- */
/**
 * opts: {vocab:string[], diarize:boolean, smart:boolean, languages:string[]}
 * 回傳 {text, segments:[{speaker, text}]}
 */
/** 專用語音轉文字的請求內容（直接呼叫與背景工作共用） */
export function transcribeBody(file, opts = {}) {
  const s = settings.get();
  const tc = {};
  if (opts.languages && opts.languages.length) tc.language_codes = opts.languages;
  if (opts.diarize) tc.mode = { type: 'verbatim', diarization_mode: 'speaker' };
  else {
    if (opts.smart) tc.mode = 'smart';
    if (opts.vocab && opts.vocab.length) tc.custom_vocabulary = opts.vocab.slice(0, 1000);
  }
  return { model: s.models.transcribe, input: [{ type: 'audio', uri: file.uri, mime_type: file.mime }], generation_config: { transcription_config: tc } };
}
export async function transcribe(file, opts = {}) {
  const body = transcribeBody(file, opts);
  let d = await (await call(`${BASE}/v1beta/interactions`, { method: 'POST', signal: opts.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  for (let i = 0; d.status && !/complete|succeed|done/i.test(d.status) && !/fail|error|cancel/i.test(d.status) && i < 400; i++) {
    await sleep(3000);
    d = await (await call(`${BASE}/v1beta/${d.id || d.name}`)).json();
  }
  if (d.status && /fail|error|cancel/i.test(d.status)) throw new Error('轉錄失敗：' + JSON.stringify(d.error || d.status));
  const contents = [];
  for (const st of d.steps || d.outputs || []) {
    if (st.type && st.type !== 'model_output') continue;
    for (const c of st.content || [st]) if (c.type === 'text' || c.text) contents.push(c);
  }
  if (!contents.length && d.output_text) contents.push({ text: d.output_text });
  const text = contents.map(c => c.text).join('');
  const words = contents.flatMap(c => (c.annotations || []).filter(a => a.type === 'word_info'));
  let segments = [];
  if (opts.diarize && words.length) {
    for (const w of words) {
      const last = segments[segments.length - 1];
      if (last && last.speaker === w.speaker) last.text += joinWord(last.text, w.text);
      else segments.push({ speaker: w.speaker || '?', start: parseFloat(w.start_offset) || 0, text: w.text });
    }
  }
  return { text, segments };
}
function joinWord(prev, w) {
  return /[A-Za-z0-9]$/.test(prev) && /^[A-Za-z0-9]/.test(w) ? ' ' + w : w;
}

/* ---------- 用量估算（依 usageMetadata 累計） ---------- */
export const usage = {
  get() { try { return JSON.parse(localStorage.getItem('rt.usage') || '{}'); } catch { return {}; } },
  add(model, u) {
    if (!u) return;
    const all = this.get();
    const m = all[model] || { in: 0, out: 0, calls: 0 };
    m.in += u.promptTokenCount || 0; m.out += (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0); m.calls++;
    all[model] = m;
    try { localStorage.setItem('rt.usage', JSON.stringify(all)); } catch {}
  },
  reset() { localStorage.removeItem('rt.usage'); },
};
