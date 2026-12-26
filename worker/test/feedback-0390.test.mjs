import { readAppSource, readAdminSource } from './helpers/app-source.mjs';
// 0.39.0／1.30.0：使用者回饋 12/2 這一輪（群組 1、3、4、5、6 與紀要用字）
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { shareLinkInfo, isLocalOnlyHash } from '../../js/share-link.js';
import { lineNotifyText, minutesGenView, REGEN_CONFIRM, readProcessOptions, writeProcessOptions, processFlags, processSummary, PROCESS_KEY } from '../../js/flow-ui.js';
import { stepDone } from '../../js/steps.js';
import { judgeFinish, notifyText, pipelineSpecCfg, firstTextStage, chunkReallyDone } from '../src/pipeline-notify.js';
import { P } from '../../js/prompts.js';
import { coreCorrect, corePara } from '../../js/stages-core.js';

const root = new URL('../../', import.meta.url);
const read = f => f === 'js/app.js' ? readAppSource() : f === 'js/admin.js' ? readAdminSource() : readFileSync(new URL(f, root), 'utf8');
const BASE = 'https://rt.example/index.html#/p/local-1';

/* ---------- 群組 1：複製分享連結 ---------- */
test('分享連結：發佈網頁用 page.html?id=，不會是 #/p/ 本機網址', () => {
  const i = shareLinkInfo({ serverId: 'm123', webPublished: true }, BASE);
  assert.equal(i.mode, 'web'); assert.equal(i.canCopy, true);
  assert.equal(i.url, 'https://rt.example/page.html?id=m123');
  assert.ok(!i.url.includes('#/p/'));
});
test('分享連結：公開協作用 #/c/；私密、沒同步、已選發佈但未發佈都不能複製並說明原因', () => {
  const c = shareLinkInfo({ serverId: 'm9', collab: true }, BASE);
  assert.equal(c.mode, 'collab'); assert.equal(c.url, 'https://rt.example/index.html#/c/m9');
  for (const p of [{}, { collab: true }, { webIntent: true, serverId: 'x' }, { serverId: 'x', serverGone: true, webPublished: true }]) {
    const r = shareLinkInfo(p, BASE);
    assert.equal(r.canCopy, false); assert.equal(r.url, ''); assert.ok(r.note.length > 5);
  }
  assert.equal(isLocalOnlyHash('#/p/abc/transcript'), true);
  assert.equal(isLocalOnlyHash('#/c/abc'), false);
});
test('分享連結：「複製」改「複製全文」；缺少連結時不複製 #/p/', () => {
  const pdf = read('js/pdf-export.js');
  assert.match(pdf, /'複製全文'/);
  assert.doesNotMatch(read('js/app.js'), /copyText\([^)]*location\.href/);
  assert.match(read('js/app.js'), /'#\/c\/' \+ encodeURIComponent\(mid\)/);   // 找不到這場時的複製欄用 #/c/
  assert.match(read('sw.js'), /js\/share-link\.js/);
  assert.match(read('sw.js'), /js\/share-bar\.js/);
  assert.match(read('sw.js'), /js\/process-box\.js/);
});

/* ---------- 群組 3：貴／破壞性操作降級＋確認 ---------- */
test('重新產生歸納總結：產生前是主要鈕、產生後降成次要鈕並寫明有費用；確認框有按鈕字', () => {
  assert.match(minutesGenView(false).cls, /primary/);
  const v = minutesGenView(true);
  assert.doesNotMatch(v.cls, /primary/); assert.match(v.label, /會再用一次 AI/);
  assert.match(REGEN_CONFIRM.body, /費用/); assert.match(REGEN_CONFIRM.body, /蓋掉/); assert.equal(REGEN_CONFIRM.ok, '確定重新產生');
  assert.match(read('js/app.js'), /REGEN_CONFIRM[\s\S]{0,200}danger/);
});
test('清空欄位：預設就先確認（danger），說明無法復原', () => {
  const ui = read('js/ui.js');
  assert.match(ui, /minConfirm = 1/);
  assert.match(ui, /danger: true/);
  assert.match(ui, /無法復原/);
});

