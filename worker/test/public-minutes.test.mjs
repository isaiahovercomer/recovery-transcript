import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isEmptyMinuteMetaValue, hideEmptyMinuteMeta } from '../../js/minute-meta.js';

test('isEmptyMinuteMetaValue：空值與（未提及）等預設佔位要隱藏', () => {
  assert.equal(isEmptyMinuteMetaValue(''), true);
  assert.equal(isEmptyMinuteMetaValue('（未提及）'), true);
  assert.equal(isEmptyMinuteMetaValue('（未交通）'), true);
  assert.equal(isEmptyMinuteMetaValue('（無）'), true);
  assert.equal(isEmptyMinuteMetaValue('（從逐字稿判斷）'), true);
  assert.equal(isEmptyMinuteMetaValue('台北市召會'), false);
  assert.equal(isEmptyMinuteMetaValue('14:00'), false);
});

test('hideEmptyMinuteMeta：開頭欄位空值不連排，正文與附錄保留', () => {
  const blocks = [
    { k: 'doctitle', runs: [{ t: '照顧者交通' }] },
    { k: 'text', runs: [{ t: '日期：2026/11/27' }] },
    { k: 'text', runs: [{ t: '時間：（未提及）' }] },
    { k: 'text', runs: [{ t: '地點：' }] },
    { k: 'text', runs: [{ t: '主席：（未提及）' }] },
    { k: 'text', runs: [{ t: '記錄：陳弟兄' }] },
    { k: 'text', runs: [{ t: '出席：（未提及）' }] },
    { k: 'text', runs: [{ t: '請假：（未提及）' }] },
    { k: 'point', level: 1, label: '壹', runs: [{ t: '交通內容' }] },
    { k: 'heading', runs: [{ t: '待辦事項總表', bold: true }] },
    { k: 'text', runs: [{ t: '（無）' }] },
  ];
  const out = hideEmptyMinuteMeta(blocks);
  const texts = out.map(b => (b.runs || []).map(r => r.t).join(''));
  assert.deepEqual(texts, ['照顧者交通', '日期：2026/11/27', '記錄：陳弟兄', '交通內容', '待辦事項總表', '（無）']);
});
