import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const read = f => readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
test('shared screen structures and export groups are present', () => {
  const css = read('css/app.css'), app = read('js/app.js'), exp = read('js/export.js');
  for (const cls of ['settings-grid', 'card-actions', 'tool-hub', 'sharebar', 'reader-article']) assert.ok(css.includes('.' + cls), cls);
  assert.match(app, /settings-grid/);
  assert.match(exp, /xgroup-label/);
  assert.match(read('js/pdf-export.js'), /'PDF'.*'列印'/);
});
test('user-facing app modules do not contain emoji pictographs', () => {
  for (const f of [...readdirSync(new URL('../../js/', import.meta.url)).filter(f => f.endsWith('.js')).map(f => 'js/' + f), 'index.html', 'page.html', 'admin.html']) assert.doesNotMatch(read(f), /[\u{1f300}-\u{1faff}]/u, f);
});
