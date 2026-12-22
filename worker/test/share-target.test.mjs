import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { hasSharedFlag } from '../../js/share-target.js';

test('hasSharedFlag：只認 ?shared=1', () => {
  assert.equal(hasSharedFlag('?shared=1'), true);
  assert.equal(hasSharedFlag('?a=1&shared=1'), true);
  assert.equal(hasSharedFlag('?shared=10'), false);
  assert.equal(hasSharedFlag(''), false);
});
test('manifest 有 share_target（POST、multipart、audio 檔），sw.js 攔 /share-target 並保留 rt-share-v1 快取', () => {
  const m = JSON.parse(fs.readFileSync(new URL('../../manifest.webmanifest', import.meta.url), 'utf8'));
  assert.equal(m.share_target.method, 'POST');
  assert.equal(m.share_target.enctype, 'multipart/form-data');
  assert.equal(m.share_target.params.files[0].name, 'audio');
  assert.ok(m.share_target.params.files[0].accept.includes('audio/*'));
  const sw = fs.readFileSync(new URL('../../sw.js', import.meta.url), 'utf8');
  assert.ok(sw.includes("pathname.endsWith('/share-target')"));
  assert.ok(sw.includes("k !== SHARE"));
  assert.ok(sw.includes('js/share-target.js'));
});
