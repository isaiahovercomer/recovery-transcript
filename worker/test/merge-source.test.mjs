// 第 4 步合併來源：翻譯稿預設、手動選擇、語言對應
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  hasTranslation, translationText, translationLang, translationDirLabel,
  defaultMergeSource, resolvedMergeSource, mergeSourceText, mergeSourceLabel,
  setMergeSource, overridesForMerge,
  textSig, markTranslationStale, translationIsStale, beginFreshTranslation, commitTranslationSource,
  applyPastedTranslation, plainSecondPersonYou, sanitizeTranslationYou,
} from '../../js/merge-source.js';
import { P } from '../../js/prompts.js';
import { writeTranslationUnit } from '../../js/translate-units.js';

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

test('重新翻譯會先清空舊譯文，原文變更後譯文標為過時', () => {
  const p = {
    translation: { dir: 'en2zh', chunks: ['舊譯文～重複的經文', '第二段舊譯'] },
  };
  assert.equal(hasTranslation(p), true);
  assert.equal(translationIsStale(p, '新的英文原稿'), true); // 沒有指紋＝視為過時

  beginFreshTranslation(p, 'en2zh');
  assert.equal(hasTranslation(p), false);
  assert.deepEqual(p.translation.chunks, []);
  assert.equal(p.translation.dir, 'en2zh');

  p.translation.chunks[0] = '新譯文';
  commitTranslationSource(p, '新的英文原稿');
  assert.equal(translationIsStale(p, '新的英文原稿'), false);
  assert.equal(translationIsStale(p, '又改過的英文原稿'), true);

  const q = { translation: { dir: 'en2zh', chunks: ['譯文'], sourceSig: textSig('原文') } };
  markTranslationStale(q);
  assert.equal(q.translation.stale, true);
  assert.equal(translationIsStale(q, '原文'), true);
});

test('沒有譯文時不算過時；textSig 對同一段文字穩定', () => {
  assert.equal(translationIsStale({}, 'abc'), false);
  assert.equal(textSig('abc'), textSig('abc'));
  assert.notEqual(textSig('abc'), textSig('abd'));
});

test('貼上外部譯文後視為完成，可當作翻譯稿使用', () => {
  const src = 'This is the original English transcript paragraph.';
  const p = { translation: null };
  assert.equal(applyPastedTranslation(p, '  這是貼上的譯文。  ', 'en2zh', src), true);
  assert.equal(p.translation.status, 'done');
  assert.equal(p.translation.pasted, true);
  assert.equal(translationText(p), '這是貼上的譯文。');
  assert.equal(hasTranslation(p), true);
  assert.equal(translationIsStale(p, src), false);
  assert.equal(applyPastedTranslation(p, '   ', 'en2zh', src), false);
  assert.equal(p.translation, null);
  assert.equal(hasTranslation(p), false);
});

test('plainSecondPersonYou：祢、禰都改成你，祂不動', () => {
  assert.equal(plainSecondPersonYou('主阿，禰是神，祢愛我們。'), '主阿，你是神，你愛我們。');
  assert.equal(plainSecondPersonYou('祂愛你'), '祂愛你');
  assert.equal(plainSecondPersonYou(''), '');
});

test('translationText 與 paste／sanitize 都會把禰改成你', () => {
  const p = proj({ translation: { dir: 'en2zh', chunks: ['主阿，禰與我們同在。', '祢是生命'] } });
  assert.equal(translationText(p), '主阿，你與我們同在。\n\n你是生命');
  assert.equal(sanitizeTranslationYou(p), true);
  assert.equal(p.translation.chunks[0], '主阿，你與我們同在。');
  assert.equal(sanitizeTranslationYou(p), false);
  const q = proj();
  applyPastedTranslation(q, '禰的名是何等甜美', 'en2zh', EN);
  assert.equal(translationText(q), '你的名是何等甜美');
  assert.equal(q.translation.chunks[0], '你的名是何等甜美');
});

test('writeTranslationUnit 寫入時就換成你', () => {
  const p = { translation: { dir: 'en2zh', chunks: [] } };
  writeTranslationUnit(p, 0, '禰是道路、真理、生命。');
  assert.equal(p.translation.chunks[0], '你是道路、真理、生命。');
});

test('英翻中提示詞要求用「你」而不用「祢」「禰」', () => {
  const zh = P.translate('en2zh', 'glossary');
  assert.match(zh, /稱呼主或神一律用「你」/);
  assert.match(zh, /不要用「祢」或「禰」/);
  const en = P.translate('zh2en', 'glossary');
  assert.equal(/不要用「祢」/.test(en), false);
});
