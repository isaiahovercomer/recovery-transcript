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
      if (prev.raw != null) prev.raw += String(row.raw ?? row.text ?? '');   // 折行接回同一行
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
    line = line.replace(/==(?=\S)(.+?)(?<=\S)==/g, '$1').replace(/={2,}/g, '');     // 0.49.1：螢光筆 ==x==，不成對的也去掉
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
    if (VERSE_LINE_RE.test(line)) { rows.push({ k: 'verse', text: line, raw: line }); continue; }   // 已附好的經節行，直接使用
    if (line.startsWith('# ')) { rows.push({ k: 'doctitle', text: line.slice(2), raw: line }); continue; }
    if (line.startsWith('## ')) { rows.push({ k: 'msgtitle', text: line.slice(3), raw: line }); continue; }
    if (/^(總題|主題|訓練主題|GENERAL SUBJECT)[：:]/i.test(line)) { rows.push({ k: 'subject', text: line, raw: line }); continue; }
    if (/^第[一二三四五六七八九十]+篇$|^Message [A-Z][a-z]+/.test(line)) { rows.push({ k: 'msgno', text: line, raw: line }); continue; }
    if (/^(讀經|Scripture Reading)[：:]/i.test(line)) { rows.push({ k: 'reading', text: line, raw: line }); continue; }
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
      rows.push({ k: 'point', level, label, text, raw: line });
    } else {
      rows.push({ k: 'text', text: line, raw: line });
    }
  }
  return joinOutlineContinuations(rows);
}

/** 匯入文字時只留綱目需要的部分（0.46.1）：訓練名稱（# 標題）、主題／總題、篇序、篇題、讀經、綱目點（含折行接回）、已附好的經節行。
 *  其餘夾在中間的不相干文字（前言、說明、作者、備註、整段散文…）整行刪掉。
 *  保險：整份沒有任何綱目點時不刪（可能是別種格式，刪了就什麼都不剩）。 */
export function keepOutlineEssentials(src) {
  const text = normalizeTitleBlock(stripMarkdownMarks(frontMatterToOutline(src))).replace(/<\/?u>/gi, '');   // 0.48.5：來源常夾 <u>…</u> 底線標記，直接去掉
  const rows = parseOutlineRows(text);
  if (!rows.some(r => r.k === 'point')) return text;
  const KEEP = new Set(['doctitle', 'subject', 'msgno', 'msgtitle', 'reading', 'point', 'verse']);
  // 0.48.4：讀經（含它的經節行）之後、第一個綱目點之前的前言要留下（像「綱要與經文」這種標籤行不算前言）
  const firstPt = rows.findIndex(r => r.k === 'point');
  const readAt = rows.findIndex(r => r.k === 'reading');
  const isTagLine = t => /^(?:綱要(?:與經文)?|經文|綱目|大綱|outline)$/i.test(String(t || '').trim()) || (String(t || '').trim().length <= 8 && !/[。，！？；：]/.test(String(t || '')));
  // 0.48.5：前言只留「像一段話」的文字；出處清單（羅三24～25，弗一7，…）、經節行、「一大點講到…」這類內容摘要、<u> 殘留都不算前言
  const junkPreface = t => /[A-Za-z\u4e00-\u9fff]{1,4}\s*[一二三四五六七八九十\d]+\s*[:：]\s*\d+/.test(t.slice(0, 12)) || /^[^，。]{1,6}[一二三四五六七八九十\d]+[、，,]?\s*\d+[～~\-－]?\d*[，,]/.test(t) || /^[一二三四五六七八九十\d]+大點/.test(t) || /<\/?u>/i.test(t) || /(?:[\u4e00-\u9fff]{1,3}[一二三四五六七八九十]+\d+[～~－\-]?\d*[，,、]\s*){2,}/.test(t);
  const keepPreface = (r, i) => readAt >= 0 && i > readAt && i < firstPt && r.k === 'text' && !isTagLine(r.text) && !junkPreface(String(r.text || ''));
  // 0.46.9：讀經（或第一個綱目點）之前只留一組標題（訓練名稱、總題、篇序、篇題各一行），其餘前置文字、tag、多餘的 ## 標題都刪掉
  const HEAD = new Set(['doctitle', 'subject', 'msgno', 'msgtitle']);
  const seen = new Set();
  let body = false;
  return rows.filter((r, i) => {
    if (keepPreface(r, i)) return true;
    if (!KEEP.has(r.k)) return false;
    if (!body && HEAD.has(r.k)) { if (seen.has(r.k)) return false; seen.add(r.k); return true; }
    body = true;
    return true;
  }).map(r => r.raw ?? r.text).join('\n');
}

