import assert from 'node:assert/strict';
import { test } from 'node:test';
import { friendlyErrorMessage, isRequestTooLarge, textTimeoutMs, textMaxTimeoutMs, inputTextLength } from '../../js/friendly-error.js';

const GROQ_TPM = "Groq：Request too large for model 'openai/gpt-oss-120b' in organization 'org_abc123' service tier 'on_demand' on tokens per minute (TPM): Limit 8000, Requested 15220. Please reduce the length or try a different model.";

test('常見 API 英文錯誤會收成一句繁體中文，不露出 org、網址或原文', () => {
  const too = friendlyErrorMessage(GROQ_TPM);
  assert.match(too, /太長|上限/);
  assert.ok(!/org_|15220|gpt-oss|Please reduce/i.test(too));
  assert.ok(isRequestTooLarge(GROQ_TPM));
  assert.ok(isRequestTooLarge(Object.assign(new Error(GROQ_TPM), { tooLarge: true })));

  const quota = friendlyErrorMessage(Object.assign(new Error('Groq 額度不足：credit balance too low'), { quota: true, status: 402 }));
  assert.match(quota, /額度/);
  assert.ok(!/credit balance/i.test(quota));

  const rpm = friendlyErrorMessage(Object.assign(new Error('Rate limit reached'), { status: 429 }));
  assert.match(rpm, /模型冷卻中（頻率限制）/);
  assert.ok(!/Rate limit/i.test(rpm));

  const to = friendlyErrorMessage(Object.assign(new Error('Gemini 等待回應超過 85 秒（逾時）'), { timeout: true, status: 524 }));
  assert.match(to, /逾時/);
  assert.ok(!/Gemini 等待/i.test(to) || to.length < 30);

  const net = friendlyErrorMessage(Object.assign(new Error('Failed to fetch'), { network: true }));
  assert.match(net, /網路/);
  assert.ok(!/Failed to fetch/i.test(net));

  const key = friendlyErrorMessage(Object.assign(new Error('API key not valid. Please pass a valid API key.'), { status: 401 }));
  assert.match(key, /金鑰/);
  assert.ok(!/API key/i.test(key));

  const unk = friendlyErrorMessage(new Error('ECONNRESET socket hang up at https://api.example.com/v1'));
  assert.match(unk, /再試一次|沒有完成|網路|問題/);
  assert.ok(!/ECONNRESET|example.com/i.test(unk));
});

test('已經是簡短中文的提示會原樣保留（補句號）', () => {
  assert.equal(friendlyErrorMessage('還沒有可以翻譯的逐字稿'), '還沒有可以翻譯的逐字稿。');
  assert.equal(friendlyErrorMessage('已取消'), '已取消。');
});

test('文字逾時依字數落在合理範圍，遠短於 85 秒', () => {
  assert.ok(textTimeoutMs(400, 'translate') >= 35000 && textTimeoutMs(400, 'translate') <= 45000);
  assert.ok(textTimeoutMs(24000, 'translate') <= 45000);
  assert.equal(textMaxTimeoutMs(24000, 'translate'), 300000);
  assert.ok(textMaxTimeoutMs(400, 'text') >= 180000);
  assert.ok(textTimeoutMs(200, 'extract') >= 20000 && textTimeoutMs(200, 'extract') <= 25000);
  assert.ok(textTimeoutMs(99999, 'text') <= 45000);
  assert.ok(textTimeoutMs(0, 'text') >= 25000);
  assert.equal(inputTextLength([{ text: 'abcd' }, { text: 'ef' }], 'sys'), 9);
});
