import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { handle } from '../src/index.js';
import { expectedPartSize, LIMITS } from '../src/meetings.js';
import {
  makeQueueItem, configureOfflineSync, enqueueSync, flushSyncQueue, _resetOfflineSyncForTests, upsertQueue,
} from '../../js/offline-sync.js';
import { stepDone, stepUnlocked } from '../../js/steps.js';
import { isDeletedId, markDeleted, DELETED_KEY } from '../../js/store.js';

const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../migrations/0002_meetings.sql', import.meta.url), 'utf8');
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
        for (const s of stmts) out.push(await s.run());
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

const MB = 1024 * 1024;
const ID3 = n => { const b = new Uint8Array(n); b.set([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0]); return b; };

async function meetingSetup() {
  const db = fresh();
  const env = envOf(db);
  user(db, { id: 'ownerownerownerowner', name: '建立者', status: 'approved', role: 'user', token: 'owner-token' });
  const created = await read(await handle(req('/meetings', { method: 'POST', token: 'owner-token', body: { title: '分段上傳', type: 'message', public: false } }), env));
  return { db, env, id: created.data.id };
}
const start = (env, id, size) => handle(req('/meetings/' + id + '/uploads', { method: 'POST', token: 'owner-token', body: { kind: 'audio', name: '錄音.mp3', mime: 'audio/mpeg', size } }), env).then(read);
const put = (env, id, up, n, bytes) => handle(req(`/meetings/${id}/uploads/${up}?part=${n}`, { method: 'PUT', token: 'owner-token', raw: bytes }), env).then(read);

test('1.28.0 expectedPartSize：依宣告大小算每段應有的大小', () => {
  const P = 8 * MB;
  assert.equal(expectedPartSize(10, P, 1), 10);
  assert.equal(expectedPartSize(10, P, 2), 0);
  assert.equal(expectedPartSize(P * 2 + 5, P, 1), P);
  assert.equal(expectedPartSize(P * 2 + 5, P, 3), 5);
  assert.equal(expectedPartSize(P * 2, P, 2), P);
  assert.equal(expectedPartSize(P * 2, P, 3), 0);
  assert.equal(expectedPartSize(100, P, 0), 0);
  assert.equal(expectedPartSize(100, P, 1.5), 0);
});

test('1.28.0 分段上傳：片段編號超出、大小不符都拒收；宣告大小以外的位元組不會進 R2', async () => {
  const { env, id } = await meetingSetup();
  const s = await start(env, id, 20);
  assert.equal(s.status, 201);
  const up = s.data.uploadId;
  const over = await put(env, id, up, 2, ID3(20));
  assert.equal(over.status, 400);
  assert.match(over.data.error.message, /片段編號超出/);
  const big = await put(env, id, up, 1, ID3(30));
  assert.equal(big.status, 400);
  assert.equal(big.data.error.code, 'part_size');
  const small = await put(env, id, up, 1, ID3(12));
  assert.equal(small.status, 400);
  const ok = await put(env, id, up, 1, ID3(20));
  assert.equal(ok.status, 200);
});

test('1.28.0 分段上傳：兩段同時送，片段清單都記得（不會互相蓋掉）', async () => {
  const { db, env, id } = await meetingSetup();
  const size = 8 * MB + 1000;
  const s = await start(env, id, size);
  const up = s.data.uploadId;
  const [a, b] = await Promise.all([put(env, id, up, 1, ID3(8 * MB)), put(env, id, up, 2, ID3(1000))]);
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  const row = db.prepare('SELECT parts FROM meeting_uploads WHERE id = ?').get(up);
  const parts = JSON.parse(row.parts).map(p => p.partNumber).sort();
  assert.deepEqual(parts, [1, 2]);
  const st = await read(await handle(req(`/meetings/${id}/uploads/${up}`, { token: 'owner-token' }), env));
  assert.equal(st.data.parts.length, 2);
});

test('1.28.0 每人同時進行中的分段上傳有上限；12 小時前的舊上傳會先清掉', async () => {
  const { db, env, id } = await meetingSetup();
  for (let i = 0; i < LIMITS.activeUploads; i++) assert.equal((await start(env, id, 100)).status, 201);
  const full = await start(env, id, 100);
  assert.equal(full.status, 429);
  assert.equal(full.data.error.code, 'too_many_uploads');
  db.prepare('UPDATE meeting_uploads SET created_at = ? WHERE rowid IN (SELECT rowid FROM meeting_uploads LIMIT 2)').run(Date.now() - LIMITS.staleUploadMs - 1000);
  assert.equal((await start(env, id, 100)).status, 201);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM meeting_uploads').get().n, LIMITS.activeUploads - 1);
});

