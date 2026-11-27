import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWakeLock, getWakeLockApi } from '../../js/wake-lock.js';

test('不支援 Wake Lock 時 request 靜默回傳 null', async () => {
  assert.equal(getWakeLockApi({}), null);
  const wl = createWakeLock(() => null);
  assert.equal(await wl.request(), null);
  assert.equal(wl.isHeld(), false);
});

test('request／release 以及隱藏時釋放、回到前景且應持有時再申請', async () => {
  const released = [];
  let reqs = 0;
  const fake = {
    request: async () => {
      reqs++;
      const lock = { released: false, release: async () => { lock.released = true; released.push(reqs); } };
      return lock;
    },
  };
  const wl = createWakeLock(() => fake);
  await wl.request();
  assert.equal(wl.isHeld(), true);
  assert.equal(reqs, 1);
  await wl.onVisibilityChange('hidden', true);
  assert.equal(wl.isHeld(), false);
  assert.equal(released.length, 1);
  await wl.onVisibilityChange('visible', true);
  assert.equal(wl.isHeld(), true);
  assert.equal(reqs, 2);
  await wl.onVisibilityChange('visible', false);
  assert.equal(reqs, 2); // 暫停時不重新申請
  await wl.release();
  assert.equal(wl.isHeld(), false);
});
