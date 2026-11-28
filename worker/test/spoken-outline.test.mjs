import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseSpokenAnchors, parseSpokenNumber, pointOrdinal, spokenBonus, spokenFence, align, candidates,
  SPOKEN_ANCHOR_SCORE,
} from '../../js/align.js';

function hasAnchor(text, level, n) {
  const hits = parseSpokenAnchors(text);
  return hits.some(a => a.level === level && a.n === n);
}
function assertAnchor(text, level, n) {
  const hits = parseSpokenAnchors(text);
  assert.ok(
    hits.some(a => a.level === level && a.n === n),
    `「${text}」應對到 level ${level} 序號 ${n}，實際：${JSON.stringify(hits)}`,
  );
}
function assertNoAnchor(text) {
  const hits = parseSpokenAnchors(text);
  assert.equal(hits.length, 0, `「${text}」不應當成綱目編號，實際：${JSON.stringify(hits)}`);
}

test('一大點、羅馬數字一、第壹大點都對到 壹（level 1 序號 1）', () => {
  for (const s of [
    '現在我們來到一大點',
    '第一大點',
    '大點一',
    '大點壹',
    '第壹大點',
    '第 1 大點',
    '1 大點',
    '羅馬數字一',
    '羅馬數字 1',
    '羅馬一',
    '羅馬數字壹',
    '罗马数字一',
    '第 I 大點',
  ]) assertAnchor(s, 1, 1);
});

test('二大點、羅馬數字二對到 貳；叁／參 視為三', () => {
  for (const s of ['二大點', '第二大點', '大點二', '羅馬數字二', '羅馬數字 II', '第貳大點', '罗马数字二']) {
    assertAnchor(s, 1, 2);
  }
  assertAnchor('三大點', 1, 3);
  assertAnchor('第參大點', 1, 3);
  assertAnchor('第叁大點', 1, 3);
  assert.equal(parseSpokenNumber('參'), 3);
  assert.equal(parseSpokenNumber('叁'), 3);
  assert.deepEqual(pointOrdinal({ level: 1, label: '貳' }), { level: 1, n: 2 });
  assert.equal(pointOrdinal({ level: 1, label: 'I.' }).n, 1);
  assert.equal(pointOrdinal({ level: 1, label: 'II.' }).n, 2);
  assert.equal(pointOrdinal({ level: 1, label: '壹' }).n, 1);
});

test('一中點、二中點、大寫 B 對到中點 一／二／B', () => {
  assertAnchor('一中點', 2, 1);
  assertAnchor('第一中點', 2, 1);
  assertAnchor('中點一', 2, 1);
  assertAnchor('第 1 中點', 2, 1);
  assertAnchor('1 中點', 2, 1);
  assertAnchor('二中點', 2, 2);
  assertAnchor('第二中點', 2, 2);
  assertAnchor('中點二', 2, 2);
  assertAnchor('大寫 B', 2, 2);
  assertAnchor('大寫B', 2, 2);
  assertAnchor('大 B', 2, 2);
  assertAnchor('大B', 2, 2);
  assertAnchor('B 中點', 2, 2);
  assertAnchor('中點 B', 2, 2);
  assertAnchor('中點A', 2, 1);
  assert.equal(pointOrdinal({ level: 2, label: '一' }).n, 1);
  assert.equal(pointOrdinal({ level: 2, label: '二' }).n, 2);
  assert.equal(pointOrdinal({ level: 2, label: 'A.' }).n, 1);
  assert.equal(pointOrdinal({ level: 2, label: 'B.' }).n, 2);
});

test('一小點、阿拉伯數字 1 對到小點 1', () => {
  for (const s of [
    '一小點', '第一小點', '小點一', '第 1 小點', '1 小點', '小點 1',
    '阿拉伯數字一', '阿拉伯數字 1', '數字 1', '數字一',
  ]) assertAnchor(s, 3, 1);
  assertAnchor('二小點', 3, 2);
  assertAnchor('阿拉伯數字二', 3, 2);
  assert.equal(pointOrdinal({ level: 3, label: '1' }).n, 1);
  assert.equal(pointOrdinal({ level: 3, label: '1.' }).n, 1);
  assert.equal(pointOrdinal({ level: 3, label: '2.' }).n, 2);
});

