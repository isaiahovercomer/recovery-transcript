import { readAppSource, readAdminSource } from './helpers/app-source.mjs';
// 0.35.0／Worker 1.27.0：共用時也參考範例、串流用量、轉錄秒數由後端讀、未知模型用最貴價估、不使用綱要直接標註
import { FRONT, API } from './_version.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { handle } from '../src/index.js';
import { resetSeedFlag } from '../src/templates.js';
import { encrypt, setSetting } from '../src/secrets.js';
import { parseSseUsage, wantsStream, withStreamUsage, roughTokens } from '../src/stream-usage.js';
import { priceFor, maxKnownPrice } from '../src/pricing.js';
import { oggSeconds, audioSeconds } from '../src/openai-stt.js';
import { stepDone, stepUnlocked } from '../../js/steps.js';

const root = new URL('../../', import.meta.url);
const read = f => f === 'js/app.js' ? readAppSource() : f === 'js/admin.js' ? readAdminSource() : readFileSync(new URL(f, root), 'utf8');
const schema = read('worker/schema.sql');
const MASTER_KEY = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');
function d1(db) {
  const runWith = (sql, args) => ({
    async first() { return db.prepare(sql).get(...args) || null; },
    async all() { return { results: db.prepare(sql).all(...args) }; },
    async run() { const i = db.prepare(sql).run(...args); return { success: true, meta: { changes: i.changes || 0 } }; },
  });
  return {
    prepare(sql) { return { ...runWith(sql, []), bind: (...a) => runWith(sql, a) }; },
    async batch(stmts) { db.exec('BEGIN'); try { const o = []; for (const s of stmts) o.push(await s.run()); db.exec('COMMIT'); return o; } catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; } },
  };
}
function setup() {
  resetSeedFlag();
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  const env = { DB: d1(db), MASTER_KEY, ALLOWED_ORIGINS: 'https://x.test', GOOGLE_CLIENT_ID: 'g', LINE_CHANNEL_ID: 'l', LIFF_ID: 'liff' };
  const t = Date.now();
  db.prepare('INSERT INTO users (id, name, picture, status, role, note, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run('alice', '甲', '', 'approved', 'user', '', t, t);
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run('alice-token', 'alice', t + 864e5);
  const jobs = [];
  const ctx = { waitUntil: p => jobs.push(p) };
  const call = async (path, body, headers = {}) => {
    const h = new Headers({ authorization: 'Bearer alice-token', 'content-type': 'application/json', ...headers });
    const res = await handle(new Request('https://api.test' + path, { method: 'POST', headers: h, body: typeof body === 'string' ? body : JSON.stringify(body) }), env, ctx);
    const text = await res.text();
    await Promise.all(jobs.splice(0));
    return { status: res.status, text };
  };
  return { db, env, call };
}
const sse = events => events.map(e => 'data: ' + (typeof e === 'string' ? e : JSON.stringify(e)) + '\n\n').join('');
async function withFetch(fn, handler) {
  const real = globalThis.fetch; const seen = [];
  globalThis.fetch = async (u, init) => { seen.push({ url: String(u), body: init && init.body }); return handler(String(u), init); };
  try { return await fn(seen); } finally { globalThis.fetch = real; }
}

/* ---------- 1. migration ---------- */
test('migration 0011：只新增 share_examples 欄位，既有範本預設關', () => {
  const sql = read('worker/migrations/0011_template_share_examples.sql');
  assert.doesNotMatch(sql.replace(/--.*$/gm, ''), /\b(DROP|DELETE|UPDATE|INSERT|REPLACE)\b/i);
  const old = read('worker/migrations/0009_minute_templates.sql');
  const db = new DatabaseSync(':memory:'); db.exec(old);
  db.prepare("INSERT INTO minute_templates (id, owner_id, name, created_at, updated_at) VALUES ('t1', 'u', '舊範本', 1, 1)").run();
  db.exec(sql);
  assert.equal(db.prepare("SELECT share_examples FROM minute_templates WHERE id = 't1'").get().share_examples, 0);
  assert.match(schema, /share_examples INTEGER NOT NULL DEFAULT 0/);
});

/* ---------- 2. 串流用量 ---------- */
test('串流事件讀用量：Claude、OpenAI、Groq；讀不到就交給估算', () => {
  const claude = parseSseUsage('claude', sse([
    { type: 'message_start', message: { model: 'claude-sonnet-5-5', usage: { input_tokens: 100, cache_read_input_tokens: 20, output_tokens: 1 } } },
    { type: 'content_block_delta', delta: { type: 'text_delta', text: '你好' } },
    { type: 'message_delta', usage: { output_tokens: 42, server_tool_use: { web_search_requests: 2 } } },
  ]));
  assert.deepEqual([claude.inTok, claude.outTok, claude.extra, claude.model, claude.text], [120, 42, 2, 'claude-sonnet-5-5', '你好']);
  const oa = parseSseUsage('openai', sse([{ model: 'gpt-6.2-sol', choices: [{ delta: { content: '甲' } }] }, { model: 'gpt-6.2-sol', choices: [], usage: { prompt_tokens: 7, completion_tokens: 3 } }, '[DONE]']));
  assert.deepEqual([oa.inTok, oa.outTok, oa.model, oa.text], [7, 3, 'gpt-6.2-sol', '甲']);
  const gq = parseSseUsage('groq', sse([{ model: 'openai/gpt-oss-120b', choices: [{ delta: { content: 'x' } }], x_groq: { usage: { prompt_tokens: 5, completion_tokens: 9 } } }]));
  assert.deepEqual([gq.inTok, gq.outTok], [5, 9]);
  const none = parseSseUsage('openai', sse([{ choices: [{ delta: { content: '沒有用量' } }] }]));
  assert.equal(none.inTok, null); assert.equal(none.text, '沒有用量');
  assert.equal(roughTokens('主耶穌 abcd'), 3 + 2);
  assert.equal(wantsStream('{"stream":true}'), true); assert.equal(wantsStream('{"stream":false}'), false); assert.equal(wantsStream('{"x":"\\"stream\\":true"}'), false);
  assert.deepEqual(JSON.parse(withStreamUsage('{"stream":true,"model":"m"}')).stream_options, { include_usage: true });
});

test('OpenAI 串流轉送：前台照樣收到串流，後端要求並記下最後的用量', async () => {
  const { db, env, call } = setup();
  await setSetting(env, 'key:openai', await encrypt(env, 'sk-test'));
  const body = sse([{ model: 'gpt-6.2-sol', choices: [{ delta: { content: '好' } }] }, { model: 'gpt-6.2-sol', choices: [], usage: { prompt_tokens: 1000, completion_tokens: 500 } }, '[DONE]']);
  await withFetch(async seen => {
    const r = await call('/openai/chat/completions', { model: 'gpt-6.2-sol', stream: true, messages: [{ role: 'user', content: '嗨' }] });
    assert.equal(r.status, 200); assert.equal(r.text, body);
    assert.deepEqual(JSON.parse(seen[0].body).stream_options, { include_usage: true });
  }, () => new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } }));
  const u = db.prepare('SELECT * FROM usage').all();
  assert.equal(u.length, 1);
  assert.deepEqual([u[0].provider, u[0].model, u[0].in_tokens, u[0].out_tokens], ['openai', 'gpt-6.2-sol', 1000, 500]);
  assert.ok(Math.abs(u[0].cost - (1000 * 2 + 500 * 10) / 1e6) < 1e-9);
});

