// 重新處理錄音前的檢查，以及大檔／長錄音的風險判斷（純資料，不開對話框）。

export const LARGE_FILE_BYTES = 80 * 1024 * 1024;
export const HUGE_FILE_BYTES = 200 * 1024 * 1024;
export const LONG_AUDIO_SEC = 60 * 60;

export function hasTranscriptWork(p) {
  if (!p || !p.stages) return false;
  return ['raw', 'clean', 'correct', 'para', 'quote'].some(s => (p.stages[s] || []).some(x => x != null && String(x).trim()));
}

/** 這場聚會已有逐字稿、翻譯、標註、對齊或修改稿，重跑處理會清掉。 */
export function hasDownstreamWork(p) {
  if (!p) return false;
  if (hasTranscriptWork(p)) return true;
  if (p.translation && (p.translation.text || (Array.isArray(p.translation.chunks) && p.translation.chunks.some(Boolean)))) return true;
  if (p.analysis) return true;
  if (p.minutes && String(p.minutes).trim()) return true;
  if (p.merge && (p.merge.result || (p.merge.edited && p.merge.edited.blocks))) return true;
  return false;
}

export const PREPARE_WIPE_TITLE = '重新處理錄音？';
export const PREPARE_WIPE_BODY = '重新處理會重算後續階段：已做好的逐字稿、翻譯、對齊與標註都會清除，無法復原。確定要繼續嗎？';
export const PREPARE_WIPE_OK = '確定重算';

export function isUncompressedAudio(file) {
  const s = `${(file && file.name) || ''} ${(file && file.type) || ''}`;
  return /\.(wav|wave|aiff|aif|pcm|flac)(\b|$)/i.test(s) || /audio\/(wav|x-wav|wave|aiff|flac|l16)/i.test(s);
}

export function largeAudioRisk(file, duration = 0) {
  const size = (file && file.size) || 0;
  const dur = Number(duration) || 0;
  const uncompressed = isUncompressedAudio(file);
  const long = dur >= LONG_AUDIO_SEC;
  const large = size >= LARGE_FILE_BYTES;
  const huge = size >= HUGE_FILE_BYTES;
  if (!uncompressed && !long && !large && !huge) return null;
  return { uncompressed, long, large, huge, size, duration: dur };
}

export function largeAudioWarning(risk) {
  if (!risk) return '';
  const bits = [];
  if (risk.uncompressed) bits.push('這是未壓縮的音檔（例如 WAV）');
  if (risk.long) bits.push('錄音長度約達一小時或更長');
  if (risk.huge) bits.push('檔案超過 200 MB');
  else if (risk.large) bits.push('檔案比較大（約 80 MB 以上）');
  const head = bits.length ? bits.join('，') + '。' : '這個音檔比較大。';
  return head + '在手機上降噪或轉檔時，記憶體可能不夠而失敗。建議先在電腦處理，或改用較小的 m4a／mp3。iPhone 建議用系統錄音機錄完再選檔（不要在網頁上錄超長的未壓縮檔）。';
}

export const LARGE_AUDIO_TITLE = '這個音檔比較大';
export const LARGE_AUDIO_OK = '仍要處理';
