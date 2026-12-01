// 0.34.1：全站檢查（2026-12-01）前台修正
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeTemplateDraft } from '../../js/template-schema.js';

test('範本整理：保留發言者提示與「從定稿學到」的規則來源（以前在範本頁按儲存就被清掉、改成 ai）', () => {
  const { template } = normalizeTemplateDraft({
    name: '北區交通', learnedRules: [{ text: '數字用阿拉伯數字', by: 'learned', from: [] }, { text: '人名加弟兄', by: 'user', from: [] }],
    speakerHints: [{ name: '林弟兄', topics: ['訓練中心'], cues: ['自稱我是林弟兄'] }, { name: '' }],
  });
  assert.deepEqual(template.body.learnedRules.map(r => r.by), ['learned', 'user']);
  assert.deepEqual(template.body.speakerHints, [{ name: '林弟兄', topics: ['訓練中心'], cues: ['自稱我是林弟兄'] }]);
  const plain = normalizeTemplateDraft({ name: 'x' }).template;
  assert.equal('speakerHints' in plain.body, false);
});

import { exportBasename } from '../../js/filenames.js';
test('檔名太長時只縮短名稱，篇數、種類與日期都留著（最長 80 字）', () => {
  const long = '二〇二六年秋季長老及負責弟兄訓練暨國際華語特會與各地召會配搭服事交通'.repeat(3);
  const t = exportBasename({ name: long + ' 第三篇', outline: { text: '' } }, 'transcript');
  assert.ok([...t].length <= 80, t);
  assert.match(t, /第三篇信息逐字稿$/);
  const m = exportBasename({ name: long, type: 'meeting' }, 'minutes');
  assert.match(m, /會議記錄$/);
  const r = exportBasename({ name: long, type: 'meeting', date: '2026-11-30' }, 'recording');
  assert.match(r, /錄音 2026-11-30$/);
  assert.equal(exportBasename({ name: '2026 秋季 第一篇' }, 'transcript'), '2026 秋季 第一篇信息逐字稿');
});

import { bindAutosave, flushAllDrafts, detachAllDrafts } from '../../js/autosave.js';
test('存不進去時 flushAllDrafts 回傳 false（換頁前會先問），存好了回傳 true', async () => {
  const mk = () => { const ls = {}; return { value: '', addEventListener: (k, f) => { ls[k] = f; }, removeEventListener() {} }; };
  const a = mk();
  bindAutosave(a, { save: async () => { throw new Error('QuotaExceededError'); }, onError: () => {} });
  a.value = '剛打的字';
  assert.equal(await flushAllDrafts(), false);
  detachAllDrafts();
  const b = mk();
  bindAutosave(b, { save: async () => {} });
  b.value = '好了';
  assert.equal(await flushAllDrafts(), true);
  detachAllDrafts();
});
