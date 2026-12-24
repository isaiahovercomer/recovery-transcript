// 本機端對端測試用：靜態前台（:8787）＋真的 Worker 程式（:8788，node:sqlite 當 D1、記憶體當 R2、真的 JobRunner 類別用計時器當 alarm）
// 對外的 AI（OpenAI 語音辨識、Gemini）都是假的。只在測試用，不屬於專案。
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = process.env.REPO || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const OUT = process.env.OUT || path.join(os.tmpdir(), 'rt-e2e-out');
mkdirSync(OUT, { recursive: true });
const log = { openai: [], inline: [], text: 0, fail: new Set((process.env.FAIL_PUT || '').split(',').filter(Boolean).map(Number)) };

/* ---- 假的對外 AI ---- */
const realFetch = globalThis.fetch;
const sse = obj => new Response('data: ' + JSON.stringify(obj) + '\n\n', { status: 200 });
const reply = text => sse({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } });
const long = k => Array.from({ length: 12 }, (_, i) => `第${k}段第${i}句主耶穌是神聖的經綸。`).join('');
globalThis.fetch = async (url, init = {}) => {
  const u = String(url && url.url ? url.url : url);
  if (u.includes('api.line.me')) return new Response('{}', { status: 200 });
  if (u.includes('api.openai.com/v1/audio/transcriptions')) {
    const fd = init.body, file = fd.get('file');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const n = log.openai.length + 1;
    writeFileSync(path.join(OUT, `openai-${n}-${file.name}`), bytes);
    log.openai.push({ n, name: file.name, type: file.type, size: file.size, keywords: fd.getAll('keywords[]').length, model: fd.get('model') });
    return new Response(JSON.stringify({ text: long(n) }), { status: 200 });
  }
  if (u.includes('generativelanguage.googleapis.com')) {
    if (u.includes('streamGenerateContent')) {
      const b = JSON.parse(init.body);
      const part = b.contents[0].parts[0];
      if (part.inline_data) { log.inline.push({ mime: part.inline_data.mime_type }); return reply(long('G' + log.inline.length)); }
      const sys = (b.systemInstruction && b.systemInstruction.parts[0].text) || '';
      log.text++;
      if (sys.includes('主恢復職事文字的譯者')) {   // 翻譯：回一段長度相稱的假英文（TRANS_DELAY_MS：每一次故意慢一點，才來得及在翻完之前關掉瀏覽器）
        log.trans = (log.trans || 0) + 1;
        const n = log.trans;
        if (Number(process.env.TRANS_DELAY_MS) > 0) await new Promise(r => setTimeout(r, Number(process.env.TRANS_DELAY_MS)));
        return reply(part.text.split(/\n\s*\n/).map((para, k) => `Translated ${n}.${k}: ` + 'The Lord Jesus is the embodiment of the divine economy. '.repeat(Math.ceil(para.length / 20) + 1).trim()).join('\n\n'));
      }
      if (sys.includes('"starts"')) return reply('{"starts":[2]}');
      if (sys.includes('"edits"')) return reply('{"edits":[]}');
      if (sys.includes('"verses"')) return reply('{"verses":[],"hymns":[],"books":[]}');
      return reply(part.text);
    }
    return new Response('{}', { status: 200 });
  }
  if (u.includes('hymn-translation')) return new Response('{}', { status: 404 });
  return realFetch(url, init);
};

