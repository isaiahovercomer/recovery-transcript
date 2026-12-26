// 翻譯切段與斷點續翻：把長稿切成可快速完成的單位，逐段存檔，原稿不變就可從中斷處繼續。
import { friendlyErrorMessage, friendlyWithReason, isRequestTooLarge } from './friendly-error.js';
import { textSig, plainSecondPersonYou } from './merge-source.js';
import { lexiconGlossary, LEX } from './ministry-lexicon.js';
// 0.50.0：對照語料（約 100KB）不在首頁載入：翻譯前由 loadCorpusTerms() 載入；後端（Worker）啟動時直接 useCorpusTerms 交進來
let CORPUS_TERMS = [];
export function useCorpusTerms(list) { if (Array.isArray(list) && list.length) CORPUS_TERMS = list; }
export const corpusTermsReady = () => CORPUS_TERMS.length > 0;
export function loadCorpusTerms() { return corpusTermsReady() ? Promise.resolve(true) : import('./corpus-terms.js').then(m => { useCorpusTerms(m.CORPUS_TERMS); return true; }, () => false); }
import { classifyAiError, backoffMs, MAX_WAIT_MS, MIN_SPLIT_CHARS } from './ai-limits.js';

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
export function translateRetryStatus(index, total, waitSec, err, { withReason = false } = {}) {
  const i = Math.max(1, index | 0);
  const n = Math.max(i, total | 0);
  const sec = Math.max(1, Math.round(Number(waitSec) || 0) || 1);
  // withReason：看不出原因時把實際的錯誤原因附上（以前只寫「這次沒有完成，請再試一次」，看不出到底怎麼了）
  const why = err ? (withReason ? friendlyWithReason(err) : friendlyErrorMessage(err)).replace(/[。．.]+$/, '') : '';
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

  // 舊紀錄可能沒記原稿指紋（known=false）：不能說「原稿改過」，只能靠段數與長度合理性認領已翻好的段
  const known = !!(tr.sourceHash || tr.sourceSig);
  const same = known && (tr.sourceHash || tr.sourceSig) === hash;

  // 自行貼上或已標記完成的整份譯文：不要因為新的切段規則被看成未完成。
  // 但「貼上」旗標可能是殘留的（貼過、後來又翻了一部分）：狀態是 partial 而且段數還沒到 total，就仍當成沒翻完
  const filled = (tr.chunks || []).filter(c => c && String(c).trim());
  const partialLeft = tr.status === 'partial' && (tr.total || 0) > 1 && filled.length < tr.total;
  if (same && filled.length && !partialLeft && (tr.pasted || tr.status === 'done') && (tr.pasted || !tr.unitSigs)) {
    return { ...base, mode: 'done', start: total, done: total };
  }

  // 舊版已完成的整份譯文（尚未改成單位切段）：只要指紋相符就視為完成，不要拆開當成未完成
  if (same && !tr.unitSigs && !tr.status && !tr.total) {
    const list = (tr.chunks || []).filter(c => c && String(c).trim());
    if (list.length && list.length === (tr.chunks || []).length && !tr.stale) {
      return { ...base, mode: 'done', start: total, done: total };
    }
  }
  if (!same && known && (!Array.isArray(tr.unitSigs) || (tr.pasted && !partialLeft))) return { ...base, mode: 'fresh', reason: 'source' };
  if (!known && !filled.length) return { ...base, mode: 'fresh', reason: 'units' };

  // 對照「已翻好的段落」與「現在的切法」：優先照原本的切法逐段對；對不上就用各段指紋認領（只有原文沒變的那幾段算已完成），
  // 再不行才試幾種常見的舊上限。目標：只要有任何一段能確定是翻好的，就不會被判成要整份重來。
  const ALT = [24000, 16000, 12000, 8000, 7000, 6000, 4000, 3000, 1800, 1600];
  const cands = [];
  for (const m of [maxChars, tr.maxChars, translateUnitLimit(sourceText), ...ALT]) if (m > 0 && !cands.includes(m)) cands.push(m);
  const oldChunks = tr.chunks || [];
  const isFilled = c => !!(c && String(c).trim());
  let best = null;
  for (const m of cands) {
    const us = m === maxChars ? units : splitTranslateUnits(sourceText, m);
    if (!us.length) continue;
    const sg = us.map(u => textSig(u));
    let chunks = null, exact = false;
    const plausible = us => (tr.chunks || []).every((c, i) => {
      if (!isFilled(c)) return true;
      if (!us[i]) return false;
      const r = String(c).trim().length / Math.max(1, us[i].length);
      return dir === 'zh2en' ? r >= 0.8 && r <= 12 : r >= 0.08 && r <= 1.5;
    });
    if (same || !known) {
      const unitsMatch = Array.isArray(tr.unitSigs) && tr.unitSigs.length === sg.length && tr.unitSigs.every((x, i) => x === sg[i]);
      const countMatch = !Array.isArray(tr.unitSigs) ? (tr.total || 0) === us.length && (same || plausible(us)) : false;
      if (unitsMatch || countMatch) { chunks = us.map((_, i) => oldChunks[i]); exact = known && (unitsMatch || m === maxChars); }
    }
    if (!chunks && Array.isArray(tr.unitSigs)) {
      const pool = tr.unitSigs.map((x, i) => ({ x, i, used: false }));
      chunks = sg.map(x => { const hit = pool.find(q => !q.used && q.x === x && isFilled(oldChunks[q.i])); if (!hit) return ''; hit.used = true; return oldChunks[hit.i]; });
    }
    if (!chunks) continue;
    const filledN = chunks.filter(isFilled).length;
    if (!best || filledN > best.filledN) best = { m, us, sg, chunks, exact, filledN };
    if (best.exact && best.filledN === best.us.length) break;
    if (exact && m === maxChars) break;   // 原本的切法對得上就不再試別的
  }
  if (!best || !best.filledN) return { ...base, mode: 'fresh', reason: same || !known ? 'units' : 'source' };
  const missing = best.us.map((_, i) => i).filter(i => !isFilled(best.chunks[i]));
  const info = { units: best.us, hash, total: best.us.length, missing, done: best.filledN, start: missing.length ? missing[0] : best.us.length };
  if (!best.exact) info.realign = { chunks: best.chunks, unitSigs: best.sg, maxChars: best.m, total: best.us.length };
  if (!missing.length) return { ...info, mode: 'done', start: info.total, done: info.total };
  if (same && best.exact && tr.status === 'done' && missing.length === 0) return { ...info, mode: 'done' };
  return { ...info, mode: 'resume' };
}

