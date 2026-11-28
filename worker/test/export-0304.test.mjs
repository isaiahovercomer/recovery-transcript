import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseOutlineRows } from '../../js/outline-parse.js';
import { blocksToHtml, blocksToText, parseOutline } from '../../js/doc.js';
import { pointLabelGap, pointLabelIndent } from '../../js/point-label.js';
import {
  stripExportAnnotations, applyParticleZhu, prepareExportBlocks, prepareExportText, docxRFonts,
} from '../../js/export-prep.js';
import { reflowOverSplitParas, translationText } from '../../js/merge-source.js';
import {
  transcriptUnits, coalesceQuotedUnits, snapAlignmentStarts, quoteBalance,
  compareTranscriptCoverage,
} from '../../js/merge-bounds.js';
import { align } from '../../js/align.js';
import { layoutDocument, approximateMeasure } from '../../js/pdf-export.js';

test('中點十一至十四：頓號或空格都能解析，編號與內文分開', () => {
  const src = `貳　在雅歌二章
十一、我們必須憑神的靈事奉
十二　我們必須不信靠自己
十三、人的驕傲必使他卑下
十四 靈裏卑微的必得尊榮`;
  const pts = parseOutlineRows(src).filter(r => r.k === 'point');
  assert.deepEqual(pts.map(p => [p.level, p.label, p.text]), [
    [1, '貳', '在雅歌二章'],
    [2, '十一', '我們必須憑神的靈事奉'],
    [2, '十二', '我們必須不信靠自己'],
    [2, '十三', '人的驕傲必使他卑下'],
    [2, '十四', '靈裏卑微的必得尊榮'],
  ]);
});

test('英文 1. / a. 綱要不會被中文層級規則吃掉', () => {
  const rows = parseOutlineRows('I. The economy\nA. The goal\n1. God becoming man\na. In life');
  const pts = rows.filter(r => r.k === 'point');
  assert.deepEqual(pts.map(p => [p.level, p.label, p.text]), [
    [1, 'I.', 'The economy'],
    [2, 'A.', 'The goal'],
    [3, '1.', 'God becoming man'],
    [4, 'a.', 'In life'],
  ]);
});

test('編號與內文之間有空格或全形空格；十一的懸掛縮排比「一」寬', () => {
  assert.equal(pointLabelGap('貳'), '　');
  assert.equal(pointLabelGap('十二'), '　');
  assert.equal(pointLabelGap('1.'), ' ');
  assert.equal(pointLabelGap('a.'), ' ');
  const one = pointLabelIndent(2, '一');
  const twelve = pointLabelIndent(2, '十二');
  assert.ok(twelve.hanging > one.hanging - 0.001, `十二 hanging ${twelve.hanging} 應不小於 一 ${one.hanging}`);
  assert.ok(twelve.hanging >= 2.4, `十二 hanging 應容下兩字加間距，實際 ${twelve.hanging}`);

  const blocks = parseOutline('貳　在雅歌\n十二　我們必須憑神的靈事奉');
  const html = blocksToHtml(blocks);
  assert.match(html, /<span class="lab">十二　<\/span><span class="pt-body">/);
  assert.match(html, /<span class="lab">貳　<\/span>/);
  const text = blocksToText(blocks);
  assert.match(text, /十二　我們必須/);
  assert.match(text, /貳　在雅歌/);
  assert.doesNotMatch(text, /十二我們/);
});

test('匯出去掉核對狀態，保留書名、篇名、頁碼與引文', () => {
  const src = '《倪柝聲文集》第四十二冊，《會議、信息與交通（二）：一九三六年十月廈門特會》（第四十五篇：干犯聖所的罪孽〔兩處符合〕，標題符合，第三六〇頁）我們不必為結果擔心……（已出版中文原文待核對）';
  const out = stripExportAnnotations(src);
  assert.match(out, /《倪柝聲文集》第四十二冊/);
  assert.match(out, /會議、信息與交通/);
  assert.match(out, /第四十五篇：干犯聖所的罪孽/);
  assert.match(out, /第三六〇頁/);
  assert.match(out, /我們不必為結果擔心/);
  assert.doesNotMatch(out, /兩處符合/);
  assert.doesNotMatch(out, /標題符合/);
  assert.doesNotMatch(out, /待核對/);
  const en = stripExportAnnotations('> The quote [published English text to be verified]');
  assert.equal(en.trim(), '> The quote');
});