test('小寫 a、小 a、lowercase a 對到第四層 a', () => {
  assertAnchor('小寫 a', 4, 1);
  assertAnchor('小 a', 4, 1);
  assertAnchor('小點 a', 4, 1);
  assertAnchor('第 a 點', 4, 1);
  assertAnchor('小寫ｂ', 4, 2);
  assertAnchor('lowercase a', 4, 1);
  assertAnchor('little b', 4, 2);
  assert.equal(pointOrdinal({ level: 4, label: 'a' }).n, 1);
  assert.equal(pointOrdinal({ level: 4, label: 'a.' }).n, 1);
  assert.equal(pointOrdinal({ level: 4, label: 'ａ' }).n, 1);
});

test('英文與英翻中口說編號：Roman numeral、major point、capital、point 1', () => {
  assertAnchor('Roman numeral one', 1, 1);
  assertAnchor('Roman numeral I', 1, 1);
  assertAnchor('Roman one', 1, 1);
  assertAnchor('Roman two', 1, 2);
  assertAnchor('first major point', 1, 1);
  assertAnchor('major point one', 1, 1);
  assertAnchor('major point 1', 1, 1);
  assertAnchor('major point II', 1, 2);
  assertAnchor('the second major point', 1, 2);
  assertAnchor('sub-point A', 2, 1);
  assertAnchor('capital B', 2, 2);
  assertAnchor('point C', 2, 3);
  assertAnchor('letter A', 2, 1);
  assertAnchor('first sub-point', 2, 1);
  assertAnchor('number one', 3, 1);
  assertAnchor('number 1', 3, 1);
  assertAnchor('sub-point 1', 3, 1);
  assertAnchor('point 1', 3, 1);
  assertAnchor('arabic number two', 3, 2);
});

test('三一神、第一章、第一節、只有一個、羅馬書、兩大點 不會誤判', () => {
  for (const s of [
    '三一神',
    '這是三一神的啓示',
    '第一章',
    '我們來看第一章',
    '第一節',
    '羅馬書一章',
    '羅馬一章',
    '只有一個',
    '只有一個神',
    '這一個經綸',
    '兩大點',
    '今天有兩個大點',
    '大家一同來看',
    '小朋友',
  ]) assertNoAnchor(s);
});

test('只唸「現在我們來到二大點」也能對齊到 貳，不必重疊綱要用詞', () => {
  const points = [
    { level: 1, label: '壹', text: '神的經綸與神聖的分賜' },
    { level: 1, label: '貳', text: '神聖的分賜為着產生召會' },
  ];
  const units = [
    { t: '今天我們來看這篇信息。' },
    { t: '現在我們來到一大點。' },
    { t: '這裏講一些經歷。' },
    { t: '現在我們來到二大點。' },
  ];
  const al = align(points, units, { threshold: 0.7 });
  assert.equal(al[0].unit, 1);
  assert.ok(al[0].score >= SPOKEN_ANCHOR_SCORE);
  assert.equal(al[1].unit, 3);
  assert.ok(al[1].score >= SPOKEN_ANCHOR_SCORE);
});

test('口說編號加綱要關鍵字時分數高於只唸編號', () => {
  const pt = { level: 1, label: '壹', text: '神的經綸與神聖的分賜' };
  const only = align([pt], [{ t: '現在我們來到一大點。' }])[0].score;
  const both = align([pt], [{ t: '現在我們來到一大點，就是神的經綸與神聖的分賜。' }])[0].score;
  assert.ok(only >= SPOKEN_ANCHOR_SCORE);
  assert.ok(both > only, `同時唸編號與關鍵字應更高：only=${only} both=${both}`);
});

