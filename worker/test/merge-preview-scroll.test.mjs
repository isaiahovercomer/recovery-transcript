import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const css = readFileSync(new URL('../../css/app.css', import.meta.url), 'utf8');

test('寬螢幕左右並排時，兩欄用同一網格列對齊標題與內容框', () => {
  const parts = css.split(/@media\s*\(\s*min-width:\s*861px\s*\)\s*\{/);
  assert.ok(parts.length >= 2, '須有 min-width: 861px 的並排樣式');
  const block = parts.slice(1).join('\n');
  assert.match(block, /grid-template-rows\s*:\s*auto\s+auto\s+75vh/);
  assert.match(block, /grid-template-rows\s*:\s*subgrid/);
  assert.match(block, /align-items\s*:\s*stretch/);
  assert.match(block, /\.split\s*>\s*\.col\s*>\s*\.report/);
  assert.match(block, /\.split\s*>\s*\.col\s*>\s*\.split-pane/);
  assert.match(block, /\.split\s*>\s*\.col\s*>\s*\.split-pane\s*>\s*\.doc\.paper/);
  assert.match(block, /\.split\s*>\s*\.col\s*>\s*\.split-pane\s*>\s*textarea\.doc-edit/);
  const pane = (block.match(/\.split\s*>\s*\.col\s*>\s*\.split-pane\s*>\s*\.doc\.paper[^{]*\{[^}]*\}/) || [])[0]
    || (block.match(/\.split-pane\s*>\s*\.doc\.paper[\s\S]*?textarea\.doc-edit\s*\{[^}]*\}/) || [])[0]
    || '';
  const joint = (block.match(/\.split\s*>\s*\.col\s*>\s*\.report\s*,[^{]*textarea\.doc-edit\s*\{[^}]*\}/) || [])[0]
    || (block.match(/\.split\s*>\s*\.col\s*>\s*\.report[\s\S]{0,400}textarea\.doc-edit\s*\{[^}]*\}/) || [])[0]
    || pane;
  assert.match(joint, /overflow-y\s*:\s*auto/);
  assert.match(joint, /height\s*:\s*100%/);
});

test('標題列裏的編輯按鈕不得另加外距把右欄往下推', () => {
  assert.match(css, /\.split\s*>\s*\.col\s*>\s*\.colhead\s+\.doc-edit-bar\s*\{[^}]*margin\s*:\s*0/);
});

test('窄螢幕單欄時不套用合併預覽的固定高度', () => {
  const m = css.match(/@media\s*\(\s*max-width:\s*860px\s*\)\s*\{([^}]*)\}/);
  assert.ok(m, '須有 max-width: 860px 的單欄樣式');
  assert.equal(/max-height\s*:\s*75vh/.test(m[1]), false);
  assert.equal(/overflow-y\s*:\s*auto/.test(m[1]), false);
  assert.equal(/grid-template-rows\s*:\s*subgrid/.test(m[1]), false);
  assert.equal(/75vh/.test(m[1]), false);
});
