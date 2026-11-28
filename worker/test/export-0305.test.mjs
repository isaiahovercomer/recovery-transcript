import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseOutlineRows, isContPunctStart, joinOutlineContinuations } from '../../js/outline-parse.js';
import { parseOutline, parseTranscript, blocksToHtml, blocksToText, refRuns } from '../../js/doc.js';
import {
  transcriptUnits, snapAlignmentStarts, compareTranscriptCoverage, coalesceQuotedUnits,
} from '../../js/merge-bounds.js';
import {
  align, parseSpokenAnchors, spokenAnchorIsPreviewOrReview, enforceMonotonicStarts,
} from '../../js/align.js';
import { wrapStyledRuns, layoutDocument, approximateMeasure } from '../../js/pdf-export.js';

const TITLE = '在雅歌二章八節至三章五節，基督的佳偶蒙基督呼召藉與十字架合一而脫離己；有三個緊要的辭。';

function P(label, text, level) {
  return { k: 'point', level, label, text, runs: [{ t: text }] };
}
function U(lines) {
  return lines.map(t => ({ t }));
}

test('綱要標題在出處或逗號後折行時接回同一點，不另起以「，」開頭的塊', () => {
  const a = parseOutlineRows(`貳　在雅歌二章八節至三章五節\n，基督的佳偶蒙基督呼召藉與十字架合一而脫離己；有三個緊要的辭。`);
  const ptsA = a.filter(r => r.k === 'point');
  assert.equal(ptsA.length, 1);
  assert.equal(ptsA[0].label, '貳');
  assert.equal(ptsA[0].text, TITLE);
  assert.equal(a.filter(r => r.k === 'text').length, 0);

  const b = parseOutlineRows(`貳　在雅歌二章八節至三章五節，\n基督的佳偶蒙基督呼召藉與十字架合一而脫離己；有三個緊要的辭。`);
  assert.equal(b.filter(r => r.k === 'point').length, 1);
  assert.equal(b[0].text, TITLE);

  const blocks = parseOutline(`貳　在雅歌二章八節至三章五節\n，基督的佳偶蒙基督呼召藉與十字架合一而脫離己；有三個緊要的辭。`);
  assert.equal(blocks.filter(x => x.k === 'point').length, 1);
  const text = blocksToText(blocks);
  assert.match(text, /貳　在雅歌二章八節至三章五節，基督的佳偶/);
  assert.doesNotMatch(text, /^，基督/m);
  const html = blocksToHtml(blocks);
  assert.match(html, /雅歌二章八節至三章五節/);
  assert.doesNotMatch(html, /d-p[^>]*>，基督/);
});

test('已結束的標題後面獨立的經節行不會被接到標題裏', () => {
  const rows = parseOutlineRows('壹　神的經綸。\n約一1\n貳　神聖的分賜。');
  const pts = rows.filter(r => r.k === 'point');
  assert.equal(pts.length, 2);
  assert.equal(pts[0].text, '神的經綸。');
  assert.ok(rows.some(r => r.k === 'text' && r.text === '約一1'));
});

test('逐字稿同一段被空行切開、下一片以「，」開頭時應接回', () => {
  const blocks = parseTranscript('我想請你們看雅歌二章九節\n\n，關於「牆壁」的註解。這是很重要的。');
  assert.equal(blocks.filter(b => b.k === 'p').length, 1);
  const t = blocks[0].runs.map(r => r.t).join('');
  assert.match(t, /雅歌二章九節，關於「牆壁」的註解/);
  assert.ok(isContPunctStart('，關於「牆壁」的註解。'));
});

test('PDF 折行：經文出處後的「，」或「；」不得出現在行首', () => {
  const titleRuns = refRuns('貳　' + TITLE, { color: '#222' });
  const bodyRuns = refRuns('我想請你們看雅歌二章九節，關於「牆壁」的註解。我們應當留意，不要落到內顧自己；並且要與十字架合一。', { color: '#222' });
  for (const width of [160, 200, 220, 240, 280, 320]) {
    for (const runs of [titleRuns, bodyRuns]) {
      const lines = wrapStyledRuns(runs, { firstWidth: width, laterWidth: width, measure: approximateMeasure });
      const texts = lines.map(l => l.map(r => r.t).join(''));
      for (const line of texts) {
        assert.doesNotMatch(line, /^[，、；：。．]/, `width=${width} 行首不應是標點：${JSON.stringify(texts)}`);
      }
    }
  }
});

