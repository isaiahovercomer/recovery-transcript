import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import worker, { handle } from '../src/index.js';
import { pendingNoticeText, sendPendingNotice, ADMIN_URL, assertWebhook } from '../src/notify.js';
import { acceptBytes, sniffKind, validatePartSizes } from '../src/meetings.js';

const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../migrations/0002_meetings.sql', import.meta.url), 'utf8');
const migration3 = readFileSync(new URL('../migrations/0003_public_pages.sql', import.meta.url), 'utf8');
const migration7 = readFileSync(new URL('../migrations/0007_meeting_work.sql', import.meta.url), 'utf8');
const MASTER_KEY = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');

function d1(db) {
  const runWith = (sql, args) => ({
    sql, args,
    async first() {
      const row = db.prepare(sql).get(...args);
      return row || null;
    },
    async all() { return { results: db.prepare(sql).all(...args) }; },
    async run() {
      const info = db.prepare(sql).run(...args);
      return { success: true, meta: { changes: info.changes || 0 } };
    },
  });
  return {
    prepare(sql) {
      return { ...runWith(sql, []), bind: (...args) => runWith(sql, args) };
    },
    async batch(stmts) {
      db.exec('BEGIN');
      try {
        const out = [];
        for (const s of stmts) out.push(/^\s*(select|with)\b/i.test(s.sql || '') ? await s.all() : await s.run());
        db.exec('COMMIT');
        return out;
      } catch (e) {
        try { db.exec('ROLLBACK'); } catch { /* 已經結束 */ }
        throw e;
      }
    },
  };
}
async function toBytes(body) {
  if (body instanceof Uint8Array) return body;
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  if (body && typeof body.arrayBuffer === 'function') return new Uint8Array(await body.arrayBuffer());
  return new Uint8Array(await new Response(body).arrayBuffer());
}
function fakeR2() {
  const objects = new Map();
  const uploads = new Map();
  return {
    objects,
    async put(key, body, opts) { objects.set(key, { bytes: await toBytes(body), type: opts?.httpMetadata?.contentType || '' }); },
    async get(key) {
      const o = objects.get(key);
      if (!o) return null;
      return {
        body: new ReadableStream({ start(c) { c.enqueue(o.bytes); c.close(); } }),
        writeHttpMetadata(h) { if (o.type) h.set('content-type', o.type); },
      };
    },
    async delete(key) { objects.delete(key); },
    async createMultipartUpload(key, opts) {
      const uploadId = 'up-' + crypto.randomUUID();
      uploads.set(uploadId, { key, opts, parts: new Map() });
      return { key, uploadId };
    },
    resumeMultipartUpload(key, uploadId) {
      const rec = uploads.get(uploadId);
      return {
        async uploadPart(n, body) {
          const bytes = await toBytes(body);
          rec.parts.set(n, bytes);
          return { partNumber: n, etag: 'etag-' + n };
        },
        async complete(parts) {
          const chunks = parts.map(p => rec.parts.get(p.partNumber));
          const size = chunks.reduce((n, c) => n + c.byteLength, 0);
          const all = new Uint8Array(size);
          let o = 0;
          for (const c of chunks) { all.set(c, o); o += c.byteLength; }
          objects.set(key, { bytes: all, type: rec.opts?.httpMetadata?.contentType || '' });
          uploads.delete(uploadId);
        },
        async abort() { uploads.delete(uploadId); },
      };
    },
  };
}
function envOf(db, files = fakeR2()) {
  return {
    DB: d1(db), FILES: files, MASTER_KEY,
    ALLOWED_ORIGINS: 'https://example.com',
    ADMIN_EMAILS: 'admin@example.com',
    GOOGLE_CLIENT_ID: 'test-client',
    LINE_CHANNEL_ID: 'line-channel',
    LIFF_ID: 'liff',
  };
}
function fresh() {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  db.exec(migration);
  db.exec(migration);
  return db;
}
function req(path, { method = 'GET', token, body, headers, raw } = {}) {
  const h = new Headers(headers || {});
  if (token) h.set('authorization', 'Bearer ' + token);
  let payload;
  if (raw != null) payload = raw;
  else if (body != null) { h.set('content-type', 'application/json'); payload = JSON.stringify(body); }
  return new Request('https://api.test' + path, { method, headers: h, body: payload });
}
async function read(res) {
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data, text, headers: res.headers };
}
function user(db, { id, name, status, role, token }) {
  const now = Date.now();
  db.prepare('INSERT INTO users (id, name, picture, status, role, note, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, name, '', status, role, '', now, now);
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, id, now + 864e5);
}
const PNG = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0, 0, 0, 0, 0]);

test('遷移可以重複執行', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(migration);
  db.exec(migration);
  db.exec(migration3);
  db.exec(migration3);
  db.exec(migration7);
  db.exec(migration7);
  db.exec(schema);
  const names = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'meeting%' OR name = 'public_pages'").all().map(r => r.name).sort();
  assert.deepEqual(names, ['meeting_files', 'meeting_uploads', 'meeting_work', 'meetings', 'public_pages']);
});

test('檔案類型判斷', () => {
  assert.equal(sniffKind(PNG), 'png');
  assert.equal(acceptBytes('photo', 'png'), true);
  assert.equal(acceptBytes('audio', 'png'), false);
  assert.equal(sniffKind(new TextEncoder().encode('<!doctype html><script>alert(1)</script>')), 'reject');
  assert.equal(acceptBytes('audio', 'reject'), false);
  assert.throws(() => validatePartSizes([{ partNumber: 1, size: 100 }, { partNumber: 2, size: 100 }]), /片段太小/);
  assert.equal(validatePartSizes([{ partNumber: 1, size: 10 }]).length, 1);
});

