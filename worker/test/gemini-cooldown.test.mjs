// Gemini Tier 1 限速：每段縮短、送出節奏、429 冷卻自動等完再繼續；供應商順序與 Grok／DeepSeek
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { rateKind, giveUp, hintMs, limitFromMsg, retryDelayMs, RATE_GIVE_UP_MS } from '../src/retry.js';
import { newState, reserve, cooldown, WINDOW_MS } from '../src/pacer.js';
import { segSecFor, estimateTokens, bodyChars, cooldownText, tierOf, TIERS } from '../../js/gemini-tier.js';
import { handleJobs, makeJobRunner } from '../src/jobs.js';
import { textOrder, isQuotaError, openaiRequest, deepseekRequest, DEFAULT_TEXT_ORDER } from '../../js/ai-chain.js';

const T1 = 'Gemini 429：Rate limit exceeded for model gemini-3.5-transcribe (limit: 10000 input tokens per minute on Tier 1). Please retry in 39s or upgrade your tier';

test('429 分類：每分鐘（等冷卻）、每日或帳單（停）、看不出來（有限次數）', () => {
  assert.equal(rateKind(T1), 'minute');
  assert.equal(rateKind('You exceeded your current quota, please check your plan and billing details. Please retry in 22s'), 'minute');
  assert.equal(rateKind('Quota exceeded for metric requests_per_day limit: 1500 per day'), 'day');
  assert.equal(rateKind('You exceeded your current quota, please check your plan and billing details.'), 'day');
  assert.equal(rateKind('Gemini 429：something'), 'other');
  assert.equal(rateKind('Gemini 503：overloaded'), '');
  assert.equal(hintMs(T1), 39000);
  assert.equal(hintMs('{"retryDelay": "21.5s"}'), 21500);
  assert.equal(limitFromMsg(T1), 10000);
  assert.equal(retryDelayMs(T1, 9), 42000);
  assert.equal(retryDelayMs('Gemini 429：x', 3), 65000, '沒提示就等約 65 秒');
});
test('每分鐘 429 不因次數放棄（只有超過 3 小時才停）；每日額度、一般錯誤照舊有限次數', () => {
  assert.equal(giveUp(T1, 50, 1000), false);
  assert.equal(giveUp(T1, 50, RATE_GIVE_UP_MS + 1), true);
  assert.equal(giveUp('Quota exceeded for metric requests_per_day', 1, 0), true);
  assert.equal(giveUp('Gemini 503', 2, 0), false); assert.equal(giveUp('Gemini 503', 3, 0), true);
});

test('方案與分段：Tier 1 每段最長 3.5 分鐘（含提示詞約 7.7k token，低於 10k）；Tier 2 回到 10 分鐘', () => {
  assert.equal(tierOf(undefined), '1'); assert.equal(tierOf('2'), '2');
  assert.equal(segSecFor('1', 540), 210); assert.equal(segSecFor('1', 120), 120); assert.equal(segSecFor('2', 540), 540); assert.equal(segSecFor('2', 9999), 600);
  const est = estimateTokens({ audioSec: 210, chars: 700 });
  assert.ok(est > 6720 && est < 8000, String(est));
  assert.ok(est < TIERS['1'].tpm * 0.85 + 1);
  assert.equal(bodyChars({ contents: [{ parts: [{ text: 'abcd' }, { file_data: {} }] }], systemInstruction: { parts: [{ text: 'xy' }] } }), 6);
  assert.equal(cooldownText(42, 2, 12), '等待 Google 冷卻 42 秒後自動繼續（第 3/12 段）');
  assert.equal(cooldownText(95.2, -1, 0), '等待 Google 冷卻 1 分 36 秒後自動繼續');
});

