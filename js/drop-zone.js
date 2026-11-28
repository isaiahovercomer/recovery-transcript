// 把檔案拖到虛線框：正確攔截 dragover／drop，交給和「選檔」相同的處理；沒對準框也不讓瀏覽器開啟或播放檔案。

export function isFileDrag(e) {
  const t = e && e.dataTransfer && e.dataTransfer.types;
  if (!t) return false;
  if (typeof t.contains === 'function' && t.contains('Files')) return true;
  if (typeof t.includes === 'function') return t.includes('Files');
  try { return Array.from(t).includes('Files'); } catch { return false; }
}

export function filesFromEvent(e) {
  const dt = e && e.dataTransfer;
  if (!dt) return [];
  if (dt.files && dt.files.length) return Array.from(dt.files);
  if (dt.items && dt.items.length) {
    return Array.from(dt.items).filter(i => i && i.kind === 'file').map(i => i.getAsFile && i.getAsFile()).filter(Boolean);
  }
  return [];
}

/** accept：與 <input accept> 相同，例如 "audio/*,.mp3,image/jpeg" */
export function fileMatches(file, accept) {
  if (!accept) return true;
  if (!file) return false;
  const name = String(file.name || '').toLowerCase();
  const type = String(file.type || '').toLowerCase();
  return String(accept).split(',').map(s => s.trim().toLowerCase()).filter(Boolean).some(p => {
    if (p.endsWith('/*')) return type.startsWith(p.slice(0, -1));
    if (p.startsWith('.')) return name.endsWith(p);
    return type === p;
  });
}

export function filterFiles(files, accept) {
  const list = Array.from(files || []);
  if (!accept) return { ok: list, skipped: [] };
  const ok = [], skipped = [];
  for (const f of list) (fileMatches(f, accept) ? ok : skipped).push(f);
  return { ok, skipped };
}

export function stillInside(el, related) {
  if (!related || !el) return false;
  if (related === el) return true;
  return typeof el.contains === 'function' && el.contains(related);
}

function arm(e) {
  e.preventDefault();
  if (typeof e.stopPropagation === 'function') e.stopPropagation();
  if (e.dataTransfer) {
    try { e.dataTransfer.dropEffect = 'copy'; } catch { /* 有的環境是唯讀 */ }
  }
}

/**
 * 在虛線框（或任何容器）上接 dragenter／dragover／dragleave／drop。
 * 進到內部按鈕時不會誤取消反白。onFiles(files, ev)。
 * enabled() 回傳 false 時仍攔截預設行為（避免開檔），但不交給 onFiles。
 */
export function bindDropZone(el, { onFiles, highlight = 'over', enabled, accept } = {}) {
  if (!el || typeof el.addEventListener !== 'function') return () => {};
  const ok = () => !enabled || enabled();
  const enterOrOver = e => {
    if (!isFileDrag(e)) return;
    arm(e);
    if (ok()) el.classList.add(highlight);
  };
  const leave = e => {
    if (stillInside(el, e.relatedTarget)) return;
    el.classList.remove(highlight);
  };
  const drop = e => {
    if (!isFileDrag(e)) return;
    arm(e);
    el.classList.remove(highlight);
    if (!ok()) return;
    let files = filesFromEvent(e);
    if (accept) {
      const { ok: keep, skipped } = filterFiles(files, accept);
      files = keep;
      if (!files.length && skipped.length) return onFiles([], e, skipped);
    }
    if (files.length) onFiles(files, e);
  };
  el.addEventListener('dragenter', enterOrOver);
  el.addEventListener('dragover', enterOrOver);
  el.addEventListener('dragleave', leave);
  el.addEventListener('drop', drop);
  return () => {
    el.removeEventListener('dragenter', enterOrOver);
    el.removeEventListener('dragover', enterOrOver);
    el.removeEventListener('dragleave', leave);
    el.removeEventListener('drop', drop);
  };
}

/** 全頁攔截：檔案沒丟進虛線框時，也不要讓瀏覽器開啟或播放。用捕捉階段，一定先跑到。 */
export function installDocumentDropGuard(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc || doc.documentElement && doc.documentElement.dataset.rtDropGuard === '1') return;
  if (doc.documentElement) doc.documentElement.dataset.rtDropGuard = '1';
  else if (doc.__rtDropGuard) return;
  else doc.__rtDropGuard = true;
  const block = e => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    if (e.dataTransfer) {
      try { e.dataTransfer.dropEffect = e.type === 'drop' ? 'none' : 'copy'; } catch { /* 忽略 */ }
    }
  };
  doc.addEventListener('dragover', block, true);
  doc.addEventListener('drop', block, true);
}

/** 讓出主執行緒，讓畫面先畫出進度、不要卡住。 */
export function yieldToMain() {
  return new Promise(resolve => {
    if (typeof setTimeout === 'function') setTimeout(resolve, 0);
    else resolve();
  });
}

/** 等兩幀，確保「正在準備上傳」能先畫出來。 */
export function yieldPaint() {
  if (typeof requestAnimationFrame === 'function') {
    return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }
  return yieldToMain();
}
