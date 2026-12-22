import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isMediaFile, onlyMedia, pickerAccept, AUDIO_FILE_ACCEPT } from '../../js/media-accept.js';

test('isMediaFile：看類型或副檔名（Android 選檔沒 accept，型別可能是空的）', () => {
  assert.equal(isMediaFile({ name: '錄音 1.m4a', type: '' }), true);
  assert.equal(isMediaFile({ name: 'a.AMR', type: '' }), true);
  assert.equal(isMediaFile({ name: 'x', type: 'audio/mpeg' }), true);
  assert.equal(isMediaFile({ name: 'x.mp4', type: 'video/mp4' }), true);
  assert.equal(isMediaFile({ name: '綱要.pdf', type: 'application/pdf' }), false);
  assert.equal(isMediaFile(null), false);
});
test('onlyMedia：分出可用與被擋掉的', () => {
  const r = onlyMedia([{ name: 'a.mp3', type: '' }, { name: 'b.docx', type: '' }]);
  assert.deepEqual(r.ok.map(f => f.name), ['a.mp3']); assert.deepEqual(r.skipped.map(f => f.name), ['b.docx']);
});
test('pickerAccept：Android 不設 accept（才會開檔案管理員），其他平台維持錄音清單', () => {
  const old = globalThis.navigator;
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel) Chrome/120' }, configurable: true });
  assert.equal(pickerAccept(), '');
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/120' }, configurable: true });
  assert.equal(pickerAccept(), AUDIO_FILE_ACCEPT);
  Object.defineProperty(globalThis, 'navigator', { value: old, configurable: true });
});
