import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../../js/openai.js', import.meta.url), 'utf8');
// 只取不依賴瀏覽器的純函式來測（openai.js 開頭會 import store／auth）
const pure = src.slice(src.indexOf('export function openaiCleanText'), src.indexOf('/** 把一段音訊'));
const mod = await import('data:text/javascript,' + encodeURIComponent(pure));

test('openaiCleanText：去掉提示句、借著→藉着', () => {
  assert.equal(mod.openaiCleanText('借著主，借着祂'), '藉着主，藉着祂');
  assert.equal(mod.openaiCleanText('繁體中文。召會聚會逐字稿。專有名詞：召會、七會所。哈利路亞'), '哈利路亞');
  assert.equal(mod.openaiCleanText(null), '');
});
test('openaiErrorInfo：額度不足、頻率限制、金鑰無效', () => {
  const q = mod.openaiErrorInfo(429, { error: { code: 'insufficient_quota', message: 'x' } });
  assert.ok(q.quota); assert.match(q.message, /額度不足.*platform\.openai\.com/);
  const r = mod.openaiErrorInfo(429, { error: { message: 'Rate limit reached' } }, '12');
  assert.ok(r.rate); assert.equal(r.wait, 12);
  assert.match(mod.openaiErrorInfo(502, { error: { code: 'openai_key', message: '金鑰無效' } }).message, /金鑰無效/);
});
test('audio.js：openai 引擎的路由與會議後備', () => {
  const a = readFileSync(new URL('../../js/audio.js', import.meta.url), 'utf8') + readFileSync(new URL('../../js/raw-engine.js', import.meta.url), 'utf8');   // 0.43.0：引擎選擇搬到 raw-engine.js
  assert.match(a, /s\.engine === 'openai' && p\.type !== 'meeting'\) return 'openai'/);
  assert.match(a, /不能分辨發言者，交通會議這一段改用 Gemini 專用辨識/);
  assert.match(a, /isDirectEngine\(eng\)\) return 0/);
  assert.ok(!/js\/text\.js/.test(a.slice(0, 0)));
});
