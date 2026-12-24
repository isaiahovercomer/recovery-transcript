// 0.47.10／1.38.1：翻譯學習改成先上傳、後端慢慢辨識與比對
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { handleLearnJobs, runLearnJob, LEARN_PART } from '../src/learn-job.js';
import { activeRules, listLessons } from '../src/lessons.js';

const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
function d1(db) {
  const runWith = (sql, args) => ({ sql, args,
    async first() { return db.prepare(sql).get(...args) || null; },
    async all() { return { results: db.prepare(sql).all(...args) }; },
    async run() { const i = db.prepare(sql).run(...args); return { success: true, meta: { changes: i.changes || 0 } }; } });
  return { prepare(sql) { return { ...runWith(sql, []), bind: (...a) => runWith(sql, a) }; } };
}
function fakeR2() {
  const store = new Map(), ups = new Map();
  return { store,
    async createMultipartUpload(key) { const uploadId = 'u' + ups.size; ups.set(uploadId, { key, parts: new Map() }); return { uploadId }; },
    resumeMultipartUpload(key, uploadId) { const u = ups.get(uploadId);
      return { async uploadPart(n, bytes) { u.parts.set(n, bytes); return { etag: 'e' + n }; },
        async complete(list) { const all = list.map(p => u.parts.get(p.partNumber)); const out = new Uint8Array(all.reduce((a, b) => a + b.length, 0)); let o = 0; for (const b of all) { out.set(b, o); o += b.length; } store.set(key, out); },
        async abort() { ups.delete(uploadId); } }; },
    async get(key) { const b = store.get(key); return b ? { arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) } : null; },
    async delete(key) { store.delete(key); } };
}
const user = { id: 'u1', status: 'approved', role: 'user' };
function setup() {
  const db = new DatabaseSync(':memory:'); db.exec(schema);
  db.prepare("INSERT INTO users (id, name, picture, status, role, note, created_at, last_seen) VALUES ('u1','u1','','approved','user','',1,1)").run();
  const log = { kick: [], rec: [] };
  const env = { DB: d1(db), FILES: fakeR2(), JOBS: { idFromName: n => n, get: () => ({ fetch: async (u, i) => { log.kick.push(JSON.parse(i.body).id); return new Response('ok'); } }) } };
  const deps = { getKey: async (e, n) => ({ elevenlabs: 'xi-KEY', gemini: 'g-KEY' }[n] || ''), getConfig: async () => ({ models: { light: 'gemini-x', analyze: 'gemini-x' }, textOrder: 'gemini', sharedVocab: '' }), record: async (e, u, r) => { log.rec.push(r); } };
  return { db, env, deps, log };
}
const call = (env, method, path, { body, bytes } = {}) => {
  const url = new URL('https://api.test' + path);
  const req = new Request(url, { method, headers: bytes ? { 'content-type': 'application/octet-stream' } : { 'content-type': 'application/json' }, ...(bytes ? { body: bytes } : body ? { body: JSON.stringify(body) } : {}) });
  return handleLearnJobs(req, env, user, url.pathname, url);
};
const SRC = '我們需要享受神聖的分賜，這對召會的生活非常重要。';
const GEMINI_SSE = text => 'data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } }) + '\n\n';
async function withFetch(fn) {
  const real = globalThis.fetch;
  globalThis.fetch = async (u, init) => {
    u = String(u);
    if (u.includes('elevenlabs')) return new Response(JSON.stringify({ language_code: 'zho', words: [
      { text: '我们要享受神圣的分赐，', type: 'word', start: 0, end: 4, speaker_id: 'speaker_0' }, { text: '这对召会生活很重要。', type: 'word', start: 4, end: 9, speaker_id: 'speaker_0' }] }), { status: 200 });
    if (u.includes('generativelanguage')) return new Response(GEMINI_SSE(JSON.stringify({ lessons: [{ ai: '我們需要享受神聖的分賜', interp: '我們要享受神聖的分賜', better: 'interp', reason: '較口語自然' }] })), { status: 200 });
    return new Response('{}', { status: 500 });
  };
  try { return await fn(); } finally { globalThis.fetch = real; }
}

