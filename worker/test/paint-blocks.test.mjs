import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { blocksToHtml, paintBlocks } from '../../js/doc.js';
import { layoutDocument, approximateMeasure } from '../../js/pdf-export.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

const originalBlocks = [
  { k: 'subject', runs: [{ t: '總題：神聖的經綸' }] },
  { k: 'point', level: 1, label: '壹', runs: [{ t: '神經綸的目標' }] },
  { k: 'p', runs: [{ t: '這是原稿的一段話。', color: '#1F3A68' }] },
];
const translationBlocks = [
  { k: 'subject', runs: [{ t: '總題：神聖的經綸' }] },
  { k: 'point', level: 1, label: '壹', runs: [{ t: '神經綸的目標' }] },
  { k: 'p', runs: [{ t: 'This is the translated paragraph.', color: '#1F3A68' }] },
];

function el() { return { innerHTML: '舊內容' }; }

test('paintBlocks 把區塊畫進節點，空內容用備用 HTML', () => {
  const box = el();
  paintBlocks(box, originalBlocks);
  assert.match(box.innerHTML, /神聖的經綸/);
  assert.match(box.innerHTML, /這是原稿的一段話/);
  assert.equal(box.innerHTML, blocksToHtml(originalBlocks));

  const empty = el();
  paintBlocks(empty, [], '<p class="hint">（預覽）</p>');
  assert.equal(empty.innerHTML, '<p class="hint">（預覽）</p>');

  const noop = { innerHTML: 'keep' };
  paintBlocks(null, originalBlocks);
  assert.equal(noop.innerHTML, 'keep');
});

test('步驟 4 切換原稿／翻譯稿會更新合併預覽，且兩者都可排成 PDF 頁面', () => {
  const preview = el();
  paintBlocks(preview, originalBlocks);
  assert.match(preview.innerHTML, /這是原稿的一段話/);
  assert.equal(preview.innerHTML.includes('translated'), false);

  paintBlocks(preview, translationBlocks);
  assert.match(preview.innerHTML, /This is the translated paragraph/);
  assert.equal(preview.innerHTML.includes('這是原稿的一段話'), false);

  for (const blocks of [originalBlocks, translationBlocks]) {
    const doc = layoutDocument(blocks, { paper: 'A4', measure: approximateMeasure });
    assert.ok(doc.pages.length >= 1);
    assert.ok(doc.pages[0].some(it => it.type === 'line'));
  }
});

test('app.js 已匯入並使用 paintBlocks，合併／標註不再直接寫 innerHTML = blocksToHtml', () => {
  const src = readFileSync(join(root, 'js/app.js'), 'utf8');
  assert.match(src, /import \{[^}]*\bpaintBlocks\b[^}]*\} from '\.\/doc\.js'/);
  assert.equal((src.match(/await paintBlocks\(/g) || []).length >= 5, true);
  const direct = [];
  for (const line of src.split('\n')) {
    if (/innerHTML\s*=\s*blocksToHtml\s*\(/.test(line)) direct.push(line.trim());
  }
  assert.deepEqual(direct, [], '還有直接寫 innerHTML = blocksToHtml 的路徑：' + direct.join(' | '));
});

test('ensureDiffLib 已在 app.js 定義，會載入差異對照庫', () => {
  const src = readFileSync(join(root, 'js/app.js'), 'utf8');
  assert.match(src, /function ensureDiffLib\s*\(/);
  assert.match(src, /vendor\/diff-match-patch\.js/);
});
