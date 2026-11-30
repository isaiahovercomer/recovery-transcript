// 0.30.32／1.24.0：綱目第四層 a、b、c（ａｂｃ）對上講者說的「第一分點／第二分點／第三分點」，
// 也能靠緊接的經文整塊內容對上；翻譯提示跟著綱目的點走（含 a、b、c）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseOutline } from '../../js/doc.js';
import { transcriptUnits, assembleMergedBlocks, snapAlignmentStarts } from '../../js/merge-bounds.js';
import { align, candidates, parseSpokenAnchors, pointIsQuoted } from '../../js/align.js';
import { P, outlineGuide } from '../../js/prompts.js';

const OUTLINE = `肆　我們要過信靠的日子
4　信靠主的生活是不可少的；我們要無依無靠的靠著祂到一個地步。
ａ　「百姓阿，你們當時時信靠祂，在祂面前傾心吐意；神是我們的避難所」—詩六二8。
ｂ　「求你使我清晨得聽你的慈愛，因我信靠你。求你使我知道當行的路」—詩一四三8。
ｃ　「信靠耶和華的人，好像錫安山，永遠存在，總不動搖」—詩一二五1。
5　我們要學習信靠主。`;

const SPEECH = (withNumbers = true) => `信靠主的生活是不可少的，我們要無依無靠的靠著祂。這柱子不像煙柱那樣，還有幾分威嚴。這是誰呢？${withNumbers ? '第一分點。' : ''}

~ 百姓阿，你們當時時信靠祂，在祂面前傾心吐意；神是我們的避難所。〔細拉〕（詩六二8）

我們要時時信靠祂，我說的是真的靠著祂。${withNumbers ? '第二分點。' : ''}

~ 求你使我清晨得聽你的慈愛，因我信靠你。求你使我知道當行的路，因我的心仰望你。（詩一四三8）

早晨就要信靠祂，這節我已經讀過了。${withNumbers ? '第三分點。' : ''}

~ 信靠耶和華的人，好像錫安山，永遠存在，總不動搖。（詩一二五1）

所以我們要學習信靠主。`;

function run(text) {
  const ob = parseOutline(OUTLINE);
  const points = ob.filter(b => b.k === 'point').map(b => ({ text: b.runs.map(r => r.t).join(''), level: b.level, label: b.label }));
  const units = transcriptUnits(text);
  const al = snapAlignmentStarts(align(points, units, { threshold: 0.7 }), units);
  const blocks = assembleMergedBlocks(ob, units, al);
  return { points, units, al, blocks };
}
const txt = b => b.runs.map(r => r.t).join('');

/** 每個 a／b／c 標題後面第一個經文整塊，必須是它自己引的那一節 */
function assertLettersBeforeOwnVerse(blocks) {
  const want = { a: '百姓阿', b: '求你使我清晨', c: '信靠耶和華的人' };
  for (const [lab, head] of Object.entries(want)) {
    const at = blocks.findIndex(b => b.k === 'point' && b.label === lab);
    assert.ok(at >= 0, `找不到 ${lab} 點`);
    assert.equal(blocks.filter(b => b.k === 'point' && b.label === lab).length, 1, `${lab} 點只能出現一次`);
    const next = blocks.slice(at + 1).find(b => b.k !== 'point' && b.k !== 'verses' && txt(b).includes('（詩'));
    assert.ok(next && txt(next).startsWith(head), `${lab} 點後面應該接「${head}…」，實際：${next && txt(next).slice(0, 20)}`);
  }
}

test('「第一分點／第二小分點／分點三／a 分點」都對到第四層 a、b、c', () => {
  const has = (t, n) => parseSpokenAnchors(t).some(a => a.level === 4 && a.n === n);
  for (const t of ['第一分點。', '第一個分點', '第一小分點', '一小分點', 'a分點', 'ａ分點', '第１分點']) assert.ok(has(t, 1), t);
  for (const t of ['第二分點', '第二小分點', '分點二。', '分點 b，', '第二份點']) assert.ok(has(t, 2), t);
  assert.ok(has('分點三', 3) && has('第三分點。', 3));
});

