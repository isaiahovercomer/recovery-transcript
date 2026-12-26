import { readAppSource, readAdminSource } from './helpers/app-source.mjs';
import { FRONT, API } from './_version.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { pdfFilename } from '../../js/pdf-export.js';
import { safeFileStem } from '../../js/filenames.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const read = rel => rel === 'js/app.js' ? readAppSource() : rel === 'js/admin.js' ? readAdminSource() : readFileSync(join(root, rel), 'utf8');

function loadPrintHelpers() {
  const src = read('js/export.js');
  const start = src.indexOf('function quoteFam');
  const end = src.indexOf('export function openPrintView');
  assert.ok(start > 0 && end > start, '找不到列印樣式函式');
  const chunk = src.slice(start, end)
    .replace(/export function /g, 'function ');
  const safe = s => safeFileStem(s, '未命名', 80);
  return new Function('safe', `${chunk}\nreturn { printDocumentTitle, buildPrintPageStyle };`)(safe);
}

test('PDF 改版後版本號五處一致（目前前台 0.34.0、Worker 1.26.0）', () => {
  assert.ok(read('version.json').includes(FRONT));
  assert.ok(read('js/version.js').includes(`VERSION = '${FRONT}'`));
  assert.ok(read('sw.js').includes(`const VERSION = '${FRONT}'`));
  assert.ok(read('index.html').includes('v' + FRONT));
  assert.ok(read('page.html').includes('v' + FRONT));
  assert.equal(read('js/version.js').includes('0.30.35'), false);
  assert.equal(read('sw.js').includes('0.30.35'), false);
  assert.ok(read('worker/src/index.js').includes(`VERSION = '${API}'`));
});

test('已移除 pdf-lib、fontkit、pdf-text 與 Noto 下載路徑', () => {
  assert.equal(existsSync(join(root, 'js/pdf-text.js')), false);
  assert.equal(existsSync(join(root, 'vendor/pdf-lib')), false);
  const fixtures = existsSync(join(root, 'worker/test/fixtures'))
    ? readdirSync(join(root, 'worker/test/fixtures')).join('\n')
    : '';
  assert.equal(fixtures.includes('NotoSerifTC'), false);

  const exp = read('js/export.js');
  const pdfx = read('js/pdf-export.js');
  // sw.js 只在「清掉舊快取」的那一行（LEGACY_PDF_ASSETS）提到舊的 PDF 元件與字型，其餘不得再下載
  const sw = read('sw.js').split('\n').filter(l => !l.startsWith('const LEGACY_PDF_ASSETS =')).join('\n');
  const files = sw.match(/const FILES = \[([\s\S]*?)\];/)?.[1] || sw;
  for (const src of [exp, pdfx, sw, read('js/app.js'), read('index.html'), read('page.html')]) {
    assert.equal(src.includes('pdf-lib'), false);
    assert.equal(src.includes('fontkit'), false);
    assert.equal(src.includes('NotoSerifTC'), false);
    assert.equal(/jsdelivr\.net/.test(src) && /Noto/.test(src), false);
  }
  assert.equal(exp.includes('createPdfBlob'), false);
  assert.equal(pdfx.includes('createPdfBlob'), false);
  assert.equal(pdfx.includes('pdf-text'), false);
  assert.equal(files.includes('js/pdf-text.js'), false);
  assert.equal(sw.includes('vendor/pdf-lib'), false);
});

test('啟動時會清掉舊的 pdf-fonts-v1 快取，且不再保留它', () => {
  const sw = read('sw.js');
  assert.match(sw, /k === 'pdf-fonts-v1'/);
  assert.equal(sw.includes("k !== 'pdf-fonts-v1'"), false);
});

test('PDF 與列印仍是分開的按鈕，共用列印視圖，提示不同', () => {
  const exp = read('js/export.js');
  assert.match(exp, /export function exportPdf/);
  assert.match(exp, /export function exportPrint/);
  assert.match(exp, /openPrintView/);
  assert.match(exp, /window\.print/);
  assert.match(exp, /PDF_PRINT_HINT/);
  assert.match(exp, /PRINT_HINT/);
  assert.match(exp, /儲存為 PDF/);
  assert.match(exp, /存到「檔案」/);
  assert.match(exp, /下載 PDF/);
  assert.match(exp, /即將開啟列印預覽（連接印表機時使用）/);
  assert.match(exp, /hint: PDF_PRINT_HINT/);
  assert.match(exp, /hint: PRINT_HINT/);
  const app = read('js/app.js') + read('js/help-content.js');   // 0.50.0：說明內容搬到 help-content.js
  assert.match(app, /儲存為 PDF/);
  assert.equal(app.includes('PDF 附圖'), false);
  assert.equal(app.includes('16MB'), false);
  assert.equal(app.includes('直接下載 .pdf'), false);
});