test('PDF 排版含出處的段落，行首不是逗號或分號', () => {
  const title = parseOutline(`貳　在雅歌二章八節至三章五節\n，基督的佳偶蒙基督呼召藉與十字架合一而脫離己；有三個緊要的辭。`);
  const body = parseTranscript('我想請你們看雅歌二章九節，關於「牆壁」的註解。我們應當留意，不要落到內顧自己；並且要與十字架合一。');
  const laid = layoutDocument([...title, ...body], { paper: 'A4', measure: approximateMeasure });
  assert.ok(Array.isArray(laid.pages) && laid.pages.length >= 1);
  const lineTexts = [];
  for (const page of laid.pages) {
    for (const it of page) {
      if (!it || it.type !== 'line') continue;
      const s = (it.parts || []).map(r => r.t || '').join('');
      lineTexts.push(s);
      assert.doesNotMatch(s, /^[，、；：]/, `排版行首: ${JSON.stringify(lineTexts)}`);
    }
  }
  assert.ok(lineTexts.some(s => /雅歌二章八節至三章五節，/.test(s)), `出處後的逗號應留在同一行：${JSON.stringify(lineTexts)}`);
  assert.ok(title.some(b => b.k === 'point' && /雅歌二章八節至三章五節，基督的佳偶/.test((b.runs || []).map(r => r.t).join(''))));
});

test('否定的口說編號（還不是第二大點）不算錨點', () => {
  const deny = '這裏也順便題到雅歌二章八節至三章五節，只是帶過，還不是第二大點。';
  const real = '現在來到第二大點，在雅歌二章八節至三章五節，基督的佳偶蒙基督呼召。';
  assert.equal(parseSpokenAnchors(deny).length, 0, deny);
  const hits = parseSpokenAnchors(real);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].n, 2);
  assert.equal(hits[0].level, 1);
});

test('預告或回顧的口說編號不算錨點', () => {
  const preview = '我們到下一段還要來看第四中點，現在先把這一點看完。';
  const review = '我們剛剛看過第十一中點，現在繼續往前。';
  const real = '現在來看第四中點。我們必須學習與十字架合一。';
  assert.equal(parseSpokenAnchors(preview).length, 0, preview);
  assert.equal(parseSpokenAnchors(review).length, 0, review);
  const hits = parseSpokenAnchors(real);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].n, 4);
  assert.equal(hits[0].level, 2);
  assert.equal(spokenAnchorIsPreviewOrReview(preview, preview.indexOf('第四')), true);
  assert.equal(spokenAnchorIsPreviewOrReview(real, real.indexOf('第四')), false);
});

test('第四中點：預告不當作起點，真正口說才是起點', () => {
  const pts = [
    P('一', '我們必須保守自己的心', 2),
    P('二', '我們必須愛慕基督', 2),
    P('三', '我們必須脫離己', 2),
    P('四', '我們必須學習與十字架合一', 2),
  ];
  const us = U([
    '第一中點，我們必須保守自己的心。',
    '我們到下一段還要來看第四中點，現在先把第三中點看完。',
    '第三中點，我們必須脫離己。',
    '講了一些關於脫離己的話。',
    '現在來看第四中點。我們必須學習與十字架合一。',
    '這是這一點的應用。',
  ]);
  const res = align(pts, us, { threshold: 0.7 });
  assert.equal(res[0].unit, 0);
  assert.equal(res[2].unit, 2);
  assert.equal(res[3].unit, 4, `四應從真正口說起，實際 ${JSON.stringify(res)}`);
  assert.ok(res[3].unit > res[2].unit);
});

