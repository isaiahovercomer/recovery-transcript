// 公開協作聚會。中繼資料在 D1，錄音與照片在 R2（env.FILES）。
// 公開之後，所有已登入且已核准的使用者都可以查看、修改基本資料與筆記、上傳或刪除錄音／照片。
// 沒有成員名單。更改「公開協作」與刪除整場聚會，只有建立者或管理者可以。
import { verifyStoredFile, startIngest, ingestStatus } from './orig-audio.js';
import { err, json } from './http.js';
import { decoratePages } from './pages.js';
import { loadWork, saveWork, deleteWork, loadWorkProgressMap } from './work.js';

const ID = /^[a-f0-9]{16,64}$/;
export const LIMITS = {
  photo: 20 * 1024 * 1024,
  audio: 512 * 1024 * 1024,
  single: 24 * 1024 * 1024,
  part: 8 * 1024 * 1024,
  partMax: 10 * 1024 * 1024,
  partMin: 5 * 1024 * 1024,
  maxFiles: 300,
  activeUploads: 6,                     // 1.28.0：每人同時進行中的分段上傳上限（超過先清掉自己 12 小時前的舊上傳）
  staleUploadMs: 12 * 3600 * 1000,
};

/** 1.28.0：第 n 段應有的大小（宣告的總大小切成 part 大小，最後一段是餘數）；n 超出範圍回 0 */
export function expectedPartSize(size, partSize, n) {
  const total = Math.max(1, Math.ceil(size / partSize));
  if (!Number.isInteger(n) || n < 1 || n > total) return 0;
  return n < total ? partSize : size - partSize * (total - 1);
}
const AUDIO_EXT = new Set(['mp3', 'm4a', 'aac', 'wav', 'ogg', 'opus', 'flac', 'webm', 'mp4', 'wma', 'amr', '3gp', 'mpeg']);
const PHOTO_EXT = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'heif']);
const AUDIO_MIME = new Set(['audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/aac', 'audio/ogg', 'audio/webm', 'audio/flac', 'audio/x-flac', 'audio/opus', 'video/mp4', 'video/webm', 'video/quicktime', 'audio/3gpp', 'video/3gpp', 'application/ogg']);
const PHOTO_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif', 'image/jpg']);

const rid = (n = 16) => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
const ts = () => Date.now();

export function canRead(user, meeting) {
  if (!user || user.status !== 'approved' || !meeting) return false;
  if (meeting.owner_id === user.id || user.role === 'admin') return true;
  return !!meeting.is_public;
}
export function canEditContent(user, meeting) {
  if (!canRead(user, meeting)) return false;
  if (meeting.is_public) return true;
  return meeting.owner_id === user.id || user.role === 'admin';
}
export function canChangeVisibility(user, meeting) {
  return !!user && user.status === 'approved' && !!meeting && (meeting.owner_id === user.id || user.role === 'admin');
}
export function canDeleteMeeting(user, meeting) {
  return canChangeVisibility(user, meeting);
}

export function safeFileName(name) {
  const base = String(name || '未命名').replace(/[\r\n\0]/g, '').replace(/[\\/]/g, '_').trim().slice(0, 180);
  return base || '未命名';
}
function extOf(name) {
  const m = /\.([a-z0-9]{1,8})$/i.exec(String(name || ''));
  return m ? m[1].toLowerCase() : '';
}
function textOf(v, n) {
  return String(v ?? '').replace(/\0/g, '').slice(0, n);
}
function titleOf(v) {
  const t = String(v || '').replace(/[\r\n\0]/g, ' ').trim().slice(0, 200);
  return t || '未命名聚會';
}
function meetType(v, fallback = 'message') {
  if (v === 'meeting' || v === 'message') return v;
  return fallback === 'meeting' ? 'meeting' : 'message';
}
function meetDate(v, fallback = '') {
  if (v == null) return fallback || '';
  const s = String(v).trim();
  if (!s) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  return s;
}

export function sniffKind(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length >= 3 && b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return 'jpeg';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) return 'png';
  if (b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'gif';
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'webp';
  if (b.length >= 12 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) return 'ftyp';
  if (b.length >= 3 && b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) return 'mp3';
  if (b.length >= 2 && b[0] === 0xFF && (b[1] & 0xE0) === 0xE0) return 'mp3';
  if (b.length >= 4 && b[0] === 0x4F && b[1] === 0x67 && b[2] === 0x67 && b[3] === 0x53) return 'ogg';
  if (b.length >= 4 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46) return 'riff';
  if (b.length >= 4 && b[0] === 0x66 && b[1] === 0x4C && b[2] === 0x61 && b[3] === 0x43) return 'flac';
  if (b.length >= 4 && b[0] === 0x1A && b[1] === 0x45 && b[2] === 0xDF && b[3] === 0xA3) return 'webm';
  const head = new TextDecoder('utf-8', { fatal: false }).decode(b.slice(0, 80)).trim().toLowerCase();
  if (head.startsWith('<!doctype') || head.startsWith('<html') || head.startsWith('<?xml') || head.startsWith('<svg') || head.startsWith('<script')) return 'reject';
  return '';
}

const IMAGE_SNIFF = new Set(['jpeg', 'png', 'gif', 'webp']);
export function acceptBytes(kind, sniff) {
  if (sniff === 'reject') return false;
  if (kind === 'photo') return IMAGE_SNIFF.has(sniff) || sniff === 'ftyp';
  if (kind === 'audio') return sniff !== 'jpeg' && sniff !== 'png' && sniff !== 'gif' && sniff !== 'webp';
  return false;
}

