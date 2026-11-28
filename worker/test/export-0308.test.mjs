import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseOutline, blocksToText } from '../../js/doc.js';
import { align, candidates, candidateWindow, isParagraphStart, scoreAt } from '../../js/align.js';
import {
  transcriptUnits, snapAlignmentStarts, assembleMergedBlocks,
  transcriptPlainFromBlocks, sourceTranscriptPlain,
} from '../../js/merge-bounds.js';
import { reflowMergedBlocks } from '../../js/merge-source.js';
import { prepareExportBlocks, applyParticleZhu } from '../../js/export-prep.js';

const TITLE = '我們乃是在這樣調和的靈裏，有分於並經歷基督的復活；';

function pts() {
  return [
    { level: 1, label: '肆', text: '調和的靈' },
    { level: 2, label: '一', text: '關於調和之靈的經歷' },
    { level: 3, label: '6', text: '復活的實際乃是那是靈的基督' },
    { level: 2, label: '二', text: TITLE },
    { level: 1, label: '伍', text: '為著基督的身體' },
  ];
}

function sampleUnits() {
  return [
    { t: '所以，我想請大家看第一篇綱目的第二點。', pi: 0 },
    { t: '所以，這神聖的電，就是神聖的能力。', pi: 1 },
    { t: '我們來到第四大點，調和的靈。', pi: 2 },
    { t: '先看第一中點，關於調和之靈的經歷。', pi: 3 },
    { t: '第六小點，復活的實際乃是那是靈的基督。', pi: 4 },
    { t: '這裏繼續說明復活的實際。', pi: 4 },
    { t: '然而，這個決定，這個個人的決定，是由那靈來執行的。', pi: 5 },
    { t: '第四中點：' + TITLE, pi: 6 },
    { t: '這復活使我們能與十字架是一。', pi: 6 },
    { t: '說『我想要』是出於自己。', pi: 7 },
    { t: '但說『我揀選』是出於那靈。', pi: 7 },
    { t: '第五大點，為著基督的身體。', pi: 8 },
    { t: '身體的建造需要我們活在調和的靈裏。', pi: 8 },
  ];
}

test('標題 100% 符合時，口說「第四中點」與綱要「二」不一致仍應對上，不得標成未念到', () => {
  const us = sampleUnits();
  const res = align(pts(), us, { threshold: 0.7 });
  const mid = res[3];
  const titleAt = us.findIndex(u => u.t.includes('第四中點：') && u.t.includes('調和的靈裏'));
  assert.ok(titleAt >= 0);
  assert.ok(scoreAt(pts()[3], us, titleAt) >= 0.99, `標題句應為 100%，實際 ${scoreAt(pts()[3], us, titleAt)}`);
  assert.equal(mid.unit, titleAt, `二應對上「第四中點：…」那一句，實際 ${JSON.stringify(res)}`);
  assert.ok(mid.score >= 0.99, `分數應為高符合，實際 ${mid.score}`);
  assert.ok(res[2].unit < mid.unit && mid.unit < res[4].unit, '二須在小點 6 與伍之間');
});

test('前一點是手動起點時，標題高符合仍應落在前後點之間', () => {
  const us = sampleUnits();
  const six = us.findIndex(u => u.t.includes('第六小點'));
  const wu = us.findIndex(u => u.t.includes('第五大點'));
  const res = align(pts(), us, { threshold: 0.7, overrides: { 2: six } });
  assert.equal(res[2].unit, six);
  assert.ok(res[2].manual);
  const titleAt = us.findIndex(u => u.t.includes('第四中點：'));
  assert.equal(res[3].unit, titleAt, `手動 6 之後仍應對上標題句，實際 ${JSON.stringify(res)}`);
  assert.ok(res[3].unit > six && res[3].unit < wu);
  assert.equal(res[4].unit, wu);
});

test('即使後面還有中點「四」，標題高符合的「二」也應拿到「第四中點：我們乃是…」這一句', () => {
  const points = [
    ...pts().slice(0, 4),
    { level: 2, label: '三', text: '復活使我們能與十字架是一' },
    { level: 2, label: '四', text: '我們要說我揀選而不是我想要' },
    pts()[4],
  ];
  const us = sampleUnits();
  const res = align(points, us, { threshold: 0.7 });
  const titleAt = us.findIndex(u => u.t.includes('第四中點：'));
  assert.equal(res[3].unit, titleAt, `二應保有標題句，不可讓後面的四憑口說編號搶走，實際 ${JSON.stringify(res)}`);
  assert.ok(res[5].unit >= 0 && res[5].unit >= res[3].unit, '四仍應放在二之後');
  assert.ok(res[5].unit <= res[6].unit);
});