test('待核准通知文案', () => {
  const text = pendingNoticeText({ name: '王小明', email: 'wang@example.com', provider: 'google', at: Date.parse('2026-11-26T12:00:00Z') });
  assert.match(text, /名稱：王小明/);
  assert.match(text, /Email：wang@example.com/);
  assert.match(text, /登入方式：Google/);
  assert.match(text, /台北時間/);
  assert.ok(text.includes(ADMIN_URL));
  assert.match(pendingNoticeText({ provider: 'line' }), /登入方式：LINE/);
  assert.throws(() => assertWebhook('http://127.0.0.1/hook'), /https/);
  assert.throws(() => assertWebhook('https://169.254.169.254/'), /https/);
});

test('公開協作權限、上傳與後台管理', async () => {
  const db = fresh();
  const files = fakeR2();
  const env = envOf(db, files);
  user(db, { id: 'ownerownerownerowner', name: '建立者', status: 'approved', role: 'user', token: 'owner-token' });
  user(db, { id: 'peerpeerpeerpeerpeer', name: '同伴', status: 'approved', role: 'user', token: 'peer-token' });
  user(db, { id: 'pendpendpendpendpend', name: '待核准', status: 'pending', role: 'user', token: 'pend-token' });
  user(db, { id: 'adminadminadminadmin', name: '管理者', status: 'approved', role: 'admin', token: 'admin-token' });

  assert.equal((await read(await handle(req('/meetings'), env))).status, 401);
  assert.equal((await read(await handle(req('/meetings', { method: 'POST', token: 'pend-token', body: { title: '不行', public: true } }), env))).status, 403);
  assert.equal((await read(await handle(req('/admin/meetings', { token: 'peer-token' }), env))).status, 403);

  const created = await read(await handle(req('/meetings', {
    method: 'POST', token: 'owner-token',
    body: { title: '週三禱告', note: '備註', date: '2026-11-26', type: 'message', public: false },
  }), env));
  assert.equal(created.status, 201);
  const id = created.data.id;
  assert.equal(created.data.public, false);
  assert.equal(created.data.mine, true);

  const hidden = await read(await handle(req('/meetings/' + id, { token: 'peer-token' }), env));
  assert.equal(hidden.status, 403);
  const pubList = await read(await handle(req('/meetings/public', { token: 'peer-token' }), env));
  assert.equal(pubList.data.meetings.length, 0);

  const opened = await read(await handle(req('/meetings/' + id, {
    method: 'PATCH', token: 'owner-token', body: { public: true },
  }), env));
  assert.equal(opened.data.public, true);

  const deniedVis = await read(await handle(req('/meetings/' + id, {
    method: 'PATCH', token: 'peer-token', body: { public: false },
  }), env));
  assert.equal(deniedVis.status, 403);
  const deniedDel = await read(await handle(req('/meetings/' + id, { method: 'DELETE', token: 'peer-token' }), env));
  assert.equal(deniedDel.status, 403);

  const edited = await read(await handle(req('/meetings/' + id, {
    method: 'PATCH', token: 'peer-token', body: { title: '週三禱告 100%_共同', content: '一起記的筆記' },
  }), env));
  assert.equal(edited.status, 200);
  assert.equal(edited.data.title, '週三禱告 100%_共同');
  assert.equal(edited.data.content, '一起記的筆記');
  assert.equal(edited.data.public, true);

  const bad = await read(await handle(req('/meetings/' + id + '/files', {
    method: 'POST', token: 'peer-token', raw: new TextEncoder().encode('<!doctype html><script>alert(1)</script>'),
    headers: { 'content-type': 'audio/mpeg', 'x-file-kind': 'audio', 'x-file-name': encodeURIComponent('壞檔.mp3') },
  }), env));
  assert.equal(bad.status, 400);

  const photo = await read(await handle(req('/meetings/' + id + '/files', {
    method: 'POST', token: 'peer-token', raw: PNG,
    headers: { 'content-type': 'image/png', 'x-file-kind': 'photo', 'x-file-name': encodeURIComponent('板書.png') },
  }), env));
  assert.equal(photo.status, 201);
  assert.equal(photo.data.uploaderName, '同伴');
  assert.equal(photo.data.name, '板書.png');

  const audio = new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4]);
  const audioSha = createHash('sha256').update(Buffer.from(audio)).digest('hex');
  const started = await read(await handle(req('/meetings/' + id + '/uploads', {
    method: 'POST', token: 'owner-token', body: { kind: 'audio', name: '第一段.mp3', mime: 'audio/mpeg', size: audio.byteLength },
  }), env));
  assert.equal(started.status, 201);
  const part = await read(await handle(req('/meetings/' + id + '/uploads/' + started.data.uploadId + '?part=1', {
    method: 'PUT', token: 'owner-token', raw: audio,
  }), env));
  assert.equal(part.status, 200);
  const done = await read(await handle(req('/meetings/' + id + '/uploads/' + started.data.uploadId + '/complete', {
    method: 'POST', token: 'owner-token', body: { duration: 3725.44, sha256: audioSha, origSize: 41 * 1024 * 1024 },
  }), env));
  assert.equal(done.status, 201);
  assert.equal(done.data.uploaderName, '建立者');
  assert.equal(done.data.duration, 3725.4);
  assert.equal(done.data.sha256, audioSha);
  assert.equal(done.data.origSize, 41 * 1024 * 1024);
  assert.equal(done.data.size, audio.byteLength);

  const single = await read(await handle(req('/meetings/' + id + '/files?duration=61.27&origSize=8888', {
    method: 'POST', token: 'owner-token', raw: audio,
    headers: { 'content-type': 'audio/mpeg', 'x-file-kind': 'audio', 'x-file-name': encodeURIComponent('短的.mp3') },
  }), env));
  assert.equal(single.status, 201);
  assert.equal(single.data.duration, 61.3);
  assert.equal(single.data.sha256, audioSha);
  assert.equal(single.data.origSize, 8888);
  assert.equal(single.data.size, audio.byteLength);
  const goneSingle = await handle(req('/meetings/' + id + '/files/' + single.data.id, { method: 'DELETE', token: 'owner-token' }), env);
  assert.equal(goneSingle.status, 200);

  const detail = await read(await handle(req('/meetings/' + id, { token: 'peer-token' }), env));
  assert.equal(detail.data.audioCount, 1);
  assert.equal(detail.data.files.find(f => f.name === '第一段.mp3').duration, 3725.4);
  assert.equal(detail.data.files.find(f => f.kind === 'photo').duration, null);
  assert.equal(detail.data.photoCount, 1);
  const fileRes = await handle(req('/meetings/' + id + '/files/' + photo.data.id, { token: 'peer-token' }), env);
  assert.equal(fileRes.status, 200);
  assert.equal(fileRes.headers.get('x-content-type-options'), 'nosniff');
  const bytes = new Uint8Array(await fileRes.arrayBuffer());
  assert.equal(bytes[0], 0x89);
  assert.match(fileRes.headers.get('content-disposition'), /filename\*=UTF-8''/);

  const listed = await read(await handle(req('/meetings/public', { token: 'peer-token' }), env));
  assert.equal(listed.data.meetings.length, 1);
  assert.equal(listed.data.meetings[0].title, '週三禱告 100%_共同');

  const found = await read(await handle(req('/admin/meetings?q=' + encodeURIComponent('100%') + '&pub=1', { token: 'admin-token' }), env));
  assert.equal(found.data.meetings.length, 1);
  assert.equal(found.data.meetings[0].ownerName, '建立者');
  const adminDetail = await read(await handle(req('/admin/meetings/' + id, { token: 'admin-token' }), env));
  assert.equal(adminDetail.data.files.length, 2);

  const toggled = await read(await handle(req('/admin/meetings/visibility', {
    method: 'POST', token: 'admin-token', body: { ids: [id], public: false },
  }), env));
  assert.equal(toggled.data.meetings[0].public, false);
  assert.equal((await read(await handle(req('/meetings/' + id, { token: 'peer-token' }), env))).status, 403);

  await handle(req('/admin/meetings/visibility', { method: 'POST', token: 'admin-token', body: { ids: [id], public: true } }), env);
  const removed = await read(await handle(req('/admin/meetings/files/delete', {
    method: 'POST', token: 'admin-token', body: { meetingId: id, fileIds: [photo.data.id] },
  }), env));
  assert.equal(removed.data.photoCount, 0);
  assert.equal(files.objects.has('m/' + id + '/' + photo.data.id), false);

  const gone = await read(await handle(req('/admin/meetings/delete', {
    method: 'POST', token: 'admin-token', body: { ids: [id] },
  }), env));
  assert.equal(gone.data.meetings.length, 0);
  assert.equal(files.objects.size, 0);
  assert.equal((await read(await handle(req('/meetings/' + id, { token: 'owner-token' }), env))).status, 404);
});

