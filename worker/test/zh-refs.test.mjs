import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseZhFullRefs, extractRefs, parseShortRefs, NOTE_REF_RE, chapterRangesForRef, linesForOutlineRefs, MAX_OUTLINE_VERSES, OPEN_CHAPTER_END } from '../../js/zh-refs.js';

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

describe('簡稱異體與連續多卷引用', () => {
  it('認得職事常用異體「啓」並解析啓二一18～21', () => {
    const refs = parseShortRefs('啓二一18～21');
    assert.equal(refs.length, 1);
    assert.equal(refs[0].osis, 'Rev');
    assert.equal(refs[0].ch, 21);
    assert.equal(refs[0].from, 18);
    assert.equal(refs[0].to, 21);
  });
  it('同一括號裏林前與啓都能抽出，並補到正確書卷', () => {
    const refs = extractRefs('（林前三12，啓二一18～21，）');
    assert.equal(refs.length, 2);
    assert.equal(refs[0].osis, '1Cor');
    assert.equal(refs[0].ch, 3);
    assert.equal(refs[0].from, 12);
    assert.equal(refs[1].osis, 'Rev');
    assert.equal(refs[1].ch, 21);
    assert.equal(refs[1].from, 18);
    assert.equal(refs[1].to, 21);
  });
  it('全名異體「啓示錄」', () => {
    const refs = extractRefs('見啓示錄二十一章十八至二十一節');
    assert.ok(refs.some(r => r.osis === 'Rev' && r.ch === 21 && r.from === 18 && r.to === 21));
  });
});

describe('綱目「與註1」等引註標記', () => {
  it('與註1、並註2、註1～2 都能對上', () => {
    const texts = ['與註1', '與註2', '並註1', '註1', '註1～2', '註一'];
    for (const s of texts) {
      NOTE_REF_RE.lastIndex = 0;
      assert.ok(NOTE_REF_RE.test(s), s + ' 應對上');
    }
  });
});

describe('跨章與同章範圍', () => {
  it('雅歌二章八節至三章五節 帶 endCh／endTo', () => {
    const refs = parseZhFullRefs('在雅歌二章八節至三章五節，我們來看');
    assert.equal(refs.length, 1);
    assert.equal(refs[0].osis, 'Song');
    assert.equal(refs[0].ch, 2);
    assert.equal(refs[0].from, 8);
    assert.equal(refs[0].endCh, 3);
    assert.equal(refs[0].endTo, 5);
  });
  it('「節到」一樣能跨章', () => {
    const refs = parseZhFullRefs('雅歌二章八節到三章五節');
    assert.equal(refs.length, 1);
    assert.deepEqual([refs[0].ch, refs[0].from, refs[0].endCh, refs[0].endTo], [2, 8, 3, 5]);
  });
  it('同章「八節至十二節」仍是二章 8～12', () => {
    const refs = parseZhFullRefs('雅歌二章八節至十二節');
    assert.deepEqual(refs, [ref('Song', 2, 8, 12)]);
    assert.equal(refs[0].endCh, undefined);
  });
  it('簡稱 歌二8～三5 也是跨章', () => {
    const refs = parseShortRefs('歌二8～三5');
    assert.equal(refs.length, 1);
    assert.equal(refs[0].osis, 'Song');
    assert.equal(refs[0].ch, 2);
    assert.equal(refs[0].from, 8);
    assert.equal(refs[0].endCh, 3);
    assert.equal(refs[0].endTo, 5);
  });
  it('extractRefs 從整句抽出跨章全稱', () => {
    const refs = extractRefs('貳　在雅歌二章八節至三章五節，我們看見佳偶的追求');
    assert.equal(refs.length, 1);
    assert.equal(refs[0].endCh, 3);
    assert.equal(refs[0].endTo, 5);
  });
  it('chapterRangesForRef 拆成二章 8～章末與三章 1～5', () => {
    const segs = chapterRangesForRef({ osis: 'Song', ch: 2, from: 8, to: 8, endCh: 3, endTo: 5 });
    assert.deepEqual(segs, [
      { osis: 'Song', ch: 2, from: 8, to: OPEN_CHAPTER_END },
      { osis: 'Song', ch: 3, from: 1, to: 5 },
    ]);
  });
});

describe('linesForOutlineRefs 展開跨章經文', () => {
  const label = r => `歌${r.ch}:${r.from}${r.to && r.to !== r.from ? '~' + r.to : ''}`;
  const corpus = {
    2: Array.from({ length: 17 }, (_, i) => ({ n: i + 1, zh: `二章第${i + 1}節` })),
    3: Array.from({ length: 5 }, (_, i) => ({ n: i + 1, zh: `三章第${i + 1}節` })),
    1: Array.from({ length: 50 }, (_, i) => ({ n: i + 1, zh: `一章第${i + 1}節` })),
  };
  const getVerses = async ({ ch, from, to }) => (corpus[ch] || []).filter(v => v.n >= from && v.n <= (to || from));

  it('跨章 2:8–3:5 列出二章 8～17 再接三章 1～5', async () => {
    const lines = await linesForOutlineRefs(
      [{ osis: 'Song', ch: 2, from: 8, to: 8, endCh: 3, endTo: 5 }],
      getVerses,
      label,
    );
    const refs = lines.map(l => l.split('　')[0]);
    assert.deepEqual(refs, [
      '歌2:8', '歌2:9', '歌2:10', '歌2:11', '歌2:12', '歌2:13', '歌2:14', '歌2:15', '歌2:16', '歌2:17',
      '歌3:1', '歌3:2', '歌3:3', '歌3:4', '歌3:5',
    ]);
    assert.match(lines[0], /二章第8節/);
    assert.match(lines[14], /三章第5節/);
  });
  it('同章八節至十二節列出 5 節', async () => {
    const lines = await linesForOutlineRefs(
      [{ osis: 'Song', ch: 2, from: 8, to: 12 }],
      getVerses,
      label,
    );
    assert.deepEqual(lines.map(l => l.split('　')[0]), ['歌2:8', '歌2:9', '歌2:10', '歌2:11', '歌2:12']);
  });
  it('超過上限改寫從畧，不灌滿', async () => {
    const lines = await linesForOutlineRefs(
      [{ osis: 'Song', ch: 1, from: 1, to: 50 }],
      getVerses,
      label,
    );
    assert.equal(lines.length, 1);
    assert.match(lines[0], /從畧/);
    assert.ok(MAX_OUTLINE_VERSES <= 50);
  });
});
