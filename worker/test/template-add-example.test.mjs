// 範本頁「新增範例」：貼文字或上傳檔案，每份存成一份範例
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../../js/template-add-example.js', import.meta.url), 'utf8');
const page = readFileSync(new URL('../../js/templates-page.js', import.meta.url), 'utf8');

import * as mod from '../../js/template-example-logic.js';

test('範本頁的「定稿範例」卡片有「新增範例」按鈕，存完會重畫清單', () => {
  assert.match(page, /import \{ addExamples \} from '\.\/template-add-example\.js'/);
  assert.match(page, /'新增範例'/);
  assert.match(page, /addExamples\(tpl, \{ existing: exampleCount \}\)/);
  assert.match(page, /exampleCount = examples\.length/);
});

test('新增範例：貼文字與上傳檔案都送到 /templates/:id/examples（POST），支援 PDF、docx、txt', () => {
  assert.match(src, /'\/templates\/' \+ encodeURIComponent\(tpl\.id\) \+ '\/examples'/);
  assert.match(src, /method: 'POST'/);
  assert.match(src, /docxText/); assert.match(src, /textFromPdf/); assert.match(src, /\.\(txt\|md\)/);
  assert.match(src, /multiple: true/);
  assert.equal(mod.EXAMPLE_MAX_CHARS, 30000); assert.equal(mod.EXAMPLE_MAX_COUNT, 50);
});

test('prepareExamples：轉繁體、擋空白與太長、擋超過 50 份', () => {
  const { prepareExamples, EXAMPLE_MAX_CHARS, EXAMPLE_MAX_COUNT } = mod;
  let r = prepareExamples([{ title: ' 甲 ', text: '  內容  ' }, { title: '乙', text: '   ' }]);
  assert.equal(r.items.length, 1); assert.equal(r.items[0].title, '甲'); assert.equal(r.items[0].text, '內容');
  assert.equal(r.problems.length, 1); assert.match(r.problems[0], /乙.*沒有可讀的文字/);
  r = prepareExamples([{ title: '長', text: 'a'.repeat(EXAMPLE_MAX_CHARS + 1) }]);
  assert.equal(r.items.length, 0); assert.match(r.problems[0], /超過單份上限/);
  r = prepareExamples([{ title: 'a', text: 'x' }, { title: 'b', text: 'y' }], { existing: EXAMPLE_MAX_COUNT - 1 });
  assert.match(r.problems.join(), /最多 50 份/);
  r = prepareExamples([{ title: 'a', text: 'x' }], { existing: EXAMPLE_MAX_COUNT - 1 });
  assert.equal(r.problems.length, 0);
});
