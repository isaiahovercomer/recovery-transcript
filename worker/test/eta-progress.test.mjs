import assert from 'node:assert/strict';
import { test } from 'node:test';
import { workSeconds, smoothEta, chunkEta, stagedEta, formatPct, ETA_START, ETA_CAP } from '../../js/eta-progress.js';

test('workSeconds 隨字數增加，並有上下限', () => {
  const a = workSeconds(200, 'translate');
  const b = workSeconds(4000, 'translate');
  const c = workSeconds(0, 'translate');
  const d = workSeconds(1e9, 'translate');
  assert.ok(b > a);
  assert.ok(c >= 12);
  assert.ok(d <= 240);
  assert.ok(workSeconds(800, 'minutes') >= workSeconds(800, 'clean'));
});

test('smoothEta：從約 5% 漸近到 92–95%，不倒退、不到 100%', () => {
  assert.equal(smoothEta(0, 30), ETA_START);
  let prev = 0;
  for (const t of [0, 1, 3, 8, 15, 30, 60, 120, 600]) {
    const v = smoothEta(t, 30);
    assert.ok(v >= prev - 1e-12, `倒退：t=${t} ${v} < ${prev}`);
    assert.ok(v <= ETA_CAP + 1e-12, `超過 cap：${v}`);
    assert.ok(v < 1, `到了 100%：${v}`);
    prev = v;
  }
  assert.ok(smoothEta(8, 30) > ETA_START);
  assert.ok(smoothEta(600, 30) >= 0.90);
  assert.ok(smoothEta(600, 30) <= ETA_CAP);
});

test('chunkEta：單段 1/1 等於 smoothEta；多段依已完成段數推進且換段不倒退', () => {
  const single = chunkEta({ index: 1, total: 1, elapsed: 20, chars: 3000, kind: 'translate' });
  assert.equal(single, smoothEta(20, workSeconds(3000, 'translate')));
  assert.ok(single >= ETA_START && single <= ETA_CAP);

  const a0 = chunkEta({ index: 1, total: 4, elapsed: 0, chars: 2000, kind: 'translate' });
  const a1 = chunkEta({ index: 1, total: 4, elapsed: 800, chars: 2000, kind: 'translate' });
  const b0 = chunkEta({ index: 2, total: 4, elapsed: 0, chars: 2000, kind: 'translate' });
  const b1 = chunkEta({ index: 2, total: 4, elapsed: 800, chars: 2000, kind: 'translate' });
  assert.ok(Math.abs(a0 - 0 / 4 - ETA_START / 4) < 1e-12);
  assert.ok(a1 <= 0.25 && a1 >= 0.2);
  assert.ok(b0 >= a1 - 1e-9, '換到第 2 段不應倒退');
  assert.ok(b1 <= 0.5 && b1 > b0);
  assert.equal(formatPct(0.42), '42%');
  assert.equal(formatPct(1), '100%');
  assert.equal(formatPct(ETA_CAP), '93%');
  assert.equal(formatPct(NaN), '');
});

test('stagedEta：把步驟進度疊在段進度上', () => {
  const v = stagedEta({ stageIndex: 1, stageTotal: 4, index: 1, total: 1, elapsed: 0, chars: 100, kind: 'clean' });
  assert.ok(Math.abs(v - (1 + ETA_START) / 4) < 1e-12);
  const later = stagedEta({ stageIndex: 1, stageTotal: 4, index: 1, total: 1, elapsed: 800, chars: 100, kind: 'clean' });
  assert.ok(later > v);
  assert.ok(later < 0.5);
});
