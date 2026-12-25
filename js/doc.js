// 共用文件模型：綱要／逐字稿／合併稿都轉成 blocks，再輸出成 HTML、TXT、Word
// block: {k, level?, label?, runs:[{t, color?, italic?, bold?, bg?, u?}], meta?}
// k: doctitle subject msgno msgtitle reading point p verse quote heading speaker
import { escapeHtml } from './text.js';
import { ZH_FULL_REF_RE, SHORT_REF_RE, NOTE_REF_RE, CHAPTER_ONLY_SOURCE, BARE_VERSE_SOURCE, HYMN_REF_SOURCE } from './zh-refs.js';
import { settings } from './store.js';
import { parseOutlineRows, isContPunctStart } from './outline-parse.js';
import { ZH_CAP_CHARS } from './zh-cap-num.js';
import { pointLabelGap } from './point-label.js';

export const HL = {
  def:  { name: '關鍵發表（定義性文句）', css: 'rgba(255, 214, 0, .38)',   docx: 'FFF2A8' },
  rev:  { name: '真理啟示',             css: 'rgba(90, 160, 255, .26)',  docx: 'D6E6FF' },
  exp:  { name: '生命經歷',             css: 'rgba(70, 200, 120, .28)',  docx: 'D3F2DE' },
  app:  { name: '事例應用',             css: 'rgba(255, 150, 60, .28)',  docx: 'FFE0C7' },
  exh:  { name: '勸勉與呼召',           css: 'rgba(190, 120, 255, .24)', docx: 'EBDDFF' },
};

/** 把一段文字切成 runs，經節出處上暗紅色 */
function collectRefSpans(text, opts) {
  const hits = [];
  const add = re => {
    for (const m of String(text || '').matchAll(new RegExp(re.source, 'g'))) {
      const start = m.index, end = m.index + m[0].length;
      if (hits.some(h => h.start < end && start < h.end)) continue;
      hits.push({ start, end, t: m[0] });
    }
  };
  add(ZH_FULL_REF_RE);
  add(SHORT_REF_RE);
  add(NOTE_REF_RE);
  // 0.48.4：只到章（羅馬八章）、第N節、詩歌首數，也算「指引到經文」，和完整出處同一個暗紅色（逐字稿才加，綱要不動）
  if (opts && opts.loose) { add(new RegExp(CHAPTER_ONLY_SOURCE, 'g')); add(new RegExp(HYMN_REF_SOURCE, 'g')); add(new RegExp(BARE_VERSE_SOURCE, 'g')); }
  hits.sort((a, b) => a.start - b.start);
  return hits;
}
export function refRuns(text, base = {}, opts = null) {
  const c = settings.get().colors;
  const out = []; let i = 0;
  for (const m of collectRefSpans(text, opts)) {
    if (m.start > i) out.push({ ...base, t: text.slice(i, m.start) });
    out.push({ ...base, t: m.t });   // 0.48.5：出處不另外上色（綱目維持黑、逐字稿維持藍）；只有「綱要附經文」的經文本文是暗紅
    i = m.end;
  }
  if (i < text.length) out.push({ ...base, t: text.slice(i) });
  return out;
}

/** 恢復本的補字（原文沒有、譯者補上的字）語料裏用 [ ] 標出；
 *  顯示與匯出時去掉括號、改成斜體（純文字只去括號）。只處理經文段。 */
const SUPPLIED_RE = /\[([^\[\]\n]{1,40})\]/g;
const VERSE_KINDS = new Set(['verse', 'verses']);
export function suppliedBlocks(blocks) {
  return blocks.map(b => {
    if (!VERSE_KINDS.has(b.k) || !b.runs.some(r => r.t.includes('['))) return b;
    const runs = [];
    for (const r of b.runs) {
      let i = 0, m; SUPPLIED_RE.lastIndex = 0;
      while ((m = SUPPLIED_RE.exec(r.t))) {
        if (m.index > i) runs.push({ ...r, t: r.t.slice(i, m.index) });
        runs.push({ ...r, t: m[1], italic: true });
        i = m.index + m[0].length;
      }
      if (i < r.t.length || !runs.length) runs.push({ ...r, t: r.t.slice(i) });
    }
    return { ...b, runs };
  });
}

