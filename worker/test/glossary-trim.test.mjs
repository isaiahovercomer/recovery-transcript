import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  uniqueTerms, preferByLang, trimGlossary, joinGlossary, glossaryLang,
  GLOSSARY_MAX_ITEMS, GLOSSARY_MAX_CHARS,
} from '../../js/glossary-trim.js';

test('uniqueTerms：去掉空白、重複與過長詞', () => {
  assert.deepEqual(uniqueTerms(['召會', ' 召會 ', '神聖的經綸', '', 'x'.repeat(31), '那靈']), ['召會', '神聖的經綸', '那靈']);
});

test('preferByLang：中文場合中文詞在前，英文場合拉丁詞在前，仍保留另一語', () => {
  const terms = ['the church', '召會', 'economy', '神聖的經綸'];
  assert.deepEqual(preferByLang(terms, 'zh').slice(0, 2), ['召會', '神聖的經綸']);
  assert.deepEqual(preferByLang(terms, 'en').slice(0, 2), ['the church', 'economy']);
  assert.ok(preferByLang(terms, 'zh').includes('the church'));
});

test('trimGlossary：尊重既有優先順序並裁到則數／字元上限', () => {
  const many = Array.from({ length: 300 }, (_, i) => '詞' + i);
  const trimmed = trimGlossary(many, { maxItems: 10, maxChars: 10000 });
  assert.equal(trimmed.length, 10);
  assert.equal(trimmed[0], '詞0');
  const shortBudget = trimGlossary(['神聖的經綸', '神聖的分賜', '召會'], { maxItems: 50, maxChars: 8 });
  assert.deepEqual(shortBudget, ['神聖的經綸']); // 5 + 、 + 5 會超過 8
});

test('joinGlossary 與預設上限：不會塞爆提示', () => {
  const many = Array.from({ length: 400 }, (_, i) => '職事用詞' + i);
  const s = joinGlossary(many);
  assert.ok(s.split('、').length <= GLOSSARY_MAX_ITEMS);
  assert.ok(s.length <= GLOSSARY_MAX_CHARS);
  assert.equal(glossaryLang({ outline: { lang: 'en' } }), 'en');
  assert.equal(glossaryLang({ outline: { lang: 'zh' } }), 'zh');
  assert.equal(glossaryLang(null), 'zh');
});
