// 綱要標記文字 → 列結構（不含顏色／runs，可在 Node 測試）
import { ZH_L1_RE } from './zh-cap-num.js';

const ZH_L2 = /^([一二三四五六七八九十]{1,3})(?:[、,，][ 　]*|[ 　]+)/;
const ZH_L3 = /^(\d{1,2})(?:[、，][ 　]*|[ 　]+)/;
const ZH_L4 = /^([a-zａ-ｚ])(?:[、，][ 　]*|[ 　]+)/;
const ZH_L5 = /^(i{1,3}|iv|vi{0,3}|ix|x{1,2}i{0,3})[ 　]+/;
const EN_L1 = /^([IVXL]+)\.\s+/;
const EN_L2 = /^([A-Z])\.\s+/;
const EN_L3 = /^(\d{1,2})\.\s+/;
const EN_L4 = /^([a-z])\.\s+/;
const EN_L5 = /^\((\d{1,2}|[a-z])\)\s+/;
const prevLetter = l => String.fromCharCode(l.charCodeAt(0) - 1);

/** 行首是接續標點（，；。…）＝上一行標題或句子的延續，不應另起一塊。 */
export const CONT_PUNCT_RE = /^[，、；：。．！？,.!?;:）)』」》〉]/;
export function isContPunctStart(s) {
  return CONT_PUNCT_RE.test(String(s || '').trim());
}
function shouldJoinOutline(prev, row) {
  if (!prev || !row || row.k !== 'text') return false;
  if (prev.k !== 'point' && prev.k !== 'text' && prev.k !== 'reading') return false;
  if (isContPunctStart(row.text)) return true;
  // 上一行在逗號、分號處被折行（官方長標題常見）
  const prevT = String(prev.text || '').trim();
  if ((prev.k === 'point' || prev.k === 'text') && /[，、；：,;:]$/.test(prevT)) return true;
  return false;
}
/** 把被換行切開的綱要標題接回上一點（官方綱目長標題常在出處或逗號後折行）。 */
export function joinOutlineContinuations(rows) {
  const out = [];
  for (const row of rows || []) {
    const prev = out[out.length - 1];
    if (prev && shouldJoinOutline(prev, row)) {
      prev.text = String(prev.text || '') + String(row.text || '');
      continue;
    }
    out.push({ ...row });
  }
  return out;
}


/** 經節行：「弗3:16　經文」＝出處（書名簡稱＋章:節，可有 ,-～~ 範圍）＋全形空白＋經文 */
export const VERSE_REF_RE = /^[\u4e00-\u9fff]{1,6}\d{1,3}:\d{1,3}[\d,，\-－～~、a-c上下半]*$/;
export const VERSE_LINE_RE = /^([\u4e00-\u9fff]{1,6}\d{1,3}:\d{1,3}[\d,，\-－～~、a-c上下半]*)　(.+)$/;
/** Markdown 格式記號 → 只留內文（0.45.1）。
 *  保留本程式自己的標記：行首「# 」「## 」（文件標題、篇題）。
 *  刪除：分隔線（--- ***）、引用「> 」、粗體／斜體／刪除線／行內程式碼的記號、更深的 ### 標題記號、項目符號「- 」「* 」、
 *  連結 [字](網址) 只留字、圖片整個拿掉、反斜線跳脫。 */
export function stripMarkdownMarks(src) {
  const out = [];
  for (let line of String(src || '').replace(/\r/g, '').split('\n')) {
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) continue;                 // 分隔線
    line = line.replace(/^(\s*>\s?)+/, '');                                   // 引用
    { const mv = line.match(/^\s*\*\*([^*]+)\*\*[ 　]*(.+)$/);                   // 「> **弗1:3** 經文」→「弗1:3　經文」（我們的經節行格式）
      if (mv && VERSE_REF_RE.test(mv[1].trim())) { out.push(mv[1].trim() + '　' + mv[2].trim()); continue; } }
    line = line.replace(/^(\s*)#{3,6}\s+/, '$1');                              // ### 以上的標題記號
    line = line.replace(/^(\s*)[-*+]\s+(?=\S)/, '$1');                         // 項目符號
    line = line.replace(/!\[[^\]]*\]\([^)]*\)/g, '');                          // 圖片
    line = line.replace(/\[([^\]]+)\]\((?:[^)]*)\)/g, '$1');                   // 連結
    line = line.replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, '$2');              // 粗體
    line = line.replace(/(?<![\w*])\*(?=[^\s*])(.+?)(?<=[^\s*])\*(?![\w*])/g, '$1');   // 斜體 *x*
    line = line.replace(/~~(?=\S)(.+?)(?<=\S)~~/g, '$1');                     // 刪除線
    line = line.replace(/`([^`]+)`/g, '$1');                                  // 行內程式碼
    line = line.replace(/\\([\\`*_{}\[\]()#+\-.!>~])/g, '$1');                // 跳脫
    out.push(line);
  }
  return out.join('\n');
}

/** 解析綱要標記文字，回傳 {k, text, level?, label?} 列 */
export function parseOutlineRows(src) {
  const rows = []; let lastL4 = null, depth = 0, lastL2en = null;
  for (let raw of stripMarkdownMarks(src).split('\n')) {
    const line = raw.replace(/^[ 　\t]+/, '').replace(/\s+$/, '');
    if (!line) continue;
    if (VERSE_LINE_RE.test(line)) { rows.push({ k: 'verse', text: line }); continue; }   // 已附好的經節行，直接使用
    if (line.startsWith('# ')) { rows.push({ k: 'doctitle', text: line.slice(2) }); continue; }
    if (line.startsWith('## ')) { rows.push({ k: 'msgtitle', text: line.slice(3) }); continue; }
    if (/^(總題|GENERAL SUBJECT)[：:]/i.test(line)) { rows.push({ k: 'subject', text: line }); continue; }
    if (/^第[一二三四五六七八九十]+篇$|^Message [A-Z][a-z]+/.test(line)) { rows.push({ k: 'msgno', text: line }); continue; }
    if (/^(讀經|Scripture Reading)[：:]/i.test(line)) { rows.push({ k: 'reading', text: line }); continue; }
    let level = 0, label = '', text = line, m;
    const tryRe = (re, lv) => { const mm = line.match(re); if (mm) { level = lv; label = mm[1]; text = line.slice(mm[0].length); return true; } return false; };
    if (tryRe(ZH_L1_RE, 1) || tryRe(ZH_L2, 2) || tryRe(ZH_L3, 3)) {}
    else if ((m = line.match(ZH_L5)) && !(lastL4 && prevLetter(m[1][0]) === lastL4 && m[1].length === 1) && depth >= 4) { level = 5; label = m[1]; text = line.slice(m[0].length); }
    else if (tryRe(ZH_L4, 4)) { label = label.replace(/[ａ-ｚ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)); lastL4 = label; }
    else if ((m = line.match(EN_L1)) && !(lastL2en && m[1].length === 1 && prevLetter(m[1]) === lastL2en)) { level = 1; label = m[1] + '.'; text = line.slice(m[0].length); }
    else if (tryRe(EN_L2, 2)) { lastL2en = label; label += '.'; }
    else if (tryRe(EN_L3, 3)) label += '.';
    else if (tryRe(EN_L4, 4)) label += '.';
    else if (tryRe(EN_L5, 5)) label = `(${label})`;
    if (level) {
      depth = level; if (level < 4) lastL4 = null;
      rows.push({ k: 'point', level, label, text });
    } else {
      rows.push({ k: 'text', text: line });
    }
  }
  return joinOutlineContinuations(rows);
}
