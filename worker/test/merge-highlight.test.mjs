import { readAppSource } from './helpers/app-source.mjs';
// 0.30.32：第 4 步合併預覽色塊、改起點的「往上一段／往下一段」。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { previewKind, pointBodyRange, mapUnitsToItems, paragraphStops, stepStop, stepperInit } from '../../js/merge-highlight.js';
import { transcriptUnits } from '../../js/merge-bounds.js';

const items = [
  { kind: 'body', text: '開頭的話。' },
  { kind: 'pt', text: '4 信靠主的生活' },
  { kind: 'body', text: '信靠主的生活是不可少的。這是誰呢？' },
  { kind: 'pt', text: 'a 百姓阿' },
  { kind: 'att', text: '詩62:8 百姓阿…' },
  { kind: 'body', text: '百姓阿，你們當時時信靠祂。' },
  { kind: 'body', text: '我們要時時信靠祂。' },
  { kind: 'pt', text: 'b 求你' },
];

test('previewKind：綱目點、綱目附列經文、其他都算逐字稿', () => {
  assert.equal(previewKind('d-pt l4 al-hl-pt'), 'pt');
  assert.equal(previewKind('d-verses l4'), 'att');
  assert.equal(previewKind('d-verse ind4'), 'body');
  assert.equal(previewKind('d-p ind3'), 'body');
});

test('pointBodyRange：第 j 點的標題與底下段落（不含綱目附列經文，到下一點為止）', () => {
  assert.deepEqual(pointBodyRange(items, 0), { head: 1, body: [2] });
  assert.deepEqual(pointBodyRange(items, 1), { head: 3, body: [5, 6] });
  assert.deepEqual(pointBodyRange(items, 2), { head: 7, body: [] });
  assert.deepEqual(pointBodyRange(items, 9), { head: -1, body: [] });
});

test('mapUnitsToItems：逐字稿每一句對到預覽裏的段落，依原順序', () => {
  const units = [{ t: '開頭的話。' }, { t: '信靠主的生活是不可少的。' }, { t: '這是誰呢？' }, { t: '百姓阿，你們當時時信靠祂。', block: { runs: [{ t: '百姓阿，你們當時時信靠祂。' }] } }, { t: '我們要時時信靠祂。' }, { t: '找不到的句子。' }];
  assert.deepEqual(mapUnitsToItems(units, items), [0, 2, 2, 5, 6, -1]);
});

test('同一句話出現兩次時，對到依序的那一次', () => {
  const its = [{ kind: 'body', text: '阿們。阿們。' }, { kind: 'pt', text: '1' }, { kind: 'body', text: '阿們。' }];
  assert.deepEqual(mapUnitsToItems([{ t: '阿們。' }, { t: '阿們。' }, { t: '阿們。' }], its), [0, 0, 2]);
});

test('paragraphStops／stepStop：一段一段往上往下，到頭停住', () => {
  const units = transcriptUnits('第一段第一句。第一段第二句。\n\n~ 經文整塊。（詩六二8）\n\n第三段。\n\n第四段第一句。第四段第二句。');
  const stops = paragraphStops(units, 0, units.length);
  assert.deepEqual(stops.map(u => units[u].t.slice(0, 4)), ['第一段第', '經文整塊', '第三段。', '第四段第']);
  assert.equal(stepStop(stops, stops[1], 1), stops[2]);
  assert.equal(stepStop(stops, stops[1], -1), stops[0]);
  assert.equal(stepStop(stops, stops[0], -1), stops[0]);
  assert.equal(stepStop(stops, stops[3], 1), stops[3]);
  // 起點在段落中間：往上回到這一段開頭
  assert.equal(stepStop(stops, 1, -1), stops[0]);
  assert.equal(stepStop(stops, 1, 1), stops[1]);
});

test('stepperInit：只在前後點之間走；起點用目前對到的那一句所在的段落', () => {
  const units = transcriptUnits('甲段。\n\n乙段一。乙段二。\n\n丙段。\n\n丁段。\n\n戊段。');
  const al = [{ j: 0, unit: 0 }, { j: 1, unit: 2 }, { j: 2, unit: 4 }];
  const st = stepperInit(al, 1, units);
  assert.equal(st.lo, 1);
  assert.equal(st.hi, 4);
  assert.deepEqual(st.stops, [1, 3]);
  assert.equal(st.cur, 1, '乙段二在段中間，起點退回乙段開頭');
  const none = stepperInit([{ j: 0, unit: 0 }, { j: 1, unit: -1 }, { j: 2, unit: 4 }], 1, units);
  assert.equal(none.cur, 1);
});

test('app.js：點左邊綱目點會標色塊；改起點有往上一段／往下一段與預覽', () => {
  const src = readAppSource();
  assert.match(src, /hl\.showPoint\(a\.j\)/);
  assert.match(src, /'往上一段'/);
  assert.match(src, /'往下一段'/);
  assert.match(src, /cls: 'pick-start'/);
  const css = readFileSync(new URL('../../css/app.css', import.meta.url), 'utf8');
  for (const c of ['.al-hl', '.al-hl-pick', '.modal.pick-start']) assert.ok(css.includes(c), c);
  const sw = readFileSync(new URL('../../sw.js', import.meta.url), 'utf8');
  assert.ok(sw.includes("'js/merge-highlight.js'"));
});

test('0.30.36：previewKind 把總題、篇題、讀經等標頭算成 head（不參與逐字稿對應）', () => {
  assert.equal(previewKind('d-doctitle'), 'head');
  assert.equal(previewKind('d-subject'), 'head');
  assert.equal(previewKind('d-msgno'), 'head');
  assert.equal(previewKind('d-msgtitle'), 'head');
  assert.equal(previewKind('d-reading'), 'head');
  assert.equal(previewKind('d-p ind3'), 'body');
});

test('0.30.36：前面有總題、讀經、附列經文等很多標頭時，第一句仍對得到（以前全部是 -1，改起點看不到金色色塊）', () => {
  const its = [
    { kind: 'head', text: '總題：神聖的分賜' },
    { kind: 'head', text: '第一篇' },
    { kind: 'head', text: '享受基督' },
    { kind: 'head', text: '讀經：約一1～4' },
    ...Array.from({ length: 6 }, (_, i) => ({ kind: 'att', text: `約一${i + 1} 太初有話…` })),
    { kind: 'pt', text: '壹 神的經綸' },
    { kind: 'att', text: '弗一10 為著時期滿足時的經綸…' },
    { kind: 'body', text: '弟兄姊妹，我們今天來看神的經綸。' },
    { kind: 'body', text: '神的經綸就是神的家庭行政。' },
  ];
  const units = [{ t: '弟兄姊妹，我們今天來看神的經綸。' }, { t: '神的經綸就是神的家庭行政。' }];
  assert.deepEqual(mapUnitsToItems(units, its), [12, 13]);
});

test('0.30.36：附列經文、標頭的文字和逐字稿一樣時，也不會被當成逐字稿段落', () => {
  const its = [
    { kind: 'att', text: '百姓阿，你們當時時信靠祂。' },
    { kind: 'head', text: '百姓阿，你們當時時信靠祂。' },
    { kind: 'body', text: '百姓阿，你們當時時信靠祂。' },
  ];
  assert.deepEqual(mapUnitsToItems([{ t: '百姓阿，你們當時時信靠祂。' }], its), [2]);
});
