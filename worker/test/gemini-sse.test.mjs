import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseGeminiSseJson, consumeGeminiSseBuffer, consumeGeminiSse, geminiTimeoutError } from '../../js/gemini-sse.js';
import { thinkingConfigFor, buildBody } from '../../js/stages-core.js';
import {
  isExhaustedTranslateError, shouldStopTranslateRetry, translateRetryStatus, isFatalTranslateError,
} from '../../js/translate-units.js';

const enc = new TextEncoder();

function sseBody(events) {
  return events.map(d => 'data: ' + JSON.stringify(d) + '\n\n').join('');
}
function thought(text) {
  return { candidates: [{ content: { parts: [{ thought: true, text }] } }] };
}
function output(text, finish) {
  const c = { content: { parts: [{ text }] } };
  if (finish) c.finishReason = finish;
  return { candidates: [c] };
}
function streamResponse(chunks, gapMs = 0) {
  let i = 0;
  const stream = new ReadableStream({
    async pull(ctrl) {
      if (i >= chunks.length) { ctrl.close(); return; }
      if (gapMs && i) await new Promise(r => setTimeout(r, gapMs));
      ctrl.enqueue(typeof chunks[i] === 'string' ? enc.encode(chunks[i]) : chunks[i]);
      i += 1;
    },
  });
  return new Response(stream, { headers: { 'content-type': 'text/event-stream' } });
}

test('解析 SSE 時略過 thought，只組出正文', () => {
  const acc = { text: '', finish: '', um: null, feedback: null, got: false, chunks: [] };
  parseGeminiSseJson(thought('先想一下'), acc);
  assert.equal(acc.got, true);
  assert.equal(acc.text, '');
  parseGeminiSseJson(output('主是靈', 'STOP'), acc);
  assert.equal(acc.text, '主是靈');
  assert.equal(acc.finish, 'STOP');
});

test('不完整的 SSE 行會留在緩衝區，下一塊再組起來', () => {
  const acc = { text: '', finish: '', um: null, feedback: null, got: false, chunks: [] };
  const full = sseBody([output('Hello', 'STOP')]);
  const cut = Math.floor(full.length / 2);
  const a = consumeGeminiSseBuffer(full.slice(0, cut), acc);
  assert.equal(acc.text, '');
  assert.ok(a.rest.length > 0);
  const b = consumeGeminiSseBuffer(a.rest + full.slice(cut), acc);
  assert.equal(b.rest, '');
  assert.equal(acc.text, 'Hello');
});

test('持續有資料時不會因閒置時限結束；可超過單次閒置時長而跑完', async () => {
  const chunks = [
    sseBody([thought('thinking…')]),
    sseBody([output('前半')]),
    sseBody([output('後半', 'STOP')]),
  ];
  const r = streamResponse(chunks, 40);
  const out = await consumeGeminiSse(r, { idleMs: 80, maxMs: 1000 });
  assert.equal(out.text, '前半後半');
  assert.equal(out.finish, 'STOP');
});

test('太久沒新資料會以逾時結束，並標 timeout', async () => {
  const chunks = [sseBody([thought('還在想')]), sseBody([output('不該出現', 'STOP')])];
  const r = streamResponse(chunks, 120);
  await assert.rejects(() => consumeGeminiSse(r, { idleMs: 40, maxMs: 2000 }), e => {
    assert.equal(e.timeout, true);
    assert.equal(e.status, 524);
    assert.match(e.message, /逾時/);
    return true;
  });
});

test('geminiTimeoutError 帶齊前端可辨識的逾時欄位', () => {
  const e = geminiTimeoutError(30000, 'idle');
  assert.equal(e.timeout, true);
  assert.equal(e.status, 524);
  assert.match(e.message, /30 秒/);
});

test('thinkingConfig 用官方小寫層級，並打開 includeThoughts 以免思考期沒有串流資料', () => {
  assert.deepEqual(thinkingConfigFor({ thinking: 'LOW' }), { thinkingLevel: 'low', includeThoughts: true });
  assert.equal(thinkingConfigFor({ thinking: 'off' }), null);
  const body = buildBody([{ text: 'hi' }], { thinking: 'low' });
  assert.deepEqual(body.generationConfig.thinkingConfig, { thinkingLevel: 'low', includeThoughts: true });
});

test('備援用盡或同一段連敗多次就該停，不要無限空轉', () => {
  const exhausted = new Error('Gemini 回應太久逾時，也沒有其他可以改用的備援 AI。');
  assert.equal(isExhaustedTranslateError(exhausted), true);
  assert.equal(isExhaustedTranslateError(new Error('沒有可以用的 AI')), true);
  assert.equal(isFatalTranslateError(exhausted), false);
  assert.equal(shouldStopTranslateRetry(exhausted, 2), false);
  assert.equal(shouldStopTranslateRetry(exhausted, 3), true);
  const timeout = Object.assign(new Error('Gemini 等待回應超過 30 秒（逾時）'), { timeout: true, status: 524 });
  assert.equal(shouldStopTranslateRetry(timeout, 4), false);
  assert.equal(shouldStopTranslateRetry(timeout, 5), true);
  assert.equal(shouldStopTranslateRetry(Object.assign(new Error('API 金鑰無效'), { status: 401 }), 1), true);
});

test('續翻狀態列會寫出失敗原因，不會只說暫時中斷', () => {
  const e = Object.assign(new Error('Gemini 等待回應超過 30 秒（逾時）'), { timeout: true, status: 524 });
  const s = translateRetryStatus(1, 15, 6, e);
  assert.match(s, /第 1\/15 段暫時中斷/);
  assert.match(s, /6 秒後自動續翻/);
  assert.match(s, /已保留前面段落/);
  assert.match(s, /逾時/);
  const rpm = translateRetryStatus(2, 3, 12, Object.assign(new Error('Rate limit reached'), { status: 429 }));
  assert.match(rpm, /第 2\/3 段暫時中斷（模型冷卻中（頻率限制））/);
  const unk = translateRetryStatus(1, 2, 3, new Error('ECONNRESET socket hang up at https://api.example.com/v1'));
  assert.match(unk, /暫時中斷（/);
  assert.ok(!/ECONNRESET|example.com/i.test(unk));
});

test('SSE 會把已組好的譯文即時回給 onText', async () => {
  const seen = [];
  const chunks = [
    sseBody([output('主')]),
    sseBody([output('是靈', 'STOP')]),
  ];
  const r = streamResponse(chunks, 5);
  const out = await consumeGeminiSse(r, { idleMs: 1000, maxMs: 300000, onText: t => seen.push(t) });
  assert.equal(out.text, '主是靈');
  assert.ok(seen.length >= 2);
  assert.equal(seen[0], '主');
  assert.equal(seen.at(-1), '主是靈');
});
