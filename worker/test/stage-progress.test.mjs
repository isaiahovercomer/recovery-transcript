import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stageDoneCount } from '../../js/stages-core.js';

test('匯入或只存分段稿時，前幾步不應顯示 0/1', () => {
  const p = { stages: { para: ['全文已貼上'] } };
  assert.equal(stageDoneCount(p, 'raw', 1), 1);
  assert.equal(stageDoneCount(p, 'clean', 1), 1);
  assert.equal(stageDoneCount(p, 'correct', 1), 1);
  assert.equal(stageDoneCount(p, 'para', 1), 1);
});

test('尚未做後步時，只計算該步真正完成的段數', () => {
  const p = { stages: { raw: ['a', 'b'], clean: ['a'] } };
  assert.equal(stageDoneCount(p, 'raw', 2), 2);
  assert.equal(stageDoneCount(p, 'clean', 2), 1);
  assert.equal(stageDoneCount(p, 'para', 2), 0);
});
