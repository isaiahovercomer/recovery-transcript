import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  EXPORT_ACTION_LABELS, pdfFilename, wrapStyledRuns, approximateMeasure,
  layoutDocument, buildPdfFromJpegPages, fontCss, pdfRenderParams, resolvePdfMode,
  PDF_TARGET_BYTES, PDF_MIN_DPI, PDF_MAX_DPI, PDF_MIN_QUALITY, PDF_MAX_QUALITY,
  PDF_LITE_MIN_DPI, PDF_LITE_MAX_DPI, PDF_LITE_MIN_QUALITY, PDF_LITE_MAX_QUALITY, PDF_LITE_PAGE_HINT,
} from '../../js/pdf-export.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

// 1×1 白 JPEG，供組檔測試
const MINI_JPEG = Uint8Array.from(atob(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAn/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAGcD//Z'
), c => c.charCodeAt(0));

function asText(u8) { return new TextDecoder('latin1').decode(u8); }

test('匯出按鈕拆成 PDF 與列印，沒有舊的「列印或另存 PDF」', () => {
  assert.deepEqual(EXPORT_ACTION_LABELS, ['TXT', 'Word', 'PDF', '列印', '複製全文', '分享', '發佈為網頁']);
  const files = ['js/export.js', 'js/app.js', 'js/help-content.js', 'js/public.js'];
  for (const rel of files) {
    const src = readFileSync(join(root, rel), 'utf8');
    assert.equal(src.includes('列印或另存 PDF'), false, `${rel} 仍有舊文案`);
  }
  const exp = readFileSync(join(root, 'js/export.js'), 'utf8');
  assert.match(exp, /EXPORT_ACTION_LABELS/);
  assert.match(exp, /exportPrint/);
  assert.match(exp, /popMenu\('更多 ▾'/); // 0.49.0：Word、PDF 直接按，其餘收在「更多」；沒有系統分享時那一顆不出現
  const pub = readFileSync(join(root, 'js/public.js'), 'utf8');
  assert.match(pub, /['"]PDF['"]/);
  assert.match(pub, /['"]列印['"]/);
  assert.match(readFileSync(join(root, 'js/app.js'), 'utf8') + readFileSync(join(root, 'js/help-content.js'), 'utf8'), /儲存為 PDF/);   // 0.50.0：說明內容搬到 help-content.js
  assert.match(readFileSync(join(root, 'js/export.js'), 'utf8'), /儲存為 PDF/);
});

test('檔名以 .pdf 結尾', () => {
  assert.ok(pdfFilename('神的經綸').endsWith('.pdf'));
  assert.equal(pdfFilename('a/b:c').endsWith('.pdf'), true);
  assert.ok(!pdfFilename('測試').includes('/'));
});

test('中英文折行：超過寬度會換行，拉丁字盡量不從單字中間切開', () => {
  const font = fontCss(12);
  const lines = wrapStyledRuns(
    [{ t: '神的經綸與神聖的分賜是這篇信息的中心', font }],
    { firstWidth: 48, laterWidth: 48, measure: approximateMeasure },
  );
  assert.ok(lines.length >= 2);
  const joined = lines.map(l => l.map(p => p.t).join('')).join('');
  assert.equal(joined, '神的經綸與神聖的分賜是這篇信息的中心');

  const en = wrapStyledRuns(
    [{ t: 'The divine economy and the divine dispensing', font }],
    { firstWidth: 80, laterWidth: 80, measure: approximateMeasure },
  );
  assert.ok(en.length >= 2);
  const words = en.map(l => l.map(p => p.t).join('').trim());
  for (const w of words) {
    if (!w) continue;
    // 不應在 economy / dispensing 這種單字中間硬切出單一字母行
    assert.equal(/^[a-z]$/i.test(w), false, `不應切開單字：${w}`);
  }
});

test('長文會分成多頁，短文只有一頁', () => {
  const short = [
    { k: 'subject', runs: [{ t: '總題：神的經綸' }] },
    { k: 'point', level: 1, label: '壹', runs: [{ t: '神經綸的目標' }] },
    { k: 'p', runs: [{ t: '這是一段逐字稿。', color: '#1F3A68' }] },
  ];
  const one = layoutDocument(short, { paper: 'A4', measure: approximateMeasure });
  assert.equal(one.pages.length, 1);
  assert.ok(one.pages[0].some(it => it.type === 'line'));

  const paras = [];
  for (let i = 0; i < 80; i++) {
    paras.push({ k: 'p', runs: [{ t: '這是用來測試分頁的逐字稿段落，內容足夠長，讓版面往下排，直到超過一頁的高度。' + i, color: '#1F3A68' }] });
  }
  const many = layoutDocument(paras, { paper: 'A4', narrow: true, measure: approximateMeasure });
  assert.ok(many.pages.length >= 2, `應超過 1 頁，實際 ${many.pages.length}`);
  const lastY = many.pages[0].reduce((m, it) => Math.max(m, (it.y || 0) + (it.h || 0)), 0);
  assert.ok(lastY <= many.contentH + 1, '第一頁內容不可超出版心');
});

test('buildPdfFromJpegPages 輸出合法 %PDF-1.4 檔頭與 %%EOF 檔尾，多頁 Count 正確', () => {
  const one = buildPdfFromJpegPages([MINI_JPEG], {
    pageWidthPt: 595.27, pageHeightPt: 841.89, imgWidth: 1, imgHeight: 1, title: '試驗',
  });
  const t1 = asText(one);
  assert.ok(t1.startsWith('%PDF-1.4'), t1.slice(0, 16));
  assert.match(t1, /%%EOF\s*$/);
  assert.match(t1, /\/Type \/Catalog/);
  assert.match(t1, /\/Count 1/);
  assert.match(t1, /\/Filter \/DCTDecode/);

  const three = buildPdfFromJpegPages([MINI_JPEG, MINI_JPEG, MINI_JPEG], {
    pageWidthPt: 612, pageHeightPt: 792, imgWidth: 1, imgHeight: 1, title: '三頁',
  });
  const t3 = asText(three);
  assert.ok(t3.startsWith('%PDF-1.4'));
  assert.match(t3, /%%EOF\s*$/);
  assert.match(t3, /\/Count 3/);
  assert.equal((t3.match(/\/Type \/Page /g) || []).length, 3);
  assert.ok(three.length > one.length);
});

test('綱要點（含經文紅、逐字稿藍、螢光底）會進入排版', () => {
  const laid = layoutDocument([
    { k: 'point', level: 1, label: '壹', runs: [{ t: '神的經綸' }] },
    { k: 'verses', level: 1, runs: [{ t: '弗3:16　願祂照著祂榮耀的豐富', color: '#8B1E1E' }] },
    { k: 'p', runs: [{ t: '這是重點句。', color: '#1F3A68', bg: 'rgba(255, 214, 0, .38)' }] },
  ], { measure: approximateMeasure });
  const parts = laid.pages[0].filter(it => it.type === 'line').flatMap(it => it.parts);
  assert.ok(parts.some(p => p.t.includes('壹') || p.t.includes('神的經綸')));
  assert.ok(parts.some(p => p.color === '#8B1E1E'));
  assert.ok(parts.some(p => p.bg && p.color === '#1F3A68'));
});

test('pdfRenderParams：全程維持 144–150 dpi、JPEG 0.80–0.82，字體清晰不糊', () => {
  const short = pdfRenderParams(3);
  const mid = pdfRenderParams(20);
  const long = pdfRenderParams(40);
  for (const p of [short, mid, long]) {
    assert.ok(p.dpi >= 144 && p.dpi <= 150, `dpi ${p.dpi}`);
    assert.ok(p.quality >= 0.80 && p.quality <= 0.82, `quality ${p.quality}`);
    assert.equal(p.scale, p.dpi / 72);
  }
  assert.ok(short.dpi >= mid.dpi);
  assert.ok(short.quality >= mid.quality);
  assert.equal(short.dpi, 150);
  assert.equal(short.quality, 0.82);
  assert.equal(mid.dpi, 144);
  assert.equal(mid.quality, 0.80);
});

test('pdfRenderParams：即使第一頁偏大，也不再降到模糊的下限之下', () => {
  const p = pdfRenderParams(20, { sampleBytes: 400 * 1024, sampleDpi: 150, sampleQuality: 0.82, targetBytes: PDF_TARGET_BYTES });
  assert.ok(p.dpi >= PDF_MIN_DPI && p.dpi <= PDF_MAX_DPI);
  assert.ok(p.quality >= PDF_MIN_QUALITY && p.quality <= PDF_MAX_QUALITY);
  assert.ok(p.dpi >= 144 && p.quality >= 0.80);
});

test('resolvePdfMode：未指定或未知值都走清晰預設', () => {
  assert.equal(resolvePdfMode(), 'sharp');
  assert.equal(resolvePdfMode('sharp'), 'sharp');
  assert.equal(resolvePdfMode('lite'), 'lite');
  assert.equal(resolvePdfMode('auto'), 'sharp');
  assert.equal(PDF_LITE_PAGE_HINT, 25);
});

test('pdfRenderParams lite：可降到約 108 dpi／0.68，好讓長合訂本靠近 3MB', () => {
  const short = pdfRenderParams(3, { mode: 'lite' });
  const long = pdfRenderParams(40, { mode: 'lite' });
  assert.equal(short.mode, 'lite');
  assert.ok(short.dpi <= PDF_LITE_MAX_DPI && short.dpi >= PDF_LITE_MIN_DPI);
  assert.ok(short.quality <= PDF_LITE_MAX_QUALITY && short.quality >= PDF_LITE_MIN_QUALITY);
  assert.equal(long.dpi, PDF_LITE_MIN_DPI);
  assert.equal(long.quality, PDF_LITE_MIN_QUALITY);
  const squeezed = pdfRenderParams(40, { mode: 'lite', sampleBytes: 400 * 1024, sampleDpi: 120, sampleQuality: 0.75, targetBytes: PDF_TARGET_BYTES });
  assert.ok(squeezed.dpi >= PDF_LITE_MIN_DPI && squeezed.dpi <= PDF_LITE_MAX_DPI);
  assert.ok(squeezed.quality >= PDF_LITE_MIN_QUALITY && squeezed.quality <= PDF_LITE_MAX_QUALITY);
});


test('中文折行會合併成較少片段，斷行與逐字切開相同', () => {
  const font = fontCss(12);
  const text = '主的恢復乃是恢復基督作我們的生命和一切，恢復召會作基督的身體，並恢復基督身體的一。我們需要在生命上長大。';
  const merged = wrapStyledRuns([{ t: text, font }], { firstWidth: 96, laterWidth: 96, measure: approximateMeasure });
  const chars = wrapStyledRuns(
    text.split('').map(ch => ({ t: ch, font })),
    { firstWidth: 96, laterWidth: 96, measure: approximateMeasure },
  );
  const linesOf = ls => ls.map(l => l.map(p => p.t).join(''));
  assert.deepEqual(linesOf(merged), linesOf(chars));
  assert.equal(linesOf(merged).join(''), text);
  const partCount = merged.reduce((n, l) => n + l.length, 0);
  assert.ok(partCount <= merged.length + 1, `應合併片段，實際 ${partCount} 片段／${merged.length} 行`);
});

test('replaceChildren 與 append 會略過 null，首頁不再預載差異庫，SW 不安裝時快取大型套件', () => {
  const ui = readFileSync(join(root, 'js/ui.js'), 'utf8');
  assert.match(ui, /replaceChildren/);
  assert.match(ui, /_okKid|_patchInsert/);
  const idx = readFileSync(join(root, 'index.html'), 'utf8');
  assert.equal(/<script[^>]+diff-match-patch/.test(idx), false);
  assert.equal(/<script[^>]+opencc/.test(idx), false);   // 0.30.20 起不擋開頁：由 js/text.js 的 loadOpenCC() 在首頁畫完後載
  assert.match(readFileSync(join(root, 'js/text.js'), 'utf8'), /vendor\/opencc\.js/);
  const sw = readFileSync(join(root, 'sw.js'), 'utf8');
  const files = sw.slice(sw.indexOf('const FILES'), sw.indexOf('self.addEventListener'));
  assert.equal(files.includes('docx.iife.js'), false);
  assert.equal(files.includes('opencc.js'), false);
  assert.equal(files.includes('vendor/ffmpeg/'), false);
  assert.match(sw, /caches\.open\(SHELL\)\.then\(c => c\.put/);
  assert.match(readFileSync(join(root, 'js/app.js'), 'utf8'), /ensureDiffLib/);
});

test('pdfRenderParams：第一頁樣本遠大於預算時會降到下限並結束，不會空轉', () => {
  const t0 = Date.now();
  const p = pdfRenderParams(12, { mode: 'sharp', sampleBytes: 552048, sampleDpi: 148, sampleQuality: 0.81 });
  assert.ok(Date.now() - t0 < 1000, '必須立刻結束');
  assert.equal(p.dpi, PDF_MIN_DPI);
  assert.equal(p.quality, PDF_MIN_QUALITY);
});