test('審核通知：加密、不擋登入、不重複寄', async () => {
  const db = fresh();
  const env = envOf(db);
  user(db, { id: 'adminadminadminadmin', name: '管理者', status: 'approved', role: 'admin', token: 'admin-token' });
  const lineToken = 'LINESECRETTOKEN1234567890abcd';
  const saved = await read(await handle(req('/admin/notify', {
    method: 'POST', token: 'admin-token',
    body: {
      lineToken, lineUserId: 'Uadmin',
      resendKey: 're_test_secret_key_9999', from: '通知 <notify@example.com>', to: 'admin@example.com',
      webhookUrl: 'https://hooks.example.com/pending', webhookSecret: 'hook-secret-xyz',
    },
  }), env));
  assert.equal(saved.status, 200);
  const packed = JSON.stringify(saved.data);
  assert.equal(packed.includes(lineToken), false);
  assert.equal(packed.includes('re_test_secret_key_9999'), false);
  assert.equal(packed.includes('hook-secret-xyz'), false);
  assert.equal(saved.data.notify.lineToken, '••••abcd');
  assert.equal(saved.data.notify.lineUserId, 'Uadmin');

  const blocked = await read(await handle(req('/admin/notify', {
    method: 'POST', token: 'admin-token', body: { webhookUrl: 'http://127.0.0.1/hook' },
  }), env));
  assert.equal(blocked.status, 400);

  const calls = [];
  const orig = global.fetch;
  global.fetch = async (url, opts) => {
    const u = String(url);
    if (u.includes('oauth2.googleapis.com/tokeninfo')) {
      const sub = new URL(u).searchParams.get('id_token');
      const email = sub === 'admin-login' ? 'admin@example.com' : 'new@example.com';
      return new Response(JSON.stringify({ aud: 'test-client', sub, email, email_verified: 'true', name: sub === 'admin-login' ? '管理者' : '新朋友' }), { status: 200 });
    }
    if (u.includes('api.line.me') || u.includes('api.resend.com') || u.includes('hooks.example.com')) {
      await new Promise(r => setTimeout(r, 800));
      calls.push({ url: u, body: opts.body, auth: opts.headers.authorization || opts.headers.Authorization || '' });
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return orig(url, opts);
  };
  try {
    const jobs = [];
    const ctx = { waitUntil(p) { jobs.push(p); } };
    const pending = handle(req('/auth/login', { method: 'POST', body: { provider: 'google', token: 'new-user' } }), env, ctx);
    const res = await Promise.race([
      pending,
      new Promise((_, rej) => setTimeout(() => rej(new Error('登入被通知擋住')), 400)),
    ]);
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.me.status, 'pending');
    await Promise.all(jobs);
    assert.equal(calls.length, 3);
    const line = calls.find(c => c.url.includes('api.line.me'));
    const mail = calls.find(c => c.url.includes('api.resend.com'));
    const hook = calls.find(c => c.url.includes('hooks.example.com'));
    assert.match(line.body, /新朋友/);
    assert.match(line.body, /登入方式：Google/);
    assert.match(line.body, /admin\.html/);
    assert.equal(line.auth, 'Bearer ' + lineToken);
    assert.match(mail.body, /admin@example.com/);
    const hookBody = JSON.parse(hook.body);
    assert.equal(hookBody.type, 'pending_user');
    assert.equal(hookBody.applicant.email, 'new@example.com');
    assert.equal(hook.auth, 'Bearer hook-secret-xyz');

    calls.length = 0;
    const again = [];
    await handle(req('/auth/login', { method: 'POST', body: { provider: 'google', token: 'new-user' } }), env, { waitUntil(p) { again.push(p); } });
    await Promise.all(again);
    assert.equal(calls.length, 0);

    const adminJobs = [];
    const adminRes = await handle(req('/auth/login', { method: 'POST', body: { provider: 'google', token: 'admin-login' } }), env, { waitUntil(p) { adminJobs.push(p); } });
    assert.equal((await adminRes.json()).me.role, 'admin');
    await Promise.all(adminJobs);
    assert.equal(calls.length, 0);

    const direct = await sendPendingNotice(env, { uid: body.me.id, name: '新朋友', email: 'new@example.com', provider: 'google', at: Date.now() });
    assert.equal(direct.skipped, true);

    const tested = await read(await handle(req('/admin/notify-test', { method: 'POST', token: 'admin-token', body: {} }), env));
    assert.equal(tested.status, 200);
    assert.equal(tested.data.results.length, 3);
  } finally {
    global.fetch = orig;
  }
});

