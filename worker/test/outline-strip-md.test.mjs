import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripMarkdownMarks, parseOutlineRows } from '../../js/outline-parse.js';

const SAMPLE = `# 信徒（二）

## 第一篇 他們的已往、現在和將來——命定要得祝福

**讀經**：弗一3～6，彼前一2

> **弗1:3** 我們主耶穌基督的神與父，是當受頌讚的，
> **弗1:4** 就如祂在創立世界以前，

---

壹　他們的已往
　一　*揀選*了我們
- 貳　項目符號
詳見 [聖經](https://x.y/z) 與 \`code\` 和 ~~刪除~~`;

test('stripMarkdownMarks：去掉粗體、引用、分隔線等記號，保留 # 與 ## 和內文', () => {
  const r = stripMarkdownMarks(SAMPLE).split('\n');
  assert.equal(r[0], '# 信徒（二）');
  assert.equal(r[2], '## 第一篇 他們的已往、現在和將來——命定要得祝福');
  assert.equal(r[4], '讀經：弗一3～6，彼前一2');
  assert.equal(r[6], '弗1:3 我們主耶穌基督的神與父，是當受頌讚的，');
  assert.equal(r[7], '弗1:4 就如祂在創立世界以前，');
  assert.ok(!stripMarkdownMarks(SAMPLE).includes('---'));
  assert.ok(r.includes('　一　揀選了我們'));
  assert.ok(r.includes('貳　項目符號'));
  assert.ok(r.includes('詳見 聖經 與 code 和 刪除'));
});
test('不誤傷：單獨的星號、乘號、一般文字原樣', () => {
  assert.equal(stripMarkdownMarks('3 * 4 = 12，a*b'), '3 * 4 = 12，a*b');
  assert.equal(stripMarkdownMarks('壹　神的經綸'), '壹　神的經綸');
  assert.equal(stripMarkdownMarks('## 篇題'), '## 篇題');
});
test('parseOutlineRows 直接吃帶記號的文字：讀經行認得出來、沒有殘留 ** 或 >', () => {
  const rows = parseOutlineRows(SAMPLE);
  assert.equal(rows.find(r => r.k === 'reading')?.text, '讀經：弗一3～6，彼前一2');
  assert.ok(rows.every(r => !/\*\*|^>/.test(r.text)));
});
