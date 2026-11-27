// 整理要帶進 AI 請求的詞彙：去重、依語言偏好排序，並限制則數與字元，避免重複塞滿過長提示。

export const GLOSSARY_MAX_ITEMS = 180;
export const GLOSSARY_MAX_CHARS = 2400;

const HAN = /[\u3400-\u9FFF\uF900-\uFAFF]/;
const LAT = /[A-Za-z]/;

export function uniqueTerms(terms) {
  const out = [];
  const seen = new Set();
  for (const raw of terms || []) {
    const t = String(raw || '').trim();
    if (!t || t.length > 30) continue;
    if (seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}

/** zh：中文詞優先、仍保留必要英文專名；en：拉丁詞優先、仍保留必要中文詞。 */
export function preferByLang(terms, lang) {
  const list = uniqueTerms(terms);
  if (lang !== 'en' && lang !== 'zh') return list;
  const score = t => {
    const han = HAN.test(t);
    const lat = LAT.test(t);
    if (lang === 'en') return lat && !han ? 0 : lat ? 1 : 2;
    return han && !lat ? 0 : han ? 1 : 2;
  };
  return list
    .map((t, i) => ({ t, i, s: score(t) }))
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .map(x => x.t);
}

export function glossaryLang(p) {
  if (p && p.outline && p.outline.lang === 'en') return 'en';
  return 'zh';
}

/**
 * 依優先順序去重後裁到上限。joinSep 用來計算「、」連接後的字元數。
 */
export function trimGlossary(terms, { maxItems = GLOSSARY_MAX_ITEMS, maxChars = GLOSSARY_MAX_CHARS, lang, joinSep = '、' } = {}) {
  const list = preferByLang(terms, lang);
  const out = [];
  let chars = 0;
  const sep = joinSep.length;
  for (const t of list) {
    const add = (out.length ? sep : 0) + t.length;
    if (out.length >= maxItems || chars + add > maxChars) break;
    out.push(t);
    chars += add;
  }
  return out;
}

export function joinGlossary(terms, opts) {
  const sep = (opts && opts.joinSep) || '、';
  return trimGlossary(terms, opts).join(sep);
}
