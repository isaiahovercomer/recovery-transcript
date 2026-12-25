import { FRONT, API } from './_version.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { handle, VERSION } from '../src/index.js';
import { runGeminiIngest, geminiMime, hashStream, INGEST_CHUNK } from '../src/orig-audio.js';

const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../migrations/0002_meetings.sql', import.meta.url), 'utf8');
const MASTER_KEY = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');

function d1(db) {
  const runWith = (sql, args) => ({
    sql, args,
    async first() { return db.prepare(sql).get(...args) || null; },
    async all() { return { results: db.prepare(sql).all(...args) }; },
    async run() { const info = db.prepare(sql).run(...args); return { success: true, meta: { changes: info.changes || 0 } }; },
  });
  return {
    prepare(sql) { return { ...runWith(sql, []), bind: (...args) => runWith(sql, args) }; },
    async batch(stmts) {
      db.exec('BEGIN');
      try { const out = []; for (const s of stmts) out.push(await s.run()); db.exec('COMMIT'); return out; }
      catch (e) { try { db.exec('ROLLBACK'); } catch { /* 已結束 */ } throw e; }
    },
  };
}
const toBytes = async body => body instanceof Uint8Array ? body : body instanceof ArrayBuffer ? new Uint8Array(body) : new Uint8Array(await new Response(body).arrayBuffer());
function fakeR2() {
  const objects = new Map(), uploads = new Map();
  return {
    objects,
    async put(key, body, opts) { objects.set(key, { bytes: await toBytes(body), type: opts?.httpMetadata?.contentType || '' }); },
    async get(key, opts) {
      const o = objects.get(key);
      if (!o) return null;
      const bytes = opts && opts.range ? o.bytes.slice(opts.range.offset, opts.range.offset + opts.range.length) : o.bytes;
      return { size: o.bytes.byteLength, body: new ReadableStream({ start(c) { c.enqueue(bytes); c.close(); } }), writeHttpMetadata() {} };
    },
    async delete(key) { objects.delete(key); },
    async createMultipartUpload(key, opts) { const uploadId = 'up-' + crypto.randomUUID(); uploads.set(uploadId, { key, opts, parts: new Map() }); return { key, uploadId }; },
    resumeMultipartUpload(key, uploadId) {
      const rec = uploads.get(uploadId);
      return {
        async uploadPart(n, body) { rec.parts.set(n, await toBytes(body)); return { partNumber: n, etag: 'e' + n }; },
        async complete(parts) {
          const chunks = parts.map(p => rec.parts.get(p.partNumber));
          const all = new Uint8Array(chunks.reduce((n, c) => n + c.byteLength, 0));
          let o = 0; for (const c of chunks) { all.set(c, o); o += c.byteLength; }
          objects.set(key, { bytes: all, type: rec.opts?.httpMetadata?.contentType || '' }); uploads.delete(uploadId);
        },
        async abort() { uploads.delete(uploadId); },
      };
    },
  };
}
const kicks = [];
function envOf(db, files = fakeR2()) {
  return { DB: d1(db), FILES: files, MASTER_KEY, ALLOWED_ORIGINS: 'https://example.com', ADMIN_EMAILS: 'admin@example.com', GOOGLE_CLIENT_ID: 't', LINE_CHANNEL_ID: 'l', LIFF_ID: 'x',
    JOBS: { idFromName: n => n, get: n => ({ fetch: async (_u, init) => { kicks.push(JSON.parse(init.body).id); return new Response('ok'); } }) } };
}
function fresh() { const db = new DatabaseSync(':memory:'); db.exec(schema); db.exec(migration); return db; }
function req(path, { method = 'GET', token, body, raw, headers } = {}) {
  const h = new Headers(headers || {});
  if (token) h.set('authorization', 'Bearer ' + token);
  let payload; if (raw != null) payload = raw; else if (body != null) { h.set('content-type', 'application/json'); payload = JSON.stringify(body); }
  return new Request('https://api.test' + path, { method, headers: h, body: payload });
}
async function read(res) { const text = await res.text(); let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; } return { status: res.status, data }; }
function user(db, { id, name, status = 'approved', role = 'user', token }) {
  const now = Date.now();
  db.prepare('INSERT INTO users (id, name, picture, status, role, note, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, name, '', status, role, '', now, now);
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, id, now + 864e5);
}
const MP = 8 * 1024 * 1024;   // 1.28.0：片段大小要跟後端給的 partSize 一致（以前測試用 5MB 也收）
const sha = u => createHash('sha256').update(Buffer.from(u)).digest('hex');
function m4a(n) { const u = new Uint8Array(n); u.set([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20]); for (let i = 12; i < n; i++) u[i] = (i * 7) & 0xff; return u; }