test('免登入公開頁只露出已發佈內容', async () => {
  const db = fresh();
  const files = fakeR2();
  const env = envOf(db, files);
  user(db, { id: 'ownerownerownerowner', name: '建立者', status: 'approved', role: 'user', token: 'owner-token' });
  user(db, { id: 'peerpeerpeerpeerpeer', name: '同伴', status: 'approved', role: 'user', token: 'peer-token' });
  user(db, { id: 'adminadminadminadmin', name: '管理者', status: 'approved', role: 'admin', token: 'admin-token' });
  db.prepare('INSERT INTO identities (provider, sub, user_id, email, name, picture, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run('google', 'owner-sub', 'ownerownerownerowner', 'owner@example.com', '建立者', '', Date.now());

  const created = await read(await handle(req('/meetings', {
    method: 'POST', token: 'owner-token',
    body: { title: '私密草稿', note: '只有自己', date: '2026-11-20', type: 'message', public: false, content: '草稿正文' },
  }), env));
  const id = created.data.id;
  const empty = await read(await handle(req('/public/pages'), env));
  assert.equal(empty.status, 200);
  assert.equal(empty.data.pages.length, 0);
  assert.equal((await read(await handle(req('/public/pages/' + id), env))).status, 404);
  assert.equal((await read(await handle(req('/meetings/' + id + '/page', { method: 'PUT', body: { title: '不行', blocks: [{ k: 'p', runs: [{ t: '不該公開' }] }] } }), env))).status, 401);
  assert.equal((await read(await handle(req('/meetings/' + id + '/page', {
    method: 'PUT', token: 'peer-token', body: { title: '不行', blocks: [{ k: 'p', runs: [{ t: '不該公開' }] }] },
  }), env))).status, 403);

  const photo = await read(await handle(req('/meetings/' + id + '/files', {
    method: 'POST', token: 'owner-token', raw: PNG,
    headers: { 'content-type': 'image/png', 'x-file-kind': 'photo', 'x-file-name': encodeURIComponent('現場.png') },
  }), env));
  const blocks = [
    { k: 'doctitle', runs: [{ t: '週三信息' }] },
    { k: 'p', runs: [{ t: '我們是藉著那靈而活。', color: 'red;}</style><script>' }] },
    { k: 'point', level: 1, label: '壹', runs: [{ t: '生命' }] },
  ];
  const published = await read(await handle(req('/meetings/' + id + '/page', {
    method: 'PUT', token: 'owner-token',
    body: { title: '週三信息', date: '2026-11-20', kind: 'transcript', blocks, showPhotos: true },
  }), env));
  assert.equal(published.status, 200);
  assert.equal(published.data.published, true);

  const list = await read(await handle(req('/public/pages?kind=transcript&q=' + encodeURIComponent('那靈')), env));
  assert.equal(list.data.pages.length, 1);
  assert.equal(list.data.pages[0].title, '週三信息');
  const detail = await read(await handle(req('/public/pages/' + id), env));
  const packed = JSON.stringify(detail.data);
  assert.equal(detail.status, 200);
  assert.match(packed, /藉著那靈而活/);
  assert.equal(packed.includes('owner@example.com'), false);
  assert.equal(packed.includes('owner-token'), false);
  assert.equal(packed.includes('只有自己'), false);
  assert.equal(packed.includes('草稿正文'), false);
  assert.equal(packed.includes('<script>'), false);
  assert.equal(packed.includes('uploader'), false);
  assert.equal(detail.data.photos.length, 1);
  assert.equal(detail.data.photos[0].name, '現場.png');
  const img = await handle(req('/public/pages/' + id + '/photos/' + photo.data.id), env);
  assert.equal(img.status, 200);
  assert.match(img.headers.get('content-type'), /image\/png/);
  assert.equal((await read(await handle(req('/public/pages?kind=minutes'), env))).data.pages.length, 0);

  const down = await read(await handle(req('/meetings/' + id + '/page', { method: 'DELETE', token: 'owner-token' }), env));
  assert.equal(down.data.published, false);
  assert.equal((await read(await handle(req('/public/pages/' + id), env))).status, 404);
  assert.equal((await read(await handle(req('/public/pages'), env))).data.pages.length, 0);
  assert.equal((await read(await handle(req('/public/pages/' + id + '/photos/' + photo.data.id), env))).status, 404);

  const again = await read(await handle(req('/admin/meetings/page', {
    method: 'POST', token: 'admin-token', body: { ids: [id], published: true },
  }), env));
  assert.equal(again.status, 200);
  assert.equal((await read(await handle(req('/public/pages/' + id), env))).status, 200);
  const hidden = await read(await handle(req('/admin/meetings?web=1', { token: 'admin-token' }), env));
  assert.equal(hidden.data.meetings[0].webPublished, true);
  await handle(req('/admin/meetings/delete', { method: 'POST', token: 'admin-token', body: { ids: [id] } }), env);
  assert.equal((await read(await handle(req('/public/pages/' + id), env))).status, 404);
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM public_pages').get().c, 0);
});

test('畫面文案使用公開協作，且沒有十字架符號', () => {
  const files = ['../../js/collab.js', '../../js/app.js', '../../js/admin.js', '../../js/public.js', '../../js/publish.js', '../../js/source.js', '../../js/page.js', '../../page.html', '../../admin.html', '../../index.html', '../../css/app.css'];
  const text = files.map(f => readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n');
  assert.match(text, /公開協作/);
  assert.equal(text.includes('借著'), false);
  assert.equal(text.includes('借着'), false);
  assert.equal(/[✝✞✟†⛪]/.test(text), false);
});

test('徽章 SVG 與原始碼沒有獨立十字架線條或十字架符號', () => {
  const root = new URL('../../', import.meta.url);
  const svgFiles = ['icons/emblem.svg', 'icons/favicon.svg'];
  const more = ['index.html', 'admin.html', 'page.html', 'css/app.css', 'js/app.js', 'js/ui.js'];
  const text = [...svgFiles, ...more].map(f => readFileSync(new URL(f, root), 'utf8')).join('\n');
  assert.equal(/[✝✞✟†⛪]/.test(text), false);
  assert.doesNotMatch(text, /star of light/);
  // 舊徽章書本上方的四角星／十字架路徑不得再出現
  assert.doesNotMatch(text, /L330 196 L376 206 L330 216 L320 262/);
  const emblem = readFileSync(new URL('icons/emblem.svg', root), 'utf8');
  assert.match(emblem, /open book/);
  assert.match(emblem, /waveform/);
});

test('Gemini 串流轉送：原樣回傳、背景記用量；session 自動延長', async () => {
  const db = fresh(); const env = envOf(db);
  user(db, { id: 'u9', name: 'A', status: 'approved', role: 'user', token: 'tok9' });
  const { setSetting, encrypt } = await import('../src/secrets.js');
  await setSetting(env, 'key:gemini', await encrypt(env, 'AIzaTEST'));
  const sse = 'data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: '好' }] } }] }) + '\n\n' +
    'data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: '的' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 3 } }) + '\n\n';
  const real = globalThis.fetch;
  globalThis.fetch = async u => { assert.match(String(u), /streamGenerateContent\?alt=sse/); return new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } }); };
  const waits = [];
  const res = await handle(req('/gemini/v1beta/models/gemini-4-neon:streamGenerateContent?alt=sse', { method: 'POST', token: 'tok9', body: { contents: [] } }), env, { waitUntil: p => waits.push(p) });
  assert.equal(await res.text(), sse);
  await Promise.all(waits);
  globalThis.fetch = real;
  const row = db.prepare("SELECT in_tokens, out_tokens FROM usage WHERE user_id = 'u9'").get();
  assert.equal(row.in_tokens, 7); assert.equal(row.out_tokens, 3);
  const s = db.prepare("SELECT expires_at FROM sessions WHERE token = 'tok9'").get();
  assert.ok(s.expires_at > Date.now() + 59 * 864e5, '有使用就延長到 60 天');
});

