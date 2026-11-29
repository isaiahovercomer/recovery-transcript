import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  splitTranslateUnits, inspectTranslation, beginUnitTranslation, applyRealign, applyEditToPartial,
  writeTranslationUnit, translationResumeHint, firstMissingIndex,
  countFilled, MAX_TRANSLATE_CHARS, MAX_TRANSLATE_CHARS_ZH, MAX_TRANSLATE_CHARS_EN, splitInHalf,
  translateUnitLimit, nextTranslateRetryMs, isFatalTranslateError,
  TRANSLATE_SPLIT_MAX_DEPTH, TRANSLATE_UNIT_GAP_MS, shouldSplitTranslate, splitToLimit,
  waitTranslateGap, translateModelName, translateRetryStatus,
} from '../../js/translate-units.js';
import { textSig } from '../../js/merge-source.js';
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
  assert.match(translationResumeHint(info), /已翻好 2\/\d+ 段.*還剩 \d+ 段/);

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

test('原稿有改動時：沒變的段落（指紋相同）仍算已翻好，只有改到的段落要重翻', () => {
  const src = Array.from({ length: 8 }, (_, i) => para(i + 1)).join('\n\n');
  const p = {};
  const started = beginUnitTranslation(p, 'en2zh', src, { maxChars: 1800 });
  writeTranslationUnit(p, 0, '舊譯', { total: started.total });
  writeTranslationUnit(p, 1, '舊譯二', { total: started.total });
  const changed = inspectTranslation(p, src + '\n\n另外補了一段新的內容。', 'en2zh');
  assert.equal(changed.mode, 'resume');
  assert.equal(changed.start, 1, '第 2 段（最後一段）因為補了內容而要重翻');
  assert.equal(changed.done, 1);
  assert.ok(changed.realign, '要換成現在的切法');
  assert.equal(changed.realign.chunks[0], '舊譯');
  assert.ok(!changed.realign.chunks[1], '改到的那段不沿用舊譯');
  applyRealign(p, changed);
  assert.equal(p.translation.chunks[0], '舊譯');
  assert.equal(inspectTranslation(p, src + '\n\n另外補了一段新的內容。', 'en2zh').mode, 'resume');
  // 整份原稿都不一樣 → 才真的從頭
  const other = Array.from({ length: 8 }, (_, i) => para(i + 101)).join('\n\n');
  assert.equal(inspectTranslation(p, other, 'en2zh').mode, 'fresh');
});

test('第 1 段沒翻、後面幾段有譯文（中間有缺）：仍是「接著翻」，只補缺的段，不整份重來', () => {
  const src = Array.from({ length: 16 }, (_, i) => para(i + 1)).join('\n\n');
  const p = {};
  const st = beginUnitTranslation(p, 'en2zh', src, { maxChars: 1800 });
  assert.ok(st.total >= 4);
  writeTranslationUnit(p, 1, '二', { total: st.total });
  writeTranslationUnit(p, 2, '三', { total: st.total });
  const info = inspectTranslation(JSON.parse(JSON.stringify(p)), src, 'en2zh');
  assert.equal(info.mode, 'resume');
  assert.deepEqual(info.missing, [0, ...Array.from({ length: st.total - 3 }, (_, k) => k + 3)]);
  assert.equal(info.done, 2);
  assert.match(translationResumeHint(info), /接著翻完/);
});

test('舊資料沒有記切段上限／指紋，只有段數：仍照常用的幾種上限試，認得出已翻好的段', () => {
  const src = Array.from({ length: 90 }, (_, i) => para(i + 1)).join('\n\n');
  const us = splitTranslateUnits(src, 8000);
  assert.ok(us.length >= 3);
  const p = { translation: { dir: 'en2zh', chunks: ['一', '二'], sourceSig: textSig(src), total: us.length } };   // 沒有 unitSigs／maxChars／status
  const info = inspectTranslation(p, src, 'en2zh');
  assert.equal(info.mode, 'resume');
  assert.equal(info.done, 2);
  assert.equal(info.total, us.length);
});