/* ---------- 綱要標記文字 ⇄ blocks ---------- */
export function parseOutline(src) {
  const blocks = [];
  for (const row of parseOutlineRows(src)) {
    if (row.k === 'verse') {   // 0.45.2：文字裡已附好的經節行（一節一行）併成一塊，掛在前一點（或讀經）下面
      const prev = blocks[blocks.length - 1];
      if (prev && prev.k === 'verses') prev.runs[0].t += '\n' + row.text;
      else blocks.push({ k: 'verses', level: prev && prev.k === 'point' ? prev.level : 0, runs: [{ t: row.text, color: settings.get().colors.verse }] });
      continue;
    }
    if (row.k === 'point') blocks.push({ k: 'point', level: row.level, label: row.label, runs: refRuns(row.text) });
    else if (row.k === 'reading') blocks.push({ k: 'reading', runs: [{ t: row.text }] });   // 0.48.6：讀經行是綱目，維持黑色
    else if (row.k === 'text') blocks.push({ k: 'text', runs: refRuns(row.text) });
    else blocks.push({ k: row.k, runs: [{ t: row.text }] });
  }
  return blocks;
}

/** OCR 回傳的結構 → 可編輯的標記文字 */
export function outlineToMarkup(data) {
  const L = [];
  for (const m of data.messages || [data]) {
    if (m.doctitle) L.push('# ' + m.doctitle);
    if (m.subject) L.push(/^(總題|GENERAL)/.test(m.subject) ? m.subject : (data.lang === 'en' ? 'GENERAL SUBJECT: ' : '總題：') + m.subject);
    if (m.msgno) L.push(m.msgno);
    if (m.msgtitle) L.push('## ' + m.msgtitle);
    if (m.reading) L.push(/^(讀經|Scripture)/.test(m.reading) ? m.reading : (data.lang === 'en' ? 'Scripture Reading: ' : '讀經：') + m.reading);
    for (const p of m.points || []) {
      const lv = Math.max(1, Math.min(5, p.level | 0));
      L.push('　'.repeat(lv - 1) + (p.label || '').trim() + pointLabelGap(p.label) + (p.text || '').trim());
    }
    L.push('');
  }
  return L.join('\n').trim() + '\n';
}