test('上傳 → 合併 → 排進背景；上傳完就不需要網頁了', async () => {
  const { env, log } = setup();
  const bytes = new Uint8Array(LEARN_PART + 1000).fill(7);
  const r = await call(env, 'POST', '/translate/learn-jobs', { body: { dir: 'en2zh', text: SRC, name: '26W1.MP3', mime: 'audio/mpeg', size: bytes.length } });
  assert.equal(r.status, 201); const { id, partSize } = await r.json(); assert.equal(partSize, LEARN_PART); assert.ok(id.startsWith('l'));
  // 還沒傳完不能 complete；大小不符會被擋
  assert.equal((await call(env, 'POST', `/translate/learn-jobs/${id}/complete`, { body: {} })).status, 400);
  assert.equal((await call(env, 'PUT', `/translate/learn-jobs/${id}/part?part=1`, { bytes: new Uint8Array(10) })).status, 400);
  assert.equal((await call(env, 'PUT', `/translate/learn-jobs/${id}/part?part=1`, { bytes: bytes.slice(0, LEARN_PART) })).status, 200);
  assert.equal((await call(env, 'PUT', `/translate/learn-jobs/${id}/part?part=2`, { bytes: bytes.slice(LEARN_PART) })).status, 200);
  const c = await call(env, 'POST', `/translate/learn-jobs/${id}/complete`, { body: {} });
  assert.equal(c.status, 200); assert.equal((await c.json()).status, 'queued');
  assert.deepEqual(log.kick, [id]); assert.equal(env.FILES.store.get('learn/' + id).length, bytes.length);
});

test('背景：逐段辨識（記帳）→ 比對 → 存成待確認 → 錄音從雲端刪掉；確認前不影響規則', async () => {
  const { env, deps, log } = setup();
  const bytes = new Uint8Array(3000).fill(1);
  const { id } = await (await call(env, 'POST', '/translate/learn-jobs', { body: { dir: 'en2zh', text: SRC, name: 'a.mp3', mime: 'audio/mpeg', size: bytes.length } })).json();
  await call(env, 'PUT', `/translate/learn-jobs/${id}/part?part=1`, { bytes });
  await call(env, 'POST', `/translate/learn-jobs/${id}/complete`, { body: {} });
  await withFetch(async () => {
    let r = await runLearnJob(env, id, deps);
    for (let i = 0; i < 5 && r.retryIn; i++) r = await runLearnJob(env, id, deps);
    assert.deepEqual(r, {});
  });
  const v = await (await call(env, 'GET', `/translate/learn-jobs/${id}`)).json();
  assert.equal(v.status, 'done', JSON.stringify(v)); assert.equal(v.found, 1); assert.equal(v.added, 1);
  assert.equal(env.FILES.store.has('learn/' + id), false);
  assert.equal(log.rec.filter(x => x.kind === 'transcribe').length, 1);
  assert.equal((await activeRules(env, 'en2zh')).glossary.length + (await activeRules(env, 'en2zh')).style.length, 0);
  const pend = await (await listLessons(env, new URL('https://api.test/admin/lessons?status=pending'))).json();
  assert.equal(pend.lessons.length, 1);
});

test('權限與限制：只有自己的工作；方向錯、譯文太短、過大都擋；未核准不能用', async () => {
  const { env } = setup();
  assert.equal((await call(env, 'POST', '/translate/learn-jobs', { body: { dir: 'xx', text: SRC, size: 10 } })).status, 400);
  assert.equal((await call(env, 'POST', '/translate/learn-jobs', { body: { dir: 'en2zh', text: '短', size: 10 } })).status, 400);
  assert.equal((await call(env, 'POST', '/translate/learn-jobs', { body: { dir: 'en2zh', text: SRC, size: 999999999 } })).status, 413);
  const url = new URL('https://api.test/translate/learn-jobs');
  const pend = await handleLearnJobs(new Request(url), env, { id: 'u9', status: 'pending' }, url.pathname, url);
  assert.equal(pend.status, 403);
  const { id } = await (await call(env, 'POST', '/translate/learn-jobs', { body: { dir: 'zh2en', text: SRC, size: 10 } })).json();
  const u2 = new URL('https://api.test/translate/learn-jobs/' + id);
  assert.equal((await handleLearnJobs(new Request(u2), env, { id: 'other', status: 'approved' }, u2.pathname, u2)).status, 404);
});

test('英文錄音（中翻英）：辨識用英文；frontend 不再整段在網頁辨識', () => {
  const ui = readFileSync(new URL('../../js/translate-learn-ui.js', import.meta.url), 'utf8');
  assert.doesNotMatch(ui, /transcribeRecording|findLessons/); assert.match(ui, /uploadLearnJob/);
  const sp = readFileSync(new URL('../src/stt-proxy.js', import.meta.url), 'utf8');
  assert.match(sp, /languageCode: en \? 'en' : 'zh'/);
});

