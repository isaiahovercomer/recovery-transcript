// 背景 AI 工作（綱要辨識 ocr、錄音聽寫 generate、專用語音轉文字 transcribe）：前台先把檔案上傳到 Gemini，再交一個工作給後端；
// 後端用 Durable Object 的 alarm 在背景呼叫 Gemini（最長 15 分鐘），結果存在 D1。
// 前台斷線、關掉頁面都不影響；回來用工作 id 查狀態、拿結果。失敗會自動重試，也可手動「重新辨識」。
import { json, err } from './http.js';
import { maxTriesFor, retryDelayMs } from './retry.js';

const GEMINI = 'https://generativelanguage.googleapis.com';
const MAX_BODY = 900 * 1024;          // 工作內容上限（檔案要先上傳，這裏只放檔案網址與提示）
const MAX_TRIES = 3;
const STALL_MS = 16 * 60 * 1000;      // 執行超過 16 分鐘沒結果 = 卡住
const KEEP_MS = 7 * 24 * 3600 * 1000; // 工作保留 7 天
const now = () => Date.now();
const rid = (n = 16) => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');

const ensured = new WeakSet();
export async function ensure(env) {
  if (ensured.has(env.DB)) return;
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'ocr', label TEXT NOT NULL DEFAULT '',
    model TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued',
    result TEXT, finish TEXT, error TEXT, attempts INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, started_at INTEGER, finished_at INTEGER)`).run();
  try { await env.DB.prepare('ALTER TABLE jobs ADD COLUMN ext TEXT').run(); } catch { /* 已經有這欄 */ }
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_jobs_user ON jobs(user_id, created_at)').run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status, updated_at)').run();
  ensured.add(env.DB);
}

/** 叫醒這個工作的 Durable Object，讓它在背景執行 */
// 固定放在美國西部的機房：Gemini 不服務香港等地區，背景工作若被放在離台灣近的香港機房會被拒絕
// （「User location is not supported」）。名稱加上 @wnam，舊的（可能在香港）就不再使用
export async function kick(env, id, delay = 0) {
  const stub = env.JOBS.get(env.JOBS.idFromName(id + '@wnam'), { locationHint: 'wnam' });
  await stub.fetch('https://job/start', { method: 'POST', body: JSON.stringify({ id, delay }) });
}

function view(j, withResult) {
  const t = now();
  let status = j.status;
  if (status === 'running' && j.started_at && t - j.started_at > STALL_MS) status = 'stalled';
  return {
    id: j.id, kind: j.kind, label: j.label, model: j.model, status, attempts: j.attempts, error: j.error || '',
    createdAt: j.created_at, startedAt: j.started_at, finishedAt: j.finished_at, updatedAt: j.updated_at, now: t,
    ...(withResult && j.status === 'done' ? { result: j.result || '', finish: j.finish || '' } : {}),
  };
}

/** /jobs 路由（已登入且核准的使用者；額度檢查在呼叫前做） */
export async function handleJobs(env, req, user, path) {
  await ensure(env);
  if (path === '/jobs' && req.method === 'POST') {
    const raw = await req.text();
    if (raw.length > MAX_BODY) return err('內容太大：請先上傳檔案再交辦', 413);
    let b; try { b = JSON.parse(raw); } catch { return err('格式錯誤'); }
    const model = String(b.model || '');
    if (!/^[\w.\-]{2,80}$/.test(model)) return err('模型名稱不正確');
    const kind = String(b.kind || 'ocr').slice(0, 20);
    if (!b.body || (kind === 'transcribe' ? !Array.isArray(b.body.input) : !Array.isArray(b.body.contents))) return err('缺少內容');
    const id = 'j' + rid(12), t = now();
    await env.DB.prepare('INSERT INTO jobs (id, user_id, kind, label, model, body, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, user.id, kind, String(b.label || '').slice(0, 200), model, JSON.stringify(b.body), 'queued', t, t).run();
    await kick(env, id);
    return json({ id, status: 'queued' });
  }
  const m = path.match(/^\/jobs\/(j[0-9a-f]{24})(\/retry)?$/);
  if (!m) return err('找不到', 404);
  const j = await env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(m[1]).first();
  if (!j || (j.user_id !== user.id && user.role !== 'admin')) return err('找不到這個工作（可能已超過 7 天被清除）', 404);
  if (m[2] && req.method === 'POST') {
    // 重新辨識：不論目前狀態都從頭再跑一次（已上傳的檔案沿用）
    await env.DB.prepare("UPDATE jobs SET status = 'queued', result = NULL, error = NULL, ext = NULL, attempts = 0, started_at = NULL, finished_at = NULL, updated_at = ? WHERE id = ?").bind(now(), j.id).run();
    await kick(env, j.id);
    return json(view(await env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(j.id).first(), false));
  }
  if (req.method === 'DELETE') { await env.DB.prepare('DELETE FROM jobs WHERE id = ?').bind(j.id).run(); return json({ ok: true }); }
  // 排隊太久（Durable Object 沒被叫醒）就再叫一次
  if (j.status === 'queued' && now() - j.updated_at > 60 * 1000) { try { await kick(env, j.id); } catch {} }
  return json(view(j, true));
}

/** 交辦一個工作（後端自動處理流程也用這個） */
export async function createJob(env, userId, { kind, model, body, label = '' }) {
  await ensure(env);
  const id = 'j' + rid(12), t = now();
  await env.DB.prepare('INSERT INTO jobs (id, user_id, kind, label, model, body, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, userId, kind, String(label).slice(0, 200), model, typeof body === 'string' ? body : JSON.stringify(body), 'queued', t, t).run();
  await kick(env, id);
  return id;
}
/** 讀工作（含卡住判斷） */
export async function readJob(env, id) {
  await ensure(env);
  const j = await env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(id).first();
  return j ? view(j, true) : null;
}
export async function requeueJob(env, id) {
  await env.DB.prepare("UPDATE jobs SET status = 'queued', result = NULL, error = NULL, ext = NULL, attempts = 0, started_at = NULL, finished_at = NULL, updated_at = ? WHERE id = ?").bind(now(), id).run();
  await kick(env, id);
}

/** 真正執行（在 Durable Object 的 alarm 裏）。回傳 {retryIn} 表示要稍後重試 */
export async function runJob(env, id, deps) {
  const { getKey, record, getConfig, monthCost } = deps;
  await ensure(env);
  const j = await env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(id).first();
  if (!j || j.status === 'done' || j.status === 'error') return {};
  if (j.kind === 'transcribe') return runTranscribe(env, j, deps);
  if (j.status === 'running' && j.started_at && now() - j.started_at < STALL_MS) return {}; // 另一次執行還在跑
  const attempts = j.attempts + 1;
  const fail = async (msg, retry) => {
    const final = !retry || attempts >= maxTriesFor(msg);
    await env.DB.prepare('UPDATE jobs SET status = ?, error = ?, updated_at = ?, finished_at = ? WHERE id = ?')
      .bind(final ? 'error' : 'queued', msg, now(), final ? now() : null, id).run();
    return final ? {} : { retryIn: retryDelayMs(msg, attempts) };
  };
  const c = await getConfig(env);
  if (c.cap > 0 && await monthCost(env) >= c.cap) return fail('本月的總額度已用完，請聯絡管理者。', false);
  const key = await getKey(env, 'gemini');
  if (!key) return fail('管理者還沒有設定 Gemini 金鑰。', false);
  await env.DB.prepare("UPDATE jobs SET status = 'running', attempts = ?, started_at = ?, updated_at = ?, error = NULL WHERE id = ?").bind(attempts, now(), now(), id).run();
  // 用串流（SSE）：Gemini 邊想邊回，馬上有回應標頭，不會被 Cloudflare 的 100 秒等待上限切斷（524）
  let r;
  try {
    r = await fetch(`${GEMINI}/v1beta/models/${encodeURIComponent(j.model)}:streamGenerateContent?alt=sse`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: j.body });
  } catch (e) { return fail('連不上 Gemini：' + (e && e.message || e), true); }
  if (!r.ok) {
    const text = await r.text().catch(() => '');
    let d = {}; try { d = JSON.parse(text); if (Array.isArray(d)) d = d[0] || {}; } catch {}
    const msg = (d.error && d.error.message) || text.slice(0, 300);
    const expired = /file.*(not exist|not found|expired|permission)/i.test(msg);
    const region = /location is not supported/i.test(msg);
    return fail(expired ? '上傳的檔案已過期（超過 48 小時），請重新上傳。' : region ? '伺服器所在地區被 Gemini 拒絕，請按「重新辨識」' : `Gemini ${r.status}：${msg.slice(0, 300)}`, region || (!expired && (r.status === 429 || r.status >= 500)));
  }
  let out = '', finish = '', u = {}, streamErr = '';
  try {
    const rd = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
    const eat = line => {
      if (!line.startsWith('data:')) return;
      let d; try { d = JSON.parse(line.slice(5).trim()); } catch { return; }
      if (d.error) { streamErr = d.error.message || JSON.stringify(d.error); return; }
      const c = d.candidates && d.candidates[0];
      if (c) {
        out += (c.content && c.content.parts || []).filter(p => !p.thought && p.text).map(p => p.text).join('');
        if (c.finishReason) finish = c.finishReason;
      }
      if (d.usageMetadata) u = d.usageMetadata;
    };
    for (;;) {
      const { value, done } = await rd.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let k; while ((k = buf.indexOf('\n')) >= 0) { eat(buf.slice(0, k).trim()); buf = buf.slice(k + 1); }
    }
    if (buf.trim()) eat(buf.trim());
  } catch (e) { return fail('Gemini 回應中斷：' + (e && e.message || e), true); }
  if (streamErr) return fail('Gemini：' + streamErr.slice(0, 300), true);
  try {
    await record(env, { id: j.user_id }, { ref: 'job:' + id + ':' + attempts, provider: 'gemini', model: j.model, kind: 'job-' + j.kind,
      inTok: u.promptTokenCount || 0, outTok: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) });
  } catch {}
  if (!out) return fail('模型沒有回應' + (finish ? '（' + finish + '）' : ''), true);
  if (!finish && attempts < MAX_TRIES) return fail('Gemini 串流提早結束（沒有收到結束訊號，內容可能不完整）', true); // 連線被切斷：重做，不把截斷的結果當完成
  if (finish && finish !== 'STOP' && finish !== 'MAX_TOKENS') return fail('模型停止：' + finish, false);
  const cand = { finishReason: finish };
  await env.DB.prepare("UPDATE jobs SET status = 'done', result = ?, finish = ?, error = NULL, finished_at = ?, updated_at = ? WHERE id = ?")
    .bind(out, (cand && cand.finishReason) || '', now(), now(), id).run();
  return {};
}

/* ---------- 專用語音轉文字（Interactions API）：建立後每 8 秒查一次，不佔住連線 ---------- */
function interactionText(d, diarize) {
  const contents = [];
  for (const st of d.steps || d.outputs || []) {
    if (st.type && st.type !== 'model_output' && st.type !== 'text') continue;
    for (const c of st.content || [st]) if (c.type === 'text' || c.text) contents.push(c);
  }
  if (!contents.length && d.output_text) contents.push({ text: d.output_text });
  const text = contents.map(c => c.text).join('');
  const segments = [];
  if (diarize) {
    const words = contents.flatMap(c => (c.annotations || []).filter(a => a.type === 'word_info'));
    const join = (a, w) => (/[A-Za-z0-9]$/.test(a) && /^[A-Za-z0-9]/.test(w) ? ' ' : '') + w;
    for (const w of words) {
      const last = segments[segments.length - 1];
      if (last && last.speaker === w.speaker) last.text += join(last.text, w.text);
      else segments.push({ speaker: w.speaker || '?', start: parseFloat(w.start_offset) || 0, text: w.text });
    }
  }
  return { text, segments };
}
async function runTranscribe(env, j, { getKey, record, getConfig, monthCost }) {
  const id = j.id;
  const key = await getKey(env, 'gemini');
  const fail = async (msg, retry) => {
    const attempts = j.attempts + (j.ext ? 0 : 1);
    const final = !retry || attempts >= maxTriesFor(msg);
    await env.DB.prepare('UPDATE jobs SET status = ?, error = ?, ext = NULL, attempts = ?, updated_at = ?, finished_at = ? WHERE id = ?')
      .bind(final ? 'error' : 'queued', msg, attempts, now(), final ? now() : null, id).run();
    return final ? {} : { retryIn: retryDelayMs(msg, attempts) };
  };
  if (!key) return fail('管理者還沒有設定 Gemini 金鑰。', false);
  const H = { 'content-type': 'application/json', 'x-goog-api-key': key };
  let d;
  try {
    if (!j.ext) {
      const c = await getConfig(env);
      if (c.cap > 0 && await monthCost(env) >= c.cap) return fail('本月的總額度已用完，請聯絡管理者。', false);
      const r = await fetch(`${GEMINI}/v1beta/interactions`, { method: 'POST', headers: H, body: j.body });
      d = await r.json().catch(() => ({}));
      if (!r.ok) {
        const msg = (d.error && d.error.message) || ('HTTP ' + r.status);
        const expired = /file.*(not exist|not found|expired|permission)/i.test(msg);
        return fail(expired ? '上傳的錄音已過期（超過 48 小時），請重新處理錄音。' : `Gemini ${r.status}：${msg.slice(0, 300)}`, !expired && (r.status === 429 || r.status >= 500));
      }
      const ext = d.id || d.name;
      await env.DB.prepare("UPDATE jobs SET status = 'running', ext = ?, attempts = attempts + 1, started_at = ?, updated_at = ?, error = NULL WHERE id = ?").bind(ext || '', now(), now(), id).run();
      j = { ...j, ext, attempts: j.attempts + 1 };
    } else {
      const r = await fetch(`${GEMINI}/v1beta/${j.ext.startsWith('interactions/') ? j.ext : 'interactions/' + j.ext}`, { headers: H });
      d = await r.json().catch(() => ({}));
      if (!r.ok) return fail(`查詢轉錄狀態失敗：${(d.error && d.error.message) || r.status}`, r.status === 429 || r.status >= 500 || r.status === 404);
      await env.DB.prepare('UPDATE jobs SET updated_at = ? WHERE id = ?').bind(now(), id).run();
    }
  } catch (e) { return fail('連不上 Gemini：' + (e && e.message || e), true); }
  const st = String(d.status || '');
  if (st && /fail|error|cancel/i.test(st)) return fail('轉錄失敗：' + JSON.stringify(d.error || st).slice(0, 200), true);
  if (st && !/complete|succeed|done/i.test(st)) {
    if (j.started_at && now() - j.started_at > STALL_MS) return fail('轉錄超過 16 分鐘沒有完成', true);
    return { retryIn: 8000 };
  }
  let body = {}; try { body = JSON.parse(j.body); } catch {}
  const tc = (body.generation_config && body.generation_config.transcription_config) || {};
  const out = interactionText(d, !!(tc.mode && tc.mode.diarization_mode));
  if (!out.text.trim()) return fail('專用辨識沒有回傳文字', false);
  const u = d.usageMetadata || d.usage || d.usage_metadata || {};
  try {
    await record(env, { id: j.user_id }, { ref: 'ix:' + (d.id || d.name || id), provider: 'gemini', model: String(body.model || j.model).replace(/^models\//, ''), kind: 'transcribe',
      inTok: u.promptTokenCount ?? u.total_input_tokens ?? u.input_tokens ?? 0, outTok: (u.candidatesTokenCount ?? u.total_output_tokens ?? u.output_tokens ?? 0) + (u.thoughtsTokenCount ?? u.total_thought_tokens ?? 0) });
  } catch {}
  await env.DB.prepare("UPDATE jobs SET status = 'done', result = ?, finish = 'STOP', error = NULL, finished_at = ?, updated_at = ? WHERE id = ?")
    .bind(JSON.stringify(out), now(), now(), id).run();
  return {};
}

/** 排程：清掉 7 天前的工作；排隊或卡住的再叫醒一次 */
export async function sweepJobs(env) {
  await ensure(env);
  await env.DB.prepare('DELETE FROM jobs WHERE created_at < ?').bind(now() - KEEP_MS).run();
  const { results } = await env.DB.prepare("SELECT id FROM jobs WHERE (status = 'queued' AND updated_at < ?) OR (status = 'running' AND started_at < ?) LIMIT 50")
    .bind(now() - 2 * 60 * 1000, now() - STALL_MS).all();
  for (const r of results) { try { await kick(env, r.id); } catch {} }
}

/** 每個工作一個 Durable Object：收到 start 就設 alarm，在 alarm 裏執行（不受前台連線影響） */
export function makeJobRunner(deps) {
  return class JobRunner {
    constructor(state, env) { this.state = state; this.env = env; }
    async fetch(req) {
      const { id, delay = 0 } = await req.json();
      await this.state.storage.put('id', id);
      await this.state.storage.setAlarm(Date.now() + delay);
      return new Response('ok');
    }
    async alarm() {
      const id = await this.state.storage.get('id');
      if (!id) return;
      // p 開頭的是「後端自動處理流程」（逐字稿一條龍），其他是單一工作
      // g 開頭的是「錄音原檔交給 Gemini」（R2 → Gemini Files）
      const r = id.startsWith('g') && deps.ingest ? await deps.ingest(this.env, id, deps)
        : id.startsWith('p') && deps.pipeline ? await deps.pipeline(this.env, id, deps) : await runJob(this.env, id, deps);
      if (r.retryIn) await this.state.storage.setAlarm(Date.now() + r.retryIn);
    }
  };
}
