import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shouldHealShell } from '../../js/update-check.js';
import { trace, readTrace, clearTrace } from '../../js/trace.js';

test('shouldHealShell：版本不同才要換，同一目標只試一次', () => {
  assert.equal(shouldHealShell({ local: '0.26.0', remote: '0.26.1' }), '0.26.1');
  assert.equal(shouldHealShell({ local: '0.26.1', remote: '0.26.1' }), '');
  assert.equal(shouldHealShell({ local: '0.26.0', remote: '0.26.1', triedFor: '0.26.1' }), '');
  assert.equal(shouldHealShell({ local: '0.26.0', remote: '', page: 'v0.26.1' }), '0.26.1');
  assert.equal(shouldHealShell({ local: '0.26.0' }), '');
  assert.equal(shouldHealShell({ local: 'v0.26.1', remote: '0.26.1' }), '');
});

function mem() { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; }
test('trace：只留最近 40 筆，可清除，壞資料不會丟錯', () => {
  const s = mem();
  for (let i = 0; i < 55; i++) trace('步驟' + i, s);
  const l = readTrace(s);
  assert.equal(l.length, 40);
  assert.match(l[39], /步驟54$/);
  clearTrace(s);
  assert.deepEqual(readTrace(s), []);
  s.setItem('rt.trace', '{壞掉');
  assert.deepEqual(readTrace(s), []);
});

import { sharedOriginalOf } from '../../js/orig-upload.js';
import { friendlyWithReason, friendlyErrorMessage, GENERIC_FAIL } from '../../js/friendly-error.js';

test('sharedOriginalOf：已分享到雲端、尚未開始辨識的舊錄音改用雲端原檔', () => {
  const base = { serverId: 'm1', collab: true, stages: {}, audio: { name: 'a.m4a', size: 43, duration: 5000, mode: 'whole', serverFileId: 'f1', shareConfirmed: true } };
  assert.deepEqual(sharedOriginalOf(base), { fileId: 'f1', size: 43, sha256: '', compressed: false });
  assert.equal(sharedOriginalOf({ ...base, collab: false }), null);
  assert.equal(sharedOriginalOf({ ...base, stages: { raw: [null, 'x'] } }), null, '已有逐字稿結果就不動');
  assert.equal(sharedOriginalOf({ ...base, jobs: { raw0L: { id: 'j' } } }), null);
  assert.equal(sharedOriginalOf({ ...base, audio: { ...base.audio, cloud: { state: 'done' } } }), null);
  assert.equal(sharedOriginalOf({ ...base, audio: { ...base.audio, shareConfirmed: false } }), null);
  const orig = sharedOriginalOf({ ...base, audio: { ...base.audio, mode: 'chunks', origServerFileId: 'o1', origShareConfirmed: true } });
  assert.equal(orig.fileId, 'o1');
  assert.equal(sharedOriginalOf({ ...base, audio: { ...base.audio, mode: 'chunks' } }).compressed, true);
});

test('friendlyWithReason：看不出原因時附上實際原因，且不洩漏網址或金鑰', () => {
  const e = Object.assign(new Error('Gemini 400：bad thing at https://x.y/z?key=AIzaSyABCDEFGHIJKLMN'), { status: 400 });
  const m = friendlyWithReason(e);
  assert.ok(m.startsWith(GENERIC_FAIL));
  assert.match(m, /原因：HTTP 400 Gemini 400/);
  assert.doesNotMatch(m, /https?:|AIza/);
  assert.equal(friendlyWithReason(new Error('Failed to fetch')), friendlyErrorMessage(new Error('Failed to fetch')));
  assert.match(friendlyWithReason(new Error('User location is not supported for the API use.')), /地區/);
});

import { uploadRateText } from '../../js/orig-upload.js';
test('uploadRateText：速度與剩餘時間', () => {
  assert.equal(uploadRateText(0, 100, 0, 5000), '');
  assert.equal(uploadRateText(10, 100, 0, 1000), '', '剛開始不顯示');
  assert.match(uploadRateText(10 * 1048576, 40 * 1048576, 0, 10000), /1\.0 MB\/s・剩約 30 秒/);
  assert.match(uploadRateText(300 * 1024, 40 * 1048576, 0, 10000), /KB\/s・剩約 \d+ 分/);
});