test('箴言引文拆開後仍留在第十二中點，第十三從口說起', () => {
  const pts = [
    P('十二', '我們必須謙卑', 2),
    P('十三', '靈裏卑微的必得尊榮', 2),
  ];
  const raw = [
    '先來看第十二中點，我們必須謙卑。',
    '箴言二十九章二十三節：『人的驕傲必使他卑下；靈裏卑微的，必得尊榮。』這是很寶貝的話。',
    '現在來看第十三中點。我們要學習卑微。',
  ].join('');
  const units = coalesceQuotedUnits(transcriptUnits(raw));
  const res = snapAlignmentStarts(align(pts, units, { threshold: 0.7 }), units);
  assert.ok(res[0].unit >= 0);
  assert.ok(res[1].unit > res[0].unit);
  const u13 = units[res[1].unit];
  assert.match(u13.t, /第十三中點/);
  assert.doesNotMatch(u13.t, /^靈裏卑微的/);
  const quote = units.find(u => /人的驕傲必使他卑下/.test(u.t));
  assert.ok(quote && /必得尊榮。』/.test(quote.t));
});

test('貳大點：先前順便題到相同經文出處，不可搶走後面念出標題或口說編號的起點', () => {
  const pts = [
    P('壹', '在雅歌一章，我們愛慕基督', 1),
    P('貳', TITLE, 1),
  ];
  const us = U([
    '我們來看第一大點，在雅歌一章，我們愛慕基督。',
    '這裏也順便題到雅歌二章八節至三章五節，只是帶過。',
    '還有一段說明。',
    '現在來到第二大點，在雅歌二章八節至三章五節，基督的佳偶蒙基督呼召藉與十字架合一而脫離己。',
    '我們細看這三個緊要的辭。',
  ]);
  const res = align(pts, us, { threshold: 0.7 });
  assert.equal(res[0].unit, 0);
  assert.equal(res[1].unit, 3, `貳應從第二大點口說起，實際 ${JSON.stringify(res)}`);
});

test('同一經文出處出現在不同點時，各點跟自己的口說編號走', () => {
  const pts = [
    P('一', '牆壁（歌二9）', 2),
    P('二', '窗櫺（歌二9）', 2),
  ];
  const us = U([
    '第一中點，我們來看牆壁，雅歌二章九節。',
    '牆壁是說到保護。',
    '第二中點，窗櫺也在雅歌二章九節。',
    '窗櫺是說到光照。',
  ]);
  const res = align(pts, us, { threshold: 0.7 });
  assert.equal(res[0].unit, 0);
  assert.equal(res[1].unit, 2);
});

test('沒有高比例符合的點仍放在前後點之間，不倒回去佔前一點的句子', () => {
  const pts = [
    P('一', '我們必須愛慕基督', 2),
    P('二', '這是完全沒有講到的另一件事叫做隱藏的經綸', 2),
    P('三', '我們必須與主同行', 2),
  ];
  const us = U([
    '第一中點，我們必須愛慕基督。',
    '這裏有許多的說明，反覆講愛慕。',
    '繼續補充第一中點的內容。',
    '再多說一些相關的經歷。',
    '再舉一個愛慕的例子。',
    '又一段關於愛慕的話。',
    '還有一層應用。',
    '再一段說明。',
    '最後補充。',
    '第三中點，我們必須與主同行。',
    '這是末了的應用。',
  ]);
  const res = align(pts, us, { threshold: 0.7 });
  assert.equal(res[0].unit, 0);
  assert.equal(res[2].unit, 9);
  assert.ok(res[1].unit > res[0].unit && res[1].unit <= res[2].unit, `二應放在一與三之間，實際 ${JSON.stringify(res)}`);
});

test('跨層級起點單調遞增：大點下的中點不得早於該大點', () => {
  const pts = [
    P('壹', '愛慕基督是起點', 1),
    P('一', '願祂用口與我親嘴', 2),
    P('貳', TITLE, 1),
    P('一', '我們必須保守自己的心', 2),
  ];
  const us = U([
    '第一大點，愛慕基督是起點。',
    '第一中點，願祂用口與我親嘴。',
    '這是壹下面的說明。',
    '第二大點，在雅歌二章八節至三章五節，基督的佳偶蒙基督呼召藉與十字架合一而脫離己。',
    '第一中點，我們必須保守自己的心。',
  ]);
  const res = align(pts, us, { threshold: 0.7 });
  const units = res.map(r => r.unit);
  const assigned = units.filter(u => u >= 0);
  for (let i = 1; i < assigned.length; i++) assert.ok(assigned[i] > assigned[i - 1], String(units));
  assert.equal(res[2].unit, 3);
  assert.equal(res[3].unit, 4);
  assert.ok(res[3].unit > res[2].unit);
});

