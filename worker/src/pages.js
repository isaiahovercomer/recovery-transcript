// 免登入公開閱讀頁。公開 API 只回傳 published = 1 的內容，不含 Email、session 或錄音。
import { err, json } from './http.js';

const ID = /^[a-f0-9]{16,64}$/;
const KINDS = new Set(['doctitle', 'subject', 'msgno', 'msgtitle', 'reading', 'point', 'verses', 'heading', 'verse', 'quote', 'speaker', 'p', 'text', 'table']);
const HEX = /^#[0-9a-fA-F]{3,8}$/;
const RGBA = /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(?:,\s*(?:0|1|0?\.\d+))?\s*\)$/;

const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const ts = () => Date.now();

function pub(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  });
}
function cleanText(v, n) {
  return String(v ?? '').replace(/\0/g, '').slice(0, n);
}
function pageKind(v) {
  return v === 'minutes' || v === 'meeting' ? 'minutes' : 'transcript';
}
function cleanRun(r) {
  if (!r || typeof r !== 'object') return null;
  const t = cleanText(r.t, 8000);
  if (!t) return null;
  const o = { t };
  if (typeof r.color === 'string' && (HEX.test(r.color) || RGBA.test(r.color))) o.color = r.color;
  if (typeof r.bg === 'string' && (HEX.test(r.bg) || RGBA.test(r.bg))) o.bg = r.bg;
  if (r.italic) o.italic = true;
  if (r.bold) o.bold = true;
  if (r.u) o.u = true;
  return o;
}
function cleanRuns(list) {
  if (!Array.isArray(list)) return [];
  return list.map(cleanRun).filter(Boolean).slice(0, 80);
}

export function sanitizeBlocks(input) {
  if (!Array.isArray(input) || !input.length) fail('沒有可以發佈的內容');
  if (input.length > 4000) fail('內容太長，請分段後再發佈', 413);
  const out = [];
  let chars = 0;
  for (const b of input) {
    if (!b || typeof b !== 'object') continue;
    const k = KINDS.has(b.k) ? b.k : 'text';
    if (k === 'table') {
      const rows = Array.isArray(b.rows) ? b.rows.slice(0, 80).map(row => (Array.isArray(row) ? row.slice(0, 8).map(cleanRuns) : [])) : [];
      const head = Array.isArray(b.head) ? b.head.slice(0, 8).map(c => cleanText(c, 200)) : null;
      const text = JSON.stringify({ head, rows });
      chars += text.length;
      if (chars > 500000) fail('內容太長，請分段後再發佈', 413);
      out.push({ k: 'table', cols: Math.min(8, Number(b.cols) || (head ? head.length : 0)), head, rows, runs: [] });
      continue;
    }
    const runs = cleanRuns(b.runs);
    if (!runs.length) continue;
    chars += runs.reduce((n, r) => n + r.t.length, 0);
    if (chars > 500000) fail('內容太長，請分段後再發佈', 413);
    const block = { k, runs };
    if (b.level) block.level = Math.max(0, Math.min(5, b.level | 0));
    if (k === 'point') block.label = cleanText(b.label, 40);
    out.push(block);
  }
  if (!out.length) fail('沒有可以發佈的內容');
  return out;
}
export function blocksPlain(blocks) {
  const parts = [];
  for (const b of blocks) {
    if (b.k === 'point') parts.push((b.label || '') + (b.runs || []).map(r => r.t).join(''));
    else if (b.k === 'table') {
      if (b.head) parts.push(b.head.join('｜'));
      for (const row of b.rows || []) parts.push(row.map(c => c.map(r => r.t).join('')).join('｜'));
    } else parts.push((b.runs || []).map(r => r.t).join(''));
  }
  return parts.filter(Boolean).join('\n').slice(0, 80000);
}

function listItem(row) {
  return {
    id: row.meeting_id,
    title: row.title || '未命名',
    date: row.meet_date || '',
    kind: row.kind === 'minutes' ? 'minutes' : 'transcript',
    updatedAt: row.updated_at || 0,
  };
}
async function first(env, sql, ...args) {
  const q = env.DB.prepare(sql);
  return (args.length ? q.bind(...args) : q.bind()).first();
}
async function all(env, sql, ...args) {
  const q = env.DB.prepare(sql);
  const { results } = await (args.length ? q.bind(...args) : q.bind()).all();
  return results || [];
}
function missingTable(e) {
  return /no such table/i.test(String(e && e.message || e));
}

