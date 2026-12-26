import { readAppSource, readAdminSource } from './helpers/app-source.mjs';
// 0.37.1：第 6 輪 UI 實測修正
import { FRONT, API } from './_version.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
const read = f => f === 'js/app.js' ? readAppSource() : f === 'js/admin.js' ? readAdminSource() : readFileSync(new URL('../../' + f, import.meta.url), 'utf8');

test('版本 0.48.7 五處一致', () => {
  for (const f of ['version.json', 'js/version.js', 'sw.js', 'index.html', 'page.html']) assert.ok(read(f).includes(FRONT), f);
});

test('平板寬度導覽列用短標籤、不斷行（以前「工／具」「設／定」一字一行）', () => {
  const css = read('css/app.css');
  assert.match(css, /\.nav a \{ white-space: nowrap; \}/);
  assert.match(css, /@media \(min-width: 521px\) and \(max-width: 899px\) \{\n  \.nav \.nav-full \{ display: none; \}\n  \.nav \.nav-short \{ display: inline; \}/);
});

test('雲端流程：上次沒做完時不重複放大按鈕；還有段落沒辨識時按鈕不寫「去贅字 → 校正 → 分段」；已上傳過不再寫「上傳完成後會自動開始」', () => {
  const app = read('js/app.js');
  assert.match(app, /const cloudBtn = onServer \|\| failedLast \? null :/);
  const fn = new Function(app.slice(app.indexOf('function cloudRunLabel'), app.indexOf('/** 0.36.0：改了某段逐字稿後')) + '; return cloudRunLabel;')();
  assert.equal(fn(false, 0, 3), '開始轉逐字稿');
  assert.equal(fn(false, 1, 3), '繼續做完（先補辨識還沒做的段落）');
  assert.equal(fn(false, 3, 3), '繼續做完（去贅字 → 校正 → 分段）');
  assert.match(fn(true, 3, 3), /已完成/);
  assert.match(app, /\$\{rawCount \|\| L \? '' : '上傳完成後會自動開始；'\}/);
});

test('字數偏少的提示：雲端原檔時不叫人按不存在的「重做」', () => {
  const app = read('js/app.js');
  assert.match(app, /cloudSourceOf\(p\) \? '可以到下面「檢視與校對」邊聽邊看；要重新辨識，按下面的「重跑這些段」/);
});

test('畫面文字用「裏」不用「裡」', () => {
  for (const f of ['js/public.js', 'js/app.js', 'js/admin.js', 'js/quote-auto.js', 'index.html', 'page.html', 'admin.html']) {
    const lines = read(f).split('\n').filter(l => /裡/.test(l) && !/^\s*(\/\/|\*|\/\*\*)/.test(l) && !/裡: '裏'|'裡':'裏'|'裡': '裏'/.test(l));
    assert.deepEqual(lines, [], f);
  }
});
