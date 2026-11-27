// 背景 AI 工作（目前用於綱要辨識）：前台先把檔案上傳到 Gemini，再交一個工作給後端；
// 後端用 Durable Object 的 alarm 在背景呼叫 Gemini（最長 15 分鐘），結果存在 D1。
// 前台斷線、關掉頁面都不影響；回來用工作 id 查狀態、拿結果。失敗會自動重試，也可手動「重新辨識」。
import { json, err } from './http.js';

const GEMINI = 'https://generativelanguage.googleapis.com';
const MAX_BODY = 900 * 1024;          // 工作內容上限（檔案要先上傳，這裏只放檔案網址與提示）
const MAX_TRIES = 3;
const STALL_MS = 16 * 60 * 1000;      // 執行超過 16 分鐘沒結果 = 卡住
const KEEP_MS = 7 * 24 * 3600 * 1000; // 工作保留 7 天
const now = () => Date.now();
const rid = (n = 16) => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');

const ensured = new WeakSet();
async function ensure(env) {
  if (ensured.has(env.DB)) return;
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'ocr', label TEXT NOT NULL DEFAULT '',
    model TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued',
    result TEXT, finish TEXT, error TEXT, attempts INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, started_at INTEGER, finished_at INTEGER)`).run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_jobs_user ON jobs(user_id, created_at)').run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status, updated_at)').run();
  ensured.add(env.DB);
}

/** 叫醒這個工作的 Durable Object，讓它在背景執行 */
async function kick(env, id, delay = 0) {
  const stub = env.JOBS.get(env.JOBS.idFromName(id));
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
    if (!b.body || !Array.isArray(b.body.contents)) return err('缺少內容');
    const id = 'j' + rid(12), t = now();
    await env.DB.prepare('INSERT INTO jobs (id, user_id, kind, label, model, body, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, user.id, String(b.kind || 'ocr').slice(0, 20), String(b.label || '').slice(0, 200), model, JSON.stringify(b.body), 'queued', t, t).run();
    await kick(env, id);
    return json({ id, status: 'queued' });
  }
  const m = path.match(/^\/jobs\/(j[0-9a-f]{24})(\/retry)?$/);
  if (!m) return err('找不到', 404);
  const j = await env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(m[1]).first();
  if (!j || (j.user_id !== user.id && user.role !== 'admin')) return err('找不到這個工作（可能已超過 7 天被清除）', 404);
  if (m[2] && req.method === 'POST') {
    // 重新辨識：不論目前狀態都從頭再跑一次（已上傳的檔案沿用）
    await env.DB.prepare("UPDATE jobs SET status = 'queued', result = NULL, error = NULL, attempts = 0, started_at = NULL, finished_at = NULL, updated_at = ? WHERE id = ?").bind(now(), j.id).run();
    await kick(env, j.id);
    return json(view(await env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(j.id).first(), false));
  }
  if (req.method === 'DELETE') { await env.DB.prepare('DELETE FROM jobs WHERE id = ?').bind(j.id).run(); return json({ ok: true }); }
  // 排隊太久（Durable Object 沒被叫醒）就再叫一次
  if (j.status === 'queued' && now() - j.updated_at > 60 * 1000) { try { await kick(env, j.id); } catch {} }
  return json(view(j, true));
}

/** 真正執行（在 Durable Object 的 alarm 裏）。回傳 {retryIn} 表示要稍後重試 */
export async function runJob(env, id, { getKey, record, getConfig, monthCost }) {
  await ensure(env);
  const j = await env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(id).first();
  if (!j || j.status === 'done' || j.status === 'error') return {};
  if (j.status === 'running' && j.started_at && now() - j.started_at < STALL_MS) return {}; // 另一次執行還在跑
  const attempts = j.attempts + 1;
  const fail = async (msg, retry) => {
    const final = !retry || attempts >= MAX_TRIES;
    await env.DB.prepare('UPDATE jobs SET status = ?, error = ?, updated_at = ?, finished_at = ? WHERE id = ?')
      .bind(final ? 'error' : 'queued', msg, now(), final ? now() : null, id).run();
    return final ? {} : { retryIn: 15000 * attempts };
  };
  const c = await getConfig(env);
  if (c.cap > 0 && await monthCost(env) >= c.cap) return fail('本月的總額度已用完，請聯絡管理者。', false);
  const key = await getKey(env, 'gemini');
  if (!key) return fail('管理者還沒有設定 Gemini 金鑰。', false);
  await env.DB.prepare("UPDATE jobs SET status = 'running', attempts = ?, started_at = ?, updated_at = ?, error = NULL WHERE id = ?").bind(attempts, now(), now(), id).run();
  let r, text;
  try {
    r = await fetch(`${GEMINI}/v1beta/models/${encodeURIComponent(j.model)}:generateContent`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: j.body });
    text = await r.text();
  } catch (e) { return fail('連不上 Gemini：' + (e && e.message || e), true); }
  let d = {}; try { d = JSON.parse(text); } catch {}
  if (!r.ok) {
    const msg = (d.error && d.error.message) || text.slice(0, 300);
    const expired = /file.*(not exist|not found|expired|permission)/i.test(msg);
    return fail(expired ? '上傳的檔案已過期（超過 48 小時），請重新上傳。' : `Gemini ${r.status}：${msg.slice(0, 300)}`, !expired && (r.status === 429 || r.status >= 500));
  }
  const u = d.usageMetadata || {};
  try {
    await record(env, { id: j.user_id }, { ref: 'job:' + id + ':' + attempts, provider: 'gemini', model: j.model, kind: 'job-' + j.kind,
      inTok: u.promptTokenCount || 0, outTok: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) });
  } catch {}
  const cand = d.candidates && d.candidates[0];
  const out = cand ? (cand.content && cand.content.parts || []).filter(p => !p.thought && p.text).map(p => p.text).join('') : '';
  if (!out) return fail('模型沒有回應' + (cand && cand.finishReason ? '（' + cand.finishReason + '）' : ''), true);
  await env.DB.prepare("UPDATE jobs SET status = 'done', result = ?, finish = ?, error = NULL, finished_at = ?, updated_at = ? WHERE id = ?")
    .bind(out, (cand && cand.finishReason) || '', now(), now(), id).run();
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
      const r = await runJob(this.env, id, deps);
      if (r.retryIn) await this.state.storage.setAlarm(Date.now() + r.retryIn);
    }
  };
}
