// 翻譯切段與斷點續翻：把長稿切成可快速完成的單位，逐段存檔，原稿不變就可從中斷處繼續。
import { friendlyErrorMessage, isRequestTooLarge } from './friendly-error.js';
import { textSig, plainSecondPersonYou } from './merge-source.js';

/** 中文每段約 12,000 字、英文約 24,000 字元，一篇通常 1～3 大段即可翻完。 */
export const MAX_TRANSLATE_CHARS_ZH = 12000;
export const MAX_TRANSLATE_CHARS_EN = 24000;
export const MAX_TRANSLATE_CHARS = MAX_TRANSLATE_CHARS_ZH;
/** 單段撞到模型上限時，最多對半再切幾層（24,000 字也能拆到 Groq 可吃的範圍）。 */
export const TRANSLATE_SPLIT_MAX_DEPTH = 5;
/** 若超過 1 段，每翻完一段後先等這段時間再翻下一段，降低連續請求撞到頻率限制。 */
export const TRANSLATE_UNIT_GAP_MS = 2000;

/** 依中英文字元比例判斷原文語言（與翻譯方向偵測同一原則） */
export function detectUnitLang(text) {
  const s = String(text || '');
  const han = (s.match(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g) || []).length;
  const latin = (s.match(/[A-Za-z]/g) || []).length;
  return latin > han ? 'en' : 'zh';
}

export function translateUnitLimit(text) {
  return detectUnitLang(text) === 'en' ? MAX_TRANSLATE_CHARS_EN : MAX_TRANSLATE_CHARS_ZH;
}

/** 暫時性中斷後的等待：3 秒 → 6 秒 → 12 秒（之後維持 12 秒） */
export function nextTranslateRetryMs(attempt) {
  const n = Math.max(0, attempt | 0);
  return Math.min(12000, 3000 * (2 ** Math.min(n, 2)));
}

/** 只有金鑰／帳密錯誤，或裝置儲存空間不足，才應該整場停下來。 */
export function isFatalTranslateError(e) {
  if (!e) return false;
  if (e.storageQuota) return true;
  if (e.status === 401 || e.status === 403) return true;
  const m = String(e.message || e.name || '');
  if (/儲存空間不夠|QuotaExceeded/i.test(m)) return true;
  if (/金鑰無效|API 金鑰無效|invalid api key|incorrect api key|UNAUTHENTICATED|authentication failed/i.test(m)) return true;
  return false;
}

/** 這一輪已沒有可改用的模型（或全部都失敗），不該再無聲空轉。 */
export function isExhaustedTranslateError(e) {
  const m = String((e && (e.message || e.name)) || e || '');
  return /沒有可以用的 AI|沒有其他可以改用|沒有可以改用的備援|也沒有其他可以改用/.test(m);
}

/** 同一段連續失敗太多次，或備援都用盡，就停下來讓使用者看原因後再按繼續。 */
export function shouldStopTranslateRetry(e, consecutive) {
  if (isFatalTranslateError(e)) return true;
  const n = Math.max(0, consecutive | 0);
  if (isExhaustedTranslateError(e) && n >= 3) return true;
  if (n >= 5) return true;
  return false;
}

/** 狀態列：說明目前卡在哪一段、為甚麼、幾秒後續翻。 */
export function translateRetryStatus(index, total, waitSec, err) {
  const i = Math.max(1, index | 0);
  const n = Math.max(i, total | 0);
  const sec = Math.max(1, Math.round(Number(waitSec) || 0) || 1);
  const why = err ? friendlyErrorMessage(err).replace(/[。．.]+$/, '') : '';
  const reason = why ? `（${why}）` : '';
  return `第 ${i}/${n} 段暫時中斷${reason}，${sec} 秒後自動續翻…（已保留前面段落）`;
}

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

/** 依段落與句號把全文切成不超過上限的單位；同一段原文永遠切出一樣的結果。未指定上限時依語言自動選擇。 */
export function splitTranslateUnits(text, maxChars) {
  const src = String(text || '').trim();
  if (!src) return [];
  const cap = maxChars == null ? translateUnitLimit(src) : maxChars;
  const max = Math.max(400, cap | 0);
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


export function shouldSplitTranslate(e, src, depth) {
  return isRequestTooLarge(e) && String(src || '').length > 400 && (depth | 0) < TRANSLATE_SPLIT_MAX_DEPTH;
}

/** 連續對半切到不超過 limit，或達到 maxDepth。 */
export function splitToLimit(text, limit, maxDepth = TRANSLATE_SPLIT_MAX_DEPTH) {
  const walk = (t, d) => {
    const s = String(t || '').trim();
    if (!s) return [];
    if (s.length <= limit || d >= maxDepth) return [s];
    const parts = splitInHalf(s);
    if (parts.length < 2) return [s];
    return parts.flatMap(p => walk(p, d + 1));
  };
  return walk(text, 0);
}

export function waitTranslateGap(ms = TRANSLATE_UNIT_GAP_MS, signal) {
  const wait = Math.max(0, Number(ms) || 0);
  return new Promise((resolve, reject) => {
    const fail = () => reject(Object.assign(new Error('已取消'), { cancelled: true, name: 'AbortError' }));
    if (signal && signal.aborted) return fail();
    if (wait === 0) return resolve();
    const timer = setTimeout(resolve, wait);
    if (signal) {
      signal.addEventListener('abort', () => { clearTimeout(timer); fail(); }, { once: true });
    }
  });
}

export function translateModelName(models) {
  return (models && (models.light || models.analyze)) || '';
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
export function inspectTranslation(p, sourceText, dir, opts = {}) {
  const tr0 = p && p.translation;
  const hash0 = textSig(sourceText || '');
  // 未完成的舊切段（例如先前較小的上限）沿用原上限，避免已翻段落對不上新切法
  let maxChars = opts.maxChars;
  // 同一份原稿的進行中或已完成切段都沿用當初的上限，避免新規則把舊場判成要重翻
  if (maxChars == null && tr0 && tr0.dir === dir && (tr0.sourceHash || tr0.sourceSig) === hash0 && tr0.maxChars) {
    maxChars = tr0.maxChars;
  }
  if (maxChars == null) maxChars = translateUnitLimit(sourceText);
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
export function beginUnitTranslation(p, dir, sourceText, opts = {}) {
  const maxChars = opts.maxChars != null ? opts.maxChars : translateUnitLimit(sourceText);
  const units = splitTranslateUnits(sourceText, maxChars);
  const hash = textSig(sourceText || '');
  if (!p) return { units, hash, start: 0, done: 0, total: units.length, mode: 'fresh', maxChars };
  p.translation = {
    dir,
    chunks: [],
    stale: false,
    sourceSig: hash,
    sourceHash: hash,
    unitSigs: units.map(u => textSig(u)),
    total: units.length,
    maxChars,
    status: units.length ? 'partial' : 'done',
  };
  return { units, hash, start: 0, done: 0, total: units.length, mode: 'fresh', maxChars };
}

/** 寫入一段譯文並更新 partial／done 狀態；回傳目前已完成段數 */
export function writeTranslationUnit(p, index, text, { total } = {}) {
  if (!p) return 0;
  p.translation = p.translation || { chunks: [] };
  p.translation.chunks[index] = plainSecondPersonYou(text);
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
