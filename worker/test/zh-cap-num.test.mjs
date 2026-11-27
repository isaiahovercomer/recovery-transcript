import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseZhCap, ZH_CAP_CHARS, ZH_L1_RE } from '../../js/zh-cap-num.js';
import { parseOutlineRows } from '../../js/outline-parse.js';
import { collectPoints, pickNavItems } from '../../js/outline-nav.js';
import { align, pointOrdinal, parseSpokenAnchors, SPOKEN_ANCHOR_SCORE } from '../../js/align.js';

// 明確用碼位，避免「參／叁／参」在編輯時被折成同一個字
const SAN = '\u53C1';   // 叁
const CAN = '\u53C3';   // 參
const JIAN = '\u53C2';  // 参
const YI = '\u53C4';    // 叄
const CAN2 = '\u53C5';  // 叅
const ER_SIM = '\u8D30'; // 贰
const ER_VAR = '\u8CAE'; // 貮
const LU_SIM = '\u9646'; // 陆

test('所有「三」的大寫異體與簡體都讀成 3；贰／貮＝2，陆＝6', () => {
  for (const ch of [CAN, SAN, JIAN, YI, CAN2]) {
    assert.equal(parseZhCap(ch), 3, `${ch} U+${ch.codePointAt(0).toString(16).toUpperCase()} 應為 3`);
    assert.ok(ZH_CAP_CHARS.includes(ch), `${ch} 應在 ZH_CAP_CHARS`);
    assert.equal(parseZhCap('拾' + ch), 13);
  }
  assert.equal(parseZhCap('參'), 3);
  assert.equal(parseZhCap('貳'), 2);
  assert.equal(parseZhCap(ER_SIM), 2);
  assert.equal(parseZhCap(ER_VAR), 2);
  assert.equal(parseZhCap('陸'), 6);
  assert.equal(parseZhCap(LU_SIM), 6);
  assert.equal(parseZhCap('壹'), 1);
  assert.equal(parseZhCap('肆'), 4);
  assert.equal(parseZhCap('拾'), 10);
  assert.equal(parseZhCap('拾壹'), 11);
});

test('ZH_L1_RE 能辨識「叁　…」與「叁、…」，也能辨識參／参／叄／叅', () => {
  for (const ch of [CAN, SAN, JIAN, YI, CAN2]) {
    for (const line of [`${ch}　神聖的分賜`, `${ch} 神聖的分賜`, `${ch}、神聖的分賜`, `${ch}、 神聖的分賜`]) {
      const m = line.match(ZH_L1_RE);
      assert.ok(m, `應辨識：${line}`);
      assert.equal(m[1], ch);
    }
  }
  assert.equal('三一神'.match(ZH_L1_RE), null);
  assert.equal('第一章'.match(ZH_L1_RE), null);
});

const FULL_OUTLINE = `# 範例特會
## 信息
壹　神的經綸
　一　經綸的目標
　　1　神成為人
貳　神聖的啟示
　一　啟示的內容
${SAN}　神聖的分賜
　一　分賜的意義
　　1　分賜的結果
肆　神人的生活
　一　生活的實際
`;

test('完整綱要：壹、貳、叁（U+53C1）、肆 都能解析為連續的大點，其下中點／小點歸屬正確', () => {
  const rows = parseOutlineRows(FULL_OUTLINE);
  const points = rows.filter(r => r.k === 'point');
  assert.deepEqual(points.map(p => [p.level, p.label, p.text]), [
    [1, '壹', '神的經綸'],
    [2, '一', '經綸的目標'],
    [3, '1', '神成為人'],
    [1, '貳', '神聖的啟示'],
    [2, '一', '啟示的內容'],
    [1, SAN, '神聖的分賜'],
    [2, '一', '分賜的意義'],
    [3, '1', '分賜的結果'],
    [1, '肆', '神人的生活'],
    [2, '一', '生活的實際'],
  ]);
  assert.equal(SAN.codePointAt(0), 0x53C1);
  assert.deepEqual(pointOrdinal({ level: 1, label: SAN }), { level: 1, n: 3 });
  // 頓號形式「叁、…」同樣能解析
  const comma = parseOutlineRows(`壹、神的經綸\n貳、神聖的啟示\n${SAN}、神聖的分賜\n肆、神人的生活`);
  assert.deepEqual(comma.filter(r => r.k === 'point').map(p => [p.level, p.label, p.n ?? pointOrdinal(p)?.n, p.text]), [
    [1, '壹', 1, '神的經綸'],
    [1, '貳', 2, '神聖的啟示'],
    [1, SAN, 3, '神聖的分賜'],
    [1, '肆', 4, '神人的生活'],
  ]);
});

