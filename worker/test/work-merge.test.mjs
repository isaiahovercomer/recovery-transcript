// 0.30.27：兩邊都有修改時先試三方合併，改的不是同一個地方就不必請人選
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeWork3, workCells, cellHashes, stableString, hashText, cellLabel } from '../../js/work-merge.js';
import {
  packWork, packRemoteWork, workSig, markWorkSynced, tryMergeRemote, isWorkDirty, applyWorkToProject,
  reconcileAndMaybePush, syncWorkOnOpen, pushProjectWork, decideWorkSync,
} from '../../js/collab-work.js';

const W = (o = {}) => packWork({ outline: { text: '', lang: 'zh', withVerses: false }, stages: {}, merge: { overrides: {} }, ...o });
const proj = (o = {}) => ({ id: 'p1', name: '測試', collab: false, serverMine: true, serverId: 'srv1',
  outline: { text: '', lang: 'zh', withVerses: false }, stages: {}, merge: { overrides: {} }, ...o });
/** 後端回來的樣子：空位是空字串、欄位洗過 */
const server = (o = {}, rev = 1, updatedAt = 1000) => ({ outline: null, stages: null, translation: null, merge: null, analysis: null, minutes: '', speakers: {}, corrections: [], quotes: [], ...o, rev, updatedAt });

test('實質相同就得到同一個字串：欄位順序、空欄位、false 都不影響', () => {
  assert.equal(stableString({ a: 1, b: '', c: [], d: {}, e: null, f: false }), stableString({ a: 1 }));
  assert.equal(stableString({ text: '甲', lang: 'zh', withVerses: false }), stableString({ lang: 'zh', text: '甲' }));
  assert.notEqual(stableString({ on: true }), stableString({ on: false }));
  assert.equal(stableString(null), '');
  assert.notEqual(hashText('甲'), hashText('乙'));
  assert.equal(cellLabel('stage:para:2'), '第 3 段的「分段」');
  assert.equal(cellLabel('outline'), '綱要');
});

test('拆成一格一格：空的不列；空綱要、空合併、空陣列都算沒有', () => {
  const c = workCells(W({ outline: { text: '  ' }, stages: { raw: ['甲', null, '', '丁'] }, minutes: '', corrections: [null, { base: 'x', edits: [] }, { from: '', to: '' }],
    quotes: [{ chunk: 0, spoken: 'a' }, { chunk: 2, spoken: 'b' }, { chunk: 0, spoken: 'c' }] }));
  assert.deepEqual([...c.keys()].sort(), ['corr:1', 'quotes:0', 'quotes:2', 'stage:raw:0', 'stage:raw:3']);
  assert.equal(c.get('quotes:0').length, 2);
});

test('這台改綱要、後端把逐字稿寫進來：合得起來，兩邊的都在', () => {
  const base = W({ outline: { text: '原綱要' } });
  const local = W({ outline: { text: '我改過的綱要' } });
  const remote = packRemoteWork(server({ outline: { text: '原綱要', lang: 'zh', withVerses: false }, stages: { raw: ['後端逐字0', '後端逐字1'], para: ['後端分段0', '後端分段1'] } }, 2));
  const r = mergeWork3({ local, base, remote });
  assert.equal(r.ok, true);
  assert.equal(r.merged.outline.text, '我改過的綱要');
  assert.deepEqual(r.merged.stages.para, ['後端分段0', '後端分段1']);
  assert.deepEqual(r.fromRemote.sort(), ['stage:para:0', 'stage:para:1', 'stage:raw:0', 'stage:raw:1']);
  assert.deepEqual(r.fromLocal, ['outline']);
});

test('兩邊都拿到同一批流程結果（這台自己取回、後端也寫了）：不算衝突；這台另外改的定稿留着', () => {
  const base = W({ outline: { text: '綱要' } });
  const local = W({ outline: { text: '綱要' }, stages: { raw: ['逐字0'], para: ['分段0'], final: ['我手改的定稿0'] },
    corrections: [{ base: '去贅字0', edits: [{ type: 'word', from: '甲', to: '乙', why: '', on: false, extra: 1 }] }],
    quotes: [{ chunk: 0, spoken: '宣讀的一句', status: 'accepted', useText: '出版原文', clientOnly: 1 }] });
  const remote = packRemoteWork(server({ outline: { text: '綱要', lang: 'zh', withVerses: false }, stages: { raw: ['逐字0'], para: ['分段0'] },
    corrections: [{ base: '去贅字0', edits: [{ type: 'word', from: '甲', to: '乙', why: '', on: true }] }],
    quotes: [{ chunk: 0, spoken: '宣讀的一句', status: 'todo' }, { chunk: 0, spoken: '後端多找到的一句', status: 'todo' }] }, 2));
  const r = mergeWork3({ local, base, remote });
  assert.equal(r.ok, true, JSON.stringify(r.conflicts));
  assert.deepEqual(r.merged.stages.final, ['我手改的定稿0']);
  assert.equal(r.merged.corrections[0].edits[0].on, false, '校正建議的勾選留這台的');
  assert.equal(r.merged.quotes.length, 2);
  assert.equal(r.merged.quotes.find(q => q.spoken === '宣讀的一句').status, 'accepted', '手動核對過的書報保留');
});

