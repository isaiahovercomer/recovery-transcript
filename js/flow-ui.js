// 第 1～5 步「一路往下」動線的純資料判斷（不依賴畫面層，可供 Node 測試）。

export const AUDIO_QUALITY_KEY = 'rt-audio-quality';

export function readAudioQuality(storage) {
  try {
    const v = storage && typeof storage.getItem === 'function' ? storage.getItem(AUDIO_QUALITY_KEY) : null;
    return v === 'hq' ? 'hq' : 'fast';
  } catch { return 'fast'; }
}

export function writeAudioQuality(val, storage) {
  const q = val === 'hq' ? 'hq' : 'fast';
  try { if (storage && typeof storage.setItem === 'function') storage.setItem(AUDIO_QUALITY_KEY, q); } catch { /* 無儲存也不擋操作 */ }
  return q;
}

export function audioQualityLabel(q) {
  return q === 'hq' ? '直接上傳原檔＋雲端加強辨識' : '直接上傳原檔';
}

export function audioQualityHint(q) {
  return '目前預設：' + audioQualityLabel(q === 'hq' ? 'hq' : 'fast');
}

export function audioQualitySwitchLabel(q) {
  return q === 'hq' ? '取消雲端加強辨識' : '現場較吵雜時：加上雲端加強辨識';
}

export function hasOutlineText(p) {
  return !!(p && p.outline && String(p.outline.text || '').trim());
}

/** 第 2 步譯文前進：沒有綱要先去第 3 步，有綱要才帶入第 4 步。 */
export function translationAdvance(p) {
  if (!hasOutlineText(p)) {
    return {
      step: 'outline',
      label: '以譯文前往第 3 步（貼綱要）›',
      toast: '已改為用譯文合併。請先在第 3 步貼上綱要，再到第 4 步對齊。',
      autostart: false,
    };
  }
  return {
    step: 'merge',
    label: '帶入第 4 步合併 ›',
    toast: '已切換為翻譯稿，可直接開始合併',
    autostart: true,
  };
}

/** 書報引用各狀態的筆數（todo／found／notfound／accepted／rejected）；另外 autoAdopted 是自動採用的、autoKept 是自動核對後維持口述的（它們的 status 仍是 todo） */
export function quoteCounts(qs) {
  const c = { total: (qs || []).length, accepted: 0, found: 0, notfound: 0, rejected: 0, todo: 0, done: 0, autoAdopted: 0, autoKept: 0 };
  for (const q of qs || []) {
    if (q.auto && q.status === 'accepted' && q.auto.decision === 'adopt') { c.autoAdopted++; continue; }
    if (q.auto && q.status === 'todo') { c.autoKept++; continue; }
    if (q.status === 'accepted') c.accepted++;
    else if (q.status === 'found') c.found++;
    else if (q.status === 'notfound') c.notfound++;
    else if (q.status === 'rejected') c.rejected++;
    else c.todo++;
  }
  c.done = c.total - c.todo;
  return c;
}

/** 主畫面入口按鈕文字：還沒查過只寫總處數；有進度就標出已核對與各狀態筆數 */
export function quoteEntryLabel(qs) {
  const c = quoteCounts(qs);
  if (!c.total || !c.done) return `📖 核對宣讀的書報（${c.total} 處）`;
  if (c.autoAdopted || c.autoKept) {
    const bits2 = [`已自動採用 ${c.autoAdopted} 處`, `${c.autoKept} 處維持口述`];
    const manual = c.accepted + c.rejected + c.found + c.notfound;
    if (manual) bits2.push(`手動 ${manual} 處`);
    if (c.todo) bits2.push(`${c.todo} 處未核對`);
    return `📖 核對宣讀的書報（共 ${c.total} 處：${bits2.join('，')}）`;
  }
  const bits = [];
  if (c.accepted) bits.push(`採用 ${c.accepted}`);
  if (c.found) bits.push(`已查到 ${c.found}`);
  if (c.notfound) bits.push(`未找到 ${c.notfound}`);
  if (c.rejected) bits.push(`保留口述 ${c.rejected}`);
  return `📖 核對宣讀的書報（已核對 ${c.done}/${c.total}：${bits.join('、')}）`;
}

/** 0 處時收斂為單行淡字，不再佔一個按鈕高度。 */
export function quoteEntryView(qs) {
  const c = quoteCounts(qs);
  if (!c.total) return { kind: 'hint', text: '✓ 本篇未偵測到宣讀書報' };
  const auto = c.autoAdopted || c.autoKept;
  return { kind: 'button', label: quoteEntryLabel(qs), hint: auto ? '可以重新核對、逐處改選或還原成口述' : '換成已出版的原文' };
}

/**
 * 第 5 步：尚未分析、或標註已過時，「開始／重新分析」才是主按鈕；
 * 已有標註且未過時則降為次要，讓 Word／PDF 匯出成為主角。
 */
export function analysisRerunIsPrimary(p, stale) {
  return !(p && p.analysis) || !!stale;
}

export function shouldConfirmDiscardEdited(p) {
  return !!(p && p.merge && p.merge.edited);
}

/** 在合併預覽的大點／中點清單中，找出與對齊結果同一點的索引。 */
export function matchPointInPreviewItems(items, point) {
  const list = items || [];
  const lab = String((point && point.label) || '').trim();
  const needle = String((point && point.text) || '').replace(/\s+/g, '').slice(0, 16);
  const exact = list.findIndex(it => String(it.label || '').trim() === lab && (!needle || String(it.text || '').replace(/\s+/g, '').includes(needle)));
  if (exact >= 0) return exact;
  return list.findIndex(it => String(it.label || '').trim() === lab);
}