test('起點優先：口說編號高於稍早的標題詞或出處', () => {
  const pts = [P('十二', '我們必須不信靠自己的智慧', 2)];
  const us = U([
    '有人題到我們必須不信靠自己的智慧，只是帶過。',
    '也題到相關的經文。',
    '現在來看第十二中點。我們必須不信靠自己的智慧。',
  ]);
  const res = align(pts, us, { threshold: 0.7 });
  assert.equal(res[0].unit, 2, `口說編號應優先於稍早的標題詞，實際 ${JSON.stringify(res)}`);
});

test('對齊起點強制單調：倒退的起點會被移走或清掉', () => {
  const units = U(['甲。', '乙。', '丙。', '丁。']);
  const bad = [
    { j: 0, unit: 2, score: 1 },
    { j: 1, unit: 1, score: 1 },
    { j: 2, unit: 3, score: 1 },
  ];
  const out = enforceMonotonicStarts(bad, units);
  assert.ok(out[0].unit >= 0);
  assert.notEqual(out[1].unit, 1, `倒退的起點應被移走，實際 ${JSON.stringify(out)}`);
  const assigned = out.filter(a => a.unit >= 0).map(a => a.unit);
  for (let i = 1; i < assigned.length; i++) assert.ok(assigned[i] >= assigned[i - 1], JSON.stringify(out));
});

test('引號折行的切分不可越過下一點已確定的起點', () => {
  const units = [
    { t: '先說第十二中點。' },
    { t: '箴言：『前半；' },
    { t: '後半。』現在來看第十三中點。這是十三的開頭。' },
  ];
  const snapped = snapAlignmentStarts([
    { j: 0, unit: 0, score: 1 },
    { j: 1, unit: 1, score: 0.9 }, // 若強行移到引號結束會與下一句黏在同一單位，但下一點已佔用？此處 unit 2 不存在分開
  ], units);
  // 建構：下一點已從 unit 2 開始（若有第四句）。補一句以免越界
  const units2 = [...units, { t: '這是下一點自己的句子。' }];
  const snapped2 = snapAlignmentStarts([
    { j: 0, unit: 1, score: 1 },
    { j: 1, unit: 3, score: 1 },
  ], units2);
  assert.equal(snapped2[0].unit, 1, '無法在不越過下一點的前提下把切分移出引號時，維持原位');
  assert.equal(snapped2[1].unit, 3);
});

test('動態規劃樹不可把節點 0 當成空位（較早的高分起點不可被較晚低分覆寫）', () => {
  const pts = [P('一', '我們必須愛慕基督', 2)];
  const us = U([
    '第一中點，我們必須愛慕基督。',
    '這裏有許多的說明，反覆講愛慕。',
    '繼續補充第一中點的內容。',
    '再多說一些相關的經歷。',
    '再舉一個愛慕的例子。',
    '又一段關於愛慕的話。',
    '還有一層應用。',
    '再一段說明。',
    '最後補充。',
    '又一段無關的話。',
    '再補充一句。',
  ]);
  const res = align(pts, us, { threshold: 0.7 });
  assert.equal(res[0].unit, 0, `應落在第一句口說，實際 ${JSON.stringify(res)}`);
});

test('joinOutlineContinuations 可單獨重跑', () => {
  const rows = [
    { k: 'point', level: 1, label: '貳', text: '在雅歌二章八節至三章五節' },
    { k: 'text', text: '，基督的佳偶蒙基督呼召。' },
  ];
  const out = joinOutlineContinuations(rows);
  assert.equal(out.length, 1);
  assert.equal(out[0].text, '在雅歌二章八節至三章五節，基督的佳偶蒙基督呼召。');
});
