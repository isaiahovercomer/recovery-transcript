// 中文全稱經文出處解析（腓立比書一章二十一節上半…），並與簡稱出處一併抽出。
import { BOOKS, ZH_NAME_ALIASES, allAbbrs, bookByAbbr, BY_OSIS } from './books.js';
import { zhNumToInt, parseRefs } from './text.js';

const NUM = '(?:[一二三四五六七八九十百○〇零]+|\\d+)';
const HALF = '(?:[上下]半?|半[上下])';
const RANGE_SEP = '[至到～~－—]';

function aliasesFor(b) {
  const names = [b.zh];
  if (b.zh.endsWith('福音')) {
    const stem = b.zh.slice(0, -2);
    if (stem !== '約翰') names.push(stem);
  } else if (b.zh.endsWith('書') && b.zh.length >= 4) {
    const stem = b.zh.slice(0, -1);
    if (stem !== '約翰') names.push(stem);
  }
  return names;
}

const NAME_ENTRIES = BOOKS.flatMap(b => aliasesFor(b).map(name => ({ name, book: b })))
  .concat(Object.entries(ZH_NAME_ALIASES).map(([alias, official]) => {
    const book = BOOKS.find(b => b.zh === official);
    return book ? { name: alias, book } : null;
  }).filter(Boolean))
  .sort((a, b) => b.name.length - a.name.length);