test('Claude 串流轉送：讀不到用量時用字數估一筆（不漏記）', async () => {
  const { db, env, call } = setup();
  await setSetting(env, 'key:anthropic', await encrypt(env, 'sk-test'));
  const body = sse([{ type: 'content_block_delta', delta: { type: 'text_delta', text: '主耶穌基督' } }]);
  await withFetch(async () => {
    const r = await call('/claude/v1/messages', { model: 'claude-sonnet-5-5', stream: true, max_tokens: 10, messages: [{ role: 'user', content: '弟兄姊妹' }] });
    assert.equal(r.status, 200); assert.equal(r.text, body);
  }, () => new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } }));
  const u = db.prepare('SELECT * FROM usage').all();
  assert.equal(u.length, 1); assert.equal(u[0].model, 'claude-sonnet-5-5');
  assert.ok(u[0].in_tokens > 0); assert.equal(u[0].out_tokens, 5);
});

/* ---------- 3. 轉錄秒數 ---------- */
function oggOpus(seconds) {
  const page = (granule, payload) => {
    const b = new Uint8Array(27 + 1 + payload.length); const dv = new DataView(b.buffer);
    b.set([0x4f, 0x67, 0x67, 0x53, 0]); dv.setUint32(6, granule % 4294967296, true); dv.setUint32(10, Math.floor(granule / 4294967296), true);
    b[26] = 1; b[27] = payload.length; b.set(payload, 28); return b;
  };
  const head = new Uint8Array(19); head.set(new TextEncoder().encode('OpusHead')); head[8] = 1; head[9] = 1; new DataView(head.buffer).setUint16(10, 312, true);
  const p1 = page(0, head), p2 = page(312 + seconds * 48000, new Uint8Array(200));
  const out = new Uint8Array(p1.length + p2.length); out.set(p1); out.set(p2, p1.length); return out;
}
test('轉錄計費秒數由後端讀錄音：Ogg Opus、WAV；讀不出來照大小估，不看前台的 ?sec=', async () => {
  assert.equal(Math.round(oggSeconds(oggOpus(600))), 600);
  assert.equal((await audioSeconds(oggOpus(1234))).seconds, 1234);
  const wav = new Uint8Array(44 + 16000 * 2 * 3); const dv = new DataView(wav.buffer);
  wav.set(new TextEncoder().encode('RIFF')); dv.setUint32(4, wav.length - 8, true); wav.set(new TextEncoder().encode('WAVEfmt '), 8);
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, 16000, true); dv.setUint32(28, 32000, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  wav.set(new TextEncoder().encode('data'), 36); dv.setUint32(40, 16000 * 2 * 3, true);
  assert.deepEqual(await audioSeconds(wav), { seconds: 3, how: 'wav' });
  assert.deepEqual(await audioSeconds(new Uint8Array(25000)), { seconds: 10, how: 'size' });
  // 前台的 ?sec= 不能把讀得到長度的檔案改少；讀不出來時只能補高
  const { proxyTranscribe } = await import('../src/openai-stt.js');
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ text: '好' }), { status: 200, headers: { 'content-type': 'application/json' } });
  try {
    const mk = bytes => { const fd = new FormData(); fd.append('file', new Blob([bytes], { type: 'audio/ogg' }), 'a.ogg'); fd.append('model', 'gpt-transcribe'); return new Response(fd); };
    const go = async (bytes, claimedSeconds) => { const r = mk(bytes); return proxyTranscribe({ key: 'k', contentType: r.headers.get('content-type'), body: await r.arrayBuffer(), claimedSeconds, configModel: 'gpt-transcribe' }); };
    assert.equal((await go(oggOpus(600), 1)).used.seconds, 600);
    assert.equal((await go(oggOpus(600), 9999)).used.seconds, 600);
    assert.equal((await go(new Uint8Array(25000), 1)).used.seconds, 10);
    assert.equal((await go(new Uint8Array(25000), 90)).used.seconds, 90);
  } finally { globalThis.fetch = real; }
});