test('口說「第三大點／羅馬數字三／第叁大點」對到 叁，其下小點不跨到 肆', () => {
  for (const spoken of ['第三大點', '三大點', '羅馬數字三', `第${SAN}大點`, '第参大點']) {
    const hits = parseSpokenAnchors(spoken);
    assert.ok(hits.some(a => a.level === 1 && a.n === 3), `「${spoken}」應對到大點 3，實際 ${JSON.stringify(hits)}`);
  }
  const points = [
    { level: 1, label: '壹', text: '神的經綸' },
    { level: 1, label: '貳', text: '神聖的啟示' },
    { level: 1, label: SAN, text: '神聖的分賜' },
    { level: 2, label: '一', text: '分賜的意義' },
    { level: 3, label: '1', text: '分賜的結果' },
    { level: 1, label: '肆', text: '神人的生活' },
  ];
  const units = [
    { t: '先來看一大點。' },
    { t: '再來看二大點。' },
    { t: '現在我們來到第三大點。' },
    { t: '一中點講分賜的意義。' },
    { t: '一小點講分賜的結果。' },
    { t: '最後來到第四大點。' },
  ];
  const al = align(points, units, { threshold: 0.7 });
  assert.deepEqual(al.map(a => a.unit), [0, 1, 2, 3, 4, 5]);
  assert.ok(al[2].score >= SPOKEN_ANCHOR_SCORE);
  assert.equal(al[2].unit, 2, '第三大點應對到 叁');
  assert.equal(al[5].unit, 5, '肆 不可被 叁 吃掉或錯位');
  // 換成「羅馬數字三」同樣對到 叁，且後面的 肆 仍對到「第四大點」
  const units2 = [
    { t: '先來看一大點。' },
    { t: '再來看二大點。' },
    { t: '看羅馬數字三。' },
    { t: '一中點。' },
    { t: '一小點。' },
    { t: '第四大點。' },
  ];
  const al2 = align(points, units2, { threshold: 0.7 });
  assert.deepEqual(al2.map(a => a.unit), [0, 1, 2, 3, 4, 5]);
});

test('右側綱目導覽把 叁（U+53C1）辨識為大點，其下中點屬於 叁，肆 是下一個大點', () => {
  const rows = parseOutlineRows(FULL_OUTLINE);
  const blocks = rows.map(r => r.k === 'point'
    ? { k: 'point', level: r.level, label: r.label, runs: [{ t: r.text }] }
    : { k: r.k, runs: [{ t: r.text }] });
  const pts = collectPoints(blocks);
  const majors = pts.filter(p => p.kind === 'major');
  assert.deepEqual(majors.map(p => p.label), ['壹', '貳', SAN, '肆']);
  const san = majors.find(p => p.label === SAN);
  assert.ok(san);
  assert.equal(san.title, '神聖的分賜');
  const shown = pickNavItems(pts);
  assert.ok(shown.some(p => p.label === SAN && p.kind === 'major'));
  const minorsUnderSan = pts.filter(p => p.kind === 'minor' && p.index > san.index && p.index < majors[3].index);
  assert.ok(minorsUnderSan.length >= 1);
  assert.ok(minorsUnderSan.every(m => m.label === '一' || m.label === '二'));
});