/* ---------- 逐字稿標記文字 → blocks ---------- */
/** 0.48.4：前一段還沒說完（沒有句號、問號、驚嘆號、結束引號，或停在破折號、逗號、頓號、冒號、「是」「就」等），下一段是接下去的，不是新段 */
const SENT_END = /[。！？!?…」』）)；;]\s*$/;
export function endsOpen(prev) {
  const t = (prev.runs || []).map(r => r.t).join('').replace(/\s+$/, '');
  if (!t) return false;
  if (/[─—–]{1,3}\s*$/.test(t) || /[，、：,:]\s*$/.test(t)) return true;   // 講到一半、換氣、被切斷
  return !SENT_END.test(t);
}
// 空行分段；「~ 」開頭＝宣讀經文；「> 」開頭＝宣讀書報；「## 」＝小標；「@名字：」＝會議發言人
export function parseTranscript(src, { color } = {}) {
  const c = settings.get().colors; const col = color || c.transcript;
  const blocks = [];
  for (const para of src.split(/\n\s*\n/)) {
    const t = para.trim(); if (!t) continue;
    if (t.startsWith('## ')) blocks.push({ k: 'heading', runs: [{ t: t.slice(3), color: col, bold: true }] });
    else if (t.startsWith('~ ')) blocks.push({ k: 'verse', runs: [{ t: t.slice(2), color: col }] });   // 0.48.6：逐字稿裏念的經文和逐字稿同色（藍）
    else if (t.startsWith('> ')) blocks.push({ k: 'quote', runs: quoteRuns(t.slice(2), col) });
    else if (/^@[^：:\n]{1,20}[：:]/.test(t)) {
      const i = t.search(/[：:]/);
      blocks.push({ k: 'speaker', runs: [{ t: t.slice(1, i + 1), color: col, bold: true }, ...transRuns(t.slice(i + 1).replace(/\n/g, ''), col)] });
    }
    else blocks.push({ k: 'p', runs: transRuns(t.replace(/\n/g, ''), col) });
  }
  const out = [];
  for (const b of blocks) {
    const prev = out[out.length - 1];
    const t0 = (b.runs || []).map(r => r.t).join('');
    if (prev && prev.k === 'p' && b.k === 'p' && (isContPunctStart(t0) || endsOpen(prev))) {
      prev.runs = [...prev.runs, ...b.runs];
      continue;
    }
    out.push(b);
  }
  return out;
}
/** 逐字稿一段的 runs：出處暗紅；引文標記（\uE010…\uE011）裏的字斜體 */
/** 經文行「羅5:17　若因一人…」：切成 標籤（含後面的空白）與本文；沒有標籤回傳 null。供 Word／PDF 做第二行以後的懸掛縮排（對齊本文第一個字） */
export function verseLineSplit(line) {
  const m = String(line || '').match(/^([^\s\u3000]{1,18}?\d+\s*[:：]\s*\d+[^\s\u3000]{0,10})([\s\u3000]+)(\S[\s\S]*)$/);
  return m ? { label: m[1], sep: m[2], body: m[3] } : null;
}
/** 標籤大約幾個字寬（半形 0.6、全形 1），再加一個字寬的間隔 */
export function labelEm(label) { let w = 0; for (const ch of String(label || '')) w += /[\u2e80-\u9fff\uff00-\uffef]/.test(ch) ? 1 : 0.6; return w; }
export const ITALIC_ON = '\uE010', ITALIC_OFF = '\uE011';
const CITE_AFTER_QUOTE = /(「[^」]{6,}」)(（[^）]*(?:篇|首|《|冊|頁|詩歌|生命讀經|新約總論|文集)[^）]*）)/g;
export function transRuns(text, col) {
  const out = [];
  // 0.48.5：「引文」（書報／詩歌出處）不論有沒有帶標記，一律斜體（模糊比對有的抓得到、有的抓不到時，外觀才一致）
  text = String(text || '').replace(CITE_AFTER_QUOTE, (m, q, c) => `「${ITALIC_ON}${q.slice(1, -1)}${ITALIC_OFF}」${ITALIC_ON}${c}${ITALIC_OFF}`);
  const parts = String(text || '').split(new RegExp(`(${ITALIC_ON}[\\s\\S]*?${ITALIC_OFF})`));
  for (const part of parts) {
    if (!part) continue;
    if (part.startsWith(ITALIC_ON)) { for (const r of refRuns(part.slice(1, -1), { color: col, italic: true }, { loose: true })) out.push(r); }
    else for (const r of refRuns(part, { color: col }, { loose: true })) out.push(r);
  }
  return out;
}
function quoteRuns(t, col) {
  const m = t.match(/^(《[^》]+》|[^『“]+?)(『[\s\S]*』|“[\s\S]*”)(.*)$/);
  if (!m) return [{ t, color: col, italic: true }];
  return [{ t: m[1], color: col }, { t: m[2], color: col, italic: true }, { t: m[3], color: col }];
}

/* ---------- 會議歸納總結（純文字）→ blocks ---------- */
// 「## 」＝小標；行首全形空白數＝層級；壹、／一、／1.／a. 當成標號；【決議】【待辦：…】上色；「A｜B｜C」＝表格列
const MIN_LABEL = new RegExp(`^(拾?[${ZH_CAP_CHARS}]{1,2}、|[一二三四五六七八九十]{1,3}、|\\d{1,2}[.．]|[a-zａ-ｚ][.．])\\s*`);
const MIN_TAG = /【(決議|待辦[^】]*)】/g;
function minuteRuns(text) {
  const out = []; let i = 0, m; MIN_TAG.lastIndex = 0;
  while ((m = MIN_TAG.exec(text))) {
    if (m.index > i) out.push(...refRuns(text.slice(i, m.index)));
    out.push({ t: m[0], bold: true, color: m[1] === '決議' ? '#8b1a1a' : '#9a5b00' });
    i = m.index + m[0].length;
  }
  if (i < text.length) out.push(...refRuns(text.slice(i)));
  return out;
}
// 附錄表格的表頭（照 prompts.js 規定的欄位）
const TABLE_HEADS = [
  [/待辦/, ['負責人', '事項', '期限']],
  [/日程/, ['日期時間', '事項', '地點']],
  [/數字/, ['項目', '數字', '說明']],
];
const splitCells = line => line.replace(/^｜|｜$/g, '').split('｜').map(x => x.trim());
export function minutesBlocks(src) {
  const blocks = []; let first = true, heading = '', table = null;
  for (const raw of String(src || '').split('\n')) {
    if (!raw.trim()) { table = null; continue; }
    if (raw.startsWith('## ')) {
      heading = raw.slice(3).trim(); table = null;
      blocks.push(first ? { k: 'doctitle', runs: [{ t: heading }] } : { k: 'heading', runs: [{ t: heading, bold: true }] });
      first = false; continue;
    }
    first = false;
    const depth = (raw.match(/^[　 ]*/)[0].replace(/ {2}/g, '　').replace(/ /g, '').length);
    const line = raw.trim();
    const m = line.match(MIN_LABEL);
    if (m) { table = null; blocks.push({ k: 'point', level: Math.min(5, depth + 1), label: m[1].trim(), runs: minuteRuns(line.slice(m[0].length)) }); continue; }
    if (line.includes('｜')) {
      // 連續的「A｜B｜C」行合成一個表格
      if (!table) {
        const hd = TABLE_HEADS.find(([re]) => re.test(heading));
        table = { k: 'table', head: hd ? hd[1] : null, rows: [], runs: [] };
        blocks.push(table);
      }
      const cells = splitCells(line);
      table.rows.push(cells.map(c => minuteRuns(c)));
      table.runs.push({ t: (table.runs.length ? '\n' : '') + cells.join('｜') });
      continue;
    }
    table = null;
    blocks.push({ k: 'text', runs: minuteRuns(line) });
  }
  // 欄數補齊（表頭或最寬的一列為準）
  for (const b of blocks) if (b.k === 'table') {
    const n = Math.max(b.head ? b.head.length : 0, ...b.rows.map(r => r.length));
    b.cols = n;
    for (const r of b.rows) while (r.length < n) r.push([]);
    if (b.head) while (b.head.length < n) b.head = [...b.head, ''];
  }
  return blocks;
}