import { adminUrl } from '../src/notify.js';
import { appUrl, APP_URL } from '../src/pipeline.js';
import { readFileSync as _rf } from 'node:fs';

test('通知與開啟連結可用環境變數改成 Pages 網址，未設時仍用 github.io 預設', () => {
  assert.equal(adminUrl({}), ADMIN_URL);
  assert.equal(adminUrl({ ADMIN_URL: 'https://recovery-transcript.pages.dev/admin.html' }), 'https://recovery-transcript.pages.dev/admin.html');
  assert.equal(appUrl({}), APP_URL);
  assert.equal(appUrl({ APP_URL: 'https://recovery-transcript.pages.dev' }), 'https://recovery-transcript.pages.dev/');
  const text = pendingNoticeText({ name: '甲', adminUrl: 'https://recovery-transcript.pages.dev/admin.html' });
  assert.match(text, /https:\/\/recovery-transcript\.pages\.dev\/admin\.html/);
});

test('CORS 允許清單同時包含 github.io 與 pages.dev', () => {
  const toml = _rf(new URL('../wrangler.toml', import.meta.url), 'utf8');
  assert.match(toml, /ALLOWED_ORIGINS = "https:\/\/isaiahovercomer\.github\.io,https:\/\/recovery-transcript\.pages\.dev"/);
  assert.match(toml, /APP_URL = "https:\/\/recovery-transcript\.pages\.dev\/"/);
  assert.match(toml, /ADMIN_URL = "https:\/\/recovery-transcript\.pages\.dev\/admin\.html"/);
});

