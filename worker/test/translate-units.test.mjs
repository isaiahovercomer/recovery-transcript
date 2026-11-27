import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  splitTranslateUnits, inspectTranslation, beginUnitTranslation,
  writeTranslationUnit, translationResumeHint, firstMissingIndex,
  countFilled, MAX_TRANSLATE_CHARS, MAX_TRANSLATE_CHARS_ZH, MAX_TRANSLATE_CHARS_EN, splitInHalf,
  translateUnitLimit, nextTranslateRetryMs, isFatalTranslateError,
  TRANSLATE_SPLIT_MAX_DEPTH, TRANSLATE_UNIT_GAP_MS, shouldSplitTranslate, splitToLimit,
  waitTranslateGap, translateModelName, translateRetryStatus,
} from '../../js/translate-units.js';
import { isRequestTooLarge } from '../../js/friendly-error.js';

const para = n => `這是第 ${n} 段內容。主恢復的職事講到神聖的經綸與神聖的分賜，召會是基督的身體。`.repeat(8);

test('長稿會切成多段，每段不超過上限，同一原文切法穩定', () => {
  const src = Array.from({ length: 50 }, (_, i) => para(i + 1)).join('\n\n');
  assert.ok(src.length > MAX_TRANSLATE_CHARS);
  const a = splitTranslateUnits(src);
  const b = splitTranslateUnits(src);
  assert.ok(a.length >= 2, `應切成多段，實際 ${a.length}`);
  assert.ok(a.length <= 6, `一篇通常只要幾大段，實際 ${a.length}`);
  assert.deepEqual(a, b);
  const cap = translateUnitLimit(src);
  for (const u of a) assert.ok(u.length <= cap, `超長：${u.length}`);
  assert.equal(a.join('\n\n').replace(/\s+/g, ''), src.replace(/\s+/g, ''));
});

test('經文段盡量保持完整，不在 ~ 行中間切開', () => {
  const verse = '~ For your Maker is your Husband. （Isa. 54:5）';
  const src = `${para(1)}\n\n${verse}\n\n${para(2)}`;
  const units = splitTranslateUnits(src, 800);
  assert.ok(units.some(u => u.includes(verse)));
  for (const u of units) {
    const i = u.indexOf('~ ');
    if (i >= 0) assert.ok(u.includes('Isa. 54:5'));
  }
});

test('翻到一半中斷會保留已翻段；重進後從中斷段續翻，不重呼叫已完成段', () => {
  const src = Array.from({ length: 16 }, (_, i) => para(i + 1)).join('\n\n');
  const p = {};
  const started = beginUnitTranslation(p, 'en2zh', src, { maxChars: 1800 });
  assert.equal(started.mode, 'fresh');
  assert.ok(started.total >= 3);
  // 模擬已完成前 2 段後中斷
  writeTranslationUnit(p, 0, '譯文一', { total: started.total });
  writeTranslationUnit(p, 1, '譯文二', { total: started.total });
  assert.equal(p.translation.status, 'partial');
  assert.equal(firstMissingIndex(p.translation.chunks, started.total), 2);
  assert.equal(countFilled(p.translation.chunks, started.total), 2);

  // 重新整理後再檢查
  const restored = JSON.parse(JSON.stringify(p));
  const info = inspectTranslation(restored, src, 'en2zh');
  assert.equal(info.mode, 'resume');
  assert.equal(info.start, 2);
  assert.equal(info.done, 2);
  assert.match(translationResumeHint(info), /已暫存 2\/\d+ 段/);

  const called = [];
  for (let i = info.start; i < info.total; i++) {
    called.push(i);
    writeTranslationUnit(restored, i, '續翻' + i, { total: info.total });
  }
  assert.equal(called[0], 2);
  assert.ok(!called.includes(0) && !called.includes(1));
  assert.equal(restored.translation.status, 'done');
  assert.equal(restored.translation.chunks[0], '譯文一');
  assert.equal(inspectTranslation(restored, src, 'en2zh').mode, 'done');
});

test('原稿變更時自動失效，必須從頭重翻', () => {
  const src = Array.from({ length: 8 }, (_, i) => para(i + 1)).join('\n\n');
  const p = {};
  const started = beginUnitTranslation(p, 'en2zh', src, { maxChars: 1800 });
  writeTranslationUnit(p, 0, '舊譯', { total: started.total });
  writeTranslationUnit(p, 1, '舊譯二', { total: started.total });
  const changed = inspectTranslation(p, src + '\n\n另外補了一段新的內容。', 'en2zh');
  assert.equal(changed.mode, 'fresh');
  assert.equal(changed.start, 0);
  assert.equal(changed.reason, 'source');
});

test('方向不同或主動重來都是從頭翻', () => {
  const src = Array.from({ length: 8 }, (_, i) => para(i + 1)).join('\n\n');
  const p = {};
  const started = beginUnitTranslation(p, 'en2zh', src, { maxChars: 1800 });
  writeTranslationUnit(p, 0, '譯', { total: started.total });
  assert.equal(inspectTranslation(p, src, 'zh2en').mode, 'fresh');
  const again = beginUnitTranslation(p, 'en2zh', src);
  assert.equal(again.start, 0);
  assert.deepEqual(p.translation.chunks, []);
  assert.equal(p.translation.status, 'partial');
});

