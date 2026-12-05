// v0.30.14：各家模型的限制設定表、429／截斷／逾時自動處理、後端（Worker）翻譯逐段走完（只用假的各家 API、假的 D1）
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import '../../js/opencc-global.js';
import {
  AI_LIMITS, limitsFor, planTranslate, estTokens, TRANSLATE_RATIO, isTruncatedFinish, parseDurationMs, waitFromHeaders, waitFromMessage,
  backoffMs, classifyAiError, checkTranslated, MIN_UNIT_CHARS, CALL_SEC,
} from '../../js/ai-limits.js';
import { translateRetryDecision, shouldShrinkPiece, splitTranslateUnits, translateRetryStatus } from '../../js/translate-units.js';
import { translateRawPiece, INLINE_TRIES } from '../../js/translate-engine.js';
import { buildRemoteRequest, newRemoteDone, remoteState, remoteStatusText, remoteFinalText, pickRemoteToAdopt } from '../../js/translate-remote.js';
import { handlePipelines, runPipeline } from '../src/pipeline.js';
import { encrypt, setSetting } from '../src/secrets.js';

/* ---------- 假資料：編號的英文句子，翻成「第 N 句…」，最後逐一檢查每一句都在 ---------- */
const sent = k => `Sentence number ${k} is here and it is long enough to count as a real sentence.`;
const mkSrc = (n, per = 8) => Array.from({ length: Math.ceil(n / per) }, (_, p) => Array.from({ length: per }, (_, j) => sent(p * per + j + 1)).join(' ')).join('\n\n');
const fakeTranslate = text => text.replace(/Sentence number (\d+)[^.]*\./g, '第$1句的翻譯內容在這裏。');
const nums = text => [...String(text).matchAll(/第(\d+)句/g)].map(m => +m[1]);

