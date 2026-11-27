import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  finiteDuration, isWebm, readWebmDuration, patchWebmDuration,
  buildMinimalWebm, joinSlices,
} from '../../js/rec-file.js';

test('finiteDuration 排除 Infinity、NaN、非正數', () => {
  assert.equal(finiteDuration(12.5), 12.5);
  assert.equal(finiteDuration(0), 0);
  assert.equal(finiteDuration(Infinity), 0);
  assert.equal(finiteDuration(-Infinity), 0);
  assert.equal(finiteDuration(NaN), 0);
  assert.equal(finiteDuration(undefined), 0);
  assert.equal(finiteDuration('12'), 0);
});

test('isWebm 依 MIME 或檔頭判斷', () => {
  assert.equal(isWebm({ type: 'audio/webm;codecs=opus' }), true);
  assert.equal(isWebm({ type: 'audio/ogg' }), false);
  const webm = buildMinimalWebm({ durationSec: 1, unknownSegment: false });
  assert.equal(isWebm(null, webm), true);
  assert.equal(isWebm({ type: '' }, webm), true);
});

test('buildMinimalWebm 可寫入並讀出 Duration', () => {
  const a = buildMinimalWebm({ durationSec: 12.25, unknownSegment: false });
  assert.ok(Math.abs(readWebmDuration(a) - 12.25) < 1e-6);
  const b = buildMinimalWebm({ durationSec: 0, unknownSegment: true });
  assert.equal(readWebmDuration(b), 0);
});

test('patchWebmDuration 為沒有 Duration 的 WebM 寫入長度', () => {
  const raw = buildMinimalWebm({ durationSec: 0, unknownSegment: true });
  assert.equal(readWebmDuration(raw), 0);
  const patched = patchWebmDuration(raw, 125.5);
  assert.ok(patched);
  assert.ok(Math.abs(readWebmDuration(patched) - 125.5) < 1e-3);
});

test('patchWebmDuration 可覆寫已有 Duration', () => {
  const raw = buildMinimalWebm({ durationSec: 12, unknownSegment: false });
  const patched = patchWebmDuration(raw, 30);
  assert.ok(patched);
  assert.ok(Math.abs(readWebmDuration(patched) - 30) < 1e-6);
});

test('joinSlices 接成同一個 MIME 的 blob', () => {
  const a = new Blob([new Uint8Array([1, 2])], { type: 'audio/webm;codecs=opus' });
  const b = new Blob([new Uint8Array([3])], { type: 'audio/webm' });
  const out = joinSlices([a, b], 'audio/webm;codecs=opus');
  assert.equal(out.type, 'audio/webm');
  assert.equal(out.size, 3);
  assert.equal(joinSlices([], 'audio/webm'), null);
});
