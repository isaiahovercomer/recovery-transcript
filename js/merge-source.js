// 第 4 步合併要讀「原稿」還是「翻譯稿」：判斷、預設、記住該場聚會的選擇
import { textLang, splitSentences } from './text.js';

/** 稱主、稱神一律用「你」，不用「祢」「禰」。譯文輸出與帶入合併時都套用。 */
export function plainSecondPersonYou(text) {
  return String(text ?? '').replace(/[祢禰]/g, '你');
}

/** 把已存譯文各段的「祢／禰」改成「你」；有改動回傳 true。 */
export function sanitizeTranslationYou(p) {
  if (!p || !p.translation || !Array.isArray(p.translation.chunks)) return false;
  let changed = false;
  p.translation.chunks = p.translation.chunks.map(c => {
    if (c == null || c === '') return c;
    const n = plainSecondPersonYou(c);
    if (n !== c) changed = true;
    return n;
  });
  return changed;
}


const ATOMIC_PARA = /^(~ |> |## |@)/;
function isSingleSentencePara(p) {
  const t = String(p || '').trim();
  if (!t || ATOMIC_PARA.test(t)) return false;
  const parts = splitSentences(t);
  if (parts.length > 1) return false;
  if (t.length >= 180) return false;
  return /[。！？!?；.]$/.test(t);
}
function joinSentPieces(a, b) {
  if (!a) return b;
  if (!b) return a;
  if (/[A-Za-z]$/.test(a) || /^[A-Za-z]/.test(b)) {
    if (/\s$/.test(a) || /^\s/.test(b)) return a + b;
    return a + ' ' + b;
  }
  return a + b;
}

/**
 * 譯文若被模型逐句空行切開，依長度把同一段意思接回段落。
 * 經文／書報／小標／發言行不合併。不改用字。
 */
export function reflowOverSplitParas(text, { target = 280, maxSent = 8 } = {}) {
  const paras = String(text || '').split(/\n\s*\n/).map(s => s.trim()).filter(Boolean);
  const out = [];
  let buf = [];
  let bufLen = 0;
  const flush = () => {
    if (!buf.length) return;
    out.push(buf.reduce(joinSentPieces, ''));
    buf = [];
    bufLen = 0;
  };
  for (const para of paras) {
    if (ATOMIC_PARA.test(para) || !isSingleSentencePara(para)) {
      flush();
      out.push(para);
      continue;
    }
    if (buf.length && (buf.length >= maxSent || bufLen + para.length > target)) flush();
    buf.push(para);
    bufLen += para.length;
  }
  flush();
  return out.join('\n\n');
}

/** 已完成的翻譯正文（各段非空者接起來；同一段裏被空行切開的句子會接回段落） */
export function translationText(p) {
  return ((p && p.translation && p.translation.chunks) || []).filter(c => c && String(c).trim()).map(c => reflowOverSplitParas(plainSecondPersonYou(c))).join('\n\n').trim();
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

/** 原文指紋：用來判斷譯文是否已過時 */
export function textSig(s) {
  const raw = String(s || '');
  let h = 5381;
  for (let i = 0; i < raw.length; i++) h = ((h << 5) + h + raw.charCodeAt(i)) | 0;
  return raw.length + ':' + (h >>> 0).toString(16);
}

/** 上游逐字稿更新時標記譯文過時（不自動刪除，讓使用者決定是否重翻） */
export function markTranslationStale(p) {
  if (p && p.translation && hasTranslation(p)) p.translation.stale = true;
}

/** 已有譯文，且被標記過時、沒有指紋、或指紋與目前原文不符 */
export function translationIsStale(p, sourceText) {
  if (!hasTranslation(p)) return false;
  const tr = p.translation || {};
  if (tr.stale) return true;
  if (!tr.sourceSig) return true;
  return tr.sourceSig !== textSig(sourceText);
}

/** 開始重新翻譯：先清掉該方向的舊譯文 */
export function beginFreshTranslation(p, dir) {
  if (!p) return;
  p.translation = { dir, chunks: [], stale: false, sourceSig: null };
}

/** 翻譯完成後記住目前原文指紋 */
export function commitTranslationSource(p, sourceText) {
  if (!p || !p.translation) return;
  p.translation.stale = false;
  const hash = textSig(sourceText);
  p.translation.sourceSig = hash;
  p.translation.sourceHash = hash;
}

/** 把外部譯文寫進聚會：視為已完成，可立刻帶入合併或匯出，不必先走站內翻譯。 */
export function applyPastedTranslation(p, text, dir, sourceText) {
  if (!p) return false;
  const t = plainSecondPersonYou(String(text || ''));
  if (!t.trim()) { p.translation = null; return false; }
  const hash = textSig(sourceText || '');
  p.translation = {
    dir: dir || (p.translation && p.translation.dir) || '',
    chunks: [t.trim()],
    stale: false,
    sourceSig: hash,
    sourceHash: hash,
    status: 'done',
    total: 1,
    pasted: true,
  };
  return true;
}

