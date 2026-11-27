import assert from 'node:assert/strict';
import { test } from 'node:test';
import { persistMergeResult } from '../../js/merge-persist.js';
import {
  blocksToMarkup, parseMarkupItems, applyEditedMarkup, persistEditedDoc,
  editedDocMatches, hasEditedDoc, resolveDocBlocks, transferHighlights, blockText,
  stripHighlights, analysisText, applyAnalysisToEdited,
} from '../../js/doc-edit.js';

const blocks = [
  { k: 'doctitle', runs: [{ t: '2026 感恩節特會' }] },
  { k: 'subject', runs: [{ t: '總題：那靈與召會' }] },
  { k: 'msgno', runs: [{ t: '第一篇' }] },
  { k: 'msgtitle', runs: [{ t: '生命的供應' }] },
  { k: 'reading', runs: [{ t: '讀經：約一1', color: '#8B1E1E' }] },
  { k: 'point', level: 1, label: '壹', runs: [{ t: '神的經綸' }] },
  { k: 'verses', level: 1, runs: [{ t: '約1:1　太初有話', color: '#8B1E1E' }] },
  { k: 'p', level: 1, runs: [{ t: '弟兄們，我們看見神的經綸。', color: '#1F3A68' }] },
  { k: 'p', level: 1, runs: [{ t: '這是第二段逐字稿。', color: '#1F3A68', bg: 'rgba(255, 214, 0, .38)' }] },
];

const project = (over = {}) => ({
  type: 'message',
  name: '2026 感恩節特會 第一篇',
  outline: { text: '壹　神的經綸' },
  stages: { para: ['弟兄們，我們看見神的經綸。這是第二段逐字稿。'] },
  merge: { overrides: {} },
  ...over,
});
const SRC = '弟兄們，我們看見神的經綸。這是第二段逐字稿。';

