import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mergeHitCounts, mergeHitSummary } from '../../js/merge-hits.js';

describe('mergeHitSummary 對齊命中數', () => {
  it('全部未念到時顯示 0 / 5，不寫對齊完成 100%', () => {
    const al = Array.from({ length: 5 }, (_, j) => ({ j, unit: -1 }));
    assert.deepEqual(mergeHitCounts(al), { total: 5, hit: 0, miss: 5 });
    const s = mergeHitSummary(al);
    assert.equal(s, '已對齊 0 / 5 點（5 點未念到）');
    assert.equal(/對齊完成|100%/.test(s), false);
  });
  it('3 / 5 點已對齊、2 點未念到', () => {
    const al = [
      { j: 0, unit: 2 }, { j: 1, unit: -1 }, { j: 2, unit: 8 },
      { j: 3, unit: 11 }, { j: 4, unit: -1 },
    ];
    assert.deepEqual(mergeHitCounts(al), { total: 5, hit: 3, miss: 2 });
    assert.equal(mergeHitSummary(al), '已對齊 3 / 5 點（2 點未念到）');
  });
  it('全部命中時寫已對齊 N / N 點', () => {
    const al = [{ unit: 0 }, { unit: 3 }, { unit: 5 }];
    assert.equal(mergeHitSummary(al), '已對齊 3 / 3 點');
  });
});
