// 文字框防抖自動存檔：輸入後短延遲寫入，離開頁面或切到背景時再保底存一次。
const LIVE = new Set();
const DEFAULT_DELAY = 700;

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
 */
export function bindAutosave(el, { write, save, delay = DEFAULT_DELAY, onSaved } = {}) {
  if (!el) return { flush: async () => {}, detach() {}, dirty: () => false };
  let last = el.value, timer = null, writing = false;
  const persist = async () => {
    if (writing) return;
    write && write(el.value);
    if (el.value === last) return;
    writing = true;
    try {
      last = el.value;
      if (save) await save();
      onSaved && onSaved();
    } finally { writing = false; }
  };
  const schedule = () => {
    write && write(el.value);
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; persist(); }, delay);
  };
  const onHide = () => {
    if (typeof document !== 'undefined' && document.visibilityState && document.visibilityState !== 'hidden') return;
    persist();
  };
  el.addEventListener('input', schedule);
  el.addEventListener('change', persist);
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onHide);
  if (typeof window !== 'undefined') window.addEventListener('pagehide', persist);
  const handle = {
    flush: persist,
    dirty: () => el.value !== last,
    detach() {
      clearTimeout(timer); timer = null;
      el.removeEventListener('input', schedule);
      el.removeEventListener('change', persist);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onHide);
      if (typeof window !== 'undefined') window.removeEventListener('pagehide', persist);
      LIVE.delete(handle);
    },
  };
  LIVE.add(handle);
  return handle;
}

export function flushAllDrafts() {
  return Promise.all([...LIVE].map(h => h.flush()));
}

export function detachAllDrafts() {
  for (const h of [...LIVE]) h.detach();
}