test('助詞着改著，着實／着急／着地（詞）不改', () => {
  assert.equal(applyParticleZhu('帶着、為着、撫着、藉着、得着'), '帶著、為著、撫著、藉著、得著');
  assert.equal(applyParticleZhu('着實是這樣，不要着急，先着手辦理。'), '着實是這樣，不要着急，先着手辦理。');
  assert.equal(applyParticleZhu('着地要穩。'), '着地要穩。');
  assert.equal(applyParticleZhu('兩腳着地。'), '兩腳着地。');
  assert.equal(applyParticleZhu('摸着地就起來。'), '摸著地就起來。');
  assert.equal(applyParticleZhu('沉着應付，不要着迷。'), '沉着應付，不要着迷。');
  assert.equal(applyParticleZhu('著作與顯著仍是著'), '著作與顯著仍是著');
});

test('prepareExportBlocks 同時清核對說明並改助詞着，不改原物件', () => {
  const blocks = [{ k: 'quote', runs: [{ t: '為着主的恢復〔兩處符合〕（已出版中文原文待核對）' }] }];
  const out = prepareExportBlocks(blocks);
  assert.equal(out[0].runs[0].t, '為著主的恢復');
  assert.equal(blocks[0].runs[0].t, '為着主的恢復〔兩處符合〕（已出版中文原文待核對）');
});

test('docx 楷體 rFonts 同時寫 eastAsia、ascii、hAnsi', () => {
  const f = docxRFonts('標楷體', { kind: 'kai' });
  assert.equal(f.eastAsia, '標楷體');
  assert.equal(f.ascii, 'DFKai-SB');
  assert.equal(f.hAnsi, 'DFKai-SB');
  const body = docxRFonts('新細明體');
  assert.equal(body.eastAsia, '新細明體');
  assert.equal(body.ascii, 'Times New Roman');
});

test('譯文若逐句空行切開，會接成段落；經文段不合併', () => {
  const src = [
    '基督的佳偶蒙了呼召。',
    '我們需要留意這個呼召。',
    '這不是人的想法。',
    '~ 雅歌二章八節',
    '下一段開始說到經歷。',
    '我們要學習答應。',
  ].join('\n\n');
  const out = reflowOverSplitParas(src);
  assert.match(out, /基督的佳偶蒙了呼召。我們需要留意這個呼召。這不是人的想法。/);
  assert.match(out, /~ 雅歌二章八節/);
  assert.match(out, /下一段開始說到經歷。我們要學習答應。/);
  const p = { translation: { chunks: [src] } };
  assert.equal(translationText(p), out.trim());
});

test('引號中的分號不斷成兩句，對齊切分會移到引號關閉之後', () => {
  const spoken = '箴言二十九章二十三節：『人的驕傲必使他卑下；靈裏卑微的，必得尊榮。』這是很寶貝的話。下一點我們來看事奉。';
  const units = transcriptUnits(spoken);
  const quote = units.find(u => /箴言二十九章/.test(u.t));
  assert.ok(quote, '應有引文單位');
  assert.match(quote.t, /人的驕傲必使他卑下；靈裏卑微的，必得尊榮。』/);
  assert.doesNotMatch(quote.t, /^靈裏卑微的/);
  assert.ok(quoteBalance(quote.t) <= 0);

  const mid = units.findIndex(u => /箴言二十九章/.test(u.t));
  const fake = [
    { j: 0, unit: 0, score: 1 },
    { j: 1, unit: mid + 1, score: 0.8, manual: false },
  ];
  // 若有人把起點設在引文後的下一句，本來就對；把起點設在引文中間才需要修正
  const splitUnits = [
    { t: '前面的話。' },
    { t: '箴言二十九章二十三節：『人的驕傲必使他卑下；' },
    { t: '靈裏卑微的，必得尊榮。』這是很寶貝的話。' },
    { t: '下一點我們來看事奉。' },
  ];
  const snapped = snapAlignmentStarts([
    { j: 0, unit: 0, score: 1 },
    { j: 1, unit: 2, score: 0.9 },
  ], splitUnits);
  assert.equal(snapped[1].unit, 3, '切分應移到引號關閉之後');
  assert.equal(snapped[1].snapped, true);
  const manual = snapAlignmentStarts([{ j: 1, unit: 2, score: 1, manual: true }], splitUnits);
  assert.equal(manual[0].unit, 2, '手動起點不改');
});