test('送出節奏：同一分鐘內不超過預算，一個接一個錯開；冷卻期間全部等；學到上限後照 85% 限速', () => {
  const st = newState(); const t0 = 1e6;
  const w = [0, 1, 2].map(() => reserve(st, { model: 'm', tokens: 7700, now: t0, defaultBudget: 8500 }));
  assert.deepEqual(w, [0, WINDOW_MS, 2 * WINDOW_MS], '3.5 分鐘的段落每分鐘一段');
  // 不同模型互不影響
  assert.equal(reserve(st, { model: 'other', tokens: 7700, now: t0, defaultBudget: 8500 }), 0);
  // 小請求可以併在同一分鐘
  const s2 = newState();
  assert.deepEqual([0, 1, 2].map(() => reserve(s2, { model: 'm', tokens: 2800, now: t0, defaultBudget: 8500 })), [0, 0, 0]);
  assert.equal(reserve(s2, { model: 'm', tokens: 2800, now: t0, defaultBudget: 8500 }), WINDOW_MS);
  // 單一請求就超過預算（舊的 9 分鐘段落）：視窗空了才放行，之後整分鐘都算它的
  const s3 = newState();
  assert.equal(reserve(s3, { model: 'm', tokens: 17000, now: t0, defaultBudget: 8500 }), 0);
  assert.equal(reserve(s3, { model: 'm', tokens: 5000, now: t0, defaultBudget: 8500 }), WINDOW_MS);
  // 冷卻
  const s4 = newState();
  cooldown(s4, { model: 'm', until: t0 + 42000, limit: 10000 });
  assert.equal(reserve(s4, { model: 'm', tokens: 7000, now: t0, defaultBudget: 0 }), 42000, '冷卻中要等，即使沒設預算');
  assert.equal(reserve(s4, { model: 'm', tokens: 7000, now: t0 + 42000, defaultBudget: 0 }), WINDOW_MS, '學到 10000 上限後自動限速（85%）');
  // Tier 2（預算 0）不事先限速
  assert.equal(reserve(newState(), { model: 'm', tokens: 99999, now: t0, defaultBudget: 0 }), 0);
});

