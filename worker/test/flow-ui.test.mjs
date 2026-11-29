import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AUDIO_QUALITY_KEY, readAudioQuality, writeAudioQuality, audioQualityLabel, audioQualityHint, audioQualitySwitchLabel,
  hasOutlineText, translationAdvance, quoteCounts, quoteEntryLabel, quoteEntryView,
  analysisRerunIsPrimary, shouldConfirmDiscardEdited, matchPointInPreviewItems,
} from '../../js/flow-ui.js';
import { stepDone, stepUnlocked } from '../../js/steps.js';

function memStore(init = {}) {
  const m = { ...init };
  return {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    data: m,
  };
}

test('首頁處理方式預設直接上傳原檔，可一鍵加上雲端加強辨識並讀回（不再有本機降噪）', () => {
  const s = memStore();
  assert.equal(readAudioQuality(s), 'fast');
  assert.equal(audioQualityHint('fast'), '目前預設：直接上傳原檔');
  assert.equal(audioQualitySwitchLabel('fast'), '現場較吵雜時：加上雲端加強辨識');
  assert.equal(writeAudioQuality('hq', s), 'hq');
  assert.equal(s.data[AUDIO_QUALITY_KEY], 'hq');
  assert.equal(readAudioQuality(s), 'hq');
  assert.equal(audioQualityLabel('hq'), '直接上傳原檔＋雲端加強辨識');
  assert.equal(audioQualityHint('hq'), '目前預設：直接上傳原檔＋雲端加強辨識');
  assert.equal(audioQualitySwitchLabel('hq'), '取消雲端加強辨識');
  for (const q of ['fast', 'hq']) assert.doesNotMatch(audioQualityHint(q) + audioQualitySwitchLabel(q), /降噪/);
  assert.equal(writeAudioQuality('nope', s), 'fast');
  assert.equal(readAudioQuality(null), 'fast');
});

test('譯文前進：沒有綱要先導向第 3 步，有綱要才帶入第 4 步', () => {
  const no = translationAdvance({ outline: { text: '  ' } });
  assert.equal(no.step, 'outline');
  assert.equal(no.autostart, false);
  assert.equal(no.label, '以譯文前往第 3 步（貼綱要）›');
  assert.match(no.toast, /第 3 步/);
  assert.equal(hasOutlineText({ outline: { text: '' } }), false);

  const yes = translationAdvance({ outline: { text: '壹　神的經綸' } });
  assert.equal(yes.step, 'merge');
  assert.equal(yes.autostart, true);
  assert.equal(yes.label, '帶入第 4 步合併 ›');
  assert.equal(hasOutlineText({ outline: { text: '壹　神的經綸' } }), true);
});

test('貼上綱要文字後，合併步驟立刻解鎖（不必重整）', () => {
  const p = {
    type: 'message',
    audio: { chunks: [0] },
    stages: { para: ['弟兄們'] },
    outline: { text: '' },
  };
  assert.equal(stepDone(p, 'transcript'), true);
  assert.equal(stepDone(p, 'outline'), false);
  assert.equal(stepUnlocked(p, 'merge'), false);
  p.outline.text = '壹　神的經綸';
  assert.equal(stepDone(p, 'outline'), true);
  assert.equal(stepUnlocked(p, 'merge'), true);
});

test('未偵測到書報引用時收斂為單行淡字，有處數才顯示按鈕', () => {
  const zero = quoteEntryView([]);
  assert.equal(zero.kind, 'hint');
  assert.equal(zero.text, '✓ 本篇未偵測到宣讀書報');
  assert.equal(quoteCounts([]).total, 0);
  assert.match(quoteEntryLabel([]), /0 處/);

  const some = quoteEntryView([{ status: 'todo' }, { status: 'accepted' }]);
  assert.equal(some.kind, 'button');
  assert.match(some.label, /已核對 1\/2/);
  assert.equal(some.hint, '換成已出版的原文');
});

test('第 5 步：已有標註且未過時，重新分析降為次要，Word／PDF 才是主角', () => {
  assert.equal(analysisRerunIsPrimary({}, false), true);
  assert.equal(analysisRerunIsPrimary({ analysis: null }, false), true);
  assert.equal(analysisRerunIsPrimary({ analysis: { tags: { 0: 'def' } } }, true), true);
  assert.equal(analysisRerunIsPrimary({ analysis: { tags: { 0: 'def' } } }, false), false);
});

test('已有手動編輯儲存稿時，改起點前應先確認', () => {
  assert.equal(shouldConfirmDiscardEdited({ merge: {} }), false);
  assert.equal(shouldConfirmDiscardEdited({ merge: { edited: { blocks: [{ k: 'p', runs: [{ t: 'x' }] }] } } }), true);
});

test('對齊結果的大點／中點能對上合併預覽對應段落', () => {
  const items = [
    { label: '壹', text: '神的經綸' },
    { label: '一', text: '生命的供應' },
    { label: '二', text: '另一中點' },
  ];
  assert.equal(matchPointInPreviewItems(items, { label: '一', text: '生命的供應' }), 1);
  assert.equal(matchPointInPreviewItems(items, { label: '壹', text: '神的經綸是永遠的' }), 0);
  assert.equal(matchPointInPreviewItems(items, { label: '貳', text: '沒有' }), -1);
});
