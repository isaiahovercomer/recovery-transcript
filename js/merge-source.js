// 第 4 步合併要讀「原稿」還是「翻譯稿」：判斷、預設、記住該場聚會的選擇
import { textLang } from './text.js';

/** 已完成的翻譯正文（各段非空者接起來） */
export function translationText(p) {
  return ((p && p.translation && p.translation.chunks) || []).filter(c => c && String(c).trim()).join('\n\n').trim();
}

export function hasTranslation(p) {
  return !!translationText(p);
}

/** 翻譯方向的短標籤，例如「英文 → 中文」 */
export function translationDirLabel(p) {
  const d = p && p.translation && p.translation.dir;
  if (d === 'zh2en') return '中文 → 英文';
  if (d === 'en2zh') return '英文 → 中文';
  return '';
}

export function translationLang(p) {
  const d = p && p.translation && p.translation.dir;
  if (d === 'zh2en') return 'en';
  if (d === 'en2zh') return 'zh';
  const t = translationText(p);
  return t ? textLang(t) : '';
}

function outlineLangOf(p) {
  if (!p || !p.outline || !String(p.outline.text || '').trim()) return '';
  return p.outline.lang || textLang(p.outline.text);
}

/**
 * 還沒手動選過時的預設：有翻譯稿就優先用翻譯稿；
 * 若已有綱要且綱要語言和原稿一致、和翻譯稿不同，則維持原稿。
 */
export function defaultMergeSource(p, originalText) {
  if (!hasTranslation(p)) return 'original';
  const ol = outlineLangOf(p);
  if (ol) {
    const tl = translationLang(p);
    const sl = textLang(originalText || '');
    if (ol === sl && tl && ol !== tl) return 'original';
  }
  return 'translation';
}

/** 該場已手動選過就尊重選擇；翻譯稿被清掉時自動回到原稿 */
export function resolvedMergeSource(p, originalText) {
  const manual = p && p.mergeSourceManual;
  if (manual === 'translation') return hasTranslation(p) ? 'translation' : 'original';
  if (manual === 'original') return 'original';
  return defaultMergeSource(p, originalText);
}

export function mergeSourceText(p, originalText) {
  return resolvedMergeSource(p, originalText) === 'translation' ? translationText(p) : (originalText || '');
}

/** 「原稿」或「翻譯稿（英文 → 中文）」 */
export function mergeSourceLabel(p, originalText) {
  if (resolvedMergeSource(p, originalText) !== 'translation') return '原稿';
  const dir = translationDirLabel(p);
  return dir ? `翻譯稿（${dir}）` : '翻譯稿';
}

export function setMergeSource(p, src) {
  if (!p) return;
  p.mergeSourceManual = src === 'translation' ? 'translation' : 'original';
}

/** 對齊起點按來源分開記，切換原稿／翻譯稿時不會互相覆蓋 */
export function overridesForMerge(p, originalText) {
  const src = resolvedMergeSource(p, originalText);
  p.merge = p.merge || { overrides: {} };
  p.merge.bySource = p.merge.bySource || {};
  if (p.merge.bySource[src] == null) {
    p.merge.bySource[src] = (src === 'original' && p.merge.overrides) ? { ...p.merge.overrides } : {};
  }
  return p.merge.bySource[src];
}