/* ---- 背景工作：429 → 登記冷卻 → 等完自動再送，不放棄 ---- */
function d1(db) {
  const w = (sql, args) => ({ async first() { return db.prepare(sql).get(...args) || null; }, async all() { return { results: db.prepare(sql).all(...args) }; }, async run() { db.prepare(sql).run(...args); return { success: true }; } });
  return { prepare: sql => ({ ...w(sql, []), bind: (...a) => w(sql, a) }) };
}
const deps = { getKey: async () => 'k', record: async () => {}, getConfig: async () => ({ cap: 0, geminiTier: '1' }), monthCost: async () => 0 };
let clock = Date.now();   // 模擬時間（冷卻、領號都看時間）
Date.now = () => clock;
function envOf() {
  const env = { DB: d1(new DatabaseSync(':memory:')) };
  const Runner = makeJobRunner(deps); const objs = new Map(); env.alarms = [];
  env.JOBS = { idFromName: n => n, get: id => {
    if (!objs.has(id)) { const store = new Map(); objs.set(id, new Runner({ storage: { put: async (k, v) => store.set(k, v), get: async k => store.get(k), setAlarm: async t => env.alarms.push({ id, t }) } }, env)); }
    const o = objs.get(id); return { fetch: (u, init) => o.fetch(new Request(u, init)) };
  } };
  env.fire = async ({ pass = true } = {}) => { const a = env.alarms.splice(0); if (pass) { clock += 61000; await env.DB.prepare('UPDATE jobs SET wait_until = NULL').run(); } for (const x of a) await objs.get(x.id).alarm(); };
  return env;
}
const user = { id: 'u1', role: 'user' };
const R = (path, method = 'GET', body) => new Request('https://t' + path, { method, body: body && JSON.stringify(body) });
const J = async r => JSON.parse(await r.text());
const BODY = { contents: [{ role: 'user', parts: [{ file_data: { file_uri: 'https://x/files/a', mime_type: 'audio/ogg' } }, { text: '聽寫' }] }] };
const OK = () => new Response('data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: '好' }] }, finishReason: 'STOP' }] }) + '\n\n', { status: 200 });
const get = async (env, id) => J(await handleJobs(env, R('/jobs/' + id), user, '/jobs/' + id));

test('每分鐘 429：連續 12 次都不放棄、不算失敗次數；畫面拿得到倒數；冷卻未到時重複叫醒不會提早送；最後自動完成', async () => {
  const env = envOf(); let n = 0;
  globalThis.fetch = async () => { n++; return n <= 12 ? new Response(JSON.stringify({ error: { message: T1 } }), { status: 429 }) : OK(); };
  const { id } = await J(await handleJobs(env, R('/jobs', 'POST', { kind: 'generate', model: 'gemini-3.5-transcribe', body: BODY, est: 6900 }), user, '/jobs'));
  for (let k = 0; k < 12; k++) {
    await env.fire();
    const v = await get(env, id);
    assert.equal(v.status, 'queued', '第 ' + (k + 1) + ' 次 429 後仍排隊');
    assert.equal(v.attempts, 0, '冷卻不算失敗次數');
    assert.ok(v.waitUntil > v.now && v.waitUntil - v.now <= 43000 && v.waitKind === 'cooldown', '有倒數資訊');
    // 冷卻還沒到就被叫醒（排程重複叫醒）：不可以提早送出
    const before = n; await env.fire({ pass: false }); assert.equal(n, before);
  }
  // 預估太大＋冷卻：時間到了還是會依預算排隊領號，最終一定送得出去
  for (let k = 0; k < 6 && env.alarms.length; k++) await env.fire();
  const v = await get(env, id);
  assert.equal(v.status, 'done'); assert.equal(v.result, '好'); assert.equal(n, 13);
});
test('每日額度用完：不重試，直接停下來說清楚（含「額度」兩字，前台與流程都會停）', async () => {
  const env = envOf();
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'Quota exceeded for metric generate_content_requests_per_day, limit: 1500 per day' } }), { status: 429 });
  const { id } = await J(await handleJobs(env, R('/jobs', 'POST', { model: 'm1', body: BODY }), user, '/jobs'));
  await env.fire();
  const v = await get(env, id);
  assert.equal(v.status, 'error'); assert.match(v.error, /額度已用完/); assert.equal(env.alarms.length, 0);
});
test('送出節奏：Tier 1 兩段 3.5 分鐘的工作，第二段排隊等一分鐘後才送（顯示排隊倒數）', async () => {
  const env = envOf(); const sent = [];
  globalThis.fetch = async (u, init) => { sent.push(Date.now()); return OK(); };
  const a = (await J(await handleJobs(env, R('/jobs', 'POST', { kind: 'generate', model: 'gemini-4-neon', body: BODY, est: 7700 }), user, '/jobs'))).id;
  const b = (await J(await handleJobs(env, R('/jobs', 'POST', { kind: 'generate', model: 'gemini-4-neon', body: BODY, est: 7700 }), user, '/jobs'))).id;
  await env.fire({ pass: false });
  assert.equal((await get(env, a)).status, 'done');
  const vb = await get(env, b);
  assert.equal(vb.status, 'queued'); assert.equal(vb.waitKind, 'pace'); assert.ok(vb.waitUntil - vb.now > 50000 && vb.waitUntil - vb.now <= 60500);
  assert.equal(sent.length, 1, '第二段還沒送');
  await env.fire();
  assert.equal((await get(env, b)).status, 'done'); assert.equal(sent.length, 2);
});

/* ---- 供應商順序 ---- */
test('文字工作順序：Claude → OpenAI → Gemini（舊預設自動升級；DeepSeek、Groq 一律略過；明確選的順序不動）', () => {
  assert.deepEqual(DEFAULT_TEXT_ORDER, ['claude', 'openai', 'gemini']);
  assert.deepEqual(textOrder('claude,openai,deepseek,gemini,groq'), DEFAULT_TEXT_ORDER);
  assert.deepEqual(textOrder('claude,gemini,groq'), DEFAULT_TEXT_ORDER);
  assert.deepEqual(textOrder(undefined), DEFAULT_TEXT_ORDER);
  assert.deepEqual(textOrder('gemini'), ['gemini']);
  assert.deepEqual(textOrder('gemini,claude,openai,deepseek,groq'), ['gemini', 'claude', 'openai']);
  assert.deepEqual(textOrder('deepseek,groq'), DEFAULT_TEXT_ORDER);
  assert.deepEqual(textOrder('openai,deepseek,claude'), ['openai', 'claude']);
  assert.equal(isQuotaError('openai', 429, 'Rate limit reached'), true);
  assert.equal(isQuotaError('deepseek', 402, 'Insufficient Balance'), true);
  assert.equal(isQuotaError('openai', 400, 'bad request'), false);
  const o = openaiRequest([{ text: 'hi' }], { json: true, system: 's', maxTokens: 999999 }, 'gpt-6.2-sol');
  assert.equal(o.max_completion_tokens, 64000); assert.ok(!('temperature' in o)); assert.equal(o.response_format.type, 'json_object');
  const d = deepseekRequest([{ text: 'hi' }], { maxTokens: 30000 }, 'deepseek-chat');
  assert.equal(d.max_tokens, 8192); assert.equal(d.model, 'deepseek-chat');
});