test('0.47.10 協作確認者：管理者指定後，確認者可以在前台看差異與確認；沒被指定的一般使用者不行；只有管理者能指定', async () => {
  const { handleLessons, isReviewer } = await import('../src/lessons.js');
  const { env } = setup();
  const db2 = new DatabaseSync(':memory:'); db2.exec(schema);
  db2.exec('CREATE TABLE IF NOT EXISTS translate_reviewers (user_id TEXT PRIMARY KEY, added_at INTEGER NOT NULL)');
  db2.exec('CREATE TABLE IF NOT EXISTS translate_lessons (id INTEGER PRIMARY KEY AUTOINCREMENT, hash TEXT UNIQUE, dir TEXT NOT NULL, src TEXT, ai_text TEXT, interp_text TEXT, better TEXT, reason TEXT, term_from TEXT, term_to TEXT, style_text TEXT, status TEXT NOT NULL DEFAULT \'pending\', choice TEXT, final_text TEXT, rule_id INTEGER, meeting_id TEXT, user_id INTEGER, created_at INTEGER NOT NULL, decided_at INTEGER, decided_by INTEGER, decided_by_name TEXT)');
  db2.exec('CREATE TABLE IF NOT EXISTS translate_rules (id INTEGER PRIMARY KEY AUTOINCREMENT, dir TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, lesson_id INTEGER, created_at INTEGER NOT NULL, created_by TEXT, created_by_name TEXT, changed_by TEXT, changed_by_name TEXT, changed_at INTEGER)');
  db2.exec('CREATE TABLE IF NOT EXISTS translate_review_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, user_id TEXT, user_name TEXT, action TEXT NOT NULL, lesson_id INTEGER, rule_id INTEGER, detail TEXT)');
  for (const [id, role] of [['a1', 'admin'], ['r1', 'user'], ['n1', 'user']]) db2.prepare("INSERT INTO users (id, name, picture, status, role, note, created_at, last_seen) VALUES (?,?,?,?,?,?,1,1)").run(id, id, '', 'approved', role, '');
  const e2 = { DB: d1(db2) };
  const U = { a1: { id: 'a1', role: 'admin', status: 'approved' }, r1: { id: 'r1', role: 'user', status: 'approved' }, n1: { id: 'n1', role: 'user', status: 'approved' } };
  const go = (u, method, path, b) => { const url = new URL('https://api.test' + path); return handleLessons(new Request(url, { method }), e2, U[u], url.pathname, url, b || {}); };
  assert.equal((await go('r1', 'GET', '/admin/lessons?status=pending')).status, 403);
  assert.equal((await go('r1', 'POST', '/admin/lesson-reviewers', { userId: 'r1', on: true })).status, 403);   // 確認者自己不能指定別人
  const lst = await (await go('a1', 'GET', '/admin/lesson-reviewers')).json();
  assert.deepEqual(lst.users.map(u => [u.id, u.reviewer]).sort(), [['a1', false], ['n1', false], ['r1', false]]);
  assert.equal((await go('a1', 'POST', '/admin/lesson-reviewers', { userId: 'r1', on: true })).status, 200);
  assert.equal(await isReviewer(e2, U.r1), true); assert.equal(await isReviewer(e2, U.n1), false); assert.equal(await isReviewer(e2, U.a1), true);
  assert.equal((await go('r1', 'GET', '/admin/lessons?status=pending')).status, 200);
  assert.equal((await go('r1', 'GET', '/admin/rules')).status, 200);
  assert.equal((await go('n1', 'GET', '/admin/lessons?status=pending')).status, 403);
  // 稽核：確認者確認一筆，旁邊記下帳號與時間，規則也記加入者；開關／刪除都寫進操作紀錄
  db2.prepare("INSERT INTO translate_lessons (hash, dir, src, ai_text, interp_text, status, created_at) VALUES ('h1','en2zh','s','a','b','pending',1)").run();
  U.r1.name = '小明';
  const dr = await go('r1', 'POST', '/admin/lessons/decide', { id: 1, choice: 'interp', addAs: 'style', text: '寫法X' });
  assert.equal(dr.status, 200);
  const ls = await (await go('a1', 'GET', '/admin/lessons?status=approved')).json();
  assert.equal(ls.lessons[0].decided_by_name, '小明'); assert.ok(ls.lessons[0].decided_at);
  const rl = (await (await go('a1', 'GET', '/admin/rules')).json()).rules[0];
  assert.equal(rl.created_by_name, '小明'); assert.equal(rl.lesson_id, 1);
  await go('r1', 'POST', '/admin/rules', { id: rl.id, enabled: false });
  await go('r1', 'POST', '/admin/rules', { id: rl.id, remove: true });
  const lg = (await (await go('a1', 'GET', '/admin/review-log')).json()).log;
  assert.deepEqual(lg.filter(x => x.user_name === '小明').map(x => x.action).sort(), ['decide:interp', 'rule-delete', 'rule-off']);
  await go('a1', 'POST', '/admin/lesson-reviewers', { userId: 'r1', on: false });
  assert.equal((await go('r1', 'GET', '/admin/lessons?status=pending')).status, 403);
  void env;
});

test('0.47.10 口譯學習進度依聚會分開：列表帶 meeting 只回這場聚會上傳的', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../src/learn-job.js', import.meta.url), 'utf8');
  assert.match(src, /meeting_id = \?/);
  const ui = (await import('node:fs')).readFileSync(new URL('../../js/translate-learn-ui.js', import.meta.url), 'utf8');
  assert.match(ui, /listLearnJobs\(mid\)/);
});