async function meetingAndUpload(env, data, { token = 'owner-token', name = '現場.m4a', mime = 'audio/mp4' } = {}) {
  const m = await read(await handle(req('/meetings', { method: 'POST', token, body: { title: '原檔測試' } }), env));
  const id = m.data.id;
  const st = await read(await handle(req('/meetings/' + id + '/uploads', { method: 'POST', token, body: { kind: 'audio', name, mime, size: data.byteLength } }), env));
  return { id, up: st.data.uploadId, partSize: st.data.partSize };
}

test('版本與續傳：GET 回報已收到的片段，只補缺的；完成後核對 SHA-256', async () => {
  assert.equal(VERSION, API);
  const db = fresh(); const env = envOf(db);
  user(db, { id: 'o', name: '建立者', token: 'owner-token' });
  const data = m4a(MP + 1000);
  const { id, up, partSize } = await meetingAndUpload(env, data);
  assert.equal(partSize, 8 * 1024 * 1024);
  // 只送第 1 片（8MB，後面還有一片）
  const p1 = await read(await handle(req(`/meetings/${id}/uploads/${up}?part=1`, { method: 'PUT', token: 'owner-token', raw: data.slice(0, MP) }), env));
  assert.equal(p1.status, 200);
  const q = await read(await handle(req(`/meetings/${id}/uploads/${up}`, { token: 'owner-token' }), env));
  assert.equal(q.status, 200);
  assert.deepEqual(q.data.parts, [{ partNumber: 1, size: MP }]);
  assert.equal(q.data.received, MP);
  assert.equal(q.data.size, data.byteLength);
  // 重複送同一片（中斷後重送）不會重複計算
  await handle(req(`/meetings/${id}/uploads/${up}?part=1`, { method: 'PUT', token: 'owner-token', raw: data.slice(0, MP) }), env);
  const q2 = await read(await handle(req(`/meetings/${id}/uploads/${up}`, { token: 'owner-token' }), env));
  assert.equal(q2.data.parts.length, 1);
  await handle(req(`/meetings/${id}/uploads/${up}?part=2`, { method: 'PUT', token: 'owner-token', raw: data.slice(MP) }), env);
  const done = await read(await handle(req(`/meetings/${id}/uploads/${up}/complete`, { method: 'POST', token: 'owner-token', body: { duration: 4800, sha256: sha(data) } }), env));
  assert.equal(done.status, 201);
  assert.equal(done.data.size, data.byteLength);
  // 完成後的查詢：找不到（上傳紀錄已清掉），前台改看檔案清單
  assert.equal((await handle(req(`/meetings/${id}/uploads/${up}`, { token: 'owner-token' }), env)).status, 404);
  const ok = await read(await handle(req(`/meetings/${id}/files/${done.data.id}/verify`, { method: 'POST', token: 'owner-token' }), env));
  assert.equal(ok.status, 200);
  assert.equal(ok.data.ok, true); assert.equal(ok.data.sha256, sha(data)); assert.equal(ok.data.match, true);
  // 本機雜湊對不上：核對失敗
  db.prepare('UPDATE meeting_files SET sha256 = ? WHERE id = ?').run('0'.repeat(64), done.data.id);
  const bad = await read(await handle(req(`/meetings/${id}/files/${done.data.id}/verify`, { method: 'POST', token: 'owner-token' }), env));
  assert.equal(bad.data.ok, false); assert.equal(bad.data.match, false);
});