/* ---- Grok 語音辨識（前台純函式） ---- */
const xsrc = readFileSync(new URL('../../js/xai.js', import.meta.url), 'utf8');
const xpure = xsrc.slice(xsrc.indexOf('/** 去掉空白過多'), xsrc.indexOf('/**\n * 把一段音訊'));
const x = await import('data:text/javascript,' + encodeURIComponent(xpure));
test('Grok：結果轉文字（含發言者分段）、專有名詞上限、錯誤說明；file 欄位放最後', () => {
  assert.equal(x.xaiCleanText('借著 主 的 恩，hello world'), '藉着主的恩，hello world');
  const d = { text: 'x', words: [{ text: '大家', speaker: 0 }, { text: '好。', speaker: 0 }, { text: '好', speaker: 1 }, { text: 'OK', speaker: 1 }, { text: 'go', speaker: 1 }] };
  assert.equal(x.xaiResultText(d, { diarize: true }), '@spk_1：大家好。\n@spk_2：好OK go'.replace('好OK', '好OK'));
  assert.equal(x.xaiResultText({ text: '你好 嗎' }), '你好嗎');
  assert.equal(x.xaiKeyterms(['a', 'a', 'x'.repeat(51), ' b ']).join(), 'a,b');
  assert.equal(x.xaiKeyterms(Array.from({ length: 300 }, (_, i) => 't' + i)).length, 100);
  assert.ok(x.xaiErrorInfo(429, { error: 'insufficient credit' }).quota);
  assert.equal(x.xaiErrorInfo(429, {}, '7').wait, 7);
  const body = xsrc.slice(xsrc.indexOf('export async function xaiTranscribe'));
  assert.ok(body.indexOf("fd.append('model'") < body.indexOf("fd.append('keyterm'") && body.indexOf("fd.append('keyterm'") < body.indexOf("fd.append('file'"), 'file 必須是最後一個欄位');
  assert.match(body, /fd\.append\('diarize', 'true'\)/);
  assert.match(xsrc, /grok-voice-transcribe-2\.0/);
});

test('audio.js／admin.js 靜態檢查：辨識備援順序、Grok 會議、Tier 分段、金鑰顯示順序', () => {
  // 0.43.1：引擎選擇與分段長度搬到 raw-engine.js（純函式）
  const a = readFileSync(new URL('../../js/audio.js', import.meta.url), 'utf8') + readFileSync(new URL('../../js/raw-engine.js', import.meta.url), 'utf8');
  assert.match(a, /\['openai', 'xai'\]\.filter/);
  assert.match(a, /if \(s\.engine === 'xai'\) return 'xai'/);
  assert.match(a, /tierSec\(s\.geminiTier, want\)/); assert.match(a, /tierSec: segSecFor/);
  assert.match(a, /segSec: chunkSecFor\(p, settings\.get\(\), true\)/);
  const ad = readFileSync(new URL('../../js/admin.js', import.meta.url), 'utf8');
  const order = [...ad.matchAll(/\{ g: '(\w+)', k: '(\w+)', name/g)].map(m => m[1] + ':' + m[2]);
  // 0.43.1：金鑰分組——文字工作（Claude → OpenAI → Gemini）在前，舊的辨識備用（Grok、Groq）在後
  assert.deepEqual(order, ['text:anthropic', 'text:openai', 'text:gemini', 'stt:deepgram', 'old:xai', 'old:groq']);
  assert.match(ad, /Grok（選填，舊的辨識備用）/); assert.ok(!/DeepSeek/.test(ad), '管理頁不再有 DeepSeek');
  assert.ok(!/[\u2020\u271D\u2719]/.test(ad + a));
});
