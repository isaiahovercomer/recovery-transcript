// 純前端產生標準 PDF 1.4：以系統字型在離屏 Canvas 逐頁繪製，再把 JPEG 頁圖寫入 PDF。
// 不依賴外部 CDN，可離線運作。記憶體只佔 1 頁 canvas。
import { safeFileStem } from './filenames.js';
import { VERSE_COLOR } from './verse-color.js';
import { pointLabelIndent } from './point-label.js';

export const EXPORT_ACTION_LABELS = ['TXT', 'Word', 'PDF', '列印', '複製', '分享', '發佈為網頁'];

const MM = 72 / 25.4;
export const PAPER_PT = {
  A4: { w: 210 * MM, h: 297 * MM },
  Letter: { w: 216 * MM, h: 279.4 * MM },
};
const TEXT_START = { 1: 2.3, 2: 3, 3: 4, 4: 5, 5: 6 };
const LABEL_W = { 1: 2.3, 2: 2, 3: 2, 4: 2, 5: 2 };
/** 以文字清晰為先：預設固定在 144–150 dpi、JPEG 0.80–0.82，避免繁中邊緣發糊。 */
export const PDF_TARGET_BYTES = 3 * 1024 * 1024;
export const PDF_MIN_DPI = 144;
export const PDF_MAX_DPI = 150;
export const PDF_MIN_QUALITY = 0.80;
export const PDF_MAX_QUALITY = 0.82;
/** 輕量模式：給長合訂本傳 LINE 用，可降到約 3MB（字稍軟）。 */
export const PDF_LITE_MIN_DPI = 108;
export const PDF_LITE_MAX_DPI = 120;
export const PDF_LITE_MIN_QUALITY = 0.68;
export const PDF_LITE_MAX_QUALITY = 0.75;
export const PDF_LITE_PAGE_HINT = 25;

export function resolvePdfMode(mode) {
  return mode === 'lite' ? 'lite' : 'sharp';
}

/**
 * 依頁數與模式決定渲染 DPI 與 JPEG quality。
 * sharp（預設）：全程維持清晰下限。lite：可靠近約 3MB 目標下修。
 */
export function pdfRenderParams(pageCount, opts = {}) {
  const n = Math.max(1, Math.round(Number(pageCount) || 1));
  const target = opts.targetBytes || PDF_TARGET_BYTES;
  const mode = resolvePdfMode(opts.mode);
  let dpi, quality, minDpi, maxDpi, minQ, maxQ;
  if (mode === 'lite') {
    minDpi = PDF_LITE_MIN_DPI; maxDpi = PDF_LITE_MAX_DPI;
    minQ = PDF_LITE_MIN_QUALITY; maxQ = PDF_LITE_MAX_QUALITY;
    if (n <= 6) { dpi = 120; quality = 0.75; }
    else if (n <= 12) { dpi = 114; quality = 0.72; }
    else { dpi = 108; quality = 0.68; }
  } else {
    minDpi = PDF_MIN_DPI; maxDpi = PDF_MAX_DPI;
    minQ = PDF_MIN_QUALITY; maxQ = PDF_MAX_QUALITY;
    if (n <= 6) { dpi = 150; quality = 0.82; }
    else if (n <= 12) { dpi = 148; quality = 0.81; }
    else { dpi = 144; quality = 0.80; }
  }

  const sampleBytes = opts.sampleBytes | 0;
  const sampleDpi = Number(opts.sampleDpi) || 0;
  const sampleQuality = Number(opts.sampleQuality) || 0;
  if (sampleBytes > 0 && sampleDpi > 0 && sampleQuality > 0) {
    const pred = (d, q) => sampleBytes * (d / sampleDpi) ** 2 * (q / sampleQuality) ** 1.15;
    const budget = (target * 0.92) / n;
    dpi = Math.min(dpi, sampleDpi);
    quality = Math.min(quality, sampleQuality);
    while (pred(dpi, quality) > budget && (dpi > minDpi || quality > minQ)) {
      const prevD = dpi, prevQ = quality;
      if (quality > minQ) quality = Math.max(minQ, Math.round((quality - 0.03) * 100) / 100);
      else dpi = Math.max(minDpi, dpi - 4);
      if (dpi === prevD && quality === prevQ) break;
    }
  }
  dpi = Math.max(minDpi, Math.min(maxDpi, Math.round(dpi)));
  quality = Math.max(minQ, Math.min(maxQ, Math.round(quality * 100) / 100));
  return { dpi, quality, scale: dpi / 72, mode };
}

