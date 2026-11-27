import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseZhFullRefs, extractRefs } from '../../js/zh-refs.js';

function ref(osis, ch, from, to, half = '') {
  return { osis, ch, from, to: to ?? from, half };
}

describe('parseZhFullRefs 中文全稱出處', () => {
  it('腓立比書一章二十一節上半', () => {
    assert.deepEqual(parseZhFullRefs('腓立比書一章二十一節上半'), [ref('Phil', 1, 21, 21, '上')]);
  });
  it('以賽亞書五十四章五節', () => {
    assert.deepEqual(parseZhFullRefs('以賽亞書五十四章五節'), [ref('Isa', 54, 5)]);
  });
  it('約翰福音三章十六節', () => {
    assert.deepEqual(parseZhFullRefs('約翰福音三章十六節'), [ref('John', 3, 16)]);
  });
  it('羅馬書八章一至二節', () => {
    assert.deepEqual(parseZhFullRefs('羅馬書八章一至二節'), [ref('Rom', 8, 1, 2)]);
  });
  it('哥林多前書十五章四十五節下', () => {
    assert.deepEqual(parseZhFullRefs('哥林多前書十五章四十五節下'), [ref('1Cor', 15, 45, 45, '下')]);
  });
  it('不把約翰一書誤判成約翰福音', () => {
    const r = parseZhFullRefs('約翰一書一章九節');
    assert.deepEqual(r, [ref('1John', 1, 9)]);
  });
  it('阿拉伯數字章節也可', () => {
    assert.deepEqual(parseZhFullRefs('以弗所書3章16節'), [ref('Eph', 3, 16)]);
  });
});

describe('extractRefs 全稱與簡稱並存', () => {
  it('同一句裏全稱與簡稱都能抽出', () => {
    const refs = extractRefs('見腓立比書一章二十一節上半，並弗三16');
    assert.equal(refs.length, 2);
    assert.equal(refs[0].osis, 'Phil');
    assert.equal(refs[0].from, 21);
    assert.equal(refs[1].osis, 'Eph');
    assert.equal(refs[1].from, 16);
  });
});
