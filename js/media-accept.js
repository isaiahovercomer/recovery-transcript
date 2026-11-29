// 錄音／影片選檔的 accept。不用 audio/*、video/* 萬用符，
// 以免點擊「選擇錄音檔」開啟對話框時，瀏覽器或影片加速類擴充功能掃描所有媒體類型、卡住主執行緒。
export const AUDIO_FILE_ACCEPT = [
  'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/wav', 'audio/x-wav', 'audio/wave',
  'audio/ogg', 'audio/opus', 'audio/webm', 'audio/flac', 'audio/x-flac',
  'audio/amr', 'audio/x-ms-wma',
  'video/mp4', 'video/quicktime', 'video/webm', 'video/x-matroska', 'video/x-m4v',
  '.m4a', '.mp3', '.wav', '.aac', '.ogg', '.opus', '.flac', '.wma', '.amr',
  '.mp4', '.m4v', '.webm', '.mov', '.mkv',
].join(',');

export function acceptHasMediaWildcard(accept) {
  return /(^|,)\s*(audio|video)\/\*\s*(,|$)/.test(String(accept || ''));
}

/** 已核准時同步打開選檔對話框（維持使用者手勢）；未登入或未核准才先走非同步檢查。 */
export function openFilePicker(input, { canOpen, requestOpen } = {}) {
  if (!input || typeof input.click !== 'function') return;
  if (typeof canOpen === 'function' ? canOpen() : true) {
    input.click();
    return;
  }
  if (typeof requestOpen === 'function') {
    Promise.resolve(requestOpen()).then(ok => { if (ok) input.click(); }).catch(() => {});
  }
}

let fileInputSeq = 0;

/** 產生唯一的 input id，給 <label for> 對應。 */
export function nextFileInputId(prefix = 'rt-file') {
  fileInputSeq += 1;
  return prefix + '-' + fileInputSeq;
}

/** 視覺隱藏用的 class：不能用 hidden／display:none，否則 Firefox 點 label 或程式 click 都打不開選檔視窗。 */
export const FILE_INPUT_CLASS = 'file-inv';

export function isVisuallyHiddenFileInput(el) {
  if (!el) return false;
  if (el.hidden || el.hasAttribute && el.hasAttribute('hidden')) return false;
  const cls = el.className || '';
  return /(?:^|\s)file-inv(?:\s|$)/.test(cls);
}