export function normalizeUpload({ kind, name, mime }) {
  const k = kind === 'photo' ? 'photo' : kind === 'audio' ? 'audio' : '';
  if (!k) return { error: '請指定錄音或照片' };
  const safe = safeFileName(name);
  const ext = extOf(safe);
  const allowedExt = k === 'photo' ? PHOTO_EXT : AUDIO_EXT;
  if (ext && !allowedExt.has(ext)) return { error: '不支援的副檔名' };
  let m = String(mime || '').toLowerCase().split(';')[0].trim();
  if (m === 'image/jpg') m = 'image/jpeg';
  if (m === 'audio/mp3') m = 'audio/mpeg';
  const allowedMime = k === 'photo' ? PHOTO_MIME : AUDIO_MIME;
  if ((!m || m === 'application/octet-stream') && ext) {
    m = k === 'photo'
      ? (ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'png' ? 'image/png' : ext === 'gif' ? 'image/gif' : ext === 'webp' ? 'image/webp' : 'image/heic')
      : (ext === 'mp3' ? 'audio/mpeg' : ext === 'wav' ? 'audio/wav' : ext === 'ogg' || ext === 'opus' ? 'audio/ogg' : ext === 'm4a' ? 'audio/mp4' : ext === 'mp4' ? 'video/mp4' : ext === 'webm' ? 'audio/webm' : ext === 'flac' ? 'audio/flac' : 'application/octet-stream');
  }
  if (!allowedMime.has(m) && m !== 'application/octet-stream') return { error: '不支援的檔案類型' };
  if (m === 'application/octet-stream' && !ext) return { error: '無法判斷檔案類型' };
  if (k === 'audio' && m === 'application/octet-stream' && !AUDIO_EXT.has(ext)) return { error: '不支援的錄音格式' };
  return { kind: k, name: safe, mime: m === 'application/octet-stream' ? (k === 'audio' ? 'audio/mpeg' : 'image/jpeg') : m };
}

/** 1.28.0：這個人還能不能再開一個分段上傳；太多時先中止自己超過 12 小時的舊上傳 */
async function roomForUpload(env, userId) {
  const count = async () => Number(((await first(env, 'SELECT COUNT(*) AS n FROM meeting_uploads WHERE uploader_id = ?', userId)) || {}).n || 0);
  if (await count() < LIMITS.activeUploads) return true;
  const { results } = await env.DB.prepare('SELECT id, r2_key, r2_upload_id FROM meeting_uploads WHERE uploader_id = ? AND created_at < ? ORDER BY created_at').bind(userId, ts() - LIMITS.staleUploadMs).all();
  for (const u of results || []) {
    try { await env.FILES.resumeMultipartUpload(u.r2_key, u.r2_upload_id).abort(); } catch { /* 已中止 */ }
    await env.DB.prepare('DELETE FROM meeting_uploads WHERE id = ?').bind(u.id).run();
  }
  return await count() < LIMITS.activeUploads;
}

export function validatePartSizes(parts) {
  if (!parts.length) { const e = new Error('沒有上傳任何片段'); e.status = 400; throw e; }
  const sorted = [...parts].sort((a, b) => a.partNumber - b.partNumber);
  for (let i = 0; i < sorted.length; i++) {
    if (sorted[i].partNumber !== i + 1) { const e = new Error('上傳片段不連續，請重新上傳'); e.status = 400; throw e; }
    if (i < sorted.length - 1 && sorted[i].size < LIMITS.partMin) { const e = new Error('上傳片段太小'); e.status = 400; throw e; }
  }
  return sorted;
}