/** 檔頭的 YAML front matter（--- 到 ---）：只留 訓練名稱／主題／篇數／篇題 四個欄位（改成一般的「欄位: 值」行），tags 等其餘欄位丟掉。 */
export function frontMatterToOutline(src) {
  const m = String(src || '').replace(/\r/g, '').match(/^\s*---\n([\s\S]*?)\n---[ \t]*(\n|$)/);
  if (!m) return String(src || '');
  const f = {};
  for (const l of m[1].split('\n')) {
    const kv = l.match(/^([^\s:：-][^:：]*)[:：]\s*(.*)$/);
    if (kv && !(kv[1].trim() in f)) f[kv[1].trim()] = kv[2].trim();
  }
  const rest = String(src).replace(/\r/g, '').slice(m[0].length);
  const head = [];
  const name = f['訓練名稱'] || f['名稱'] || f['title'] || f['標題'];
  if (name) head.push('訓練名稱: ' + name);
  if (f['主題'] || f['總題']) head.push('主題: ' + (f['主題'] || f['總題']));
  if (f['篇數'] || f['篇次']) head.push('篇數: ' + (f['篇數'] || f['篇次']));
  if (f['篇題']) head.push('篇題: ' + f['篇題']);
  return head.concat(rest).join('\n');
}

/** 標題區統一成 LSM 格式（0.46.9）：
 *    # 訓練名稱
 *    總題：主題
 *    第N篇
 *    ## 篇題
 *  來源常見的亂法：「訓練名稱: …」「主題: …」「篇數: …」「篇題: …」分行或全擠在一行、名稱與主題黏在一起、「第N篇 篇題」同一行。
 *  已經有「總題：」行（已是 LSM 格式）就不動。 */
export function normalizeTitleBlock(src) {
  const lines = String(src || '').replace(/\r/g, '').split('\n');
  const head = [];
  let i = 0, seenNo = false;
  for (; i < lines.length && head.length < 6; i++) {
    const t = lines[i].trim();
    if (!t) { continue; }
    if (seenNo && !t.startsWith('## ') && !/^篇題\s*[:：]/.test(t)) break;   // 篇序之後只再收一行「## 篇題」／「篇題:」
    if (!seenNo && head.length && !/[:：]/.test(t) && (t.length > 30 || /[。！？]/.test(t))) continue;   // 夾在中間的前言、說明不算標題
    const r = parseOutlineRows(t)[0];
    if (!r || r.k === 'point' || r.k === 'reading' || r.k === 'verse') break;
    head.push(t.replace(/^#{1,2}\s+/, ''));
    if (seenNo) { i++; break; }
    if (/第[一二三四五六七八九十]+篇/.test(t)) seenNo = true;
    if (seenNo && !/第[一二三四五六七八九十]+篇\s*$/.test(t)) { i++; break; }   // 篇序和篇題在同一行就收完
  }
  if (!head.length || !seenNo || head.some(t => /^總題[：:]/.test(t))) return lines.join('\n');
  let S = head.join('\n');
  S = S.replace(/(?:訓練名稱|名稱)\s*[:：]\s*/g, '').replace(/(?:篇數|篇題)\s*[:：]\s*/g, '')
       .replace(/(?:總題|主題)\s*[:：]\s*/g, '\u0001');
  const m = S.match(/第[一二三四五六七八九十]+篇/);
  const before = S.slice(0, m.index).replace(/\s+$/, '');
  const title = S.slice(m.index + m[0].length).replace(/\s+/g, '').trim();
  let name = '', subj = '';
  if (before.includes('\u0001')) { [name, subj] = before.split('\u0001'); }
  else if (before.includes('\n')) { const p = before.split('\n').filter(Boolean); name = p[0]; subj = p.slice(1).join(''); }
  else { const g = before.match(/^(.*?(?:訓練|特會|大會|聚會))(.+)$/); if (g) { name = g[1]; subj = g[2]; } else name = before; }
  name = name.replace(/\s+/g, ' ').trim(); subj = subj.replace(/\s+/g, '').trim();
  const out = [];
  if (name) out.push('# ' + name);
  if (subj) out.push('總題：' + subj);
  out.push(m[0]);
  if (title) out.push('## ' + title);
  return out.concat(lines.slice(i)).join('\n');
}
