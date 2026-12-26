// 一場聚會的「上傳工作」（0.50.0）：一選好錄音檔就建立（還沒送出任何請求），直到原檔傳完、失敗或使用者取消。
// 用途：① 防重入：同一場聚會同時只會有一個上傳在準備或進行，重複點選不會開出第二個上傳
//       ② 取消：一次停掉這次上傳相關的所有請求（AbortController）並跑完登記的清理動作
//       ③ 讓第 2 步知道「已經在上傳」，不會誤判成還沒上傳
// 本檔不碰畫面與網路（可單元測試）；浮動進度條與實際請求由呼叫端接上。

export const UPLOAD_PHASES = ['preparing', 'live', 'uploading'];

export function createUploadSessions() {
  const map = new Map();
  const end = (pid, s) => { if (map.get(pid) === s) map.delete(pid); };
  return {
    /** 開始一次上傳；這場已經有一個在跑就回傳 null（呼叫端提示「正在上傳」即可） */
    begin(pid, info = {}) {
      if (!pid || map.has(pid)) return null;
      const ac = new AbortController();
      const cleanups = [];
      const s = {
        pid, name: info.name || '', size: Number(info.size) || 0, phase: 'preparing', startedAt: Date.now(),
        signal: ac.signal, cancelled: false, dock: null,
        /** 取消時要做的事（中止請求、清掉後端未完成的分段…），依登記的相反順序執行 */
        onCancel(fn) { if (typeof fn === 'function') cleanups.push(fn); return s; },
        setPhase(ph) { if (UPLOAD_PHASES.includes(ph)) s.phase = ph; return s; },
        end() { end(pid, s); },
        _abort: ac, _cleanups: cleanups,
      };
      map.set(pid, s);
      return s;
    },
    get: pid => map.get(pid) || null,
    active: pid => map.has(pid),
    /** 使用者按「取消上傳」：中止所有請求、跑清理；回傳清理過程遇到的錯誤（不丟出，避免取消到一半卡住） */
    async cancel(pid) {
      const s = map.get(pid);
      if (!s) return { ok: false, errors: [] };
      map.delete(pid);
      s.cancelled = true;
      try { s._abort.abort(); } catch { /* 已中止 */ }
      const errors = [];
      for (const fn of s._cleanups.splice(0).reverse()) {
        try { await fn(); } catch (e) { errors.push(e); }
      }
      return { ok: true, errors, session: s };
    },
  };
}
