// 0.39.0 群組 2：簡轉繁白名單（報名表、點名表、是只、和弦、稽核…）；前台與 Worker 共用 js/text.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../../js/opencc-global.js';
import { s2t, normalizeChinese, ministryWording } from '../../js/text.js';

test('繁體本來就對的詞不再被簡轉繁改壞', () => {
  assert.equal(s2t('報名表新增一個欄位'), '報名表新增一個欄位');
  assert.equal(s2t('點名表要先印出來'), '點名表要先印出來');
  assert.equal(s2t('不是只靠全時間'), '不是只靠全時間');
  assert.equal(s2t('這是只有我們才知道的'), '這是只有我們才知道的');
  assert.equal(s2t('字才算，這才是生命'), '字纔算，這纔是生命');   // 才→纔 維持現狀（Isaiah 決定不動）
  assert.equal(s2t('唱和弦、練習'), '唱和弦、練習');
  assert.equal(s2t('稽核與考核，核准後核定，再核算；待核事項'), '稽核與考核，核准後核定，再核算；待核事項');
  assert.equal(normalizeChinese('報名表有「暫存」功能，不是只靠自己'), '報名表有「暫存」功能，不是只靠自己');
});

test('簡體輸入照常轉成繁體（白名單不影響簡體）', () => {
  assert.equal(s2t('报名表'), '報名表');
  assert.equal(s2t('点名表'), '點名表');
  assert.equal(s2t('这是只猫'), '這是隻貓');
  assert.equal(s2t('报名表不是只靠自己。'), '報名表不是隻靠自己。');   // 簡體句裏的「是只」維持 OpenCC 原本的判斷（簡體的「只」本來就有兩種讀法）
  assert.equal(s2t('這是只有我們知道的。这是只猫。'), '這是只有我們知道的。這是隻貓。');   // 逐句判斷：繁體那句保護，簡體那句照轉
  assert.equal(s2t('台灣'), '臺灣');
  assert.equal(s2t('台灣的點名表，這是只有'), '臺灣的點名表，這是只有');   // 「台」不算簡體證據：這句沒有真正的簡體字，是只保護
});

test('一般字詞不受影響：手錶、一隻羊、纔／唸維持原樣、混合句', () => {
  assert.equal(s2t('手錶'), '手錶');
  assert.equal(s2t('一隻羊'), '一隻羊');
  assert.equal(s2t('腕表'), '腕錶');
  assert.equal(s2t('未念到'), '未唸到');
  assert.equal(s2t('點名表，报名表，名表'), '點名表，報名表，名錶');
});

test('職事用字照常（着、裏、藉着）；原文含私用區字元時不做保護、不會亂換', () => {
  assert.equal(normalizeChinese('藉著主，留著，報名表'), '藉着主，留着，報名表');
  const odd = '\uE000報名表';
  assert.equal(typeof s2t(odd), 'string');
  assert.equal(ministryWording(s2t('裡面有報名表')).text, '裏面有報名表');
});

test('逐字辨識與紀要走的 normalizeChinese 都保護（原始碼接線）', async () => {
  const { readFileSync } = await import('node:fs');
  const t = readFileSync(new URL('../../js/text.js', import.meta.url), 'utf8');
  assert.match(t, /S2T_KEEP = \[[^\]]*報名表[^\]]*點名表[^\]]*和弦[^\]]*稽核/);
  assert.match(t, /export function normalizeChinese[\s\S]*?s2t\(text\)/);
});
