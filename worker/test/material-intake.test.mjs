import { test } from 'node:test';
import assert from 'node:assert/strict';
import { materialKind, joinMaterial, MATERIAL_MAX_CHARS } from '../../js/material-logic.js';
import { stepUnlocked } from '../../js/steps.js';

test('materialKind 分類檔案；舊版 .doc 不支援', () => {
  assert.equal(materialKind({ name: 'a.pdf', type: '' }), 'pdf');
  assert.equal(materialKind({ name: 'a.DOCX', type: '' }), 'docx');
  assert.equal(materialKind({ name: 'a.txt', type: '' }), 'txt');
  assert.equal(materialKind({ name: 'IMG_1.HEIC', type: '' }), 'image');
  assert.equal(materialKind({ name: 'x.png', type: 'image/png' }), 'image');
  assert.equal(materialKind({ name: 'old.doc', type: 'application/msword' }), '');
});
test('joinMaterial：單段不加標題、多段標來源、超過上限截斷並回報', () => {
  assert.equal(joinMaterial([{ label: '', text: ' 壹 訓練 ' }]).text, '壹 訓練');
  const two = joinMaterial([{ label: 'a.pdf', text: 'A' }, { label: '網址', text: 'B' }, { label: 'x', text: '  ' }]);
  assert.equal(two.text, '【a.pdf】\nA\n\n【網址】\nB');
  const big = joinMaterial([{ label: '', text: '字'.repeat(MATERIAL_MAX_CHARS + 50) }]);
  assert.equal(big.text.length, MATERIAL_MAX_CHARS); assert.equal(big.truncated, true);
});
test('還沒有錄音的聚會信息，第 3 步綱要可先進；有錄音但逐字稿沒完成仍鎖住；交通會議不受影響', () => {
  assert.equal(stepUnlocked({ type: 'message', stages: {} }, 'outline'), true);
  assert.equal(stepUnlocked({ type: 'message', audio: { chunks: [0] }, stages: {} }, 'outline'), false);
  assert.equal(stepUnlocked({ type: 'meeting', stages: {} }, 'minutes'), false);
});
