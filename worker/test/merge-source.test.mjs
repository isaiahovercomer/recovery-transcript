// 第 4 步合併來源：翻譯稿預設、手動選擇、語言對應
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  hasTranslation, translationText, translationLang, translationDirLabel,
  defaultMergeSource, resolvedMergeSource, mergeSourceText, mergeSourceLabel,
  setMergeSource, overridesForMerge,
} from '../../js/merge-source.js';

const EN = 'In a verse like Isaiah 54:5, it says, For your Maker is your Husband.';
const ZH = '在以賽亞書五十四章五節這樣的經文裏，說：因為造你的，是你的丈夫。';
const proj = (extra = {}) => ({
  translation: { dir: 'en2zh', chunks: [ZH] },
  outline: { text: '壹　神的經綸', lang: 'zh' },
  merge: { overrides: { 0: 3 } },
  ...extra,
});

test('hasTranslation / translationText：空段不算有譯文', () => {
  assert.equal(hasTranslation({ translation: { dir: 'en2zh', chunks: ['', '  '] } }), false);
  assert.equal(translationText(proj()), ZH);
  assert.equal(translationLang(proj()), 'zh');
  assert.equal(translationDirLabel(proj()), '英文 → 中文');
});

test('預設：有翻譯稿且沒有綱要時用翻譯稿', () => {
  const p = proj({ outline: { text: '', lang: 'zh' } });
  assert.equal(defaultMergeSource(p, EN), 'translation');
});

test('預設：英文原稿＋中文翻譯＋中文綱要 → 翻譯稿', () => {
  assert.equal(defaultMergeSource(proj(), EN), 'translation');
});

test('預設：英文原稿＋中文翻譯＋英文綱要 → 原稿', () => {
  const p = proj({ outline: { text: 'I. The Economy of God', lang: 'en' } });
  assert.equal(defaultMergeSource(p, EN), 'original');
});

test('預設：沒有翻譯稿時用原稿', () => {
  assert.equal(defaultMergeSource({ translation: null, outline: { text: '壹', lang: 'zh' } }, EN), 'original');
});

test('手動選擇會被記住；翻譯稿被清掉時回到原稿', () => {
  const p = proj();
  assert.equal(resolvedMergeSource(p, EN), 'translation');
  setMergeSource(p, 'original');
  assert.equal(p.mergeSourceManual, 'original');
  assert.equal(resolvedMergeSource(p, EN), 'original');
  assert.equal(mergeSourceText(p, EN), EN);
  setMergeSource(p, 'translation');
  assert.equal(mergeSourceText(p, EN), ZH);
  assert.equal(mergeSourceLabel(p, EN), '翻譯稿（英文 → 中文）');
  p.translation = { dir: 'en2zh', chunks: [] };
  assert.equal(resolvedMergeSource(p, EN), 'original');
});

test('對齊起點按來源分開記，不互相覆蓋', () => {
  const p = proj();
  const origOv = overridesForMerge(p, EN); // 尚未手動選，預設翻譯稿，不應沿用原稿舊 overrides
  assert.deepEqual(origOv, {});
  origOv[1] = 8;
  setMergeSource(p, 'original');
  const fromOld = overridesForMerge(p, EN);
  assert.equal(fromOld[0], 3);
  assert.equal(fromOld[1], undefined);
  setMergeSource(p, 'translation');
  assert.equal(overridesForMerge(p, EN)[1], 8);
});
