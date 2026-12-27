import { reflowMergedBlocks } from './merge-source.js';
// 匯出前處理：去掉書報核對狀態說明、助詞「着」改「著」，不改編輯畫面、也不改 js/text.js。
const KEEP_ZHUO = [
  '着實', '着实', '着落', '着想', '着涼', '着凉', '着火', '着忙', '着急',
  '着數', '着数', '着棋', '着墨', '着筆', '着笔', '着裝', '着装', '着重',
  '着眼', '着陸', '着陆', '着色', '着稱', '着称', '着意', '着魔', '着迷',
  '沉着', '着慌', '着勁', '着劲', '着手', '着衣',
];

/** 助詞「着」改成「著」；詞彙裏「着」不是助詞的（着實、着急、着地…）保持原字。不改 text.js。 */
export function applyParticleZhu(text) {
  let t = String(text ?? '').replace(/着/g, '著');
  for (const w of KEEP_ZHUO) {
    const converted = w.replace(/着/g, '著');
    if (converted !== w) t = t.split(converted).join(w);
  }
  // 「着地」作詞（着陸、兩腳着地）保留；「摸著地」這類動＋助詞＋地不回改
  t = t.replace(/(^|[^\u4e00-\u9fff]|[腳脚])著地/g, '$1着地');
  return t;
}

/** 去掉匯出不該出現的內部核對狀態，保留書名、冊、篇名、頁碼與引文。 */
export function stripExportAnnotations(text) {
  let t = String(text ?? '').replace(/[\uE010\uE011]/g, '');   // 0.48.4：引文斜體的內部記號不輸出
  t = t.replace(/[（(]已出版[^（）()]*待核對[）)]/g, '');
  t = t.replace(/[（(](?:已出版)?(?:中文|英文)?原文待核對[）)]/g, '');
  t = t.replace(/[（(]待核對[）)]/g, '');
  t = t.replace(/\[published[^\]]*to be verified\]/gi, '');
  t = t.replace(/〔[^〕]{0,16}符合〕/g, '');
  t = t.replace(/(?:^|[，、,;；\s　])(?:標題|頁碼|頁次|內文|出處|部分|全文|書名|篇名)符合(?=[，、,;；。．.\s　）)\]]|$)/g, m => (/^[，、,;；\s　]/.test(m) ? m[0] : ''));
  t = t.replace(/[，、,;；](?=[，、,;；）)\]])/g, '');
  t = t.replace(/[，、,;；]([）)])/g, '$1');
  t = t.replace(/[（(]\s*[）)]/g, '');
  t = t.replace(/[ \t]{2,}/g, ' ');
  t = t.replace(/　{2,}/g, '　');
  return t;
}

export function prepareExportText(text) {
  return applyParticleZhu(stripExportAnnotations(text));
}

function mapRun(r, { stripMarks = false } = {}) {
  if (!r || typeof r !== 'object') return r;
  const raw = stripMarks ? stripExportAnnotations(r.t) : r.t;
  const t = applyParticleZhu(raw);
  return t === r.t ? r : { ...r, t };
}

function mapRuns(runs, opts) {
  return (runs || []).map(r => mapRun(r, opts));
}

/** 複製 blocks，清理 runs（含表格儲存格）供 TXT／Word／PDF／列印／複製／分享。
 * 核對標記只從職事引文去掉，不改逐字稿正文。助詞着→著仍套用全稿。 */
export function prepareExportBlocks(blocks) {
  const src = reflowMergedBlocks(blocks || []);
  return src.map(b => {
    // 0.52.0：職事文字校對匯出的修正稿（verbatim）照原樣輸出，不再把校對後的「着」改回「著」
    if (!b || b.verbatim) return b;
    const opts = { stripMarks: b.k === 'quote' };
    const next = { ...b, runs: mapRuns(b.runs, opts) };
    if (b.k === 'table' && Array.isArray(b.rows)) {
      next.rows = b.rows.map(row => (row || []).map(cell => mapRuns(cell, opts)));
    }
    return next;
  });
}

/** 發佈／匯出時保留所有綱要點（即便標題文字為空），不因空 runs 丟掉。 */
export function keepOutputBlocks(blocks) {
  return (blocks || []).filter(b => {
    if (!b || b.photo) return false;
    if (b.k === 'table' || b.k === 'point' || b.k === 'image') return true;
    return !!(b.runs && b.runs.some(r => r && r.t));
  });
}

/** Word rFonts：綱要楷體必須同時寫 eastAsia、ascii、hAnsi。 */
export function docxRFonts(east, { kind = 'body' } = {}) {
  const name = String(east || '').trim();
  const isKai = kind === 'kai' || /標楷體|DFKai-SB|BiauKai|Kaiti/i.test(name);
  if (isKai) {
    return { ascii: 'DFKai-SB', hAnsi: 'DFKai-SB', eastAsia: name || '標楷體', cs: 'DFKai-SB' };
  }
  if (kind === 'tnr') {
    return { ascii: 'Times New Roman', hAnsi: 'Times New Roman', eastAsia: name || 'Times New Roman', cs: 'Times New Roman' };
  }
  return { ascii: 'Times New Roman', hAnsi: 'Times New Roman', eastAsia: name || '新細明體', cs: 'Times New Roman' };
}
