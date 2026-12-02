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

/* ---------- 0.30.36：全站檢查後的小修正（純函式，可在 Node 測試） ---------- */

/** 第 4 步「對齊結果」每一點右邊的小標：手動指定的不顯示分數（以前會寫「0%・手動」，看起來像對齊失敗） */
export function alignChip(a) {
  if (!a || !(a.unit >= 0)) return { cls: '', text: '未念到' };
  if (a.manual) return { cls: 'ok', text: '手動指定' };
  const weak = a.weak || a.score < 0.5;
  return { cls: weak ? 'warn' : 'ok', text: `${Math.round((a.score || 0) * 100)}%` };
}

/** 第 5 步說明：已經分析過時，按鈕是「重新分析」，說明也要跟著改 */
export function analyzeLead(p) {
  return p && p.analysis
    ? '已標出重點段落；內容改過可按「重新分析」，或直接匯出 Word／PDF。'
    : '按「開始分析」標出重點段落，再匯出 Word／PDF。不想標註也可以直接匯出。';
}

/** 這個瀏覽器有沒有系統分享選單；沒有時不放「分享」（以前會悄悄改成複製，和「複製」重複） */
export function canSystemShare(nav) {
  return !!(nav && typeof nav.share === 'function');
}

/** 手機或平板（才顯示「安裝到手機主畫面」）；電腦不顯示 */
export function isPhoneOrTablet({ ua = '', maxTouchPoints = 0, platform = '', coarse = false } = {}) {
  if (/android|iphone|ipad|ipod|mobile/i.test(ua)) return true;
  if (platform === 'MacIntel' && maxTouchPoints > 1) return true; // iPadOS 的 Safari 會假裝成 Mac
  return !!coarse && maxTouchPoints > 0;
}

/** 0.39.0：「上次後端處理」那行的 LINE 通知說明。後端先寫 {pending:true}（搶通知權）再送，送完才覆寫；
 *  還在 pending、或舊資料沒有 error 欄位時，以前會把 undefined 印在畫面上。 */
export function lineNotifyText(nt) {
  if (!nt || typeof nt !== 'object') return '';
  if (nt.skipped === 'partial') return '這次只處理了整篇的一部分，所以沒有發 LINE「完成」通知（整篇每一段都做好才會通知）。';
  if (nt.ok === true) return 'LINE 通知已送出。';
  if (nt.pending) return 'LINE 通知處理中，稍後重新整理狀態就會看到結果。';
  const why = typeof nt.error === 'string' ? nt.error.trim() : '';
  return `LINE 通知沒有送出（不影響逐字稿內容）：${why || '未提供原因'}`;
}

/** 0.39.0：紀要頁「產生／重新產生歸納總結」按鈕的樣子。第一次產生是主按鈕；已經有紀要後改成次要的小按鈕，
 *  字面寫明會再花一次 AI 費用（重新產生會蓋掉目前內容，不該是頁面上最醒目的鈕）。 */
export function minutesGenView(hasMinutes) {
  return hasMinutes
    ? { cls: 'btn.sm.regen', label: '重新產生歸納總結（會再用一次 AI，有費用）' }
    : { cls: 'btn.primary.big', label: '📝 產生歸納總結' };
}
export const REGEN_CONFIRM = { title: '要重新產生歸納總結嗎？', body: '這會再用一次 AI（會產生費用），而且會蓋掉目前的歸納總結，包含你手動改過的地方。', ok: '確定重新產生' };

/* ---------- 0.39.0：上傳時的「整理程度」（這台裝置的預設，開新流程時讀取） ---------- */
export const PROCESS_KEY = 'rt-process-opts';
export const PROCESS_DEFAULT = Object.freeze({ mode: 'full', clean: true });
/** mode：full＝辨識 → 去贅字 → 校正 → 分段（現行）／transcribe＝只轉寫（辨識完就停）；clean：完整流程裏要不要去贅字 */
export function readProcessOptions(storage) {
  try {
    const raw = storage && typeof storage.getItem === 'function' ? storage.getItem(PROCESS_KEY) : null;
    const o = raw ? JSON.parse(raw) : null;
    if (!o || typeof o !== 'object') return { ...PROCESS_DEFAULT };
    return { mode: o.mode === 'transcribe' ? 'transcribe' : 'full', clean: o.clean !== false };
  } catch { return { ...PROCESS_DEFAULT }; }
}
export function writeProcessOptions(o, storage) {
  const v = { mode: o && o.mode === 'transcribe' ? 'transcribe' : 'full', clean: !o || o.clean !== false };
  try { if (storage && typeof storage.setItem === 'function') storage.setItem(PROCESS_KEY, JSON.stringify(v)); } catch { /* 無儲存也不擋操作 */ }
  return v;
}
/** 要送給後端的 cfg 欄位（只轉寫就一定不核對書報；其餘沿用「自動核對書報」設定） */
export function processFlags(o, autoQuotes = true) {
  const v = { mode: o && o.mode === 'transcribe' ? 'transcribe' : 'full', clean: !o || o.clean !== false };
  if (v.mode === 'transcribe') return { transcribeOnly: true, autoQuotes: false };
  return { ...(v.clean ? {} : { skipClean: true }), autoQuotes: autoQuotes !== false };
}
/** 一行說明目前的整理程度 */
export function processSummary(o, autoQuotes = true) {
  const v = { mode: o && o.mode === 'transcribe' ? 'transcribe' : 'full', clean: !o || o.clean !== false };
  if (v.mode === 'transcribe') return '只轉寫：辨識完就停，不去贅字、校正、分段，也不核對書報。之後在逐字稿步驟按「接著整理」再做。';
  return `完整整理：逐字辨識 → ${v.clean ? '去贅字 → ' : ''}用字與經文校正 → 分段${autoQuotes !== false ? '，再自動核對書報' : ''}。`;
}
