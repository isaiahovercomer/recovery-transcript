// 分段核對：一行開頭是標點（。？！；）時，斷句不能把它吃掉，否則整段「分段核對失敗：文字有變動」
import test from 'node:test';
import assert from 'node:assert/strict';
import { splitSentences } from '../../js/text.js';
import { corePara } from '../../js/stages-core.js';

const strip = x => x.replace(/\s+/g, '');

test('斷句：開頭、整行的標點都不會掉', () => {
  for (const t of ['。你好', '你好。\n。再見', 'A。\n\n？嗎', '？', '！！', '；」…', '？、', '好？！」。']) {
    assert.equal(strip(splitSentences(t).join('')), strip(t), JSON.stringify(t));
  }
  assert.deepEqual(splitSentences('。你好。再見？！'), ['。你好。', '再見？！']);
});

test('斷句：隨機字元 20000 組都一字不差', () => {
  const al = ['你', '好', '。', '！', '？', '；', '!', '?', '」', '』', '”', '「', '，', '、', ' ', '\n', '　', '…', '：', '"', '.', 'A'];
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let n = 0; n < 20000; n++) {
    let t = ''; const L = 1 + Math.floor(rnd() * 8);
    for (let i = 0; i < L; i++) t += al[Math.floor(rnd() * al.length)];
    assert.equal(strip(splitSentences(t).join('')), strip(t), JSON.stringify(t));
  }
});

test('corePara：這一段開頭是標點也能分段成功', async () => {
  const src = '。我們來讀經。主是靈。\n？你看見了嗎？';
  const p = { type: 'message', stages: { raw: [src], clean: [src] } };
  const ai = { generateJSON: async () => ({ data: { starts: [3] } }) };
  await corePara(p, 0, { ai, cfg: { models: { light: 'x' } } });
  assert.equal(strip(p.stages.para[0]), strip(src));
});
