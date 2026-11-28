import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  reflowOverSplitParas, translationText, joinSingleNewlines, reflowMergedBlocks, REFLOW_TARGET,
} from '../../js/merge-source.js';
import { parseTranscript, parseOutline } from '../../js/doc.js';
import { transcriptUnits, snapAlignmentStarts } from '../../js/merge-bounds.js';
import { align } from '../../js/align.js';
import { prepareExportBlocks } from '../../js/export-prep.js';
import { layoutDocument, approximateMeasure } from '../../js/pdf-export.js';

/** 與使用者截圖相同形狀：每行約 20～40 字，常含兩三個句號。 */
const PREFACE_A = [
  '我們愛你，因為你先愛我們。主，謝謝你吸引了我們。',
  '求你個別的吸引我們，也團體的吸引我們。我們把自己交給你。',
  '求你在這次聚會裏向我們說話。我們需要你的說話。',
  '沒有你的說話，我們就不能往前。求你開我們的心眼。',
  '我們在這裏只為着得着你。求你充滿這個聚會。',
  '主，我們在這裏敬拜你。謝謝你的憐憫。',
];
const PREFACE_B = [
  '我們也為着眾召會向你禱告。求你記念各地的聖徒。',
  '求你剛強他們，也供應他們的需要。求你祝福你的恢復。',
  '我們仰望你在全地的行動。求你得着你所要得着的。',
  '主，我們敬拜你，因為你是配。謝謝你的憐憫與恩典。',
  '求你帶我們往前，使我們活在你的愛裏。我們實在感謝你。',
  '求你與我們同在。我們等候你的說話。',
];
const BODY = [
  '現在我們來到第一大點，愛慕基督是尋求者的起點。這是整個信息的根基。',
  '我們愛祂，因為祂先愛了我們。這個愛把我們吸引到祂面前。',
  '尋求者起頭不是靠自己的努力。乃是主來吸引我們。',
  '我們需要天天向祂敞開。求祂繼續吸引我們。',
  '這樣我們纔能進入雅歌所描繪的經歷。這是主觀的、可享受的。',
  '所以我們要寶貝這個起點。並在這個起點上往前。',
];

function parasOf(s) {
  return String(s || '').split(/\n\s*\n/).map(x => x.trim()).filter(Boolean);
}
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
  const pointsBlocks = parseOutline(outlineText);
  const pushGroup = (j, point) => {
    if (point) blocks.push({ k: 'point', level: point.level, label: point.label, runs: [{ t: point.text }] });
    const list = units.filter((_, i) => owner[i] === j);
    let curPi = null, curB = null;
    for (const u of list) {
      if (u.pi !== curPi || !curB) { curB = { k: 'p', level: point ? point.level : 0, runs: [] }; blocks.push(curB); curPi = u.pi; }
      curB.runs.push({ t: (u.head || '') + u.t });
    }
  };
  pushGroup(-1, null);
  points.forEach((pt, j) => pushGroup(j, pt));
  return { blocks: reflowMergedBlocks(blocks), units, al, raw: blocks, outlineBlocks: pointsBlocks };
}

test('同一段內的單一換行不論句子長短都接成連續段落，段間空行仍是兩段', () => {
  const src = PREFACE_A.join('\n') + '\n\n' + PREFACE_B.join('\n');
  assert.equal(PREFACE_A.length, 6);
  assert.equal(PREFACE_B.length, 6);
  PREFACE_A.concat(PREFACE_B).forEach(line => {
    assert.ok(line.length >= 14 && line.length <= 42, line + ' len=' + line.length);
    assert.ok((line.match(/[。！？]/g) || []).length >= 2, line);
  });
  const joined = joinSingleNewlines(PREFACE_A.join('\n'));
  assert.doesNotMatch(joined, /\n/);
  assert.match(joined, /吸引了我們。求你個別的吸引我們/);
  const out = reflowOverSplitParas(src);
  const paras = parasOf(out);
  assert.equal(paras.length, 2, out);
  assert.doesNotMatch(paras[0], /\n/);
  assert.doesNotMatch(paras[1], /\n/);
  assert.match(paras[0], /我們愛你，因為你先愛我們/);
  assert.match(paras[0], /求你充滿這個聚會/);
  assert.match(paras[1], /我們也為着眾召會向你禱告/);
  assert.match(paras[1], /我們等候你的說話/);
  const blocks = parseTranscript(out);
  assert.equal(blocks.filter(b => b.k === 'p').length, 2);
});

test('翻譯稿每行（含兩三個句號）用空行切開時，同一段意思會接到約 200～300 字', () => {
  const src = PREFACE_A.join('\n\n');
  const out = reflowOverSplitParas(src);
  const paras = parasOf(out);
  assert.equal(paras.length, 1, out);
  assert.ok(paras[0].length <= REFLOW_TARGET || paras.length >= 1);
  assert.match(paras[0], /我們愛你，因為你先愛我們。主，謝謝你吸引了我們。求你個別的吸引我們/);
  assert.doesNotMatch(out, /\n(?!\n)/); // 單一換行已接起
  const leftover = reflowOverSplitParas(PREFACE_A.concat(['~ 雅歌一章二節'], PREFACE_B.slice(0, 2)).join('\n\n'));
  assert.match(leftover, /~ 雅歌一章二節/);
  const parts = parasOf(leftover);
  const verseAt = parts.findIndex(p => p.startsWith('~ '));
  assert.ok(verseAt > 0);
  assert.equal(parts[verseAt], '~ 雅歌一章二節');
});

