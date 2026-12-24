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
  assert.equal(r[6], '弗1:3　我們主耶穌基督的神與父，是當受頌讚的，');
  assert.equal(r[7], '弗1:4　就如祂在創立世界以前，');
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

import { parseOutline } from '../../js/doc.js';
test('文字裡已附好的經節行：併成一塊「經文」掛在前一點下面，不當成綱目點', () => {
  const b = parseOutline('壹　神的經綸\n弗1:3　我們主耶穌基督的神與父，\n弗1:4　就如祂在創立世界以前，\n貳　第二點\n詹3:1　弟兄們');
  assert.deepEqual(b.map(x => x.k), ['point', 'verses', 'point', 'verses']);
  assert.equal(b[1].level, 1);
  assert.equal(b[1].runs[0].t, '弗1:3　我們主耶穌基督的神與父，\n弗1:4　就如祂在創立世界以前，');
});
test('讀經行後面的經節行：level 0', () => {
  const txt = '讀經：弗一3\n弗1:3　我們主耶穌基督的神與父，';
  const b = parseOutline(txt);
  assert.deepEqual(b.map(x => [x.k, x.level ?? null]), [['reading', null], ['verses', 0]]);
});
test('整份帶記號的 md：記號去掉、經節行轉成我們的格式', () => {
  const b = parseOutline(SAMPLE);
  assert.ok(b.some(x => x.k === 'verses'));
  assert.ok(b.every(x => !x.runs.some(r => /\*\*|^>/.test(r.t))));
});

import { keepOutlineEssentials } from '../../js/outline-parse.js';
const MESSY = `# 2026年十二月半年度訓練主題: 信徒（二）

這是一段前言，說明這份資料怎麼來的。

## 第一篇 他們的已往、現在和將來——命定要得祝福

作者：某某　整理日期：2026/12/01

**讀經**：弗一3～6，彼前一2

> **弗1:3** 我們主耶穌基督的神與父，是當受頌讚的，

壹　他們的已往，是在神永遠的計畫裏
　　（備註：此處請再確認）
　一　神揀選了我們
補充說明：這一段與綱目無關。
貳　他們的現在`;
test('keepOutlineEssentials：只留訓練名稱、篇題、讀經、綱目點、經文，不相干的文字刪掉', () => {
  const r = keepOutlineEssentials(MESSY).split('\n');
  assert.deepEqual(r, [
    '# 2026年十二月半年度訓練',
    '總題：信徒（二）',
    '第一篇',
    '## 他們的已往、現在和將來——命定要得祝福',
    '讀經：弗一3～6，彼前一2',
    '弗1:3　我們主耶穌基督的神與父，是當受頌讚的，',
    '壹　他們的已往，是在神永遠的計畫裏',
    '一　神揀選了我們',
    '貳　他們的現在',
  ].map(x => x));
});
test('keepOutlineEssentials：沒有任何綱目點時不刪；折行的綱目標題接回同一行', () => {
  assert.equal(keepOutlineEssentials('隨便一段文字\n第二段'), '隨便一段文字\n第二段');
  const r = keepOutlineEssentials('壹　神的經綸是要把祂自己作到人裏面，\n使人成為祂的擴大─弗三16～19。\n貳　第二點');
  assert.equal(r.split('\n').length, 2);
});

test('keepOutlineEssentials：YAML 檔頭只留訓練名稱、主題、篇題，tags 丟掉', () => {
  const r = keepOutlineEssentials('---\n訓練名稱: 2026年十二月半年度訓練\n主題: 信徒（二）\n篇數: 第一篇\n篇題: 他們的已往\ntags:\n  - 半年度訓練\n  - 信徒\n---\n壹　甲\n貳　乙').split('\n');
  assert.deepEqual(r, ['# 2026年十二月半年度訓練', '總題：信徒（二）', '第一篇', '## 他們的已往', '壹　甲', '貳　乙']);
});

