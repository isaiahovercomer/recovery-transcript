// Gemini API：經後端轉送（金鑰只在後端，由管理者設定）
import { settings } from './store.js';
import { buildBody, parseJSONLoose } from './stages-core.js';
export { buildBody, parseJSONLoose };
import { API, session } from './auth.js';
import { modal, toast } from './ui.js';
import { textOrder, isQuotaError, QuotaError, PROVIDER_ZH, claudeRequest, claudeText, groqRequest, groqText, openaiRequest, openaiText, deepseekRequest, deepseekText, textOnly, DEFAULT_GROQ_TEXT_MODEL, DEFAULT_OPENAI_TEXT_MODEL, DEFAULT_DEEPSEEK_MODEL } from './ai-chain.js';
import { isRequestTooLarge, friendlyErrorMessage, textTimeoutMs, textMaxTimeoutMs, inputTextLength } from './friendly-error.js';
import { readTextStream } from './text-stream.js';
import { consumeGeminiSse, geminiTimeoutError } from './gemini-sse.js';
import { waitForNetwork, isTransientNetError } from './net-resume.js';
import { cooldownText } from './gemini-tier.js';
import { EDGE_SEC, classifyAiError, isTruncatedFinish, truncatedError, waitFromHeaders } from './ai-limits.js';

const BASE = API + '/gemini';

function auth() {
  const t = session.get();
  if (!t) throw new Error('請先登入（右上角「登入」）。');
  return { Authorization: 'Bearer ' + t };
}

