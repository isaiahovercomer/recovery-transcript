// 一段文字的「指紋」與「這一格可不可以寫」的規則（前台與後端共用，兩邊算出來要一樣）。
// 0.30.28／後端 1.21.0：使用者手改過的段落不蓋——後端流程結束把結果寫進聚會時（worker/src/work.js 的 absorbPipelineRows）、
// 前台取回流程結果時（js/audio.js 的 pullServerPipeline），都要分得出「這一格從流程開始之後有沒有被人改過」。
// 指紋：空的（null、空字串、只有空白）一律是 ''；其餘是「長度＋兩個不同算法的雜湊」。不是密碼學雜湊，只用來比對同一格前後有沒有變。
export function slotSig(v) {
  const s = v == null ? '' : String(v);
  if (!s.trim()) return '';
  let a = 0x811c9dc5, b = 0x9e3779b9 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995); b ^= b >>> 15;
  }
  return s.length.toString(36) + '.' + (a >>> 0).toString(36) + '.' + (b >>> 0).toString(36);
}

/** 逐字稿流程會產生的四個階段（書報核對 quote、定稿 final 不是流程做的） */
export const PIPE_STAGES = ['raw', 'clean', 'correct', 'para'];

/**
 * 流程的結果可不可以寫進這一格。cur＝這一格現在的文字；base＝流程開始時這一格的指紋；got＝流程上一次寫進這一格的指紋。
 * 可以寫：這一格是空的、還是流程開始時的樣子、或還是流程自己上次寫的。其餘＝開始之後有人手改過，不蓋。
 */
export function canOverwriteSlot(cur, { base = '', got = '' } = {}) {
  const s = slotSig(cur);
  return !s || s === (base || '') || (!!got && s === got);
}

/** 交辦當下，這幾段各階段的指紋（空的不記）。鍵是「段:階段」，例如 "3:para" */
export function slotBase(p, idxs) {
  const out = {};
  for (const i of idxs || []) for (const st of PIPE_STAGES) { const h = slotSig(((p.stages || {})[st] || [])[i]); if (h) out[i + ':' + st] = h; }
  return out;
}
/**
 * 把後端做好的一格放進這場聚會，除非使用者在交辦之後改過那一格（使用者手改過的不蓋）。
 * 可以放：那一格是空的、還是交辦當下的樣子、或還是上一次從後端取回的樣子。回傳 'same'｜'set'｜'kept'。
 * pl＝p.pipeline；沒有 guard 的是 0.30.25 以前交辦的流程，照舊直接放。
 */
export function takeServerSlot(p, pl, st, i, text) {
  p.stages[st] = p.stages[st] || [];
  const cur = p.stages[st][i];
  if (cur === text) return 'same';
  if (pl && pl.guard) {
    const key = i + ':' + st;
    pl.got = pl.got || {};
    if (!canOverwriteSlot(cur, { base: (pl.base || {})[key], got: pl.got[key] })) return 'kept';
    pl.got[key] = slotSig(text);
  }
  p.stages[st][i] = text;
  return 'set';
}
