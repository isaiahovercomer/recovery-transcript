import assert from 'node:assert/strict';
import { test } from 'node:test';
import { needsAiSplit, splitByStarts, splitMessages } from '../../js/split.js';

test('多篇信息依標題拆開，單篇維持原樣', () => {
  const one = '第一篇　神的經綸\n今天我們來看這件事。\n讀經：弗三16～19\n';
  assert.equal(splitMessages(one), null);
  const many = [
    '前言說明',
    '第一篇　生命的靈',
    '我們是藉著那靈而活。',
    '讀經：羅八2',
    '第二篇　召會的建造',
    '建造是在生命裏。',
    'Message 3 The Church',
    'The church is the body.',
  ].join('\n');
  const parts = splitMessages(many);
  assert.equal(parts.length, 3);
  assert.match(parts[0].title, /第一篇/);
  assert.match(parts[0].text, /前言說明/);
  assert.match(parts[0].text, /藉著那靈/);
  assert.match(parts[1].title, /第二篇/);
  assert.match(parts[2].title, /Message 3/);
  assert.equal(parts[0].line, 2);
});

test('頁碼與模型給的起始行', () => {
  const text = '第一頁\n\f\n第一篇　甲\n甲的內容很長很長。\n\f\n第二篇　乙\n乙的內容也很長。';
  const parts = splitMessages(text);
  assert.equal(parts.length, 2);
  assert.equal(parts[1].page, 3);
  const byLine = splitByStarts('總題：甲\n讀經：約一1\n內容甲很長。\n總題：乙\n讀經：約一14\n內容乙很長。', [
    { title: '甲', start: '總題：甲' },
    { title: '乙', start: '總題：乙' },
  ]);
  assert.equal(byLine.length, 2);
  assert.equal(byLine[1].title, '乙');
  assert.match(byLine[1].text, /約一14/);
  assert.equal(needsAiSplit('總題：甲\n讀經：約一1\n總題：乙\n讀經：約一14\n'), true);
  assert.equal(needsAiSplit('只有一段話，沒有第二篇。'), false);
});
