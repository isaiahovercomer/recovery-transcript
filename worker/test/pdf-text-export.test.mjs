import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { layoutDocument, pdfFilename, EXPORT_ACTION_LABELS } from '../../js/pdf-export.js';
import {
  buildTextPdfBytes, parseCssColor, parseFontCss, isAsciiText,
  PDF_FONT_CACHE, PDF_FONT_CDN, PDF_LIB_SCRIPTS,
} from '../../js/pdf-text.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const pdfLib = await import('../../vendor/pdf-lib/pdf-lib.esm.min.js');
const fontkit = require('../../vendor/pdf-lib/fontkit.umd.min.js');

const fontBytes = {
  regular: readFileSync(join(root, 'worker/test/fixtures/NotoSerifTC-Regular-subset.otf')),
  bold: readFileSync(join(root, 'worker/test/fixtures/NotoSerifTC-Bold-subset.otf')),
};

function asText(u8) { return new TextDecoder('latin1').decode(u8); }

const sampleBlocks = [
  { k: 'subject', runs: [{ t: '總題：神的經綸' }] },
  { k: 'point', level: 1, label: '壹', runs: [{ t: '神經綸的目標' }] },
  { k: 'verses', level: 1, runs: [{ t: '弗3:16　願祂照著祂榮耀的豐富', color: '#8B1E1E' }] },
  { k: 'p', runs: [{ t: '這是重點句。', color: '#1F3A68', bg: 'rgba(255, 214, 0, .38)' }] },
  { k: 'point', level: 3, label: '1', runs: [{ t: '我們需要在生命上長大' }] },
  { k: 'point', level: 4, label: 'a', runs: [{ t: '呼求主名' }] },
];

test('parseCssColor 能讀 hex 與 rgba 螢光底', () => {
  const hex = parseCssColor('#8B1E1E');
  assert.ok(Math.abs(hex.r * 255 - 0x8b) < 0.6);
  assert.equal(hex.a, 1);
  const hl = parseCssColor('rgba(255, 214, 0, .38)');
  assert.equal(hl.r, 1);
  assert.ok(Math.abs(hl.g * 255 - 214) < 0.6);
  assert.ok(Math.abs(hl.a - 0.38) < 0.001);
  assert.equal(parseCssColor(''), null);
});

test('parseFontCss 與 isAsciiText', () => {
  const b = parseFontCss('bold 15.7px "標楷體", "Noto Serif TC", serif');
  assert.equal(b.bold, true);
  assert.equal(b.size, 15.7);
  assert.equal(b.kind, 'kai');
  const tnr = parseFontCss('12px "Times New Roman", Times, serif');
  assert.equal(tnr.kind, 'tnr');
  assert.equal(isAsciiText('1a'), true);
  assert.equal(isAsciiText('壹'), false);
});

test('文字 PDF 有合法檔頭、內嵌子集字型、沒有整頁 JPEG，且含中文對照表', async () => {
  const bytes = await buildTextPdfBytes(sampleBlocks, {
    pdfLib, fontkit, fontBytes, paper: 'A4', title: '神的經綸',
  });
  assert.ok(bytes instanceof Uint8Array);
  const t = asText(bytes);
  assert.ok(t.startsWith('%PDF-'), t.slice(0, 16));
  assert.match(t, /%%EOF\s*$/);
  assert.match(t, /\/Type \/Catalog/);
  assert.match(t, /\/Count 1/);
  assert.equal(t.includes('/DCTDecode'), false, '純文字稿不應整頁點陣化');
  assert.match(t, /\/ToUnicode/);
  assert.match(t, /\/Subtype \/Type0|\/Subtype\/Type0/);
  // 神 U+795E、經 U+7D93 應出現在 ToUnicode
  assert.match(t, /795E/i);
  assert.match(t, /7D93/i);
  assert.ok(bytes.length > 1000);
  assert.ok(bytes.length < 200 * 1024, `子集後應遠小於點陣頁，實際 ${bytes.length}`);
});

test('長文多分頁，頁碼 Count 正確', async () => {
  const paras = [];
  for (let i = 0; i < 80; i++) {
    paras.push({ k: 'p', runs: [{ t: '這是用來測試分頁的逐字稿段落，內容足夠長，讓版面往下排，直到超過一頁的高度。' + i }] });
  }
  const bytes = await buildTextPdfBytes(paras, {
    pdfLib, fontkit, fontBytes, paper: 'A4', narrow: true, title: '試驗',
  });
  const t = asText(bytes);
  const laid = layoutDocument(paras, { paper: 'A4', narrow: true });
  assert.ok(laid.pages.length >= 2);
  assert.match(t, new RegExp(`/Count ${laid.pages.length}`));
  assert.equal((t.match(/\/Type \/Page\b/g) || []).length, laid.pages.length);
});

test('檔名規則不變：只有名稱.pdf，沒有額外後綴；PDF 與列印仍分開', () => {
  assert.equal(pdfFilename('2026感恩節特會 第一篇信息逐字稿'), '2026感恩節特會 第一篇信息逐字稿.pdf');
  assert.equal(pdfFilename('秋季同工交通會議記錄'), '秋季同工交通會議記錄.pdf');
  assert.equal(pdfFilename('測試').includes('信息重點標註'), false);
  assert.deepEqual(EXPORT_ACTION_LABELS, ['TXT', 'Word', 'PDF', '列印', '複製', '分享', '發佈為網頁']);
});

test('pdf-lib 與思源宋體不預載：開頁與 SW 外殼都不帶大型字型', () => {
  const idx = readFileSync(join(root, 'index.html'), 'utf8');
  assert.equal(/pdf-lib/.test(idx), false);
  assert.equal(/NotoSerifTC/.test(idx), false);
  const sw = readFileSync(join(root, 'sw.js'), 'utf8');
  const files = sw.slice(sw.indexOf('const FILES'), sw.indexOf('self.addEventListener'));
  assert.match(files, /js\/pdf-text\.js/);
  assert.equal(files.includes('pdf-lib'), false);
  assert.equal(files.includes('NotoSerifTC'), false);
  assert.match(sw, /pdf-fonts-v1/);
  assert.match(sw, /vendor\/pdf-lib/);
  assert.match(sw, /NotoSerifTC/);
  assert.equal(PDF_FONT_CACHE, 'pdf-fonts-v1');
  assert.match(PDF_FONT_CDN.regular, /NotoSerifTC-Regular\.otf/);
  assert.match(PDF_FONT_CDN.bold, /NotoSerifTC-Bold\.otf/);
  assert.ok(existsSync(join(root, PDF_LIB_SCRIPTS[0])));
  assert.ok(existsSync(join(root, PDF_LIB_SCRIPTS[1])));
});
