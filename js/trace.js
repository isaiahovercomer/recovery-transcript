// 操作軌跡：選檔、拖放、上傳的關鍵步驟記在這台裝置（最近 40 筆），沒反應時可在「設定」看到卡在哪一步。
const KEY = 'rt.trace';
const MAX = 40;
const stamp = () => { const d = new Date(); return [d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2, '0')).join(':'); };

export function trace(msg, store = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!store) return;
  try {
    const list = readTrace(store);
    list.push(`${stamp()} ${String(msg).slice(0, 160)}`);
    store.setItem(KEY, JSON.stringify(list.slice(-MAX)));
  } catch { /* 空間不足就略過 */ }
}
export function readTrace(store = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!store) return [];
  try { const v = JSON.parse(store.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
export function clearTrace(store = typeof localStorage !== 'undefined' ? localStorage : null) {
  try { store && store.removeItem(KEY); } catch { /* 略過 */ }
}