test('「十分點出」「一部分點」「百分點」「充分點明」「這個分點一定」不是編號', () => {
  for (const t of ['他十分點出這事', '一部分點出來', '只差三個百分點', '充分點明了', '這個分點一定要看', '第一部分點題']) {
    assert.equal(parseSpokenAnchors(t).filter(a => a.level === 4).length, 0, t);
  }
});

test('講者說「第N分點」：a、b、c 標題插在那一句，各接自己的經文，不重複', () => {
  const { al, blocks } = run(SPEECH(true));
  const [, p4, a, b, c] = al;
  assert.equal(p4.unit, 0);
  for (const r of [a, b, c]) assert.ok(r.score >= 0.9, JSON.stringify(r));
  assert.ok(a.unit < b.unit && b.unit < c.unit);
  assertLettersBeforeOwnVerse(blocks);
});

test('沒說「第N分點」：綱目點本身是經文，直接對上念出來的經文整塊（高信心）', () => {
  const { al, units, blocks } = run(SPEECH(false));
  for (const r of al.slice(2, 5)) {
    assert.ok(r.score >= 0.9 && !r.weak, JSON.stringify(r));
    assert.ok(units[r.unit].block, `起點應該是經文整塊本身：${units[r.unit].t.slice(0, 12)}`);
  }
  assertLettersBeforeOwnVerse(blocks);
});

test('經文整塊只在內容像的時候當起點：不相干的點不會被搬到經文前面', () => {
  const ob = parseOutline(`壹　召會是基督的身體\n一　我們要在身體裏配搭`);
  const points = ob.filter(b => b.k === 'point').map(b => ({ text: b.runs.map(r => r.t).join(''), level: b.level, label: b.label }));
  const units = transcriptUnits(`召會是基督的身體，這是第一件事。\n\n~ 信靠耶和華的人，好像錫安山，永遠存在，總不動搖。（詩一二五1）\n\n我們要在身體裏配搭，不是單獨。`);
  const al = align(points, units, { threshold: 0.7 });
  assert.equal(al[0].unit, 0);
  assert.equal(al[1].unit, 2);
  assert.equal(candidates(points[1], units, 3).find(c => c.i === 1).score, 0);
});

test('pointIsQuoted：綱目點是經文引號開頭才算', () => {
  assert.ok(pointIsQuoted('「百姓阿，你們當時時信靠祂」—詩六二8。'));
  assert.ok(pointIsQuoted('『信靠耶和華的人』—詩一二五1'));
  assert.ok(!pointIsQuoted('信靠主的生活是不可少的—詩六二8。'));
});

test('逐字稿完整：合併後講者的話一句都沒少', () => {
  const { units, blocks } = run(SPEECH(true));
  const out = blocks.filter(b => b.k !== 'point' && b.k !== 'verses').map(txt).join('');
  for (const u of units) assert.ok(out.includes(u.t.slice(0, 12)), u.t);
});

test('翻譯提示：跟著綱目的點走，a、b、c 譯成「第一分點」…', () => {
  const sys = P.translate('en2zh', 'g', OUTLINE);
  assert.ok(sys.includes('【綱目】') && sys.includes('百姓阿，你們當時時信靠祂'));
  assert.ok(sys.includes('第一分點') && sys.includes('a＝第一分點') && sys.includes('跟著綱目的點走'));
  // 中文綱目、譯成英文：不附全文，但編號照層級譯，第一分點＝point lowercase a
  const en = P.translate('zh2en', 'g', OUTLINE);
  assert.ok(!en.includes('【綱目】'));
  assert.ok(en.includes('point lowercase a') && en.includes('第一分點'));
  assert.ok(parseSpokenAnchors('Now point lowercase a.').some(x => x.level === 4 && x.n === 1));
  assert.equal(outlineGuide('en2zh', ''), '');
});