/** 把 inspectTranslation 認出來的對應結果（realign）寫回聚會：換成目前的切法，已完成的段落原樣保留 */
export function applyRealign(p, info) {
  if (!p || !p.translation || !info || !info.realign) return false;
  const r = info.realign;
  p.translation.chunks = r.chunks.slice();
  p.translation.unitSigs = r.unitSigs;
  p.translation.total = r.total;
  p.translation.maxChars = r.maxChars;
  p.translation.sourceHash = info.hash;
  p.translation.sourceSig = info.hash;
  p.translation.stale = false;
  p.translation.status = 'partial';
  delete p.translation.pasted;
  return true;
}

/** 譯文框的修改要存回分段結構：還沒翻完時不可以把整份壓成一段（會讓程式以為翻完了）。
 *  做法：比對「改之前的整份文字」與「改之後」，找出唯一一處改動；這處（含前後文）必須落在同一段譯文裡，就只改那一段。
 *  改動橫跨好幾段、或找不到唯一位置 → 回傳 false，呼叫端還原文字並提示，不動任何一段。
 *  norm：把一段譯文轉成譯文框裡看到的樣子；baseline：改之前譯文框的整份文字。 */
export function applyEditToPartial(p, text, norm, baseline) {
  const tr = p && p.translation;
  if (!tr || !Array.isArray(tr.chunks)) return false;
  const B = String(baseline || '').trim(), E = String(text || '').trim();
  if (B === E) return true;
  let a = 0;
  while (a < B.length && a < E.length && B[a] === E[a]) a++;
  let suf = 0;
  while (suf < B.length - a && suf < E.length - a && B[B.length - 1 - suf] === E[E.length - 1 - suf]) suf++;
  const oldMid = B.slice(a, B.length - suf), newMid = E.slice(a, E.length - suf);
  // 前後文各先取 16 字；碰到段與段的交界找不到就把「前文」「後文」各自逐步縮短（由長到短），直到能在「唯一一段」裡找到
  const lens = [16, 8, 4, 2, 0];
  const combos = [];
  for (const bc of lens) for (const ac of lens) combos.push([bc, ac]);
  combos.sort((x, y) => (y[0] + y[1]) - (x[0] + x[1]));
  for (const [bc, ac] of combos) {
    const before = B.slice(Math.max(0, a - bc), a), after = B.slice(B.length - suf, Math.min(B.length, B.length - suf + ac));
    const needle = before + oldMid + after;
    if (needle.length < 6) continue;   // 太短的字串可能剛好對到別處，不冒險
    const hits = [];
    tr.chunks.forEach((c, i) => {
      if (!c || !String(c).trim() || hits.length > 1) return;
      const t = norm(c);
      let from = 0, k;
      while ((k = t.indexOf(needle, from)) >= 0) { hits.push({ i, k, t }); from = k + 1; if (hits.length > 1) break; }
    });
    if (hits.length === 1) {
      const { i, k, t } = hits[0];
      tr.chunks[i] = t.slice(0, k) + before + newMid + after + t.slice(k + needle.length);
      return true;
    }
    if (hits.length > 1 && bc + ac >= 16) return false;   // 同樣的字出現好幾處、又有足夠前後文：不敢猜
  }
  return false;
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
  // 0.48.7：已經是「整份一段、而且完成」的譯文，或段數和這次流程不同：不是同一份翻譯，不可以照編號塞進去（會變成內容重複）
  const cur = p.translation;
  const whole = cur.pasted && cur.status === 'done';
  const otherSplit = total != null && cur.total != null && cur.total !== total && countFilled(cur.chunks, cur.total) > 0;
  if (whole || otherSplit) return countFilled(cur.chunks, cur.total != null ? cur.total : (cur.chunks || []).length);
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
  const miss = (info.missing && info.missing.length) ? info.missing : null;
  if (miss) return `已翻好 ${info.done}/${info.total} 段，還剩 ${miss.length} 段沒翻（${miss.slice(0, 8).map(i => '第 ' + (i + 1) + ' 段').join('、')}${miss.length > 8 ? '…' : ''}）。按「接著翻完」只補沒翻的，已翻好的不會動、不會重翻。`;
  return `已暫存 ${info.done}/${info.total} 段，可從第 ${info.start + 1} 段繼續翻譯。已完成的段落不會重翻。`;
}


