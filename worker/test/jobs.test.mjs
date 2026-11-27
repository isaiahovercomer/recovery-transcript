import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { handleJobs, runJob, sweepJobs, makeJobRunner } from '../src/jobs.js';

function d1(db) {
  const w = (sql, args) => ({ async first() { return db.prepare(sql).get(...args) || null; }, async all() { return { results: db.prepare(sql).all(...args) }; }, async run() { db.prepare(sql).run(...args); return { success: true }; } });
  return { prepare: sql => ({ ...w(sql, []), bind: (...a) => w(sql, a) }) };
}
const used = [];
const deps = { getKey: async () => 'k', record: async (_e, u, r) => used.push({ u: u.id, ...r }), getConfig: async () => ({ cap: 0 }), monthCost: async () => 0 };
function envOf() {
  const env = { DB: d1(new DatabaseSync(':memory:')) };
  const Runner = makeJobRunner(deps); const objs = new Map();
  env.JOBS = { idFromName: n => n, get: id => {
    if (!objs.has(id)) { const store = new Map(); objs.set(id, new Runner({ storage: { put: async (k, v) => store.set(k, v), get: async k => store.get(k), setAlarm: async t => { env.alarms.push({ id, t }); } } }, env)); }
    const o = objs.get(id); return { fetch: (u, init) => o.fetch(new Request(u, init)), alarm: () => o.alarm() };
  } };
  env.alarms = []; env.fire = async () => { const a = env.alarms.splice(0); for (const x of a) await objs.get(x.id).alarm(); };
  return env;
}
const user = { id: 'u1', role: 'user' };
const R = (path, method = 'GET', body) => new Request('https://t' + path, { method, body: body && JSON.stringify(body) });
const J = async r => JSON.parse(await r.text());
const BODY = { contents: [{ role: 'user', parts: [{ file_data: { file_uri: 'https://x/files/a', mime_type: 'application/pdf' } }, { text: '辨識' }] }] };

test('交辦 → 背景執行 → 取得結果', async () => {
  const env = envOf(); let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"ok":1}' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } }), { status: 200 }); };
  const { id, status } = await J(await handleJobs(env, R('/jobs', 'POST', { model: 'gemini-4-neon', body: BODY, label: '綱要' }), user, '/jobs'));
  assert.equal(status, 'queued'); assert.equal(env.alarms.length, 1);
  assert.equal((await J(await handleJobs(env, R('/jobs/' + id), user, '/jobs/' + id))).status, 'queued');
  await env.fire();
  const v = await J(await handleJobs(env, R('/jobs/' + id), user, '/jobs/' + id));
  assert.equal(v.status, 'done'); assert.equal(v.result, '{"ok":1}'); assert.equal(calls, 1);
  assert.equal(used.at(-1).inTok, 10);
  // 別人看不到
  assert.equal((await handleJobs(env, R('/jobs/' + id), { id: 'u2' }, '/jobs/' + id)).status, 404);
});

test('暫時失敗自動重試，三次後失敗；手動重新辨識', async () => {
  const env = envOf(); let n = 0;
  globalThis.fetch = async () => { n++; return new Response(JSON.stringify({ error: { message: 'overloaded' } }), { status: 503 }); };
  const { id } = await J(await handleJobs(env, R('/jobs', 'POST', { model: 'm1', body: BODY }), user, '/jobs'));
  await env.fire(); assert.equal(env.alarms.length, 1, '排了重試');
  let v = await J(await handleJobs(env, R('/jobs/' + id), user, '/jobs/' + id)); assert.equal(v.status, 'queued'); assert.match(v.error, /503/);
  await env.fire(); await env.fire();
  v = await J(await handleJobs(env, R('/jobs/' + id), user, '/jobs/' + id)); assert.equal(v.status, 'error'); assert.equal(n, 3);
  globalThis.fetch = async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }), { status: 200 });
  v = await J(await handleJobs(env, R('/jobs/' + id + '/retry', 'POST'), user, '/jobs/' + id + '/retry')); assert.equal(v.status, 'queued');
  await env.fire();
  v = await J(await handleJobs(env, R('/jobs/' + id), user, '/jobs/' + id)); assert.equal(v.status, 'done');
});

test('檔案過期不重試；刪除；太大拒收', async () => {
  const env = envOf();
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'File abc does not exist' } }), { status: 403 });
  const { id } = await J(await handleJobs(env, R('/jobs', 'POST', { model: 'm1', body: BODY }), user, '/jobs'));
  await env.fire(); assert.equal(env.alarms.length, 0);
  const v = await J(await handleJobs(env, R('/jobs/' + id), user, '/jobs/' + id)); assert.equal(v.status, 'error'); assert.match(v.error, /過期/);
  assert.equal((await handleJobs(env, R('/jobs/' + id, 'DELETE'), user, '/jobs/' + id)).status, 200);
  assert.equal((await handleJobs(env, R('/jobs/' + id), user, '/jobs/' + id)).status, 404);
  const big = { model: 'm1', body: { contents: [{ parts: [{ text: 'x'.repeat(1000 * 1024) }] }] } };
  assert.equal((await handleJobs(env, R('/jobs', 'POST', big), user, '/jobs')).status, 413);
  await sweepJobs(env);
});