/* ---------- 輸出：HTML ---------- */
export function blocksToHtml(blocks, { highlight = null } = {}) {
  const run = r => {
    const st = [];
    if (r.color) st.push(`color:${r.color}`);
    if (r.bg) st.push(`background:${r.bg}`);
    let h = escapeHtml(r.t);
    if (r.italic) h = `<i>${h}</i>`;
    if (r.bold) h = `<b>${h}</b>`;
    if (r.u) h = `<u>${h}</u>`;
    return st.length ? `<span style="${st.join(';')}">${h}</span>` : h;
  };
  return suppliedBlocks(blocks).map((b, i) => {
    const data = ` data-i="${i}"`;
    if (b.k === 'table') {
      const head = b.head ? `<thead><tr>${b.head.map(c => `<th>${escapeHtml(c)}</th>`).join('')}</tr></thead>` : '';
      const body = b.rows.map(r => `<tr>${r.map(c => `<td>${c.map(run).join('')}</td>`).join('')}</tr>`).join('');
      return `<table class="d-table"${data}>${head}<tbody>${body}</tbody></table>`;
    }
    const inner = b.runs.map(run).join('');
    if (b.k === 'image') return `<figure class="d-fig"${data}><img src="${b.src}" alt="${escapeHtml(b.runs.map(r => r.t).join(''))}"><figcaption>${inner}</figcaption></figure>`;
    switch (b.k) {
      case 'doctitle': return `<h1 class="d-doctitle"${data}>${inner}</h1>`;
      case 'subject': return `<div class="d-subject"${data}>${inner}</div>`;
      case 'msgno': return `<div class="d-msgno"${data}>${inner}</div>`;
      case 'msgtitle': return `<h2 class="d-msgtitle"${data}>${inner}</h2>`;
      case 'reading': return `<div class="d-reading"${data}>${inner}</div>`;
      case 'point': return `<div class="d-pt l${b.level}"${data}><span class="lab">${escapeHtml(b.label)}${pointLabelGap(b.label)}</span><span class="pt-body">${inner}</span></div>`;
      case 'verses': {
        // 0.48.5：一節一行，第二行以後對齊本文第一個字（懸掛縮排）
        const lines = [[]];
        for (const r of b.runs) String(r.t).split('\n').forEach((part, k) => { if (k) lines.push([]); if (part) lines[lines.length - 1].push({ ...r, t: part }); });
        const html = lines.map(line => {
          const sp = verseLineSplit(line.map(r => r.t).join(''));
          if (sp && line.length && line[0].t.startsWith(sp.label)) {
            const x = (labelEm(sp.label) + 1).toFixed(2);
            const first = { ...line[0], t: line[0].t.slice(sp.label.length).replace(/^[\s\u3000]+/, '') };
            return `<div class="vl" style="padding-left:${x}em;text-indent:-${x}em"><span class="vlab" style="display:inline-block;min-width:${x}em;text-indent:0${line[0].color ? ';color:' + line[0].color : ''}">${escapeHtml(sp.label)}</span>${[first, ...line.slice(1)].map(run).join('')}</div>`;
          }
          return `<div class="vl">${line.map(run).join('')}</div>`;
        }).join('');
        return `<div class="d-verses l${b.level || 0}"${data}>${html}</div>`;
      }
      case 'heading': return `<h3 class="d-heading"${data}>${inner}</h3>`;
      case 'verse': return `<p class="d-verse ind${b.level || 0}"${data}>${inner}</p>`;
      case 'quote': return `<p class="d-quote ind${b.level || 0}"${data}>${inner}</p>`;
      case 'speaker': return `<p class="d-p d-speaker ind${b.level || 0}"${data}>${inner}</p>`;
      case 'p': return `<p class="d-p ind${b.level || 0}"${data}>${inner}</p>`;
      default: return `<p class="d-text"${data}>${inner}</p>`;
    }
  }).join('\n');
}

