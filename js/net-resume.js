import { isNetworkError } from './friendly-error.js';
// 斷線自動等待與續傳：判斷暫時性網路錯誤、指數退避、只補做未完成的分段。
// 純邏輯、不依賴畫面，方便單元測試（可注入 online／延遲）。

export const MAX_OFFLINE = 2 * 3600e3;

export function cancelledError(msg = '已取消自動續傳') {
  return Object.assign(new Error(msg), { cancelled: true, stopped: true });
}

function defaultIsOnline() {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

function defaultOnOnline(cb) {
  if (typeof addEventListener !== 'function') return () => {};
  addEventListener('online', cb);
  return () => { try { removeEventListener('online', cb); } catch {} };
}

function abortReason(signal) {
  const r = signal && signal.reason;
  if (r && (r.cancelled || r.stopped)) return r;
  if (r instanceof Error) return Object.assign(r, { cancelled: true, stopped: true });
  return cancelledError();
}

/** 延遲；被 abort 時以取消錯誤結束 */
export function delay(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(abortReason(signal));
    const t = setTimeout(resolve, Math.max(0, ms || 0));
    if (!signal) return;
    const onAbort = () => { clearTimeout(t); reject(abortReason(signal)); };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/** 離線、Failed to fetch、逾時、暫時性 5xx／429：應等待後續傳。權限／額度／使用者取消則否。 */
export function isTransientNetError(e, { online } = {}) {
  if (e && (e.cancelled || e.stopped || e.quota)) return false;
  if (e && (e.status === 401 || e.status === 402 || e.status === 403)) return false;
  if (online === false) return true;
  if (!e) return false;
  if (e.network || e.timeout || e.transient) return true;
  const st = e.status;
  if (st === 429 || st === 408 || st === 0 || st === 524 || (st >= 500 && st <= 599)) return true;
  const m = String(e.message || '');
  if (/Failed to fetch|NetworkError|Load failed|網路斷|連線不穩|ERR_INTERNET|ERR_NETWORK|offline|The Internet connection appears to be offline|逾時/i.test(m)) return true;
  if (e.name === 'TypeError' && /fetch|network|Load failed/i.test(m)) return true;
  return false;
}

/** 瀏覽器是否判定為在線。navigator 不存在時視為在線（測試／非瀏覽器）。 */
export function isBrowserOnline() {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

/**
 * 只有瀏覽器已判定離線，且錯誤看起來像網路問題時，才應顯示「離線中」橫幅。
 * 仍在線卻遇到 Failed to fetch、5xx、逾時時不要誤報離線，否則橫幅不會因 online 事件而消失。
 */
export function errorSetsOfflineBanner(e, online = isBrowserOnline()) {
  if (online !== false) return false;
  return !!(isNetworkError(e) || isTransientNetError(e));
}

export function nextBackoff(prev, { start = 2000, max = 60000, factor = 1.6 } = {}) {
  const n = prev > 0 ? Math.round(prev * factor) : start;
  return Math.min(max, Math.max(start, n));
}

export function waitingMessage({ online, done, total, waitMs } = {}) {
  const n = Number.isFinite(done) && Number.isFinite(total) && total > 0 ? `（已完成 ${done}/${total} 段）` : '';
  if (online === false) return `網路已中斷，等待恢復後自動續傳${n}…`;
  const s = Math.max(1, Math.round((waitMs || 0) / 1000));
  return `連線不穩，${s} 秒後自動續傳${n}…`;
}

export function resumedMessage({ action = '上傳', current, total } = {}) {
  const n = Number.isFinite(current) && Number.isFinite(total) && total > 0 ? `第 ${current}/${total} 段` : '';
  return n ? `網路已恢復，繼續${action}${n}…` : `網路已恢復，繼續${action}…`;
}

/** 控制等待：立即重試、取消。可接上既有 AbortSignal。 */
export function createResumeCtl(signal) {
  const ac = new AbortController();
  let wake = null;
  if (signal) {
    if (signal.aborted) ac.abort(signal.reason);
    else signal.addEventListener('abort', () => ac.abort(signal.reason), { once: true });
  }
  return {
    signal: ac.signal,
    retryNow() { if (wake) wake('retry'); },
    cancel(reason) {
      const err = (reason && typeof reason === 'object' && (reason.cancelled || reason.stopped))
        ? reason
        : cancelledError(typeof reason === 'string' ? reason : undefined);
      try { ac.abort(err); } catch {}
      if (wake) wake('cancel');
    },
    bindWake(fn) { wake = fn; },
  };
}

/**
 * 等到可以再試：離線就聽 online（剛恢復稍等一下再動手）；
 * 表面上仍在線但連線不穩，則等 backoff 後再試。retryNow 可立刻結束等待。
 */
export function waitForNetwork(opts = {}) {
  const isOnline = opts.isOnline || defaultIsOnline;
  const onOnline = opts.onOnline || defaultOnOnline;
  const wait = opts.delay || delay;
  const settle = opts.settle == null ? 1500 : opts.settle;
  const backoff = opts.backoff == null ? 5000 : opts.backoff;
  const offlineCap = opts.offlineCap == null ? 10 * 60e3 : opts.offlineCap;
  const signal = opts.signal;
  if (signal && signal.aborted) return Promise.reject(abortReason(signal));

  return new Promise((resolve, reject) => {
    let done = false;
    const inner = new AbortController();
    let unsub = () => {};
    const cleanup = () => {
      unsub && unsub();
      if (signal) signal.removeEventListener('abort', onAbort);
      if (opts.ctl && opts.ctl.bindWake) opts.ctl.bindWake(null);
      try { inner.abort(); } catch {}
    };
    const succeed = fromOnline => {
      if (done) return;
      done = true;
      cleanup();
      const after = fromOnline && settle > 0 ? wait(settle, signal) : Promise.resolve();
      after.then(() => {
        if (signal && signal.aborted) reject(abortReason(signal));
        else resolve();
      }).catch(e => reject(signal && signal.aborted ? abortReason(signal) : e));
    };
    const onAbort = () => {
      if (done) return;
      done = true;
      cleanup();
      reject(abortReason(signal));
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    unsub = onOnline(() => succeed(true));
    if (opts.ctl && opts.ctl.bindWake) {
      opts.ctl.bindWake(why => { if (why === 'cancel') onAbort(); else succeed(false); });
    }
    const cap = isOnline() === false ? offlineCap : backoff;
    wait(cap, inner.signal).then(() => succeed(false)).catch(e => {
      if (done) return;
      done = true;
      cleanup();
      reject(signal && signal.aborted ? abortReason(signal) : e);
    });
  });
}

/**
 * 執行 task；暫時性網路錯誤就等待恢復後重試，直到成功、被取消，或超過 maxOffline。
 */
export async function withNetResume(task, opts = {}) {
  const ctl = opts.ctl || createResumeCtl(opts.signal);
  const signal = ctl.signal;
  const isOnline = opts.isOnline || defaultIsOnline;
  const now = opts.now || Date.now;
  const t0 = now();
  const maxOffline = opts.maxOffline == null ? MAX_OFFLINE : opts.maxOffline;
  let waitMs = opts.startBackoff || 2000;
  const action = opts.action || '上傳';
  const current = () => {
    if (opts.current != null) return typeof opts.current === 'function' ? opts.current() : opts.current;
    const done = opts.done != null ? (typeof opts.done === 'function' ? opts.done() : opts.done) : 0;
    const total = opts.total || 0;
    return total ? Math.min(total, done + 1) : undefined;
  };

  for (;;) {
    if (signal.aborted) throw abortReason(signal);
    try {
      return await task();
    } catch (e) {
      if (signal.aborted) throw abortReason(signal);
      const online = isOnline();
      if (!isTransientNetError(e, { online })) throw e;
      if (now() - t0 > maxOffline) {
        throw Object.assign(new Error('網路斷線超過 2 小時，已停止自動續傳。已完成的部分都保留，可再按一次接續。'), { network: true, timeout: true });
      }
      const done = opts.done != null ? (typeof opts.done === 'function' ? opts.done() : opts.done) : undefined;
      const total = opts.total;
      const msg = waitingMessage({ online, done, total, waitMs });
      if (opts.onWait) opts.onWait(msg, { done, total, online, waitMs, error: e, ctl });
      await waitForNetwork({
        ...opts, ctl, signal, isOnline, backoff: waitMs,
      });
      if (signal.aborted) throw abortReason(signal);
      const back = resumedMessage({ action, current: current(), total });
      if (opts.onResume) opts.onResume(back, { done, total, current: current() });
      waitMs = nextBackoff(waitMs, { start: opts.startBackoff || 2000, max: opts.maxBackoff || 60000 });
    }
  }
}

/** 只跑尚未完成的項目；中途斷線會等待並從下一項未完成者續跑。 */
export async function resumeChunkLoop({ items, isDone, runOne, onProgress, persist, label, ...resumeOpts } = {}) {
  const list = items || [];
  const total = list.length;
  const doneIds = () => list.filter(it => isDone(it));
  const doneCount = () => doneIds().length;
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    if (isDone(it)) continue;
    const cur = i + 1;
    if (onProgress) onProgress(doneCount() / (total || 1), label ? label(it, cur, total) : undefined);
    await withNetResume(() => runOne(it, cur, total), {
      ...resumeOpts,
      done: doneCount,
      total,
      current: cur,
    });
    if (persist) await persist(it, doneCount());
  }
  return doneCount();
}

/* ---------- 進度持久化（存在聚會物件上，隨 IndexedDB 一起保存） ---------- */

export function createXfer({ kind = 'upload', total = 0, done = [] } = {}) {
  return {
    kind, total,
    done: Array.isArray(done) ? done.slice() : [],
    current: 0,
    waiting: false,
    message: '',
    updatedAt: Date.now(),
  };
}

export function xferMarkDone(xfer, id) {
  if (!xfer) return xfer;
  if (!xfer.done) xfer.done = [];
  if (id != null && !xfer.done.includes(id)) xfer.done.push(id);
  xfer.waiting = false;
  xfer.message = '';
  if (id != null) xfer.current = id;
  xfer.updatedAt = Date.now();
  return xfer;
}

export function xferSetWaiting(xfer, message, current) {
  if (!xfer) return xfer;
  xfer.waiting = true;
  xfer.message = message || '';
  if (current != null) xfer.current = current;
  xfer.updatedAt = Date.now();
  return xfer;
}

export function xferClear(p) {
  if (p && p.xfer) delete p.xfer;
}

export function xferIsActive(xfer, { maxAge = 7 * 86400e3, now = Date.now() } = {}) {
  if (!xfer || !(xfer.total > 0)) return false;
  const doneN = (xfer.done || []).length;
  if (doneN >= xfer.total && !xfer.waiting) return false;
  if (now - (xfer.updatedAt || 0) > maxAge) return false;
  return true;
}

export function xferHint(xfer) {
  if (!xferIsActive(xfer)) return '';
  const done = (xfer.done || []).length;
  const total = xfer.total || 0;
  const action = xfer.kind === 'stage' ? '處理' : (xfer.kind === 'submit' ? '送出轉錄' : '上傳');
  const at = Math.min(total || 1, Math.max(1, (Number.isFinite(xfer.current) && xfer.current > 0 ? xfer.current : done + 1)));
  return `上次${action}在第 ${at}/${total} 段時中斷（已完成 ${done}/${total} 段），已完成的部分都還在。可按「繼續續傳」，或等網路恢復後自動接著做。`;
}
