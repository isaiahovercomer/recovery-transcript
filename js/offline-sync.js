// 離線優先：把需上傳的變更排進持久化佇列，連線恢復後依序送出並重試。
import { shouldHoldWorkPush } from './collab-work.js';
import { isTransientNetError } from './net-resume.js';

export const TYPE_ORDER = { share: 0, filedel: 0.5, audio: 1, photo: 2, work: 3, meta: 4, ai: 5, origup: 6 };

let seq = 0;
export function resetQueueSeq() { seq = 0; }

export function queueKey({ type, projectId, entityKey = '' } = {}) {
  return [type, projectId, entityKey].filter(x => x != null && x !== '').join(':');
}

export function makeQueueItem({ type, projectId, entityKey = '', payload = {}, now = Date.now(), id } = {}) {
  const key = queueKey({ type, projectId, entityKey });
  return {
    id: id || ('q' + now.toString(36) + '-' + (++seq)),
    key, type, projectId, entityKey: entityKey || '',
    payload: payload || {},
    createdAt: now, updatedAt: now,
    attempts: 0, status: 'pending', lastError: '',
  };
}

/** 同一 key 只保留一筆：更新內容、維持原先順序（createdAt／id）。 */
export function upsertQueue(items, incoming) {
  const list = Array.isArray(items) ? items.slice() : [];
  const i = list.findIndex(x => x.key === incoming.key && x.status !== 'done');
  if (i < 0) {
    list.push(incoming);
    return list;
  }
  const prev = list[i];
  list[i] = {
    ...prev,
    payload: incoming.payload,
    updatedAt: incoming.updatedAt || incoming.createdAt || Date.now(),
    status: 'pending',
    lastError: '',
  };
  return list;
}

export function sortQueue(items) {
  return (items || []).slice().sort((a, b) => {
    const ao = TYPE_ORDER[a.type] ?? 9, bo = TYPE_ORDER[b.type] ?? 9;
    if (ao !== bo) return ao - bo;
    if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
    return String(a.id).localeCompare(String(b.id));
  });
}

export function retryDelay(attempts, { base = 1000, cap = 30000 } = {}) {
  const n = Math.max(0, Number(attempts) || 0);
  return Math.min(cap, base * Math.pow(2, Math.max(0, n - 1)));
}

export function isBlockedByShare(item, items) {
  if (!item || item.type === 'share') return false;
  return (items || []).some(x => x.type === 'share' && x.projectId === item.projectId && (x.status === 'pending' || x.status === 'retry') && x.id !== item.id);
}

export function shouldSkipHeldWork(item, project) {
  if (!item || item.type !== 'work') return false;
  return shouldHoldWorkPush(project);
}

export function pendingItems(items) {
  return (items || []).filter(x => x.status === 'pending' || x.status === 'retry' || x.status === 'held');
}

/** 狀態列的「項」以類別計，與雲端列一致。 */
export function pendingCategoryCount(items, projectId) {
  const list = pendingItems(items).filter(x => !projectId || x.projectId === projectId);
  const kinds = new Set();
  for (const x of list) {
    if (x.type === 'photo') kinds.add('photo');
    else if (x.type === 'audio' || x.type === 'origup') kinds.add('audio');
    else if (x.type === 'work' || x.type === 'meta') kinds.add('work');
    else kinds.add(x.type);
  }
  return kinds.size;
}

export function offlineStatusText(count) {
  const n = Number(count) || 0;
  return n > 0 ? `離線，有 ${n} 項待同步` : '離線中';
}

export function restoreBannerText(count) {
  const n = Number(count) || 0;
  return n > 0 ? `已恢復連線，正在同步 ${n} 項` : '已恢復連線';
}

export function offlineHintText() {
  return '離線中，變更會先存在這台裝置';
}

export function aiWaitText() {
  return '將在恢復連線後進行';
}

/**
 * 處理佇列中下一個可執行項目。
 * run(item) 成功則移除；回傳 { hold: true } 則標記 held（衝突打住，不刪）。
 * 網路錯誤：attempts+1，停止本輪（稍後重試）。
 */
export async function processNext(items, deps = {}) {
  const list = (items || []).map(x => ({ ...x }));
  if (deps.isOnline && !deps.isOnline()) return { items: list, action: 'offline' };
  const skip = deps.skipIds || new Set();
  const ordered = sortQueue(list.filter(x => (x.status === 'pending' || x.status === 'retry' || x.status === 'held') && !skip.has(x.id)));
  for (const item of ordered) {
    const live = list.find(x => x.id === item.id);
    if (!live) continue;
    if (isBlockedByShare(live, list)) continue;
    const project = deps.getProject ? await deps.getProject(live.projectId) : null;
    if (shouldSkipHeldWork(live, project)) {
      live.status = 'held';
      continue;
    }
    if (live.status === 'held') live.status = 'pending';
    try {
      const r = deps.run ? await deps.run(live, project) : null;
      if (r && r.hold) {
        live.status = 'held';
        live.lastError = 'conflict';
        return { items: list, action: 'held', item: live };
      }
      const next = list.filter(x => x.id !== live.id);
      return { items: next, action: 'done', item: live };
    } catch (e) {
      live.attempts = (live.attempts || 0) + 1;
      live.lastError = (e && e.message) || String(e);
      live.updatedAt = deps.now ? deps.now() : Date.now();
      const net = deps.isNetError ? deps.isNetError(e) : isTransientNetError(e, { online: deps.isOnline && deps.isOnline() });
      if (net || (deps.isOnline && !deps.isOnline())) {
        live.status = 'retry';
        return { items: list, action: 'retry', item: live, error: e, waitMs: retryDelay(live.attempts) };
      }
      live.status = 'failed';
      return { items: list, action: 'failed', item: live, error: e };
    }
  }
  return { items: list, action: 'empty' };
}

