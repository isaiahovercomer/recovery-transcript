// 一篇逐字稿的「整篇資訊」與自動辨識門檻（純函式；前台送給後端，後端用它判斷整篇是不是都做完了）
import { hasStageText } from './stages-core.js';

/** 太短的錄音（多半是誤觸錄音）不自動辨識；後端用同一個門檻（worker/src/pipeline-notify.js） */
export const MIN_AUTO_SEC = 10;

/** 整篇共幾段、哪幾段先前已經做完（有分段文字） */
export function pieceInfo(p) {
  const all = (p.audio && p.audio.chunks) || [];
  return { total: all.length, done: all.filter(c => hasStageText(((p.stages || {}).para || [])[c.i])).map(c => c.i) };
}
