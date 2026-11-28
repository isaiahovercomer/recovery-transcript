import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const css = readFileSync(new URL('../../css/app.css', import.meta.url), 'utf8');

test('寬螢幕左右並排時，右邊合併預覽有固定高度並在框內捲動', () => {
  const parts = css.split(/@media\s*\(\s*min-width:\s*861px\s*\)\s*\{/);
  assert.ok(parts.length >= 2, '須有 min-width: 861px 的並排樣式');
  const block = parts.slice(1).join('\n');
  assert.match(block, /\.split\s*>\s*\.col:not\(\.narrowcol\)\s*>\s*\.doc\.paper/);
  assert.match(block, /\.split\s*>\s*\.col:not\(\.narrowcol\)\s*>\s*textarea\.doc-edit/);
  const previewRule = (block.match(/\.split\s*>\s*\.col:not\(\.narrowcol\)\s*>\s*\.doc\.paper[^{]*\{[^}]*\}/) || [])[0] || '';
  // 兩選擇器可能寫在同一規則
  const joint = (block.match(/\.split\s*>\s*\.col:not\(\.narrowcol\)\s*>\s*\.doc\.paper\s*,\s*\.split\s*>\s*\.col:not\(\.narrowcol\)\s*>\s*textarea\.doc-edit\s*\{[^}]*\}/) || [])[0] || previewRule;
  assert.match(joint, /max-height\s*:\s*75vh/);
  assert.match(joint, /overflow-y\s*:\s*auto/);
});

test('窄螢幕單欄時不套用合併預覽的固定高度', () => {
  const m = css.match(/@media\s*\(\s*max-width:\s*860px\s*\)\s*\{([^}]*)\}/);
  assert.ok(m, '須有 max-width: 860px 的單欄樣式');
  assert.equal(/max-height\s*:\s*75vh/.test(m[1]), false);
  assert.equal(/overflow-y\s*:\s*auto/.test(m[1]), false);
});