function mergeLike(outlineText, transcriptText) {
  const points = parseOutline(outlineText).filter(b => b.k === 'point')
    .map(b => ({ text: b.runs.map(r => r.t).join(''), level: b.level, label: b.label }));
  const units = transcriptUnits(transcriptText);
  const al = snapAlignmentStarts(align(points, units, { threshold: 0.7 }), units);
  const startOf = new Map();
  al.forEach(a => { if (a.unit >= 0) startOf.set(a.unit, a.j); });
  const owner = new Array(units.length).fill(-1);
  let cur = -1;
  for (let u = 0; u < units.length; u++) { if (startOf.has(u)) cur = startOf.get(u); owner[u] = cur; }
  const blocks = [];
  const pushed = new Set();
  const pushGroup = (j, point) => {
    if (point) blocks.push({ k: 'point', level: point.level, label: point.label, runs: [{ t: point.text }] });
    const list = units.filter((_, i) => owner[i] === j);
    let curPi = null, curB = null;
    for (const u of list) {
      if (u.pi !== curPi || !curB) { curB = { k: 'p', level: point ? point.level : 0, runs: [] }; blocks.push(curB); curPi = u.pi; }
      curB.runs.push({ t: (u.head || '') + u.t });
    }
    pushed.add(j);
  };
  pushGroup(-1, null);
  points.forEach((pt, j) => pushGroup(j, pt));
  return { blocks, units, al };
}

test('合併結果不會丢掉逐字稿句子，切在引號中間的片段會留在同一點', () => {
  const outline = `貳　學習
十二　我們必須謙卑
十三　靈裏卑微的必得尊榮`;
  const text = [
    '先來看第十二中點。',
    '箴言二十九章二十三節：『人的驕傲必使他卑下；靈裏卑微的，必得尊榮。』',
    '這是很寶貝的話。',
    '現在來看第十三中點。',
    '我們要學習卑微。',
  ].join('');
  const { blocks, units } = mergeLike(outline, text);
  const cov = compareTranscriptCoverage(text, blocks);
  assert.equal(cov.missingChars, 0, `不應遺漏：${JSON.stringify(cov.missingSnippets)}`);
  assert.equal(cov.sourceChars, cov.mergedChars, `字數應對上 source=${cov.sourceChars} merged=${cov.mergedChars}`);
  const body = blocks.filter(b => b.k === 'p').map(b => b.runs.map(r => r.t).join(''));
  const withQuote = body.find(t => /人的驕傲必使他卑下/.test(t));
  assert.ok(withQuote && /必得尊榮。』/.test(withQuote), '整段引文應在同一段落');
  const thirteen = blocks.findIndex(b => b.k === 'point' && b.label === '十三');
  const twelve = blocks.findIndex(b => b.k === 'point' && b.label === '十二');
  assert.ok(twelve >= 0 && thirteen > twelve);
  const under12 = blocks.slice(twelve + 1, thirteen).filter(b => b.k === 'p').map(b => b.runs.map(r => r.t).join('')).join('');
  const under13 = blocks.slice(thirteen + 1).filter(b => b.k === 'p').map(b => b.runs.map(r => r.t).join('')).join('');
  assert.match(under12, /人的驕傲必使他卑下；靈裏卑微的，必得尊榮/);
  assert.doesNotMatch(under13, /^靈裏卑微的/);
  assert.equal(units.filter(u => /人的驕傲/.test(u.t)).length, 1);
});

test('PDF 大點標題不在頁尾切成兩截，並與後文同頁', () => {
  const blocks = [];
  for (let i = 0; i < 42; i++) {
    blocks.push({ k: 'p', runs: [{ t: `這是用來把第一頁填滿的段落內容，讓後面的大點靠近頁尾。${i}` }] });
  }
  blocks.push({
    k: 'point', level: 1, label: '貳',
    runs: [{ t: '在雅歌二章八節至三章五節，基督的佳偶蒙基督呼召，要從她的自滿中出來。' }],
  });
  blocks.push({ k: 'p', level: 1, runs: [{ t: '所以我們需要留意這個呼召，不要忽略主的聲音。' }] });
  const laid = layoutDocument(blocks, { paper: 'A4', measure: approximateMeasure });
  const titleItems = [];
  laid.pages.forEach((page, pi) => {
    for (const it of page) {
      if (it.type === 'line' && (it.parts || []).some(p => p.t === '貳')) titleItems.push({ pi, it });
    }
  });
  assert.ok(titleItems.length, '應找到大點 貳');
  const pageIdx = titleItems[0].pi;
  assert.ok(titleItems.every(t => t.pi === pageIdx), '標題各行必須在同一頁');
  const page = laid.pages[pageIdx];
  const titleY = Math.min(...titleItems.map(t => t.it.y));
  const bodyAfter = page.some(it => it.type === 'line' && it.y > titleY && (it.parts || []).some(p => /留意這個呼召/.test(p.t || '')));
  assert.ok(bodyAfter, '標題後面的內文應跟標題在同一頁，不可把標題孤在頁尾');
});
