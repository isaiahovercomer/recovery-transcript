// 翻譯切段與斷點續翻：把長稿切成可快速完成的單位，逐段存檔，原稿不變就可從中斷處繼續。
import { textSig } from './merge-source.js';

/** 每段原文上限（字元）。超過就再切，避免整篇變成 1/1、切畫面就整段白費。 */
export const MAX_TRANSLATE_CHARS = 1600;

const joinPara = (a, b) => (a ? a + '\n\n' + b : b);

function splitSentences(s) {
  const out = [], re = /[^。！？；!?.;]+[。！？；!?.;]+(?:["」』”’])?|\S+$/g;
  const parts = String(s || '').match(re);
  if (!parts || !parts.length) return [s];
  return parts.map(x => x.trim()).filter(Boolean);
}

function hardCut(s, max) {
  const t = String(s || '');
  if (t.length <= max) return [t];
  const out = [];
  let i = 0;
  while (i < t.length) {
    if (t.length - i <= max) { out.push(t.slice(i)); break; }
    let end = i + max;
    const slice = t.slice(i, end);
    const br = Math.max(slice.lastIndexOf('，'), slice.lastIndexOf('、'), slice.lastIndexOf('；'), slice.lastIndexOf(';'), slice.lastIndexOf(','), slice.lastIndexOf(' '), slice.lastIndexOf('\n'));
    if (br >= Math.floor(max * 0.5)) end = i + br + 1;
    out.push(t.slice(i, end).trim());
    i = end;
  }
  return out.filter(Boolean);
}

function splitLongPara(para, max) {
  if (para.length <= max) return [para];
  // 經文／書報段盡量整段保留；真的太長才硬切
  if (/^[~>] /.test(para) && para.length <= Math.round(max * 1.4)) return [para];
  const out = [];
  let buf = '';
  for (const sen of splitSentences(para)) {
    if (buf && (buf.length + sen.length) <= max) { buf += sen; continue; }
    if (buf) out.push(buf);
    if (sen.length <= max) buf = sen;
    else { out.push(...hardCut(sen, max)); buf = ''; }
  }
  if (buf) out.push(buf);
  return out;
}

/** 依段落與句號把全文切成不超過上限的單位；同一段原文永遠切出一樣的結果。 */
export function splitTranslateUnits(text, maxChars = MAX_TRANSLATE_CHARS) {
  const src = String(text || '').trim();
  if (!src) return [];
  const max = Math.max(400, maxChars | 0);
  const units = [];
  let buf = '';
  const flush = () => { if (buf) { units.push(buf); buf = ''; } };
  for (const raw of src.split(/\n\s*\n/)) {
    const para = raw.trim();
    if (!para) continue;
    if (buf && (buf.length + 2 + para.length) <= max) { buf = joinPara(buf, para); continue; }
    if (buf) flush();
    if (para.length <= max) { buf = para; continue; }
    for (const piece of splitLongPara(para, max)) {
      if (buf && (buf.length + 2 + piece.length) <= max) buf = joinPara(buf, piece);
      else { flush(); buf = piece; }
    }
  }
  flush();
  return units;
}


/** 把一段對半再切（優先在段落、句號處），單段仍超限時可再送一次。 */
export function splitInHalf(text) {
  const t = String(text || '').trim();
  if (t.length < 80) return [t];
  const mid = Math.floor(t.length / 2);
  const window = t.slice(Math.max(0, mid - Math.floor(t.length * 0.25)), Math.min(t.length, mid + Math.floor(t.length * 0.25)));
  const marks = ['\n\n', '。', '！', '？', '. ', '; ', '；', '，', ', ', '\n'];
  let cut = mid;
  let found = -1;
  const start = Math.max(0, mid - Math.floor(t.length * 0.25));
  for (const m of marks) {
    const left = t.lastIndexOf(m, mid);
    const right = t.indexOf(m, mid);
    const cand = [];
    if (left >= start) cand.push(left + m.length);
    if (right >= 0 && right <= mid + Math.floor(t.length * 0.25)) cand.push(right + m.length);
    if (cand.length) { cut = cand.reduce((a, b) => Math.abs(a - mid) <= Math.abs(b - mid) ? a : b); found = cut; break; }
  }
  if (found < 1 || found >= t.length - 1) cut = mid;
  const a = t.slice(0, cut).trim(), b = t.slice(cut).trim();
  return b ? [a, b] : [t];
}

export function countFilled(chunks, total) {
  const list = chunks || [];
  const n = total != null ? total : list.length;
  let c = 0;
  for (let i = 0; i < n; i++) if (list[i] && String(list[i]).trim()) c++;
  return c;
}

export function firstMissingIndex(chunks, total) {
  const list = chunks || [];
  const n = total != null ? total : list.length;
  for (let i = 0; i < n; i++) if (!list[i] || !String(list[i]).trim()) return i;
  return n;
}

/**
 * 判斷這場聚會的譯文該從頭翻還是從中斷處續翻。
 * 回傳 { mode: 'fresh'|'resume'|'done', units, hash, start, done, total }
 */
export function inspectTranslation(p, sourceText, dir, { maxChars = MAX_TRANSLATE_CHARS } = {}) {
  const units = splitTranslateUnits(sourceText, maxChars);
  const hash = textSig(sourceText || '');
  const total = units.length;
  const base = { units, hash, start: 0, done: 0, total };
  if (!total) return { ...base, mode: 'fresh' };
  const tr = p && p.translation;
  if (!tr || tr.dir !== dir) return { ...base, mode: 'fresh', reason: 'dir' };

  const same = (tr.sourceHash || tr.sourceSig) === hash;
  if (!same) return { ...base, mode: 'fresh', reason: 'source' };

  // 自行貼上或已標記完成的整份譯文：不要因為新的切段規則被看成未完成
  const filled = (tr.chunks || []).filter(c => c && String(c).trim());
  if (same && filled.length && (tr.pasted || tr.status === 'done') && (tr.pasted || !tr.unitSigs)) {
    return { ...base, mode: 'done', start: total, done: total };
  }

  // 舊版已完成的整份譯文（尚未改成單位切段）：只要指紋相符就視為完成，不要拆開當成未完成
  if (!tr.unitSigs && !tr.status && !tr.total) {
    const list = (tr.chunks || []).filter(c => c && String(c).trim());
    if (list.length && list.length === (tr.chunks || []).length && !tr.stale) {
      return { ...base, mode: 'done', start: total, done: total };
    }
  }

  const sigs = units.map(u => textSig(u));
  const unitsMatch = Array.isArray(tr.unitSigs) && tr.unitSigs.length === sigs.length && tr.unitSigs.every((s, i) => s === sigs[i]);
  const countMatch = (tr.total || 0) === total;
  if (!unitsMatch && !countMatch) return { ...base, mode: 'fresh', reason: 'units' };

  const start = firstMissingIndex(tr.chunks, total);
  if (start >= total || tr.status === 'done') return { ...base, mode: 'done', start: total, done: total };
  if (start === 0) return { ...base, mode: 'fresh', start: 0, done: 0 };
  return { ...base, mode: 'resume', start, done: start };
}

/** 清空並準備一份新的分段翻譯（原稿指紋與各段指紋一併記下） */
export function beginUnitTranslation(p, dir, sourceText, { maxChars = MAX_TRANSLATE_CHARS } = {}) {
  const units = splitTranslateUnits(sourceText, maxChars);
  const hash = textSig(sourceText || '');
  if (!p) return { units, hash, start: 0, done: 0, total: units.length, mode: 'fresh' };
  p.translation = {
    dir,
    chunks: [],
    stale: false,
    sourceSig: hash,
    sourceHash: hash,
    unitSigs: units.map(u => textSig(u)),
    total: units.length,
    status: units.length ? 'partial' : 'done',
  };
  return { units, hash, start: 0, done: 0, total: units.length, mode: 'fresh' };
}

/** 寫入一段譯文並更新 partial／done 狀態；回傳目前已完成段數 */
export function writeTranslationUnit(p, index, text, { total } = {}) {
  if (!p) return 0;
  p.translation = p.translation || { chunks: [] };
  p.translation.chunks[index] = text;
  const n = total != null ? total : (p.translation.total != null ? p.translation.total : p.translation.chunks.length);
  p.translation.total = n;
  const done = countFilled(p.translation.chunks, n);
  p.translation.status = done >= n && n > 0 ? 'done' : 'partial';
  if (p.translation.status === 'done') p.translation.stale = false;
  return done;
}

export function translationResumeHint(info) {
  if (!info || info.mode !== 'resume') return '';
  return `已暫存 ${info.done}/${info.total} 段，可從第 ${info.start + 1} 段繼續翻譯。已完成的段落不會重翻。`;
}
