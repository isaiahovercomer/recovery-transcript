// Gemini API：經後端轉送（金鑰只在後端，由管理者設定）
import { settings } from './store.js';
import { API, session } from './auth.js';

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
  return new Promise(res => {
    const done = () => { clearTimeout(t); removeEventListener('online', on); signal && signal.removeEventListener('abort', done); res(); };
    const on = () => setTimeout(done, 1500); // 剛連上通常還不穩，稍等一下
    const t = setTimeout(done, navigator.onLine === false ? 10 * 60e3 : ms);
    addEventListener('online', on);
    signal && signal.addEventListener('abort', done);
  });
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
  catch { return false; }
}

/* ---------- generateContent ---------- */
/**
 * parts: [{text}|{inline:{mime,data}}|{file:{uri,mime}}]
 * opts: {model, system, json:boolean|schema, search:boolean, temperature, thinking}
 * 回傳 {text, sources:[{title,uri}]}
 */
/** 組成 generateContent 的請求內容（直接呼叫與背景工作共用） */
export function buildBody(parts, opts = {}) {
  const body = {
    contents: [{ role: 'user', parts: parts.map(p => p.text != null ? { text: p.text }
      : p.inline ? { inline_data: { mime_type: p.inline.mime, data: p.inline.data } }
      : { file_data: { mime_type: p.file.mime, file_uri: p.file.uri } }) }],
    generationConfig: { temperature: opts.temperature ?? 0.2, maxOutputTokens: opts.maxTokens || 65536 },
  };
  if (opts.system) body.systemInstruction = { parts: [{ text: opts.system }] };
  if (opts.json && !opts.search) {
    body.generationConfig.responseMimeType = 'application/json';
    if (typeof opts.json === 'object') body.generationConfig.responseSchema = opts.json;
  }
  if (opts.thinking) body.generationConfig.thinkingConfig = { thinkingLevel: opts.thinking };
  if (opts.search) body.tools = [{ google_search: {} }];
  return body;
}

export async function generate(parts, opts = {}) {
  const s = settings.get();
  const model = opts.model || s.models.analyze;
  const body = buildBody(parts, opts);
  // 用串流（SSE）：模型想得久也不會被伺服器的 100 秒等待上限切斷（Cloudflare 524）
  const r = await call(`${BASE}/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
    method: 'POST', signal: opts.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const raw = await r.text();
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
  const sources = chunks.map(g => g.web).filter(Boolean).map(w => ({ title: w.title, uri: w.uri }));
  usage.add(model, um);
  return { text, sources, finish };
}

export async function generateJSON(parts, opts = {}) {
  const { text, sources } = await generate(parts, { ...opts, json: opts.json || true });
  return { data: parseJSONLoose(text), sources };
}
export function parseJSONLoose(t) {
  try { return JSON.parse(t); } catch {}
  const m = t.match(/```(?:json)?\s*([\s\S]*?)```/); if (m) { try { return JSON.parse(m[1]); } catch {} }
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  const a2 = t.indexOf('['), b2 = t.lastIndexOf(']');
  const cands = [];
  if (a >= 0 && b > a) cands.push(t.slice(a, b + 1));
  if (a2 >= 0 && b2 > a2) cands.push(t.slice(a2, b2 + 1));
  for (const c of cands) { try { return JSON.parse(c); } catch {} }
  throw new Error('模型回傳的 JSON 無法解析：' + t.slice(0, 200));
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
