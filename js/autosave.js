// 文字框防抖自動存檔：輸入後短延遲寫入，離開頁面或切到背景時再保底存一次。
// 寫入序列化，只有持久化成功才更新已存快照；失敗保持 dirty 並可重試。
const LIVE = new Set();
const DEFAULT_DELAY = 700;

let defaultOnError = null;
/** 由主程式設定失敗提示（例如 toast），避免本模組依賴畫面層。 */
export function setAutosaveErrorHandler(fn) { defaultOnError = typeof fn === 'function' ? fn : null; }

export function debounce(fn, ms = DEFAULT_DELAY) {
  let t = null;
  const wrapped = (...args) => {
    clearTimeout(t);
    t = setTimeout(() => { t = null; fn(...args); }, ms);
  };
  wrapped.flush = (...args) => { clearTimeout(t); t = null; return fn(...args); };
  wrapped.cancel = () => { clearTimeout(t); t = null; };
  return wrapped;
}

/**
 * 把 input／textarea 接到自動存檔。
 * write(value) 先把最新文字寫進記憶體中的聚會資料；save() 再持久化。
 * 只有 save() 成功後才更新已存快照；進行中若有新輸入，完成後會補寫到最新內容。
 */
export function bindAutosave(el, { write, save, delay = DEFAULT_DELAY, onSaved, onError } = {}) {
  if (!el) return { flush: async () => {}, detach() {}, dirty: () => false };
  let last = el.value, timer = null, closed = false, queued = false;
  let chain = Promise.resolve();

  const report = e => {
    const fn = onError || defaultOnError;
    if (fn) try { fn(e); } catch { /* 提示失敗不影響存檔流程 */ }
  };

  const persist = () => {
    if (closed) return chain;
    clearTimeout(timer);
    timer = null;
    // 0.30.26：文字框沒有被改過（和上次存的一樣、也沒有排隊中的寫入）就什麼都不做——連「寫回記憶體」也不做。
    // 以前這裏一律先把文字框的內容寫回記憶體。畫面重畫之前會把所有文字框沖一次（flushAllDrafts），
    // 這時若剛從後端載回較新的內容，文字框裏還是舊的，就把剛載回來的那一段蓋回舊的，接着還會傳上去蓋掉後端那一份。
    if (el.value === last && !queued) return chain;
    write && write(el.value);
    queued = true;
    const next = chain.then(runWrite, runWrite);
    chain = next.then(() => {}, () => {}); // 鏈不斷，錯誤由 next 傳回此次呼叫端
    return next;
  };

  async function runWrite() {
    queued = false;
    if (closed) return;
    while (!closed) {
      write && write(el.value);
      const snapshot = el.value;
      if (snapshot === last) return;
      try {
        if (save) await save();
        last = snapshot;
        onSaved && onSaved();
      } catch (e) {
        report(e);
        throw e;
      }
    }
  }

  const schedule = () => {
    write && write(el.value);
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; persist().catch(() => {}); }, delay);
  };
  const onHide = () => {
    if (typeof document !== 'undefined' && document.visibilityState && document.visibilityState !== 'hidden') return;
    persist().catch(() => {});
  };
  const onPageHide = () => { persist().catch(() => {}); };
  el.addEventListener('input', schedule);
  el.addEventListener('change', persist);
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onHide);
  if (typeof window !== 'undefined') window.addEventListener('pagehide', onPageHide);
  const handle = {
    flush: persist,
    dirty: () => el.value !== last || queued,
    detach() {
      closed = true;
      clearTimeout(timer); timer = null;
      el.removeEventListener('input', schedule);
      el.removeEventListener('change', persist);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onHide);
      if (typeof window !== 'undefined') window.removeEventListener('pagehide', onPageHide);
      LIVE.delete(handle);
    },
  };
  LIVE.add(handle);
  return handle;
}

export function flushAllDrafts() {
  return Promise.all([...LIVE].map(h => Promise.resolve(h.flush()).catch(() => {})));
}

export function detachAllDrafts() {
  for (const h of [...LIVE]) h.detach();
}
