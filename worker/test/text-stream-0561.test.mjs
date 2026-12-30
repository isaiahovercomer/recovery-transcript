// 0.56.1：歸納總結用串流、逾時的那家過一會兒再試；語料備援；只給自己的連結
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readTextStream } from '../../js/text-stream.js';
import { friendlyErrorMessage } from '../../js/friendly-error.js';
import { shareLinkInfo } from '../../js/share-link.js';
import { CORPUS_BASES } from '../../js/text.js';

const sse = (list, { gap = 0, cut = 7 } = {}) => new Response(new ReadableStream({ async start(c) {
  const b = new TextEncoder().encode(list.map(d => `event: x\ndata: ${typeof d === 'string' ? d : JSON.stringify(d)}\n\n`).join(''));
  for (let i = 0; i < b.length; i += cut) { if (gap) await new Promise(r => setTimeout(r, gap)); try { c.enqueue(b.slice(i, i + cut)); } catch { return; } }
  try { c.close(); } catch { /* 已取消 */ }
} }));
const C = (...t) => [{ type: 'message_start' }, { type: 'ping' }, ...t.map(x => ({ type: 'content_block_delta', delta: { type: 'text_delta', text: x } })), { type: 'message_delta', delta: { stop_reason: 'end_turn' } }];

test('Claude、OpenAI 串流：中文字被切在中間也組得回來', async () => {
  const seen = []; const a = await readTextStream(sse(C('會議', '紀要'), {}), 'claude', { onText: t => seen.push(t) });
  assert.deepEqual(a, { text: '會議紀要', finish: 'end_turn' }); assert.equal(seen.at(-1), '會議紀要');
  const b = await readTextStream(sse([{ choices: [{ delta: { role: 'assistant' } }] }, { choices: [{ delta: { content: '總結' } }] }, { choices: [{ delta: {}, finish_reason: 'stop' }] }, { choices: [], usage: {} }, '[DONE]']), 'openai');
  assert.deepEqual(b, { text: '總結', finish: 'stop' });
});
test('傳到一半斷線、太久沒資料、串流中回錯誤：都算失敗，不收下半份', async () => {
  await assert.rejects(readTextStream(sse(C('半份').slice(0, 3)), 'claude'), e => e.timeout && /斷了/.test(e.message));
  await assert.rejects(readTextStream(sse(C('慢'), { gap: 200, cut: 5 }), 'claude', { idleMs: 40 }), e => e.timeout && e.status === 524);
  await assert.rejects(readTextStream(sse([{ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }]), 'claude'), e => e.sse && e.status === 529);
});
test('每一家都沒成功時，照實寫出各家原因', () => {
  const m = 'AI 都沒有成功：Claude 逾時或忙碌、OpenAI 逾時或忙碌、Gemini 額度用完，也沒有其他可以改用的 AI。';
  assert.equal(friendlyErrorMessage(new Error(m)), m);
});
test('語料備援不再指向已搬家、只剩轉址頁的 github.io', () => {
  assert.equal(CORPUS_BASES.length, 2); assert.ok(CORPUS_BASES.every(b => !/github\.io/.test(b) && b.endsWith('/data/')));
});
test('只給自己：有雲端那一份就有自己開的連結；別人的私密聚會沒有', () => {
  const r = shareLinkInfo({ serverId: 'm1', serverMine: true }, 'https://x.example/?a=1#/p/abc/audio');
  assert.ok(r.own && r.canCopy && !r.ok); assert.equal(r.url, 'https://x.example/#/c/m1');
  assert.equal(shareLinkInfo({ serverId: 'm1', serverMine: false }, 'https://x.example/').canCopy, false);
});
test('歸納總結走串流', () => { assert.match(readFileSync(new URL('../../js/audio.js', import.meta.url), 'utf8'), /P\.minutes\([\s\S]{0,300}stream: true/); });
test('Gemini「每月花費上限」算額度用完、直接換下一家，不要一直等', async () => {
  const { classifyAiError } = await import('../../js/ai-limits.js');
  assert.equal(classifyAiError({ status: 429, message: 'Gemini 429：Your project has exceeded its monthly spending cap' }).kind, 'quota');
  assert.equal(classifyAiError({ status: 429, message: 'Quota exceeded per minute, please retry in 20s' }).kind, 'rate');
});
