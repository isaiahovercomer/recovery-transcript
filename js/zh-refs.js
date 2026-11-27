// 中文全稱經文出處解析（腓立比書一章二十一節上半…），並與簡稱出處一併抽出。
import { BOOKS } from './books.js';
import { zhNumToInt, parseRefs, REF_RE } from './text.js';

const NUM = '(?:[一二三四五六七八九十百○〇零]+|\\d+)';
const HALF = '(?:[上下]半?|半[上下])';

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

const FULL_BODY = `(?:第)?(${NUM})章(?:第)?(${NUM})(?:節)?(?:(?:[至到～~－—]|至)(${NUM})(?:節)?)?(?:節)?(${HALF})?`;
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

/** 解析中文全稱出處，例如「腓立比書一章二十一節上半」「羅馬書八章一至二節」。 */
export function parseZhFullRefs(str) {
  const s = String(str || '');
  const out = [];
  if (!s) return out;
  for (const m of allMatches(ZH_FULL_REF_SOURCE, s)) {
    const book = BOOK_MAP[m[1]];
    if (!book) continue;
    const r = toRef(book, m[2], m[3], m[4], m[5]);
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
  for (const m of allMatches(REF_RE.source, s)) {
    if (hits.some(h => overlaps(h.start, h.end, m.index, m.index + m[0].length))) continue;
    const refs = parseRefs(m[0], last);
    if (!refs.length) continue;
    last = refs[refs.length - 1].osis;
    hits.push({ start: m.index, end: m.index + m[0].length, refs, kind: 'short' });
  }
  hits.sort((a, b) => a.start - b.start);
  return hits.flatMap(h => h.refs);
}
