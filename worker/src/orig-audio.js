// 錄音原檔：手機把原檔分段上傳到 R2 之後，後端負責「核對」與「交給 Gemini」。
// 手機不必再等：後端自己從 R2 把原檔串流上傳到 Gemini Files API（Durable Object 背景執行，可斷點續傳），
// 前台只要查狀態、拿檔案網址。全部是新增的路由與資料表，既有路由與資料不變。
import { json, err } from './http.js';
import { kick } from './jobs.js';
import { createSha256 } from '../../js/sha256-stream.js';

const GEMINI = 'https://generativelanguage.googleapis.com';
export const INGEST_CHUNK = 32 * 1024 * 1024;
export const EXPIRE_MARGIN_MS = 2 * 3600e3; // Gemini 檔案 48 小時過期；剩不到 2 小時就重傳一份
const RUN_BUDGET_MS = 10 * 60e3;
const MAX_ATTEMPTS = 8;
const now = () => Date.now();

const ensured = new WeakSet();
export async function ensureGeminiFiles(env) {
  if (ensured.has(env.DB)) return;
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS gemini_files (
    file_id TEXT PRIMARY KEY, meeting_id TEXT NOT NULL, user_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued',
    upload_url TEXT, sent INTEGER NOT NULL DEFAULT 0, size INTEGER NOT NULL DEFAULT 0, mime TEXT, name TEXT,
    gname TEXT, uri TEXT, expires_at INTEGER, error TEXT, attempts INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`).run();
  ensured.add(env.DB);
}

/** Gemini 認得的 MIME；其他沿用 */
export function geminiMime(mime, name = '') {
  const m = String(mime || '').toLowerCase().split(';')[0].trim();
  const ext = (/\.([a-z0-9]{1,8})$/i.exec(name) || [])[1] || '';
  const map = {
    'audio/x-m4a': 'audio/mp4', 'audio/m4a': 'audio/mp4', 'audio/mp3': 'audio/mpeg', 'audio/x-wav': 'audio/wav', 'audio/wave': 'audio/wav',
    'audio/x-flac': 'audio/flac', 'audio/opus': 'audio/ogg', 'application/ogg': 'audio/ogg', 'audio/webm': 'video/webm', 'audio/3gpp': 'video/3gpp',
  };
  if (map[m]) return map[m];
  if (m && m !== 'application/octet-stream') return m;
  return ({ mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', aac: 'audio/aac', ogg: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', mp4: 'video/mp4', webm: 'video/webm' })[ext.toLowerCase()] || 'audio/mpeg';
}

const hex = u8 => [...u8].map(b => b.toString(16).padStart(2, '0')).join('');
/** 串流算 SHA-256：Workers 用原生 DigestStream；沒有時（測試）退回純 JS 分段 */
export async function hashStream(body) {
  if (typeof crypto !== 'undefined' && typeof crypto.DigestStream === 'function') {
    const ds = new crypto.DigestStream('SHA-256');
    await body.pipeTo(ds);
    return hex(new Uint8Array(await ds.digest));
  }
  const h = createSha256();
  const reader = body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    h.update(value);
  }
  return h.hex();
}

/** 上傳完成後核對：從 R2 重新讀一次算 SHA-256，與本機算的、上傳時記下的比對 */
export async function verifyStoredFile(env, file) {
  const obj = await env.FILES.get(file.r2_key);
  if (!obj) return { status: 404, body: { error: { message: '找不到檔案' } } };
  const sha256 = await hashStream(obj.body);
  const size = obj.size != null ? Number(obj.size) : Number(file.size);
  const sizeOk = size === Number(file.size);
  const stored = file.sha256 || null;
  if (!stored && sizeOk) {
    try { await env.DB.prepare('UPDATE meeting_files SET sha256 = ? WHERE id = ?').bind(sha256, file.id).run(); } catch { /* 欄位不在就略過 */ }
  }
  const match = stored ? stored === sha256 : null;
  return { status: 200, body: { ok: sizeOk && match !== false, size, expectedSize: Number(file.size), sizeOk, sha256, storedSha256: stored, match } };
}

function view(row) {
  if (!row) return { status: 'none' };
  return {
    status: row.status, sent: row.sent || 0, size: row.size || 0, error: row.error || '', updatedAt: row.updated_at,
    file: row.status === 'done' ? { uri: row.uri, name: row.gname, mime: row.mime, expires: row.expires_at ? new Date(row.expires_at).toISOString() : '' } : null,
  };
}

export async function ingestStatus(env, fileId) {
  await ensureGeminiFiles(env);
  return view(await env.DB.prepare('SELECT * FROM gemini_files WHERE file_id = ?').bind(fileId).first());
}

/** 開始（或沿用）把這個原檔交給 Gemini；已經有效就直接回傳 */
export async function startIngest(env, user, file) {
  await ensureGeminiFiles(env);
  const row = await env.DB.prepare('SELECT * FROM gemini_files WHERE file_id = ?').bind(file.id).first();
  const t = now();
  if (row && row.status === 'done' && row.expires_at && row.expires_at - t > EXPIRE_MARGIN_MS) return view(row);
  if (row && (row.status === 'queued' || row.status === 'running') && t - row.updated_at < 3 * 60e3) {
    try { await kick(env, 'g' + file.id); } catch { /* 排程稍後會再叫醒 */ }
    return view(row);
  }
  const mime = geminiMime(file.mime, file.name);
  await env.DB.prepare(`INSERT INTO gemini_files (file_id, meeting_id, user_id, status, upload_url, sent, size, mime, name, gname, uri, expires_at, error, attempts, created_at, updated_at)
    VALUES (?, ?, ?, 'queued', NULL, 0, ?, ?, ?, NULL, NULL, NULL, NULL, 0, ?, ?)
    ON CONFLICT(file_id) DO UPDATE SET status = 'queued', upload_url = NULL, sent = 0, size = excluded.size, mime = excluded.mime, name = excluded.name,
      gname = NULL, uri = NULL, expires_at = NULL, error = NULL, attempts = 0, updated_at = excluded.updated_at`)
    .bind(file.id, file.meeting_id, user.id, Number(file.size) || 0, mime, String(file.name || '').slice(0, 120), t, t).run();
  try { await kick(env, 'g' + file.id); } catch { /* 沒有 Durable Object 時，排程稍後會叫醒 */ }
  return view(await env.DB.prepare('SELECT * FROM gemini_files WHERE file_id = ?').bind(file.id).first());
}

function fixed(stream, len) {
  if (typeof FixedLengthStream === 'function') {
    const f = new FixedLengthStream(len);
    stream.pipeTo(f.writable).catch(() => {});
    return f.readable;
  }
  return stream;
}
const transientStatus = s => s === 408 || s === 429 || s >= 500;

/** Durable Object alarm 呼叫：把 R2 原檔分段串流到 Gemini Files API，記下進度，可重試接續 */
export async function runGeminiIngest(env, id, deps) {
  await ensureGeminiFiles(env);
  const fid = String(id).slice(1);
  const row = await env.DB.prepare('SELECT * FROM gemini_files WHERE file_id = ?').bind(fid).first();
  if (!row || row.status === 'done' || row.status === 'error') return {};
  const save = (sets, ...vals) => env.DB.prepare(`UPDATE gemini_files SET ${sets}, updated_at = ? WHERE file_id = ?`).bind(...vals, now(), fid).run();
  const fail = async msg => { await save("status = 'error', error = ?", String(msg).slice(0, 300)); return {}; };
  const file = await env.DB.prepare('SELECT * FROM meeting_files WHERE id = ?').bind(fid).first();
  if (!file) return fail('找不到原檔（可能已被刪除）');
  const key = await deps.getKey(env, 'gemini');
  if (!key) return fail('管理者還沒有設定 Gemini 金鑰。');
  const H = { 'x-goog-api-key': key };
  const size = Number(file.size);
  const mime = row.mime || geminiMime(file.mime, file.name);
  const t0 = now();
  try {
    await save("status = 'running'");
    let gname = row.gname;
    if (!gname) {
      let url = row.upload_url, sent = Number(row.sent) || 0;
      if (!url) {
        const s = await fetch(`${GEMINI}/upload/v1beta/files`, {
          method: 'POST',
          headers: { ...H, 'X-Goog-Upload-Protocol': 'resumable', 'X-Goog-Upload-Command': 'start', 'X-Goog-Upload-Header-Content-Length': String(size), 'X-Goog-Upload-Header-Content-Type': mime, 'content-type': 'application/json' },
          body: JSON.stringify({ file: { display_name: String(file.name || 'audio').slice(0, 120) } }),
        });
        if (!s.ok) throw Object.assign(new Error(`Gemini ${s.status}`), { status: s.status });
        url = s.headers.get('x-goog-upload-url');
        if (!url) throw new Error('Gemini 沒有回傳上傳網址');
        sent = 0;
        await save('upload_url = ?, sent = 0', url);
      } else if (sent > 0) {
        // 重試接續：問 Gemini 實際收到多少
        const q = await fetch(url, { method: 'POST', headers: { 'X-Goog-Upload-Command': 'query' } });
        const got = parseInt(q.headers.get('x-goog-upload-size-received'), 10);
        if (!q.ok || (q.headers.get('x-goog-upload-status') && q.headers.get('x-goog-upload-status') !== 'active' && q.headers.get('x-goog-upload-status') !== 'final')) {
          await save('upload_url = NULL, sent = 0');
          return { retryIn: 500 };
        }
        if (q.headers.get('x-goog-upload-status') === 'final') {
          const d = await q.json().catch(() => ({}));
          if (d.file && d.file.name) { gname = d.file.name; sent = size; }
        } else if (Number.isFinite(got)) sent = Math.min(got, size);
      }
      let finalFile = null;
      while (!gname && sent < size) {
        if (now() - t0 > RUN_BUDGET_MS) { await save('sent = ?', sent); return { retryIn: 500 }; }
        const end = Math.min(sent + INGEST_CHUNK, size), last = end >= size;
        const obj = await env.FILES.get(file.r2_key, { range: { offset: sent, length: end - sent } });
        if (!obj) return fail('雲端找不到原檔');
        const r = await fetch(url, {
          method: 'POST',
          headers: { 'X-Goog-Upload-Command': last ? 'upload, finalize' : 'upload', 'X-Goog-Upload-Offset': String(sent), 'content-length': String(end - sent) },
          body: fixed(obj.body, end - sent),
        });
        if (!r.ok) throw Object.assign(new Error(`Gemini ${r.status}：${(await r.text().catch(() => '')).slice(0, 200)}`), { status: r.status });
        sent = end;
        await save('sent = ?', sent);
        if (last) finalFile = (await r.json().catch(() => ({}))).file || null;
      }
      if (!gname) {
        if (!finalFile || !finalFile.name) throw new Error('Gemini 沒有回傳檔案資料');
        gname = finalFile.name;
      }
      await save('gname = ?, sent = ?', gname, size);
    }
    const f = await (await fetch(`${GEMINI}/v1beta/${gname}`, { headers: H })).json();
    if (f.state === 'FAILED') return fail('Gemini 處理這個檔案失敗，格式可能不支援。');
    if (f.state && f.state !== 'ACTIVE') return { retryIn: 5000 };
    await save("status = 'done', uri = ?, mime = ?, expires_at = ?, error = NULL", f.uri, f.mimeType || mime, f.expirationTime ? Date.parse(f.expirationTime) : now() + 47 * 3600e3);
    return {};
  } catch (e) {
    const attempts = (Number(row.attempts) || 0) + 1;
    const transient = !e.status || transientStatus(e.status);
    if (!transient || attempts >= MAX_ATTEMPTS) return fail((e && e.message) || '交給 Gemini 失敗');
    await save("status = 'queued', attempts = ?", attempts);
    return { retryIn: Math.min(60000, 2000 * 2 ** attempts) };
  }
}

/** 排程：排隊太久或卡住的再叫醒一次 */
export async function sweepGeminiFiles(env) {
  try { await ensureGeminiFiles(env); } catch { return; }
  const { results } = await env.DB.prepare("SELECT file_id FROM gemini_files WHERE status IN ('queued','running') AND updated_at < ? LIMIT 20").bind(now() - 3 * 60e3).all();
  for (const r of results || []) { try { await kick(env, 'g' + r.file_id); } catch { /* 下次再試 */ } }
}
