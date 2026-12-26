// 聚會步驟進度：完成條件與「前一步未完成則鎖定後續」。
import { hasSavedMerge } from './merge-persist.js';

export const STEPS_MSG = [['audio', '錄音'], ['transcript', '逐字稿'], ['outline', '綱要'], ['merge', '合併'], ['analyze', '標註匯出']];
export const STEPS_MTG = [['audio', '錄音'], ['transcript', '逐字稿'], ['minutes', '歸納總結']];

export function stepsOf(p) {
  return p?.type === 'meeting' ? STEPS_MTG : STEPS_MSG;
}

export function stepDone(p, id) {
  if (!p) return false;
  const n = p.audio ? (p.audio.chunks || []).length : 0;
  const all = st => n > 0 && (p.stages?.[st] || []).filter(x => x != null).length === n;
  // 0.36.0：逐字稿每一段都要有字才算完成。使用者清空某段（前面的步驟還有字）就算沒完成；
  // 整段本來就沒有聲音（每一步都是空的）仍算完成，不會卡住
  const blank = v => v == null || !String(v).trim();
  // 「本來就沒聲音」要有證據：前面幾步都真的跑過（存了字串）而且都是空的；只有分段文字的匯入稿清空了仍算沒完成
  const silent = i => ['correct', 'clean', 'raw'].every(st => typeof (p.stages[st] || [])[i] === 'string' && blank(p.stages[st][i]));
  const paraDone = () => all('para') && Array.from({ length: n }, (_, i) => i).every(i => !blank(p.stages.para[i]) || silent(i));
  // 0.39.0：「只轉寫」（上傳時選的）：每一段都有逐字辨識的字，就把第 2 步當作完成，可以直接看、匯出、做歸納總結；
  // 沒有分段稿，所以不會去動「去贅字／校正／分段」的進度數字（那些仍顯示沒做）
  const rawOnlyDone = () => !!p.transcribeOnly && all('raw') && Array.from({ length: n }, (_, i) => i).every(i => !blank(p.stages.raw[i]));
  const textReady = () => paraDone() || rawOnlyDone();
  const outline = !!(p.outline && String(p.outline.text || '').trim());
  // 0.35.0：按了「不使用綱要，直接標註逐字稿」且還沒有綱要：第 3、4 步視為完成，第 5 步直接標註逐字稿
  //（之後又貼了綱要，就回到正常的對齊流程；已做過標註的仍不鎖第 5 步）
  const skip = !outline && !!p.noOutline && p.type !== 'meeting';
  const done = {
    audio: !!p.audio,
    transcript: textReady(),
    outline: outline || (skip && textReady()),
    // 第 4 步須已存對齊結果；舊場若已做標註但還沒有 result，仍視為已合併以免第 5 步被鎖住
    merge: (outline && (all('para') || rawOnlyDone()) && (hasSavedMerge(p) || !!p.analysis)) || (skip && textReady()),
    analyze: !!p.analysis,
    minutes: !!(p.minutes && String(p.minutes).trim()),
  };
  // 0.36.0（Isaiah 決定）：第 2 步逐字稿沒完成（例如清空了某段）時，後面所有步驟一律不算完成、跟着上鎖；
  // 逐字稿補好就自動恢復（資料都還在，只是暫時不打勾）
  const order = stepsOf(p).map(st => st[0]);
  if (order.indexOf(id) > order.indexOf('transcript') && !done.transcript) return false;
  return done[id];
}

const TEXT_STAGES = ['raw', 'clean', 'correct', 'para'];
/**
 * 0.50.0：可不可以進第 2 步「逐字稿」。以前只看 p.audio，原檔還在準備／上傳、邊傳邊辨識、後端已在處理時
 * 都會被擋回第 1 步（顯示「請先完成上一步」）。只要下面任何一項成立就放行，第 2 步會顯示即時進度：
 * 已有錄音資料或網頁錄音、正在選檔／上傳、小段邊傳邊辨識、後端流程排隊／處理中／做完、已有任何逐字稿文字。
 * ctx：{ picking, uploading, liveBusy, liveChunks }（畫面端才知道的即時狀態）
 */
export function canEnterTranscript(p, ctx = {}) {
  if (!p) return false;
  if (p.audio || p.recording) return true;
  if (p.pipeline || p.lastPipeline || (p.jobs && Object.keys(p.jobs).length)) return true;
  if (TEXT_STAGES.some(st => (p.stages?.[st] || []).some(v => v != null && String(v).trim()))) return true;
  return !!(ctx && (ctx.picking || ctx.uploading || ctx.liveBusy || ctx.liveChunks));
}

/** 第 1 步永遠可進；第 2 步看 canEnterTranscript；其後須前一步已完成才解鎖。 */
export function stepUnlocked(p, id, ctx = {}) {
  const steps = stepsOf(p);
  const i = steps.findIndex(st => st[0] === id);
  if (i <= 0) return true;
  if (id === 'transcript') return canEnterTranscript(p, ctx);
  // 0.44.0：聚會信息的第 3 步「綱要」不必等錄音：可以先放綱目，之後再補錄音
  if (id === 'outline' && p?.type !== 'meeting' && !p?.audio) return true;
  return stepDone(p, steps[i - 1][0]);
}

export function firstOpenStep(p) {
  const steps = stepsOf(p);
  const open = steps.find(st => !stepDone(p, st[0]));
  return (open || steps[steps.length - 1])[0];
}

/**
 * 重開聚會時要進入的步驟：優先上次停留的步驟（若仍解鎖）；
 * 已完成標註則回第 5 步；否則回到第一個未完成步驟。
 */
export function resumeStep(p, ctx = {}) {
  const steps = stepsOf(p);
  const ids = new Set(steps.map(s => s[0]));
  const last = p && p.lastStep;
  if (last && ids.has(last) && stepUnlocked(p, last, ctx)) return last;
  if (p && p.type === 'meeting' && stepDone(p, 'minutes')) return 'minutes';
  if (p && p.type !== 'meeting' && stepDone(p, 'analyze')) return 'analyze';
  return firstOpenStep(p);
}

/**
 * 把公開協作列表的雲端步驟進度轉成 stepDone／stepsOf 能用的輕量物件（不含稿件正文）。
 */
export function projectFromWorkSteps(m) {
  const steps = (m && m.workSteps) || {};
  const audio = (m && (m.audioCount || 0) > 0) ? { chunks: [{}] } : null;
  const n = audio ? 1 : 0;
  return {
    type: (m && m.type) === 'meeting' ? 'meeting' : 'message',
    audio,
    outline: steps.outline ? { text: '1' } : null,
    stages: steps.transcript && n ? { para: ['1'] } : null,
    merge: steps.merge ? { result: { alignment: [] } } : null,
    analysis: steps.analyze ? { tags: { 0: 'x' } } : null,
    minutes: steps.minutes ? '1' : '',
  };
}
