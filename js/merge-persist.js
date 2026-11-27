// 第 4 步合併對齊結果的存檔與還原：對齊結果必須寫入聚會資料，重開後不得要求重新對齊
import { resolvedMergeSource, mergeSourceText, textSig } from './merge-source.js';

export function mergeInputSig(p, originalText) {
  return {
    source: resolvedMergeSource(p, originalText),
    sourceSig: textSig(mergeSourceText(p, originalText)),
    outlineSig: textSig(p && p.outline && p.outline.text),
  };
}

function compactAlignment(alignment) {
  return (Array.isArray(alignment) ? alignment : []).map(a => ({
    j: a.j,
    unit: typeof a.unit === 'number' ? a.unit : -1,
    score: typeof a.score === 'number' ? a.score : 0,
    manual: !!a.manual,
  }));
}

/** 這場聚會已存有一次對齊結果（不論來源是否仍一致） */
export function hasSavedMerge(p) {
  const r = p && p.merge && p.merge.result;
  return !!(r && Array.isArray(r.alignment));
}

/** 存檔的對齊仍對應目前的綱要與合併來源正文 */
export function savedMergeMatches(p, originalText) {
  if (!hasSavedMerge(p)) return false;
  const r = p.merge.result;
  const cur = mergeInputSig(p, originalText);
  return r.source === cur.source && r.sourceSig === cur.sourceSig && r.outlineSig === cur.outlineSig;
}

export function savedAlignment(p) {
  return hasSavedMerge(p) ? compactAlignment(p.merge.result.alignment) : null;
}

/** 把本次對齊寫進 p.merge.result（須再呼叫 projects.save） */
export function persistMergeResult(p, originalText, alignment) {
  if (!p) return null;
  p.merge = p.merge || { overrides: {} };
  const sigs = mergeInputSig(p, originalText);
  const prevAt = (p.merge.result && p.merge.result.at) || 0;
  p.merge.result = {
    ...sigs,
    alignment: compactAlignment(alignment),
    at: Math.max(Date.now(), prevAt + 1),
  };
  return p.merge.result;
}

export function clearMergeResult(p) {
  if (p && p.merge) p.merge.result = null;
}
