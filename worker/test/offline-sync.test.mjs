import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  makeQueueItem, upsertQueue, sortQueue, queueKey, retryDelay,
  isBlockedByShare, shouldSkipHeldWork, pendingItems, pendingCategoryCount,
  offlineStatusText, restoreBannerText, offlineHintText, aiWaitText,
  processNext, processAll, resetQueueSeq,
  configureOfflineSync, enqueueSync, loadQueue, flushSyncQueue, getMemoryQueue,
  _resetOfflineSyncForTests,
} from '../../js/offline-sync.js';
import { syncWorkOnOpen, shouldHoldWorkPush } from '../../js/collab-work.js';

const memStore = () => {
  const map = new Map();
  return {
    list: async () => [...map.values()],
    put: async item => { map.set(item.id, { ...item }); },
    remove: async id => { map.delete(id); },
    _map: map,
  };
};

test('upsert 同一 key 去重，保留原先順序', () => {
  resetQueueSeq();
  const a = makeQueueItem({ type: 'work', projectId: 'p1', payload: { text: '舊' }, now: 10 });
  const b = makeQueueItem({ type: 'photo', projectId: 'p1', entityKey: 'ph1', payload: { name: '圖' }, now: 20 });
  let q = upsertQueue([], a);
  q = upsertQueue(q, b);
  const a2 = makeQueueItem({ type: 'work', projectId: 'p1', payload: { text: '新' }, now: 30 });
  q = upsertQueue(q, a2);
  assert.equal(q.length, 2);
  assert.equal(q[0].id, a.id);
  assert.equal(q[0].createdAt, 10);
  assert.equal(q[0].payload.text, '新');
  assert.equal(q[1].id, b.id);
});

test('恢復順序：share → audio → photo → work → meta → ai，同類型依建立時間', () => {
  resetQueueSeq();
  const items = [
    makeQueueItem({ type: 'ai', projectId: 'p1', now: 1 }),
    makeQueueItem({ type: 'work', projectId: 'p1', now: 2 }),
    makeQueueItem({ type: 'photo', projectId: 'p1', entityKey: 'b', now: 4 }),
    makeQueueItem({ type: 'photo', projectId: 'p1', entityKey: 'a', now: 3 }),
    makeQueueItem({ type: 'meta', projectId: 'p1', now: 5 }),
    makeQueueItem({ type: 'audio', projectId: 'p1', now: 6 }),
    makeQueueItem({ type: 'share', projectId: 'p1', now: 7 }),
  ];
  assert.deepEqual(sortQueue(items).map(x => x.type + (x.entityKey || '')), ['share', 'audio', 'photoa', 'photob', 'work', 'meta', 'ai']);
});

test('離線刪除檔案排在分享之後、上傳之前，連線後才送到伺服器', () => {
  const items = [
    makeQueueItem({ type: 'audio', projectId: 'p1', now: 3 }),
    makeQueueItem({ type: 'filedel', projectId: 'p1', entityKey: 'f1', payload: { meetingId: 'm1', fileId: 'f1' }, now: 2 }),
    makeQueueItem({ type: 'share', projectId: 'p1', now: 1 }),
  ];
  assert.deepEqual(sortQueue(items).map(x => x.type), ['share', 'filedel', 'audio']);
});


test('同一場未完成的公開切換會擋住後續上傳', () => {
  const share = makeQueueItem({ type: 'share', projectId: 'p1', now: 1 });
  const audio = makeQueueItem({ type: 'audio', projectId: 'p1', now: 2 });
  const other = makeQueueItem({ type: 'audio', projectId: 'p2', now: 3 });
  assert.equal(isBlockedByShare(audio, [share, audio]), true);
  assert.equal(isBlockedByShare(share, [share, audio]), false);
  assert.equal(isBlockedByShare(other, [share, audio, other]), false);
});

test('重試間隔隨次數遞增，且有上限', () => {
  assert.equal(retryDelay(1), 1000);
  assert.equal(retryDelay(2), 2000);
  assert.equal(retryDelay(3), 4000);
  assert.equal(retryDelay(10, { cap: 30000 }), 30000);
});

test('離線與恢復的狀態文案', () => {
  assert.equal(offlineStatusText(3), '離線，有 3 項待同步');
  assert.equal(offlineStatusText(0), '離線中');
  assert.equal(restoreBannerText(2), '已恢復連線，正在同步 2 項');
  assert.equal(offlineHintText(), '離線中，變更會先存在這台裝置');
  assert.equal(aiWaitText(), '將在恢復連線後進行');
  const q = [
    makeQueueItem({ type: 'audio', projectId: 'p1', now: 1 }),
    makeQueueItem({ type: 'photo', projectId: 'p1', entityKey: 'a', now: 2 }),
    makeQueueItem({ type: 'photo', projectId: 'p1', entityKey: 'b', now: 3 }),
    makeQueueItem({ type: 'work', projectId: 'p1', now: 4 }),
  ];
  assert.equal(pendingCategoryCount(q, 'p1'), 3);
  assert.equal(pendingCategoryCount(q, 'p2'), 0);
});

