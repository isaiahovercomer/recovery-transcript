// 離線優先：把需上傳的變更排進持久化佇列，連線恢復後依序送出並重試。
import { shouldHoldWorkPush } from './collab-work.js';
import { isTransientNetError } from './net-resume.js';

export const TYPE_ORDER = { share: 0, filedel: 0.5, audio: 1, photo: 2, work: 3, meta: 4, ai: 5, origup: 6 };

let seq = 0;
export function resetQueueSeq() { seq = 0; }
const newGen = now => 'g' + Number(now || Date.now()).toString(36) + '-' + (++seq) + '-' + Math.random().toString(36).slice(2, 7);

export function queueKey({ type, projectId, entityKey = '' } = {}) {
  return [type, projectId, entityKey].filter(x => x != null && x !== '').join(':');
}

export function makeQueueItem({ type, projectId, entityKey = '', payload = {}, now = Date.now(), id } = {}) {
  const key = queueKey({ type, projectId, entityKey });
  return {
    id: id || ('q' + now.toString(36) + '-' + (++seq)),
    // 0.36.0：每次排進來（含同一 key 的更新）都換一個 gen；送完只刪 gen 沒變的那筆，處理中又排進來的新內容不會被刪掉
    gen: newGen(now),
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
    gen: incoming.gen || newGen(),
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

/**
 * 0.36.0：把這一輪的結果寫回，只動「這一輪處理過、而且 gen 沒變」的項目：
 *   送完的 → 刪掉；狀態改了（retry／held／failed）→ 更新。
 * 以前是整個佇列對齊（列出全部、刪掉這一輪結果裏沒有的），會刪掉別的分頁或處理中剛排進來的項目。
 * store 有 removeIf／putIf（IndexedDB 在同一個交易裏比對）就用它；沒有就先讀再比對。
 */
async function reconcile(processed, r) {
  const store = hooks.store;
  if (!store) { memory = r.items.slice(); return; }
  const genOf = new Map(processed.map(x => [x.id, x.gen]));
  const doneIds = new Set((r.done || []).map(x => x.id));
  const stored = store.removeIf && store.putIf ? null : new Map(((await store.list()) || []).map(x => [x.id, x]));
  const same = x => !stored || (stored.has(x.id) && stored.get(x.id).gen === genOf.get(x.id));
  for (const id of doneIds) {
    const gen = genOf.get(id);
    if (store.removeIf) await store.removeIf(id, gen);
    else if (same({ id }) && store.remove) await store.remove(id);
  }
  const before = new Map(processed.map(x => [x.id, x]));
  for (const x of r.items) {
    const b = before.get(x.id);
    if (!b || (b.status === x.status && b.attempts === x.attempts && b.lastError === x.lastError)) continue;
    if (store.putIf) await store.putIf(x, genOf.get(x.id));
    else if (same(x) && store.put) await store.put(x);
  }
}

export async function loadQueue() {
  if (hooks.store && hooks.store.list) memory = (await hooks.store.list()) || [];
  return memory.slice();
}

export async function enqueueSync(partial) {
  const item = makeQueueItem({ ...partial, now: hooks.now ? hooks.now() : Date.now() });
  memory = upsertQueue(memory, item);
  let saved = memory.find(x => x.key === item.key);
  // 0.36.0：store 有 upsert 時在同一個交易裏依 key 合併（別的分頁剛排的同一 key 也算），存回來的才是準的
  if (hooks.store && hooks.store.upsert) {
    const s2 = await hooks.store.upsert(item);
    if (s2) { saved = s2; memory = memory.filter(x => x.key !== s2.key || x.id === s2.id).map(x => (x.key === s2.key ? s2 : x)); if (!memory.some(x => x.id === s2.id)) memory.push(s2); }
  } else if (hooks.store && hooks.store.put && saved) await hooks.store.put(saved);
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

/** 0.36.0：好幾個分頁同時開著時，同一時間只有一個分頁在送佇列（Web Locks；不支援的瀏覽器照舊各自送，靠 gen 比對保住新項目） */
function withQueueLock(fn) {
  const locks = typeof navigator !== 'undefined' && navigator.locks;
  if (!locks || typeof locks.request !== 'function') return fn();
  return locks.request('rt-sync-queue', { ifAvailable: true }, lock => (lock ? fn() : { items: memory, action: 'busy' }));
}

export async function flushSyncQueue() {
  if (flushing) return { items: memory, action: 'busy' };
  if (!isNowOnline()) return { items: memory, action: 'offline' };
  flushing = true;
  try {
    const r = await withQueueLock(flushOnce);
    if (r && r.action === 'busy') scheduleFlush(5000);   // 別的分頁正在送：等一下再看
    return r;
  } finally {
    flushing = false;
  }
}

async function flushOnce() {
  {
    await loadQueue();
    const processed = memory.map(x => ({ ...x }));
    const r = await processAll(memory, {
      isOnline: isNowOnline,
      isNetError: hooks.isNetError || (e => isTransientNetError(e, { online: isNowOnline() })),
      getProject: hooks.getProject,
      run: hooks.run,
      now: hooks.now,
    });
    await reconcile(processed, r);
    // 寫回後重新讀一次：處理期間新排進來或被更新的項目（gen 不同）都還在，排下一輪
    const genOf = new Map(processed.map(x => [x.id, x.gen]));
    if (hooks.store && hooks.store.list) memory = (await hooks.store.list()) || [];
    else memory = r.items.slice();
    const fresh = memory.some(x => !genOf.has(x.id) || genOf.get(x.id) !== x.gen);
    r.items = memory.slice();
    if (fresh) scheduleFlush(300);
    if (hooks.onChange) try { hooks.onChange(r.items, r); } catch { /* 畫面更新失敗不擋佇列 */ }
    if (r.last && r.last.action === 'retry') scheduleFlush(r.last.waitMs || retryDelay(1));
    return r;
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