test('列印前把 document.title 設成建議檔名，不含額外後綴，並在結束後還原', () => {
  const exp = read('js/export.js');
  assert.match(exp, /document\.title = printDocumentTitle\(name\)/);
  assert.match(exp, /document\.title = old/);
  assert.match(exp, /afterprint/);
  const { printDocumentTitle } = loadPrintHelpers();
  const transcript = '2026感恩節特會 第一篇信息逐字稿';
  const minutes = '秋季同工交通會議記錄';
  assert.equal(printDocumentTitle(transcript), transcript);
  assert.equal(printDocumentTitle(minutes), minutes);
  assert.equal(printDocumentTitle(transcript).includes('信息重點標註'), false);
  assert.equal(printDocumentTitle('').length > 0, true);
  assert.ok(pdfFilename(transcript).startsWith(transcript));
  assert.ok(pdfFilename(transcript).endsWith('.pdf'));
});

test('列印樣式：A4、邊界、系統中文字型、螢光底色保留', () => {
  const { buildPrintPageStyle } = loadPrintHelpers();
  const css = buildPrintPageStyle({ paper: 'A4', narrow: false, fontBody: '新細明體', fontTitle: '標楷體' });
  assert.match(css, /size:\s*A4/);
  assert.match(css, /margin:\s*20mm 27mm 20mm 27mm/);
  assert.match(css, /新細明體/);
  assert.match(css, /PMingLiU/);
  assert.match(css, /Noto Serif TC/);
  assert.match(css, /Songti TC/);
  assert.match(css, /標楷體/);
  assert.match(css, /DFKai-SB/);
  const letter = buildPrintPageStyle({ paper: 'Letter', narrow: true });
  assert.match(letter, /size:\s*letter/);
  assert.match(letter, /margin:\s*12\.7mm/);

  const appCss = read('css/app.css');
  assert.match(appCss, /print-color-adjust:\s*exact/);
  assert.match(appCss, /-webkit-print-color-adjust:\s*exact/);
  assert.match(appCss, /#print-root \.d-verses/);
  assert.doesNotMatch(appCss, /#c00000/i);   // 0.49.0：經文紅色只有設定值一種
  assert.match(appCss, /#print-root \.d-table/);
  assert.match(appCss, /#print-root \.d-fig/);
  assert.match(appCss, /新細明體/);
  assert.match(appCss, /標楷體/);
  assert.match(appCss, /@page/);
  // 正文不可設 break-inside:avoid，否則 Chrome 列印會長文重複出現在下一頁
  assert.match(appCss, /#print-root \.d-p, #print-root \.d-quote \{ break-inside: auto/);
  assert.equal(/#print-root \.d-p, #print-root \.d-quote \{[^}]*break-inside:\s*avoid/.test(appCss), false);
});

test('0.30.36：啟動時也清掉 MODELS 裏舊的思源宋體與 PDF 元件（其他模型保留）', () => {
  const sw = read('sw.js');
  const m = sw.match(/^const LEGACY_PDF_ASSETS = (\/.*\/);/m);
  assert.ok(m, '要有 LEGACY_PDF_ASSETS');
  const re = eval(m[1]);
  assert.equal(re.test('https://cdn.jsdelivr.net/gh/notofonts/noto-cjk@Serif2.003/Serif/SubsetOTF/TC/NotoSerifTC-Regular.otf'), true);
  assert.equal(re.test('https://rt.example/vendor/pdf-lib/pdf-lib.min.js'), true);
  assert.equal(re.test('https://rt.example/vendor/deepfilternet3/model.onnx'), false);
  assert.equal(re.test('https://rt.example/vendor/opencc.js'), false);
  assert.match(sw, /caches\.open\(MODELS\)\.then\(c => c\.keys\(\)[\s\S]*LEGACY_PDF_ASSETS\.test\(r\.url\)[\s\S]*c\.delete\(r\)/);
});
