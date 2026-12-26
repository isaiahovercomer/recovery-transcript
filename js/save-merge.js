// 0.34.1：本機存檔的「遺失更新」防護（純函式，可在 Node 測試；js/store.js 使用）。
//
// 問題：同一場聚會常常同時有兩份物件——畫面上打開的那一份，和背景同步（例如第一次在後端建一列、拿到 serverId）
// 從 projects.list() 讀出來的另一份。誰後存，就把整份蓋回去：背景晚到的存檔會蓋掉剛打的字；
// 畫面那份後存，又會把剛拿到的 serverId 蓋掉（之後又在後端重建一列）。
//
// 作法：每次存檔在同一個 IndexedDB 交易裏讀出目前那一份，比對版本號 localRev。
// 要存的那份比較舊（localRev 較小）時，只把「這一份自己改過的欄位」寫上去，其他欄位保留目前那一份的。
// 「改過哪些欄位」用載入／存檔當時每個欄位的雜湊來比（baseHashes）；找不到當時的雜湊（例如別的分頁存的）時，
// 退回保守規則：內容以要存的這份為準，只補上它缺少的後端連結欄位、較新的同步版本。

/** 不比對、每次照算的欄位 */
const SKIP = new Set(['updated', 'localRev']);
/** 後端連結欄位：要存的這份沒有、目前那份有時，補上（不會把連結弄丟） */
export const FILL_KEYS = ['serverId', 'serverMine', 'serverGone', 'webKind'];
/** 工作稿同步版本：目前那份的 workRev 較新時，整組一起帶過來（本機改過的內容之後照常上傳） */
export const WORK_SYNC_KEYS = ['workRev', 'workSyncedAt', 'workSyncedSig', 'workRemote', 'workHoldSig'];

/** 快速字串雜湊（FNV-1a 32 位元＋長度），只用來判斷欄位有沒有變 */
export function hashValue(v) {
  let s;
  try { s = v === undefined ? '\u0000undef' : JSON.stringify(v); } catch { s = String(Math.random()); }
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36) + ':' + s.length;
}

/** 一份聚會每個欄位的雜湊（底線開頭的暫存欄位不存，也不算） */
export function keyHashes(rec) {
  const out = {};
  for (const k of Object.keys(rec || {})) {
    if (k.startsWith('_') || SKIP.has(k)) continue;
    out[k] = hashValue(rec[k]);
  }
  return out;
}

/** 底線開頭的欄位不存進 IndexedDB */
export function cleanRecord(p) {
  const clean = {};
  for (const k in p) if (!k.startsWith('_')) clean[k] = p[k];
  return clean;
}

/**
 * 決定要寫進資料庫的內容。
 * @param {object} p      要存的這份（呼叫端手上的物件）
 * @param {object|null} cur 資料庫裏目前那份
 * @param {object|null} base p 載入（或上次存檔）當時各欄位的雜湊，沒有就給 null
 * @returns {{ record, stale, changed: string[]|null, adopted: string[] }}
 *   record：要寫入的乾淨物件（localRev 已加一）；stale：p 是不是舊的；changed：p 改過的欄位（用雜湊比得出來時）；
 *   adopted：從目前那份帶進來、p 原本沒有的欄位（呼叫端會把它們同步回 p，讓手上的物件變成最新）
 */
export function resolveSave(p, cur, base, now = Date.now()) {
  const curRev = (cur && Number(cur.localRev)) || 0;
  const pRev = Number(p && p.localRev) || 0;
  const next = Math.max(curRev, pRev) + 1;
  if (!cur || curRev <= pRev) {
    const record = cleanRecord(p);
    record.updated = now; record.localRev = next;
    return { record, stale: false, changed: null, adopted: [] };
  }
  const mine = cleanRecord(p);
  const adopted = [];
  let record, changed = null;
  if (base) {
    // 三方合併（以欄位為單位）：p 改過的欄位用 p 的，其餘保留目前那份
    changed = [];
    const keys = new Set([...Object.keys(mine), ...Object.keys(base)]);
    for (const k of keys) {
      if (k.startsWith('_') || SKIP.has(k)) continue;
      const had = Object.prototype.hasOwnProperty.call(base, k);
      const has = Object.prototype.hasOwnProperty.call(mine, k);
      if (!has && had) changed.push(k);                       // p 刪掉了這個欄位
      else if (has && (!had || hashValue(mine[k]) !== base[k])) changed.push(k);
    }
    record = { ...cur };
    for (const k of changed) {
      if (Object.prototype.hasOwnProperty.call(mine, k)) record[k] = mine[k]; else delete record[k];
    }
    for (const k of Object.keys(cur)) if (!changed.includes(k) && !SKIP.has(k)) adopted.push(k);
    // 目前那份已經刪掉、p 沒改過的欄位：也要從 p 身上拿掉，不然 p 下次存檔又把它寫回來
    for (const k of Object.keys(mine)) if (!changed.includes(k) && !SKIP.has(k) && !k.startsWith('_') && !(k in cur)) adopted.push(k);
  } else {
    // 不知道 p 改了什麼：內容以 p 為準，只補上後端連結與較新的同步版本
    record = { ...mine };
    for (const k of FILL_KEYS) {
      if ((record[k] == null || record[k] === '') && cur[k] != null && cur[k] !== '') { record[k] = cur[k]; adopted.push(k); }
    }
    // 0.50.0：舊的那份還沒有錄音（例如背景同步在選檔前就讀出來的副本），不能把已附加的錄音蓋成空的；
    // 否則畫面那份下次存檔又被拿走錄音，第 2 步就誤判「還沒上傳」把人擋回第 1 步
    if (record.audio == null && cur.audio != null && !((Number(mine.audioRemovedAt) || 0) > (Number(cur.audioRemovedAt) || 0))) { record.audio = cur.audio; adopted.push('audio'); }   // 使用者自己移除的（audioRemovedAt 較新）照移除
    if ((Number(cur.workRev) || 0) > (Number(record.workRev) || 0)) {
      for (const k of WORK_SYNC_KEYS) {
        if (k in cur) record[k] = cur[k]; else delete record[k];
        adopted.push(k);
      }
    }
  }
  record.updated = now; record.localRev = next;
  return { record, stale: true, changed, adopted };
}
