import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseOutline, blocksToText, blocksToHtml } from '../../js/doc.js';
import { align } from '../../js/align.js';
import {
  transcriptUnits, snapAlignmentStarts, assembleMergedBlocks,
  transcriptPlainFromBlocks, sourceTranscriptPlain, outlinePointsFromBlocks,
} from '../../js/merge-bounds.js';
import { reflowMergedBlocks } from '../../js/merge-source.js';
import { prepareExportBlocks, applyParticleZhu, keepOutputBlocks, stripExportAnnotations } from '../../js/export-prep.js';
import { layoutDocument, approximateMeasure } from '../../js/pdf-export.js';

function mergeAll(outlineText, transcriptText) {
  const ob = parseOutline(outlineText);
  const points = ob.filter(b => b.k === 'point').map(b => ({
    text: b.runs.map(r => r.t).join(''), level: b.level, label: b.label,
  }));
  const units = transcriptUnits(transcriptText);
  const al = snapAlignmentStarts(align(points, units, { threshold: 0.7 }), units);
  const blocks = reflowMergedBlocks(assembleMergedBlocks(ob, units, al));
  return { ob, points, units, al, blocks, exported: prepareExportBlocks(blocks) };
}

function norm(s) {
  return applyParticleZhu(String(s || '')).replace(/[\s　]/g, '');
}

