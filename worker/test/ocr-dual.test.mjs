import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareOcr, charDiff, MARK } from '../../js/ocr-compare.js';
import { claudeContent, claudeRequest } from '../../js/ai-chain.js';
import { joinMaterial } from '../../js/material-logic.js';

test('compareOcr：一致就原樣、不一致在該處標〔?〕並列出兩邊讀法', () => {
  const same = compareOcr('壹 神\n一 光', '壹 神\n一 光');
  assert.equal(same.same, true); assert.equal(same.text, '壹 神\n一 光');
  const d = compareOcr('壹 神的經綸\n一 神是光', '壹 神的經論\n一 神是光');
  assert.equal(d.text, '壹 神的經綸' + MARK + '\n一 神是光');
  assert.deepEqual(d.diffs, [{ main: '綸', other: '論' }]);
});
test('compareOcr：空白與全半形標點不算不同；主稿漏字也會標出', () => {
  assert.equal(compareOcr('神 的經綸，好', '神的經綸,好').same, true);
  const miss = compareOcr('甲乙丙丁', '甲乙丁');
  assert.equal(miss.text, '甲乙丙' + MARK + '丁');
});
test('compareOcr：副稿是空的就當只有單一引擎', () => {
  const r = compareOcr('甲\n乙', '');
  assert.equal(r.single, true); assert.equal(r.text, '甲\n乙');
});
test('charDiff：不同處找得出來', () => {
  assert.deepEqual(charDiff('abcd', 'abxd').map(s => [s.a0, s.a1, s.b]), [[2, 3, 'x']]);
});
test('claudeContent：圖片、PDF 變成 Claude 的 content blocks，文字照順序', () => {
  const c = claudeContent([{ inline: { mime: 'application/pdf', data: 'AAA' } }, { inline: { mime: 'image/png', data: 'BBB' } }, { text: '請辨識' }]);
  assert.deepEqual(c.map(x => x.type), ['document', 'image', 'text']);
  assert.equal(c[0].source.media_type, 'application/pdf'); assert.equal(c[1].source.data, 'BBB');
  const req = claudeRequest([{ inline: { mime: 'image/jpeg', data: 'X' } }, { text: 'hi' }], {}, 'claude-sonnet-5-5');
  assert.ok(Array.isArray(req.messages[0].content));
  assert.equal(typeof claudeRequest([{ text: 'a' }], {}, 'claude-sonnet-5-5').messages[0].content, 'string');
});
test('joinMaterial：單一檔案不加來源標題；max=Infinity 不截斷', () => {
  assert.equal(joinMaterial([{ label: 'a.pdf', text: 'A' }]).text, 'A');
  const big = joinMaterial([{ label: '', text: '字'.repeat(50000) }], Infinity);
  assert.equal(big.text.length, 50000); assert.equal(big.truncated, false);
});

import { MATERIAL_DOC_ACCEPT, MATERIAL_IMG_ACCEPT } from '../../js/material-logic.js';
test('文件選擇器的 accept 不含 image/*（手機才不會只跳相片挑選器）；照片另一個', () => {
  assert.ok(!MATERIAL_DOC_ACCEPT.includes('image/'));
  assert.ok(MATERIAL_DOC_ACCEPT.includes('.pdf') && MATERIAL_DOC_ACCEPT.includes('.docx'));
  assert.equal(MATERIAL_IMG_ACCEPT, 'image/*');
});