/** 錄音總長、雜湊、原檔大小：舊資料庫沒有這些欄就自動加（加過了會報錯，略過） */
const fileColsOk = new WeakSet();
const FILE_COL_SQL = [
  'ALTER TABLE meeting_files ADD COLUMN duration REAL',
  'ALTER TABLE meeting_files ADD COLUMN sha256 TEXT',
  'ALTER TABLE meeting_files ADD COLUMN orig_size INTEGER',
];
async function ensureFileCols(env) {
  if (fileColsOk.has(env.DB)) return;
  for (const sql of FILE_COL_SQL) {
    try { await env.DB.prepare(sql).run(); } catch { /* 已經有這欄或暫時無法變更 */ }
  }
  fileColsOk.add(env.DB);
}
const cleanDuration = v => { const n = Number(v); return Number.isFinite(n) && n > 0 && n < 86400 ? Math.round(n * 10) / 10 : null; };
export function cleanSha256(v) {
  const s = String(v || '').trim().toLowerCase();
  return /^[a-f0-9]{64}$/.test(s) ? s : null;
}
export function cleanOrigSize(v) {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n <= LIMITS.audio ? n : null;
}
async function sha256Hex(bytes) {
  const d = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function saveFileMeta(env, fileId, { duration, sha256, origSize } = {}) {
  const d = cleanDuration(duration);
  const h = cleanSha256(sha256);
  const o = cleanOrigSize(origSize);
  if (d == null && !h && o == null) return { duration: null, sha256: null, origSize: null };
  try { await ensureFileCols(env); } catch { /* 欄位稍後再試 */ }
  const sets = [];
  const vals = [];
  if (d != null) { sets.push('duration = ?'); vals.push(d); }
  if (h) { sets.push('sha256 = ?'); vals.push(h); }
  if (o != null) { sets.push('orig_size = ?'); vals.push(o); }
  if (!sets.length) return { duration: d, sha256: h, origSize: o };
  try {
    await env.DB.prepare('UPDATE meeting_files SET ' + sets.join(', ') + ' WHERE id = ?').bind(...vals, fileId).run();
    return { duration: d, sha256: h, origSize: o };
  } catch {
    // 中繼資料只供顯示與核對，存不進去不影響上傳本身
    return { duration: null, sha256: null, origSize: null };
  }
}

function presentFile(f) {
  return {
    id: f.id, kind: f.kind, name: f.name, mime: f.mime, size: f.size,
    duration: f.duration || null,
    sha256: f.sha256 || null,
    origSize: f.orig_size || f.origSize || null,
    uploaderId: f.uploader_id, uploaderName: f.uploader_name || '', createdAt: f.created_at,
  };
}
function present(row, user, { files, withContent = true, work = null } = {}) {
  const audioCount = row.audio_count != null ? Number(row.audio_count) : (files ? files.filter(f => f.kind === 'audio').length : 0);
  const photoCount = row.photo_count != null ? Number(row.photo_count) : (files ? files.filter(f => f.kind === 'photo').length : 0);
  const out = {
    id: row.id,
    title: row.title,
    note: row.note || '',
    type: row.meet_type || 'message',
    date: row.meet_date || '',
    public: !!row.is_public,
    ownerId: row.owner_id,
    ownerName: row.owner_name || '',
    mine: !!(user && row.owner_id === user.id),
    localId: row.local_id || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    audioCount, photoCount,
    webPublished: !!row.web_published,
    webKind: row.web_kind === 'minutes' ? 'minutes' : (row.web_kind || ''),
  };
  if (withContent) out.content = row.content || '';
  if (files) out.files = files.map(presentFile);
  if (work) out.work = work;
  return out;
}

async function withWorkSteps(env, user, rows, presentOpts, mapPromise) {
  const list = rows || [];
  const map = await (mapPromise || loadWorkProgressMap(env, list.map(r => r.id)));
  return list.map(r => {
    const out = present(r, user, presentOpts);
    out.workSteps = map.get(r.id) || { outline: false, transcript: false, merge: false, analyze: false, minutes: false, rev: 0, updatedAt: 0 };
    return out;
  });
}

async function all(env, sql, ...args) {
  const q = env.DB.prepare(sql);
  const { results } = await (args.length ? q.bind(...args) : q.bind()).all();
  return results || [];
}
async function first(env, sql, ...args) {
  const q = env.DB.prepare(sql);
  return (args.length ? q.bind(...args) : q.bind()).first();
}
const LIST_SQL = `SELECT m.*, u.name AS owner_name,
  (SELECT COUNT(*) FROM meeting_files f WHERE f.meeting_id = m.id AND f.kind = 'audio') AS audio_count,
  (SELECT COUNT(*) FROM meeting_files f WHERE f.meeting_id = m.id AND f.kind = 'photo') AS photo_count
  FROM meetings m LEFT JOIN users u ON u.id = m.owner_id`;

async function getMeeting(env, id) {
  if (!ID.test(id || '')) return null;
  const row = await first(env, `SELECT m.*, u.name AS owner_name FROM meetings m LEFT JOIN users u ON u.id = m.owner_id WHERE m.id = ?`, id);
  if (row) await decoratePages(env, [row]);
  return row;
}
async function filesOf(env, id) {
  return all(env, 'SELECT * FROM meeting_files WHERE meeting_id = ? ORDER BY created_at, id', id);
}
function needApproved(user) {
  if (!user) return err('請先登入', 401, { code: 'login' });
  if (user.status !== 'approved') return err(user.status === 'disabled' ? '你的帳號已被停用' : '等待管理者核准後才能使用', 403, { code: user.status });
  return null;
}
function needFiles(env) {
  if (!env.FILES) return err('後端尚未綁定檔案儲存（R2）。請先建立 bucket，並在 wrangler.toml 綁定 FILES。', 503);
  return null;
}
async function readJson(req) {
  try { return await req.json(); } catch { return {}; }
}
async function readCapped(req, max) {
  const len = Number(req.headers.get('content-length') || '');
  if (Number.isFinite(len) && len > max) return { error: err('檔案超過大小上限', 413) };
  if (!req.body) return { error: err('沒有檔案', 400) };
  const reader = req.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        try { await reader.cancel(); } catch { /* 已超過上限 */ }
        return { error: err('檔案超過大小上限', 413) };
      }
      chunks.push(value);
    }
  } catch {
    return { error: err('讀取檔案失敗', 400) };
  }
  if (!size) return { error: err('檔案是空的', 400) };
  const out = new Uint8Array(size);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.byteLength; }
  return { bytes: out };
}
function fileNameFrom(req) {
  const raw = req.headers.get('x-file-name') || '';
  try { return safeFileName(decodeURIComponent(raw)); } catch { return safeFileName(raw); }
}
async function fileCount(env, id) {
  const row = await first(env, 'SELECT COUNT(*) AS c FROM meeting_files WHERE meeting_id = ?', id);
  return Number(row && row.c || 0);
}
function contentDisposition(name) {
  const ascii = name.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
async function removeObjects(env, keys) {
  if (!keys.length) return;
  if (!env.FILES) throw Object.assign(new Error('後端尚未綁定檔案儲存（R2）'), { status: 503 });
  await Promise.all(keys.map(k => env.FILES.delete(k)));
}
async function abortUploads(env, rows) {
  if (!rows.length || !env.FILES) return;
  await Promise.all(rows.map(async r => {
    try { await env.FILES.resumeMultipartUpload(r.r2_key, r.r2_upload_id).abort(); } catch { /* 可能已結束 */ }
  }));
}

export async function deleteMeetings(env, ids) {
  const clean = [...new Set(ids)].filter(id => ID.test(id)).slice(0, 100);
  if (!clean.length) return { deleted: 0 };
  const marks = clean.map(() => '?').join(',');
  const files = await all(env, `SELECT r2_key FROM meeting_files WHERE meeting_id IN (${marks})`, ...clean);
  const ups = await all(env, `SELECT r2_key, r2_upload_id FROM meeting_uploads WHERE meeting_id IN (${marks})`, ...clean);
  if ((files.length || ups.length) && !env.FILES) {
    const e = new Error('後端尚未綁定檔案儲存（R2），為避免留下孤兒檔案，沒有刪除這些聚會');
    e.status = 503;
    throw e;
  }
  await abortUploads(env, ups);
  await removeObjects(env, [...files.map(f => f.r2_key), ...ups.map(u => u.r2_key)]);
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM meeting_files WHERE meeting_id IN (${marks})`).bind(...clean),
    env.DB.prepare(`DELETE FROM meeting_uploads WHERE meeting_id IN (${marks})`).bind(...clean),
    env.DB.prepare(`DELETE FROM meetings WHERE id IN (${marks})`).bind(...clean),
  ]);
  try { await env.DB.prepare(`DELETE FROM public_pages WHERE meeting_id IN (${marks})`).bind(...clean).run(); }
  catch (e) { if (!/no such table/i.test(String(e && e.message || e))) throw e; }
  await deleteWork(env, clean);
  return { deleted: clean.length };
}

async function deleteFiles(env, meetingId, fileIds) {
  const ids = [...new Set(fileIds)].filter(id => ID.test(id)).slice(0, 100);
  if (!ids.length) return [];
  const marks = ids.map(() => '?').join(',');
  const rows = await all(env, `SELECT * FROM meeting_files WHERE meeting_id = ? AND id IN (${marks})`, meetingId, ...ids);
  if (rows.length && !env.FILES) {
    const e = new Error('後端尚未綁定檔案儲存（R2）');
    e.status = 503;
    throw e;
  }
  await removeObjects(env, rows.map(r => r.r2_key));
  if (rows.length) {
    const got = rows.map(r => r.id);
    const m2 = got.map(() => '?').join(',');
    await env.DB.prepare(`DELETE FROM meeting_files WHERE meeting_id = ? AND id IN (${m2})`).bind(meetingId, ...got).run();
  }
  await env.DB.prepare('UPDATE meetings SET updated_at = ? WHERE id = ?').bind(ts(), meetingId).run();
  return rows.map(r => r.id);
}

function idsOf(body) {
  const raw = Array.isArray(body.ids) ? body.ids : body.id ? [body.id] : [];
  return raw.map(x => String(x));
}

async function adminQuery(env, { q = '', pub = 'all', web = 'all' } = {}) {
  const where = [];
  const args = [];
  const query = String(q || '').trim().slice(0, 80);
  if (query) {
    const like = `%${query.replace(/[\\%_]/g, ch => '\\' + ch)}%`;
    where.push(`(m.title LIKE ? ESCAPE '\\' OR m.note LIKE ? ESCAPE '\\' OR IFNULL(u.name, '') LIKE ? ESCAPE '\\')`);
    args.push(like, like, like);
  }
  if (pub === '1' || pub === '0') { where.push('m.is_public = ?'); args.push(Number(pub)); }
  if (web === '1') where.push(`EXISTS (SELECT 1 FROM public_pages pg WHERE pg.meeting_id = m.id AND pg.published = 1)`);
  if (web === '0') where.push(`NOT EXISTS (SELECT 1 FROM public_pages pg WHERE pg.meeting_id = m.id AND pg.published = 1)`);
  const sql = `${LIST_SQL} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY m.updated_at DESC LIMIT 200`;
  const rows = await all(env, sql, ...args);
  await decoratePages(env, rows);
  return { meetings: rows.map(r => present(r, null, { withContent: false })), truncated: rows.length >= 200 };
}

export async function cleanupUploads(env) {
  let rows = [];
  try {
    rows = await all(env, 'SELECT id, r2_key, r2_upload_id FROM meeting_uploads WHERE created_at < ?', ts() - 48 * 3600e3);
  } catch (e) {
    if (!/no such table/i.test(String(e && e.message || e))) throw e;
    return;
  }
  await abortUploads(env, rows);
  if (!rows.length) return;
  const marks = rows.map(() => '?').join(',');
  await env.DB.prepare(`DELETE FROM meeting_uploads WHERE id IN (${marks})`).bind(...rows.map(r => r.id)).run();
}

async function streamFile(env, file) {
  const miss = needFiles(env);
  if (miss) return miss;
  const obj = await env.FILES.get(file.r2_key);
  if (!obj) return err('找不到檔案', 404);
  const headers = new Headers();
  if (obj.writeHttpMetadata) obj.writeHttpMetadata(headers);
  headers.set('content-type', file.mime || 'application/octet-stream');
  headers.set('content-disposition', contentDisposition(file.name || '檔案'));
  headers.set('x-content-type-options', 'nosniff');
  headers.set('cache-control', 'private, no-store');
  return new Response(obj.body, { headers });
}

async function loadDetail(env, user, id) {
  const row = await getMeeting(env, id);
  if (!row) return err('找不到這場聚會', 404);
  if (user && !canRead(user, row)) return err('這場聚會沒有公開協作', 403);
  const files = await filesOf(env, id);
  const work = await loadWork(env, id);
  return json(present(row, user, { files, work }));
}


/**
 * 綱要／逐字稿存到後端。1.19.0 起私密聚會也存（以前只有公開協作的才存，私密的直接回 403）：
 * 換手機、清除瀏覽器資料、或用另一個瀏覽器開，登入後都拿得回來。
 * 權限與共同筆記相同（canEditContent）：公開協作＝登入且核准的人；私密＝建立者與管理者。
 * 預設 last-write-wins；mode=auto 時若雲端 rev 比客戶端基準新則 409，不覆蓋。
 */
async function saveMeetingWork(env, user, row, input, { baseRev, mode } = {}) {
  if (!canEditContent(user, row)) return { error: err('不能修改這場聚會', 403) };
  let checkedRev = null;
  if (mode === 'auto') {
    const current = await loadWork(env, row.id);
    const curRev = Number(current && current.rev) || 0;
    checkedRev = curRev;
    const expected = Number(baseRev) || 0;
    if (curRev > expected) {
      return { error: json({ error: { message: '雲端已有較新的綱要或逐字稿，已保留不覆蓋', code: 'work_conflict' }, work: current }, 409) };
    }
  }
  // 讀版本和寫入之間剛好有另一份存檔（另一台裝置，或後端流程做完寫進來）：
  // 自動上傳 → 回 409（和「雲端較新」一樣，前台會把兩邊合起來再傳）；使用者明確選「用本機覆蓋」→ 再試
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      // 1.26.1：自動上傳只寫在剛才檢查過的那一版上；檢查完到寫入之間別人存了，就回 409，不蓋掉
      const out = await saveWork(env, row.id, input, checkedRev != null ? { expectRev: checkedRev } : {});
      await env.DB.prepare('UPDATE meetings SET updated_at = ? WHERE id = ?').bind(out.work.updatedAt, row.id).run();
      return out;
    } catch (e) {
      if (e && e.code === 'work_raced') {
        if (mode === 'auto') return { error: json({ error: { message: '雲端已有較新的綱要或逐字稿，已保留不覆蓋', code: 'work_conflict' }, work: await loadWork(env, row.id) }, 409) };
        continue;
      }
      return { error: err(e.message || '無法同步綱要與逐字稿', e.status || 500) };
    }
  }
  return { error: err('同一時間有另一份存檔，請再試一次', 409) };
}

export async function handleMeetings(req, env, user) {
  const url = new URL(req.url);
  const path = url.pathname;
  if (path !== '/meetings' && !path.startsWith('/meetings/')) return null;
  const denied = needApproved(user);
  if (denied) return denied;
  const bits = path.split('/').filter(Boolean);

  if (bits.length === 1 && req.method === 'GET') {
    const rows = await all(env, `${LIST_SQL} WHERE m.owner_id = ? ORDER BY m.updated_at DESC LIMIT 200`, user.id);
    // 1.30.1：公開網頁狀態與各步驟進度兩個查詢同時送出（D1 在美東，每一趟都跨洋）；present() 要等 decoratePages 寫完 web_published 才呼叫
    const stepsMap = loadWorkProgressMap(env, rows.map(r => r.id));
    stepsMap.catch(() => {});
    await decoratePages(env, rows);
    return json({ meetings: await withWorkSteps(env, user, rows, { withContent: false }, stepsMap) });
  }
  if (bits.length === 2 && bits[1] === 'public' && req.method === 'GET') {
    const rows = await all(env, `${LIST_SQL} WHERE m.is_public = 1 ORDER BY m.updated_at DESC LIMIT 200`);
    // 1.30.1：公開網頁狀態與各步驟進度兩個查詢同時送出（D1 在美東，每一趟都跨洋）；present() 要等 decoratePages 寫完 web_published 才呼叫
    const stepsMap = loadWorkProgressMap(env, rows.map(r => r.id));
    stepsMap.catch(() => {});
    await decoratePages(env, rows);
    return json({ meetings: await withWorkSteps(env, user, rows, { withContent: false }, stepsMap) });
  }
  if (bits.length === 1 && req.method === 'POST') {
    const b = await readJson(req);
    const date = meetDate(b.date, '');
    if (date == null) return err('日期格式須為 YYYY-MM-DD');
    const id = rid(16);
    const now = ts();
    const isPublic = b.public ? 1 : 0;
    await env.DB.prepare(`INSERT INTO meetings (id, owner_id, title, note, content, meet_type, meet_date, is_public, local_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
      id, user.id, titleOf(b.title), textOf(b.note, 4000), textOf(b.content, 20000),
      meetType(b.type), date, isPublic, textOf(b.localId, 80), now, now,
    ).run();
    return json(present(await getMeeting(env, id), user, { files: [] }), 201);
  }

  const id = bits[1];
  if (!ID.test(id || '')) return err('找不到', 404);
  const row = await getMeeting(env, id);
  if (!row) return err('找不到這場聚會', 404);

  if (bits.length === 2 && req.method === 'GET') return loadDetail(env, user, id);
  if (bits.length === 2 && (req.method === 'PATCH' || req.method === 'POST')) {
    if (!canEditContent(user, row)) return err('不能修改這場聚會', 403);
    const b = await readJson(req);
    const date = 'date' in b ? meetDate(b.date, row.meet_date) : row.meet_date;
    if (date == null) return err('日期格式須為 YYYY-MM-DD');
    let isPublic = row.is_public ? 1 : 0;
    let visChanged = false;
    if ('public' in b) {
      const next = b.public ? 1 : 0;
      if (next !== isPublic) {
        if (!canChangeVisibility(user, row)) return err('只有建立者或管理者可以更改公開協作', 403);
        isPublic = next; visChanged = true;
      }
    }
    const metaKeys = ['title', 'note', 'content', 'date', 'type', 'public', 'localId'];
    const hasMeta = metaKeys.some(k => k in b);
    if (hasMeta) {
      // 1.26.1：只寫這次有帶的欄位；公開協作只在有權限、真的要改時才寫。
      // 以前整列寫回讀到的值：協作者改筆記的同時建立者剛改成私密，協作者那次存檔會把「公開」寫回去。
      const sets = [], vals = [];
      if ('title' in b) { sets.push('title = ?'); vals.push(titleOf(b.title)); }
      if ('note' in b) { sets.push('note = ?'); vals.push(textOf(b.note, 4000)); }
      if ('content' in b) { sets.push('content = ?'); vals.push(textOf(b.content, 20000)); }
      if ('type' in b) { sets.push('meet_type = ?'); vals.push(meetType(b.type, row.meet_type)); }
      if ('date' in b) { sets.push('meet_date = ?'); vals.push(date); }
      if (visChanged) { sets.push('is_public = ?'); vals.push(isPublic); }
      sets.push('updated_at = ?'); vals.push(ts());
      await env.DB.prepare(`UPDATE meetings SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, id).run();
    }
    if (b.work) {
      const saved = await saveMeetingWork(env, user, { ...row, is_public: isPublic }, b.work);
      if (saved.error) return saved.error;
    }
    return loadDetail(env, user, id);
  }
  if (bits.length === 2 && req.method === 'DELETE') {
    if (!canDeleteMeeting(user, row)) return err('只有建立者或管理者可以刪除這場聚會', 403);
    try { await deleteMeetings(env, [id]); }
    catch (e) { return err(e.message || '刪除失敗', e.status || 500); }
    return json({ ok: true });
  }

  if (bits.length === 3 && bits[2] === 'work' && req.method === 'GET') {
    if (!canRead(user, row)) return err('這場聚會沒有公開協作', 403);
    return json({ work: await loadWork(env, id) });
  }
  if (bits.length === 3 && bits[2] === 'work' && (req.method === 'PATCH' || req.method === 'POST')) {
    const b = await readJson(req);
    const saved = await saveMeetingWork(env, user, row, b.work || b, { baseRev: b.workRev, mode: b.mode });
    if (saved.error) return saved.error;
    return loadDetail(env, user, id);
  }

  if (bits.length === 3 && bits[2] === 'files' && req.method === 'POST') {
    if (!canEditContent(user, row)) return err('不能上傳到這場聚會', 403);
    const miss = needFiles(env);
    if (miss) return miss;
    if (await fileCount(env, id) >= LIMITS.maxFiles) return err('這場聚會的檔案已達上限');
    const spec = normalizeUpload({ kind: req.headers.get('x-file-kind'), name: fileNameFrom(req), mime: req.headers.get('content-type') });
    if (spec.error) return err(spec.error);
    const cap = spec.kind === 'photo' ? LIMITS.photo : LIMITS.single;
    const read = await readCapped(req, cap);
    if (read.error) return read.error;
    if (spec.kind === 'audio' && read.bytes.byteLength > LIMITS.single) return err('較大的錄音請分段上傳', 413);
    const sniff = sniffKind(read.bytes);
    if (!acceptBytes(spec.kind, sniff)) return err('檔案內容與類型不符');
    const fileId = rid(16);
    const key = `m/${id}/${fileId}`;
    await env.FILES.put(key, read.bytes, { httpMetadata: { contentType: spec.mime } });
    const now = ts();
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO meeting_files (id, meeting_id, kind, name, mime, size, r2_key, uploader_id, uploader_name, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(fileId, id, spec.kind, spec.name, spec.mime, read.bytes.byteLength, key, user.id, textOf(user.name, 80), now),
      env.DB.prepare('UPDATE meetings SET updated_at = ? WHERE id = ?').bind(now, id),
    ]);
    const q = new URL(req.url).searchParams;
    const sha = await sha256Hex(read.bytes);
    const meta = spec.kind === 'audio'
      ? await saveFileMeta(env, fileId, { duration: q.get('duration'), sha256: sha, origSize: q.get('origSize') || req.headers.get('x-orig-size') })
      : await saveFileMeta(env, fileId, { sha256: sha });
    return json(presentFile({ id: fileId, kind: spec.kind, name: spec.name, mime: spec.mime, size: read.bytes.byteLength, duration: meta.duration, sha256: meta.sha256, orig_size: meta.origSize, uploader_id: user.id, uploader_name: user.name, created_at: now }), 201);
  }

  // 錄音原檔：上傳後核對（SHA-256）、交給 Gemini（後端從 R2 串流上傳，可離開頁面）
  if (bits.length === 5 && bits[2] === 'files' && (bits[4] === 'verify' || bits[4] === 'gemini')) {
    if (!canEditContent(user, row)) return err('不能處理這場聚會的檔案', 403);
    const miss = needFiles(env);
    if (miss) return miss;
    const file = await first(env, 'SELECT * FROM meeting_files WHERE meeting_id = ? AND id = ?', id, bits[3]);
    if (!file) return err('找不到檔案', 404);
    if (bits[4] === 'verify' && req.method === 'POST') {
      const r = await verifyStoredFile(env, file);
      return json(r.body, r.status);
    }
    if (bits[4] === 'gemini' && file.kind === 'audio') {
      if (req.method === 'POST') return json(await startIngest(env, user, file));
      if (req.method === 'GET') return json(await ingestStatus(env, file.id));
    }
    return err('找不到', 404);
  }

  if (bits.length === 4 && bits[2] === 'files' && req.method === 'GET') {
    if (!canRead(user, row)) return err('這場聚會沒有公開協作', 403);
    const file = await first(env, 'SELECT * FROM meeting_files WHERE meeting_id = ? AND id = ?', id, bits[3]);
    if (!file) return err('找不到檔案', 404);
    return streamFile(env, file);
  }
  if (bits.length === 4 && bits[2] === 'files' && req.method === 'DELETE') {
    if (!canEditContent(user, row)) return err('不能刪除這場聚會的檔案', 403);
    // 1.41.0：公開協作的聚會，只有上傳的人、聚會擁有者或管理者可以刪檔（以前任何已核准的人都能刪掉別人的原始錄音）
    if (!canDeleteMeeting(user, row)) {
      const f = await first(env, 'SELECT uploader_id FROM meeting_files WHERE meeting_id = ? AND id = ?', id, bits[3]);
      if (f && f.uploader_id !== user.id) return err('只有上傳的人或聚會擁有者可以刪除這個檔案', 403);
    }
    try { await deleteFiles(env, id, [bits[3]]); }
    catch (e) { return err(e.message || '刪除失敗', e.status || 500); }
    return json({ ok: true });
  }

  if (bits.length === 3 && bits[2] === 'uploads' && req.method === 'POST') {
    if (!canEditContent(user, row)) return err('不能上傳到這場聚會', 403);
    const miss = needFiles(env);
    if (miss) return miss;
    if (await fileCount(env, id) >= LIMITS.maxFiles) return err('這場聚會的檔案已達上限');
    const b = await readJson(req);
    const spec = normalizeUpload({ kind: b.kind, name: b.name, mime: b.mime });
    if (spec.error) return err(spec.error);
    const size = Number(b.size);
    const max = spec.kind === 'photo' ? LIMITS.photo : LIMITS.audio;
    if (!Number.isFinite(size) || size <= 0 || size > max) return err('檔案大小超過上限', 413);
    // 1.28.0：限制每人同時進行中的上傳；超過時先中止自己 12 小時前留下的舊上傳，還是太多才拒絕
    if (!await roomForUpload(env, user.id)) return err('同時進行中的上傳太多，請等前面的上傳完成，或稍後再試', 429, { code: 'too_many_uploads' });
    const uploadRowId = rid(16);
    const key = `m/${id}/${uploadRowId}`;
    const mp = await env.FILES.createMultipartUpload(key, { httpMetadata: { contentType: spec.mime } });
    // 1.28.0：數量檢查與新增寫在同一句 SQL，同時開好幾個上傳也不會超過上限
    const ins = await env.DB.prepare(`INSERT INTO meeting_uploads (id, meeting_id, kind, name, mime, size, r2_key, r2_upload_id, uploader_id, uploader_name, parts, head_ok, created_at)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', 0, ? WHERE (SELECT COUNT(*) FROM meeting_uploads WHERE uploader_id = ?) < ?`).bind(
      uploadRowId, id, spec.kind, spec.name, spec.mime, size, key, mp.uploadId, user.id, textOf(user.name, 80), ts(), user.id, LIMITS.activeUploads,
    ).run();
    if (!(ins && ins.meta && ins.meta.changes)) {
      try { await env.FILES.resumeMultipartUpload(key, mp.uploadId).abort(); } catch { /* 已中止 */ }
      return err('同時進行中的上傳太多，請等前面的上傳完成，或稍後再試', 429, { code: 'too_many_uploads' });
    }
    return json({ uploadId: uploadRowId, partSize: LIMITS.part }, 201);
  }

  if (bits[2] === 'uploads' && ID.test(bits[3] || '')) {
    const up = await first(env, 'SELECT * FROM meeting_uploads WHERE id = ? AND meeting_id = ?', bits[3], id);
    if (!up) return err('找不到這次上傳', 404);
    if (!canEditContent(user, row)) return err('不能上傳到這場聚會', 403);
    const miss = needFiles(env);
    if (miss) return miss;
    const mp = () => env.FILES.resumeMultipartUpload(up.r2_key, up.r2_upload_id);
    if (req.method === 'GET' && bits.length === 4) {
      // 續傳：回報後端已收到哪些片段，前台只補傳缺的
      let list = [];
      try { list = JSON.parse(up.parts || '[]'); } catch { list = []; }
      return json({ uploadId: up.id, kind: up.kind, size: Number(up.size), partSize: LIMITS.part, parts: list.map(p => ({ partNumber: p.partNumber, size: p.size })), received: list.reduce((n, p) => n + p.size, 0) });
    }
    if (req.method === 'DELETE') {
      if (up.uploader_id !== user.id && !canDeleteMeeting(user, row)) return err('只有上傳的人或聚會擁有者可以取消這次上傳', 403);   // 1.41.0
      try { await mp().abort(); } catch { /* 已中止 */ }
      await env.DB.prepare('DELETE FROM meeting_uploads WHERE id = ?').bind(up.id).run();
      return json({ ok: true });
    }
    if (req.method === 'PUT') {
      const partNumber = Number(url.searchParams.get('part'));
      if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10000) return err('片段編號不正確');
      // 1.28.0：片段編號與大小要符合開始上傳時宣告的總大小（以前可以送 1 萬段、每段 10MB，完成時才檢查總和）
      const want = expectedPartSize(Number(up.size), LIMITS.part, partNumber);
      if (!want) return err('片段編號超出這個檔案的大小');
      const read = await readCapped(req, LIMITS.partMax);
      if (read.error) return read.error;
      if (read.bytes.byteLength !== want) return err('片段大小與檔案不符，請重新上傳', 400, { code: 'part_size' });
      if (partNumber === 1) {
        const sniff = sniffKind(read.bytes);
        if (!acceptBytes(up.kind, sniff)) return err('檔案內容與類型不符');
      }
      const part = await mp().uploadPart(partNumber, read.bytes);
      // 1.28.0：同時送好幾段時，各自讀到同一份清單再整份寫回，會蓋掉別段（續傳／完成就失敗）。
      // 改成「清單沒被別人改過才寫入」，被改過就重讀再合併；head_ok 只會從 0 變 1，不會被別段改回 0
      const entry = { partNumber, etag: part.etag, size: read.bytes.byteLength };
      let cur = up.parts || '[]', saved = false;
      for (let i = 0; i < 16 && !saved; i++) {   // 1.41.0：前台改成同時傳 4 片，衝突重試次數加倍
        let list = [];
        try { list = JSON.parse(cur); } catch { list = []; }
        list = list.filter(p => p.partNumber !== partNumber);
        list.push(entry);
        const r = await env.DB.prepare('UPDATE meeting_uploads SET parts = ?, head_ok = MAX(head_ok, ?) WHERE id = ? AND parts = ?').bind(
          JSON.stringify(list), partNumber === 1 ? 1 : 0, up.id, cur,
        ).run();
        if ((r.meta && r.meta.changes) > 0) { saved = true; break; }
        const again = await first(env, 'SELECT parts FROM meeting_uploads WHERE id = ?', up.id);
        if (!again) return err('這次上傳已經取消', 409);
        cur = again.parts || '[]';
      }
      if (!saved) return err('同時上傳的片段太多，請再試一次', 503);
      return json({ partNumber, size: read.bytes.byteLength });
    }
    if (bits.length === 5 && bits[4] === 'complete' && req.method === 'POST') {
      if (!up.head_ok) return err('檔案內容與類型不符');
      let sorted;
      try { sorted = validatePartSizes(JSON.parse(up.parts || '[]')); }
      catch (e) { return err(e.message || '上傳片段不正確', e.status || 400); }
      const sum = sorted.reduce((n, p) => n + p.size, 0);
      if (sum !== Number(up.size)) return err('上傳大小與檔案不符');
      try { await mp().complete(sorted.map(p => ({ partNumber: p.partNumber, etag: p.etag }))); }
      catch { return err('檔案合併失敗', 500); }
      const now = ts();
      try {
        await env.DB.batch([
          env.DB.prepare(`INSERT INTO meeting_files (id, meeting_id, kind, name, mime, size, r2_key, uploader_id, uploader_name, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(up.id, id, up.kind, up.name, up.mime, sum, up.r2_key, up.uploader_id, up.uploader_name, now),
          env.DB.prepare('DELETE FROM meeting_uploads WHERE id = ?').bind(up.id),
          env.DB.prepare('UPDATE meetings SET updated_at = ? WHERE id = ?').bind(now, id),
        ]);
      } catch (e) {
        try { await env.FILES.delete(up.r2_key); } catch { /* 清理失敗留給下次 */ }
        return err('儲存檔案資料失敗', 500);
      }
      let b = {};
      try { b = await readJson(req); } catch { b = {}; }
      const meta = await saveFileMeta(env, up.id, {
        duration: up.kind === 'audio' ? (b && b.duration) : null,
        sha256: b && b.sha256,
        origSize: up.kind === 'audio' ? (b && b.origSize) : null,
      });
      return json(presentFile({ id: up.id, kind: up.kind, name: up.name, mime: up.mime, size: sum, duration: meta.duration, sha256: meta.sha256, orig_size: meta.origSize, uploader_id: up.uploader_id, uploader_name: up.uploader_name, created_at: now }), 201);
    }
  }
  return err('找不到', 404);
}

export async function handleAdminMeetings(req, env, url) {
  const path = url.pathname;
  if (path !== '/admin/meetings' && !path.startsWith('/admin/meetings/')) return null;
  const bits = path.split('/').filter(Boolean);

  if (bits.length === 2 && req.method === 'GET') {
    return json(await adminQuery(env, { q: url.searchParams.get('q') || '', pub: url.searchParams.get('pub') || 'all', web: url.searchParams.get('web') || 'all' })); // 1.28.2：「已發佈網頁／未發佈網頁」篩選以前沒傳進來
  }
  if (bits.length === 3 && req.method === 'GET' && ID.test(bits[2])) return loadDetail(env, null, bits[2]);
  if (bits.length === 5 && bits[2] !== 'files' && bits[3] === 'files' && req.method === 'GET') {
    const file = await first(env, 'SELECT * FROM meeting_files WHERE meeting_id = ? AND id = ?', bits[2], bits[4]);
    if (!file) return err('找不到檔案', 404);
    return streamFile(env, file);
  }

  const b = req.method === 'POST' ? await readJson(req) : null;
  if (!b) return err('找不到', 404);

  if (path === '/admin/meetings/visibility') {
    const ids = idsOf(b).filter(id => ID.test(id)).slice(0, 100);
    if (!ids.length) return err('請選擇聚會');
    const flag = b.public ? 1 : 0;
    const marks = ids.map(() => '?').join(',');
    await env.DB.prepare(`UPDATE meetings SET is_public = ?, updated_at = ? WHERE id IN (${marks})`).bind(flag, ts(), ...ids).run();
    return json({ ok: true, ...(await adminQuery(env, { q: b.q || '', pub: b.pub || 'all', web: b.web || 'all' })) });
  }
  if (path === '/admin/meetings/delete') {
    try { await deleteMeetings(env, idsOf(b)); }
    catch (e) { return err(e.message || '刪除失敗', e.status || 500); }
    return json({ ok: true, ...(await adminQuery(env, { q: b.q || '', pub: b.pub || 'all', web: b.web || 'all' })) });
  }
  if (path === '/admin/meetings/update') {
    const row = await getMeeting(env, String(b.id || ''));
    if (!row) return err('找不到這場聚會', 404);
    const date = 'date' in b ? meetDate(b.date, row.meet_date) : row.meet_date;
    if (date == null) return err('日期格式須為 YYYY-MM-DD');
    await env.DB.prepare(`UPDATE meetings SET title = ?, note = ?, content = ?, meet_type = ?, meet_date = ?, updated_at = ? WHERE id = ?`).bind(
      'title' in b ? titleOf(b.title) : row.title,
      'note' in b ? textOf(b.note, 4000) : (row.note || ''),
      'content' in b ? textOf(b.content, 20000) : (row.content || ''),
      'type' in b ? meetType(b.type, row.meet_type) : (row.meet_type || 'message'),
      date, ts(), row.id,
    ).run();
    return loadDetail(env, null, row.id);
  }
  if (path === '/admin/meetings/files/delete') {
    const row = await getMeeting(env, String(b.meetingId || ''));
    if (!row) return err('找不到這場聚會', 404);
    const fileIds = Array.isArray(b.fileIds) ? b.fileIds.map(String) : b.fileId ? [String(b.fileId)] : [];
    try { await deleteFiles(env, row.id, fileIds); }
    catch (e) { return err(e.message || '刪除失敗', e.status || 500); }
    return loadDetail(env, null, row.id);
  }
  return err('找不到', 404);
}