test('1.28.0 同時開好幾個上傳也不會超過上限（檢查與新增在同一句 SQL）', async () => {
  const { db, env, id } = await meetingSetup();
  const res = await Promise.all(Array.from({ length: LIMITS.activeUploads + 4 }, () => start(env, id, 100)));
  assert.equal(res.filter(r => r.status === 201).length, LIMITS.activeUploads);
  assert.ok(res.filter(r => r.status === 429).every(r => r.data.error.code === 'too_many_uploads'));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM meeting_uploads').get().n, LIMITS.activeUploads);
});

test('1.28.0 預設價目表有 deepseek-flash（DeepSeek 實際回報的模型名）', () => {
  const src = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.match(src, /'deepseek-flash': \{ in: 0\.3, out: 1\.2 \}/);
});

/* ---------- 離線佇列 ---------- */
const genStore = () => {
  const map = new Map();
  return {
    _map: map,
    list: async () => [...map.values()].map(x => ({ ...x })),
    put: async item => { map.set(item.id, { ...item }); },
    remove: async id => { map.delete(id); },
    upsert: async item => {
      const prev = [...map.values()].find(x => x.key === item.key && x.status !== 'done');
      const next = prev ? upsertQueue([prev], item)[0] : item;
      map.set(next.id, { ...next });
      return { ...next };
    },
    removeIf: async (id, gen) => { const x = map.get(id); if (x && x.gen === gen) map.delete(id); },
    putIf: async (item, gen) => { const x = map.get(item.id); if (x && x.gen === gen) map.set(item.id, { ...item }); },
  };
};

test('0.36.0 佇列：送出途中同一 key 又排進新內容，送完不會把新內容刪掉', async () => {
  _resetOfflineSyncForTests();
  const store = genStore();
  const sent = [];
  let once = true;
  configureOfflineSync({
    store, isOnline: () => true,
    run: async item => {
      sent.push(item.payload.text);
      if (once) { once = false; await enqueueSync({ type: 'work', projectId: 'p1', payload: { text: '新' } }); }
    },
  });
  await enqueueSync({ type: 'work', projectId: 'p1', payload: { text: '舊' } });
  await flushSyncQueue();
  const left = await store.list();
  assert.equal(left.length, 1, '新內容還在佇列裏');
  assert.equal(left[0].payload.text, '新');
  await flushSyncQueue();
  assert.deepEqual(sent, ['舊', '新']);
  assert.equal((await store.list()).length, 0);
  _resetOfflineSyncForTests();
});

test('0.36.0 佇列：別的分頁在送出途中排進來的項目會留著', async () => {
  _resetOfflineSyncForTests();
  const store = genStore();
  configureOfflineSync({
    store, isOnline: () => true,
    run: async item => {
      if (item.type === 'meta') await store.put(makeQueueItem({ type: 'photo', projectId: 'p2', entityKey: 'x', id: 'other-tab' }));
    },
  });
  await store.put(makeQueueItem({ type: 'meta', projectId: 'p1', id: 'mine' }));
  await flushSyncQueue();
  const ids = (await store.list()).map(x => x.id);
  assert.ok(ids.includes('other-tab'));
  assert.ok(!ids.includes('mine'));
  _resetOfflineSyncForTests();
});

test('0.36.0 佇列：沒有 removeIf／putIf 的舊 store 也只刪 gen 沒變的', async () => {
  _resetOfflineSyncForTests();
  const map = new Map();
  const store = { list: async () => [...map.values()].map(x => ({ ...x })), put: async x => { map.set(x.id, { ...x }); }, remove: async id => { map.delete(id); } };
  const item = makeQueueItem({ type: 'work', projectId: 'p1', id: 'w1', payload: { text: '舊' } });
  await store.put(item);
  configureOfflineSync({ store, isOnline: () => true, run: async () => { map.set('w1', { ...map.get('w1'), gen: 'changed', payload: { text: '新' } }); } });
  await flushSyncQueue();
  assert.equal(map.get('w1').payload.text, '新');
  _resetOfflineSyncForTests();
});

