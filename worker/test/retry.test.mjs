import assert from 'node:assert/strict';
import { test } from 'node:test';
import { retryDelayMs, maxTriesFor, isRateLimitMsg } from '../src/retry.js';
import { isQuotaError } from '../../js/ai-chain.js';

const MSG = 'Gemini 429：Rate limit exceeded for model gemini-3.5-transcribe (limit: 10000 input tokens per minute on Tier 1). Please retry in 39s or upgrade your tier';
test('429 每分鐘上限：依「retry in Ns」等待並多給幾次機會', () => {
  assert.ok(isRateLimitMsg(MSG));
  assert.equal(retryDelayMs(MSG, 1), 42000);
  assert.equal(maxTriesFor(MSG), 6);
  assert.equal(maxTriesFor('Gemini 500：internal'), 3);
  assert.equal(retryDelayMs('Gemini 503：overloaded', 2), 30000);
  assert.equal(retryDelayMs('retry in 9999s', 1), 120000);
});
test('每分鐘上限不是「額度用完」（不會切到別家、也不會停下來）', () => {
  assert.equal(isQuotaError('gemini', 429, 'Quota exceeded for metric generate_content_requests_per_minute, limit: 15 per minute. Please retry in 21s'), false);
  assert.equal(isQuotaError('gemini', 429, MSG), false);
  // 真的用完（每日或帳單）仍然是額度不足
  assert.equal(isQuotaError('gemini', 429, 'You exceeded your current quota, please check your plan and billing details.'), true);
  assert.equal(isQuotaError('gemini', 429, 'Quota exceeded for metric requests_per_day limit: 1500 per day'), true);
});
