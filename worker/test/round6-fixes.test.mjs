import { readAppSource, readAdminSource } from './helpers/app-source.mjs';
// 0.37.1／1.28.2：第 6 輪（Antigravity Neon 審查找到、逐條核對後修正）
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { collapseRepeatLoops, sanitizeTranscript } from '../../js/transcript-guard.js';
import { blocksToText, minutesBlocks } from '../../js/doc.js';
import { bindAutosave } from '../../js/autosave.js';
const read = f => f === 'js/app.js' ? readAppSource() : f === 'js/admin.js' ? readAdminSource() : readFileSync(new URL('../../' + f, import.meta.url), 'utf8');

test('collapseRepeatLoops：沒有重複時原文不動（交通會議的「@spk_N：」每行保留）', () => {
  const t = Array.from({ length: 12 }, (_, i) => `@spk_${i % 3 + 1}：我們來交通第${i}件事。`).join('\n');
  assert.equal(collapseRepeatLoops(t), t);
  assert.equal(sanitizeTranscript(t, 60).text, t);
  const para = '第一段話。第二句。\n\n第二段。第四句。第五句。第六句。';
  assert.equal(collapseRepeatLoops(para), para);
});

test('collapseRepeatLoops：重複句中間夾着換行也收成 2 次，其他行的換行保留', () => {
  const r = '開頭。\n' + '阿們。\n'.repeat(9) + '結尾。';
  assert.equal(collapseRepeatLoops(r), '開頭。\n阿們。\n阿們。\n結尾。');
});

test('blocksToText：已發佈網頁的表格（只有 rows）下載 TXT 不再整個不見', () => {
  const b = minutesBlocks('## 待辦事項\n事項｜負責\n掃地｜甲');
  const local = blocksToText(b);
  const pub = blocksToText(b.map(x => (x.k === 'table' ? { ...x, runs: [] } : x)));
  assert.equal(pub, local);
  assert.match(pub, /掃地｜甲/);
});

test('bindAutosave.markSaved：程式清空並存好後，換畫面不會把舊的空白值寫回', async () => {
  const listeners = {};
  const el = { value: '舊內容', addEventListener: (k, f) => { listeners[k] = f; }, removeEventListener() {} };
  const writes = [];
  const d = bindAutosave(el, { write: v => writes.push(v), save: async () => {}, delay: 10 });
  el.value = '';
  d.markSaved();
  assert.equal(d.dirty(), false);
  await d.flush();
  assert.deepEqual(writes, []);
  d.detach();
});

test('逐字稿：清空／貼上後同步自動存檔；重畫逐字稿時更新步驟列；一鍵跑的略過用 hasStageText', () => {
  const app = read('js/app.js');
  assert.match(app, /taDraft && taDraft\.markSaved\(\)/);
  assert.match(app, /function renderStages\(\) \{\n    stagesBox\.replaceChildren\(\);\n    refreshStepbar\(p, 'transcript'\);/);
  assert.match(app, /if \(list\.length > 1 && p\.stages\[st\] && hasStageText\(p\.stages\[st\]\[i\]\)\) continue;/);
  assert.ok(!/p\.stages\[st\]\[i\] != null/.test(app));
});

test('首頁刪掉剛開過的聚會會重畫並提示；別的分頁刪除時只在正看着那場才跳回清單', () => {
  const app = read('js/app.js');
  assert.match(app, /const viewing = current && current\.id === p\.id && \(location\.hash \|\| ''\)\.startsWith\('#\/p\/' \+ p\.id\);/);
  assert.match(app, /isDeletedId\(current\.id\) && !\(location\.hash \|\| ''\)\.startsWith\('#\/p\/' \+ current\.id\)\) current = null;/);
});

test('雲端開始／再試一次／改用 OpenAI：防連按、轉圈在按下的按鈕；播放器載入後已離開就不自動播放', () => {
  const app = read('js/app.js');
  assert.match(app, /if \(cloudStarting\) return;/);
  assert.match(app, /startCloud\(null, \{ engine: c\.engine, btn: ev\.currentTarget \}\)/);
  assert.match(app, /if \(!el\.isConnected\) \{ URL\.revokeObjectURL\(src\); return; \}/);
});

test('歸納總結清空後同步提示與範本學習；「比對初稿」在記錄空白時不能按', () => {
  assert.match(read('js/app.js'), /manualHint\.hidden = !\(String\(v \|\| ''\)\.trim\(\) && p\.minutesManualUsed\); if \(learnEl && learnEl\.refresh\) learnEl\.refresh\(\); refreshStepbar\(p, 'minutes'\);/);
  assert.match(read('js/template-learn.js'), /disabled:!p\.minutesDraft \|\| !String\(p\.minutes \|\| ''\)\.trim\(\) \|\| p\.minutesDraft === p\.minutes/);
});

test('範本頁：自訂表頭 key 不撞名、試產來源不卡在空白貼上框、退回版本後不跳舊草稿提示', () => {
  const tp = read('js/templates-page.js');
  assert.match(tp, /const nextCustomKey = \(\) => \{ let n = 1; while \(F\.header\.some\(y => y\.key === 'x' \+ n\)\) n\+\+; return 'x' \+ n; \};/);
  assert.ok(!tp.includes("'x' + (F.header.length + 1)") && !tp.includes("'x' + (i + 1)"));
  assert.match(tp, /\(was !== 'paste' \|\| pvTa\.value\.trim\(\)\)/);
  assert.match(tp, /sessionStorage\.setItem\(draftKey\(id\), JSON\.stringify\(\{ samples: \(sv && sv\.samples\) \|\| \[\] \}\)\)/);
});