test('單段過長可對半再切，兩邊都不空', () => {
  const src = para(1) + para(2) + para(3) + para(4);
  const [a, b] = splitInHalf(src);
  assert.ok(a && b);
  assert.ok(a.length + b.length >= src.length - 10);
  assert.ok(a.length < src.length && b.length < src.length);
});

test('英文長稿用較大上限，段數明顯少於舊的 1,600 字切法', () => {
  const sent = 'The divine economy and the divine dispensing of the Divine Trinity are for the church as the Body of Christ. ';
  const src = Array.from({ length: 250 }, (_, i) => sent + 'Paragraph ' + (i + 1) + '.').join('\n\n');
  assert.equal(translateUnitLimit(src), MAX_TRANSLATE_CHARS_EN);
  const old = splitTranslateUnits(src, 1600);
  const now = splitTranslateUnits(src);
  assert.ok(now.length >= 2, `仍應切段，實際 ${now.length}`);
  assert.ok(now.length <= 3, `一篇通常 1～3 大段，實際 ${now.length}`);
  assert.ok(now.length < old.length, `新切法 ${now.length} 應少於舊切法 ${old.length}`);
  for (const u of now) assert.ok(u.length <= MAX_TRANSLATE_CHARS_EN);
});

test('未完成的舊切段會沿用當初的上限，不因新規則失效', () => {
  const sent = 'The divine economy and the divine dispensing of the Divine Trinity are for the church. ';
  const src = Array.from({ length: 40 }, (_, i) => sent + i).join('\n\n');
  const p = {};
  const started = beginUnitTranslation(p, 'en2zh', src, { maxChars: 1600 });
  assert.ok(started.total >= 3);
  writeTranslationUnit(p, 0, 'A', { total: started.total });
  writeTranslationUnit(p, 1, 'B', { total: started.total });
  const info = inspectTranslation(p, src, 'en2zh');
  assert.equal(info.mode, 'resume');
  assert.equal(info.start, 2);
  assert.equal(info.total, started.total);
});

test('自動續翻等待為 3、6、12 秒；金鑰錯誤才算致命', () => {
  assert.equal(nextTranslateRetryMs(0), 3000);
  assert.equal(nextTranslateRetryMs(1), 6000);
  assert.equal(nextTranslateRetryMs(2), 12000);
  assert.equal(nextTranslateRetryMs(9), 12000);
  assert.equal(isFatalTranslateError(Object.assign(new Error('timeout'), { timeout: true })), false);
  assert.equal(isFatalTranslateError(Object.assign(new Error('429'), { status: 429 })), false);
  assert.equal(isFatalTranslateError(Object.assign(new Error('API 金鑰無效'), { status: 401 })), true);
  assert.equal(isFatalTranslateError(Object.assign(new Error('這台裝置儲存空間不夠，請先匯出並刪除舊聚會。'), { storageQuota: true })), true);
});

test('新上限為中文 12,000、英文 24,000，中等篇幅只要 1～3 大段', () => {
  assert.equal(MAX_TRANSLATE_CHARS_ZH, 12000);
  assert.equal(MAX_TRANSLATE_CHARS_EN, 24000);
  assert.equal(MAX_TRANSLATE_CHARS, 12000);
  const zh = Array.from({ length: 40 }, (_, i) => para(i + 1)).join('\n\n');
  assert.ok(zh.length > 12000);
  const units = splitTranslateUnits(zh);
  assert.ok(units.length >= 1 && units.length <= 3, `中文大段數 ${units.length}`);
  for (const u of units) assert.ok(u.length <= MAX_TRANSLATE_CHARS_ZH);
});

test('24,000 字在 5 層對半切割後可進到 Groq 約 8,000 字範圍', () => {
  assert.equal(TRANSLATE_SPLIT_MAX_DEPTH, 5);
  const src = ('The divine economy and the divine dispensing. ').repeat(600);
  assert.ok(src.length >= 24000);
  const too = Object.assign(new Error('Request too large for TPM'), { tooLarge: true });
  assert.equal(shouldSplitTranslate(too, src, 0), true);
  assert.equal(shouldSplitTranslate(too, src, 4), true);
  assert.equal(shouldSplitTranslate(too, src, 5), false);
  assert.equal(shouldSplitTranslate(new Error('timeout'), src, 0), false);
  const parts = splitToLimit(src, 8000, TRANSLATE_SPLIT_MAX_DEPTH);
  assert.ok(parts.length >= 2);
  for (const p of parts) assert.ok(p.length <= 8000, p.length);
});

test('段間緩衝預設 2 秒，取消時會停', async () => {
  assert.equal(TRANSLATE_UNIT_GAP_MS, 2000);
  const t0 = Date.now();
  await waitTranslateGap(20);
  assert.ok(Date.now() - t0 >= 15);
  const ac = new AbortController();
  const p = waitTranslateGap(5000, ac.signal);
  ac.abort();
  await assert.rejects(p, e => e.cancelled || e.name === 'AbortError');
});

test('翻譯預設用 light，沒有才退回 analyze', () => {
  assert.equal(translateModelName({ light: 'gemini-4-hydrogen', analyze: 'gemini-4-neon' }), 'gemini-4-hydrogen');
  assert.equal(translateModelName({ analyze: 'gemini-4-neon' }), 'gemini-4-neon');
  assert.equal(translateModelName({}), '');
});