/* ---- D1（node:sqlite）、R2（記憶體）、Durable Object（計時器） ---- */
const db = new DatabaseSync(':memory:');
db.exec(readFileSync(path.join(ROOT, 'worker/schema.sql'), 'utf8'));
const fix = a => a.map(v => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));
function d1() {
  const runWith = (sql, args) => ({
    isSelect: /^\s*select/i.test(sql),
    async first() { return db.prepare(sql).get(...fix(args)) || null; },
    async all() { return { results: db.prepare(sql).all(...fix(args)) }; },
    async run() { const info = db.prepare(sql).run(...fix(args)); return { success: true, meta: { changes: Number(info.changes) || 0 } }; },
  });
  return { prepare(sql) { return { ...runWith(sql, []), bind: (...args) => runWith(sql, args) }; }, async batch(stmts) { const out = []; for (const s of stmts) out.push(await (s.isSelect ? s.all() : s.run())); return out; } };
}
const r2m = new Map(); const mps = new Map();
const toU8 = async v => (v instanceof Uint8Array ? v : v instanceof ArrayBuffer ? new Uint8Array(v) : v && v.getReader ? new Uint8Array(await new Response(v).arrayBuffer()) : new Uint8Array(await new Blob([v]).arrayBuffer()));
const FILES = {
  put: async (key, v, opt = {}) => { r2m.set(key, { bytes: await toU8(v), type: opt.httpMetadata && opt.httpMetadata.contentType }); },
  get: async (key, opt = {}) => {
    const o = r2m.get(key); if (!o) return null;
    const r = opt.range || { offset: 0, length: o.bytes.length };
    const s = o.bytes.slice(r.offset || 0, (r.offset || 0) + (r.length == null ? o.bytes.length : r.length));
    return { size: o.bytes.length, httpMetadata: { contentType: o.type }, arrayBuffer: async () => s.buffer.slice(s.byteOffset, s.byteOffset + s.byteLength), body: new Blob([s]).stream(), writeHttpMetadata() {}, httpEtag: '"x"' };
  },
  head: async key => { const o = r2m.get(key); return o ? { size: o.bytes.length } : null; },
  delete: async keys => { for (const k of [].concat(keys)) r2m.delete(k); },
  list: async ({ prefix = '' } = {}) => ({ objects: [...r2m.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key })), truncated: false }),
  createMultipartUpload: async (key, opt = {}) => { const uploadId = 'mp' + Math.random().toString(36).slice(2); mps.set(uploadId, { key, type: opt.httpMetadata && opt.httpMetadata.contentType, parts: new Map() }); return { uploadId, key }; },
  resumeMultipartUpload: (key, uploadId) => ({
    uploadPart: async (n, v) => { const m = mps.get(uploadId); m.parts.set(n, await toU8(v)); return { partNumber: n, etag: 'e' + n }; },
    complete: async parts => { const m = mps.get(uploadId); const bufs = parts.map(p => m.parts.get(p.partNumber)); const all = new Uint8Array(bufs.reduce((a, b) => a + b.length, 0)); let o = 0; for (const b of bufs) { all.set(b, o); o += b.length; } r2m.set(key, { bytes: all, type: m.type }); mps.delete(uploadId); return { size: all.length }; },
    abort: async () => { mps.delete(uploadId); },
  }),
};
const env = { DB: d1(), FILES, ALLOWED_ORIGINS: 'http://localhost:8787', MASTER_KEY: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'), ADMIN_EMAILS: '', GOOGLE_CLIENT_ID: '', LIFF_ID: '', APP_URL: 'http://localhost:8787/' };
const worker = await import(path.join(ROOT, 'worker/src/index.js'));
const objs = new Map();
env.JOBS = { idFromName: n => n, get: name => {
  if (!objs.has(name)) {
    const store = new Map(); let timer = null; let inst;
    const state = { storage: { get: async k => store.get(k), put: async (k, v) => { store.set(k, v); }, setAlarm: async t => { clearTimeout(timer); timer = setTimeout(() => { inst.alarm().catch(e => console.error('alarm', name, e)); }, Math.max(0, t - Date.now())); } } };
    inst = new worker.JobRunner(state, env);
    objs.set(name, inst);
  }
  const inst = objs.get(name);
  return { fetch: (u, init) => inst.fetch(new Request(u, init)) };
} };
const ctx = { waitUntil: p => { Promise.resolve(p).catch(() => {}); }, passThroughOnException() {} };

/* ---- 種子資料：一位已核准的管理者、登入憑證、金鑰與設定 ---- */
const t0 = Date.now();
db.prepare("INSERT INTO users (id, name, status, role, created_at, last_seen) VALUES ('u1', '測試者', 'approved', 'admin', ?, ?)").run(t0, t0);
db.prepare("INSERT INTO sessions (token, user_id, expires_at) VALUES ('toke2e', 'u1', ?)").run(t0 + 86400e3);
db.prepare("INSERT INTO users (id, name, status, role, created_at, last_seen) VALUES ('u2', '一般使用者', 'approved', 'user', ?, ?)").run(t0, t0);
db.prepare("INSERT INTO sessions (token, user_id, expires_at) VALUES ('toke2u', 'u2', ?)").run(t0 + 86400e3);
db.prepare("INSERT INTO users (id, name, status, role, created_at, last_seen) VALUES ('u3', '待核准者', 'pending', 'user', ?, ?)").run(t0, t0);
db.prepare("INSERT INTO sessions (token, user_id, expires_at) VALUES ('tokepen', 'u3', ?)").run(t0 + 86400e3);
const call = (method, p, body) => worker.default.fetch(new Request('http://localhost:8788' + p, { method, headers: { Authorization: 'Bearer toke2e', 'content-type': 'application/json', Origin: 'http://localhost:8787' }, body: body ? JSON.stringify(body) : undefined }), env, ctx);
console.log('keys', (await call('POST', '/admin/keys', { openai: 'sk-e2e', gemini: 'g-e2e' })).status);
console.log('config', (await call('POST', '/admin/config', { liveMode: process.env.LIVE || 'all', geminiTier: '2', textOrder: 'gemini', segMode: 'off' })).status);

/* ---- HTTP ---- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg' };
http.createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (p === '/') p = '/index.html';
    if (p.startsWith('/__fx/')) { const b = await readFile(path.join(ROOT, 'worker/test/fixtures', path.basename(p))); res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); return res.end(b); }
    const file = path.join(ROOT, p);
    if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    let buf = await readFile(file);
    if (p === '/js/auth.js') buf = Buffer.from(buf.toString('utf8').replace(/https:\/\/recovery-transcript-api\.[a-z0-9.-]+\.workers\.dev/, 'http://localhost:8788'));
    if (p === '/sw.js') { res.writeHead(404); return res.end(); }   // 測試不裝 Service Worker
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(buf);
  } catch { res.writeHead(404); res.end('not found'); }
}).listen(8787);
let apiDown = false;
http.createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks);
  if (req.url.startsWith('/__debug')) {
    const q = new URL(req.url, 'http://x').searchParams;
    if (q.get('down') != null) apiDown = q.get('down') === '1';
    let plRows = []; try { plRows = db.prepare('SELECT id, status, n, error, notify, spec FROM pipelines').all(); } catch { plRows = []; }
    const pls = plRows.map(r => ({ id: r.id, status: r.status, n: r.n, error: r.error, notify: r.notify, translate: !!JSON.parse(r.spec).translate, meetingId: JSON.parse(r.spec).meetingId || '', live: JSON.parse(r.spec).live ? { ...JSON.parse(r.spec).live, llm: undefined } : null, orig: !!JSON.parse(r.spec).orig, chunks: JSON.parse(r.spec).chunks }));
    let rows = []; try { rows = db.prepare('SELECT pid, i, stage, raw_mode, error, length(data) AS len FROM pipeline_chunks ORDER BY pid, i').all(); } catch { rows = []; }
    const files = db.prepare('SELECT id, kind, name, mime, size, duration FROM meeting_files').all();
    let work = []; try { work = db.prepare('SELECT meeting_id, rev, translation_json FROM meeting_work').all().map(w => ({ id: w.meeting_id, rev: w.rev, translation: w.translation_json ? JSON.parse(w.translation_json) : null })); } catch { work = []; }
    for (const [k, v] of r2m) if (k.startsWith('live/')) writeFileSync(path.join(OUT, k.replace(/\//g, '_')), v.bytes);
    res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
    return res.end(JSON.stringify({ pls, rows, files, work, r2: [...r2m].map(([k, v]) => [k, v.bytes.length, v.type]), log: { openai: log.openai, inline: log.inline, text: log.text, trans: log.trans || 0, workPush: log.workPush || [] } }));
  }
  if (apiDown && req.method !== 'OPTIONS') { req.socket.destroy(); return; }   // 模擬「連得上網路但後端不通」
  try {
    const headers = new Headers(); for (const [k, v] of Object.entries(req.headers)) if (v != null) headers.set(k, Array.isArray(v) ? v.join(',') : v);
    const r = await worker.default.fetch(new Request('http://localhost:8788' + req.url, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body }), env, ctx);
    const out = Buffer.from(await r.arrayBuffer());
    if (req.method === 'POST' && /^\/meetings\/[\w-]+\/work/.test(req.url)) (log.workPush = log.workPush || []).push(r.status);   // 文字同步每一次上傳的結果（409＝剛好和另一份存檔撞在一起）
    const h = {}; r.headers.forEach((v, k) => { h[k] = v; });
    res.writeHead(r.status, h); res.end(out);
  } catch (e) { console.error('api error', req.method, req.url, e); res.writeHead(500, { 'content-type': 'application/json', 'access-control-allow-origin': 'http://localhost:8787' }); res.end(JSON.stringify({ error: { message: String(e && e.message || e) } })); }
}).listen(8788);
console.log('ready');
