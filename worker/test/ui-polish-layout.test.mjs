import { readAppSource, readAdminSource } from './helpers/app-source.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const read = f => f === 'js/app.js' ? readAppSource() : f === 'js/admin.js' ? readAdminSource() : readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
test('shared screen structures and export groups are present', () => {
  const css = read('css/app.css'), app = read('js/app.js'), exp = read('js/export.js');
  for (const cls of ['settings-grid', 'card-actions', 'tool-hub', 'sharebar', 'reader-article']) assert.ok(css.includes('.' + cls), cls);
  assert.match(app, /settings-grid/);
  assert.match(exp, /xbar-label/);
  assert.match(read('js/pdf-export.js'), /'PDF'.*'列印'/);
});
test('user-facing app modules do not contain emoji pictographs', () => {
  for (const f of [...readdirSync(new URL('../../js/', import.meta.url)).filter(f => f.endsWith('.js')).map(f => 'js/' + f), 'index.html', 'page.html', 'admin.html']) assert.doesNotMatch(read(f), /[\u{1f300}-\u{1faff}]/u, f);
});

test('0.49.0 樣式：藏起來的一定看不到、字級只有六級、顏色不再用色碼命名', () => {
  const css = read('css/app.css');
  assert.match(css, /\[hidden\] \{ display: none !important; \}/);
  assert.equal((css.match(/\[hidden\]\s*[,{]/g) || []).length, 1, '不要再各自補 [hidden]');
  assert.equal(new Set(css.match(/--fs-[\w]+:/g)).size, 6);
  assert.doesNotMatch(css, /--palette-/);
});
test('0.49.0 網路設定：安全標頭、帶指紋的檔長期快取、沒有重疊的快取規則', () => {
  const hd = read('_headers');
  assert.match(hd, /X-Frame-Options: SAMEORIGIN/); assert.match(hd, /frame-ancestors 'self'/);
  assert.match(hd, /\/js\/b-\*\n\s+Cache-Control: public, max-age=31536000, immutable/);
  assert.doesNotMatch(hd, /^\/js\/\*$/m); assert.doesNotMatch(hd, /^\/css\/\*$/m);
});
