// 公開閱讀頁大點／中點偵測與動態列點規則
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  summarizeTitle, collectPoints, owningMajor, minorsOf, resolveCurrent,
  windowAround, pickNavItems, NAV_MAX_ALL, NAV_MAX_MAJORS,
} from '../../js/outline-nav.js';

const pt = (level, label, title) => ({ k: 'point', level, label, runs: [{ t: title }] });
const para = t => ({ k: 'p', runs: [{ t }] });

test('summarizeTitle：超過字數才加省略，不留下尾隨標點', () => {
  assert.equal(summarizeTitle('神的經綸'), '神的經綸');
  assert.equal(summarizeTitle('短'), '短');
  const long = '這是一段相當長的綱目標題，用來確認摘要會被截斷。';
  const s = summarizeTitle(long, 10);
  assert.equal([...s].length <= 11, true); // 10 字 + …
  assert.equal(s.endsWith('…'), true);
  assert.equal(summarizeTitle('這是很長的標題，還有下文要被截斷', 8), '這是很長的標題…');
});

test('collectPoints：辨識中英大點／中點，略過小點與非綱目段', () => {
  const blocks = [
    { k: 'msgtitle', runs: [{ t: '篇題' }] },
    pt(1, '壹', '神的經綸與分賜'),
    para('前言'),
    pt(2, '一', '神聖的經綸'),
    pt(3, '1', '細點不進導覽'),
    pt(2, '二', '神聖的分賜'),
    pt(1, '貳', '基督的身體'),
    pt(2, '一', '一的立場'),
    pt(1, 'I.', 'The Economy of God'),
    pt(2, 'A.', 'The Divine Dispensing'),
    pt(4, 'a', '更細的點'),
  ];
  const pts = collectPoints(blocks);
  assert.deepEqual(pts.map(p => [p.index, p.kind, p.label]), [
    [1, 'major', '壹'],
    [3, 'minor', '一'],
    [5, 'minor', '二'],
    [6, 'major', '貳'],
    [7, 'minor', '一'],
    [8, 'major', 'I.'],
    [9, 'minor', 'A.'],
  ]);
  assert.equal(pts[0].title, '神的經綸與分賜');
  assert.equal(pts[0].summary, '神的經綸與分賜');
});

function many(majors, minorsEach, start = 0) {
  const blocks = [];
  const labs1 = '壹貳參肆伍陸柒捌玖拾';
  const labs2 = '一二三四五六七八九十';
  for (let i = 0; i < majors; i++) {
    blocks.push(pt(1, labs1[i] || String(i + 1), `大點${i + 1}的標題`));
    for (let j = 0; j < minorsEach; j++) {
      blocks.push(pt(2, labs2[j] || String(j + 1), `中點${i + 1}-${j + 1}`));
    }
  }
  return collectPoints(blocks);
}

test('pickNavItems：少於 2 個導覽點就不列', () => {
  assert.deepEqual(pickNavItems([]), []);
  assert.deepEqual(pickNavItems(collectPoints([pt(1, '壹', '只有一點')])), []);
});

test('pickNavItems：總數適中時大點中點全部列出', () => {
  const pts = many(3, 3); // 3 + 9 = 12
  const shown = pickNavItems(pts);
  assert.equal(shown.length, 12);
  assert.equal(shown.filter(p => p.kind === 'major').length, 3);
  assert.equal(shown.filter(p => p.kind === 'minor').length, 9);
});

test('pickNavItems：總數偏多且大點適中時，列全部大點加上目前大點底下的中點', () => {
  const pts = many(4, 6); // 4 + 24 = 28 > 18，大點 4 ≤ 12
  assert.ok(pts.length > NAV_MAX_ALL);
  const firstMajor = pts.find(p => p.kind === 'major');
  const shown = pickNavItems(pts, { currentIndex: firstMajor.index });
  const majors = shown.filter(p => p.kind === 'major');
  const minors = shown.filter(p => p.kind === 'minor');
  assert.equal(majors.length, 4);
  assert.ok(minors.length > 0 && minors.length <= 6);
  assert.ok(minors.every(m => owningMajor(pts, m).index === firstMajor.index));
  const second = pts.filter(p => p.kind === 'major')[1];
  const shown2 = pickNavItems(pts, { currentIndex: second.index });
  assert.ok(shown2.filter(p => p.kind === 'minor').every(m => owningMajor(pts, m).index === second.index));
});

test('pickNavItems：大點很多時只列大點，保持不擁擠', () => {
  const pts = many(13, 2); // 13 大點 > 12
  assert.ok(pts.filter(p => p.kind === 'major').length > NAV_MAX_MAJORS);
  const shown = pickNavItems(pts, { currentIndex: pts[0].index });
  assert.ok(shown.every(p => p.kind === 'major'));
  assert.equal(shown.length, 13);
});

test('pickNavItems：沒有大點只有中點時列中點', () => {
  const pts = collectPoints([
    pt(2, '一', '第一'),
    pt(2, '二', '第二'),
    pt(2, '三', '第三'),
  ]);
  const shown = pickNavItems(pts);
  assert.equal(shown.length, 3);
  assert.ok(shown.every(p => p.kind === 'minor'));
});

test('pickNavItems：只有中點且數量很多時，以目前位置為中心精簡列出', () => {
  const blocks = [];
  for (let i = 0; i < 30; i++) blocks.push(pt(2, String(i + 1), `中點${i + 1}`));
  const pts = collectPoints(blocks);
  const mid = pts[14];
  const shown = pickNavItems(pts, { currentIndex: mid.index });
  assert.equal(shown.length, NAV_MAX_ALL);
  assert.ok(shown.some(p => p.index === mid.index));
  assert.ok(shown.every(p => p.kind === 'minor'));
});

test('owningMajor / minorsOf / resolveCurrent / windowAround', () => {
  const pts = many(2, 2);
  const m1 = pts[0], a = pts[1], b = pts[2], m2 = pts[3];
  assert.equal(owningMajor(pts, a).index, m1.index);
  assert.equal(owningMajor(pts, m1).index, m1.index);
  assert.deepEqual(minorsOf(pts, m1).map(p => p.index), [a.index, b.index]);
  assert.equal(resolveCurrent(pts, b.index).index, b.index);
  assert.equal(resolveCurrent(pts, m2.index).index, m2.index);
  const win = windowAround(pts, b.index, 3);
  assert.equal(win.length, 3);
  assert.ok(win.some(p => p.index === b.index));
});