async function publishedRow(env, id) {
  if (!ID.test(id || '')) return null;
  try {
    return await first(env, 'SELECT * FROM public_pages WHERE meeting_id = ? AND published = 1', id);
  } catch (e) {
    if (missingTable(e)) return null;
    throw e;
  }
}

export async function handlePublicPages(req, env) {
  const url = new URL(req.url);
  const path = url.pathname;
  if (path !== '/public/pages' && !path.startsWith('/public/pages/')) return null;
  const bits = path.split('/').filter(Boolean);
  try {
    if (bits.length === 2 && req.method === 'GET') {
      const kind = url.searchParams.get('kind') || 'all';
      const q = String(url.searchParams.get('q') || '').trim().slice(0, 80);
      const where = ['published = 1'];
      const args = [];
      if (kind === 'transcript' || kind === 'minutes') { where.push('kind = ?'); args.push(kind); }
      if (q) {
        const like = '%' + q.replace(/[\\%_]/g, ch => '\\' + ch) + '%';
        where.push(`(title LIKE ? ESCAPE '\\' OR meet_date LIKE ? ESCAPE '\\' OR body_text LIKE ? ESCAPE '\\')`);
        args.push(like, like, like);
      }
      const rows = await all(env, `SELECT meeting_id, title, meet_date, kind, updated_at FROM public_pages WHERE ${where.join(' AND ')} ORDER BY (meet_date = '') ASC, meet_date DESC, updated_at DESC LIMIT 100`, ...args);
      return pub({ pages: rows.map(listItem) });
    }
    const id = bits[2];
    if (!ID.test(id || '')) return err('找不到這篇公開頁面', 404);
    if (bits.length === 3 && req.method === 'GET') {
      const row = await publishedRow(env, id);
      if (!row) return err('找不到這篇公開頁面', 404);
      let blocks = [];
      try { blocks = JSON.parse(row.body_json || '[]'); } catch { blocks = []; }
      let photos = [];
      if (row.show_photos) {
        photos = (await all(env, `SELECT id, name FROM meeting_files WHERE meeting_id = ? AND kind = 'photo' ORDER BY created_at, id`, id))
          .map(f => ({ id: f.id, name: f.name || '照片' }));
      }
      return pub({ ...listItem(row), blocks, showPhotos: !!row.show_photos, photos });
    }
    if (bits.length === 5 && bits[3] === 'photos' && req.method === 'GET') {
      const row = await publishedRow(env, id);
      if (!row || !row.show_photos) return err('找不到這張照片', 404);
      if (!ID.test(bits[4])) return err('找不到這張照片', 404);
      const file = await first(env, `SELECT * FROM meeting_files WHERE meeting_id = ? AND id = ? AND kind = 'photo'`, id, bits[4]);
      if (!file) return err('找不到這張照片', 404);
      if (!env.FILES) return err('找不到這張照片', 404);
      const obj = await env.FILES.get(file.r2_key);
      if (!obj) return err('找不到這張照片', 404);
      const headers = new Headers();
      headers.set('content-type', file.mime || 'application/octet-stream');
      headers.set('content-disposition', 'inline; filename="' + (file.name || 'photo').replace(/[^\x20-\x7E]/g, '_') + '"');
      headers.set('x-content-type-options', 'nosniff');
      headers.set('cache-control', 'public, max-age=300');
      return new Response(obj.body, { headers });
    }
  } catch (e) {
    if (missingTable(e)) return err('公開閱讀頁尚未完成資料庫更新', 503);
    return err(e.message || '無法讀取', e.status || 500);
  }
  return err('找不到', 404);
}

function canPublish(user, meeting) {
  return !!user && user.status === 'approved' && !!meeting && (meeting.owner_id === user.id || user.role === 'admin');
}

async function savePage(env, meeting, body, published) {
  const blocks = sanitizeBlocks(body.blocks);
  const kind = pageKind(body.kind || meeting.meet_type);
  const title = cleanText(body.title || meeting.title, 200).trim() || '未命名';
  const date = body.date != null ? String(body.date).trim() : (meeting.meet_date || '');
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) fail('日期格式須為 YYYY-MM-DD');
  const show = body.showPhotos ? 1 : 0;
  const now = ts();
  const plain = blocksPlain(blocks);
  await env.DB.prepare(`INSERT INTO public_pages (meeting_id, title, meet_date, kind, body_json, body_text, show_photos, published, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(meeting_id) DO UPDATE SET title = excluded.title, meet_date = excluded.meet_date, kind = excluded.kind,
      body_json = excluded.body_json, body_text = excluded.body_text, show_photos = excluded.show_photos,
      published = excluded.published, updated_at = excluded.updated_at`).bind(
    meeting.id, title, date, kind, JSON.stringify(blocks), plain, show, published ? 1 : 0, now,
  ).run();
  return { id: meeting.id, title, date, kind, published: !!published, updatedAt: now };
}