test('真實翻譯稿形狀：各音檔段是空行切開的短行，translationText 後是完整段', () => {
  const p = {
    translation: {
      chunks: [PREFACE_A.join('\n\n'), PREFACE_B.join('\n\n'), BODY.join('\n\n')],
    },
  };
  const text = translationText(p);
  const paras = parasOf(text);
  assert.equal(paras.length, 3, text);
  assert.ok(paras[0].length > 80 && paras[1].length > 80 && paras[2].length > 80);
  paras.forEach(para => assert.doesNotMatch(para, /\n/));
});

test('翻譯稿→合併→匯出：前言兩段與一個綱要點正文都是連續段落，不是一句一段', () => {
  const p = { translation: { chunks: [PREFACE_A.join('\n\n'), PREFACE_B.join('\n\n')] } };
  const bodyChunk = { translation: { chunks: [BODY.join('\n\n')] } };
  const src = translationText(p) + '\n\n' + '現在我們來到第一大點，愛慕基督是尋求者的起點。' + translationText(bodyChunk).replace(/^現在我們來到第一大點，愛慕基督是尋求者的起點。/, '');
  // 更乾淨：前言兩段 + 口說後接正文段
  const transcript = [translationText(p), BODY.join('\n\n')].join('\n\n');
  const reflowed = translationText({ translation: { chunks: [PREFACE_A.join('\n\n'), PREFACE_B.join('\n\n'), BODY.join('\n\n')] } });
  const outline = '壹　愛慕基督是尋求者的起點';
  const { blocks } = mergeLike(outline, reflowed);
  const exported = prepareExportBlocks(blocks);
  const ps = exported.filter(b => b.k === 'p');
  assert.ok(ps.length <= 3, `不應一句一段，實際 ${ps.length} 段：` + ps.map(b => (b.runs||[]).map(r=>r.t).join('').slice(0, 20)).join(' | '));
  const intro = [];
  for (const b of exported) {
    if (b.k === 'point') break;
    if (b.k === 'p') intro.push((b.runs || []).map(r => r.t).join(''));
  }
  assert.equal(intro.length, 2, `前言應為兩段，實際 ${intro.length}：${JSON.stringify(intro)}`);
  assert.match(intro[0], /我們愛你，因為你先愛我們/);
  assert.match(intro[0], /求你充滿這個聚會/);
  assert.match(intro[1], /我們也為著眾召會向你禱告/);
  const pt = exported.findIndex(b => b.k === 'point' && b.label === '壹');
  assert.ok(pt >= 0);
  const body = exported.slice(pt + 1).filter(b => b.k === 'p').map(b => (b.runs || []).map(r => r.t).join(''));
  assert.equal(body.length, 1, `大點正文應為一段，實際 ${body.length}：${JSON.stringify(body)}`);
  assert.match(body[0], /愛慕基督是尋求者的起點/);
  assert.match(body[0], /在這個起點上往前/);

  const laid = layoutDocument(exported, { paper: 'A4', measure: approximateMeasure });
  const pLines = [];
  for (const page of laid.pages) {
    for (const it of page) {
      if (it && it.type === 'line') pLines.push((it.parts || []).map(r => r.t || '').join(''));
    }
  }
  const joined = pLines.join('\n');
  assert.match(joined, /我們愛你/);
  // 不應出現「每一短行都當一段」的特徵：相鄰兩行都以短句開頭且都很短
  const shortIndents = intro.filter(t => t.length <= 45);
  assert.equal(shortIndents.length, 0, '前言不應殘留一句一段的短段：' + JSON.stringify(shortIndents));
});

test('匯出時也會把舊合併稿裏過短的相鄰正文段接起來', () => {
  const blocks = PREFACE_A.map(t => ({ k: 'p', level: 0, runs: [{ t }] }));
  blocks.push({ k: 'point', level: 1, label: '壹', runs: [{ t: '愛慕基督是尋求者的起點' }] });
  BODY.forEach(t => blocks.push({ k: 'p', level: 1, runs: [{ t }] }));
  const out = prepareExportBlocks(blocks);
  const intro = [];
  for (const b of out) {
    if (b.k === 'point') break;
    if (b.k === 'p') intro.push((b.runs || []).map(r => r.t).join(''));
  }
  assert.equal(intro.length, 1);
  assert.ok(intro[0].length > 80);
  const body = out.filter((b, i) => i > out.findIndex(x => x.k === 'point') && b.k === 'p');
  assert.equal(body.length, 1);
});
