// 經文語言對應、去重、清掉孤立引號
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { textLang, isCitationSpoken, cleanupVerseArtifacts, formatVerseLine } from '../../js/text.js';
import { mergeSpokenSpans, applyCorrections } from '../../js/stages-core.js';

const ZH = '因為造你的，是你的丈夫；萬軍之耶和華是祂的名。救贖你的，是以色列的聖者；祂必稱為全地的神。（賽五四5）';
const EN = 'For your Maker is your Husband; Jehovah of hosts is His name. And the Holy One of Israel is your Redeemer; He is called the God of all the earth.';

test('textLang：英文信息判為 en，中文信息判為 zh', () => {
  assert.equal(textLang('In a verse like Isaiah 54:5, it says, For your Maker is your Husband.'), 'en');
  assert.equal(textLang('在以賽亞書五十四章五節這樣的經文裏，說：因為造你的，是你的丈夫。'), 'zh');
  // 已誤插入中文經文時，仍以講者正文為準
  const mixed = `In a verse like Isaiah 54:5, it says,\n\n~ ${ZH}\n\nI still remember the first time that verse was presented to me.`;
  assert.equal(textLang(mixed), 'en');
});

test('isCitationSpoken：只提出來處的不算宣讀內文', () => {
  assert.equal(isCitationSpoken('Isaiah 54:5'), true);
  assert.equal(isCitationSpoken('Isaiah 54:5, it says,'), true);
  assert.equal(isCitationSpoken('In a verse like Isaiah 54:5, it says,'), true);
  assert.equal(isCitationSpoken('賽五四5'), true);
  assert.equal(isCitationSpoken('以賽亞書五十四章五節'), true);
  assert.equal(isCitationSpoken(EN), false);
  assert.equal(isCitationSpoken(ZH), false);
});

test('formatVerseLine：依語言組行，缺該語言正文就回空', () => {
  const ref = { osis: 'Isa', ch: 54, from: 5, to: 5 };
  const en = formatVerseLine(ref, { zh: ZH, en: EN }, 'en');
  const zh = formatVerseLine(ref, { zh: ZH, en: EN }, 'zh');
  assert.match(en, /^~ For your Maker/);
  assert.match(en, /\(Isa\. 54:5\)$/);
  assert.doesNotMatch(en, /因為/);
  assert.match(zh, /^~ 因為造你的/);
  assert.match(zh, /（賽五四5）$/);
  assert.equal(formatVerseLine(ref, { zh: ZH, en: '' }, 'en'), '');
  assert.equal(formatVerseLine(ref, { zh: '', en: EN }, 'zh'), '');
});

test('cleanupVerseArtifacts：英文稿裏連續重複的中文經文與孤立引號會合併', () => {
  const src = [
    'In a verse like Isaiah 54:5, it says,',
    '',
    `~ ${ZH}`,
    '',
    '"',
    '',
    `~ ${ZH}`,
    '',
    'I still remember the first time that verse was presented to me.',
  ].join('\n');
  const out = cleanupVerseArtifacts(src);
  assert.equal((out.match(/因為造你的/g) || []).length, 1);
  assert.equal(out.includes('In a verse like Isaiah 54:5, it says,'), true);
  assert.equal(out.includes('I still remember the first time that verse was presented to me.'), true);
  assert.doesNotMatch(out, /^"$/m);
});

test('cleanupVerseArtifacts：譯文裏引號經文後又重複同一段時只留一次', () => {
  const src = [
    `在以賽亞書五十四章五節這樣的經文裏，說：『`,
    ZH,
    `』`,
    ZH,
  ].join('\n');
  const out = cleanupVerseArtifacts(src);
  assert.equal((out.match(/因為造你的/g) || []).length, 1);
  assert.match(out, /說：『/);
  assert.match(out, /』/);
});

test('cleanupVerseArtifacts：不相鄰或不同的經文不會被誤刪', () => {
  const a = '~ Blessed are the poor in spirit, for theirs is the kingdom of the heavens. (Matt. 5:3)';
  const b = '~ Blessed are those who mourn, for they shall be comforted. (Matt. 5:4)';
  const src = `He said,\n\n${a}\n\nThen later he said,\n\n${b}`;
  const out = cleanupVerseArtifacts(src);
  assert.equal(out.includes('poor in spirit'), true);
  assert.equal(out.includes('those who mourn'), true);
});

test('mergeSpokenSpans：靠近的片段與兩側引號合成一段', () => {
  const src = 'It says, "For your Maker is your Husband; Jehovah of hosts is His name. And the Holy One of Israel is your Redeemer." Then he continued.';
  const spans = mergeSpokenSpans(src, [
    'For your Maker is your Husband; Jehovah of hosts is His name.',
    'And the Holy One of Israel is your Redeemer.',
  ]);
  assert.equal(spans.length, 1);
  assert.equal(spans[0].startsWith('"'), true);
  assert.equal(spans[0].endsWith('"'), true);
  assert.equal(spans[0].includes('For your Maker'), true);
  assert.equal(spans[0].includes('your Redeemer'), true);
});

test('applyCorrections：同一節只插入一次，英文用英文恢復本，不留孤立引號', () => {
  const spoken = 'For your Maker is your Husband; Jehovah of hosts is His name. And the Holy One of Israel is your Redeemer; He is called the God of all the earth.';
  const base = `In a verse like Isaiah 54:5, it says,\n"${spoken}"\nI still remember the first time that verse was presented to me.`;
  const line = formatVerseLine({ osis: 'Isa', ch: 54, from: 5, to: 5 }, { zh: ZH, en: EN }, 'en');
  const p = { stages: {}, corrections: [{
    base,
    edits: [
      { type: 'verse', from: `"${spoken}"`, to: `\n\n${line}\n\n`, why: '宣讀', on: true },
      { type: 'verse', from: spoken, to: `\n\n${line}\n\n`, why: '宣讀', on: true },
    ],
  }] };
  applyCorrections(p, 0);
  const out = p.stages.correct[0];
  assert.equal((out.match(/For your Maker/g) || []).length, 1);
  assert.doesNotMatch(out, /因為造你的/);
  assert.doesNotMatch(out, /^"$/m);
  assert.match(out, /I still remember/);
  assert.match(out, /\(Isa\. 54:5\)/);
});
