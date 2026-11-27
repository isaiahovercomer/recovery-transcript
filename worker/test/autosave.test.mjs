import assert from 'node:assert/strict';
import { test } from 'node:test';
import { debounce } from '../../js/autosave.js';

test('debounce 在延遲內只執行最後一次，flush 可立即執行', async () => {
  const hits = [];
  const d = debounce(v => hits.push(v), 30);
  d(1); d(2); d(3);
  assert.deepEqual(hits, []);
  await new Promise(r => setTimeout(r, 50));
  assert.deepEqual(hits, [3]);
  d(4);
  d.flush(5);
  assert.deepEqual(hits, [3, 5]);
});