test('父層範圍隔離：一大點之後的一小點不會錯配到二大點底下的 1.', () => {
  const points = [
    { level: 1, label: '壹', text: '神的經綸' },
    { level: 2, label: '一', text: '經綸的目標' },
    { level: 3, label: '1', text: '神成為人' },
    { level: 1, label: '貳', text: '神聖的分賜' },
    { level: 2, label: '一', text: '分賜的意義' },
    { level: 3, label: '1', text: '分賜的結果' },
  ];
  const units = [
    { t: '弟兄們，我們先來看引言。' },
    { t: '現在來到一大點。' },
    { t: '一中點，我們先看目標。' },
    { t: '現在來看一小點。' },
    { t: '這裏還有一些說明，還沒換大點。' },
    { t: '現在我們來到二大點。' },
    { t: '一中點講分賜的意義。' },
    { t: '阿拉伯數字一，我們來看分賜的結果。' },
  ];
  const al = align(points, units, { threshold: 0.7 });
  assert.deepEqual(al.map(a => a.unit), [1, 2, 3, 5, 6, 7]);
  // 壹底下的小點 1 不可吃到二大點之後的「阿拉伯數字一」
  assert.equal(al[2].unit, 3);
  assert.notEqual(al[2].unit, 7);
  assert.equal(al[5].unit, 7);
});

test('英文綱要：Roman numeral one、capital A、point 1、major point two', () => {
  const points = [
    { level: 1, label: 'I.', text: 'The divine economy' },
    { level: 2, label: 'A.', text: 'The goal of the economy' },
    { level: 3, label: '1.', text: 'God becoming man' },
    { level: 1, label: 'II.', text: 'The divine dispensing' },
  ];
  const units = [
    { t: 'Let us come to Roman numeral one.' },
    { t: 'Now we look at capital A.' },
    { t: 'Here is point 1 in this section.' },
    { t: 'Now we come to the second major point.' },
  ];
  const al = align(points, units, { threshold: 0.7 });
  assert.deepEqual(al.map(a => a.unit), [0, 1, 2, 3]);
});

test('看羅馬數字三能對到 參；羅馬一章不能當大點', () => {
  assertAnchor('看羅馬數字三，我們往前。', 1, 3);
  assertNoAnchor('看羅馬一章，我們往前。');
  const points = [
    { level: 1, label: '壹', text: '引言' },
    { level: 1, label: '貳', text: '本論' },
    { level: 1, label: '參', text: '應用' },
  ];
  const units = [
    { t: '先來一大點。' },
    { t: '再來二大點。' },
    { t: '看羅馬數字三。' },
  ];
  const al = align(points, units);
  assert.deepEqual(al.map(a => a.unit), [0, 1, 2]);
});

test('spokenFence 在二大點處截斷壹的子孫搜尋', () => {
  const points = [
    { level: 1, label: '壹', text: '甲' },
    { level: 3, label: '1', text: '細節甲' },
    { level: 1, label: '貳', text: '乙' },
    { level: 3, label: '1', text: '細節乙' },
  ];
  const units = [
    { t: '一大點開始。' },
    { t: '一些補充，沒有唸小點。' },
    { t: '現在來到二大點。' },
    { t: '一小點在這裏。' },
  ];
  const al = align(points, units);
  assert.equal(al[0].unit, 0);
  assert.ok(al[1].unit >= 1 && al[1].unit <= 2, '壹底下的 1. 應放在壹與貳之間，不可跨到二大點後的一小點');
  assert.notEqual(al[1].unit, 3, '壹底下的 1. 不應跨到二大點後的一小點');
  assert.equal(al[2].unit, 2);
  assert.equal(al[3].unit, 3);
});

test('candidates 會把唸到編號的那一句排在前面', () => {
  const pt = { level: 1, label: '貳', text: '神聖的分賜為着產生召會' };
  const units = [
    { t: '完全不相干的一句話。' },
    { t: '現在我們來到二大點。' },
    { t: '另外一句也沒有關係。' },
  ];
  const c = candidates(pt, units, 3);
  assert.equal(c[0].i, 1);
  assert.ok(c[0].score >= SPOKEN_ANCHOR_SCORE);
});

test('兩大點只是數量，不會被當成第二大點', () => {
  assert.equal(hasAnchor('今天信息有兩大點', 1, 2), false);
  assert.equal(spokenBonus({ level: 1, label: '貳', text: '乙' }, '今天信息有兩大點'), 0);
});