/* ---------- 多分頁刪除 ---------- */
test('0.36.0 刪除墓碑：每場一個鍵，兩個分頁同時刪不會互相蓋掉；60 天後、超過 300 筆自動忘掉', () => {
  const mem = new Map();
  globalThis.localStorage = {
    getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k),
    get length() { return mem.size; }, key: i => [...mem.keys()][i] ?? null,
  };
  try {
    assert.equal(isDeletedId('p1'), false);
    markDeleted('p1', Date.now() - 61 * 864e5);
    markDeleted('p2');
    assert.equal(isDeletedId('p2'), true);
    assert.equal(isDeletedId('p1'), false, '超過 60 天的會被清掉');
    mem.set(DELETED_KEY + 'tabB', String(Date.now()));   // 另一個分頁同時寫的
    markDeleted('p3');
    assert.equal(isDeletedId('tabB'), true);
    assert.equal(isDeletedId('p3'), true);
    mem.set('rt.settings', '{}');
    for (let i = 0; i < 320; i++) markDeleted('x' + i, Date.now() + i);
    assert.ok([...mem.keys()].filter(k => k.startsWith(DELETED_KEY)).length <= 300);
    assert.ok(mem.has('rt.settings'), '別的設定不會被清掉');
  } finally { delete globalThis.localStorage; }
});

/* ---------- 步驟完成 ---------- */
test('0.36.0 逐字稿：清空某一段後，第 2 步不再算完成；真的無聲的段落仍算完成', () => {
  const base = { type: 'message', audio: { chunks: [0, 1] }, outline: { text: '' }, analysis: null, minutes: '' };
  const full = { ...base, stages: { raw: ['甲', '乙'], correct: ['甲', '乙'], clean: ['甲', '乙'], para: ['甲', '乙'] } };
  assert.equal(stepDone(full, 'transcript'), true);
  const cleared = { ...base, stages: { raw: ['甲', '乙'], correct: ['甲', '乙'], clean: ['甲', '乙'], para: ['甲', ''] } };
  assert.equal(stepDone(cleared, 'transcript'), false);
  assert.equal(stepUnlocked(cleared, 'outline'), false);
  const silent = { ...base, stages: { raw: ['甲', ''], correct: ['甲', ''], clean: ['甲', ''], para: ['甲', ''] } };
  assert.equal(stepDone(silent, 'transcript'), true);
  // 只有分段文字（匯入或舊資料）的段落清空：沒有「本來就沒聲音」的證據，算沒完成
  const imported = { ...base, stages: { para: ['甲', ''] } };
  assert.equal(stepDone(imported, 'transcript'), false);
});

test('0.36.0（Isaiah 決定）：第 2 步沒完成，第 3～5 步全部上鎖、不打勾；補好就恢復；逐字稿完整的舊專案不受影響', () => {
  const base = { type: 'message', audio: { chunks: [0, 1] }, outline: { text: '一、綱要' }, merge: { result: { alignment: [] } }, analysis: { tags: { 0: 'x' } }, minutes: '' };
  const full = { ...base, stages: { raw: ['甲', '乙'], correct: ['甲', '乙'], clean: ['甲', '乙'], para: ['甲', '乙'] } };
  for (const id of ['transcript', 'outline', 'merge', 'analyze']) assert.equal(stepDone(full, id), true, id);
  for (const id of ['outline', 'merge', 'analyze']) assert.equal(stepUnlocked(full, id), true, id);
  const cleared = { ...full, stages: { ...full.stages, para: ['甲', ''] } };
  for (const id of ['transcript', 'outline', 'merge', 'analyze']) assert.equal(stepDone(cleared, id), false, id);
  for (const id of ['outline', 'merge', 'analyze']) assert.equal(stepUnlocked(cleared, id), false, id);
  assert.equal(stepUnlocked(cleared, 'transcript'), true);
  assert.equal(cleared.analysis.tags[0], 'x', '資料都還在');
  const fixed = { ...cleared, stages: { ...cleared.stages, para: ['甲', '補上的'] } };
  for (const id of ['outline', 'merge', 'analyze']) { assert.equal(stepDone(fixed, id), true, id); assert.equal(stepUnlocked(fixed, id), true, id); }
  // 不使用綱要的專案也一樣
  const skip = { ...cleared, outline: null, noOutline: true, analysis: null };
  assert.equal(stepDone(skip, 'outline'), false); assert.equal(stepDone(skip, 'merge'), false);
  // 會議：記錄步驟也跟着鎖
  const mtg = { type: 'meeting', audio: { chunks: [0] }, minutes: '記錄', stages: { raw: ['甲'], correct: ['甲'], clean: ['甲'], para: [''] } };
  assert.equal(stepDone(mtg, 'minutes'), false); assert.equal(stepUnlocked(mtg, 'minutes'), false);
  mtg.stages.para = ['甲'];
  assert.equal(stepDone(mtg, 'minutes'), true); assert.equal(stepUnlocked(mtg, 'minutes'), true);
});