test('發自 pages.dev 的請求會拿到對應的 CORS 標頭，github.io 仍可用', async () => {
  const env = envOf(fresh());
  env.ALLOWED_ORIGINS = 'https://isaiahovercomer.github.io,https://recovery-transcript.pages.dev';
  const a = await worker.fetch(req('/health', { headers: { Origin: 'https://recovery-transcript.pages.dev' } }), env);
  assert.equal(a.headers.get('Access-Control-Allow-Origin'), 'https://recovery-transcript.pages.dev');
  const b = await worker.fetch(req('/health', { headers: { Origin: 'https://isaiahovercomer.github.io' } }), env);
  assert.equal(b.headers.get('Access-Control-Allow-Origin'), 'https://isaiahovercomer.github.io');
  const c = await worker.fetch(req('/health', { headers: { Origin: 'https://evil.example' } }), env);
  assert.equal(c.headers.get('Access-Control-Allow-Origin'), 'https://isaiahovercomer.github.io');
});

test('CORS 預檢允許 PATCH，pages.dev 來源可同步綱要與逐字稿', async () => {
  const env = envOf(fresh());
  env.ALLOWED_ORIGINS = 'https://isaiahovercomer.github.io,https://recovery-transcript.pages.dev';
  const pre = await worker.fetch(req('/meetings/x/work', {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://recovery-transcript.pages.dev',
      'Access-Control-Request-Method': 'PATCH',
      'Access-Control-Request-Headers': 'authorization,content-type',
    },
  }), env);
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('Access-Control-Allow-Origin'), 'https://recovery-transcript.pages.dev');
  const methods = pre.headers.get('Access-Control-Allow-Methods') || '';
  assert.match(methods, /PATCH/);
  assert.match(methods, /POST/);
});

test('OpenAI 語音辨識轉送：沒設金鑰回清楚錯誤；有金鑰才轉送並記用量；金鑰無效不被當成登入失效', async () => {
  const db = fresh(); const env = envOf(db);
  user(db, { id: 'uo', name: 'O', status: 'approved', role: 'user', token: 'tok-o' });
  const mk = () => req('/openai/audio/transcriptions', { method: 'POST', token: 'tok-o', raw: 'x', headers: { 'content-type': 'multipart/form-data; boundary=b' } });
  // 沒有登入：401（路由存在，不是 404）
  assert.equal((await handle(req('/openai/models'), env)).status, 401);
  // 沒設金鑰
  let res = await handle(mk(), env);
  assert.equal(res.status, 503);
  assert.match((await res.json()).error.message, /還沒有設定 OpenAI 金鑰/);
  const { setSetting, encrypt } = await import('../src/secrets.js');
  await setSetting(env, 'key:openai', await encrypt(env, 'sk-TEST'));
  const real = globalThis.fetch;
  try {
    let seen;
    globalThis.fetch = async (u, init) => { seen = { u: String(u), auth: init.headers.get('Authorization') }; return new Response(JSON.stringify({ text: '你好', usage: { input_tokens: 1000, output_tokens: 100 } }), { status: 200, headers: { 'content-type': 'application/json' } }); };
    res = await handle(mk(), env);
    assert.equal(res.status, 200);
    assert.equal(seen.u, 'https://api.openai.com/v1/audio/transcriptions');
    assert.equal(seen.auth, 'Bearer sk-TEST');
    assert.equal((await res.json()).text, '你好');
    const row = db.prepare("SELECT provider, model, in_tokens, out_tokens, cost FROM usage WHERE user_id = 'uo'").get();
    assert.equal(row.provider, 'openai'); assert.equal(row.model, 'gpt-4o-transcribe');
    assert.equal(row.in_tokens, 1000); assert.ok(row.cost > 0);
    // 不允許的路徑
    assert.equal((await handle(req('/openai/files', { method: 'POST', token: 'tok-o', raw: 'x' }), env)).status, 400);
    // OpenAI 回 401（金鑰無效）：轉成 502，前台不會誤以為自己登入失效
    globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'bad key' } }), { status: 401, headers: { 'content-type': 'application/json' } });
    res = await handle(mk(), env);
    assert.equal(res.status, 502);
    assert.match((await res.json()).error.message, /金鑰無效/);
    // 額度不足（429）原樣轉出，讓前台顯示清楚說明
    globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'You exceeded your current quota', code: 'insufficient_quota' } }), { status: 429, headers: { 'content-type': 'application/json' } });
    res = await handle(mk(), env);
    assert.equal(res.status, 429);
    assert.equal((await res.json()).error.code, 'insufficient_quota');
  } finally { globalThis.fetch = real; }
});