/* ---------- 一、限制設定表與計算 ---------- */
test('設定表：每一家都有輸入／輸出上限、速度，且 DeepSeek 輸出上限是 8192', () => {
  for (const p of ['claude', 'openai', 'deepseek', 'gemini', 'groq', 'xai']) {
    const l = limitsFor(p);
    assert.ok(l.ctx > 0 && l.maxOut > 0 && l.tps > 0 && l.callSec === CALL_SEC && l.edgeSec < 100, p);
  }
  assert.equal(AI_LIMITS.deepseek.maxOut, 8192);
  assert.equal(limitsFor('gemini', '', { tier: '2' }).tpm, 0, 'Tier 2 以上不事先限速');
  assert.equal(limitsFor('gemini', '', { tier: '1' }).tpm, 10000);
  assert.equal(limitsFor('不存在的家').maxOut, 4096, '不認識的用最保守值');
});
test('每段大小：輸出 ≤ 輸出上限 60%、≤ 速度×60 秒、輸入＋輸出不超過每分鐘額度；所有家都不到 100 秒', () => {
  for (const p of ['claude', 'openai', 'deepseek', 'gemini', 'groq', 'xai']) for (const dir of ['en2zh', 'zh2en']) {
    const pl = planTranslate(p, '', dir, { sysTokens: 1500, capChars: dir === 'en2zh' ? 24000 : 12000 });
    const l = limitsFor(p), r = TRANSLATE_RATIO[dir];
    const out = pl.maxChars * r.outPerChar, inn = pl.maxChars * r.inPerChar + 1500;
    assert.ok(pl.maxChars >= MIN_UNIT_CHARS, `${p} ${dir}`);
    if (pl.maxChars > MIN_UNIT_CHARS) {
      assert.ok(out <= l.maxOut * 0.6 + 1, `${p} ${dir} 輸出 ${out} 超過上限 60%`);
      assert.ok(out / l.tps <= l.callSec + 1, `${p} ${dir} 估計 ${Math.round(out / l.tps)} 秒`);
      if (l.tpm > 0) assert.ok((l.tpmIn ? inn : inn + out) <= l.tpm * 0.7 + 1, `${p} ${dir} 超過每分鐘額度`);
    }
    assert.ok(pl.gapMs >= 2000 && pl.gapMs <= 60000);
  }
  // DeepSeek 英→中：一段輸出必須明顯小於 8192
  const ds = planTranslate('deepseek', '', 'en2zh', { capChars: 24000 });
  assert.ok(ds.maxChars * 0.3 < 8192 * 0.6);
  // 舊的固定 24,000 字，在 DeepSeek（輸出約 7,200 token）會被截斷——正是這次要避免的
  assert.ok(24000 * TRANSLATE_RATIO.en2zh.outPerChar > AI_LIMITS.deepseek.maxOut * 0.6);
  // 設定得很小的方案：每分鐘額度的間隔拉長（Groq 免費方案約每分鐘 1 次）
  assert.ok(planTranslate('groq', '', 'en2zh').gapMs >= 30000);
});
test('截斷判斷：OpenAI length、Claude max_tokens、Gemini MAX_TOKENS', () => {
  for (const f of ['length', 'max_tokens', 'MAX_TOKENS', 'max_output_tokens']) assert.ok(isTruncatedFinish(f), f);
  for (const f of ['stop', 'end_turn', 'STOP', '', undefined, 'tool_use']) assert.ok(!isTruncatedFinish(f), String(f));
});
test('等待時間：Retry-After、OpenAI 重置標頭（6m0s）、Claude 重置時間點、訊息裏的 try again in', () => {
  assert.equal(parseDurationMs('6m0s'), 360000); assert.equal(parseDurationMs('1.5s'), 1500); assert.equal(parseDurationMs('250ms'), 250); assert.equal(parseDurationMs('1h2m3s'), 3723000); assert.equal(parseDurationMs('12'), 12000); assert.equal(parseDurationMs('abc'), 0);
  assert.equal(waitFromHeaders({ 'retry-after': '7' }), 7000);
  assert.equal(waitFromHeaders(new Headers({ 'retry-after': '3', 'x-ratelimit-reset-tokens': '20s' })), 20000, '多個時間取最長（要等到全部重置）');
  const t0 = Date.parse('2026-11-29T00:00:00Z');
  assert.equal(waitFromHeaders({ 'anthropic-ratelimit-tokens-reset': '2026-11-29T00:00:42Z' }, t0), 42000);
  assert.equal(waitFromHeaders({}), 0);
  assert.equal(waitFromMessage('Rate limit reached ... Please try again in 6.2s.'), 6200);
  assert.equal(waitFromMessage('Please try again in 1m30s'), 90000);
  assert.equal(waitFromMessage('retry in 39s'), 39000);
  assert.equal(waitFromMessage('沒有提示'), 0);
});
test('指數退避：2、4、8…最多 60 秒', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 20].map(n => backoffMs(n)), [2000, 4000, 8000, 16000, 32000, 60000, 60000, 60000]);
  assert.equal(backoffMs(1, { base: 3000, rand: 1 }), Math.round(6000 * 1.2));
});
test('錯誤分類：額度用完≠每分鐘上限；截斷／太大／逾時／5xx／金鑰各自處理', () => {
  const c = (o, m = '') => classifyAiError(Object.assign(new Error(m), o));
  assert.equal(c({ status: 429 }, 'Rate limit reached for gpt on tokens per min (TPM). Please try again in 6s').kind, 'rate');
  assert.equal(c({ status: 429 }, 'Rate limit reached ... try again in 6s').waitMs, 7000);
  assert.equal(c({ status: 429, retryAfterMs: 30000 }, 'x').waitMs, 31000);
  assert.equal(c({ status: 429 }, 'You exceeded your current quota, please check your plan and billing details').kind, 'quota');
  assert.equal(c({ status: 429 }, 'insufficient_quota').kind, 'quota');
  assert.equal(c({ status: 402 }, 'Insufficient Balance').kind, 'quota');
  assert.equal(c({ status: 429, quota: true, rawMessage: 'Rate limit reached ... retry in 5s' }, 'OpenAI 額度不足：').kind, 'rate', '舊的 QuotaError 包裝：看原始訊息');
  assert.equal(c({ status: 429 }, 'Request too large for gpt: Limit 30000, Requested 40000').kind, 'tooLarge');
  assert.equal(c({ truncated: true }, 'x').kind, 'truncated');
  assert.equal(c({ timeout: true, status: 524 }, '等待回應超過 95 秒（逾時）').kind, 'timeout');
  assert.equal(c({ status: 524 }, 'HTTP 524').kind, 'timeout');
  assert.equal(c({ status: 503 }, 'overloaded').kind, 'busy');
  assert.equal(c({ status: 529 }, 'x').kind, 'busy');
  assert.equal(c({ status: 500 }, 'x').kind, 'busy');
  assert.equal(c({ network: true }, '連線不穩').kind, 'network');
  assert.equal(c({ status: 401 }, 'bad key').kind, 'fatal');
  assert.equal(c({}, '什麼').kind, 'other');
});
test('譯文完整性：空白、太短（被截斷或偷懶）、沒翻成目標語言都擋下來；正常的過關', () => {
  const src = mkSrc(40);
  assert.equal(checkTranslated(src, '', 'en2zh').ok, false);
  assert.equal(checkTranslated(src, fakeTranslate(src), 'en2zh').ok, true);
  assert.equal(checkTranslated(src, '第1句。', 'en2zh').ok, false, '只翻了一句');
  assert.equal(checkTranslated(src, src, 'en2zh').ok, false, '原文原樣回來');
  assert.equal(checkTranslated('短', '譯', 'en2zh').ok, true, '很短的原文只檢查非空');
  const zh = '主的恢復是為著神的經綸。'.repeat(60);
  assert.equal(checkTranslated(zh, 'The Lord\'s recovery is for God\'s economy. '.repeat(50), 'zh2en').ok, true);
  assert.equal(checkTranslated(zh, 'The Lord.', 'zh2en').ok, false);
});
test('外層重試決定：429 等到重置不算失敗；暫時性錯誤指數退避；金鑰錯誤立刻停；額度全用完連 3 次才停；截斷切到最小連 2 次才停', () => {
  const d = (o, m, n = 0) => translateRetryDecision(Object.assign(new Error(m || 'x'), o), n);
  const r = d({ status: 429, retryAfterMs: 20000 }, 'x', 7); assert.equal(r.stop, false); assert.equal(r.waitMs, 21000);
  assert.equal(d({ status: 429 }, 'Rate limit reached', 41).stop, true, '被限速超過 40 次才放棄');
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(n => d({ status: 503 }, 'x', n).waitMs), [3000, 6000, 12000, 24000, 48000, 60000]);
  assert.equal(d({ status: 503 }, 'x', 11).stop, false); assert.equal(d({ status: 503 }, 'x', 12).stop, true);
  assert.equal(d({ status: 401 }, 'invalid api key').stop, true);
  assert.equal(d({ quota: true }, '沒有可以用的 AI', 1).stop, false); assert.equal(d({ quota: true }, '沒有可以用的 AI', 3).stop, true);
  assert.equal(d({ truncated: true }, 'x', 1).stop, false); assert.equal(d({ truncated: true }, 'x', 2).stop, true);
});
test('進度列說明：看不出原因時附上實際原因（以前只寫「這次沒有完成，請再試一次」）', () => {
  const e = new Error('OpenAI 沒有回應（stop）');
  assert.match(translateRetryStatus(3, 3, 12, e), /第 3\/3 段暫時中斷（這次沒有完成，請再試一次），12 秒後/);
  assert.match(translateRetryStatus(3, 3, 12, e, { withReason: true }), /原因：OpenAI 沒有回應（stop）/);
});