test('blocksToMarkup／applyEditedMarkup 往返保留標題、綱目點與逐字稿', () => {
  const markup = blocksToMarkup(blocks);
  assert.match(markup, /^# 2026 感恩節特會/m);
  assert.match(markup, /^壹　神的經綸/m);
  assert.match(markup, /^~~ /m);
  assert.match(markup, /弟兄們，我們看見神的經綸。/);
  const next = applyEditedMarkup(blocks, markup);
  assert.equal(next.length, blocks.length);
  assert.deepEqual(next.map(b => [b.k, b.label || '', blockText(b)]), blocks.map(b => [b.k, b.label || '', blockText(b)]));
  // 未改字的段落保留螢光
  assert.equal(next[8].runs.some(r => r.bg), true);
});

test('文字框改錯字後，儲存結果帶有新句子，其他塊不變', () => {
  const markup = blocksToMarkup(blocks).replace('弟兄們，我們看見神的經綸。', '弟兄們，我們看見神永遠的經綸。');
  const next = applyEditedMarkup(blocks, markup);
  assert.equal(blockText(next[7]), '弟兄們，我們看見神永遠的經綸。');
  assert.equal(blockText(next[5]), '神的經綸');
  assert.equal(next[8].runs.some(r => r.bg), true);
});

test('persistEditedDoc 之後重開仍命中，匯出採用修改後內容；重新對齊後不再誤套用', () => {
  const p = project();
  persistMergeResult(p, SRC, [{ j: 0, unit: 0, score: 1, manual: false }]);
  const edited = applyEditedMarkup(blocks, blocksToMarkup(blocks).replace('第二段逐字稿', '第二段已修正'));
  persistEditedDoc(p, SRC, edited);
  assert.equal(hasEditedDoc(p), true);
  assert.equal(editedDocMatches(p, SRC), true);
  const resolved = resolveDocBlocks(p, SRC, blocks);
  assert.match(resolved.map(blockText).join(''), /第二段已修正/);
  assert.doesNotMatch(resolved.map(blockText).join(''), /第二段逐字稿/);

  // 模擬離開再重開：只留可序列化的聚會資料
  const reopened = JSON.parse(JSON.stringify(p));
  assert.equal(editedDocMatches(reopened, SRC), true);
  assert.match(resolveDocBlocks(reopened, SRC, blocks).map(blockText).join(''), /已修正/);

  // 重新對齊（新的 result.at）後不再自動套用舊修改
  persistMergeResult(p, SRC, [{ j: 0, unit: 0, score: 0.9, manual: false }]);
  assert.equal(editedDocMatches(p, SRC), false);
  assert.equal(resolveDocBlocks(p, SRC, blocks).map(blockText).join('').includes('已修正'), false);
});

test('綱要變更後已存修改視為過時', () => {
  const p = project();
  persistEditedDoc(p, SRC, blocks);
  assert.equal(editedDocMatches(p, SRC), true);
  p.outline = { text: '壹　神的經綸\n貳　另一點' };
  assert.equal(editedDocMatches(p, SRC), false);
});

test('transferHighlights 依相同句子把底色套到修改後的 blocks', () => {
  const from = [{ k: 'p', runs: [{ t: '這是重點句。', bg: 'yellow' }, { t: '其餘。' }] }];
  const to = [{ k: 'p', runs: [{ t: '前言。這是重點句。其餘。' }] }];
  const out = transferHighlights(from, to);
  const bgRun = out[0].runs.find(r => r.t === '這是重點句。');
  assert.ok(bgRun);
  assert.equal(bgRun.bg, 'yellow');
});

test('parseMarkupItems 分辨讀經、篇題與一般段落', () => {
  const items = parseMarkupItems('# 特會\n總題：那靈\n第一篇\n## 生命\n讀經：約一1\n\n壹　神的經綸\n\n這是逐字稿。\n');
  assert.deepEqual(items.map(i => i.k), ['doctitle', 'subject', 'msgno', 'msgtitle', 'reading', 'point', 'p']);
  assert.equal(items[5].label, '壹');
  assert.equal(items[6].text, '這是逐字稿。');
});


test('清除標註後，即使有已存修改稿也不會被 transferHighlights 把舊螢光送回', () => {
  const edited = [
    { k: 'p', runs: [{ t: '弟兄們，我們看見神的經綸。', color: '#1F3A68' }] },
    { k: 'p', runs: [{ t: '這是第二段已修正。', color: '#1F3A68', bg: 'rgba(255, 214, 0, .38)', bgDocx: 'FFF2A8' }] },
  ];
  const generatedNoTags = [
    { k: 'p', runs: [{ t: '弟兄們，我們看見神的經綸。', color: '#1F3A68' }] },
    { k: 'p', runs: [{ t: '這是第二段已修正。', color: '#1F3A68' }] },
  ];
  // 舊行為：沒有新底色時，會把 edited 的舊 bg 原樣送回
  const bounced = transferHighlights(generatedNoTags, edited);
  assert.equal(bounced[1].runs.some(r => r.bg), true);
  const cleared = applyAnalysisToEdited(generatedNoTags, edited, false);
  assert.equal(cleared.every(b => b.runs.every(r => !r.bg && !r.bgDocx)), true);
  assert.equal(stripHighlights(edited)[1].runs[0].t, '這是第二段已修正。');
});

test('analysisText 在有已存修改稿時對準修改稿正文，而不是原始合併來源', () => {
  const p = project();
  persistMergeResult(p, SRC, [{ j: 0, unit: 0, score: 1, manual: false }]);
  const edited = applyEditedMarkup(blocks, blocksToMarkup(blocks).replace('第二段逐字稿', '第二段已修正'));
  persistEditedDoc(p, SRC, edited);
  const mergeSrc = SRC;
  const text = analysisText(p, SRC, mergeSrc);
  assert.match(text, /第二段已修正/);
  assert.doesNotMatch(text, /第二段逐字稿/);
  // 沒有修改稿時退回合併來源
  const q = project();
  assert.equal(analysisText(q, SRC, mergeSrc), mergeSrc);
});