test('OpenAI 語音辨識（1.17.0）：真的 multipart 進來，後端改用 gpt-transcribe 組請求，用量記「秒數」；後台存的舊模型名稱不影響', async () => {
  const db = fresh(); const env = envOf(db);
  user(db, { id: 'uo', name: 'O', status: 'approved', role: 'user', token: 'tok-o' });
  user(db, { id: 'ua', name: 'A', status: 'approved', role: 'admin', token: 'tok-a' });
  const { setSetting, encrypt } = await import('../src/secrets.js');
  await setSetting(env, 'key:openai', await encrypt(env, 'sk-TEST'));
  await handle(req('/admin/config', { method: 'POST', token: 'tok-a', body: { engine: 'openai', openaiModel: 'gpt-4o-transcribe' } }), env);   // 線上原本存的就是這個
  // 0.30.21 以前的前台送的欄位
  const fd = new FormData();
  fd.append('file', new Blob([new Uint8Array(1350000)], { type: 'audio/ogg' }), '主日-1.ogg');
  fd.append('model', 'gpt-4o-transcribe'); fd.append('response_format', 'json'); fd.append('temperature', '0'); fd.append('language', 'zh');
  fd.append('prompt', '繁體中文。召會聚會逐字稿。專有名詞：召會、七會所。');
  const pack = new Response(fd); const ct = pack.headers.get('content-type'); const raw = await pack.arrayBuffer();
  const real = globalThis.fetch;
  try {
    let got;
    globalThis.fetch = async (u, init) => { const f = init.body; got = { u: String(u), model: f.get('model'), kw: f.getAll('keywords[]'), langs: f.getAll('languages[]'), language: f.get('language'), fmt: f.get('response_format'), prompt: f.get('prompt') };
      return new Response(JSON.stringify({ text: '主耶穌', languages: [{ code: 'zh' }] }), { status: 200, headers: { 'content-type': 'application/json' } }); };
    const res = await handle(req('/openai/audio/transcriptions?sec=540', { method: 'POST', token: 'tok-o', raw, headers: { 'content-type': ct } }), env);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).text, '主耶穌');
    assert.deepEqual(got, { u: 'https://api.openai.com/v1/audio/transcriptions', model: 'gpt-transcribe', kw: ['召會', '七會所'], langs: ['zh-tw'], language: null, fmt: null, prompt: '繁體中文。召會聚會逐字稿。' });
    const row = db.prepare("SELECT provider, model, kind, in_tokens, out_tokens, cost FROM usage WHERE user_id = 'uo'").get();
    assert.deepEqual({ ...row, cost: Math.round(row.cost * 1e6) / 1e6 }, { provider: 'openai', model: 'gpt-transcribe', kind: 'transcribe', in_tokens: 540, out_tokens: 0, cost: 0.0405 });   // 9 分鐘 × 每分鐘 0.0045 美元
  } finally { globalThis.fetch = real; }
});

test('管理後台：OpenAI 金鑰與辨識引擎設定；金鑰不會出現在一般使用者的設定裏', async () => {
  const db = fresh(); const env = envOf(db);
  user(db, { id: 'ua', name: 'A', status: 'approved', role: 'admin', token: 'tok-a' });
  user(db, { id: 'uu', name: 'U', status: 'approved', role: 'user', token: 'tok-u' });
  let res = await handle(req('/admin/keys', { method: 'POST', token: 'tok-a', body: { openai: 'sk-SECRET1234' } }), env);
  assert.equal(res.status, 200);
  const st = await res.json();
  assert.equal(st.keys.openai, '••••1234');
  res = await handle(req('/admin/config', { method: 'POST', token: 'tok-a', body: { engine: 'openai', openaiModel: 'gpt-4o-mini-transcribe' } }), env);
  const st2 = await res.json();
  assert.equal(st2.config.engine, 'openai'); assert.equal(st2.config.openaiModel, 'gpt-4o-mini-transcribe');
  // 不合法的模型名稱、引擎會被改回預設
  res = await handle(req('/admin/config', { method: 'POST', token: 'tok-a', body: { engine: 'nope', openaiModel: 'bad model!' } }), env);
  const st3 = await res.json();
  assert.equal(st3.config.engine, 'scribe'); assert.equal(st3.config.openaiModel, 'gpt-transcribe');   // 1.32.0：不合法的引擎改回預設 scribe
  // 測試金鑰
  const real = globalThis.fetch;
  try {
    globalThis.fetch = async u => { assert.equal(String(u), 'https://api.openai.com/v1/models'); return new Response('{}', { status: 200 }); };
    res = await handle(req('/admin/test', { method: 'POST', token: 'tok-a', body: { name: 'openai' } }), env);
    assert.equal(res.status, 200);
  } finally { globalThis.fetch = real; }
  // 一般使用者拿到的設定：只有「有沒有設定」，沒有金鑰
  res = await handle(req('/me', { token: 'tok-u' }), env);
  const me = await res.text();
  assert.ok(!me.includes('sk-SECRET'));
  assert.match(me, /"openai":true/);
});

test('Grok（xAI）語音辨識轉送：沒設金鑰回清楚錯誤；multipart 原樣轉送（file 在最後）；記錄秒數；金鑰無效不被當成登入失效', async () => {
  const db = fresh(); const env = envOf(db);
  user(db, { id: 'ux', name: 'X', status: 'approved', role: 'user', token: 'tok-x' });
  const mk = () => req('/xai/stt', { method: 'POST', token: 'tok-x', raw: 'x', headers: { 'content-type': 'multipart/form-data; boundary=b' } });
  assert.equal((await handle(req('/xai/models'), env)).status, 401);
  let res = await handle(mk(), env);
  assert.equal(res.status, 503);
  assert.match((await res.json()).error.message, /還沒有設定 Grok/);
  const { setSetting, encrypt } = await import('../src/secrets.js');
  await setSetting(env, 'key:xai', await encrypt(env, 'xai-TEST'));
  const real = globalThis.fetch;
  try {
    let seen;
    globalThis.fetch = async (u, init) => { seen = { u: String(u), auth: init.headers.get('Authorization'), body: new TextDecoder().decode(init.body) }; return new Response(JSON.stringify({ text: '你好', duration: 12.5, words: [{ text: '你好', start: 0, end: 1, speaker: 0 }] }), { status: 200, headers: { 'content-type': 'application/json' } }); };
    res = await handle(mk(), env);
    assert.equal(res.status, 200);
    assert.equal(seen.u, 'https://api.x.ai/v1/stt'); assert.equal(seen.auth, 'Bearer xai-TEST'); assert.equal(seen.body, 'x');
    assert.equal((await res.json()).words[0].speaker, 0);
    const row = db.prepare("SELECT provider, model, in_tokens FROM usage WHERE user_id = 'ux'").get();
    assert.equal(row.provider, 'xai'); assert.equal(row.model, 'grok-voice-transcribe-2.0'); assert.equal(row.in_tokens, 13);
    assert.equal((await handle(req('/xai/files', { method: 'POST', token: 'tok-x', raw: 'x' }), env)).status, 400);
    globalThis.fetch = async () => new Response(JSON.stringify({ error: 'bad key' }), { status: 401, headers: { 'content-type': 'application/json' } });
    res = await handle(mk(), env);
    assert.equal(res.status, 502);
    assert.match((await res.json()).error.message, /金鑰無效/);
  } finally { globalThis.fetch = real; }
});