const BOOK_MAP = Object.fromEntries(NAME_ENTRIES.map(x => [x.name, x.book]));
const NAME_RE = NAME_ENTRIES.map(x => x.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');

export function parseZhOrArabicNum(s) {
  const t = String(s || '').trim();
  if (!t) return NaN;
  if (/^\d+$/.test(t)) return +t;
  return zhNumToInt(t);
}

function halfOf(s) {
  if (!s) return '';
  if (/上/.test(s)) return '上';
  if (/下/.test(s)) return '下';
  return '';
}

// 同章「八章一至二節」，也含跨章「二章八節至三章五節」「二章八節到三章五節」
const FULL_BODY = `(?:第)?(${NUM})章(?:第)?(${NUM})(?:節)?(?:(?:${RANGE_SEP})(?:(?:第)?(${NUM})章(?:第)?(${NUM})(?:節)?|(${NUM})(?:節)?))?(?:節)?(${HALF})?`;
export const ZH_FULL_REF_SOURCE = `(${NAME_RE})${FULL_BODY}`;
export const ZH_FULL_REF_RE = new RegExp(ZH_FULL_REF_SOURCE, 'g');
const ONE_CH_SOURCE = `(${NAME_RE})(?:第)?(${NUM})節(${HALF})?`;
const ONE_CH_RE = new RegExp(ONE_CH_SOURCE, 'g');
const allMatches = (source, s) => [...String(s || '').matchAll(new RegExp(source, 'g'))];

function toRef(book, ch, from, to, half) {
  const c = parseZhOrArabicNum(ch);
  const f = parseZhOrArabicNum(from);
  const t = to ? parseZhOrArabicNum(to) : f;
  if (!c || !f || Number.isNaN(c) || Number.isNaN(f)) return null;
  return { osis: book.osis, ch: c, from: f, to: Number.isNaN(t) ? f : t, half: halfOf(half) };
}

/** 跨章範圍帶 endCh／endTo；倒退的範圍只保留起點。 */
function toRangeRef(book, startCh, startVs, endCh, endVs, half) {
  const r = toRef(book, startCh, startVs, endVs || startVs, half);
  if (!r) return null;
  if (endCh == null || endCh === '') return r;
  const ec = parseZhOrArabicNum(endCh);
  const ev = endVs ? parseZhOrArabicNum(endVs) : NaN;
  if (!ec || Number.isNaN(ec) || !ev || Number.isNaN(ev)) return r;
  if (ec < r.ch || (ec === r.ch && ev < r.from)) return r;
  if (ec === r.ch) return { ...r, to: ev };
  return { ...r, to: r.from, endCh: ec, endTo: ev };
}

function refFromFullMatch(book, m) {
  // m[1]=書名, m[2]=起章, m[3]=起節, m[4]=迄章（跨章）, m[5]=迄節（跨章）, m[6]=迄節（同章）, m[7]=上下半
  if (m[4]) return toRangeRef(book, m[2], m[3], m[4], m[5], m[7]);
  return toRef(book, m[2], m[3], m[6], m[7]);
}

/** 解析中文全稱出處，例如「腓立比書一章二十一節上半」「羅馬書八章一至二節」。 */
export function parseZhFullRefs(str) {
  const s = String(str || '');
  const out = [];
  if (!s) return out;
  for (const m of allMatches(ZH_FULL_REF_SOURCE, s)) {
    const book = BOOK_MAP[m[1]];
    if (!book) continue;
    const r = refFromFullMatch(book, m);
    if (r) out.push(r);
  }
  for (const m of allMatches(ONE_CH_SOURCE, s)) {
    const book = BOOK_MAP[m[1]];
    if (!book || book.ch !== 1) continue;
    const r = toRef(book, '1', m[2], m[2], m[3]);
    if (!r) continue;
    if (out.some(x => x.osis === r.osis && x.ch === 1 && x.from === r.from)) continue;
    out.push(r);
  }
  return out;
}

function overlaps(a0, a1, b0, b1) {
  return a0 < b1 && b0 < a1;
}

/**
 * 從一段綱要／讀經文字抽出所有出處：中文全稱＋恢復本簡稱（弗三16）。
 * 保持從左到右的順序，並沿用 defaultBook 給簡稱連引。
 */
export function extractRefs(text, defaultBook = null) {
  const s = String(text || '');
  const hits = [];
  for (const m of allMatches(ZH_FULL_REF_SOURCE, s)) {
    const refs = parseZhFullRefs(m[0]);
    if (refs.length) hits.push({ start: m.index, end: m.index + m[0].length, refs, kind: 'full' });
  }
  for (const m of allMatches(ONE_CH_SOURCE, s)) {
    const refs = parseZhFullRefs(m[0]);
    if (!refs.length) continue;
    if (hits.some(h => overlaps(h.start, h.end, m.index, m.index + m[0].length))) continue;
    hits.push({ start: m.index, end: m.index + m[0].length, refs, kind: 'full' });
  }
  let last = defaultBook;
  for (const m of allMatches(SHORT_REF_SOURCE, s)) {
    if (hits.some(h => overlaps(h.start, h.end, m.index, m.index + m[0].length))) continue;
    const refs = parseShortRefs(m[0], last);
    if (!refs.length) continue;
    last = refs[refs.length - 1].osis;
    hits.push({ start: m.index, end: m.index + m[0].length, refs, kind: 'short' });
  }
  hits.sort((a, b) => a.start - b.start);
  return hits.flatMap(h => h.refs);
}

/* ---------- 簡稱出處（含啓等異體）與「與註1」 ---------- */
const CH = '[一二三四五六七八九十○〇]+';
const VS = '\\d+[上下]?(?:[～~]\\d+[上下]?)?';
const CROSS_TAIL = `(?:${RANGE_SEP}${CH}\\d+[上下]?)?`;
const ONE = `(?:${CH})?${VS}(?:節)?${CROSS_TAIL}`;
const ABBRS = allAbbrs().map(a => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
const ABBR_ALT = ABBRS.join('|');

/** 與 text.js 的 REF_SOURCE 相同結構，但簡稱含職事異體（啓／啟 等），並含跨章「歌二8～三5」 */
export const SHORT_REF_SOURCE = `(?:(?:參)?(?:${ABBR_ALT})|(?<=[─—]))${CH}${VS}${CROSS_TAIL}(?:[，,](?:${ABBR_ALT})?${ONE})*`;
export const SHORT_REF_RE = new RegExp(SHORT_REF_SOURCE, 'g');

const CROSS_SHORT_SOURCE = `(${ABBR_ALT})?(${CH})(\\d+)[上下]?${RANGE_SEP}(${CH})(\\d+)[上下]?`;

/** 綱目括號內的「與註1」「並註2」「註1～2」等，與經文出處一併標紅 */
export const NOTE_REF_SOURCE = '(?:[與並及和])?註[一二三四五六七八九十百零〇○\\d]+(?:[～~－—至到][一二三四五六七八九十百零〇○\\d]+)?';
export const NOTE_REF_RE = new RegExp(NOTE_REF_SOURCE, 'g');

function normalizeShortRefText(str) {
  let s = String(str || '').replace(/^參/, '');
  for (const abbr of allAbbrs()) {
    const official = (bookByAbbr(abbr) || {}).abbr;
    if (official && official !== abbr) s = s.split(abbr).join(official);
  }
  return s;
}

function bookFromAbbrOrOsis(abbr, defaultBook) {
  if (abbr) return bookByAbbr(abbr) || null;
  if (!defaultBook) return null;
  return BY_OSIS[defaultBook] || BOOKS.find(b => b.osis === defaultBook) || null;
}

/** 解析簡稱出處，認得「啓二一18～21」等異體書卷，以及跨章「歌二8～三5」。 */
export function parseShortRefs(str, defaultBook = null) {
  const s = normalizeShortRefText(str);
  const out = [];
  let last = defaultBook;
  let cursor = 0;
  const re = new RegExp(CROSS_SHORT_SOURCE, 'g');
  let m;
  while ((m = re.exec(s))) {
    if (m.index > cursor) {
      const refs = parseRefs(s.slice(cursor, m.index), last);
      out.push(...refs);
      if (refs.length) last = refs[refs.length - 1].osis;
    }
    const book = bookFromAbbrOrOsis(m[1], last);
    const r = book ? toRangeRef(book, m[2], m[3], m[4], m[5], '') : null;
    if (r) {
      out.push(r);
      last = r.osis;
    }
    cursor = m.index + m[0].length;
  }
  if (cursor < s.length) out.push(...parseRefs(s.slice(cursor), last));
  else if (cursor === 0) out.push(...parseRefs(s, last));
  return out;
}

/** 一個出處展開時，超過此節數改寫「從畧。」以免過長範圍灌滿綱目。 */
export const MAX_OUTLINE_VERSES = 40;
/** 跨章時中間各章取到章末，實際節數由 getVerses 依語料截到該章最後一節。 */
export const OPEN_CHAPTER_END = 999;

/** 把一個出處（可含 endCh／endTo）拆成逐章 {osis,ch,from,to}。 */
export function chapterRangesForRef(r) {
  if (!r || !r.osis || !r.ch || !r.from) return [];
  const startCh = r.ch;
  const endCh = (r.endCh && r.endCh >= startCh) ? r.endCh : startCh;
  const out = [];
  for (let ch = startCh; ch <= endCh; ch++) {
    const from = ch === startCh ? r.from : 1;
    const to = ch === endCh
      ? (r.endCh ? (r.endTo || r.from) : (r.to || r.from))
      : OPEN_CHAPTER_END;
    out.push({ osis: r.osis, ch, from, to });
  }
  return out;
}

export function crossChapterRangeLabel(r, label) {
  if (!r || typeof label !== 'function') return '';
  if (r.endCh && r.endCh !== r.ch) {
    return `${label({ osis: r.osis, ch: r.ch, from: r.from })}~${r.endCh}:${r.endTo}`;
  }
  const to = Math.max(r.from, r.to || r.from);
  return label({ ...r, to });
}

/**
 * 依「綱目附經文」列出經文行。跨章範圍會依序展開每一章的每一節。
 * 同一點裏重複的節不再列；單一出處超過 cap 節寫「從畧。」。
 */
export async function linesForOutlineRefs(refs, getVerses, label, cap = MAX_OUTLINE_VERSES) {
  const lines = [];
  const seen = new Set();
  for (const r of (refs || []).slice(0, cap)) {
    const collected = [];
    let overflow = false;
    for (const seg of chapterRangesForRef(r)) {
      const vs = await getVerses({ osis: seg.osis, ch: seg.ch, from: seg.from, to: seg.to });
      for (const v of vs || []) {
        const key = `${seg.osis}.${seg.ch}.${v.n}`;
        if (seen.has(key) || collected.some(x => x.key === key)) continue;
        collected.push({ key, osis: seg.osis, ch: seg.ch, n: v.n, zh: v.zh });
        if (collected.length > cap) { overflow = true; break; }
      }
      if (overflow) break;
    }
    if (overflow) {
      lines.push(`${crossChapterRangeLabel(r, label)}　從畧。`);
      continue;
    }
    for (const v of collected) {
      seen.add(v.key);
      lines.push(`${label({ osis: v.osis, ch: v.ch, from: v.n })}　${v.zh}`);
    }
  }
  return lines;
}

/* ---------- 0.48.0：逐字稿裏「指引到經文」的說法，一律標暗紅（只到章、第N節、詩歌首數也算） ---------- */
const ZNUM = '(?:[一二三四五六七八九十百○〇零兩]+|\\d+)';
/** 「羅馬八章」「羅馬書第八章」「約翰福音三章」（只到章，沒有節） */
const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// 口語常說「羅馬八章」「以弗所二章」「馬太五章」：書名去掉最後一個字（書、福音、記、傳、紀）也算；簡稱（羅、林前）也算
const SPOKEN_NAMES = [...new Set([
  ...BOOKS.flatMap(b => [b.zh, b.zh.length >= 3 && /[書記傳紀]$/.test(b.zh) ? b.zh.slice(0, -1) : '', b.zh.endsWith('福音') ? b.zh.slice(0, -2) : '']),
  ...allAbbrs(), '啟示錄', '啓示錄', '啟示', '啓示', '詩篇', '詩',
])].filter(x => x && x.length >= 1).sort((a, b) => b.length - a.length).map(esc).join('|');
export const CHAPTER_ONLY_SOURCE = `(?:${SPOKEN_NAMES})(?:第)?${ZNUM}章(?:(?:第)?${ZNUM}(?:節)?(?:${RANGE_SEP}(?:第)?${ZNUM}(?:節)?)?(?:${HALF})?)?`;
export const CHAPTER_ONLY_RE = new RegExp(CHAPTER_ONLY_SOURCE, 'g');
/** 「在第三節」「第十一節」「第四章」（上下文已經在談某卷書時的指引） */
export const BARE_VERSE_SOURCE = `第${ZNUM}[節章](?:${RANGE_SEP}${ZNUM}[節章]?)?`;
/** 詩歌首數：「詩歌第524首」「大本詩歌四四四首」「第524首和第525首」 */
export const HYMN_REF_SOURCE = `(?:(?:大本|補充本|中文|英文)?詩歌|補充本)?第?${ZNUM}首(?:[和與及、，,]第?${ZNUM}首)*`;
export const HYMN_REF_RE = new RegExp(HYMN_REF_SOURCE, 'g');