/* ---------- 二、前台引擎（假的 generate、假的等待）：各種錯誤都自動走完 ---------- */
const mkCtx = () => ({ dir: 'en2zh', system: 'sys', model: 'm', waits: [], onWait: w => {} });
function mkDeps(behavior) {
  const calls = [], waits = [];
  return { calls, waits, deps: {
    generate: async (parts, opts) => { const text = parts[0].text; calls.push({ len: text.length, opts }); return behavior(text, calls.length, opts); },
    wait: async (ms, signal, tick) => { waits.push(ms); if (tick) tick(Math.ceil(ms / 1000)); },
  } };
}
const ok = text => ({ text: fakeTranslate(text), finish: 'stop' });
test('引擎：一切正常 → 一次呼叫就完成，且帶 failOnTruncate', async () => {
  const f = mkDeps(t => ok(t)); const src = mkSrc(16);
  const out = await translateRawPiece(src, mkCtx(), f.deps);
  assert.equal(f.calls.length, 1); assert.equal(f.calls[0].opts.failOnTruncate, true);
  assert.deepEqual(nums(out), Array.from({ length: 16 }, (_, i) => i + 1));
});
test('引擎：輸出被截斷（OpenAI length／Claude max_tokens／DeepSeek length／Gemini MAX_TOKENS）→ 自動對半切小重做，每一句都在、不重複', async () => {
  for (const [name, cap] of [['OpenAI', 4000], ['Claude', 3000], ['DeepSeek', 2500], ['Gemini', 1800]]) {
    const f = mkDeps(t => { if (t.length > cap) throw Object.assign(new Error('輸出被截斷'), { truncated: true, finish: name }); return ok(t); });
    const src = mkSrc(80);   // 約 6,500 字
    const out = await translateRawPiece(src, mkCtx(), f.deps);
    assert.deepEqual(nums(out), Array.from({ length: 80 }, (_, i) => i + 1), name + '：每一句都要在且只出現一次');
    assert.ok(f.calls.length > 2, `${name} 應該切小重做`);
    assert.equal(f.waits.length, 0, '截斷不需要等');
    assert.ok(f.calls.filter(c => c.len <= cap).length >= 2);
  }
});
test('引擎：模型回「看起來太短」的不完整譯文也當截斷處理，切小重做', async () => {
  const f = mkDeps(t => (t.length > 2500 ? { text: '第1句。', finish: 'stop' } : ok(t)));
  const out = await translateRawPiece(mkSrc(48), mkCtx(), f.deps);
  assert.deepEqual(nums(out), Array.from({ length: 48 }, (_, i) => i + 1));
});
test('引擎：429 → 依 Retry-After 等完再試同一段（不換段、不重複）；連續多次 429 也走得完', async () => {
  let n = 0;
  const f = mkDeps(t => { n++; if (n <= 3) throw Object.assign(new Error('OpenAI：Rate limit reached'), { status: 429, rate: true, retryAfterMs: 17000 }); return ok(t); });
  const out = await translateRawPiece(mkSrc(16), mkCtx(), f.deps);
  assert.deepEqual(f.waits, [18000, 18000, 18000], '等的是 Retry-After（+1 秒），不是固定秒數');
  assert.equal(f.calls.length, 4); assert.deepEqual(nums(out), Array.from({ length: 16 }, (_, i) => i + 1));
});
test('引擎：429 沒有重置時間 → 10、20、40 秒指數退避', async () => {
  let n = 0;
  const f = mkDeps(t => { n++; if (n <= 3) throw Object.assign(new Error('x'), { status: 429, rate: true }); return ok(t); });
  await translateRawPiece(mkSrc(16), mkCtx(), f.deps);
  assert.deepEqual(f.waits, [11000, 21000, 41000]);
});
test('引擎：逾時（524）→ 把這段切小再試；每一半都能完成', async () => {
  const f = mkDeps(t => { if (t.length > 3000) throw Object.assign(new Error('等待回應超過 95 秒（逾時）'), { timeout: true, status: 524 }); return ok(t); });
  const out = await translateRawPiece(mkSrc(80), mkCtx(), f.deps);
  assert.deepEqual(nums(out), Array.from({ length: 80 }, (_, i) => i + 1));
});
test('引擎：5xx／連線錯誤 → 指數退避後同一段重試；連續失敗 4 次才丟給外層', async () => {
  let n = 0;
  const f = mkDeps(t => { n++; if (n <= 2) throw Object.assign(new Error('伺服器忙'), { status: 503 }); return ok(t); });
  const small = mkSrc(2);
  await translateRawPiece(small, mkCtx(), f.deps);
  assert.deepEqual(f.waits, [3000, 6000]);
  const g = mkDeps(() => { throw Object.assign(new Error('連線不穩，連不上伺服器'), { network: true }); });
  await assert.rejects(() => translateRawPiece(small, mkCtx(), g.deps), /連線不穩/);
  assert.equal(g.calls.length, INLINE_TRIES);
});
test('引擎：金鑰錯誤立刻丟出（不白等）；取消立刻停', async () => {
  const f = mkDeps(() => { throw Object.assign(new Error('invalid api key'), { status: 401 }); });
  await assert.rejects(() => translateRawPiece(mkSrc(2), mkCtx(), f.deps), /invalid api key/);
  assert.equal(f.calls.length, 1); assert.equal(f.waits.length, 0);
  const c = mkDeps(() => { throw Object.assign(new Error('已取消'), { cancelled: true }); });
  await assert.rejects(() => translateRawPiece(mkSrc(2), mkCtx(), c.deps), /已取消/);
  assert.equal(c.calls.length, 1);
});
test('引擎：切到最小仍被截斷 → 丟出清楚的錯誤（不是無限重試）', async () => {
  const f = mkDeps(() => { throw Object.assign(new Error('輸出被截斷'), { truncated: true }); });
  await assert.rejects(() => translateRawPiece(mkSrc(40), mkCtx(), f.deps), /截斷/);
  assert.ok(f.calls.length < 200);
});
test('shouldShrinkPiece：太短不切、切太深不切', () => {
  assert.equal(shouldShrinkPiece({ truncated: true }, 'x'.repeat(700), 0), false);
  assert.equal(shouldShrinkPiece({ truncated: true }, 'x'.repeat(5000), 0), true);
  assert.equal(shouldShrinkPiece({ truncated: true }, 'x'.repeat(5000), 8), false);
  assert.equal(shouldShrinkPiece({ status: 401 }, 'x'.repeat(5000), 0), false);
});