/** 翻譯用的固定譯法對照（前台與後端共用，兩邊譯法一致）。0.48.4：改用「主恢復用語庫」（js/ministry-lexicon.js），內容大幅擴充 */
export function translateGlossary(dir, src = '') {
  const extra = dir === 'zh2en'
    ? '；長子＝the firstborn Son／the firstborn son；一個創造（綱目標題）＝one creation；舊造＝the old creation；新造＝the new creation'
    : '；the firstborn Son／firstborn son＝長子（一律翻「長子」，不要翻成「首生子」）；one creation＝一個創造（綱目標題，不是「一個受造」）；the old creation＝舊造；the new creation＝新造';
  return lexiconGlossary(dir) + extra + corpusGlossary(dir, src);
}

/** 0.48.4：語料統計出來的對照詞（歷年特會中英綱要＋詩歌逐行對照）。只挑「出現在這次要翻的原文裏」的，依次數排前面，最多 max 筆；用語庫已有的不重複。 */
export function corpusGlossary(dir, src = '', max = 80) {
  const text = String(src || '');
  if (!text) return '';
  const known = new Set(LEX.map(p => (dir === 'zh2en' ? p[1] : p[0]).toLowerCase()));
  const low = text.toLowerCase();
  const hit = [];
  for (const [zh, en, n] of CORPUS_TERMS) {
    const key = dir === 'zh2en' ? zh : en;
    if (known.has(key.toLowerCase()) || known.has((dir === 'zh2en' ? en : zh).toLowerCase())) continue;
    if (dir === 'zh2en') { if (!text.includes(zh)) continue; }
    else if (!new RegExp('(^|[^a-z])' + en.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z]|$)').test(low)) continue;
    hit.push([zh, en, n]);
  }
  hit.sort((a, b) => b[2] - a[2]);
  const pick = hit.slice(0, max);
  if (!pick.length) return '';
  return '；（語料統計的慣用譯法，綱目與上面的固定譯法沒有時才參考）' + pick.map(([zh, en]) => (dir === 'zh2en' ? zh + '＝' + en : en + '＝' + zh)).join('；');
}

