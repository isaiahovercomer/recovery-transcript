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
  env.JOBS = { idFromName: n => n, get: (id, opts) => { env.hints = (env.hints || []).concat(opts && opts.locationHint);
    if (!objs.has(id)) { const store = new Map(); objs.set(id, new Runner({ storage: { put: async (k, v) => store.set(k, v), get: async k => store.get(k), setAlarm: async t => { env.alarms.push({ id, t }); } } }, env)); }
    const o = objs.get(id); return { fetch: (u, init) => o.fetch(new Request(u, init)), alarm: () => o.alarm() };
  } };
  env.alarms = []; env.fire = async () => { const a = env.alarms.splice(0); try { await env.DB.prepare('UPDATE jobs SET wait_until = NULL').run(); } catch { /* 還沒有這欄 */ } /* 模擬時間已過 */ for (const x of a) await objs.get(x.id).alarm(); };
  return env;
}
const user = { id: 'u1', role: 'user' };
const R = (path, method = 'GET', body) => new Request('https://t' + path, { method, body: body && JSON.stringify(body) });
const J = async r => JSON.parse(await r.text());
const BODY = { contents: [{ role: 'user', parts: [{ file_data: { file_uri: 'https://x/files/a', mime_type: 'application/pdf' } }, { text: '辨識' }] }] };

test('交辦 → 背景執行 → 取得結果', async () => {
  const env = envOf(); let calls = 0;
  globalThis.fetch = async (u) => { calls++; assert.match(String(u), /streamGenerateContent\?alt=sse/);
    return new Response('data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ thought: true, text: '想…' }, { text: '{"ok"' }] } }] }) + '\n\n' +
      'data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: ':1}' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } }) + '\n\n', { status: 200 }); };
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
  globalThis.fetch = async () => new Response('data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok' }] }, finishReason: 'STOP' }] }) + '\n\n', { status: 200 });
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

test('專用轉錄：建立 interaction → 背景輪詢 → 完成（含發言者分段）', async () => {
  const env = envOf(); let polls = 0;
  globalThis.fetch = async (u, init = {}) => {
    if (String(u).endsWith('/interactions') && init.method === 'POST') return new Response(JSON.stringify({ id: 'ix1', status: 'in_progress' }), { status: 200 });
    polls++;
    if (polls < 2) return new Response(JSON.stringify({ id: 'ix1', status: 'in_progress' }), { status: 200 });
    return new Response(JSON.stringify({ id: 'ix1', status: 'completed', usage: { total_input_tokens: 100, total_output_tokens: 20 },
      outputs: [{ type: 'text', text: '弟兄們好。', annotations: [{ type: 'word_info', speaker: 'spk_1', text: '弟兄們', start_offset: '0s' }, { type: 'word_info', speaker: 'spk_1', text: '好。' }, { type: 'word_info', speaker: 'spk_2', text: '阿們', start_offset: '2s' }] }] }), { status: 200 });
  };
  const body = { model: 'gemini-3.5-transcribe', input: [{ type: 'audio', uri: 'https://x/files/a', mime_type: 'audio/ogg' }], generation_config: { transcription_config: { mode: { type: 'verbatim', diarization_mode: 'speaker' } } } };
  const { id } = await J(await handleJobs(env, R('/jobs', 'POST', { kind: 'transcribe', model: 'gemini-3.5-transcribe', body }), user, '/jobs'));
  await env.fire();
  let v = await J(await handleJobs(env, R('/jobs/' + id), user, '/jobs/' + id)); assert.equal(v.status, 'running');
  await env.fire(); await env.fire();
  v = await J(await handleJobs(env, R('/jobs/' + id), user, '/jobs/' + id)); assert.equal(v.status, 'done');
  const r = JSON.parse(v.result); assert.equal(r.text, '弟兄們好。'); assert.equal(r.segments.length, 2); assert.equal(r.segments[0].text, '弟兄們好。');
  assert.equal(used.at(-1).kind, 'transcribe'); assert.equal(used.at(-1).inTok, 100);
});

test('專用轉錄失敗會重建 interaction 重試；缺內容拒收', async () => {
  const env = envOf(); let creates = 0;
  globalThis.fetch = async (u, init = {}) => {
    if (init.method === 'POST') { creates++; return new Response(JSON.stringify({ id: 'ix' + creates, status: 'in_progress' }), { status: 200 }); }
    return new Response(JSON.stringify({ id: 'x', status: creates < 2 ? 'failed' : 'completed', output_text: '好' }), { status: 200 });
  };
  const body = { model: 'gemini-3.5-transcribe', input: [{ type: 'audio', uri: 'u' }] };
  const { id } = await J(await handleJobs(env, R('/jobs', 'POST', { kind: 'transcribe', model: 'gemini-3.5-transcribe', body }), user, '/jobs'));
  for (let k = 0; k < 8 && env.alarms.length; k++) await env.fire();
  const v = await J(await handleJobs(env, R('/jobs/' + id), user, '/jobs/' + id));
  assert.equal(v.status, 'done'); assert.equal(creates, 2); assert.equal(JSON.parse(v.result).text, '好');
  assert.equal((await handleJobs(env, R('/jobs', 'POST', { kind: 'transcribe', model: 'm', body: { contents: [] } }), user, '/jobs')).status, 400);
});
