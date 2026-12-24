import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findHymnRefs, lookupHymn, hymnNotesFor, lyricsText } from '../../js/hymn-ref.js';

test('找詩歌首數：Hymns 724 and 725、New Songs、中文詩歌第N首', () => {
  assert.deepEqual(findHymnRefs('Let us turn to Hymns 724 and 725. Listen.', 'en2zh'), [{ kind: 'h', n: 724 }, { kind: 'h', n: 725 }]);
  assert.deepEqual(findHymnRefs('In hymn number 724, verse one', 'en2zh'), [{ kind: 'h', n: 724 }]);
  assert.deepEqual(findHymnRefs('New Songs 526', 'en2zh'), [{ kind: 'ns', n: 526 }]);
  assert.deepEqual(findHymnRefs('沒有詩歌', 'en2zh'), []);
  assert.deepEqual(findHymnRefs('請看詩歌第524首', 'zh2en'), [{ kind: 'ch', n: 524 }]);
});

test('首數對照：英文 724 ＝ 中文詩歌 524《我是一隻籠中小鳥》', () => {
  const h = lookupHymn({ kind: 'h', n: 724 }, 'en2zh');
  assert.equal(h.otherNum, '524'); assert.equal(h.otherKind, 'ch'); assert.equal(h.otherTitle, '我是一隻籠中小鳥'); assert.equal(h.file, 'h_724');
  const r = lookupHymn({ kind: 'ch', n: 524 }, 'zh2en');
  assert.equal(r.otherNum, '724'); assert.equal(r.otherTitle, 'A little bird I am');
  assert.equal(lookupHymn({ kind: 'h', n: 99999 }, 'en2zh'), null);
});

test('附給模型的詩歌對照：首數寫中文、歌詞取中文原文；取不到歌詞時只附首數', async () => {
  const data = { stanzas: [{ s: '1', en: ['A little bird I am,'], zh: ['我是一隻籠中小鳥，', '被關離了空中田野。'] }] };
  assert.equal(lyricsText(data, 'en2zh'), '1　我是一隻籠中小鳥，被關離了空中田野。');
  const urls = [];
  const ok = await hymnNotesFor('Turn to Hymns 724.', 'en2zh', async u => { urls.push(u); return { ok: true, json: async () => data }; }, new Map());
  assert.match(ok, /英文 Hymns 724 ＝ 中文《詩歌》第 524 首「我是一隻籠中小鳥」/);
  assert.match(ok, /1　我是一隻籠中小鳥/);
  assert.equal(urls[0], 'https://hymn-translation.pages.dev/data/hymn/h_724.json');
  const bad = await hymnNotesFor('Hymns 724', 'en2zh', async () => { throw new Error('down'); }, new Map());
  assert.match(bad, /第 524 首/); assert.match(bad, /詩歌原文待核對/);
  assert.equal(await hymnNotesFor('no hymn here', 'en2zh', async () => { throw new Error('x'); }, new Map()), '');
});

test('找詩歌首數：hymnbook, in numbers 724 and 725 這類講法也認得；不把年份當首數', () => {
  assert.deepEqual(findHymnRefs('We have several hymns by Madame Guyon in our hymnbook, in numbers 724 and 725. I will read some.', 'en2zh'), [{ kind: 'h', n: 724 }, { kind: 'h', n: 725 }]);
  assert.deepEqual(findHymnRefs('Hymns #724 and #725', 'en2zh'), [{ kind: 'h', n: 724 }, { kind: 'h', n: 725 }]);
  assert.deepEqual(findHymnRefs('Let me read from Hymns 724, verse 1.', 'en2zh'), [{ kind: 'h', n: 724 }]);
  assert.deepEqual(findHymnRefs('In 2020 hymns were few.', 'en2zh'), []);
});

test('比對講者唸了哪幾節：只附唸到的節，講者字句和詩歌本有小出入也對得上', async () => {
  const { spokenStanzas } = await import('../../js/hymn-ref.js');
  const data = { stanzas: [
    { s: '1', en: ['A little bird I am,', 'Shut from the fields of air,', 'And in my cage I sit and sing', 'To Him who placed me there;'], zh: ['我是一隻籠中小鳥，'] },
    { s: '2', en: ['Nought have I else to do,', 'I sing the whole day long;', 'And He whom most I love to please', 'Doth listen to my song;'], zh: ['禁中我無他事可作，'] },
    { s: '3', en: ['Thou hast an ear to hear', 'A heart to love and bless;', 'And though my notes were e’er so rude,'], zh: ['哦神，你是有耳能聽，'] },
  ] };
  const said = 'She says, "A little bird I am, shut from the fields of air, and in my cage I sit and sing to Him who placed me there." Amen. "Naught have I else to do, I sing the whole day long, and He whom most I love to please doth listen to my song."';
  assert.deepEqual(spokenStanzas(said, data, 'en2zh').map(s => s.s), ['1', '2']);
  const n = await hymnNotesFor('In hymnal numbers 724. ' + said, 'en2zh', async () => ({ ok: true, json: async () => data }), new Map());
  assert.match(n, /已比對出來/); assert.match(n, /1　我是一隻籠中小鳥/); assert.doesNotMatch(n, /哦神，你是有耳能聽/);
});

test('實際講法：in our hymnal there are a couple of hymns by Madame Guyon in 724 and 725', () => {
  assert.deepEqual(findHymnRefs('I think in our hymnal there are a couple of hymns by Madame Guyon in 724 and 725. I will read.', 'en2zh'), [{ kind: 'h', n: 724 }, { kind: 'h', n: 725 }]);
});