/** 一段內最多對半再切幾次（翻譯單位被截斷、逾時時）；每切一次長度減半，所以 8 層足以從 24,000 字切到 100 字以下 */
export const TRANSLATE_SPLIT_DEEP = 8;
/** 這個錯誤應該「把這段切小重做」嗎（輸出被截斷、請求太大、逾時） */
export function shouldShrinkPiece(e, src, depth) {
  if (String(src || '').trim().length <= MIN_SPLIT_CHARS * 2 || (depth | 0) >= TRANSLATE_SPLIT_DEEP) return false;
  const k = classifyAiError(e).kind;
  return k === 'truncated' || k === 'tooLarge' || k === 'timeout';
}

/**
 * 外層迴圈（一個單位整段失敗後）要怎麼辦：{ stop, waitMs, reason, kind }
 *  - 金鑰錯誤、儲存空間不足：停（說清楚）
 *  - 每分鐘上限：等到重置時間（Retry-After／重置標頭），最多連續等 40 次，不算失敗
 *  - 額度用完且沒有別家可換：連續 3 次就停
 *  - 輸出一直被截斷或太大（已切到最小仍不行）：連續 2 次就停
 *  - 其他暫時性錯誤（逾時、5xx、連線）：指數退避 3→6→12→24→48→60 秒，連續 12 次才停
 */
export function translateRetryDecision(e, consecutive = 0) {
  const n = Math.max(0, consecutive | 0);
  if (isFatalTranslateError(e)) return { stop: true, waitMs: 0, kind: 'fatal', reason: '金鑰或儲存空間有問題，無法繼續' };
  const c = classifyAiError(e, { attempt: n });
  if (c.kind === 'rate') return n >= 40 ? { stop: true, waitMs: 0, kind: c.kind, reason: '連續等了很久還是被限速' } : { stop: false, waitMs: Math.min(MAX_WAIT_MS, c.waitMs), kind: c.kind, reason: '等額度重置' };
  if (c.kind === 'quota' || isExhaustedTranslateError(e)) return n >= 3 ? { stop: true, waitMs: 0, kind: 'quota', reason: '所有可用的 AI 額度都用完了' } : { stop: false, waitMs: backoffMs(n, { base: 5000 }), kind: 'quota', reason: '額度不足，稍後再試' };
  if (c.kind === 'truncated' || c.kind === 'tooLarge') return n >= 2 ? { stop: true, waitMs: 0, kind: c.kind, reason: '這段切到最小，模型輸出仍被截斷' } : { stop: false, waitMs: 3000, kind: c.kind, reason: '輸出被截斷，重新切段' };
  if (n >= 12) return { stop: true, waitMs: 0, kind: c.kind, reason: '連續 12 次失敗' };
  return { stop: false, waitMs: backoffMs(n, { base: 3000, cap: 60000 }), kind: c.kind, reason: '暫時性錯誤，指數退避後重試' };
}