test('只有能編輯這場聚會的人可以核對或交給 Gemini', async () => {
  const db = fresh(); const env = envOf(db);
  user(db, { id: 'o', name: '建立者', token: 'owner-token' });
  user(db, { id: 'x', name: '路人', token: 'other-token' });
  const data = m4a(2000);
  const { id, up } = await meetingAndUpload(env, data);
  await handle(req(`/meetings/${id}/uploads/${up}?part=1`, { method: 'PUT', token: 'owner-token', raw: data }), env);
  const f = await read(await handle(req(`/meetings/${id}/uploads/${up}/complete`, { method: 'POST', token: 'owner-token', body: {} }), env));
  for (const [m, p] of [['POST', 'verify'], ['POST', 'gemini'], ['GET', 'gemini']]) {
    const r = await handle(req(`/meetings/${id}/files/${f.data.id}/${p}`, { method: m, token: 'other-token' }), env);
    assert.equal(r.status, 403, p);
  }
  const noLogin = await handle(req(`/meetings/${id}/files/${f.data.id}/gemini`, { method: 'POST' }), env);
  assert.equal(noLogin.status, 401);
});

function geminiFake({ failOnce = false } = {}) {
  const calls = []; let received = 0; let failed = false;
  const fn = async (url, init = {}) => {
    const u = String(url); const cmd = (init.headers || {})['X-Goog-Upload-Command'];
    calls.push({ url: u, cmd, offset: (init.headers || {})['X-Goog-Upload-Offset'], key: (init.headers || {})['x-goog-api-key'] });
    if (u.includes('/upload/v1beta/files')) return new Response('{}', { headers: { 'x-goog-upload-url': 'https://upload.test/u1' } });
    if (u === 'https://upload.test/u1') {
      if (cmd === 'query') return new Response('{}', { headers: { 'x-goog-upload-status': 'active', 'x-goog-upload-size-received': String(received) } });
      if (failOnce && !failed) { failed = true; return new Response('busy', { status: 503 }); }
      const bytes = new Uint8Array(await new Response(init.body).arrayBuffer());
      received += bytes.byteLength;
      if (/finalize/.test(cmd)) return new Response(JSON.stringify({ file: { name: 'files/abc123', state: 'PROCESSING' } }));
      return new Response('{}');
    }
    if (u.includes('/v1beta/files/abc123')) return new Response(JSON.stringify({ name: 'files/abc123', state: 'ACTIVE', uri: 'https://generativelanguage.googleapis.com/v1beta/files/abc123', mimeType: 'audio/mp4', expirationTime: new Date(Date.now() + 48 * 3600e3).toISOString() }));
    return new Response('?', { status: 404 });
  };
  return { fn, calls, get received() { return received; } };
}