/* ---------- 群組 5：LINE undefined ---------- */
test('LINE 狀態文字：沒有原因時不會出現 undefined', () => {
  for (const nt of [{ ok: false }, { ok: false, error: undefined }, { ok: false, error: '' }, {}, { error: null }]) {
    const t = lineNotifyText(nt); assert.ok(!/undefined|null/.test(t), JSON.stringify(nt) + ' → ' + t);
  }
  assert.match(lineNotifyText({ ok: false, error: '尚未綁定 LINE' }), /尚未綁定 LINE/);
  assert.match(lineNotifyText({ ok: true }), /已送出/);
  assert.match(lineNotifyText({ skipped: 'partial' }), /一部分/);
  assert.equal(lineNotifyText(null), '');
  assert.match(read('js/app.js'), /lineNotifyText\(/);
});

/* ---------- 紀要用字（不動匯出檔名規則） ---------- */
test('歸納總結的標題與提示用「紀要」；匯出檔名規則仍是「…會議記錄」「…信息逐字稿」', () => {
  const t = P.minutes({ title: '照顧者事奉交通紀要', date: '' });
  assert.match(t, /會議紀要/); assert.doesNotMatch(t, /會議記要/);
  assert.match(read('js/audio.js'), /事奉交通'}紀要/);
  const app = read('js/app.js');
  assert.doesNotMatch(app, /交通記要|會議記要/);
  const fn = read('js/filenames.js');   // 檔名規則維持：不含「紀要」
  assert.match(fn, /\+ '會議記錄'/); assert.match(fn, /'信息逐字稿'/); assert.doesNotMatch(fn, /紀要/);
});

/* ---------- 群組 6：只轉寫／不去贅字／核對書報 ---------- */
const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };
test('整理程度：預設完整整理、去贅字開；選擇存起來；壞資料回預設', () => {
  const st = mem();
  assert.deepEqual(readProcessOptions(st), { mode: 'full', clean: true });
  writeProcessOptions({ mode: 'transcribe', clean: false }, st);
  assert.deepEqual(readProcessOptions(st), { mode: 'transcribe', clean: false });
  st.setItem(PROCESS_KEY, '{bad'); assert.deepEqual(readProcessOptions(st), { mode: 'full', clean: true });
  assert.deepEqual(readProcessOptions(null), { mode: 'full', clean: true });
});
test('整理程度 → 送給後端的旗標：只轉寫強制不核對書報；不去贅字只影響完整流程', () => {
  assert.deepEqual(processFlags({ mode: 'full', clean: true }, true), { autoQuotes: true });
  assert.deepEqual(processFlags({ mode: 'full', clean: true }, false), { autoQuotes: false });
  assert.deepEqual(processFlags({ mode: 'full', clean: false }, true), { skipClean: true, autoQuotes: true });
  assert.deepEqual(processFlags({ mode: 'transcribe', clean: false }, true), { transcribeOnly: true, autoQuotes: false });
  assert.match(processSummary({ mode: 'transcribe' }), /接著整理/);
  assert.match(processSummary({ mode: 'full', clean: false }, false), /^完整整理：逐字辨識 → 用字/);
});
const cfg = { models: { light: 'a', analyze: 'b' }, wording: true, glossary: ['x'] };
test('Worker 存進流程的 cfg：只轉寫不留 autoQuotes；不去贅字；預設行為不變', () => {
  assert.deepEqual(pipelineSpecCfg({ ...cfg, autoQuotes: true }), { models: { light: 'a', analyze: 'b' }, wording: true, glossary: ['x'], autoQuotes: true });
  assert.deepEqual(pipelineSpecCfg({ ...cfg }), { models: { light: 'a', analyze: 'b' }, wording: true, glossary: ['x'] });
  const only = pipelineSpecCfg({ ...cfg, autoQuotes: true, transcribeOnly: true, skipClean: true });
  assert.equal(only.transcribeOnly, true); assert.equal(only.autoQuotes, undefined); assert.equal(only.skipClean, undefined);
  assert.equal(pipelineSpecCfg({ ...cfg, skipClean: true }).skipClean, true);
});
test('辨識完的下一階段：預設去贅字、不去贅字直接校正、只轉寫就完成', () => {
  assert.equal(firstTextStage({ cfg: {} }), 'clean');
  assert.equal(firstTextStage({}), 'clean');
  assert.equal(firstTextStage({ cfg: { skipClean: true } }), 'correct');
  assert.equal(firstTextStage({ cfg: { transcribeOnly: true } }), 'done');
  assert.equal(firstTextStage({ cfg: { transcribeOnly: true, skipClean: true } }), 'done');
});
test('完成判斷與通知：只轉寫用逐字辨識的字判斷；訊息寫清楚沒整理，不說「去贅字、校正、分段都做好」', () => {
  const rawRow = i => ({ i, stage: 'done', data: JSON.stringify({ raw: '有字' }) });
  const spec = { cfg: { transcribeOnly: true } };
  assert.equal(chunkReallyDone(rawRow(0), spec), true);
  assert.equal(chunkReallyDone(rawRow(0), { cfg: {} }), false);   // 完整流程仍要有分段文字
  assert.equal(judgeFinish(spec, [rawRow(0), rawRow(1)]).kind, 'complete');
  assert.equal(judgeFinish({ cfg: {} }, [rawRow(0), rawRow(1)]).kind, 'fail');
  assert.equal(judgeFinish(spec, [rawRow(0), { i: 1, stage: 'done', data: JSON.stringify({ raw: '' }) }]).kind, 'warn');
  const t = notifyText({ kind: 'complete', label: 'L', spec, n: 2, link: 'U' });
  assert.match(t, /只轉寫/); assert.match(t, /接著整理/); assert.doesNotMatch(t, /去贅字、校正、分段都做好/); assert.doesNotMatch(t, /核對書報：/);
  const full = notifyText({ kind: 'complete', label: 'L', spec: { cfg: {} }, n: 2, link: 'U' });
  assert.match(full, /去贅字、校正、分段都做好了/);
  assert.match(notifyText({ kind: 'complete', label: 'L', spec: { cfg: { skipClean: true } }, n: 2, link: 'U' }), /不去贅字/);
});
test('步驟進度：只轉寫且每段有字＝逐字稿完成、下一步解鎖；沒標記或有空段不算', () => {
  const mk = extra => ({ type: 'meeting', audio: { chunks: [{ i: 0 }, { i: 1 }] }, stages: { raw: ['甲', '乙'], clean: [], correct: [], para: [] }, ...extra });
  assert.equal(stepDone(mk({}), 'transcript'), false);
  assert.equal(stepDone(mk({ transcribeOnly: true }), 'transcript'), true);
  assert.equal(stepDone(mk({ transcribeOnly: true, stages: { raw: ['甲', ''], clean: [], correct: [], para: [] } }), 'transcript'), false);
  assert.equal(stepDone(mk({ transcribeOnly: true, stages: { raw: ['甲'], clean: [], correct: [], para: [] } }), 'transcript'), false);
  assert.equal(stepDone(mk({ transcribeOnly: true, minutes: '紀要' }), 'minutes'), true);
  const msg = mk({ type: 'message', transcribeOnly: true, noOutline: true });
  assert.equal(stepDone(msg, 'outline'), true); assert.equal(stepDone(msg, 'merge'), true);
  // 「接著整理」開了完整流程後旗標清掉，就回到看分段稿
  assert.equal(stepDone({ ...mk({}), transcribeOnly: false }, 'transcript'), false);
});
test('不去贅字：校正與分段沒有 clean 文字時改用逐字辨識原文（不會拿到 undefined）', async () => {
  const seen = [];
  const ai = { generate: async parts => { seen.push(JSON.stringify(parts)); return { text: '甲一二三四五六七八九十，乙。' }; }, generateJSON: async () => ({ fixes: [] }) };
  const p = { stages: { raw: ['原文逐字辨識內容。'], clean: [], correct: [], para: [] }, flags: {}, corrections: [], quotes: [], audio: { chunks: [{ i: 0 }] }, type: 'message' };
  try { await coreCorrect(p, 0, { ai, cfg: { models: { light: 'a', analyze: 'b' }, wording: false, glossary: [] } }); } catch { /* 假的 AI 回傳格式不全沒關係，只看有沒有拿原文去做 */ }
  assert.ok(!seen.some(s => s.includes('undefined')), '不該把 undefined 送給 AI');
  assert.match(read('js/stages-core.js'), /hasStageText\(p\.stages\.clean\[i\]\)/);
  assert.equal(typeof corePara, 'function');
});
test('接線：Worker 三處（前台逐段、整篇原檔、邊錄邊傳）都用 pipelineSpecCfg；前台依整理程度送旗標；只有不是從頭開始且每段都有辨識才強制接著整理', () => {
  const pl = read('worker/src/pipeline.js'); const lv = read('worker/src/live.js');
  assert.equal((pl.match(/pipelineSpecCfg\(cfg\)/g) || []).length, 2); assert.match(lv, /pipelineSpecCfg\(cfg\)/);
  assert.match(pl, /firstTextStage\(spec\)/);
  const au = read('js/audio.js');
  assert.match(au, /cfg: pipelineCfg\(p, proc\)/);
  assert.match(au, /const allRaw = !fresh && \(chunks \|\| \[\]\)\.length > 0 && chunks\.every\(c => c\.raw\)/);
  assert.match(au, /mode: 'full'/);
  const app = read('js/app.js');
  assert.match(app, /processBox\(\)/); assert.match(app, /接著整理（去贅字 → 校正 → 分段）/);
  assert.match(read('js/live-seg.js'), /pipelineCfg\(p\)/);
});
test('畫面接線：分享列的位置用 id（h() 不支援 #）；首頁重疊重畫只留最新一次', () => {
  const app = read('js/app.js');
  assert.match(app, /h\('div', \{ id: 'share-slot' \}\)/);
  assert.doesNotMatch(app, /h\('div#share-slot'\)/);
  assert.match(app, /const seq = \+\+homeSeq;/);
  assert.match(app, /if \(seq !== homeSeq \|\| !el\.isConnected\) return;/);
});
