import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  splitTranslateUnits, inspectTranslation, beginUnitTranslation,
  writeTranslationUnit, translationResumeHint, firstMissingIndex,
  countFilled, MAX_TRANSLATE_CHARS, splitInHalf,
} from '../../js/translate-units.js';

const para = n => `這是第 ${n} 段內容。主恢復的職事講到神聖的經綸與神聖的分賜，召會是基督的身體。`.repeat(8);

test('長稿會切成多段，每段不超過上限，同一原文切法穩定', () => {
  const src = Array.from({ length: 12 }, (_, i) => para(i + 1)).join('\n\n');
  assert.ok(src.length > MAX_TRANSLATE_CHARS);
  const a = splitTranslateUnits(src);
  const b = splitTranslateUnits(src);
  assert.ok(a.length >= 3, `應切成多段，實際 ${a.length}`);
  assert.deepEqual(a, b);
  for (const u of a) assert.ok(u.length <= MAX_TRANSLATE_CHARS, `超長：${u.length}`);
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
  const started = beginUnitTranslation(p, 'en2zh', src);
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
  const started = beginUnitTranslation(p, 'en2zh', src);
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
  const started = beginUnitTranslation(p, 'en2zh', src);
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