/* ---------- 三、前台取回（不重複、不漏） ---------- */
test('取回：只拿後端 done 且本機還沒有的；進度與結束說明', () => {
  const view = { status: 'running', now: 1000, chunks: [
    { i: 0, stage: 'done', data: { out: 'A' } }, { i: 1, stage: 'done', data: { out: 'B' } },
    { i: 2, stage: 'trans', data: { note: '每分鐘上限，約 20 秒後自動續翻' }, retryAt: 21000 }, { i: 3, stage: 'trans', data: {} },
  ] };
  assert.deepEqual(newRemoteDone(view, new Set([0])).map(c => c.i), [1]);
  assert.deepEqual(newRemoteDone(view, new Set([0, 1])), [], '全部都有了就不再取');
  assert.deepEqual(newRemoteDone({ chunks: [{ i: 0, stage: 'done', data: { out: '   ' } }] }, []), [], '空白譯文不算');
  const st = remoteState(view); assert.equal(st.done, 2); assert.equal(st.waitSec, 20); assert.equal(st.finished, false);
  assert.match(remoteStatusText(view, 4, 2), /已完成 2\/4 段（每分鐘上限.*）。可以離開網頁/);
  assert.match(remoteFinalText({ status: 'done' }, 4, 4), /翻譯完成/);
  assert.match(remoteFinalText({ status: 'error', error: '有 1 段沒有翻完', chunks: [] }, 4, 3), /已暫存 3\/4 段，按「接著翻完」會從沒翻的段落接著做/);
  assert.match(remoteFinalText({ status: 'stopped', chunks: [] }, 4, 2), /已暫停.*第 3 段繼續/);
  const req = buildRemoteRequest({ name: 'N', type: 'message', localId: 'L', dir: 'en2zh', units: ['a', 'b', 'c'], haveIdx: [1], models: { light: 'l-1', analyze: 'a-1' } });
  assert.deepEqual(req.translate.units, [{ i: 0, text: 'a' }, { i: 2, text: 'c' }], '已翻好的第 2 段不重送');
});