test('分享錄音上傳不送 x-orig-size 自訂標頭（不在 CORS 允許清單；原檔大小走網址參數）', () => {
  assert.ok(!/headers\['x-orig-size'\]/.test(read('js/collab.js')));
  assert.match(read('js/audio-share.js'), /origSize=/);
});

test('發佈後重畫畫面（發佈狀態跟着更新）', () => {
  assert.match(read('js/publish.js'), /window\.dispatchEvent\(new HashChangeEvent\('hashchange'\)\);\n\}\s*$/);
});

test('管理後台：辨識引擎選單沒有重複的 OpenAI；退回範本按取消就不退回；已發佈網頁篩選傳到後端', () => {
  const admin = read('js/admin.js');
  const line = admin.slice(admin.indexOf('const engine = sel(c.engine'), admin.indexOf('const legacyDirectFallback'));   // 0.43.1：選單分成好幾行
  assert.equal((line.match(/\['openai'/g) || []).length, 1);
  assert.match(admin, /if \(raw === null\) return;/);
  assert.match(read('worker/src/meetings.js'), /pub: url\.searchParams\.get\('pub'\) \|\| 'all', web: url\.searchParams\.get\('web'\) \|\| 'all'/);
});

test('用字：範例、Grok／OpenAI 清理、YouTube 提示、詞彙表都用「藉着」', () => {
  for (const f of ['js/samples.js', 'js/openai.js', 'js/xai.js', 'worker/src/ingest.js', 'js/vocab.js']) assert.ok(!read(f).includes('藉著'), f);
  assert.match(read('js/samples.js'), /const SAMPLE_REV = 5;/);
});

test('前台每個 JS 檔都能以 ES module 解析（0.37.1 曾因單行函式裏的 // 註解吃掉後半行而整頁停在「載入中」）', async () => {
  const { spawnSync } = await import('node:child_process');
  const { readdirSync, readFileSync } = await import('node:fs');
  const dir = new URL('../../js/', import.meta.url);
  const files = readdirSync(dir).filter(f => f.endsWith('.js')).map(f => 'js/' + f).concat(['sw.js']);
  for (const f of files) {
    const r = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: readFileSync(new URL('../../' + f, import.meta.url), 'utf8'), encoding: 'utf8' });
    assert.equal(r.status, 0, f + '：' + (r.stderr || '').split('\n').find(l => /Error/.test(l)));
  }
});

/* ---------- 0.38.0／1.29.0：Isaiah 的三項決定 ---------- */
test('改為只給自己：有公開閱讀頁時明講會下架、按鈕寫「只給自己並下架網頁」；離線時的提示說明下架前網頁仍在', async () => {
  const { privateConfirmText, privateConfirmLabel, privateDoneText } = await import('../../js/cloud-sync.js');
  assert.match(privateConfirmText({ webPublished: true }), /^這場聚會目前有免登入的公開閱讀頁，改為只給自己參看會把這一頁下架/);
  assert.doesNotMatch(privateConfirmText({ webPublished: false }), /目前有免登入的公開閱讀頁/);
  assert.match(privateConfirmText(), /不會自動刪除/);
  assert.equal(privateConfirmLabel({ webPublished: true }), '只給自己並下架網頁');
  assert.equal(privateConfirmLabel({}), '只給自己');
  assert.match(privateDoneText(true, true), /公開閱讀頁已下架/);
  assert.match(privateDoneText('queued', true), /恢復連線後會更新雲端並下架公開閱讀頁（下架前網頁仍在）/);
  assert.doesNotMatch(privateDoneText(true, false), /下架/);
});

test('改為只給自己：佇列重送一定再送一次私密；網頁只有真的下架後才標成沒發佈；連不上時回 queued', () => {
  const c = read('js/collab.js');
  const fn = c.slice(c.indexOf('export async function applyShareMode('), c.indexOf('export async function deleteBackend('));
  assert.match(fn, /isOwnerOrAdmin\(p, currentUser\(\)\) && \(p\.collab \|\| fromQueue\)/);
  assert.match(fn, /try \{ await unpublishPage\(p\); \}\s*catch \(e\) \{ if \(isTransientNetError\(e\)\) return queuePrivate\(\); throw e; \}/);
  assert.match(fn, /if \(fromQueue\) throw new Error/);
  assert.ok(fn.indexOf('return queuePrivate()') < fn.lastIndexOf('p.webPublished = false;'), 'queued 時不會走到 webPublished = false');
  assert.match(read('js/app.js'), /applyShareMode\(project, \{ mode, fromQueue: true \}\)/);
  assert.match(c, /privateConfirmText\(p\), \[\['返回', false\], \[privateConfirmLabel\(p\), true, 'primary'\]\]/);
  assert.match(c, /privateConfirmText\(p\), \[\['取消', false\], \[privateConfirmLabel\(p\), true, 'primary'\]\]/);
  assert.match(c, /toast\(privateDoneText\(done, hadWeb\)\)/);
});

test('退回舊版名稱重複：前台用對話框說明', () => {
  assert.match(read('js/templates-page.js'), /if \(e && e\.code === 'duplicate_name'\) await modal\('不能退回這一版', e\.message\);/);
});

test('管理後台用字一致：頁尾、說明、錯誤訊息都寫「管理後台」', () => {
  for (const f of ['js/admin.js', 'js/app.js', 'js/help-content.js', 'admin.html', 'worker/src/live.js', 'worker/src/ingest.js']) assert.ok(!read(f).includes('管理頁'), f);
  assert.match(read('js/admin.js'), /・管理後台 v\$\{ADMIN_VERSION\}/);
  assert.match(read('js/admin.js'), /const ADMIN_VERSION = '1\.10\.0';/);
  assert.match(read('js/app.js') + read('js/help-content.js'), /管理者可以在管理後台把逐字辨識改用 Groq/);
});
