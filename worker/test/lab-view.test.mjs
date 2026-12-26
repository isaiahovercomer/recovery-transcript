import { readAppSource } from './helpers/app-source.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { LAB_LANG, labTotalText, labLangText, labZeroNote } from '../../js/lab-view.js';
import { textStats } from '../src/lab.js';

const ok = (chars, total, lang) => ({ ok: true, chars, total, lang });

test('小實驗結果表：「總字數／語言」兩欄；後端 1.15.1 以前的紀錄沒有這兩個數字就顯示 —', () => {
  assert.equal(labTotalText(ok(0, 505, 'latin')), '505');
  assert.equal(labTotalText(ok(0, 0, 'none')), '0');
  assert.equal(labLangText(ok(0, 505, 'latin')), '英文等');
  assert.equal(labLangText(ok(812, 830, 'zh')), '中文');
  assert.equal(labLangText(ok(0, 0, 'none')), '沒有字');
  assert.equal(labLangText({ ok: true, chars: 3, total: 9, lang: 'xx' }), 'xx');   // 沒看過的代碼照原樣
  for (const old of [{ ok: true, chars: 0 }, null, undefined]) { assert.equal(labTotalText(old), '—'); assert.equal(labLangText(old), '—'); }
});

test('語言代碼和後端 textStats 回的是同一組', () => {
  const seen = ['', '神愛世人，甚至將祂的獨生子賜給他們', 'for God so loved the world', 'こんにちは ありがとう', '神 loved 世 the 人 world こん'].map(t => textStats(t).lang);
  assert.deepEqual([...new Set(seen)].sort(), Object.keys(LAB_LANG).sort());
});

test('三種聽法的中文字數都是 0：分得出「沒有聲音」和「有人講話但不是中文」；有中文或舊紀錄就不多說', () => {
  // 2026-11-29 重跑的三次都是這個樣子（中文 0、總字數 500～630、latin）
  const english = { a1: ok(0, 505, 'latin'), a2: ok(0, 505, 'latin'), a3: ok(0, 501, 'latin') };
  assert.match(labZeroNote(english), /有人講話，但不是中文/);
  assert.match(labZeroNote({ a1: ok(0, 0, 'none'), a2: ok(0, 0, 'none'), a3: ok(0, 0, 'none') }), /沒有聲音/);
  assert.equal(labZeroNote({ a1: ok(812, 830, 'zh'), a2: ok(790, 801, 'zh'), a3: ok(805, 820, 'zh') }), '');
  assert.equal(labZeroNote({ a1: ok(0, 505, 'latin'), a2: ok(0, 505, 'latin'), a3: ok(640, 660, 'zh') }), '', '只有一家是 0 不屬於這兩種情況');
  assert.equal(labZeroNote({ a1: { ok: true, chars: 0 }, a2: { ok: true, chars: 0 }, a3: { ok: true, chars: 0 } }), '', '舊紀錄沒有總字數');
  assert.equal(labZeroNote({ a1: ok(0, 505, 'latin') }), '', '還沒做完');
  assert.equal(labZeroNote({ a1: ok(0, 505, 'latin'), a2: { ok: false, error: 'x' }, a3: ok(0, 501, 'latin') }), labZeroNote(english));
  assert.equal(labZeroNote(null), '');
});

test('管理後台的表頭和每一列的欄數對得上（7 欄；失敗那一列橫跨 6 欄）', () => {
  const src = readFileSync(new URL('../../js/admin.js', import.meta.url), 'utf8');
  const head = src.match(/\['聽法'[^\]]*\]/)[0];
  assert.deepEqual(JSON.parse(head.replace(/'/g, '"')), ['聽法', '花了', '中文字數', '總字數', '語言', '詞彙表命中', '和現有逐字稿相近']);
  const row = src.match(/const rowA = [^\n]*\n[^\n]*/)[0];
  assert.equal((row.match(/h\('td', (null|\{ style: [^}]*\}),/g) || []).length, 1 + 6);
  assert.match(row, /colspan: 6/);
  assert.match(src, /h\('div\.tablewrap', null, h\('table\.tbl', \{ style: 'white-space:nowrap' \}/, '手機上七欄排不下：不折行、可以左右滑');
});

test('首頁與說明不再說主流程會自動降噪', () => {
  const app = readAppSource();
  for (const gone of ['自動降噪', '改為本機降噪', '取消降噪後重新處理', '做逐字稿時會自動做同樣的處理', '決定 AI 降噪強度，效果比邊錄邊降噪好']) assert.ok(!app.includes(gone), gone);
  assert.match(app, /flowCard\('1', '錄音', '[^']*原始錄音直接上傳[^']*'\)/);
  assert.match(app, /降噪是選用工具/);
});