/* ---------- 四、後端（Worker）逐段翻譯：假的各家 API ---------- */
const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const MASTER_KEY = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');
function d1(db) {
  const runWith = (sql, args) => ({
    async first() { return db.prepare(sql).get(...args) || null; },
    async all() { return { results: db.prepare(sql).all(...args) }; },
    async run() { const info = db.prepare(sql).run(...args); return { success: true, meta: { changes: info.changes || 0 } }; },
  });
  return { prepare(sql) { return { ...runWith(sql, []), bind: (...args) => runWith(sql, args) }; }, async batch(stmts) { const out = []; for (const s of stmts) out.push(await s.run()); return out; } };
}
const J = (obj, status = 200, headers = {}) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', ...headers } });
const oaiOk = (text, finish = 'stop') => J({ model: 'gpt-test', choices: [{ message: { content: text }, finish_reason: finish }], usage: { prompt_tokens: 100, completion_tokens: 50 } });
const claudeOk = (text, stop = 'end_turn') => J({ model: 'claude-test', content: [{ type: 'text', text }], stop_reason: stop, usage: { input_tokens: 100, output_tokens: 50 } });
const gemOk = (text, finish = 'STOP') => new Response('data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: finish }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } }) + '\n\n', { status: 200 });
/** providers：{ openai(text, n, req), claude(...), deepseek(...), gemini(...) } 每個回 Response 或丟錯；n 是這一家第幾次被呼叫 */
function fakeFetch(providers, log) {
  const count = {};
  return async (url, init = {}) => {
    url = String(url);
    if (url.includes('api.line.me')) { (log.line = log.line || []).push(JSON.parse(init.body)); return new Response('{}', { status: 200 }); }
    const body = init.body ? JSON.parse(init.body) : {};
    let prov, text;
    if (url.includes('api.openai.com')) { prov = 'openai'; text = body.messages[body.messages.length - 1].content; }
    else if (url.includes('api.anthropic.com')) { prov = 'claude'; text = body.messages[0].content; }
    else if (url.includes('api.deepseek.com')) { prov = 'deepseek'; text = body.messages[body.messages.length - 1].content; }
    else if (url.includes('streamGenerateContent')) { prov = 'gemini'; text = body.contents[0].parts[0].text; }
    else return new Response('not found', { status: 404 });
    count[prov] = (count[prov] || 0) + 1;
    log.push({ prov, len: text.length, n: count[prov], max: body.max_completion_tokens || body.max_tokens });
    return providers[prov](text, count[prov], body);
  };
}
const KEYS = { openai: 'k-oa', anthropic: 'k-cl', deepseek: 'k-ds', gemini: 'k-ge', groq: '' };
async function make({ units, textOrder = 'openai', keys = KEYS, dir = 'en2zh', conf = {} }) {
  const db = new DatabaseSync(':memory:'); db.exec(schema);
  const env = { DB: d1(db), MASTER_KEY, JOBS: { idFromName: n => n, get: () => ({ fetch: async () => new Response('ok') }) } };
  await setSetting(env, 'notify:lineToken', await encrypt(env, 'line-token'));
  db.prepare("INSERT INTO identities (provider, sub, user_id, created_at) VALUES ('line', 'U123', 'u1', 0)").run();
  const user = { id: 'u1', role: 'user' };
  const deps = { getKey: async (e, name) => keys[name] || '', record: async () => {}, getConfig: async () => ({ cap: 0, textOrder, openaiTextModel: 'gpt-test', claudeModel: 'claude-test', ...conf }), monthCost: async () => 0 };
  const res = await handlePipelines(env, new Request('https://x/pipelines', { method: 'POST', body: JSON.stringify({
    label: '翻譯', name: '翻譯', type: 'message', localId: 'L1', cfg: { models: { light: 'gemini-light', analyze: 'gemini-pro' } },
    translate: { dir, units: units.map((text, i) => ({ i, text })), outline: '', meta: { sourceHash: 'abc123', unitSigs: units.map((_, i) => 's' + i), maxChars: 7000 } } }) }), user, '/pipelines');
  assert.equal(res.status, 200, await res.clone().text());
  const { id } = await res.json();
  return { db, env, id, user, deps };
}
const view = async f => (await handlePipelines(f.env, new Request('https://x/pipelines/' + f.id), f.user, '/pipelines/' + f.id)).json();
/** 一直跑到結束；每次遇到「要等到某個時間才會再試」就記下要等多久，然後直接把時間快轉（不真的等） */
async function runAll(f, max = 400) {
  const waits = [];
  for (let k = 0; k < max; k++) {
    await runPipeline(f.env, f.id, f.deps);
    const pl = f.db.prepare('SELECT status FROM pipelines WHERE id = ?').get(f.id);
    for (const r of f.db.prepare("SELECT i, retry_at FROM pipeline_chunks WHERE pid = ? AND retry_at > 0").all(f.id)) {
      const w = r.retry_at - Date.now(); if (w > 0) waits.push(Math.round(w / 1000));
      f.db.prepare('UPDATE pipeline_chunks SET retry_at = 0 WHERE pid = ? AND i = ?').run(f.id, r.i);
    }
    if (pl.status !== 'running') return waits;
  }
  throw new Error('流程沒有結束');
}
const withFetch = async (providers, log, fn) => { const o = globalThis.fetch; globalThis.fetch = fakeFetch(providers, log); try { return await fn(); } finally { globalThis.fetch = o; } };
const SRC = [mkSrc(120), mkSrc(120).replace(/Sentence number (\d+)/g, (m, k) => `Sentence number ${+k + 120}`)];   // 兩個單位，各約 9,800 字，共 240 句
const ALL = Array.from({ length: 240 }, (_, i) => i + 1);
const finalNums = async f => { const v = await view(f); return { v, got: v.chunks.flatMap(c => nums(c.data.out || '')) }; };

test('後端：OpenAI 平常路徑——每次請求不超過這一家的計畫大小，兩個單位逐段翻完，每一句都在', async () => {
  const log = [];
  await withFetch({ openai: t => oaiOk(fakeTranslate(t)) }, log, async () => {
    const f = await make({ units: SRC });
    await runAll(f);
    const { v, got } = await finalNums(f);
    assert.equal(v.status, 'done'); assert.deepEqual(got, ALL);
    const plan = planTranslate('openai', 'gpt-test', 'en2zh', { sysTokens: 1500, capChars: 24000 });
    assert.ok(log.length >= 4, '一個單位依這一家的限制切成多次請求');
    for (const c of log) assert.ok(c.len <= plan.maxChars + 200, `一次請求 ${c.len} 字超過計畫的 ${plan.maxChars}`);
    assert.ok(log.every(c => c.max <= AI_LIMITS.openai.maxOut));
  });
});
test('後端：OpenAI 429（Retry-After 與重置標頭）→ 等到重置時間再試，同一段、不跳段、不重複，最後走完', async () => {
  const log = [];
  await withFetch({ openai: (t, n) => (n === 2 || n === 4
    ? J({ error: { message: 'Rate limit reached for gpt-test on tokens per min (TPM): Limit 30000. Please try again in 6s.', code: 'rate_limit_exceeded' } }, 429, { 'retry-after': '25' })
    : oaiOk(fakeTranslate(t))) }, log, async () => {
    const f = await make({ units: SRC });
    const waits = await runAll(f);
    const { v, got } = await finalNums(f);
    assert.equal(v.status, 'done'); assert.deepEqual(got, ALL);
    assert.ok(waits.filter(w => w >= 24 && w <= 27).length >= 2, '等的是 Retry-After 的 25 秒（+1），實際等待：' + waits);
    assert.ok(!log.some(c => c.prov !== 'openai'), '429 不是額度用完，沒有換家');
  });
});
test('後端：OpenAI 輸出被截斷（finish_reason=length）→ 這一小段自動對半切小重做，走完且每句只出現一次', async () => {
  const log = [];
  await withFetch({ openai: t => (t.length > 2500 ? oaiOk('第1句的翻', 'length') : oaiOk(fakeTranslate(t))) }, log, async () => {
    const f = await make({ units: SRC });
    await runAll(f);
    const { v, got } = await finalNums(f);
    assert.equal(v.status, 'done'); assert.deepEqual(got, ALL);
    assert.ok(log.filter(c => c.len > 2500).length >= 1 && log.filter(c => c.len <= 2500).length >= 8);
  });
});
test('後端：Claude stop_reason=max_tokens → 切小重做；429 用 retry-after／重置時間點；走完', async () => {
  const log = [];
  const reset = new Date(Date.now() + 40000).toISOString();
  await withFetch({ claude: (t, n) => (n === 1
    ? J({ type: 'error', error: { type: 'rate_limit_error', message: 'This request would exceed the rate limit for your organization of 30,000 input tokens per minute' } }, 429, { 'anthropic-ratelimit-input-tokens-reset': reset })
    : t.length > 3000 ? claudeOk('第1句', 'max_tokens') : claudeOk(fakeTranslate(t))) }, log, async () => {
    const f = await make({ units: SRC, textOrder: 'claude' });
    const waits = await runAll(f);
    const { v, got } = await finalNums(f);
    assert.equal(v.status, 'done'); assert.deepEqual(got, ALL);
    assert.ok(waits.some(w => w >= 35 && w <= 45), '等到 Claude 的重置時間點：' + waits);
  });
});
test('後端：OpenAI finish_reason=length（輸出上限 AI_LIMITS.openai.maxOut）與沒有提示的 429／500 → 切小＋指數退避，走完', async () => {
  const log = [];
  await withFetch({ openai: (t, n) => (n === 1 ? J({ error: { message: 'Rate limit exceeded' } }, 429)
    : n === 2 ? J({ error: { message: 'Server busy' } }, 500)
    : t.length > 2000 ? oaiOk('第1', 'length') : oaiOk(fakeTranslate(t))) }, log, async () => {
    const f = await make({ units: SRC, textOrder: 'openai' });
    const waits = await runAll(f);
    const { v, got } = await finalNums(f);
    assert.equal(v.status, 'done'); assert.deepEqual(got, ALL);
    assert.ok(waits.length >= 2 && waits[0] >= 9, '429 沒有提示：至少等 10 秒左右：' + waits);
    const plan = planTranslate('openai', '', 'en2zh', { capChars: 24000 });
    assert.ok(log.slice(2).every(c => c.len <= plan.maxChars + 200), 'OpenAI 每次請求都在計畫大小內');
    assert.ok(log.every(c => c.max <= AI_LIMITS.openai.maxOut), '送出的輸出上限不超過 AI_LIMITS.openai.maxOut');
  });
});
test('後端：Gemini MAX_TOKENS → 切小重做；逾時／連線錯誤 → 指數退避；走完', async () => {
  const log = [];
  await withFetch({ gemini: (t, n) => {
    if (n === 1) throw new Error('fetch failed');
    if (n === 2) return new Response('upstream timeout', { status: 504 });
    return t.length > 3000 ? gemOk('第1句', 'MAX_TOKENS') : gemOk(fakeTranslate(t));
  } }, log, async () => {
    const f = await make({ units: SRC, textOrder: 'gemini', keys: { gemini: 'k' } });
    await runAll(f);
    const { v, got } = await finalNums(f);
    assert.equal(v.status, 'done'); assert.deepEqual(got, ALL);
  });
});
test('後端：OpenAI 額度用完（insufficient_quota）→ 自動換下一家（Claude）接著翻；每分鐘上限不會被當成額度用完', async () => {
  const log = [];
  await withFetch({
    openai: () => J({ error: { message: 'You exceeded your current quota, please check your plan and billing details.', code: 'insufficient_quota' } }, 429),
    claude: t => claudeOk(fakeTranslate(t)),
  }, log, async () => {
    const f = await make({ units: SRC, textOrder: 'openai,claude' });
    await runAll(f);
    const { v, got } = await finalNums(f);
    assert.equal(v.status, 'done'); assert.deepEqual(got, ALL);
    assert.ok(log.some(c => c.prov === 'claude'));
  });
  const log2 = [];
  await withFetch({
    openai: (t, n) => (n <= 2 ? J({ error: { message: 'Rate limit reached ... Please try again in 3s' } }, 429, { 'retry-after': '3' }) : oaiOk(fakeTranslate(t))),
    claude: (t, n) => (n <= 2 ? J({ error: { message: 'rate limit per minute' } }, 429, { 'retry-after': '5' }) : claudeOk(fakeTranslate(t))),
  }, log2, async () => {
    const f = await make({ units: SRC.slice(0, 1), textOrder: 'openai,claude' });
    const waits = await runAll(f);
    const { v } = await finalNums(f);
    assert.equal(v.status, 'done', '兩家都在限速：不會停，等重置後走完；等待：' + waits);
  });
});
test('後端：金鑰錯誤（401）→ 停下來說清楚；已翻好的段落保留', async () => {
  const log = [];
  await withFetch({ openai: (t, n) => (n <= 2 ? oaiOk(fakeTranslate(t)) : J({ error: { message: 'Incorrect API key provided' } }, 401)) }, log, async () => {
    const f = await make({ units: SRC });
    await runAll(f);
    const v = await view(f);
    assert.equal(v.status, 'error'); assert.match(v.error, /翻譯停止.*已翻好的段落都已保留/);
    assert.ok(v.chunks.some(c => c.stage === 'done' && c.data.out) || v.chunks.some(c => c.data.pieces.done > 0), '前面翻好的沒有被丟掉');
  });
});
test('後端：某一段怎麼切都被截斷 → 那一段標為失敗並說明原因，其他段落照常完成並保留；流程標為 error', async () => {
  const log = [];
  await withFetch({ openai: t => (t.includes('Sentence number 121 ') || t.includes('Sentence number 121 is') ? oaiOk('第', 'length') : oaiOk(fakeTranslate(t))) }, log, async () => {
    const f = await make({ units: SRC });
    await runAll(f);
    const v = await view(f);
    assert.equal(v.status, 'error');
    assert.match(v.error, /有 1 段沒有翻完（第 2 段）/); assert.match(v.error, /已翻好的 1 段都已保留/);
    assert.equal(v.chunks[0].stage, 'done'); assert.deepEqual(nums(v.chunks[0].data.out), Array.from({ length: 120 }, (_, i) => i + 1));
    assert.equal(v.chunks[1].stage, 'error'); assert.ok(v.chunks[1].error);
    assert.ok(log.length < 400, '沒有無限重試');
  });
});
test('後端：單位再大也會依這一家的限制切成多次請求（舊的 24,000 字一次送出不會再發生）', async () => {
  const log = [];
  const big = mkSrc(300, 10);   // 約 24,000 字
  assert.ok(big.length > 22000);
  await withFetch({ openai: t => oaiOk(fakeTranslate(t)) }, log, async () => {
    const f = await make({ units: [big], textOrder: 'openai' });
    await runAll(f);
    const { v, got } = await finalNums(f);
    assert.equal(v.status, 'done'); assert.deepEqual(got, Array.from({ length: 300 }, (_, i) => i + 1));
    assert.ok(Math.max(...log.map(c => c.len)) <= planTranslate('openai', '', 'en2zh', { capChars: 24000 }).maxChars + 200);
    assert.ok(log.length >= 4);
  });
});
test('後端：取回的資料不含原文、有進度；完成時只發一封 LINE「✅ 翻譯完成」（寫法同逐字稿通知），重複叫醒也不會再發', async () => {
  const log = [];
  await withFetch({ openai: t => oaiOk(fakeTranslate(t)) }, log, async () => {
    const f = await make({ units: SRC });
    await runAll(f);
    for (let k = 0; k < 3; k++) await runPipeline(f.env, f.id, f.deps);   // 被重複叫醒
    const v = await view(f);
    assert.equal(v.translate.dir, 'en2zh'); assert.equal(v.status, 'done');
    assert.ok(!JSON.stringify(v).includes('Sentence number'), '回傳裏沒有原文');
    assert.equal((log.line || []).length, 1, '只發一封');
    const msg = log.line[0].messages[0].text;
    assert.match(msg, /^✅ 翻譯完成：翻譯\n英文 → 中文；共 2 段，每一段都有譯文，已逐段檢查過。/);
    assert.match(msg, /#\/p\/L1\/transcript/);
    assert.equal(JSON.parse(f.db.prepare('SELECT notify FROM pipelines WHERE id = ?').get(f.id).notify).kind, 'complete');
  });
});
test('後端：部分失敗 → 一封「⚠ 翻譯大部分做好了（第 N 段沒有成功）」；全部失敗 → 「沒有做成」；停止（金鑰錯誤）→ 「處理停止」，各只發一封', async () => {
  const log = [];
  await withFetch({ openai: t => (t.includes('Sentence number 121 is') ? oaiOk('第', 'length') : oaiOk(fakeTranslate(t))) }, log, async () => {
    const f = await make({ units: SRC });
    await runAll(f);
    assert.equal(log.line.length, 1);
    assert.match(log.line[0].messages[0].text, /^⚠ 翻譯大部分做好了：翻譯\n英文 → 中文；第 2 段沒有成功/);
  });
  const log2 = [];
  await withFetch({ openai: () => oaiOk('第', 'length') }, log2, async () => {
    const f = await make({ units: SRC.slice(0, 1) });
    await runAll(f);
    assert.equal(log2.line.length, 1); assert.match(log2.line[0].messages[0].text, /^⚠ 翻譯沒有做成/);
  });
  const log3 = [];
  await withFetch({ openai: (t, n) => (n <= 1 ? oaiOk(fakeTranslate(t)) : J({ error: { message: 'Incorrect API key provided' } }, 401)) }, log3, async () => {
    const f = await make({ units: SRC });
    await runAll(f);
    for (let k = 0; k < 3; k++) await runPipeline(f.env, f.id, f.deps);
    assert.equal(log3.line.length, 1); assert.match(log3.line[0].messages[0].text, /^⚠ 翻譯處理停止：翻譯\n原因：.*Incorrect API key/s);
  });
});
test('後端：前台重開時能列出這場聚會的翻譯流程（含原稿指紋、進度），別人的看不到；前台據此接上、不重翻', async () => {
  const log = [];
  await withFetch({ openai: t => oaiOk(fakeTranslate(t)) }, log, async () => {
    const f = await make({ units: SRC });
    const list = async (localId, user = f.user) => (await (await handlePipelines(f.env, new Request('https://x/pipelines?localId=' + localId), user, '/pipelines')).json()).pipelines;
    let l = await list('L1');
    assert.equal(l.length, 1); assert.equal(l[0].status, 'running'); assert.equal(l[0].n, 2); assert.equal(l[0].done, 0); assert.equal(l[0].meta.sourceHash, 'abc123'); assert.equal(l[0].dir, 'en2zh');
    assert.deepEqual(await list('別的聚會'), []);
    assert.deepEqual(await list('L1', { id: 'u2', role: 'user' }), [], '別人的流程不會列出');
    await runAll(f);
    l = await list('L1');
    assert.equal(l[0].status, 'done'); assert.equal(l[0].done, 2);
    assert.ok(!JSON.stringify(l).includes('Sentence number'));
    // 接上判斷
    assert.equal(pickRemoteToAdopt(l, { localSig: 'abc123', dir: 'en2zh', haveDone: 0, total: 2 }).id, f.id, '剛翻完、本機還沒取回：接上');
    assert.equal(pickRemoteToAdopt(l, { localSig: 'abc123', dir: 'en2zh', haveDone: 2, total: 2 }), null, '本機已全部取回：不接');
    assert.equal(pickRemoteToAdopt(l, { localSig: 'zzz', dir: 'en2zh' }), null, '原稿改過：不接');
    assert.equal(pickRemoteToAdopt(l, { localSig: 'abc123', dir: 'zh2en' }), null, '方向不同：不接');
    assert.equal(pickRemoteToAdopt([{ ...l[0], status: 'running', done: 0 }], { localSig: 'abc123', dir: 'en2zh' }).id, f.id, '還在跑：接上');
  });
});
test('後端：輸入檢查——方向、空段落、重複編號、太長都擋下', async () => {
  const db = new DatabaseSync(':memory:'); db.exec(schema);
  const env = { DB: d1(db), MASTER_KEY, JOBS: { idFromName: n => n, get: () => ({ fetch: async () => new Response('ok') }) } };
  const post = async translate => (await handlePipelines(env, new Request('https://x/pipelines', { method: 'POST', body: JSON.stringify({ cfg: { models: { light: 'gemini-light', analyze: 'gemini-pro' } }, translate }) }), { id: 'u1', role: 'user' }, '/pipelines')).status;
  assert.equal(await post({ dir: 'xx', units: [{ i: 0, text: 'a' }] }), 400);
  assert.equal(await post({ dir: 'en2zh', units: [] }), 400);
  assert.equal(await post({ dir: 'en2zh', units: [{ i: 0, text: '  ' }] }), 400);
  assert.equal(await post({ dir: 'en2zh', units: [{ i: 0, text: 'a' }, { i: 0, text: 'b' }] }), 400);
  assert.equal(await post({ dir: 'en2zh', units: [{ i: 0, text: 'x'.repeat(60001) }] }), 400);
  assert.equal(await post({ dir: 'en2zh', units: [{ i: 0, text: 'ok' }] }), 200);
});