test('交給 Gemini：後端從 R2 分段串流上傳，失敗後可接續，完成後前台取得檔案網址', async () => {
  const db = fresh(); const env = envOf(db);
  user(db, { id: 'o', name: '建立者', token: 'owner-token' });
  const data = m4a(3000);
  const { id, up } = await meetingAndUpload(env, data);
  await handle(req(`/meetings/${id}/uploads/${up}?part=1`, { method: 'PUT', token: 'owner-token', raw: data }), env);
  const f = await read(await handle(req(`/meetings/${id}/uploads/${up}/complete`, { method: 'POST', token: 'owner-token', body: { sha256: sha(data) } }), env));
  const start = await read(await handle(req(`/meetings/${id}/files/${f.data.id}/gemini`, { method: 'POST', token: 'owner-token' }), env));
  assert.equal(start.status, 200);
  assert.equal(start.data.status, 'queued');
  assert.ok(kicks.includes('g' + f.data.id), 'Durable Object 被叫醒');
  const deps = { getKey: async () => 'KEY' };
  const realFetch = globalThis.fetch;
  const g = geminiFake({ failOnce: true });
  globalThis.fetch = g.fn;
  try {
    const r1 = await runGeminiIngest(env, 'g' + f.data.id, deps);
    assert.ok(r1.retryIn > 0, '暫時錯誤要排程重試');
    let st = await read(await handle(req(`/meetings/${id}/files/${f.data.id}/gemini`, { token: 'owner-token' }), env));
    assert.equal(st.data.status, 'queued');
    const r2 = await runGeminiIngest(env, 'g' + f.data.id, deps);
    assert.deepEqual(r2, {});
    st = await read(await handle(req(`/meetings/${id}/files/${f.data.id}/gemini`, { token: 'owner-token' }), env));
    assert.equal(st.data.status, 'done');
    assert.equal(st.data.file.uri, 'https://generativelanguage.googleapis.com/v1beta/files/abc123');
    assert.equal(st.data.file.mime, 'audio/mp4');
    assert.equal(g.received, data.byteLength);
    assert.ok(g.calls.every(c => c.key === 'KEY' || !c.url.includes('generativelanguage')), '金鑰只在後端使用');
    // 已經有效：再按一次直接回傳，不重傳
    const again = await read(await handle(req(`/meetings/${id}/files/${f.data.id}/gemini`, { method: 'POST', token: 'owner-token' }), env));
    assert.equal(again.data.status, 'done');
    // 快過期：重新交一次
    db.prepare('UPDATE gemini_files SET expires_at = ? WHERE file_id = ?').run(Date.now() + 3600e3, f.data.id);
    const renew = await read(await handle(req(`/meetings/${id}/files/${f.data.id}/gemini`, { method: 'POST', token: 'owner-token' }), env));
    assert.equal(renew.data.status, 'queued');
  } finally { globalThis.fetch = realFetch; }
});

test('沒有金鑰或原檔被刪：標成失敗並說清楚', async () => {
  const db = fresh(); const env = envOf(db);
  user(db, { id: 'o', name: '建立者', token: 'owner-token' });
  const data = m4a(1000);
  const { id, up } = await meetingAndUpload(env, data);
  await handle(req(`/meetings/${id}/uploads/${up}?part=1`, { method: 'PUT', token: 'owner-token', raw: data }), env);
  const f = await read(await handle(req(`/meetings/${id}/uploads/${up}/complete`, { method: 'POST', token: 'owner-token', body: {} }), env));
  await handle(req(`/meetings/${id}/files/${f.data.id}/gemini`, { method: 'POST', token: 'owner-token' }), env);
  await runGeminiIngest(env, 'g' + f.data.id, { getKey: async () => '' });
  const st = await read(await handle(req(`/meetings/${id}/files/${f.data.id}/gemini`, { token: 'owner-token' }), env));
  assert.equal(st.data.status, 'error');
  assert.match(st.data.error, /Gemini 金鑰/);
});

test('geminiMime 與 hashStream', async () => {
  assert.equal(geminiMime('audio/x-m4a', 'a.m4a'), 'audio/mp4');
  assert.equal(geminiMime('', 'a.mp3'), 'audio/mpeg');
  assert.equal(geminiMime('audio/webm'), 'video/webm');
  assert.equal(geminiMime('audio/flac'), 'audio/flac');
  assert.ok(INGEST_CHUNK >= 8 * 1024 * 1024);
  const u = m4a(200000);
  const stream = new ReadableStream({ start(c) { for (let i = 0; i < u.length; i += 50000) c.enqueue(u.slice(i, i + 50000)); c.close(); } });
  assert.equal(await hashStream(stream), sha(u));
});