test('管理後台：Grok、DeepSeek 金鑰與測試；辨識引擎 xai；Gemini 方案與 OpenAI 文字模型設定（不合法就改回預設）', async () => {
  const db = fresh(); const env = envOf(db);
  user(db, { id: 'ua', name: 'A', status: 'approved', role: 'admin', token: 'tok-a' });
  user(db, { id: 'uu', name: 'U', status: 'approved', role: 'user', token: 'tok-u' });
  let res = await handle(req('/admin/keys', { method: 'POST', token: 'tok-a', body: { xai: 'xai-SECRET5678', deepseek: 'sk-DEEP9999' } }), env);
  const st = await res.json();
  assert.equal(st.keys.xai, '••••5678'); assert.equal(st.keys.deepseek, '••••9999');
  res = await handle(req('/admin/config', { method: 'POST', token: 'tok-a', body: { engine: 'xai', geminiTier: '2', openaiTextModel: 'gpt-6.2-astra' } }), env);
  let c = (await res.json()).config;
  assert.equal(c.engine, 'xai'); assert.equal(c.geminiTier, '2'); assert.equal(c.openaiTextModel, 'gpt-6.2-astra');
  res = await handle(req('/admin/config', { method: 'POST', token: 'tok-a', body: { geminiTier: '9', openaiTextModel: 'bad model!' } }), env);
  c = (await res.json()).config;
  assert.equal(c.geminiTier, '1'); assert.equal(c.openaiTextModel, 'gpt-6.2-sol');
  assert.equal(c.textOrder, 'claude,openai,gemini');
  const real = globalThis.fetch;
  try {
    const urls = [];
    globalThis.fetch = async u => { urls.push(String(u)); return new Response('{}', { status: 200 }); };
    for (const name of ['xai', 'deepseek']) assert.equal((await handle(req('/admin/test', { method: 'POST', token: 'tok-a', body: { name } }), env)).status, 200);
    assert.deepEqual(urls, ['https://api.x.ai/v1/models', 'https://api.deepseek.com/models']);
  } finally { globalThis.fetch = real; }
  const me = await (await handle(req('/me', { token: 'tok-u' }), env)).text();
  assert.ok(!me.includes('SECRET5678') && !me.includes('DEEP9999'));
  assert.match(me, /"xai":true/); assert.match(me, /"deepseek":true/); assert.match(me, /"geminiTier":"1"/);
});

test('OpenAI、DeepSeek 文字工作轉送（chat/completions）：記用量；DeepSeek 沒設金鑰回清楚錯誤', async () => {
  const db = fresh(); const env = envOf(db);
  user(db, { id: 'ut', name: 'T', status: 'approved', role: 'user', token: 'tok-t' });
  const post = path => req(path, { method: 'POST', token: 'tok-t', body: { model: 'm', messages: [] } });
  let res = await handle(post('/deepseek/chat/completions'), env);
  assert.equal(res.status, 503); assert.match((await res.json()).error.message, /還沒有設定 DeepSeek 金鑰/);
  const { setSetting, encrypt } = await import('../src/secrets.js');
  await setSetting(env, 'key:openai', await encrypt(env, 'sk-O')); await setSetting(env, 'key:deepseek', await encrypt(env, 'sk-D'));
  const real = globalThis.fetch;
  try {
    const seen = [];
    globalThis.fetch = async (u, init) => { seen.push({ u: String(u), auth: init.headers.get('Authorization') }); return new Response(JSON.stringify({ model: String(u).includes('deepseek') ? 'deepseek-chat' : 'gpt-6.2-sol', choices: [{ message: { content: 'ok' } }], usage: { prompt_tokens: 100, completion_tokens: 20 } }), { status: 200, headers: { 'content-type': 'application/json' } }); };
    assert.equal((await handle(post('/openai/chat/completions'), env)).status, 200);
    assert.equal((await handle(post('/deepseek/chat/completions'), env)).status, 200);
    assert.deepEqual(seen, [{ u: 'https://api.openai.com/v1/chat/completions', auth: 'Bearer sk-O' }, { u: 'https://api.deepseek.com/chat/completions', auth: 'Bearer sk-D' }]);
    const rows = db.prepare("SELECT provider, model, in_tokens, out_tokens FROM usage WHERE user_id = 'ut' ORDER BY id").all();
    assert.deepEqual(rows.map(r => r.provider + ':' + r.model), ['openai:gpt-6.2-sol', 'deepseek:deepseek-chat']);
    assert.equal((await handle(post('/deepseek/files'), env)).status, 400);
  } finally { globalThis.fetch = real; }
});