/* 等 Google 冷卻：畫面下方顯示「等待 Google 冷卻 42 秒後自動繼續（第 3/12 段）」每秒倒數，時間到自動往下做 */
const COOLDOWN_MAX_WAITS = 60;   // 每分鐘上限最多連續等 60 次（約 1 小時），再不行才停
export async function cooldownWait(ms, { signal, seg } = {}) {
  const end = Date.now() + ms;
  let el = null;
  try {
    if (typeof document !== 'undefined') {
      el = document.createElement('div'); el.className = 'cooldown-banner'; el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    for (;;) {
      const left = (end - Date.now()) / 1000;
      if (left <= 0) break;
      if (signal && signal.aborted) throw Object.assign(new Error('已取消'), { name: 'AbortError' });
      if (el) el.textContent = cooldownText(left, seg ? seg.i : -1, seg ? seg.n : 0);
      await sleep(Math.min(1000, Math.max(50, left * 1000)));
    }
  } finally { if (el) el.remove(); }
}
async function call(url, opts = {}, { retries = 3, onRetry, timeoutMs = 0, seg = null, onCooldown = null } = {}) {
  let last, rateWaits = 0;
  const headers = { ...auth(), ...(opts.headers || {}) }; // 沒登入就立刻告知，不要當成網路錯誤重試
  for (let i = 0; i <= retries; i++) {
    let r, to = null, timedOut = false;
    // 有設逾時：伺服器一直不回應就不要無聲地等下去，改成明確報錯並可重試
    const ctl = timeoutMs ? new AbortController() : null;
    if (ctl) {
      to = setTimeout(() => { timedOut = true; ctl.abort(); }, timeoutMs);
      if (opts.signal) { if (opts.signal.aborted) ctl.abort(); else opts.signal.addEventListener('abort', () => ctl.abort(), { once: true }); }
    }
    try {
      r = await fetch(url, { ...opts, headers, ...(ctl ? { signal: ctl.signal } : {}) });
      clearTimeout(to);
    } catch (e) {
      clearTimeout(to);
      if (opts.signal && opts.signal.aborted) throw e;
      last = timedOut ? Object.assign(new Error(`伺服器 ${Math.round(timeoutMs / 1000)} 秒沒有回應`), { network: true, timeout: true })
        : Object.assign(new Error('連線不穩，連不上伺服器'), { network: true });
      if (onRetry && i < retries) onRetry(last, i + 1);
      await sleep(1500 * (i + 1)); continue;
    }
    if (r.ok) return r;
    const body = await r.text().catch(() => '');
    let msg = body;
    try { msg = JSON.parse(body).error.message; } catch {}
    last = new Error(r.status === 401 || r.status === 402 || r.status === 403 ? msg.slice(0, 300) : `Gemini ${r.status}：${msg.slice(0, 400)}`);
    last.status = r.status;
    if (r.status === 429 && isQuotaError('gemini', 429, msg) && /quota|RESOURCE_EXHAUSTED|billing|spend(?:ing)? cap/i.test(msg)) throw Object.assign(last, { quota: true, provider: 'gemini' }); // 額度用完：重試也沒用，直接丟出去讓上層換別家
    if (r.status === 429 && rateWaits < COOLDOWN_MAX_WAITS) {
      // 每分鐘上限（不是額度用完）：照 Google 說的秒數等（「Please retry in 39s」，沒寫就等約 60 秒），不算失敗次數、不限 3 次，等完自動繼續
      const rm = /retry in ([\d.]+)\s*s/i.exec(msg);
      if (onRetry) onRetry(last, i + 1);
      rateWaits++; i--;
      if (onCooldown) onCooldown('start');
      try { await cooldownWait(Math.min(120000, rm ? (Number(rm[1]) + 3) * 1000 : 65000), { signal: opts.signal, seg }); } finally { if (onCooldown) onCooldown('end'); }
      continue;
    }
    if (r.status === 429 || r.status >= 500) {
      if (onRetry && i < retries) onRetry(last, i + 1);
      await sleep(4000 * (i + 1)); continue;
    }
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
  }, { retries: 2, timeoutMs: 30000, onRetry: (e, n) => onProgress && onProgress(0, `連線上傳區失敗（${e.status ? 'HTTP ' + e.status + '：' : ''}${String(e.message).slice(0, 120)}），第 ${n} 次重試…`) });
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
const GEMINI_TIMEOUT = 300000; // 串流整次最多等 5 分鐘；閒置無資料另由 timeoutMs／idleMs 控制
async function generateGemini(parts, opts = {}) {
  const s = settings.get();
  const model = opts.model || s.models.analyze;
  const body = buildBody(parts, opts);
  // idle：多久沒新資料才換備援；max：整次最長（思考模型可能超過 30 秒，串流本來就是為了避開 CF 100 秒上限）
  const idleMs = opts.timeoutMs != null ? opts.timeoutMs : 45000;
  const maxMs = opts.maxTimeoutMs != null ? opts.maxTimeoutMs : Math.max(idleMs, GEMINI_TIMEOUT);
  const ac = new AbortController();
  let headerTimedOut = false;
  const armHeader = () => (idleMs > 0 ? setTimeout(() => { headerTimedOut = true; ac.abort(); }, idleMs) : null);
  let headerTimer = armHeader();
  const onAbort = () => ac.abort();
  if (opts.signal) { if (opts.signal.aborted) ac.abort(); else opts.signal.addEventListener('abort', onAbort, { once: true }); }
  try {
    // 串流中途被切斷（網路重置、手機休眠、Worker 重啟）或沒收到結束訊號：整段重來，最多再試 2 次（最後一次有字就收下）
    for (let attempt = 0; ; attempt++) {
      try {
        const r = await call(`${BASE}/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
          method: 'POST', signal: ac.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
        }, { seg: opts.seg || null, onCooldown: ph => { if (ph === 'start') { clearTimeout(headerTimer); headerTimer = null; } else if (!headerTimer) headerTimer = armHeader(); } });   // 等 Google 冷卻時暫停「沒回應」計時
        if (headerTimer) clearTimeout(headerTimer);
        const out = await consumeGeminiSse(r, { idleMs, maxMs, signal: ac.signal, onText: opts.onText || opts.onChunk });
        if (!out.finish && attempt < 2 && !ac.signal.aborted) { await sleep(1500 * (attempt + 1)); continue; }
        usage.add(model, out.um);
        return { text: out.text, sources: out.sources, finish: out.finish };
      } catch (e) {
        if (e && e.streamDropped && attempt < 2 && !ac.signal.aborted) { await sleep(1500 * (attempt + 1)); continue; }
        throw e;
      }
    }
  } catch (e) {
    if (headerTimedOut) throw geminiTimeoutError(idleMs, 'idle');
    throw e;
  } finally {
    if (headerTimer) clearTimeout(headerTimer);
    if (opts.signal) opts.signal.removeEventListener('abort', onAbort);
  }
}

/* ---------- 文字工作：照管理者設定的順序用 Claude → Gemini → Groq；額度不足或逾時自動換下一家並跳出提醒（不用等使用者按） ---------- */
// 暫時先不用的那幾家：逾時 3 分鐘、額度不足 10 分鐘後再試（0.56.1 以前整次開啟期間都不再用，Claude 逾時一次之後就只剩 Gemini）
const skipUntil = new Map(), SKIP_MS = { timeout: 3 * 60000, quota: 10 * 60000 };
const skipped = {
  has(p) { const t = skipUntil.get(p); if (!t) return false; if (Date.now() < t.until) return true; skipUntil.delete(p); return false; },
  add(p, why = 'quota') { skipUntil.set(p, { until: Date.now() + SKIP_MS[why], why }); },
  retryTimeouts() { for (const [p, t] of skipUntil) if (t.why === 'timeout') skipUntil.delete(p); },
  clear() { skipUntil.clear(); },
};
const shown = new Set();            // 已經提醒過的（同一家同時有好幾個請求失敗時，只提醒一次）
export const isSkipped = p => skipped.has(p);
/** 現在文字工作實際會先交給哪一家（進度列顯示用；已換掉的不算） */
export function currentTextProvider() { const l = chain(); return l.length ? PROVIDER_ZH[l[0]] : 'Gemini'; }
/** 現在文字工作會先交給哪一家（程式用的名稱與模型；算每段大小用） */
export function currentTextProviderInfo() {
  const l = chain(); const prov = l[0] || 'gemini'; const s = settings.get();
  const model = prov === 'claude' ? s.claudeModel : prov === 'openai' ? (s.openaiTextModel || DEFAULT_OPENAI_TEXT_MODEL) : prov === 'deepseek' ? DEFAULT_DEEPSEEK_MODEL : prov === 'groq' ? (s.groqTextModel || DEFAULT_GROQ_TEXT_MODEL) : ((s.models && s.models.light) || '');
  return { prov, model: model || '' };
}
export const markSkipped = p => { skipped.add(p); };
function chain() {
  const s = settings.get();
  const have = { claude: !!s.anthropicKey, openai: !!s.openaiKey, deepseek: !!s.deepseekKey, gemini: !!s.apiKey, groq: !!s.groqKey };
  const all = textOrder(s.textOrder).filter(x => have[x]), l = all.filter(x => !skipped.has(x));
  if (!l.length && all.length) { skipped.clear(); return all; }   // 每一家都暫停中：從頭再試，不要只剩一家
  return l;
}
const esc = s => String(s || '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
/** 成功自動改用備援時用角落提示，不擋住工作；沒有備援可換時才用醒目視窗 */
export function notifyQuotaSwitch(from, to, why, { toLabel = PROVIDER_ZH[to], note = '', key = from + '>' + to, reason = '額度不足' } = {}) {
  if (shown.has(key)) return; shown.add(key);
  const extra = String(note || '').replace(/<[^>]+>/g, '').trim();
  toast(`${PROVIDER_ZH[from]} ${reason}，已自動切換為 ${toLabel} 繼續處理。接下來幾分鐘會先用 ${PROVIDER_ZH[to]}。` + (extra ? extra : ''));
}
/** 沒有備援可換：清楚告知（不等使用者，錯誤本身仍會丟出去） */
export function notifyNoBackup(msg, { title = '額度不足，沒有可以改用的 AI' } = {}) {
  if (shown.has(msg)) return; shown.add(msg); setTimeout(() => shown.delete(msg), 4000);
  modal(title, `<p><b>${esc(friendlyErrorMessage(msg))}</b></p>`, [['關閉', true, 'primary']], { cls: 'alert', html: true });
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
    return { error: String(msg), status: r.status, timeout: isTimeoutStatus(r.status), retryAfterMs: waitFromHeaders(r.headers) };
  }
  return { data: d };
}
/** 前台 → 後端是「非串流」請求，Cloudflare 約 100 秒就會 524：最多只等 EDGE_SEC 秒，不要白等到 300 秒 */
const proxyTimeout = opts => { const t = opts.maxTimeoutMs || opts.timeoutMs || POST_TIMEOUT; return Math.min(t, EDGE_SEC * 1000); };
/** 把「各家回的錯誤」整理成統一的錯誤：429 每分鐘上限（可等）跟額度用完（要換家）分開；保留 Retry-After／重置時間 */
function providerError(prov, error, status, timeout, retryAfterMs) {
  const msg = String(error);
  const cls = classifyAiError({ status, message: msg, retryAfterMs, timeout });
  if (cls.kind === 'rate') return Object.assign(new Error(`${PROVIDER_ZH[prov]}：${msg.slice(0, 300)}`), { status, rate: true, retryAfterMs: cls.waitMs, provider: prov });
  if (cls.kind === 'quota' || isQuotaError(prov, status, msg)) return Object.assign(new QuotaError(prov, msg), { status, retryAfterMs, rawMessage: msg });
  return Object.assign(new Error(`${PROVIDER_ZH[prov]}：${msg.slice(0, 300)}`), { status, timeout, provider: prov, retryAfterMs });
}
/** 輸出被截斷（finish_reason=length／stop_reason=max_tokens／MAX_TOKENS）：要求「截斷就算失敗」的工作（翻譯）才丟錯，讓呼叫端把這段切小重做 */
function checkTruncated(opts, prov, o) { if (opts.failOnTruncate && isTruncatedFinish(o && o.finish)) throw truncatedError(PROVIDER_ZH[prov] || prov, o.finish, { provider: prov }); }
/** 長篇輸出（歸納總結）：Claude、OpenAI 用串流收，不受 100 秒限制 */
async function streamWith(prov, req, path, opts, headers = {}) {
  const ac = new AbortController(); let late = false;
  const stop = () => ac.abort(); if (opts.signal) { if (opts.signal.aborted) stop(); else opts.signal.addEventListener('abort', stop, { once: true }); }
  const timer = setTimeout(() => { late = true; stop(); }, EDGE_SEC * 1000);   // 只限「開始有回應」的時間
  try {
    let r;
    try { r = await fetch(API + path, { method: 'POST', signal: ac.signal, headers: { ...auth(), 'content-type': 'application/json', ...headers }, body: JSON.stringify({ ...req, stream: true }) }); }
    catch (e) {
      if (late) throw providerError(prov, `等待回應超過 ${EDGE_SEC} 秒（逾時）`, 524, true);
      if (opts.signal && opts.signal.aborted) throw new Error('已取消');
      throw Object.assign(new Error('連線不穩，連不上伺服器'), { network: true });
    }
    clearTimeout(timer);
    if (!r.ok) { const raw = await r.text(); let d = {}; try { d = JSON.parse(raw); } catch { /* 不是 JSON */ } throw providerError(prov, (d.error && (d.error.message || d.error)) || 'HTTP ' + r.status, r.status, isTimeoutStatus(r.status), waitFromHeaders(r.headers)); }
    let o;
    try { o = await readTextStream(r, prov, { onText: opts.onText }); }
    catch (e) {
      if (opts.signal && opts.signal.aborted) throw new Error('已取消');
      if (e.sse) throw providerError(prov, e.message, e.status, isTimeoutStatus(e.status));
      throw e.timeout ? e : Object.assign(new Error(`${PROVIDER_ZH[prov]} 回應傳到一半斷了（連線逾時）`), { status: 524, timeout: true, provider: prov });
    }
    checkTruncated(opts, prov, o); if (!o.text.trim()) throw new Error(PROVIDER_ZH[prov] + ' 沒有回應' + (o.finish ? `（${o.finish}）` : ''));
    return { text: o.text, sources: [], finish: o.finish };
  } finally { clearTimeout(timer); if (opts.signal) opts.signal.removeEventListener('abort', stop); }
}
async function generateWith(prov, parts, opts = {}) {
  const s = settings.get();
  if (opts.stream && prov === 'claude') return streamWith(prov, claudeRequest(parts, opts, s.claudeModel), '/claude/v1/messages', opts, { 'anthropic-version': '2023-06-01' });
  if (opts.stream && prov === 'openai') return streamWith(prov, openaiRequest(parts, opts, s.openaiTextModel || DEFAULT_OPENAI_TEXT_MODEL), '/openai/chat/completions', opts);
  if (prov === 'gemini') { const r = await generateGemini(parts, opts); checkTruncated(opts, 'gemini', r); return r; }
  if (prov === 'claude') {
    const { data, error, status, timeout, retryAfterMs } = await postJSON('/claude/v1/messages', claudeRequest(parts, opts, s.claudeModel), { 'anthropic-version': '2023-06-01' }, { signal: opts.signal, timeoutMs: proxyTimeout(opts) });
    if (error) throw providerError('claude', error, status, timeout, retryAfterMs);
    const o = claudeText(data); checkTruncated(opts, 'claude', o); if (!o.text || !o.text.trim()) throw new Error('Claude 沒有回應' + (o.finish ? `（${o.finish}）` : ''));
    return { text: o.text, sources: [], finish: o.finish };
  }
  if (prov === 'deepseek') {
    const { data, error, status, timeout, retryAfterMs } = await postJSON('/deepseek/chat/completions', deepseekRequest(parts, opts, DEFAULT_DEEPSEEK_MODEL), {}, { signal: opts.signal, timeoutMs: proxyTimeout(opts) });
    if (error) throw providerError('deepseek', error, status, timeout, retryAfterMs);
    const o = deepseekText(data); checkTruncated(opts, 'deepseek', o); if (!o.text || !o.text.trim()) throw new Error('DeepSeek 沒有回應' + (o.finish ? `（${o.finish}）` : ''));
    return { text: o.text, sources: [], finish: o.finish };
  }
  if (prov === 'openai') {
    const { data, error, status, timeout, retryAfterMs } = await postJSON('/openai/chat/completions', openaiRequest(parts, opts, s.openaiTextModel || DEFAULT_OPENAI_TEXT_MODEL), {}, { signal: opts.signal, timeoutMs: proxyTimeout(opts) });
    if (error) throw providerError('openai', error, status, timeout, retryAfterMs);
    const o = openaiText(data); checkTruncated(opts, 'openai', o); if (!o.text || !o.text.trim()) throw new Error('OpenAI 沒有回應' + (o.finish ? `（${o.finish}）` : ''));
    return { text: o.text, sources: [], finish: o.finish };
  }
  const { data, error, status, timeout, retryAfterMs } = await postJSON('/groq/chat/completions', groqRequest(parts, opts, s.groqTextModel || DEFAULT_GROQ_TEXT_MODEL), {}, { signal: opts.signal, timeoutMs: proxyTimeout(opts) });
  if (error) throw providerError('groq', error, status, timeout, retryAfterMs);
  const o = groqText(data); checkTruncated(opts, 'groq', o); if (!o.text || !o.text.trim()) throw new Error('Groq 沒有回應' + (o.finish ? `（${o.finish}）` : ''));
  return { text: o.text, sources: [], finish: o.finish };
}
const RATE_WAIT_INLINE_MS = 90000;   // 每分鐘上限的重置時間在 90 秒內：直接等；更久的有備援就先換家
/** 可中途取消的倒數等待；每秒回報剩餘秒數 */
export function waitCountdown(ms, signal, tick) {
  return new Promise((resolve, reject) => {
    const end = Date.now() + Math.max(0, ms);
    const fail = () => reject(Object.assign(new Error('已取消'), { cancelled: true, name: 'AbortError' }));
    if (signal && signal.aborted) return fail();
    let iv;
    const done = () => { clearInterval(iv); if (signal) signal.removeEventListener('abort', onAbort); };
    const onAbort = () => { done(); fail(); };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    const step = () => { const left = end - Date.now(); if (left <= 0) { done(); resolve(); return; } if (tick) tick(Math.ceil(left / 1000)); };
    iv = setInterval(step, 1000); step();
  });
}
/** 0.45.0：指定用 Claude 看圖／PDF（辨識掃描檔用；不走備援，失敗讓呼叫端決定） */
export async function generateClaude(parts, opts = {}) { return generateWith('claude', parts, opts); }
export async function generate(parts, opts = {}) {
  // 有錄音、圖片、PDF 或要上網搜尋的工作只能用 Gemini
  if (!textOnly(parts, opts)) return generateGemini(parts, opts);
  const kind = opts.timeoutKind || 'text';
  const nChars = inputTextLength(parts, opts.system);
  const timeoutMs = opts.timeoutMs != null ? opts.timeoutMs : textTimeoutMs(nChars, kind);
  const maxTimeoutMs = opts.maxTimeoutMs != null ? opts.maxTimeoutMs : textMaxTimeoutMs(nChars, kind);
  opts = { ...opts, timeoutMs, maxTimeoutMs };
  const list = chain();
  if (!list.length) return generateGemini(parts, opts);
  let rateTries = 0; const tried = [];   // 每一家為什麼沒成，全部失敗時一起說清楚
  for (let k = 0; k < list.length; k++) {
    const prov = list[k];
    if (skipped.has(prov)) continue;
    if (opts.onProvider) { try { opts.onProvider(PROVIDER_ZH[prov], prov); } catch {} }
    try { return await generateWith(prov, parts, opts); }
    catch (e) {
      const cls = classifyAiError(e);
      if (cls.kind === 'truncated') throw e;   // 輸出被截斷：換家沒有用（別家上限可能更小），交給呼叫端把這段切小重做
      const rate = cls.kind === 'rate';
      // 每分鐘上限（429，不是額度用完）：等 Retry-After／額度重置時間後同一家再試，不要把這家整場畫叉
      if (rate && opts.waitOnRate !== false && cls.waitMs <= RATE_WAIT_INLINE_MS && rateTries < 4) {
        rateTries++;
        await waitCountdown(cls.waitMs, opts.signal, sec => { if (opts.onWait) { try { opts.onWait({ sec, reason: 'rate', provider: prov }); } catch {} } });
        k--; continue;
      }
      const tooLarge = isRequestTooLarge(e);
      const quota = !tooLarge && !rate && (e.quota || isQuotaError(prov, e.status, e.message));
      const timedOut = !quota && !tooLarge && !rate && (isSwitchableTimeout(e) || e.status >= 500);
      if (!quota && !timedOut && !tooLarge && !rate) throw e;
      const reason = quota ? '額度不足' : rate ? '太忙（每分鐘次數或 token 上限）' : tooLarge ? '這次請求太大' : '回應逾時或伺服器忙碌';
      const next = list.slice(k + 1).find(x => !skipped.has(x));
      tried.push(`${PROVIDER_ZH[prov]} ${quota ? '額度用完' : rate ? '太忙' : tooLarge ? '說內容太長' : '逾時或忙碌'}`);
      if (!next) {
        if (tooLarge) throw Object.assign(new Error('這段文字太長，超過模型單次上限。'), { tooLarge: true, status: e.status, provider: prov });
        if (rate) throw Object.assign(e, { rate: true, retryAfterMs: cls.waitMs });   // 沒有別家可換：把「要等多久」交給呼叫端（翻譯會等到重置再續）
        skipped.retryTimeouts();   // 再按一次時，從第一家重新開始
        const m = tried.length > 1 ? `AI 都沒有成功：${tried.join('、')}，也沒有其他可以改用的 AI。請稍後再按一次，會從 ${PROVIDER_ZH[list[0]]} 重新開始；額度用完的要請管理者加值。`
          : quota
          ? `${PROVIDER_ZH[prov]} 額度不足，也沒有其他可以改用的 AI（請聯絡管理者加值或設定其他金鑰）。`
          : `${PROVIDER_ZH[prov]} 回應太久逾時，也沒有其他可以改用的備援 AI。`;
        notifyNoBackup(m, { title: tried.length > 1 ? 'AI 都沒有成功' : quota ? '額度不足，沒有可以改用的 AI' : '模型回應逾時，沒有可以改用的 AI' });
        throw Object.assign(new Error(m), { quota: !!quota, timeout: !!timedOut, provider: prov });
      }
      if (!tooLarge && !rate) skipped.add(prov, quota ? 'quota' : 'timeout'); // 單次太長、每分鐘上限只是暫時的：不要把這家整場畫叉，下一段可能就過得了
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

/** 0.45.0：哪幾家有金鑰（辨識掃描檔時決定能不能雙引擎比對）。注意：這裡的金鑰是前台設定的；用後端代管金鑰的站台由 /claude 代理處理，失敗時呼叫端會改用另一家 */
export function visionEngines() {
  const s = settings.get();
  return { claude: !!s.anthropicKey, gemini: !!s.apiKey };
}