/* ---------- 4. 未知模型價格 ---------- */
test('價格：同名、名稱開頭相同；都沒有就用最貴的文字模型價（不拿依秒計價的語音模型）', () => {
  const prices = { 'a-1': { in: 1, out: 2 }, 'b-big': { in: 8, out: 40, webSearch: 10 }, 'gpt-transcribe': { in: 75, out: 0 }, free: { in: 0, out: 0 } };
  assert.deepEqual(priceFor(prices, 'a-1'), { in: 1, out: 2 });
  assert.deepEqual(priceFor(prices, 'a-1-20260101'), { in: 1, out: 2 });
  assert.deepEqual(priceFor(prices, 'free'), { in: 0, out: 0 });
  const est = priceFor(prices, 'deepseek-flash');
  assert.equal(est.in, 8); assert.equal(est.out, 40); assert.equal(est.webSearch, 10); assert.equal(est.estimated, true);
  assert.equal(maxKnownPrice({}).in, 0);
});

/* ---------- 5. 不使用綱要 ---------- */
test('不使用綱要：逐字稿完成後按下，第 3、4 步算完成、第 5 步可進；之後貼了綱要回到對齊流程', () => {
  const p = { type: 'message', audio: { chunks: [{}, {}] }, stages: { para: ['甲', '乙'] }, outline: { text: '' } };
  assert.equal(stepUnlocked(p, 'analyze'), false);
  p.noOutline = true;
  assert.equal(stepDone(p, 'outline'), true); assert.equal(stepDone(p, 'merge'), true); assert.equal(stepUnlocked(p, 'analyze'), true);
  p.outline.text = '壹 綱要';
  assert.equal(stepDone(p, 'merge'), false);
  const half = { type: 'message', audio: { chunks: [{}, {}] }, stages: { para: ['甲'] }, outline: { text: '' }, noOutline: true };
  assert.equal(stepUnlocked(half, 'analyze'), false, '逐字稿沒完成還不能跳');
  const app = read('js/app.js');
  assert.match(app, /'不使用綱要，直接標註逐字稿'/);
});

test('前台：範本頁有「共用時也參考範例」開關，預設照範本設定；版本號五處一致', () => {
  const page = read('js/templates-page.js');
  assert.match(page, /'共用時也參考範例'/);
  assert.match(page, /checked: !!tpl\.shareExamples/);
  assert.match(page, /\/share-examples'/);
  for (const f of ['version.json', 'js/version.js', 'sw.js', 'index.html', 'page.html']) assert.ok(read(f).includes(FRONT), f);
  assert.ok(read('worker/src/index.js').includes(`VERSION = '${API}'`));
});