test('兩邊改了同一格而且不一樣：才是真的衝突，說得出是哪一格', () => {
  const base = W({ outline: { text: '原綱要' }, stages: { para: ['原分段0', '原分段1'] } });
  const local = W({ outline: { text: '我的綱要' }, stages: { para: ['原分段0', '我改的分段1'] } });
  const remote = packRemoteWork(server({ outline: { text: '別台的綱要', lang: 'zh', withVerses: false }, stages: { para: ['別台改的分段0', '別台改的分段1'] } }, 2));
  const r = mergeWork3({ local, base, remote });
  assert.equal(r.ok, false);
  assert.deepEqual(r.conflicts.sort(), ['outline', 'stage:para:1']);
  assert.equal(r.merged, null);
  // 兩邊剛好改成一樣：不算
  const same = mergeWork3({ local, base, remote: packRemoteWork(server({ outline: { text: '我的綱要', lang: 'zh', withVerses: false }, stages: { para: ['原分段0', '我改的分段1'] } }, 2)) });
  assert.equal(same.ok, true);
});

test('有記下雲端每一格的指紋時：後端把欄位洗掉一些也不會誤判成「雲端改過」', () => {
  // 譯文在本機多帶了只有這台用得到的欄位（remote），後端存的時候會拿掉
  const sentLocal = W({ translation: { dir: 'zh2en', chunks: ['Hello'], total: 1, remote: { id: 'p123' } }, minutes: '記錄' });
  const stored = packRemoteWork(server({ translation: { dir: 'zh2en', chunks: ['Hello'], stale: false, status: '', total: 1, pasted: false }, minutes: '記錄' }, 1));
  const local = W({ translation: { dir: 'zh2en', chunks: ['Hello, world'], total: 1, remote: { id: 'p123' } }, minutes: '記錄' });   // 這台改了譯文
  const remoteNow = packRemoteWork(server({ translation: { dir: 'zh2en', chunks: ['Hello'], stale: false, status: '', total: 1, pasted: false }, minutes: '後端這邊改了記錄' }, 2));
  const withHash = mergeWork3({ local, base: sentLocal, remote: remoteNow, remoteBase: cellHashes(stored) });
  assert.equal(withHash.ok, true);
  assert.equal(withHash.merged.translation.chunks[0], 'Hello, world');
  assert.equal(withHash.merged.minutes, '後端這邊改了記錄');
  // 沒有指紋（舊資料）：只能當成兩邊都改了譯文。0.30.29 以前這裏直接算衝突、請人選；
  // 0.30.30 起同一份翻譯會一段一段比——後端那一段其實沒變，所以留這台改的，這台多的欄位也在
  const noHash = mergeWork3({ local, base: sentLocal, remote: remoteNow });
  assert.equal(noHash.ok, true);
  assert.equal(noHash.merged.translation.chunks[0], 'Hello, world');
  assert.deepEqual(noHash.merged.translation.remote, { id: 'p123' });
  // 真的兩邊把同一段改得不一樣：照舊是衝突
  const clash = mergeWork3({ local, base: sentLocal, remote: packRemoteWork(server({ translation: { dir: 'zh2en', chunks: ['Hi there'], stale: false, status: '', total: 1, pasted: false }, minutes: '記錄' }, 2)) });
  assert.equal(clash.ok, false);
  assert.deepEqual(clash.conflicts, ['translation']);
});

test('tryMergeRemote：合併後聚會物件是兩邊合起來的內容，而且還算「有修改」（要把這台多的傳上去）', () => {
  const p = proj({ outline: { text: '原綱要', lang: 'zh', withVerses: false } });
  markWorkSynced(p, server({ outline: { text: '原綱要', lang: 'zh', withVerses: false } }, 1, 1000));
  assert.equal(isWorkDirty(p), false);
  assert.ok(p.workRemote && p.workRemote.outline, '同步完記下雲端每一格的指紋');
  p.outline.text = '我改過的綱要';
  const remote = server({ outline: { text: '原綱要', lang: 'zh', withVerses: false }, stages: { para: ['後端分段0'] } }, 2, 2000);
  assert.equal(decideWorkSync(p, remote), 'conflict', '照舊的規則這是衝突');
  const r = tryMergeRemote(p, remote);
  assert.equal(r.ok, true);
  assert.equal(p.outline.text, '我改過的綱要');
  assert.deepEqual(p.stages.para, ['後端分段0']);
  assert.equal(p.workRev, 2);
  assert.equal(isWorkDirty(p), true);
  assert.equal(p.workHoldSig, '');
});

