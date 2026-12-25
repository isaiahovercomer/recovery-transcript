// 第 4 步合併要讀「原稿」還是「翻譯稿」：判斷、預設、記住該場聚會的選擇
import { textLang } from './text.js';
import { applyZhFixes } from './ministry-lexicon.js';
import { dedupeBlocks, removeTandemRepeats } from './dedupe.js';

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
/** 同一段內的單一換行接成連續文字；中文直接接，西文補空格。 */
export function joinSingleNewlines(s) {
  return String(s || '').replace(/\r\n?/g, '\n').replace(/([^\n])\n(?!\n)/g, (m, ch) => (
    /[A-Za-z0-9]$/.test(ch) ? ch + ' ' : ch
  )).replace(/[ \t]+/g, ' ').trim();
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
function isAtomicPara(p) {
  return ATOMIC_PARA.test(String(p || '').trim());
}

/**
 * 譯文若被模型用空行逐句（或兩三句一組）切開，依字數接回段落。
 * 不要求「只能有一個句號」：真實譯文一行常已含兩三個句號，約 20～40 字。
 * 同一段內的單一換行一律先接起來。經文／書報／小標／發言行不合併。不改用字。
 */
export const REFLOW_TARGET = 280;
/** 已超過此字數的段落視為完整段，不再與下一段對接；短於此的才是被空行切開的片段。 */
export const REFLOW_FRAGMENT = 100;
export function reflowOverSplitParas(text, { target = REFLOW_TARGET, fragment = REFLOW_FRAGMENT } = {}) {
  const paras = String(text || '').split(/\n\s*\n/).map(joinSingleNewlines).filter(Boolean);
  const out = [];
  let buf = [];
  let bufLen = 0;
  const flush = () => {
    if (!buf.length) return;
    out.push(buf.reduce(joinSentPieces, ''));
    buf = [];
    bufLen = 0;
  };
  const isFragment = p => p.length < fragment;
  for (const para of paras) {
    if (isAtomicPara(para)) {
      flush();
      out.push(para);
      continue;
    }
    if (!isFragment(para)) {
      flush();
      out.push(para);
      continue;
    }
    if (buf.length && bufLen + para.length > target) flush();
    buf.push(para);
    bufLen += para.length;
  }
  flush();
  return out.join('\n\n');
}

function blockPlain(b) {
  return joinSingleNewlines((b && b.runs || []).map(r => r && r.t || '').join(''));
}

/**
 * 合併稿裏同一綱要點、相鄰過短的正文段，依字數接回一段。
 * 不跨越綱要點、經文、引文、小標、發言人。不改用字。
 */
export function reflowMergedBlocks(blocks, { target = REFLOW_TARGET } = {}) {
  const out = [];
  let buf = null;
  const flush = () => { if (buf) out.push(buf); buf = null; };
  for (const b of blocks || []) {
    if (!b || b.k !== 'p' || isAtomicPara(blockPlain(b))) {
      flush();
      if (b) out.push(b);
      continue;
    }
    const t = blockPlain(b);
    if (!buf) {
      buf = { ...b, runs: [...(b.runs || [])] };
      continue;
    }
    const prev = blockPlain(buf);
    const same = (buf.level || 0) === (b.level || 0);
    const bothSolid = prev.length >= REFLOW_FRAGMENT && t.length >= REFLOW_FRAGMENT;
    if (!same || bothSolid || prev.length + t.length > target) {
      flush();
      buf = { ...b, runs: [...(b.runs || [])] };
      continue;
    }
    buf.runs = [...buf.runs, ...(b.runs || [])];
  }
  flush();
  return out;
}

/** 已完成的翻譯正文（各音檔段先接段，整篇再依字數接一次，避免段界把短句拆開） */
export function translationText(p) {
  const parts = ((p && p.translation && p.translation.chunks) || [])
    .filter(c => c && String(c).trim())
    .map(c => reflowOverSplitParas(plainSecondPersonYou(c)));
  return reflowOverSplitParas(parts.join('\n\n')).trim();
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

/** 合併前自動去掉「整段貼了兩次以上」：只留完整的第一次（p.keepDuplicates 為真時不處理） */
export function mergeSourceText(p, originalText) {
  const t = resolvedMergeSource(p, originalText) === 'translation' ? translationText(p) : (originalText || '');
  return p && p.keepDuplicates ? t : dedupeBlocks(t).text;
}
export function mergeSourceDuplicates(p, originalText) {
  const t = resolvedMergeSource(p, originalText) === 'translation' ? translationText(p) : (originalText || '');
  const r = dedupeBlocks(t);
  return r.removed.length ? { runs: r.removed.length, chars: r.removedChars } : null;
}

/**
 * 0.48.7：修掉譯文裏「緊接着一字不差又出現一次」的整段（0.48.6 以前的錯誤留下的：後端翻好的第 2 段以後被接進來兩次）。
 * 只動譯文；修過回傳拿掉的字數（沒有就回 0）。修完的譯文存成完整的一份。
 */
export function repairTranslationWording(p) {
  // 0.49.1：已經翻好的中文譯文，也照固定用語改正（主桌聚會→擘餅聚會等）；回傳改了幾處
  const tr = p && p.translation;
  if (!tr || tr.dir !== 'en2zh' || !Array.isArray(tr.chunks)) return 0;
  let n = 0;
  tr.chunks = tr.chunks.map(c => {
    if (!c) return c;
    const f = applyZhFixes(c);
    if (f !== c) n++;
    return f;
  });
  return n;
}
export function repairTranslationRepeats(p) {
  const tr = p && p.translation;
  if (!tr || !Array.isArray(tr.chunks)) return 0;
  const filled = tr.chunks.filter(c => c && String(c).trim());
  if (!filled.length) return 0;
  // 整份一段（或一段之後又被接了幾段）的譯文：接起來整份檢查；正常分段的譯文：各段自己檢查
  if (tr.pasted || filled.length === 1) {
    const r = removeTandemRepeats(filled.join('\n\n'));
    if (!r.removedChars) return 0;
    tr.chunks = [r.text]; tr.total = 1; tr.status = 'done'; tr.pasted = true; delete tr.unitSigs; delete tr.remote;
    return r.removedChars;
  }
  let n = 0;
  tr.chunks = tr.chunks.map(c => { if (!c || !String(c).trim()) return c; const r = removeTandemRepeats(c); n += r.removedChars; return r.removedChars ? r.text : c; });
  return n;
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

