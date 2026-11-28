import { test } from 'node:test';
import assert from 'node:assert/strict';
import { align, candidates, parseSpokenAnchors, parseLooseAnchors, LOOSE_ONLY_SCORE } from '../../js/align.js';
import { contentFeatures, extractAnyRefs, refsOverlap, foldText } from '../../js/align-fuzzy.js';
import { P, outlineGuide, OUTLINE_GUIDE_MAX } from '../../js/prompts.js';
import { OUTLINE, SPEECH, points, units, truth } from './fixtures/align-translated.mjs';

const U = arr => arr.map(t => ({ t }));
const P1 = (label, text, level = 1) => ({ label, text, level });

test('翻譯稿 fixture：用字不同也能對上，且不亂配', () => {
  const tr = truth();
  for (const th of [0.5, 0.7, 0.9]) {
    const res = align(points(), units(), { threshold: th });
    let hit = 0, wrong = 0;
    res.forEach((r, j) => {
      if (tr[j] >= 0) { hit++; if (r.unit !== tr[j]) wrong++; }
    });
    assert.equal(wrong, 0, `門檻 ${th}：不可有對錯的點`);
    assert.ok(hit >= 23, `門檻 ${th}：24 個有念到的點至少對上 23 個，實際 ${hit}`);
    const n = units().length;
    for (const j of tr.map((u, i) => (u < 0 ? i : -1)).filter(i => i >= 0)) {
      let lo = 0, hi = n;
      for (let k = j - 1; k >= 0; k--) if (tr[k] >= 0) { lo = tr[k] + 1; break; }
      for (let k = j + 1; k < tr.length; k++) if (tr[k] >= 0) { hi = tr[k]; break; }
      assert.ok(res[j].unit >= lo && res[j].unit <= hi, `第 ${j} 點應放在前後已念到的點之間，實際 ${res[j].unit} 範圍 ${lo}..${hi}`);
    }
  }
});

test('完全無關的逐字稿：一點都不配', () => {
  const other = U([
    '各位弟兄姊妹，今天我們來看以弗所書第三章。',
    '保羅在這裏說到基督那測不透的豐富，並且說到召會乃是神的奧秘。',
    '我們需要在內裏的人裏被那靈加強，使基督安家在我們心裏。',
    '求主憐憫我們，使我們能夠明白這一切的長闊高深。',
    '好，我們一同禱告，阿們。',
  ]);
  const res = align(points(), other, { threshold: 0.5 });
  assert.ok(res.every(r => r.unit >= 0), '自動對齊不再標未念到，無關稿也應全部放入範圍內');
  assert.ok(res.every((r, i) => i === 0 || r.unit >= res[i - 1].unit), '起點須單調不減');
  assert.ok(res.every(r => r.score < 0.7 || r.weak), '無關稿不應出現高信心誤判');
});

test('一個句子只給一點，且順序由前往後', () => {
  const pts = [P1('壹', '被基督的愛吸引而跟隨祂'), P1('貳', '被基督的愛吸引而跟隨祂'), P1('參', '安息在基督的蔭下')];
  const us = U(['我們看見被基督的愛吸引而跟隨祂的人。', '然後再看一次被基督的愛吸引而跟隨祂。', '最後安息在基督的蔭下。']);
  const res = align(pts, us, { threshold: 0.7 });
  const got = res.filter(r => r.unit >= 0).map(r => r.unit);
  assert.deepEqual(got, [...new Set(got)].sort((a, b) => a - b));
  assert.equal(res[2].unit, 2);
});

test('口說編號變體：第N個大點／中點／小點、英文 main point、大小寫字母', () => {
  const has = (t, level, n) => parseSpokenAnchors(t).some(a => a.level === level && a.n === n);
  assert.ok(has('我們來看第一個大點', 1, 1));
  assert.ok(has('第二個中點', 2, 2));
  assert.ok(has('第三個小點', 3, 3));
  assert.ok(has('the first main point', 1, 1));
  assert.ok(has('Roman numeral II', 1, 2));
  assert.ok(has('subpoint a', 2, 1));
  assert.ok(has('point one', 3, 1));
  assert.ok(has('大寫字母B', 2, 2));
  assert.ok(has('小寫字母 c', 4, 3));
  assert.equal(parseSpokenAnchors('兩大點').length, 0);
});

test('只說「第N點」「重點二」「the second point」：寬鬆編號，不誤抓「第三點鐘」', () => {
  assert.deepEqual(parseLooseAnchors('這是第三點，我們看'), [3]);
  assert.deepEqual(parseLooseAnchors('重點二'), [2]);
  assert.deepEqual(parseLooseAnchors('the second point'), [2]);
  assert.deepEqual(parseLooseAnchors('第三點鐘'), []);
  assert.deepEqual(parseLooseAnchors('第一大點'), []);
  assert.deepEqual(parseLooseAnchors('重點一個'), []);
});