import { normalizeTitleBlock } from '../../js/outline-parse.js';
test('normalizeTitleBlock：四種亂標題都統一成 LSM 格式', () => {
  const want = (name, subj, no, title) => ['# ' + name, '總題：' + subj, no, '## ' + title];
  const rest = '\n讀經：弗一3～6\n壹　甲';
  const f = x => normalizeTitleBlock(x + rest).split('\n').slice(0, 4);
  assert.deepEqual(f('2026年十二月半年度訓練主題: 信徒（二）第一篇 他們的已往'), want('2026年十二月半年度訓練', '信徒（二）', '第一篇', '他們的已往'));
  assert.deepEqual(f('訓練名稱: 2026年十二月半年度訓練\n信徒（二）\n第二篇 羅馬書中的神'), want('2026年十二月半年度訓練', '信徒（二）', '第二篇', '羅馬書中的神'));
  assert.deepEqual(f('訓練名稱: 2026年十二月半年度訓練主題: 信徒（二）\n第三篇 他們的已往——神創造我們的心意'), want('2026年十二月半年度訓練', '信徒（二）', '第三篇', '他們的已往——神創造我們的心意'));
  assert.deepEqual(f('訓練名稱: 2026年十二月半年度訓練信徒（二）第四篇 神的深奧'), want('2026年十二月半年度訓練', '信徒（二）', '第四篇', '神的深奧'));
});
test('normalizeTitleBlock：已經是 # 開頭的標題、沒有篇序的文字都不動', () => {
  const ok = '# 名稱\n總題：甲\n第一篇\n## 題\n壹　甲';
  assert.equal(normalizeTitleBlock(ok), ok);
  const plain = '壹　甲\n貳　乙';
  assert.equal(normalizeTitleBlock(plain), plain);
});

test('keepOutlineEssentials：讀經之前只留一組標題，tags、前置文字、多餘的 ## 標題都刪掉', async () => {
  const { keepOutlineEssentials } = await import('../../js/outline-parse.js');
  const src = '---\ntags: [訓練, 信息]\n訓練名稱: 2026年十二月半年度訓練\n主題: 信徒（二）\n篇數: 第一篇\n篇題: 神的深奧\n---\n#訓練 #信息\n作者：某某\n本篇為逐字稿摘要。\n## 信息大綱\n讀經：弗一3～6\n壹　神揀選了我們\n弗1:3　願頌讚歸與我們主耶穌基督的父神';
  assert.equal(keepOutlineEssentials(src), '# 2026年十二月半年度訓練\n總題：信徒（二）\n第一篇\n## 神的深奧\n讀經：弗一3～6\n壹　神揀選了我們\n弗1:3　願頌讚歸與我們主耶穌基督的父神');
});

test('autoMeetingName：從綱要或錄音檔名自動取「特會訓練名稱 第N篇」，已取過名的不動', async () => {
  const { autoMeetingName } = await import('../../js/outline-split.js');
  const ol = '---\ntags: [訓練]\n訓練名稱: 2026年十二月半年度訓練\n主題: 信徒（二）\n篇數: 第六篇\n篇題: 在基督裏的新造\n---\n讀經：林後五17\n壹　在基督裏';
  assert.equal(autoMeetingName({ name: '未命名聚會' }, { outlineText: ol }), '2026年十二月半年度訓練 第六篇');
  assert.equal(autoMeetingName({ name: '' }, { outlineText: '# 冬季特會\n第三篇\n## 題\n讀經：弗一3\n壹　甲' }), '冬季特會 第三篇');
  assert.equal(autoMeetingName({ name: '未命名聚會' }, { fileName: '2026年十二月半年度訓練 第六篇.m4a' }), '2026年十二月半年度訓練 第六篇');
  assert.equal(autoMeetingName({ name: '我自己取的名' }, { outlineText: ol }), '');
});

test('翻譯提示：詩歌首數改成中文首數、歌詞取中文詩歌原文（0.47.10）', async () => {
  const P = await import('../../js/prompts.js');
  const en2zh = P.P.translate('en2zh', '', '');
  assert.match(en2zh, /8\. 若下方附有【本段提到的詩歌對照】.*講者念英文詩歌（Hymns）的首數/);
  assert.match(en2zh, /hymnal\.net/);
  assert.match(en2zh, /中文詩歌的原文，一字不差，不要依你自己的意思翻譯/);
  assert.match(en2zh, /中文首數待查/);
  assert.match(P.P.translate('zh2en', '', ''), /英文 Hymns 的原文逐字照抄/);
  assert.match(P.P.translate('en2zh', '', '# 題\n壹　甲'), /\n11\. /);
});

test('翻譯規則 9：語音辨識同音字要依上下文更正', async () => {
  const P = await import('../../js/prompts.js');
  const en = P.P.translate('en2zh', '', '');
  assert.match(en, /9\. 原文是語音辨識的逐字稿/);
  assert.match(en, /sun's／son's/);
  assert.match(P.P.translate('zh2en', '', ''), /9\. 原文是語音辨識/);
});

test('翻譯規則 10：人名用通用譯名（Barber＝和受恩）', async () => {
  const P = await import('../../js/prompts.js');
  assert.match(P.P.translate('en2zh', '', ''), /10\. 人名一律用主恢復職事書報通用的中文譯名[^]*和受恩/);
  assert.match(P.P.translate('zh2en', '', ''), /10\. 人名要用職事書報通用的英文名/);
});