export async function processAll(items, deps = {}) {
  let cur = items || [];
  const done = [];
  const skipIds = new Set();
  let last = { action: 'empty' };
  for (let i = 0; i < 50; i++) {
    const r = await processNext(cur, { ...deps, skipIds });
    cur = r.items;
    last = r;
    if (r.action === 'done') { done.push(r.item); continue; }
    if (r.action === 'held' || r.action === 'failed') { if (r.item) skipIds.add(r.item.id); continue; }
    if (r.action === 'retry') {
      if (r.item) skipIds.add(r.item.id);
      if (deps.isOnline && !deps.isOnline()) return { items: cur, done, last };
      continue;
    }
    return { items: cur, done, last };
  }
  return { items: cur, done, last: last.action === 'empty' ? last : { ...last, action: last.action || 'capped' } };
}

/* ---------- 執行期（注入存檔與處理函式） ---------- */
let hooks = {
  store: null, isOnline: null, isNetError: null, getProject: null, run: null, onChange: null, now: null,
};
let memory = [];
let flushing = false;
let started = false;
let timer = 0;

export function configureOfflineSync(d = {}) { hooks = { ...hooks, ...d }; }
export function getMemoryQueue() { return memory.slice(); }
export function setMemoryQueue(items) { memory = items ? items.slice() : []; }
export function isFlushing() { return flushing; }

async function persistAll(next) {
  memory = next;
  const store = hooks.store;
  if (!store) return;
  if (store.replaceAll) { await store.replaceAll(next); return; }
  const prev = (await store.list()) || [];
  const ids = new Set(next.map(x => x.id));
  for (const old of prev) if (!ids.has(old.id) && store.remove) await store.remove(old.id);
  if (store.put) for (const x of next) await store.put(x);
}

export async function loadQueue() {
  if (hooks.store && hooks.store.list) memory = (await hooks.store.list()) || [];
  return memory.slice();
}

export async function enqueueSync(partial) {
  const item = makeQueueItem({ ...partial, now: hooks.now ? hooks.now() : Date.now() });
  memory = upsertQueue(memory, item);
  const saved = memory.find(x => x.key === item.key);
  if (hooks.store && hooks.store.put && saved) await hooks.store.put(saved);
  if (hooks.onChange) try { hooks.onChange(memory); } catch { /* 畫面更新失敗不擋佇列 */ }
  if (isNowOnline()) scheduleFlush(0);
  return saved;
}

function isNowOnline() {
  if (hooks.isOnline) return hooks.isOnline();
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

export function scheduleFlush(delay = 0) {
  if (typeof setTimeout !== 'function') return;
  clearTimeout(timer);
  timer = setTimeout(() => { flushSyncQueue().catch(() => {}); }, Math.max(0, delay));
}

export async function flushSyncQueue() {
  if (flushing) return { items: memory, action: 'busy' };
  if (!isNowOnline()) return { items: memory, action: 'offline' };
  flushing = true;
  try {
    await loadQueue();
    const startIds = new Set(memory.map(x => x.id));
    const r = await processAll(memory, {
      isOnline: isNowOnline,
      isNetError: hooks.isNetError || (e => isTransientNetError(e, { online: isNowOnline() })),
      getProject: hooks.getProject,
      run: hooks.run,
      now: hooks.now,
    });
    // 處理期間新排進來的項目（例如剛選好錄音要續傳）不能被這一輪的結果蓋掉
    const added = memory.filter(x => !startIds.has(x.id) && !r.items.some(y => y.key === x.key));
    if (added.length) { r.items = r.items.concat(added); scheduleFlush(300); }
    await persistAll(r.items);
    if (hooks.onChange) try { hooks.onChange(r.items, r); } catch { /* 畫面更新失敗不擋佇列 */ }
    if (r.last && r.last.action === 'retry') scheduleFlush(r.last.waitMs || retryDelay(1));
    return r;
  } finally {
    flushing = false;
  }
}

export function startOfflineSyncListeners() {
  if (started || typeof addEventListener !== 'function') return;
  started = true;
  const kick = () => { if (isNowOnline()) scheduleFlush(200); };
  addEventListener('online', kick);
  addEventListener('offline', () => { if (hooks.onChange) try { hooks.onChange(memory, { last: { action: 'offline' } }); } catch {} });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') kick();
  });
  addEventListener('pageshow', kick);
  loadQueue().then(() => { if (isNowOnline() && memory.length) scheduleFlush(400); }).catch(() => {});
}

export function _resetOfflineSyncForTests() {
  memory = [];
  flushing = false;
  started = false;
  clearTimeout(timer);
  timer = 0;
  hooks = { store: null, isOnline: null, isNetError: null, getProject: null, run: null, onChange: null, now: null };
  resetQueueSeq();
}
