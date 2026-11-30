import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AUDIO_QUALITY_KEY, readAudioQuality, writeAudioQuality, audioQualityLabel, audioQualityHint, audioQualitySwitchLabel,
  hasOutlineText, translationAdvance, quoteCounts, quoteEntryLabel, quoteEntryView,
  analysisRerunIsPrimary, shouldConfirmDiscardEdited, matchPointInPreviewItems,
  alignChip, analyzeLead, canSystemShare, isPhoneOrTablet,
} from '../../js/flow-ui.js';
import { rememberLoginReturn, takeLoginReturn } from '../../js/login-return.js';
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

test('0.30.36：對齊結果小標，手動指定的寫「手動指定」（不再顯示 0%・手動）', () => {
  assert.deepEqual(alignChip({ unit: 3, score: 0, manual: true }), { cls: 'ok', text: '手動指定' });
  assert.deepEqual(alignChip({ unit: 3, score: 0.82 }), { cls: 'ok', text: '82%' });
  assert.deepEqual(alignChip({ unit: 3, score: 0.3 }), { cls: 'warn', text: '30%' });
  assert.deepEqual(alignChip({ unit: -1, score: 0 }), { cls: '', text: '未念到' });
  assert.deepEqual(alignChip(null), { cls: '', text: '未念到' });
});

test('0.30.36：第 5 步說明依是否已分析，對應「開始分析／重新分析」', () => {
  assert.match(analyzeLead({}), /開始分析/);
  assert.match(analyzeLead({ analysis: { segs: [] } }), /重新分析/);
  assert.doesNotMatch(analyzeLead({ analysis: {} }), /開始分析/);
});

test('0.30.36：沒有系統分享選單時不放「分享」', () => {
  assert.equal(canSystemShare({ share: () => {} }), true);
  assert.equal(canSystemShare({}), false);
  assert.equal(canSystemShare(null), false);
});

test('0.30.36：「安裝到手機主畫面」只在手機、平板顯示', () => {
  assert.equal(isPhoneOrTablet({ ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }), true);
  assert.equal(isPhoneOrTablet({ ua: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) Mobile' }), true);
  assert.equal(isPhoneOrTablet({ ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 5 }), true);
  assert.equal(isPhoneOrTablet({ ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 0 }), false);
  assert.equal(isPhoneOrTablet({ ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', maxTouchPoints: 0, coarse: false }), false);
});

test('0.30.36：登入後回到原來的畫面（只收站內路徑、用一次就清掉、30 分鐘過期）', () => {
  const m = {};
  const s = { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } };
  assert.equal(rememberLoginReturn('#/c/abc123', s, 1000), true);
  assert.equal(takeLoginReturn(s, 2000), '#/c/abc123');
  assert.equal(takeLoginReturn(s, 3000), '');
  assert.equal(rememberLoginReturn('#/settings', s, 1000), false);
  assert.equal(rememberLoginReturn('https://evil.example/', s, 1000), false);
  rememberLoginReturn('#/p/1/audio', s, 0);
  assert.equal(takeLoginReturn(s, 31 * 60 * 1000), '');
});
