import assert from 'node:assert/strict';
import { test } from 'node:test';
import { consumeGeminiSse } from '../../js/gemini-sse.js';

const enc = new TextEncoder();
test('串流中途被切斷：丟出 streamDropped（可重試），不是無聲吃掉', async () => {
  let n = 0;
  const body = new ReadableStream({
    pull(c) {
      if (n++ === 0) c.enqueue(enc.encode('data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: '你好' }] } }] }) + '\n\n'));
      else c.error(new TypeError('network error'));
    },
  });
  await assert.rejects(() => consumeGeminiSse(new Response(body), { idleMs: 5000, maxMs: 20000 }), e => e.streamDropped === true && e.network === true);
});
test('正常結束：有 finishReason', async () => {
  const body = new ReadableStream({ start(c) { c.enqueue(enc.encode('data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: '好' }] }, finishReason: 'STOP' }] }) + '\n\n')); c.close(); } });
  const out = await consumeGeminiSse(new Response(body), {});
  assert.equal(out.text, '好'); assert.equal(out.finish, 'STOP');
});
test('乾淨結束但沒有 finishReason：finish 為空（上層據此重試）', async () => {
  const body = new ReadableStream({ start(c) { c.enqueue(enc.encode('data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: '半' }] } }] }) + '\n\n')); c.close(); } });
  const out = await consumeGeminiSse(new Response(body), {});
  assert.equal(out.finish, '');
});