/** 把區塊畫進預覽節點；沒有內容時用 emptyHtml。供合併預覽、綱要預覽、標註與歸納使用。 */
export function paintBlocks(el, blocks, emptyHtml = '') {
  if (!el) return;
  el.innerHTML = blocksToHtml(blocks) || emptyHtml || '';
}

/* ---------- 輸出：純文字 ---------- */
export function blocksToText(blocks) {
  const tight = new Set(['point', 'verses', 'doctitle', 'subject', 'msgno', 'msgtitle', 'reading', 'text', 'table']);
  let out = '', prev = null;
  for (const b of suppliedBlocks(blocks)) {
    const t = b.runs.map(r => r.t).join('');
    let s;
    if (b.k === 'image') s = `［${t}（照片）］`;
    else if (b.k === 'point') s = '　'.repeat(b.level - 1) + b.label + pointLabelGap(b.label) + t;
    else if (b.k === 'verses') s = t.split('\n').map(x => '　'.repeat(b.level || 0) + x).join('\n');
    else if (['p', 'verse', 'quote', 'speaker'].includes(b.k)) s = '　'.repeat(b.level || 0) + t;
    // 0.37.1：已發佈網頁的表格只帶 rows（runs 是空的）：以前下載 TXT 表格整個不見；和本機一樣一列一行、欄用「｜」
    else if (b.k === 'table' && !t && Array.isArray(b.rows)) s = b.rows.map(row => { const cells = (row || []).map(c => (Array.isArray(c) ? c : []).map(r => (r && r.t) || '').join('')); while (cells.length > 1 && !cells[cells.length - 1]) cells.pop(); return cells.join('｜'); }).join('\n');
    else s = t;
    out += prev === null ? s : (tight.has(b.k) && tight.has(prev) ? '\n' : '\n\n') + s;
    prev = b.k;
  }
  return out + '\n';
}

/**
 * 分頁辨識的結果接回一份：
 * - 一頁開頭若接著上一頁某一點（label 空、level 0），文字接回那一點
 * - 沒有篇序、篇題的「篇」＝上一篇的接續，綱目點接在後面
 */
export function mergeOutlineParts(list) {
  const out = { lang: (list.find(d => d && d.lang) || {}).lang || 'zh', messages: [] };
  const cjk = /[　-鿿＀-￯]/;
  const join = (a, b) => { a = String(a || '').trim(); b = String(b || '').trim(); if (!a || !b) return a + b; return cjk.test(a.slice(-1)) || cjk.test(b[0]) ? a + b : a + ' ' + b; };
  for (const d of list) {
    for (const m of (d && (d.messages || (d.points ? [d] : []))) || []) {
      const prev = out.messages[out.messages.length - 1];
      let t;
      if (!prev || m.msgno || m.msgtitle) {
        t = { doctitle: m.doctitle || '', subject: m.subject || '', msgno: m.msgno || '', msgtitle: m.msgtitle || '', reading: m.reading || '', points: [] };
        out.messages.push(t);
      } else {
        t = prev;
        for (const k of ['doctitle', 'subject', 'reading']) if (!t[k] && m[k]) t[k] = m[k];
      }
      for (const p of m.points || []) {
        if (!p || !(p.text || p.label)) continue;
        const last = t.points[t.points.length - 1];
        if (last && !String(p.label || '').trim() && !(p.level | 0)) last.text = join(last.text, p.text);
        else t.points.push({ level: p.level | 0 || 1, label: String(p.label || ''), text: String(p.text || '') });
      }
    }
  }
  return out;
}
