import assert from 'node:assert/strict';
import { test } from 'node:test';
import { errorSetsOfflineBanner, isBrowserOnline } from '../../js/net-resume.js';

test('仍在線時，網路錯誤或 5xx 不應顯示「離線中」橫幅', () => {
  assert.equal(errorSetsOfflineBanner('Failed to fetch', true), false);
  assert.equal(errorSetsOfflineBanner('NetworkError when attempting to fetch resource.', true), false);
  assert.equal(errorSetsOfflineBanner(Object.assign(new Error('HTTP 502'), { status: 502 }), true), false);
  assert.equal(errorSetsOfflineBanner(Object.assign(new Error('逾時'), { timeout: true }), true), false);
});

test('瀏覽器判定離線且錯誤像網路問題時，才顯示離線橫幅', () => {
  assert.equal(errorSetsOfflineBanner('Failed to fetch', false), true);
  assert.equal(errorSetsOfflineBanner(Object.assign(new Error('連線不穩'), { network: true }), false), true);
  assert.equal(errorSetsOfflineBanner(Object.assign(new Error('HTTP 502'), { status: 502 }), false), true);
});

test('paintBlocks is not defined 這類程式錯誤，不論是否離線都不是離線橫幅', () => {
  const msg = '發生錯誤：paintBlocks is not defined。若按了沒反應，請到「設定」最下方查看操作紀錄。';
  assert.equal(errorSetsOfflineBanner(msg, true), false);
  assert.equal(errorSetsOfflineBanner(msg, false), false);
  assert.equal(errorSetsOfflineBanner(new Error('paintBlocks is not defined'), false), false);
});

test('非瀏覽器環境 isBrowserOnline 視為在線', () => {
  assert.equal(isBrowserOnline(), true);
  assert.equal(errorSetsOfflineBanner('Failed to fetch'), false);
});