test('Isaiah 第四篇的真實狀態（雲端查到）：貼上旗標殘留、沒有原稿指紋、total=3 只有 2 段譯文 → 要能「接著翻完（剩 1 段）」', () => {
  const sent = 'The divine economy and the divine dispensing of the Divine Trinity are for the church as the Body of Christ in life. ';
  const src = Array.from({ length: 480 }, (_, i) => sent + 'Point ' + (i + 1) + '.').join('\n\n');
  const us = splitTranslateUnits(src);
  assert.equal(us.length, 3, '測試原稿要切成 3 段');
  const chunk = n => '譯'.repeat(n);
  const p = { translation: { dir: 'en2zh', status: 'partial', total: 3, pasted: true, stale: false, chunks: [chunk(6882), chunk(7283)] } };
  const info = inspectTranslation(p, src, 'en2zh');
  assert.equal(info.mode, 'resume');
  assert.deepEqual(info.missing, [2]);
  assert.equal(info.done, 2);
  assert.ok(info.realign, '補上切段指紋與原稿指紋');
  applyRealign(p, info);
  assert.equal(p.translation.pasted, undefined);
  assert.equal(p.translation.chunks[0].length, 6882);
  const again = inspectTranslation(p, src, 'en2zh');
  assert.equal(again.mode, 'resume'); assert.equal(again.start, 2); assert.ok(!again.realign);
  // 段落長度明顯對不上（譯文比原文還長很多）就不硬認領
  const bad = { translation: { dir: 'en2zh', status: 'partial', total: 3, pasted: true, chunks: [chunk(200000)] } };
  assert.equal(inspectTranslation(bad, src, 'en2zh').mode, 'fresh');
  // 真的整份貼上（done、total 1）仍是完成
  const pasted = { translation: { dir: 'en2zh', status: 'done', total: 1, pasted: true, sourceSig: textSig(src), sourceHash: textSig(src), chunks: ['整份'] } };
  assert.equal(inspectTranslation(pasted, src, 'en2zh').mode, 'done');
});

test('譯文框的修改：沒翻完時不會把整份壓成一段「已完成」；改動落在同一段就只改那一段，橫跨多段則拒絕不動', () => {
  const src = Array.from({ length: 16 }, (_, i) => para(i + 1)).join('\n\n');
  const p = {};
  const st = beginUnitTranslation(p, 'en2zh', src, { maxChars: 1800 });
  writeTranslationUnit(p, 0, '甲一的內容在這裏。\n\n甲二的內容在這裏。', { total: st.total });
  writeTranslationUnit(p, 1, '乙一的內容在這裏。', { total: st.total });
  const norm = x => x;
  const base = () => p.translation.chunks.filter(Boolean).join('\n\n');
  assert.equal(applyEditToPartial(p, base().replace('甲一的內容', '甲一（改）的內容'), norm, base()), true);
  assert.match(p.translation.chunks[0], /甲一（改）的內容/);
  assert.equal(p.translation.chunks[1], '乙一的內容在這裏。');
  assert.equal(applyEditToPartial(p, base().replace('甲二的', '\n\n甲二的'), norm, base()), true);
  assert.equal(inspectTranslation(p, src, 'en2zh').mode, 'resume', '仍是未完成');
  const before = JSON.stringify(p.translation.chunks);
  assert.equal(applyEditToPartial(p, '整份都換掉了', norm, base()), false);
  assert.equal(JSON.stringify(p.translation.chunks), before);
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

test('譯文框改字：被合併顯示的短段（前後文跨段）也能對回正確的那一段', () => {
  const p = { translation: { chunks: [0, 1, 2, 3, 4].map(i => ([0, 1, 3, 4].includes(i) ? '【已翻好' + (i + 1) + '】這是舊的譯文。' : '')) } };
  const base = '【已翻好1】這是舊的譯文。【已翻好2】這是舊的譯文。【已翻好4】這是舊的譯文。【已翻好5】這是舊的譯文。';
  assert.equal(applyEditToPartial(p, base.replace('這是舊的譯文', '這是舊的譯文（改）'), x => x, base), true);
  assert.equal(p.translation.chunks[0], '【已翻好1】這是舊的譯文（改）。');
  assert.equal(p.translation.chunks[1], '【已翻好2】這是舊的譯文。');
  assert.equal(p.translation.chunks[2], '', '缺的段仍是缺的');
});
