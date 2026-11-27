// 會議記錄開頭欄位：空值或「（未提及）」在公開閱讀頁預設隱藏。

const MINUTE_META_RE = /^(日期|時間|地點|主席|記錄|出席|請假)\s*[：:]\s*(.*)$/;
const EMPTY_META_RE = /^(（未提及）|（未交通）|（無）|（從逐字稿判斷）|（列出逐字稿中的發言者[^）]*）|（逐字稿中提到請假[^）]*）)$/;

/** 會議記錄開頭欄位的值是否為空或佔位（公開閱讀頁應隱藏） */
export function isEmptyMinuteMetaValue(val) {
  const v = String(val || '').trim();
  if (!v) return true;
  return EMPTY_META_RE.test(v);
}

/** 隱藏開頭「日期／時間／…」中空白或「（未提及）」的欄位；正文與附錄不動。 */
export function hideEmptyMinuteMeta(blocks) {
  if (!Array.isArray(blocks)) return [];
  const out = [];
  let inHead = true;
  for (const b of blocks) {
    if (!b || typeof b !== 'object') continue;
    if (inHead && (b.k === 'doctitle' || b.k === 'subject' || b.k === 'msgno')) {
      out.push(b);
      continue;
    }
    if (inHead && (b.k === 'text' || b.k === 'p' || b.k === 'point')) {
      const line = (b.runs || []).map(r => r.t || '').join('').trim();
      const m = line.match(MINUTE_META_RE);
      if (m) {
        if (!isEmptyMinuteMetaValue(m[2])) out.push(b);
        continue;
      }
      inHead = false;
    } else if (inHead && (b.k === 'heading' || b.k === 'table')) {
      inHead = false;
    } else if (inHead) {
      inHead = false;
    }
    out.push(b);
  }
  return out;
}

