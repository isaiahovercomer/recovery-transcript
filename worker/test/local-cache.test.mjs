import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isTempBlobKey, cachesToClear, clearLocalCaches, MODEL_CACHE } from '../../js/local-cache.js';

test('isTempBlobKey：只標示降噪斷點與未完成錄音片段', () => {
  assert.equal(isTempBlobKey('dfn:abc:0'), true);
  assert.equal(isTempBlobKey('rec:p123:0:1'), true);
  assert.equal(isTempBlobKey('p123:proc'), false);
  assert.equal(isTempBlobKey('p123:chunk:0'), false);
  assert.equal(isTempBlobKey('photo:1'), false);
});

test('cachesToClear：只刪模型快取，不動 shell 與語料', () => {
  assert.deepEqual(
    cachesToClear(['shell-0.24.1', 'corpus-v1', MODEL_CACHE, 'models-old']),
    [MODEL_CACHE, 'models-old'],
  );
});

test('clearLocalCaches：清模型與暫存，不碰聚會 blob；錄音中略過 rec:', async () => {
  const deletedCaches = [];
  const removed = [];
  let discarded = false;
  const cachesApi = {
    keys: async () => ['shell-0.24.1', 'corpus-v1', MODEL_CACHE],
    delete: async n => { deletedCaches.push(n); },
  };
  const r = await clearLocalCaches({
    cachesApi,
    listBlobKeys: async () => ['dfn:x:0', 'rec:p1:0:0', 'p1:proc', 'p1:c0'],
    removeBlob: async k => { removed.push(k); },
    clearDfnCheckpoints: async () => {},
    discardUnfinished: async () => { discarded = true; },
    recordingActive: () => false,
  });
  assert.deepEqual(deletedCaches, [MODEL_CACHE]);
  assert.deepEqual(removed.sort(), ['dfn:x:0', 'rec:p1:0:0']);
  assert.equal(discarded, true);
  assert.equal(r.caches, 1);
  assert.equal(r.blobs, 2);
  assert.equal(r.unfinished, true);

  const removed2 = [];
  let discarded2 = false;
  const r2 = await clearLocalCaches({
    cachesApi: { keys: async () => [], delete: async () => {} },
    listBlobKeys: async () => ['dfn:x:0', 'rec:p1:0:0', 'p1:proc'],
    removeBlob: async k => { removed2.push(k); },
    discardUnfinished: async () => { discarded2 = true; },
    recordingActive: () => true,
  });
  assert.deepEqual(removed2, ['dfn:x:0']);
  assert.equal(discarded2, false);
  assert.equal(r2.skippedRecording, true);
  assert.equal(r2.unfinished, false);
});