function assertIntact(source, blocks, points, label) {
  const src = norm(sourceTranscriptPlain(source));
  const editor = norm(transcriptPlainFromBlocks(blocks));
  const exported = norm(transcriptPlainFromBlocks(prepareExportBlocks(blocks)));
  assert.equal(editor, src, `${label}：合併編輯畫面漏了或改了逐字稿`);
  assert.equal(exported, src, `${label}：匯出 blocks 漏了或改了逐字稿`);
  const html = blocksToHtml(prepareExportBlocks(blocks));
  const htmlPlain = norm(html
    .replace(/<div class="d-pt\b[\s\S]*?<\/div>/g, '')
    .replace(/<div class="d-(?:subject|msgno|msgtitle|reading|verses|doctitle)\b[\s\S]*?<\/div>/g, '')
    .replace(/<h1\b[\s\S]*?<\/h1>/g, '')
    .replace(/<[^>]+>/g, ''));
  assert.equal(htmlPlain, src, `${label}：列印／HTML 去掉綱要點後應與來源逐字稿相同`);
  const kept = keepOutputBlocks(prepareExportBlocks(blocks));
  assert.equal(norm(transcriptPlainFromBlocks(kept)), src, `${label}：發佈過濾後漏了逐字稿`);
  const outPts = outlinePointsFromBlocks(blocks);
  assert.equal(outPts.length, points.length, `${label}：綱要點數量不對，得到 ${outPts.map(p => p.label).join(',')}`);
  outPts.forEach((p, i) => {
    assert.equal(p.label, points[i].label, `${label}：第 ${i} 點標號應是 ${points[i].label}`);
  });
  const ready = prepareExportBlocks(blocks);
  const laid = layoutDocument(ready, { paper: 'A4', measure: approximateMeasure });
  const pdfText = norm(layoutPlain(laid));
  for (const b of ready) {
    if (!['p', 'speaker', 'quote', 'verse', 'heading'].includes(b.k)) continue;
    const t = norm((b.runs || []).map(r => r.t).join(''));
    if (t.length >= 4) assert.ok(pdfText.includes(t), `${label}：PDF 排版缺少「${t.slice(0, 24)}」`);
  }
}



function layoutPlain(laid) {
  const parts = [];
  for (const page of laid.pages || []) {
    for (const it of page) {
      if (it && it.type === 'line') parts.push((it.parts || []).map(r => r.t || '').join(''));
    }
  }
  return parts.join('');
}

test('強制不變量：沒有高比例符合的點仍依序插入，逐字稿一字不漏、順序不變', () => {
  const outline = `壹　愛慕基督是起點
一　願祂用口與我親嘴
二　這是完全沒有講到的隱藏經綸
三　我們必須與主同行`;
  const src = [
    '我們來看第一大點，愛慕基督是起點。',
    '第一中點，願祂用口與我親嘴。這裏有許多的說明，反覆講愛慕。',
    '繼續補充第一中點的內容。再多說一些相關的經歷。',
    '再舉一個愛慕的例子。又一段關於愛慕的話。還有一層應用。',
    '再一段說明。最後補充。',
    '第三中點，我們必須與主同行。這是末了的應用。',
  ].join('');
  const { blocks, points, al, exported } = mergeAll(outline, src);
  assert.ok(al[2].unit >= 0, '自動對齊的二應有起點');
  assert.ok(al[2].unit > al[1].unit && al[2].unit <= al[3].unit, '二應放在一與三之間');
  assertIntact(src, blocks, points, '低信心插入的點');
  const i2 = blocks.findIndex(b => b.k === 'point' && b.label === '二');
  const i3 = blocks.findIndex(b => b.k === 'point' && b.label === '三');
  assert.ok(i2 >= 0 && i3 > i2, '二應出現在三之前');
  const text = blocksToText(exported);
  assert.match(text, /二　這是完全沒有講到的隱藏經綸/);
  assert.match(text, /再一段說明。最後補充/);
  assert.match(text, /第三中點，我們必須與主同行/);
});

test('強制不變量：手動選「這點沒有念到」仍不放逐字內容，且一字不漏', () => {
  const outline = `壹　愛慕基督是起點
一　願祂用口與我親嘴
二　這是完全沒有講到的隱藏經綸
三　我們必須與主同行`;
  const src = [
    '我們來看第一大點，愛慕基督是起點。',
    '第一中點，願祂用口與我親嘴。這裏有許多的說明，反覆講愛慕。',
    '繼續補充第一中點的內容。再多說一些相關的經歷。',
    '第三中點，我們必須與主同行。這是末了的應用。',
  ].join('');
  const ob = parseOutline(outline);
  const points = ob.filter(b => b.k === 'point').map(b => ({
    text: b.runs.map(r => r.t).join(''), level: b.level, label: b.label,
  }));
  const units = transcriptUnits(src);
  const al = snapAlignmentStarts(align(points, units, { threshold: 0.7, overrides: { 2: -1 } }), units);
  const blocks = reflowMergedBlocks(assembleMergedBlocks(ob, units, al));
  const exported = prepareExportBlocks(blocks);
  assert.equal(al[2].unit, -1, '手動跳過應保持未對上');
  assertIntact(src, blocks, points, '手動未念到的點');
  const i2 = blocks.findIndex(b => b.k === 'point' && b.label === '二');
  const i3 = blocks.findIndex(b => b.k === 'point' && b.label === '三');
  assert.ok(i2 >= 0 && i3 === i2 + 1, '手動未對上的二應緊接在三之前');
  const under2 = blocks.slice(i2 + 1, i3).filter(b => b.k === 'p' || b.k === 'speaker');
  assert.equal(under2.length, 0, '手動未對上的點不應被硬塞逐字內容');
  assert.match(blocksToText(exported), /二　這是完全沒有講到的隱藏經綸/);
});

test('強制不變量：重複出現的句子都保留，不因重複判定刪減', () => {
  const outline = '壹　基督是生命';
  const src = '基督是生命。我們再說一次，基督是生命。這兩句都要留下。';
  const { blocks, points } = mergeAll(outline, src);
  assertIntact(src, blocks, points, '重複句');
  const body = transcriptPlainFromBlocks(blocks);
  const n = body.split('基督是生命').length - 1;
  assert.ok(n >= 2, `應出現兩次，實際 ${n}：${body}`);
});

test('強制不變量：綱要縮寫念法與完整句都保留，不刪掉任何一句', () => {
  const outline = '十二　我們必須不信靠自己的智慧和能力，只信靠主';
  const src = '先來看第十二中點，我們必須不信靠自己的智慧和能力……。我們必須不信靠自己的智慧和能力，只信靠主。這是很重要的。';
  const { blocks, points } = mergeAll(outline, src);
  assertIntact(src, blocks, points, '綱要縮寫');
  const body = transcriptPlainFromBlocks(blocks);
  assert.match(body, /智慧和能力……/);
  assert.match(body, /只信靠主/);
});

test('強制不變量：引文跨點時整段引文仍在稿內，後一點從口說起，逐字稿完整', () => {
  const outline = `十二　我們必須謙卑
十三　靈裏卑微的必得尊榮`;
  const src = [
    '先來看第十二中點。',
    '箴言二十九章二十三節：『人的驕傲必使他卑下；靈裏卑微的，必得尊榮。』這是很寶貝的話。',
    '現在來看第十三中點。我們要學習卑微。',
  ].join('');
  const { blocks, points, al } = mergeAll(outline, src);
  assertIntact(src, blocks, points, '引文跨點');
  const i13 = blocks.findIndex(b => b.k === 'point' && b.label === '十三');
  const under13 = blocks.slice(i13 + 1).map(b => (b.runs || []).map(r => r.t).join('')).join('');
  assert.doesNotMatch(under13, /^靈裏卑微的，必得尊榮/);
  assert.match(under13, /第十三中點/);
  const all = transcriptPlainFromBlocks(blocks);
  assert.match(all, /人的驕傲必使他卑下；靈裏卑微的，必得尊榮。』/);
});

test('強制不變量：經文段與小標也是逐字稿的一部分，不可漏掉', () => {
  const outline = '壹　神的愛';
  const src = '## 禱告\n\n~ 約三16\n\n我們愛你，因為你先愛我們。主，謝謝你。';
  const { blocks, points } = mergeAll(outline, src);
  assertIntact(src, blocks, points, '經文與小標');
  const kinds = new Set(blocks.map(b => b.k));
  assert.ok(kinds.has('heading') && kinds.has('verse') && kinds.has('point'));
});

test('匯出不會從逐字稿正文去掉「標題符合」這類核對用語；只從引文去掉核對標記', () => {
  const spoken = [{ k: 'p', runs: [{ t: '講者說，這一點的標題符合當時的感覺。' }] }];
  const out = prepareExportBlocks(spoken);
  assert.match(out[0].runs[0].t, /標題符合/);
  const quote = [{ k: 'quote', runs: [{ t: '為着主的恢復〔兩處符合〕（已出版中文原文待核對）' }] }];
  const q = prepareExportBlocks(quote);
  assert.equal(q[0].runs[0].t, '為著主的恢復');
  assert.equal(stripExportAnnotations('標題符合'), '');
});

test('發佈過濾保留沒有標題正文的綱要點，不丢掉未對上的點', () => {
  const blocks = [
    { k: 'point', level: 2, label: '二', runs: [] },
    { k: 'point', level: 2, label: '三', runs: [{ t: '我們必須與主同行' }] },
    { k: 'p', level: 2, runs: [{ t: '這是應用。' }] },
  ];
  const kept = keepOutputBlocks(blocks);
  assert.equal(kept.filter(b => b.k === 'point').length, 2);
  assert.equal(kept[0].label, '二');
});