test('processNext 依序送出；網路錯誤會留下並計次，稍後重試', async () => {
  resetQueueSeq();
  const items = [
    makeQueueItem({ type: 'audio', projectId: 'p1', now: 1 }),
    makeQueueItem({ type: 'work', projectId: 'p1', now: 2 }),
  ];
  const sent = [];
  let online = true;
  let workFails = 1;
  const run = async item => {
    if (item.type === 'work' && workFails > 0) { workFails--; throw Object.assign(new Error('Failed to fetch'), { network: true }); }
    sent.push(item.type);
  };
  const r1 = await processNext(items, { isOnline: () => online, isNetError: e => !!e.network, run });
  assert.equal(r1.action, 'done');
  assert.equal(r1.item.type, 'audio');
  const r2 = await processNext(r1.items, { isOnline: () => online, isNetError: e => !!e.network, run });
  assert.equal(r2.action, 'retry');
  assert.equal(r2.item.type, 'work');
  assert.equal(r2.item.attempts, 1);
  assert.equal(r2.item.status, 'retry');
  assert.ok(r2.waitMs >= 1000);
  const r3 = await processNext(r2.items, { isOnline: () => online, isNetError: e => !!e.network, run });
  assert.equal(r3.action, 'done');
  assert.deepEqual(sent, ['audio', 'work']);
  assert.equal(r3.items.length, 0);
});

test('share 失敗時同場的檔案不會先送出；其他場次可繼續', async () => {
  resetQueueSeq();
  const items = [
    makeQueueItem({ type: 'share', projectId: 'p1', now: 1 }),
    makeQueueItem({ type: 'audio', projectId: 'p1', now: 2 }),
    makeQueueItem({ type: 'audio', projectId: 'p2', now: 3 }),
  ];
  const sent = [];
  const r = await processAll(items, {
    isOnline: () => true,
    isNetError: e => !!e.network,
    run: async item => {
      if (item.type === 'share') throw Object.assign(new Error('offline'), { network: true });
      sent.push(item.projectId + item.type);
    },
  });
  assert.deepEqual(sent, ['p2audio']);
  const share = r.items.find(x => x.type === 'share');
  assert.equal(share && share.status, 'retry');
  assert.equal(share.attempts, 1);
  assert.equal(r.items.some(x => x.type === 'audio' && x.projectId === 'p1'), true);
  assert.equal(r.items.some(x => x.type === 'audio' && x.projectId === 'p2'), false);
});

test('衝突打住：work 項目標記 held，不會自動再送出，直到 hold 解除', async () => {
  resetQueueSeq();
  const p = {
    id: 'p1', collab: true, serverId: 's1',
    outline: { text: '本機未上傳', lang: 'zh', withVerses: false },
    workSyncedAt: 1, workSyncedSig: 'old',
  };
  const remote = { outline: { text: '伺服器較新', lang: 'zh' }, updatedAt: 9, rev: 4 };
  const r0 = await syncWorkOnOpen(p, remote, { pushWork: async () => { throw new Error('不該推'); }, saveProject: async () => {} });
  assert.equal(r0.action, 'conflict');
  assert.equal(shouldHoldWorkPush(p), true);
  const work = makeQueueItem({ type: 'work', projectId: 'p1', now: 1 });
  let pushed = 0;
  const r1 = await processAll([work], {
    isOnline: () => true,
    getProject: async () => p,
    run: async () => { pushed++; },
  });
  assert.equal(pushed, 0);
  assert.equal(r1.items[0].status, 'held');
  p.workHoldSig = '';
  const r2 = await processAll(r1.items, {
    isOnline: () => true,
    getProject: async () => p,
    run: async () => { pushed++; },
  });
  assert.equal(pushed, 1);
  assert.equal(r2.items.length, 0);
});

test('run 回傳 hold 時標記衝突、不刪項目', async () => {
  resetQueueSeq();
  const work = makeQueueItem({ type: 'work', projectId: 'p1', now: 1 });
  const r = await processNext([work], { isOnline: () => true, run: async () => ({ hold: true }) });
  assert.equal(r.action, 'held');
  assert.equal(r.items[0].status, 'held');
  assert.equal(r.items.length, 1);
});

test('佇列可持久化並在恢復後依序送出', async () => {
  _resetOfflineSyncForTests();
  const store = memStore();
  const sent = [];
  let online = false;
  configureOfflineSync({
    store,
    isOnline: () => online,
    isNetError: e => !!e.network,
    run: async item => { sent.push(item.type); },
  });
  await enqueueSync({ type: 'meta', projectId: 'p1', payload: { title: 'A' } });
  await enqueueSync({ type: 'audio', projectId: 'p1' });
  await enqueueSync({ type: 'audio', projectId: 'p1', payload: { v: 2 } }); // 去重
  assert.equal((await store.list()).length, 2);
  assert.equal(getMemoryQueue().length, 2);
  const rOff = await flushSyncQueue();
  assert.equal(rOff.action, 'offline');
  assert.equal(sent.length, 0);
  online = true;
  const rOn = await flushSyncQueue();
  assert.deepEqual(sent, ['audio', 'meta']);
  assert.equal(rOn.items.length, 0);
  assert.equal((await store.list()).length, 0);
  // 模擬重新開啟：從 store 再載入（此時已空）
  _resetOfflineSyncForTests();
  const store2 = memStore();
  await store2.put(makeQueueItem({ type: 'work', projectId: 'p1', now: 5, id: 'keep' }));
  configureOfflineSync({ store: store2, isOnline: () => true, run: async item => { sent.push(item.type); } });
  const loaded = await loadQueue();
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].id, 'keep');
  await flushSyncQueue();
  assert.equal((await store2.list()).length, 0);
  _resetOfflineSyncForTests();
});

test('queueKey 穩定', () => {
  assert.equal(queueKey({ type: 'photo', projectId: 'p1', entityKey: 'a' }), 'photo:p1:a');
  assert.equal(pendingItems([{ status: 'done' }, { status: 'pending' }]).length, 1);
  assert.equal(shouldSkipHeldWork({ type: 'audio' }, { workHoldSig: 'x' }), false);
});