test('改起點候選只列上一點之後、下一點之前，不含整份稿的其他句子', () => {
  const us = sampleUnits();
  const res = align(pts(), us, { threshold: 0.7 });
  const { lo, hi } = candidateWindow(res, 3, us.length);
  assert.ok(lo > res[2].unit && hi === res[4].unit, `視窗應是 (6, 伍)，實際 lo=${lo} hi=${hi} res=${JSON.stringify(res)}`);
  const cands = candidates(pts()[3], us, 8, { alignment: res, index: 3 });
  assert.ok(cands.length, '範圍內應有候選');
  for (const c of cands) {
    assert.ok(c.i >= lo && c.i < hi, `候選 ${c.i}「${c.t}」超出前後點範圍 ${lo}..${hi}`);
    assert.ok(!c.t.includes('第一篇綱目的第二點'), '不應列出範圍外的「第一篇…第二點」');
    assert.ok(!c.t.includes('這神聖的電'), '不應列出範圍外的前言');
    assert.ok(!c.t.includes('第五大點'), '不應列出下一點起點本身或之後');
  }
  const title = cands.find(c => c.t.includes('第四中點：'));
  assert.ok(title, '範圍內的標題句應出現在候選中');
  assert.ok(title.score >= 0.99, `標題句應為 100%，實際 ${title.score}`);
  const lead = cands.find(c => c.t.startsWith('然而，這個決定'));
  if (lead) assert.ok(lead.score < 0.95, `前一句不應因視窗含到標題而得到 100%，實際 ${lead.score}`);
});

test('沒有高比例符合時，放在範圍內最相近的段落開頭，不切斷段落', () => {
  const points = [
    { level: 1, label: '壹', text: '愛慕基督是起點' },
    { level: 2, label: '一', text: '願祂用口與我親嘴' },
    { level: 2, label: '二', text: '這是完全沒有講到的隱藏經綸與獨特的職事' },
    { level: 1, label: '貳', text: '在基督裏得滿足' },
  ];
  const us = [
    { t: '我們來看第一大點，愛慕基督是起點。', pi: 0 },
    { t: '第一中點，願祂用口與我親嘴。', pi: 1 },
    { t: '這裏繼續說愛慕的經歷，還有許多補充。', pi: 1 },
    { t: '下一段開始講一些別的應用。', pi: 2 },
    { t: '再補一句與此中點無關的話。', pi: 2 },
    { t: '第二大點，在基督裏得滿足。', pi: 3 },
  ];
  const res = align(points, us, { threshold: 0.7 });
  assert.equal(res[1].unit, 1);
  assert.equal(res[3].unit, 5);
  assert.ok(res[2].unit > 1 && res[2].unit <= 5, `二應在一與貳之間，實際 ${JSON.stringify(res)}`);
  assert.notEqual(res[2].unit, -1);
  assert.ok(isParagraphStart(us, res[2].unit) || res[2].unit === 5, '低信心起點須是段落開頭，或放在下一點之前');
  assert.notEqual(res[2].unit, 2, '不應切在同一段的第二句');
});

test('範圍內完全沒有段落開頭時，起點放在下一點之前（同一單位）', () => {
  const points = [
    { level: 2, label: '一', text: '願祂用口與我親嘴' },
    { level: 2, label: '二', text: '這是完全沒有講到的隱藏經綸與獨特的職事' },
    { level: 2, label: '三', text: '我們必須與主同行' },
  ];
  const us = [
    { t: '第一中點，願祂用口與我親嘴。', pi: 0 },
    { t: '同一段裏繼續說親嘴的經歷。', pi: 0 },
    { t: '還是這一段，沒有新的段首。', pi: 0 },
    { t: '第三中點，我們必須與主同行。', pi: 1 },
  ];
  const res = align(points, us, { threshold: 0.7 });
  assert.equal(res[0].unit, 0);
  assert.equal(res[2].unit, 3);
  assert.equal(res[1].unit, 3, `沒有段首時二應與三同一起點，實際 ${JSON.stringify(res)}`);
  assert.ok(res[1].weak || res[1].score < 0.5, '這種安置應標成低信心');
});

test('手動選「這點沒有念到」仍然可以未對上', () => {
  const us = sampleUnits();
  const res = align(pts(), us, { threshold: 0.7, overrides: { 3: -1 } });
  assert.equal(res[3].unit, -1);
  assert.ok(res[3].manual);
  assert.ok(res[2].unit >= 0 && res[4].unit >= 0);
});

test('合併後逐字稿完整：自動插入低信心點與標題高符合點都不刪字', () => {
  const outline = `肆　調和的靈
一　關於調和之靈的經歷
6　復活的實際乃是那是靈的基督
二　${TITLE}
伍　為著基督的身體`;
  const src = sampleUnits().map(u => u.t).join('');
  const ob = parseOutline(outline);
  const points = ob.filter(b => b.k === 'point').map(b => ({
    text: b.runs.map(r => r.t).join(''), level: b.level, label: b.label,
  }));
  const units = transcriptUnits(src);
  const al = snapAlignmentStarts(align(points, units, { threshold: 0.7 }), units);
  const blocks = reflowMergedBlocks(assembleMergedBlocks(ob, units, al));
  const norm = s => applyParticleZhu(String(s || '')).replace(/[\s　]/g, '');
  assert.equal(norm(transcriptPlainFromBlocks(blocks)), norm(sourceTranscriptPlain(src)));
  const i2 = blocks.findIndex(b => b.k === 'point' && b.label === '二');
  const i5 = blocks.findIndex(b => b.k === 'point' && b.label === '伍');
  assert.ok(i2 >= 0 && i5 > i2);
  assert.match(blocksToText(prepareExportBlocks(blocks)), /第四中點：我們乃是在這樣調和的靈裏/);
  const mid = al.find((_, j) => points[j].label === '二');
  assert.ok(mid.unit >= 0);
  assert.ok(units[mid.unit].t.includes('第四中點：'));
});
