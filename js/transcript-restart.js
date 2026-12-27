// 0.53.0：第 2 步「清除逐字稿，重新辨識」。純資料：把目前這一份收成「上一份」（只留在這台裝置、不上傳），清空後從錄音重新做；
// 重新做的結果不滿意，可以換回上一份（換回時兩份對調，所以還能再換過來）。
import { hasTranscriptWork } from './prepare-guard.js';
import { markTranslationStale } from './merge-source.js';

const clone = v => (v == null ? v : JSON.parse(JSON.stringify(v)));
const audioShape = a => (a ? { chunks: clone(a.chunks || []), duration: a.duration || 0, mode: a.mode || '' } : null);

export function snapshotTranscript(p, now = Date.now()) {
  return { at: now, stages: clone(p.stages || {}), corrections: clone(p.corrections || []), quotes: clone(p.quotes || []), flags: clone(p.flags || {}),
    analysis: clone(p.analysis || null), boost: clone(p.boost || null), transcribeOnly: !!p.transcribeOnly, audio: audioShape(p.audio) };
}
/** 有錄音、有逐字稿、沒有正在處理，才能重新辨識 */
export function canRestart(p) {
  return !!(p && !p.sample && p.audio && p.audio.mode !== 'text' && (p.audio.chunks || []).length && !p.pipeline && hasTranscriptWork(p));
}
export function hasPrevTranscript(p) {
  return !!(p && p.prevTranscript && p.audio && p.audio.mode !== 'text' && !p.pipeline && hasTranscriptWork(p.prevTranscript));
}
/** 清空逐字稿（錄音、綱要、譯文、合併、會議記錄都不動；譯文標成過時）。舊的那一份放進 p.prevTranscript。 */
export function clearTranscript(p, now = Date.now()) {
  p.prevTranscript = snapshotTranscript(p, now);
  p.stages = {}; p.corrections = []; p.quotes = []; p.analysis = null; p.lastPipeline = null;
  delete p.transcribeOnly; delete p.boost;
  for (const k of Object.keys(p.flags || {})) if (/^(raw|rawAlert|clean|correct|para)\d+$/.test(k)) delete p.flags[k];
  // 各段以前的辨識工作也要丟掉，不然會直接取回舊結果
  for (const k of Object.keys(p.jobs || {})) if (/^raw\d+L?$/.test(k)) delete p.jobs[k];
  markTranslationStale(p);
  return p;
}
/** 換回上一份；目前這一份有字的話變成新的「上一份」 */
export function restoreTranscript(p, now = Date.now()) {
  const v = p.prevTranscript;
  if (!v) return false;
  const cur = hasTranscriptWork(p) ? snapshotTranscript(p, now) : null;
  p.stages = clone(v.stages); p.corrections = clone(v.corrections); p.quotes = clone(v.quotes); p.analysis = clone(v.analysis);
  if (v.boost) p.boost = clone(v.boost); else delete p.boost;
  p.flags = { ...(p.flags || {}) };
  for (const k of Object.keys(p.flags)) if (/^(raw|rawAlert|clean|correct|para)\d+$/.test(k)) delete p.flags[k];
  Object.assign(p.flags, clone(v.flags));
  if (v.transcribeOnly) p.transcribeOnly = true; else delete p.transcribeOnly;
  if (v.audio && v.audio.chunks.length && p.audio) { p.audio.chunks = clone(v.audio.chunks); if (v.audio.duration) p.audio.duration = v.audio.duration; if (v.audio.mode) p.audio.mode = v.audio.mode; }
  p.lastPipeline = null;
  if (cur) p.prevTranscript = cur; else delete p.prevTranscript;
  markTranslationStale(p);
  return true;
}