function margins(narrow) {
  if (narrow) return { t: 12.7 * MM, r: 12.7 * MM, b: 12.7 * MM, l: 12.7 * MM };
  return { t: 20 * MM, r: 27 * MM, b: 20 * MM, l: 27 * MM };
}

function quoteFam(name) {
  const n = String(name || '').replace(/["']/g, '').trim();
  return n ? `"${n}"` : '';
}

function serifList(fontBody) {
  const body = fontBody ? [String(fontBody).replace(/["']/g, '').trim()] : [];
  return [...body, 'Noto Serif TC', 'Noto Serif CJK TC', 'Source Han Serif TC', 'Songti TC', 'PMingLiU', 'MingLiU', 'Microsoft JhengHei', 'PingFang TC', 'Noto Sans TC', 'serif'];
}
function kaiList(fontBody) {
  return ['BiauKai', 'DFKai-SB', '標楷體', 'Kaiti TC', 'STKaiti', ...serifList(fontBody)];
}
function tnrList(fontBody) {
  return ['Times New Roman', 'Times', ...serifList(fontBody)];
}

/** 一次找出此裝置實際有的字型，避免每次測寬／繪字都走一長串後備字型（在沒有「新細明體」的環境會非常慢）。 */
export function pickAvailableFont(ctx, families) {
  const list = (families || []).map(n => String(n || '').replace(/["']/g, '').trim()).filter(Boolean);
  if (!list.length) return 'serif';
  if (!ctx || typeof ctx.measureText !== 'function') return list[0];
  const probe = '國字經綸生命恢復召會';
  ctx.font = '24px serif';
  const baseline = ctx.measureText(probe).width;
  for (const name of list) {
    if (name === 'serif' || name === 'sans-serif' || name === 'Times') return name;
    ctx.font = `24px ${quoteFam(name)}, serif`;
    if (Math.abs(ctx.measureText(probe).width - baseline) > 0.5) return name;
  }
  return list[list.length - 1] || 'serif';
}

let resolvedFamilies = null;
function fontStack(kind, fontBody) {
  if (resolvedFamilies) {
    const fam = resolvedFamilies[kind] || resolvedFamilies.serif;
    return quoteFam(fam) || 'serif';
  }
  const serif = serifList(fontBody).map(quoteFam).filter(Boolean).join(',');
  if (kind === 'kai') return kaiList(fontBody).map(quoteFam).filter(Boolean).join(',');
  if (kind === 'tnr') return tnrList(fontBody).map(quoteFam).filter(Boolean).join(',');
  return serif;
}

export function resolveExportFonts(ctx, fontBody) {
  resolvedFamilies = {
    serif: pickAvailableFont(ctx, serifList(fontBody)),
    kai: pickAvailableFont(ctx, kaiList(fontBody)),
    tnr: pickAvailableFont(ctx, tnrList(fontBody)),
  };
  return resolvedFamilies;
}
export function clearResolvedExportFonts() { resolvedFamilies = null; }

export function fontCss(sizePt, { bold = false, italic = false, kind = 'serif', fontBody = '' } = {}) {
  return `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${sizePt}px ${fontStack(kind, fontBody)}`;
}

/** 沒有 Canvas 時的近似寬度（測試與備援）：中文≒字級、拉丁≒半寬 */
export function approximateMeasure(text, font) {
  const size = parseFloat(String(font || '12')) || 12;
  let w = 0;
  for (const ch of String(text || '')) {
    const c = ch.codePointAt(0);
    if (c <= 0x20) w += size * 0.3;
    else if (c < 0x7f) w += size * 0.5;
    else w += size;
  }
  return w;
}

let _seg;
function graphemes(s) {
  const t = String(s || '');
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    _seg = _seg || new Intl.Segmenter('zh', { granularity: 'grapheme' });
    return [..._seg.segment(t)].map(x => x.segment);
  }
  return [...t];
}

function sameRunStyle(a, b) {
  return a && b && a.font === b.font && (a.color || '') === (b.color || '')
    && (a.bg || '') === (b.bg || '') && !!a.u === !!b.u && !!a.bold === !!b.bold && !!a.italic === !!b.italic;
}

/**
 * 把帶樣式的 runs 依寬度折成多行。
 * firstWidth：第一行可用寬度；laterWidth：第二行起可用寬度。
 */
export function wrapStyledRuns(runs, { firstWidth, laterWidth, measure } = {}) {
  const meas = measure || approximateMeasure;
  const lines = [];
  let line = [], lineW = 0, isFirst = true;
  const maxW = () => Math.max(8, isFirst ? firstWidth : laterWidth);
  const flush = () => {
    if (!line.length) return;
    lines.push(line);
    line = []; lineW = 0; isFirst = false;
  };
  const emit = (style, token, w) => {
    const last = line[line.length - 1];
    if (last && sameRunStyle(last, style)) { last.t += token; last.w += w; }
    else line.push({ ...style, t: token, w });
    lineW += w;
  };
  // 行首不宜出現的標點（禁則）：經文出處後的「，」「；」不可獨佔下一行
  const NO_LINE_START = /[，、；：。．！？,.!?;:）)』」》〉]/;
  const placeLong = (style, token) => {
    const gs = graphemes(token);
    let i = 0;
    while (i < gs.length) {
      const room = maxW() - lineW;
      let lo = 1, hi = gs.length - i, fit = 0;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const piece = gs.slice(i, i + mid).join('');
        const pw = meas(piece, style.font);
        if (pw <= room || (!line.length && mid === 1)) { fit = mid; lo = mid + 1; }
        else hi = mid - 1;
      }
      if (!fit) { if (line.length) { flush(); continue; } fit = 1; }
      // 若下一行會以逗號、分號開頭，把這些標點留在本行
      while (i + fit < gs.length && NO_LINE_START.test(gs[i + fit])) fit++;
      const piece = gs.slice(i, i + fit).join('');
      emit(style, piece, meas(piece, style.font));
      i += fit;
      if (i < gs.length) flush();
    }
  };
  const addToken = (style, token) => {
    if (!token) return;
    const w = meas(token, style.font);
    const limit = maxW();
    const many = graphemes(token).length > 1;
    // 禁則：行首標點（，。；）留在本行；若後面還有正文，再另行折排
    if (line.length && NO_LINE_START.test(token[0])) {
      const gs = graphemes(token);
      let n = 0;
      while (n < gs.length && NO_LINE_START.test(gs[n])) n++;
      const lead = gs.slice(0, n).join('');
      emit(style, lead, meas(lead, style.font));
      const rest = gs.slice(n).join('');
      if (rest) {
        if (lineW + meas(rest, style.font) > maxW() && graphemes(rest).length > 1) placeLong(style, rest);
        else {
          if (line.length && lineW + meas(rest, style.font) > maxW()) flush();
          if (meas(rest, style.font) > maxW() && graphemes(rest).length > 1) placeLong(style, rest);
          else emit(style, rest, meas(rest, style.font));
        }
      }
      return;
    }
    // 長中文不要先整段換行：出處是獨立 run，後面「，…」整段過寬時會把逗號甩到下一行
    if (line.length && lineW + w > limit && many) {
      placeLong(style, token);
      return;
    }
    if (line.length && lineW + w > limit) flush();
    if (w > maxW() && many) {
      placeLong(style, token);
      return;
    }
    emit(style, token, w);
  };
  for (const r of runs || []) {
    const text = String((r && r.t) || '');
    const tokens = text.match(/[A-Za-z0-9.,;:'"%$+\-]+|[\s\u3000]+|[^\s\u3000A-Za-z0-9.,;:'"%$+\-]+/gu) || [];
    for (const tok of tokens) addToken(r, tok);
  }
  flush();
  return lines;
}

function blockStyle(b, fontBody) {
  const lv = b.level || 0;
  const size = 12;
  const base = { size, kind: 'serif', bold: false, italic: false, fontBody };
  switch (b.k) {
    case 'doctitle': return { ...base, size: 14, bold: true, align: 'center', after: 6, color: '#000' };
    case 'subject': return { ...base, size: 18, kind: 'kai', align: 'center', after: 8 };
    case 'msgno': return { ...base, size: 15.7, kind: 'kai', align: 'center', after: 2 };
    case 'msgtitle': return { ...base, size: 15.7, kind: 'kai', align: 'center', after: 10 };
    case 'reading': return { ...base, size: 10.9, indent: 2, after: 10 };
    case 'heading': return { ...base, size: 12, bold: true, indent: TEXT_START[lv] || 0, before: 8, after: 4 };
    case 'point': {
      const kind = lv === 1 ? 'kai' : (lv === 3 || lv === 4 ? 'tnr' : 'serif');
      return {
        ...base, size, kind, bold: lv === 1, before: lv === 1 ? 5.4 : 1.5,
        start: TEXT_START[lv] || 2.3, labelW: LABEL_W[lv] || 2,
      };
    }
    case 'verses': return { ...base, size: 10.56, indent: TEXT_START[lv] || 0, after: 3, color: VERSE_COLOR };
    case 'quote':
    case 'verse': return { ...base, size, indent: TEXT_START[lv] || 0, before: 4, after: 4, italic: b.k === 'quote', color: b.k === 'verse' ? VERSE_COLOR : undefined };
    case 'p':
    case 'speaker': return { ...base, size, indent: TEXT_START[lv] || 0, first: 2, before: 4, after: 4 };
    default: return { ...base, size, indent: TEXT_START[lv] || 0, before: 3, after: 3 };
  }
}

function styledRuns(b, st, measure) {
  const runs = [];
  for (const r of (b.runs || [])) {
    const font = fontCss(st.size, {
      bold: !!(r.bold || st.bold), italic: !!(r.italic || st.italic), kind: st.kind, fontBody: st.fontBody,
    });
    runs.push({
      t: String(r.t || ''),
      font,
      size: st.size,
      color: r.color || st.color || '#000000',
      bg: r.bg || '',
      bold: !!(r.bold || st.bold),
      italic: !!(r.italic || st.italic),
      u: !!r.u,
      w: 0,
    });
  }
  return runs;
}

function lineHeight(size) { return size * 1.37; }

/**
 * 把 blocks 排成多頁繪製指令（單位：pt）。
 * 回傳 { pages, paper, margins, contentW, contentH }
 */
export function layoutDocument(blocks, { paper = 'A4', narrow = false, fontBody = '新細明體', measure } = {}) {
  const meas = measure || approximateMeasure;
  const dim = PAPER_PT[paper] || PAPER_PT.A4;
  const m = margins(narrow);
  const contentW = dim.w - m.l - m.r;
  const contentH = dim.h - m.t - m.b;
  const pages = [];
  let items = [];
  let y = 0;

  const bump = () => { pages.push(items); items = []; y = 0; };
  const ensure = h => {
    if (y + h > contentH + 0.01 && items.length) bump();
  };
  const addGap = g => { if (g > 0) y += g; };

  const emitLine = (segments, x, lh, align) => {
    ensure(lh);
    let segs = segments;
    if (align === 'center') {
      const tw = segs.reduce((s, p) => s + p.w, 0);
      x = Math.max(0, (contentW - tw) / 2);
    }
    let cx = x;
    const placed = segs.map(p => {
      const q = { ...p, x: cx }; cx += p.w; return q;
    });
    items.push({ type: 'line', y, h: lh, parts: placed });
    y += lh;
  };

  const emitRuns = (runs, x, width, st, firstIndent = 0) => {
    const firstW = Math.max(8, width - firstIndent);
    const lines = wrapStyledRuns(runs, { firstWidth: firstW, laterWidth: width, measure: meas });
    const lh = lineHeight(st.size);
    lines.forEach((segs, i) => {
      const xi = x + (i === 0 ? firstIndent : 0);
      const withW = segs.map(p => ({ ...p, w: p.w || meas(p.t, p.font) }));
      emitLine(withW, xi, lh, st.align);
    });
    if (!lines.length) { ensure(lh); y += lh * 0.2; }
  };

  for (const b of blocks || []) {
    if (!b) continue;
    if (b.k === 'image') {
      const maxW = contentW;
      const maxH = contentH * 0.62;
      const iw = b.w || maxW, ih = b.h || maxW * 0.6;
      const k = Math.min(maxW / iw, maxH / ih, 1);
      const dw = iw * k, dh = ih * k;
      const cap = (b.runs || []).map(r => r.t).join('');
      const capH = cap ? lineHeight(10) : 0;
      const need = dh + 8 + capH + 8;
      ensure(need);
      items.push({ type: 'image', y: y + 4, x: (contentW - dw) / 2, w: dw, h: dh, src: b.src, bytes: b.bytes });
      y += dh + 8;
      if (cap) {
        const st = { size: 10, kind: 'serif', align: 'center', fontBody };
        const font = fontCss(10, { fontBody });
        emitLine([{ t: cap, font, size: 10, color: '#333', w: meas(cap, font) }], 0, lineHeight(10), 'center');
      }
      addGap(6);
      continue;
    }
    if (b.k === 'table') {
      const cols = b.cols || Math.max(1, ...(b.rows || []).map(r => r.length), b.head ? [b.head.length] : [1]);
      const colW = contentW / cols;
      const size = 11;
      const font = fontCss(size, { fontBody });
      const headFont = fontCss(size, { bold: true, fontBody });
      const lh = lineHeight(size);
      const cellPad = 3;
      const rows = [];
      if (b.head) rows.push({ head: true, cells: b.head.map(t => wrapStyledRuns([{ t: String(t || ''), font: headFont, size, color: '#000', w: 0 }], { firstWidth: colW - cellPad * 2, laterWidth: colW - cellPad * 2, measure: meas })) });
      for (const r of b.rows || []) {
        const cells = [];
        for (let j = 0; j < cols; j++) {
          const rs = (r[j] || []).map(x => ({
            t: String(x.t || ''), font, size, color: x.color || '#000', bg: x.bg || '', w: 0,
          }));
          cells.push(wrapStyledRuns(rs.length ? rs : [{ t: ' ', font, size, color: '#000' }], { firstWidth: colW - cellPad * 2, laterWidth: colW - cellPad * 2, measure: meas }));
        }
        rows.push({ head: false, cells });
      }
      for (const row of rows) {
        const rh = Math.max(lh, ...row.cells.map(c => Math.max(1, c.length) * lh)) + cellPad * 2;
        ensure(rh);
        items.push({ type: 'table-row', y, h: rh, colW, cols, head: row.head, cells: row.cells, pad: cellPad, size });
        y += rh;
      }
      addGap(6);
      continue;
    }

    const st = blockStyle(b, fontBody);
    addGap(st.before || 0);
    const runs = styledRuns(b, st, meas).map(p => ({ ...p, w: meas(p.t, p.font) }));

    if (b.k === 'point') {
      const em = st.size;
      if (st.before) y = Math.max(0, y - st.before);
      const lay = pointLabelIndent(b.level, b.label);
      const xLabel = (lay.left - lay.hanging) * em;
      const xText = lay.left * em;
      const label = String(b.label || '');
      const labFont = fontCss(st.size, { bold: st.bold, kind: st.kind, fontBody });
      const labW = meas(label, labFont);
      const textWidth = Math.max(8, contentW - xText);
      const lines = wrapStyledRuns(runs, { firstWidth: textWidth, laterWidth: textWidth, measure: meas });
      const lh = lineHeight(st.size);
      if (!lines.length) lines.push([]);
      const titleH = lines.length * lh;
      const before = st.before || 0;
      const keepH = before + titleH + (st.after || 0) + lineHeight(12) * 2;
      ensure(Math.min(keepH, contentH));
      addGap(before);
      const canKeep = (y + titleH) <= contentH + 0.01;
      lines.forEach((segs, i) => {
        if (!canKeep) ensure(lh);
        const parts = [];
        if (i === 0 && label) parts.push({ t: label, font: labFont, size: st.size, color: '#000', bold: st.bold, x: xLabel, w: labW });
        let cx = xText;
        for (const p of segs) {
          const w = p.w || meas(p.t, p.font);
          parts.push({ ...p, x: cx, w });
          cx += w;
        }
        items.push({ type: 'line', y, h: lh, parts });
        y += lh;
      });
      addGap(st.after || 0);
      continue;
    }

    if (b.k === 'verses') {
      const indent = (st.indent || 0) * st.size;
      const width = contentW - indent;
      const chunks = (runs.length ? runs : [{ t: '', font: fontCss(st.size, { fontBody }), size: st.size, color: st.color }]);
      // verses 可能含換行
      const groups = [[]];
      for (const r of chunks) {
        const bits = String(r.t || '').split('\n');
        bits.forEach((bit, i) => {
          if (i) groups.push([]);
          groups[groups.length - 1].push({ ...r, t: bit });
        });
      }
      for (const g of groups) emitRuns(g, indent, width, st, 0);
      addGap(st.after || 0);
      continue;
    }

    const indent = (st.indent || 0) * st.size;
    const width = contentW - indent;
    const first = (st.first || 0) * st.size;
    emitRuns(runs, indent, width, st, first);
    addGap(st.after || 0);
  }
  if (items.length || !pages.length) pages.push(items);
  return { pages, paper: dim, margins: m, contentW, contentH, paperName: paper };
}

function utf16beHex(s) {
  let out = 'FEFF';
  for (const ch of String(s || '')) {
    const c = ch.codePointAt(0);
    if (c > 0xffff) {
      const u = c - 0x10000;
      const a = 0xd800 + (u >> 10), b = 0xdc00 + (u & 0x3ff);
      out += a.toString(16).toUpperCase().padStart(4, '0') + b.toString(16).toUpperCase().padStart(4, '0');
    } else out += c.toString(16).toUpperCase().padStart(4, '0');
  }
  return out;
}

/**
 * 把各頁 JPEG（完整頁面點陣圖）包成標準 %PDF-1.4 檔。
 * jpegs: Uint8Array[]；imgWidth/imgHeight 為像素；pageWidthPt/pageHeightPt 為頁面尺寸。
 */
export function buildPdfFromJpegPages(jpegs, { pageWidthPt, pageHeightPt, imgWidth, imgHeight, title = '' } = {}) {
  const pages = (jpegs || []).filter(Boolean);
  if (!pages.length) throw new Error('沒有可寫入的頁面');
  const W = pageWidthPt, H = pageHeightPt;
  const enc = new TextEncoder();
  const parts = [];
  let size = 0;
  const add = u8 => { parts.push(u8); size += u8.length; };
  const addStr = s => add(enc.encode(s));
  addStr('%PDF-1.4\n');
  add(new Uint8Array([0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));

  const offsets = [0]; // 1-based object ids
  const obj = (id, body) => { offsets[id] = size; addStr(`${id} 0 obj\n${body}\nendobj\n`); };
  const streamObj = (id, dict, data) => {
    offsets[id] = size;
    addStr(`${id} 0 obj\n<< ${dict} /Length ${data.length} >>\nstream\n`);
    add(data);
    addStr('\nendstream\nendobj\n');
  };

  const n = pages.length;
  // ids: 1 catalog, 2 pages, then per page: page, contents, image  (3 objects)
  // last: info
  const pageIds = [];
  let next = 3;
  for (let i = 0; i < n; i++) {
    pageIds.push(next);
    next += 3;
  }
  const infoId = next;

  obj(1, `<< /Type /Catalog /Pages 2 0 R >>`);
  obj(2, `<< /Type /Pages /Kids [${pageIds.map(id => id + ' 0 R').join(' ')}] /Count ${n} >>`);

  for (let i = 0; i < n; i++) {
    const pageId = pageIds[i], contentId = pageId + 1, imgId = pageId + 2;
    const jpeg = pages[i];
    obj(pageId, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W.toFixed(2)} ${H.toFixed(2)}] /Resources << /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>`);
    const content = enc.encode(`q ${W.toFixed(2)} 0 0 ${H.toFixed(2)} 0 0 cm /Im0 Do Q\n`);
    streamObj(contentId, '', content);
    streamObj(imgId, `/Type /XObject /Subtype /Image /Width ${imgWidth} /Height ${imgHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, jpeg);
  }
  const titleHex = utf16beHex(title || '未命名');
  obj(infoId, `<< /Title <${titleHex}> /Producer (recovery-transcript pdf-export) /Creator (主恢復信息逐字稿與會議記錄生成器) >>`);

  const xrefAt = size;
  let xref = `xref\n0 ${infoId + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= infoId; i++) xref += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  addStr(xref);
  addStr(`trailer << /Size ${infoId + 1} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`);

  const out = new Uint8Array(size);
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}

export function pdfFilename(name) {
  return safeFileStem(name, '未命名', 80) + '.pdf';
}

function makeCanvas(w, h) {
  if (typeof document !== 'undefined' && document.createElement) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  return null;
}

async function canvasJpeg(cv, quality) {
  if (cv.toBlob) {
    const blob = await new Promise((res, rej) => cv.toBlob(b => b ? res(b) : rej(new Error('toBlob 失敗')), 'image/jpeg', quality));
    return new Uint8Array(await blob.arrayBuffer());
  }
  if (cv.convertToBlob) {
    const blob = await cv.convertToBlob({ type: 'image/jpeg', quality });
    return new Uint8Array(await blob.arrayBuffer());
  }
  if (cv.toDataURL) {
    const url = cv.toDataURL('image/jpeg', quality);
    const bin = atob(url.split(',')[1] || '');
    const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  }
  throw new Error('這個環境不能把畫面轉成圖片');
}

async function loadImage(item) {
  try {
    if (item.bytes && typeof createImageBitmap === 'function') {
      const blob = new Blob([item.bytes], { type: 'image/jpeg' });
      return await createImageBitmap(blob);
    }
    if (item.src && typeof Image !== 'undefined') {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = item.src; });
      return img;
    }
  } catch { /* 照片載入失敗就略過圖，仍輸出說明 */ }
  return null;
}

function fillRound(ctx, x, y, w, h, color) {
  if (!color || w <= 0 || h <= 0) return;
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

/**
 * 在瀏覽器把排版結果逐頁畫到 canvas，再組成 PDF Blob。
 * onProgress(text) 用於忙碌提示，例如「正在產生 PDF（第 2/10 頁）…」。
 */
function canvas2d(cv, { measure = false } = {}) {
  return cv.getContext('2d', measure ? { willReadFrequently: true } : { alpha: false });
}

export async function createPdfBlob(blocks, opts = {}, onProgress) {
  if (typeof document !== 'undefined' && document.fonts && document.fonts.status !== 'loaded') {
    await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 1500))]);
  }
  const measureCtxCanvas = makeCanvas(8, 8);
  if (!measureCtxCanvas) throw new Error('這個裝置沒有畫布，無法直接產生 PDF');
  const mctx = canvas2d(measureCtxCanvas, { measure: true });
  if (!mctx) throw new Error('無法建立繪圖環境');
  resolveExportFonts(mctx, opts.fontBody);
  const mcache = new Map();
  let lastMFont = '';
  const measure = (text, font) => {
    const t = String(text || '');
    const k = font + '\0' + t;
    let w = mcache.get(k);
    if (w != null) return w;
    if (lastMFont !== font) { mctx.font = font; lastMFont = font; }
    w = mctx.measureText(t).width;
    if (mcache.size < 20000) mcache.set(k, w);
    return w;
  };
  let laid;
  try {
  laid = layoutDocument(blocks, { ...opts, measure });
  const total = laid.pages.length;
  const pdfMode = resolvePdfMode(opts.pdfMode || opts.mode);
  let params = pdfRenderParams(total, { mode: pdfMode });
  let scale = params.scale;
  let cw = Math.max(1, Math.round(laid.paper.w * scale));
  let ch = Math.max(1, Math.round(laid.paper.h * scale));

  const makePage = () => {
    const canvas = makeCanvas(cw, ch);
    if (!canvas) throw new Error('無法建立頁面畫布');
    const ctx = canvas2d(canvas);
    if (!ctx) throw new Error('無法建立繪圖環境');
    return { canvas, ctx };
  };
  let draw = makePage();

  const jpegs = [];
  let probed = false;
  const { l: ml, t: mt } = laid.margins;

  const resizeCanvas = (next) => {
    params = next;
    scale = params.scale;
    cw = Math.max(1, Math.round(laid.paper.w * scale));
    ch = Math.max(1, Math.round(laid.paper.h * scale));
    draw = makePage();
  };

  const paintPage = (ctx, i) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cw, ch);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.textBaseline = 'alphabetic';
    const ox = ml, oy = mt;
    let lastFont = '';
    const useFont = (f) => { if (f !== lastFont) { ctx.font = f; lastFont = f; } };
    for (const it of laid.pages[i]) {
      if (it.type === 'line') {
        const base = oy + it.y + it.h * 0.8;
        for (const p of it.parts) {
          if (p.bg) fillRound(ctx, ox + p.x, oy + it.y + it.h * 0.08, p.w, it.h * 0.92, p.bg);
          useFont(p.font);
          ctx.fillStyle = p.color || '#000';
          ctx.fillText(p.t, ox + p.x, base);
          if (p.u) {
            ctx.strokeStyle = p.color || '#000';
            ctx.lineWidth = 0.6;
            ctx.beginPath();
            ctx.moveTo(ox + p.x, base + 1);
            ctx.lineTo(ox + p.x + p.w, base + 1);
            ctx.stroke();
          }
        }
      } else if (it.type === 'table-row') {
        const x0 = ox, y0 = oy + it.y;
        if (it.head) {
          ctx.fillStyle = '#ededed';
          ctx.fillRect(x0, y0, it.colW * it.cols, it.h);
        }
        ctx.strokeStyle = '#999';
        ctx.lineWidth = 0.6;
        for (let c = 0; c <= it.cols; c++) {
          ctx.beginPath(); ctx.moveTo(x0 + c * it.colW, y0); ctx.lineTo(x0 + c * it.colW, y0 + it.h); ctx.stroke();
        }
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + it.colW * it.cols, y0); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x0, y0 + it.h); ctx.lineTo(x0 + it.colW * it.cols, y0 + it.h); ctx.stroke();
        it.cells.forEach((lines, c) => {
          const lh = lineHeight(it.size);
          lines.forEach((segs, li) => {
            let cx = x0 + c * it.colW + it.pad;
            const base = y0 + it.pad + (li + 0.8) * lh;
            for (const p of segs) {
              useFont(p.font);
              ctx.fillStyle = p.color || '#000';
              ctx.fillText(p.t, cx, base);
              cx += p.w || measure(p.t, p.font);
            }
          });
        });
      }
      // images are drawn in the async pass below if present
    }
    const num = String(i + 1);
    const foot = fontCss(9, { fontBody: opts.fontBody });
    useFont(foot);
    ctx.fillStyle = '#555';
    const nw = measure(num, foot);
    ctx.fillText(num, laid.paper.w / 2 - nw / 2, laid.paper.h - laid.margins.b * 0.45);
  };

  const pageHasImage = i => laid.pages[i].some(it => it.type === 'image');
  const paintImages = async (ctx, i) => {
    if (!pageHasImage(i)) return;
    const ox = ml, oy = mt;
    for (const it of laid.pages[i]) {
      if (it.type !== 'image') continue;
      const img = await loadImage(it);
      if (img) ctx.drawImage(img, ox + it.x, oy + it.y, it.w, it.h);
      if (img && img.close) try { img.close(); } catch { /* ImageBitmap */ }
    }
  };

  for (let i = 0; i < total; i++) {
    if (onProgress) onProgress(`正在產生 PDF（第 ${i + 1}/${total} 頁）…`);
    paintPage(draw.ctx, i);
    await paintImages(draw.ctx, i);
    const jpeg = await canvasJpeg(draw.canvas, params.quality);
    if (i === 0 && total > 1 && !probed) {
      probed = true;
      const adjusted = pdfRenderParams(total, { mode: pdfMode, sampleBytes: jpeg.byteLength, sampleDpi: params.dpi, sampleQuality: params.quality });
      if (adjusted.dpi !== params.dpi || adjusted.quality !== params.quality) {
        if (adjusted.dpi !== params.dpi) resizeCanvas(adjusted);
        else params = adjusted;
        i = -1;
        continue;
      }
    }
    jpegs.push(jpeg);
  }

  const bytes = buildPdfFromJpegPages(jpegs, {
    pageWidthPt: laid.paper.w,
    pageHeightPt: laid.paper.h,
    imgWidth: cw,
    imgHeight: ch,
    title: opts.title || '',
  });
  return new Blob([bytes], { type: 'application/pdf' });
  } finally {
    clearResolvedExportFonts();
  }
}