test('reconcileAndMaybePush：合得起來就合併後上傳（基準是雲端新的版本）；合不起來才打住', async () => {
  const p = proj({ outline: { text: '原綱要', lang: 'zh', withVerses: false } });
  markWorkSynced(p, server({ outline: { text: '原綱要', lang: 'zh', withVerses: false } }, 1, 1000));
  p.outline.text = '我改過的綱要';
  const calls = [];
  const api = async (path, opts) => {
    calls.push([opts && opts.method || 'GET', opts && opts.body]);
    if (!opts) return { work: server({ outline: { text: '原綱要', lang: 'zh', withVerses: false }, stages: { para: ['後端分段0'] } }, 2, 2000) };
    return { work: server({ outline: opts.body.work.outline, stages: opts.body.work.stages }, 3, 3000) };
  };
  let conflicts = 0;
  const out = await reconcileAndMaybePush(p, { api, saveProject: async () => {}, onConflict: () => { conflicts++; } });
  assert.equal(out.action, 'merge');
  assert.equal(conflicts, 0);
  const post = calls.find(c => c[0] === 'POST')[1];
  assert.equal(post.workRev, 2, '以雲端新的那一版為基準上傳');
  assert.equal(post.mode, 'auto');
  assert.equal(post.work.outline.text, '我改過的綱要');
  assert.deepEqual(post.work.stages.para, ['後端分段0'], '後端寫進來的逐字稿沒有被蓋掉');
  assert.equal(p.workRev, 3);
  assert.equal(isWorkDirty(p), false);

  // 真的衝突：兩邊都改綱要
  const q = proj({ outline: { text: '原綱要', lang: 'zh', withVerses: false } });
  markWorkSynced(q, server({ outline: { text: '原綱要', lang: 'zh', withVerses: false } }, 1, 1000));
  q.outline.text = '我的版本';
  const api2 = async (path, opts) => { if (opts) throw new Error('不該上傳'); return { work: server({ outline: { text: '別台的版本', lang: 'zh', withVerses: false } }, 2, 2000) }; };
  const out2 = await reconcileAndMaybePush(q, { api: api2, saveProject: async () => {}, onConflict: () => { conflicts++; } });
  assert.equal(out2.action, 'conflict');
  assert.deepEqual(out2.conflicts, ['outline']);
  assert.equal(conflicts, 1);
  assert.equal(q.outline.text, '我的版本', '本機的不動');
  assert.ok(q.workHoldSig);
});

test('打開聚會時也一樣：合得起來就合併並上傳，不跳衝突', async () => {
  const p = proj({ outline: { text: '原綱要', lang: 'zh', withVerses: false } });
  markWorkSynced(p, server({ outline: { text: '原綱要', lang: 'zh', withVerses: false } }, 1, 1000));
  p.outline.text = '我改過的綱要';
  let pushed = 0, conflicts = 0;
  const w = await syncWorkOnOpen(p, server({ outline: { text: '原綱要', lang: 'zh', withVerses: false }, stages: { para: ['後端分段0'] } }, 2, 2000),
    { pushWork: async () => { pushed++; return null; }, saveProject: async () => {}, onConflict: () => { conflicts++; } });
  assert.equal(w.action, 'merge');
  assert.deepEqual(w.fromRemote, ['stage:para:0']);
  assert.equal(pushed, 1);
  assert.equal(conflicts, 0);
});

test('上傳時記下「送出去的那一份」：等回覆的時候又打的字不會被當成已經上傳', async () => {
  const p = proj({ outline: { text: '送出去的內容', lang: 'zh', withVerses: false } });
  const api = async (path, opts) => {
    p.outline.text = '等回覆的時候又多打了幾個字';      // 回覆還沒回來，使用者繼續打字
    return { work: server({ outline: opts.body.work.outline }, 1, 1000) };
  };
  await pushProjectWork(p, { api, saveProject: async () => {} });
  assert.equal(p.workRev, 1);
  assert.equal(isWorkDirty(p), true, '後來打的字還沒上傳');
  assert.equal(JSON.parse(p.workSyncedSig).outline.text, '送出去的內容');
});

test('校正建議：雲端是舊版存壞的資料（沒有 edits）時不帶進來；這台有完整的就留着', () => {
  const good = [{ base: '甲', edits: [{ type: 'word', from: '甲', to: '乙', why: '', on: true }] }];
  const p = proj({ corrections: good.slice() });
  applyWorkToProject(p, server({ corrections: [{ from: '', to: '' }] }, 2, 2000));
  assert.deepEqual(p.corrections, good);
  const q = proj({ corrections: [] });
  applyWorkToProject(q, server({ corrections: [{ from: '', to: '' }, { from: '', to: '' }] }, 2, 2000));
  assert.deepEqual(q.corrections, []);
  const r = proj({ corrections: [] });
  applyWorkToProject(r, server({ corrections: [null, good[0]] }, 2, 2000));
  assert.deepEqual(r.corrections, [null, good[0]]);
});
