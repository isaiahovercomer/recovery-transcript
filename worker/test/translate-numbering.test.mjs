import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outlineNumberingRule, pointName, outlineNumberMap, outlineGuide } from '../../js/prompts.js';

test('pointName：大點壹貳叁、中點一二三、小點1 2 3、分點 a b c', () => {
  assert.equal(pointName(1, 1), '第壹大點'); assert.equal(pointName(1, 3), '第叁大點'); assert.equal(pointName(1, 10), '第拾大點'); assert.equal(pointName(1, 11), '第拾壹大點');
  assert.equal(pointName(2, 2), '第二中點'); assert.equal(pointName(2, 12), '第十二中點');
  assert.equal(pointName(3, 5), '第5小點'); assert.equal(pointName(4, 2), 'b小點');
});
test('譯成中文的規則：羅馬數字→第壹大點…、A→第一中點、1→第1小點、a→a小點', () => {
  const r = outlineNumberingRule('en2zh');
  for (const w of ['第壹大點', '第貳大點', '第叁大點', '第一中點', '第二中點', '第1小點', '第2小點', 'a小點', 'b小點']) assert.ok(r.includes(w), w);
  assert.ok(r.includes('point A 是中點'));
});
test('譯成英文的規則：認得壹貳叁大點與 a小點', () => {
  const r = outlineNumberingRule('zh2en');
  assert.ok(r.includes('第壹大點') && r.includes('a小點') && r.includes('Roman numeral I'));
});
const EN = 'I. The Church\n  A. The Body\n    1. Life\n      a. Source\n      b. Growth\n    2. Light\n  B. The House\nII. The Kingdom\n  A. The Gospel';
test('outlineNumberMap：英文綱目也能對出中文稱呼，編號跨層會歸零', () => {
  const m = outlineNumberMap(EN).split('\n');
  assert.match(m[0], /^第壹大點＝I\.　The Church/);
  assert.match(m[1], /第一中點＝A\.　The Body/);
  assert.match(m[2], /第1小點＝1\.　Life/);
  assert.match(m[3], /a小點＝a\.　Source/); assert.match(m[4], /b小點＝b\./);
  assert.match(m[5], /第2小點＝2\./); assert.match(m[6], /第二中點＝B\./);
  assert.match(m[7], /第貳大點＝II\./); assert.match(m[8], /第一中點＝A\.　The Gospel/);
});
test('outlineGuide：綱目語言與譯文不同時也附編號對照表', () => {
  const g = outlineGuide('en2zh', EN);   // 英文綱目、英譯中：綱目是來源語言，不附全文但附對照表
  assert.ok(g.includes('編號對照表') && g.includes('第貳大點＝II.'));
  assert.equal(outlineGuide('en2zh', ''), '');
});