test('講者念編號就直接對上，完全不看文字像不像', () => {
  const pts = [
    P1('壹', '甲乙丙丁戊己'),
    P1('一', '庚辛壬癸子丑', 2),
    P1('1', '寅卯辰巳午未', 3),
    P1('二', '申酉戌亥天地', 2),
    P1('貳', '玄黃宇宙洪荒'),
  ];
  const us = U(['前言幾句話。', '我們看第一個大點。', '接著講第一個中點，說一些別的。', '第一個小點在這裏。', '然後是第二中點。', '現在轉到第二大點。', '結尾。']);
  const res = align(pts, us, { threshold: 0.7 });
  assert.deepEqual(res.map(r => r.unit), [1, 2, 3, 4, 5]);
  assert.ok(res.every(r => r.score >= 0.9));
});

test('「第二點」沒說大中小，依目前階層順序仍能對上（有文字佐證）', () => {
  const pts = [P1('一', '基督是百合花', 2), P1('二', '基督是蘋果樹，帶來蔭庇', 2), P1('三', '基督領我們進筵宴所', 2)];
  const us = U(['先講第一點，基督是百合花。', '再來第二點，祂像蘋果樹給我們蔭庇。', '最後第三點，領我們進入筵宴所。']);
  const res = align(pts, us, { threshold: 0.7 });
  assert.deepEqual(res.map(r => r.unit), [0, 1, 2]);
  const only = align([P1('二', '毫無相干的內容在此', 2)], U(['好，第二點。', '別的。']), { threshold: 0.7 });
  assert.equal(only[0].unit, 0);
  assert.ok(only[0].score >= LOOSE_ONLY_SCORE - 1e-9);
});

test('經節出處對得上加分（中文簡稱、全稱與英文）', () => {
  const pt = P1('壹', '祂從山上跳躍而來（歌二8）');
  assert.ok(align([pt], U(['前言', '在雅歌二章八節說到良人來了，非常歡喜。', '結束']), { threshold: 0.7 })[0].unit === 1);
  assert.ok(align([pt], U(['intro', 'In Song of Songs 2:8 the beloved comes.', 'end']), { threshold: 0.7 })[0].unit === 1);
  const miss = align([pt], U(['前言', '在雅歌三章一節說到尋找。', '結束']), { threshold: 0.7 })[0];
  assert.ok(miss.unit >= 0, '自動對齊仍應放入一個起點');
  assert.ok(miss.score < 0.7, `錯誤出處不應得到高信心，實際 ${miss.score} @${miss.unit}`);
  assert.deepEqual(extractAnyRefs('see Song of Songs 2:8-3:5 and 1 Cor. 3:16').map(r => r.osis || r.book || r.b).length >= 2, true);
  assert.ok(refsOverlap(extractAnyRefs('（歌二8）'), extractAnyRefs('雅歌二章八節')));
  assert.ok(refsOverlap(extractAnyRefs('（歌二8）'), extractAnyRefs('Song 2:8')));
  assert.ok(!refsOverlap(extractAnyRefs('（歌二8）'), extractAnyRefs('雅歌二章九節')));
});

test('模糊特徵：異體字與虛字不影響', () => {
  assert.equal(foldText('祂裡著'), foldText('他裏着'));
  const a = contentFeatures('基督的愛是我們的滿足');
  const b = contentFeatures('基督之愛乃是我們滿足');
  const shared = [...a.bi].filter(g => b.bi.has(g));
  assert.ok(shared.length >= 2);
});

test('手動指定仍強制保留，改為跳過也尊重', () => {
  const pts = [P1('壹', '愛慕基督是起點'), P1('貳', '在基督裏得滿足')];
  const us = U(['我們來看愛慕基督是起點。', '無關。', '在基督裏得滿足。']);
  assert.deepEqual(align(pts, us, { threshold: 0.7, overrides: { 0: 1 } }).map(r => r.unit), [1, 2]);
  assert.deepEqual(align(pts, us, { threshold: 0.7, overrides: { 1: -1 } }).map(r => r.unit), [0, -1]);
  assert.equal(candidates(pts[1], us, 3)[0].i, 2);
});

test('翻譯提示：中文綱目附進 en2zh，語言不符不附，過長截斷', () => {
  const ol = '壹 愛慕基督乃是尋求者的起點（歌一2）\n一 願祂用口與我親嘴';
  const sys = P.translate('en2zh', 'g', ol);
  assert.ok(sys.includes('【綱目】') && sys.includes('願祂用口與我親嘴') && sys.includes('第一大點'));
  assert.ok(!P.translate('zh2en', 'g', ol).includes('【綱目】'));
  assert.ok(!P.translate('en2zh', 'g').includes('【綱目】'));
  assert.ok(P.translate('zh2en', 'g', 'I. Longing for Christ\nA. The kiss').includes('【綱目】'));
  const long = outlineGuide('en2zh', '綱'.repeat(OUTLINE_GUIDE_MAX * 2));
  assert.ok(long.length < OUTLINE_GUIDE_MAX + 800 && long.includes('以下略'));
});

test('fixture 本身合理：28 點、24 點有念到', () => {
  assert.equal(OUTLINE.length, 28);
  assert.equal(truth().filter(u => u >= 0).length, 24);
  assert.equal(SPEECH.length, units().length);
});
