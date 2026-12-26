import { readAppSource, readAdminSource } from './helpers/app-source.mjs';
// 0.36.1：第 4 輪 UI 實測修正
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseJSONLoose } from '../../js/stages-core.js';
import { detectTranscriptAnomaly } from '../../js/transcript-guard.js';
import { friendlyErrorMessage } from '../../js/friendly-error.js';

const read = f => f === 'js/app.js' ? readAppSource() : f === 'js/admin.js' ? readAdminSource() : readFileSync(new URL('../../' + f, import.meta.url), 'utf8');

test('AI 回覆不是 JSON：訊息簡短好懂，不把原始回覆整段給使用者看', () => {
  let err;
  try { parseJSONLoose('好的，以下是標註：第 1 句是關鍵發表。'.repeat(20)); } catch (e) { err = e; }
  assert.ok(err && err.badJson);
  assert.equal(err.message, 'AI 回覆的格式不完整，請再按一次（多半再試就會成功）。');
  assert.ok(!err.message.includes('以下是標註'));
  assert.ok(err.detail.startsWith('好的'));
  assert.equal(friendlyErrorMessage(err), err.message);
  assert.deepEqual(parseJSONLoose('```json\n{"a":1}\n```'), { a: 1 });
  assert.doesNotMatch(read('js/app.js'), /辨識結果無法解析，請按「重新辨識」（' \+ e\.message/);
});

test('交通會議的發言者標記「@spk_N：」不算異常符號（發言很短的會議不再誤報）', () => {
  const lines = ['弟兄們平安。', '好。', '請林弟兄。', '秋季班五十二位。', '壯年班結訓日期定在十二月二十日。', '謝謝。', '還有一件事。', '好的。', '那就這樣。', '阿們。'];
  const t = lines.map((x, i) => `@spk_${(i % 3) + 1}：${x}`).join('\n');
  const r = detectTranscriptAnomaly(t, 60);
  assert.ok(!r || !r.reasons.some(x => x.type === 'garbage'), JSON.stringify(r));
  const junk = '★☆♪♫'.repeat(10) + lines.join('');
  assert.ok(detectTranscriptAnomaly(junk, 60).reasons.some(x => x.type === 'garbage'), '真的亂碼仍會抓到');
});

test('逐字稿頁：清空或補回某段後，「✓ 已完成」按鈕的字跟着變', () => {
  const app = read('js/app.js');
  assert.match(app, /'data-runall': 'cloud'/);
  assert.match(app, /'data-runall': running \|\| onServer \? '' : 'local'/);
  const f = app.slice(app.indexOf('function refreshStageCounts'), app.indexOf('const autoQuoteBusy'));
  assert.match(f, /button\[data-runall\]/);
  assert.match(f, /cloudRunLabel\(allDone, rawCount, n, /);   // 0.37.1：雲端按鈕的字改由 cloudRunLabel 決定
  assert.match(f, /▶ 繼續往下做（去贅字 → 校正 → 分段）/);
});

test('改起點：打開時選好目前的設定、沒改就不動；鍵盤 Enter 在按鈕上能打開', () => {
  const app = read('js/app.js');
  assert.match(app, /const had = Object\.prototype\.hasOwnProperty\.call\(ov0, j\) \? String\(ov0\[j\]\) : 'auto';/);
  assert.match(app, /radio\('auto', \{ checked: had === 'auto' \}\)/);
  assert.match(app, /radio\('-1', \{ checked: had === '-1' \}\)/);
  assert.match(app, /if \(v === had\) return;/);
  assert.match(app, /onkeydown: ev => \{ if \(ev\.target !== ev\.currentTarget\) return;/);
});

test('歸納總結：產生後按鈕改成「重新產生歸納總結」；發佈狀態寫清楚；「發佈」用字一致', () => {
  const app = read('js/app.js');
  // 0.39.0：產生後的按鈕降級成次要鈕、字寫明會再用 AI；改由 minutesGenView 決定（flow-ui），另有確認框
  assert.match(app, /minutesGenView\(!!p\.minutes\)/);
  assert.match(app, /genBtn\.textContent = gv\.label/);
  assert.match(app, /'目前：已發佈' : '目前：還沒發佈'/);
  assert.doesNotMatch(app, /核對後再發布'|再匯出或發布/);
});

test('首頁卡片：全部做完只留「已完成」標記和「打開…」，不再寫「接著做」', () => {
  assert.match(read('js/app.js'), /steps\.every\(\(\[id\]\) => stepDone\(p, id\)\) \? `打開\$\{next\[1\]\} ›` : `接著做：\$\{next\[1\]\} ›`/);
});

test('逐字稿播放：載入中、找不到、下載失敗都有說明與「再試一次」', () => {
  const app = read('js/app.js');
  const f = app.slice(app.indexOf('const mountPlayer = () => {'), app.indexOf('playBtn.onclick = ev =>'));
  for (const s of ['正在載入錄音…', '這台裝置上找不到這段錄音', '下載雲端錄音失敗', '再試一次', '這場聚會沒有可以播放的錄音。']) assert.ok(f.includes(s), s);
});

test('範本頁：自己填過的欄位在 AI 產生前會先問；加／刪表頭與規則、改欄位種類都存草稿；貼上試產文字自動改選「貼上的逐字稿」', () => {
  const pg = read('js/templates-page.js');
  assert.match(pg, /if \(\(state\.draft \|\| formTouched\(\)\) && !await confirmBox\('重新產生範本？'/);
  assert.match(pg, /onchange: e => \{ x\.key = e\.target\.value; drawHead\(\); keep\(\); \}/);
  assert.match(pg, /F\.header\.splice\(i, 1\); drawHead\(\); keep\(\);/);
  assert.match(pg, /F\.rules\.splice\(i, 1\); drawRules\(\); keep\(\);/);
  assert.match(pg, /drawRules\(\); keep\(\); \} \}, '加一條規則'/);
  assert.match(pg, /pvSrc\.value = 'paste'/);
});

test('無障礙：發言者名字欄位有標籤；公開頁目錄可用鍵盤、Esc 關閉並回到「目錄」', () => {
  assert.match(read('js/speaker-ui.js'), /'aria-label':`第 \$\{row\.i \+ 1\} 段 \$\{row\.spk\} 的名字`/);
  const nav = read('js/outline-nav.js');
  assert.match(nav, /if \(e\.detail !== 0\) return;/);
  assert.match(nav, /e\.key === 'Escape'/);
  assert.match(nav, /fab\.focus\(\{ preventScroll: true \}\)/);
});

test('設定頁：Google 按鈕載入不了只顯示說明，不跳「綁定失敗」；說明文字用「藉着」', () => {
  const app = read('js/app.js');
  assert.doesNotMatch(app, /'Google 登入按鈕載入失敗：' \+ e\.message\)\); fail\(e\);/);
  assert.ok(!app.includes('藉著'));
});
