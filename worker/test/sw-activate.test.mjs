import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

test('SW activate 只 claim，不再對所有分頁強制 navigate', () => {
  const src = readFileSync(resolve(root, 'sw.js'), 'utf8');
  assert.match(src, /self\.clients\.claim\(\)/);
  assert.equal(src.includes('clients.navigate'), false);
  const activate = src.split("self.addEventListener('activate'")[1] || '';
  assert.match(activate, /clients\.claim/);
  assert.doesNotMatch(activate, /\.navigate\s*\(/);
});