export async function handlePageWrite(req, env, user) {
  const url = new URL(req.url);
  const path = url.pathname;
  const m = path.match(/^\/meetings\/([a-f0-9]{16,64})\/page$/);
  if (!m) return null;
  if (!user) return err('請先登入', 401, { code: 'login' });
  if (user.status !== 'approved') return err(user.status === 'disabled' ? '你的帳號已被停用' : '等待管理者核准後才能使用', 403, { code: user.status });
  const meeting = await first(env, 'SELECT * FROM meetings WHERE id = ?', m[1]);
  if (!meeting) return err('找不到這場聚會', 404);
  if (!canPublish(user, meeting)) return err('只有建立者或管理者可以發佈或下架公開網頁', 403);
  try {
    if (req.method === 'PUT') {
      let body = {};
      try { body = await req.json(); } catch { body = {}; }
      return json(await savePage(env, meeting, body, true));
    }
    if (req.method === 'DELETE') {
      await env.DB.prepare('UPDATE public_pages SET published = 0, updated_at = ? WHERE meeting_id = ?').bind(ts(), meeting.id).run();
      return json({ ok: true, published: false });
    }
  } catch (e) {
    if (missingTable(e)) return err('公開閱讀頁尚未完成資料庫更新', 503);
    return err(e.message || '無法儲存', e.status || 500);
  }
  return err('找不到', 404);
}

export async function handleAdminPages(req, env) {
  const url = new URL(req.url);
  if (url.pathname !== '/admin/meetings/page' || req.method !== 'POST') return null;
  let body = {};
  try { body = await req.json(); } catch { body = {}; }
  const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).map(x => String(x)))].filter(id => ID.test(id)).slice(0, 100);
  if (!ids.length) return err('請選擇聚會');
  const on = !!body.published;
  const marks = ids.map(() => '?').join(',');
  try {
    if (on) {
      const rows = await all(env, `SELECT meeting_id, body_text FROM public_pages WHERE meeting_id IN (${marks})`, ...ids);
      const ready = new Set(rows.filter(r => String(r.body_text || '').trim()).map(r => r.meeting_id));
      const skip = ids.filter(id => !ready.has(id));
      const turn = ids.filter(id => ready.has(id));
      if (turn.length) {
        const m2 = turn.map(() => '?').join(',');
        await env.DB.prepare(`UPDATE public_pages SET published = 1, updated_at = ? WHERE meeting_id IN (${m2})`).bind(ts(), ...turn).run();
      }
      if (!turn.length) return err('還沒有可上架的內容。請先由該場聚會的匯出區發佈為網頁。');
      return json({ ok: true, published: turn.length, skipped: skip });
    }
    await env.DB.prepare(`UPDATE public_pages SET published = 0, updated_at = ? WHERE meeting_id IN (${marks})`).bind(ts(), ...ids).run();
    return json({ ok: true, published: 0 });
  } catch (e) {
    if (missingTable(e)) return err('公開閱讀頁尚未完成資料庫更新', 503);
    return err(e.message || '無法更新', e.status || 500);
  }
}

export async function decoratePages(env, rows) {
  if (!rows || !rows.length) return rows;
  const ids = rows.map(r => r.id).filter(id => ID.test(id || ''));
  if (!ids.length) return rows;
  let pages = [];
  try {
    const marks = ids.map(() => '?').join(',');
    pages = await all(env, `SELECT meeting_id, published, kind FROM public_pages WHERE meeting_id IN (${marks})`, ...ids);
  } catch (e) {
    if (missingTable(e)) return rows;
    throw e;
  }
  const map = new Map(pages.map(p => [p.meeting_id, p]));
  for (const row of rows) {
    const p = map.get(row.id);
    row.web_published = p && p.published ? 1 : 0;
    row.web_kind = p ? p.kind : '';
  }
  return rows;
}
