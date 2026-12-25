// 匯出：TXT、Word（.docx）、PDF（瀏覽器「儲存為 PDF」，用系統字型）、列印、複製（含格式）、分享
import { blocksToText, blocksToHtml, suppliedBlocks, verseLineSplit, labelEm } from './doc.js';
import { settings } from './store.js';
import { toast, withBusy } from './ui.js';
import { publishBlocks } from './publish.js';
import { safeFileStem } from './filenames.js';
import { EXPORT_ACTION_LABELS } from './pdf-export.js';
import { canSystemShare } from './flow-ui.js';
import { prepareExportBlocks, docxRFonts } from './export-prep.js';
import { pointLabelIndent, pointLabelGap } from './point-label.js';

// 0.34.1：同一個檔案只載一次、大家等同一個 promise；載入失敗就把那個 <script> 拿掉、忘掉 promise，
// 下次再按就會重新載（以前失敗後頁面上留着壞掉的 <script>，之後每次都當成已經載好，Word 匯出要重新整理才會好）
const SCRIPT_LOADS = new Map();
function loadScript(src) {
  if (SCRIPT_LOADS.has(src)) return SCRIPT_LOADS.get(src);
  const pr = new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = src;
    s.onload = res;
    s.onerror = () => { s.remove(); SCRIPT_LOADS.delete(src); rej(new Error('Word 匯出元件載入失敗，請確認網路後再按一次')); };
    document.head.appendChild(s);
  });
  SCRIPT_LOADS.set(src, pr);
  return pr;
}

function isIOS() {
  return /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}
function download(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
/** iPhone／iPad 優先走系統分享以便存到「檔案」；不支援或取消則退回一般下載。 */
export async function downloadOrShare(blob, filename, { mime, toastMsg } = {}) {
  const file = new File([blob], filename, { type: mime || blob.type || 'application/octet-stream' });
  if (isIOS() && navigator.canShare) {
    try {
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: filename });
        toast(toastMsg || `已打開分享，可把「${filename}」存到檔案`);
        return true;
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return false;
    }
  }
  download(blob, filename);
  if (toastMsg) toast(toastMsg);
  return true;
}
const safe = s => safeFileStem(s, '未命名', 80);

export async function exportTxt(blocks, name) {
  const filename = safe(name) + '.txt';
  const blob = new Blob(['﻿' + blocksToText(prepareExportBlocks(blocks))], { type: 'text/plain;charset=utf-8' });
  await downloadOrShare(blob, filename, { mime: 'text/plain;charset=utf-8', toastMsg: `已產生文字檔：${filename}` });
}

