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
    // 文字框從上次存檔後沒有動過：不要把它的內容再寫回聚會資料。
    // 這段時間資料可能被別的來源更新過（從後端載回較新的逐字稿、後端流程做完寫進來），
    // 原本每次換畫面都無條件寫回，會把新的內容又蓋成文字框裏的舊內容。
    if (el.value === last && !queued) { clearTimeout(timer); timer = null; return chain; }
    write && write(el.value);
    clearTimeout(timer);
    timer = null;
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
    /** 0.37.1：程式自己改了文字框又已存好（清空、貼上）時呼叫，之後換畫面才不會把這個值再寫回、蓋掉重做後的新結果 */
    markSaved() { clearTimeout(timer); timer = null; last = el.value; },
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

/** 把所有文字框立刻存檔。0.34.1：回傳 true＝都存好了；false＝有一個存不進去（呼叫端可以先留在原畫面） */
export function flushAllDrafts() {
  return Promise.all([...LIVE].map(h => Promise.resolve(h.flush()).then(() => true, () => false))).then(r => r.every(Boolean));
}

export function detachAllDrafts() {
  for (const h of [...LIVE]) h.detach();
}