/* ---------- Word ---------- */
export async function buildDocx(blocks, { name = '', narrow = false } = {}) {
  if (!window.docx) await loadScript('vendor/docx.iife.js');
  const D = window.docx;
  if (!D) { SCRIPT_LOADS.delete('vendor/docx.iife.js'); throw new Error('Word 匯出元件沒有載好，請重新整理頁面後再試'); }
  const s = settings.get();
  blocks = prepareExportBlocks(blocks);
  const CH = 240; // 12pt 一個中文字＝240 twips
  const font = (east, kind = 'body') => docxRFonts(east, { kind });
  const hex = c => (c || '#000000').replace('#', '').slice(0, 6).toUpperCase();
  const runs = (b, extra = {}) => b.runs.map(r => new D.TextRun({
    text: r.t, color: hex(r.color), italics: !!r.italic, bold: !!r.bold || !!extra.bold, underline: r.u ? {} : undefined,
    font: font(extra.font || s.fontBody, extra.kind || 'body'), size: extra.size || 24,
    shading: r.bgDocx ? { type: D.ShadingType.CLEAR, color: 'auto', fill: r.bgDocx } : undefined,
  }));
  const TEXT_START = { 1: 2.3, 2: 3, 3: 4, 4: 5, 5: 6 };
  const LABEL_W = { 1: 2.3, 2: 2, 3: 2, 4: 2, 5: 2 };
  const isEn = blocks.some(b => b.k === 'point' && /\./.test(b.label));
  const spacing = { line: 330, before: 0, after: 0 };
  const page = s.paper === 'Letter' ? { width: 12240, height: 15840 } : { width: 11906, height: 16838 };
  const paras = [];
  for (const b of suppliedBlocks(blocks)) {
    const lv = b.level || 0;
    switch (b.k) {
      case 'doctitle': paras.push(new D.Paragraph({ alignment: D.AlignmentType.CENTER, spacing: { after: 160 }, children: runs(b, { font: s.fontTitle, size: 36 }) })); break;   // 0.48.4：和總題同字型、大小
      case 'subject': paras.push(new D.Paragraph({ alignment: D.AlignmentType.CENTER, spacing: { after: 160 }, children: runs(b, { font: s.fontTitle, size: 36 }) })); break;
      case 'msgno': paras.push(new D.Paragraph({ alignment: D.AlignmentType.CENTER, children: runs(b, { font: s.fontTitle, size: 31 }) })); break;
      case 'msgtitle': paras.push(new D.Paragraph({ alignment: D.AlignmentType.CENTER, spacing: { after: 160 }, children: runs(b, { font: s.fontTitle, size: 31, bold: isEn }) })); break;
      case 'reading': paras.push(new D.Paragraph({ indent: { left: 2 * CH }, spacing: { after: 160 }, children: runs(b, { size: 22 }) })); break;
      case 'point': {
        const kai = lv === 1;
        const lay = isEn
          ? { left: (lv - 1) * 1.5 + 2 + Math.max(2, 0), hanging: 2 }
          : pointLabelIndent(lv, b.label);
        const hang = isEn ? 2 : lay.hanging;
        const left = isEn ? (lv - 1) * 1.5 + 2 : lay.left;
        const kind = kai ? 'kai' : (lv === 3 || lv === 4 ? 'tnr' : 'body');
        const face = kai ? s.fontTitle : s.fontBody;
        const lab = new D.TextRun({ text: b.label + pointLabelGap(b.label), font: font(face, kind), size: 24, bold: kai });
        paras.push(new D.Paragraph({
          alignment: D.AlignmentType.JUSTIFIED, spacing: { ...spacing, before: kai ? 100 : 0 },
          indent: { left: Math.round(left * CH), hanging: Math.round(hang * CH) },
          keepLines: true, keepNext: true,
          children: [lab, ...runs(b, { bold: isEn && kai, font: face, kind })],
        }));
        break;
      }
      case 'verses': {
        const ts = TEXT_START[lv] || 2;
        // 一行一節；補字（斜體）要保留，所以逐 run 切行
        const lines = [[]];
        for (const r of b.runs) r.t.split('\n').forEach((part, k) => { if (k) lines.push([]); if (part) lines[lines.length - 1].push({ ...r, t: part }); });
        for (const line of lines) {
          // 0.48.5：第二行以後對齊本文第一個字（懸掛縮排）；標籤與本文之間改用 Tab 停在本文位置
          const joined = line.map(r => r.t).join('');
          const sp = verseLineSplit(joined);
          let hang = 0, kids = line;
          if (sp && line.length && line[0].t.startsWith(sp.label)) {
            hang = Math.round((labelEm(sp.label) + 1) * 0.875 * CH);   // 10.5pt ≈ 0.875 個 12pt 字寬
            kids = [{ ...line[0], t: sp.label + '\t' + line[0].t.slice(sp.label.length).replace(/^[\s\u3000]+/, '') }, ...line.slice(1)];
          }
          const left = Math.round(ts * CH);
          paras.push(new D.Paragraph({
            indent: hang ? { left: left + hang, hanging: hang } : { left }, spacing,
            tabStops: hang ? [{ type: D.TabStopType.LEFT, position: left + hang }] : undefined,
            children: kids.map(r => new D.TextRun({ text: r.t, italics: !!r.italic, color: hex(s.colors.verse), font: font(s.fontBody), size: 21 })),
          }));
        }
        break;
      }
      case 'table': {
        const border = { style: D.BorderStyle.SINGLE, size: 4, color: '999999' };
        const borders = { top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border };
        const pct = b.cols === 3 ? [25, 50, 25] : Array(b.cols).fill(100 / b.cols);
        const cell = (rs, head, j) => new D.TableCell({
          width: { size: pct[j], type: D.WidthType.PERCENTAGE },
          shading: head ? { type: D.ShadingType.CLEAR, color: 'auto', fill: 'EDEDED' } : undefined,
          margins: { top: 40, bottom: 40, left: 80, right: 80 },
          children: [new D.Paragraph({ children: runs({ runs: rs.length ? rs : [{ t: '' }] }, { bold: head, size: 22 }) })],
        });
        const rows = [];
        if (b.head) rows.push(new D.TableRow({ tableHeader: true, children: b.head.map((t, j) => cell([{ t }], true, j)) }));
        for (const r of b.rows) rows.push(new D.TableRow({ children: r.map((c, j) => cell(c, false, j)) }));
        const tw = (narrow ? page.width - 1440 : page.width - 3080);
        paras.push(new D.Table({ width: { size: 100, type: D.WidthType.PERCENTAGE }, columnWidths: pct.map(x => Math.round(tw * x / 100)), borders, rows }));
        paras.push(new D.Paragraph({ spacing, children: [] }));
        break;
      }
      case 'image': {
        // 照片：寬度貼齊版心（窄邊界較寬），高度依比例，最高不超過約 2/3 頁
        const maxW = narrow ? 680 : 580, maxH = 620;
        const k = Math.min(maxW / b.w, maxH / b.h);
        paras.push(new D.Paragraph({ alignment: D.AlignmentType.CENTER, spacing: { before: 160, after: 40 }, keepNext: true,
          children: [new D.ImageRun({ type: 'jpg', data: b.bytes, transformation: { width: Math.round(b.w * k), height: Math.round(b.h * k) } })] }));
        paras.push(new D.Paragraph({ alignment: D.AlignmentType.CENTER, spacing: { after: 160 }, children: runs(b, { size: 20 }) }));
        break;
      }
      case 'heading': paras.push(new D.Paragraph({ spacing: { before: 160, after: 80 }, indent: { left: Math.round((TEXT_START[lv] || 0) * CH) }, children: runs(b, { bold: true }) })); break;
      default: {
        const ts = lv ? TEXT_START[lv] : 0;
        paras.push(new D.Paragraph({
          alignment: D.AlignmentType.JUSTIFIED, spacing: { ...spacing, before: 60, after: 60 },
          indent: { left: Math.round(ts * CH), firstLine: b.k === 'p' || b.k === 'speaker' ? 2 * CH : 0 },
          children: runs(b),
        }));
      }
    }
  }
  const margin = narrow ? { top: 720, bottom: 720, left: 720, right: 720 } : { top: 1134, bottom: 1134, left: 1554, right: 1526 };
  const doc = new D.Document({
    creator: '主恢復信息逐字稿與會議記錄生成器', title: name,
    styles: { default: { document: { run: { font: font(s.fontBody), size: 24 } } } },
    sections: [{ properties: { page: { size: page, margin } }, children: paras }],
  });
  return D.Packer.toBlob(doc);
}
export async function exportDocx(blocks, name, opts = {}) {
  try {
    const filename = safe(name) + '.docx';
    const blob = await buildDocx(blocks, { name, ...opts });
    await downloadOrShare(blob, filename, { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', toastMsg: `已產生 Word：${filename}` });
    return true;
  } catch (e) { toast('Word 匯出失敗：' + e.message, 'err'); return false; }
}

/* ---------- 列印／PDF：同一套排版，開啟系統列印視窗；PDF 請在視窗裏選「儲存為 PDF」 ---------- */
export const PDF_PRINT_HINT = '請在列印視窗選擇「儲存為 PDF」。iPhone 請用分享再存到「檔案」；Android 請選「下載 PDF」。';
export const PRINT_HINT = '即將開啟列印預覽（連接印表機時使用）';

function quoteFam(name) {
  const n = String(name || '').replace(/["']/g, '').trim();
  return n ? `"${n}"` : '';
}

/** 列印／另存 PDF 時的建議檔名（不含副檔名，也不加「信息重點標註」等後綴）。 */
export function printDocumentTitle(name) {
  return safe(name);
}

/** 紙張、邊界，以及列印專用的系統中文字型（內文新細明體、標題標楷體）。 */
export function buildPrintPageStyle({ paper = 'A4', narrow = false, fontBody = '新細明體', fontTitle = '標楷體' } = {}) {
  const size = paper === 'Letter' ? 'letter' : 'A4';
  const margin = narrow ? '12.7mm' : '20mm 27mm 20mm 27mm';
  const body = quoteFam(fontBody) || '"新細明體"';
  const title = quoteFam(fontTitle) || '"標楷體"';
  const serif = '"新細明體", "PMingLiU", "MingLiU", "Noto Serif TC", "Noto Serif CJK TC", "Source Han Serif TC", "Songti TC", serif';
  const kai = '"標楷體", "DFKai-SB", "BiauKai", "Kaiti TC", "STKaiti", ' + serif;
  return `@page { size: ${size}; margin: ${margin}; }
#print-root .doc { font-family: ${body}, ${serif}; }
#print-root .d-subject, #print-root .d-msgno, #print-root .d-msgtitle, #print-root .d-pt.l1 {
  font-family: ${title}, ${kai};
}`;
}

export function openPrintView(blocks, name, { narrow = false, hint = PRINT_HINT } = {}) {
  const s = settings.get();
  let root = document.getElementById('print-root');
  if (!root) { root = document.createElement('div'); root.id = 'print-root'; document.body.appendChild(root); }
  root.innerHTML = `<div class="doc ${narrow ? 'narrow' : ''}">${blocksToHtml(prepareExportBlocks(blocks))}</div>`;
  let st = document.getElementById('print-page');
  if (!st) { st = document.createElement('style'); st.id = 'print-page'; document.head.appendChild(st); }
  st.textContent = buildPrintPageStyle({
    paper: s.paper, narrow: !!narrow, fontBody: s.fontBody, fontTitle: s.fontTitle,
  });
  const old = document.title;
  document.title = printDocumentTitle(name);
  document.body.classList.add('printing');
  const done = () => { document.body.classList.remove('printing'); document.title = old; removeEventListener('afterprint', done); };
  addEventListener('afterprint', done);
  if (hint) toast(hint);
  return new Promise(res => setTimeout(() => { window.print(); setTimeout(done, 1500); res(); }, 60));
}

/** PDF：開啟列印視窗，請使用者選「儲存為 PDF」（用瀏覽器／裝置既有的中文字型，不另下載字型）。 */
export function exportPdf(blocks, name, opts = {}) {
  return openPrintView(blocks, name, { narrow: !!opts.narrow, hint: PDF_PRINT_HINT });
}

/** 列印：同一套排版，提示改為連接印表機。 */
export function exportPrint(blocks, name, { narrow = false } = {}) {
  return openPrintView(blocks, name, { narrow, hint: PRINT_HINT });
}

/* ---------- 複製（純文字＋含顏色的 HTML，貼到 Word 會保留顏色） ---------- */
export async function copyBlocks(blocks) {
  const ready = prepareExportBlocks(blocks);
  const text = blocksToText(ready);
  const html = `<div style="font-family:'${settings.get().fontBody}',serif">${blocksToHtml(ready)}</div>`;
  try {
    if (window.ClipboardItem) {
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([text], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' }) })]);
    } else await navigator.clipboard.writeText(text);
    toast('已複製（貼到 Word 會保留顏色）');
  } catch {
    try { await navigator.clipboard.writeText(text); toast('已複製純文字'); }
    catch { toast('無法複製：瀏覽器不允許', 'err'); }
  }
}

/* ---------- 分享：手機會跳出分享選單（LINE、郵件…），可帶 Word 檔 ---------- */
export async function shareBlocks(blocks, name, opts = {}) {
  blocks = prepareExportBlocks(blocks);
  const text = blocksToText(blocks);
  const busy = opts.busy; // 按鈕的執行中控制：產生檔案時顯示執行中，跳出系統分享選單後就還原（換使用者操作）
  try {
    if (navigator.canShare) {
      busy && busy.label('正在產生 Word…');
      const blob = await buildDocx(blocks, { name, ...opts });
      const file = new File([blob], safe(name) + '.docx', { type: blob.type });
      if (navigator.canShare({ files: [file] })) { busy && busy.release(); await navigator.share({ title: name, files: [file] }); return; }
    }
    if (navigator.share) { busy && busy.release(); await navigator.share({ title: name, text: text.slice(0, 60000) }); return; }
    busy && busy.label('正在複製…');
    await copyBlocks(blocks);
  } catch (e) { if (e.name !== 'AbortError') toast('分享失敗：' + e.message, 'err'); }
}

/** 一排匯出按鈕：依屬性分成「下載檔案／傳遞／發佈」三組，全站共用同一套顏色與擺放。
 *  opts.compact 時收成「匯出 ▾」選單（第 2、3 步用）；第 5 步仍用完整按鈕列。 */
function exportActions(getBlocks, getName, opts = {}) {
  const L = EXPORT_ACTION_LABELS;
  const share = canSystemShare(typeof navigator !== 'undefined' ? navigator : null); // 0.30.36：沒有系統分享選單就不放「分享」（以前會變成第二個「複製」）
  return [
    [L[0], '正在產生文字檔…', () => exportTxt(getBlocks(), getName())],
    [L[1], '正在產生 Word…', () => exportDocx(getBlocks(), getName(), opts)],
    [L[2], '正在準備 PDF…', () => exportPdf(getBlocks(), getName(), opts)],
    [L[3], '正在準備列印…', () => exportPrint(getBlocks(), getName(), opts)],
    [L[4], '正在複製…', () => copyBlocks(getBlocks())],
    share ? [L[5], '正在準備分享…', ctl => shareBlocks(getBlocks(), getName(), { ...opts, busy: ctl })] : null,
    [L[6], '正在確認登入與內容…', ctl => publishBlocks(getBlocks(), getName(), { ...opts, busy: ctl })],
  ].filter(Boolean);
}
function runExport(btn, label, doing, fn, getBlocks) {
  const bl = getBlocks();
  if (!bl || !bl.length) return toast('目前沒有內容可以匯出', 'err');
  return withBusy(btn, doing, fn, { err: `${label}失敗：` });
}
export function exportBar(getBlocks, getName, opts = {}) {
  const items = exportActions(getBlocks, getName, opts);
  if (opts.compact) {
    const box = document.createElement('div'); box.className = 'xmenu';
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'btn xmenu-btn'; btn.textContent = opts.compactLabel || '匯出 ▾';
    const list = document.createElement('div'); list.className = 'xmenu-list';
    const close = () => { box.classList.remove('open'); document.removeEventListener('click', onDoc); };
    const onDoc = ev => { if (!box.contains(ev.target)) close(); };
    btn.onclick = ev => {
      ev.stopPropagation();
      const open = !box.classList.contains('open');
      document.querySelectorAll('.xmenu.open').forEach(x => x.classList.remove('open'));
      if (open) { box.classList.add('open'); setTimeout(() => document.addEventListener('click', onDoc), 0); }
      else close();
    };
    for (const [label, doing, fn] of items) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
      b.onclick = ev => { ev.stopPropagation(); close(); return runExport(b, label, doing, fn, getBlocks); };
      list.appendChild(b);
    }
    box.append(btn, list);
    return box;
  }
  const bar = document.createElement('div'); bar.className = 'xbar';
  const groups = [
    ['xgrp xgrp-file', 'xbtn xbtn-file', items.filter(it => EXPORT_ACTION_LABELS.indexOf(it[0]) < 4)],
    ['xgrp xgrp-send', 'xbtn xbtn-send', items.filter(it => [4, 5].includes(EXPORT_ACTION_LABELS.indexOf(it[0])))],
    ['xgrp xgrp-pub', 'xbtn xbtn-pub', items.filter(it => EXPORT_ACTION_LABELS.indexOf(it[0]) >= 6)],
  ];
  for (const [gcls, bcls, grpItems] of groups) {
    const grp = document.createElement('div'); grp.className = gcls;
    for (const [label, doing, fn] of grpItems) {
      const b = document.createElement('button'); b.type = 'button'; b.className = bcls; b.textContent = label;
      if (opts.emphasizeFiles && (label === 'Word' || label === 'PDF')) b.classList.add('xbtn-lead');
      b.onclick = () => runExport(b, label, doing, fn, getBlocks);
      grp.appendChild(b);
    }
    if (!grpItems.length) continue;
    const group = document.createElement('div'); group.className = 'xgroup';
    const heading = document.createElement('span'); heading.className = 'xgroup-label';
    heading.textContent = gcls.includes('file') ? '匯出' : gcls.includes('send') ? '分享' : '發佈';
    group.append(heading, grp); bar.appendChild(group);
  }
  if (opts.pubStatus) {
    const note = document.createElement('span');
    note.className = 'pub-status';
    note.textContent = opts.pubStatus;
    bar.appendChild(note);
    if (typeof opts.onAccess === 'function') {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn sm access-jump';
      b.textContent = opts.accessLabel || '切換權限／協作';
      b.onclick = ev => { ev.preventDefault(); opts.onAccess(); };
      bar.appendChild(b);
    }
  }
  return bar;
}
