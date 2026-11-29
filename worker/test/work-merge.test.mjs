// 0.30.26：兩邊都有修改時逐段合併（不再整份二選一）；取回後端結果時不蓋掉使用者改過的段落；
// 這台裝置沒有錄音檔時照後端的時間區段補一份「錄音在雲端」的紀錄。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  packWork, isWorkDirty, decideWorkSync, applyWorkToProject, markWorkSynced, sameWorkContent,
  mergeRemoteWork, describeConflicts, ensureWorkBase, sourceOf, syncWorkOnOpen, reconcileAndMaybePush, shouldHoldWorkPush, autoSyncLinkedWork,
} from '../../js/collab-work.js';
import { slotSig, slotBase, takeServerSlot } from '../../js/work-sig.js';
import { cloudAudioStub, usableSource, sourceAudioFile, hasAnyStageText } from '../../js/cloud-audio-stub.js';

const mk = (extra = {}) => ({
  id: 'p1', name: '主日信息', collab: false, serverMine: true, serverId: 'srv1',
  outline: { text: '', lang: 'zh', withVerses: false }, stages: {}, merge: { overrides: {} }, ...extra,
});
/** 後端那一份（形狀和 GET /meetings/:id/work 回的一樣） */
const remoteOf = (rev, extra = {}) => ({
  outline: null, stages: null, translation: null, merge: null, analysis: null, minutes: '', speakers: {}, corrections: [], quotes: [], source: null,
  updatedAt: 1000 + rev, rev, ...extra,
});
/** 這台裝置剛和後端同步完（後端就是 work 這一份） */
const clone = v => JSON.parse(JSON.stringify(v));
const synced = (work, extra = {}) => { const p = mk(extra); applyWorkToProject(p, clone(work)); return p; };   // 每次都用一份新的（真的後端回應也是每次一份新的）

test('最常見的情形：後端流程又寫進新的段落，這台同時改了別的段落與綱要 → 自動合在一起，兩邊的都在；之後只把這台獨有的修改傳上去', () => {
  const r1 = remoteOf(3, { outline: { text: '壹　神愛世人', lang: 'zh', withVerses: false }, stages: { raw: ['一', '二'], para: ['一。', ''] } });
  const p = synced(r1);
  assert.equal(isWorkDirty(p), false);
  // 這台：改了第 1 段的分段、改了綱要
  p.stages.para[0] = '一。（我改過）';
  p.outline.text = '壹　神愛世人—約三16';
  // 後端：流程寫進第 2、3 段
  const r2 = remoteOf(5, { outline: r1.outline, stages: { raw: ['一', '二', '三'], para: ['一。', '二。', '三。'] } });
  assert.equal(decideWorkSync(p, r2), 'conflict', '舊的判斷：整份衝突');
  const m = mergeRemoteWork(p, r2);
  assert.equal(m.ok, true);
  assert.deepEqual(m.conflicts, []);
  assert.equal(m.took, 3, '第 3 段的逐字辨識、第 2 段與第 3 段的分段');
  assert.deepEqual(p.stages.raw, ['一', '二', '三']);
  assert.deepEqual(p.stages.para, ['一。（我改過）', '二。', '三。']);
  assert.equal(p.outline.text, '壹　神愛世人—約三16');
  assert.equal(p.workRev, 5);
  assert.equal(isWorkDirty(p), true, '這台獨有的修改還沒傳');
  assert.equal(decideWorkSync(p, r2), 'push', '接下來就是平常的上傳');
});

test('這台取回的和後端寫的是同一批：合併後不算有修改，不會多傳一次；null 和空字串、結尾多出來的空段都當成一樣', () => {
  const p = synced(remoteOf(2, { stages: { raw: ['一', ''] } }));
  p.stages.raw = ['一', null]; p.stages.para = []; p.stages.para[0] = '一。';   // 這台從流程取回了第 1 段的分段
  p.workSyncedSig = 'x';   // 弄成「有修改」
  const r = remoteOf(4, { stages: { raw: ['一', ''], para: ['一。'] } });
  const m = mergeRemoteWork(p, r);
  assert.equal(m.ok, true);
  assert.equal(isWorkDirty(p), false);
  assert.equal(p.workRev, 4);
  assert.equal(sameWorkContent({ stages: { raw: ['一', null, null], para: ['一。'] }, outline: null }, { stages: { raw: ['一', ''], para: ['一。', ''] } }), true);
  assert.equal(sameWorkContent({ stages: { raw: ['一', '二'] } }, { stages: { raw: ['一', ''] } }), false);
});

test('同一段兩邊都改了、而且不一樣：什麼都不動，回報是哪幾處；選了一邊才合併，其餘兩邊的修改都留着', () => {
  const r1 = remoteOf(3, { outline: { text: '甲', lang: 'zh', withVerses: false }, stages: { para: ['一。', '二。', '三。'] } });
  const p = synced(r1);
  p.stages.para[0] = '一。（這台改）';
  p.stages.para[2] = '三。（這台改）';
  p.outline.text = '甲（這台改）';
  const r2 = remoteOf(4, { outline: { text: '甲（另一台改）', lang: 'zh', withVerses: false }, stages: { para: ['一。（另一台改）', '二。（另一台改）', '三。'] } });
  const before = clone(packWork(p));
  const m = mergeRemoteWork(p, r2);
  assert.equal(m.ok, false);
  assert.deepEqual(m.conflicts, [{ field: 'outline' }, { stage: 'para', i: 0 }]);
  assert.equal(describeConflicts(m.conflicts), '綱要、逐字稿第 1 段（分段）');
  assert.deepEqual(clone(packWork(p)), before, '沒有合併成功就一個字都不能動');
  assert.equal(p.workRev, 3);

  const a = clone(p);
  assert.equal(mergeRemoteWork(a, r2, { prefer: 'local' }).ok, true);
  assert.equal(a.outline.text, '甲（這台改）');
  assert.deepEqual(a.stages.para, ['一。（這台改）', '二。（另一台改）', '三。（這台改）'], '兩邊都改的用這台的；只有另一台改的照收；只有這台改的留着');
  assert.equal(isWorkDirty(a), true);

  const b = clone(p);
  assert.equal(mergeRemoteWork(b, r2, { prefer: 'remote' }).ok, true);
  assert.equal(b.outline.text, '甲（另一台改）');
  assert.deepEqual(b.stages.para, ['一。（另一台改）', '二。（另一台改）', '三。（這台改）']);
  assert.equal(isWorkDirty(b), true, '第 3 段是這台獨有的修改，還要傳');
  assert.equal(describeConflicts([{ stage: 'raw', i: 0 }, { stage: 'raw', i: 0 }, { field: 'minutes' }, ...Array.from({ length: 9 }, (_, i) => ({ stage: 'para', i }))], 3), '逐字稿第 1 段（逐字辨識）、會議記錄、逐字稿第 1 段（分段） 等 11 處');
});

test('按了重做：這台先把那一段清空，後端做好新的 → 用後端新的，不算衝突；這台把字刪光但後端沒動 → 維持刪光', () => {
  const p = synced(remoteOf(3, { stages: { clean: ['舊的一', '舊的二'], para: ['舊分段一', '舊分段二'] } }));
  p.stages.clean[0] = undefined; p.stages.para[0] = undefined;   // 重做第 1 段：清掉
  p.stages.para[1] = '';                                         // 第 2 段自己刪光
  const m = mergeRemoteWork(p, remoteOf(4, { stages: { clean: ['新的一', '舊的二'], para: ['新分段一', '舊分段二'] } }));
  assert.equal(m.ok, true);
  assert.equal(p.stages.clean[0], '新的一');
  assert.equal(p.stages.para[0], '新分段一');
  assert.ok(!p.stages.para[1], '後端沒動的那一格，這台刪光就是刪光');
  assert.equal(isWorkDirty(p), true);
});

test('這台自己做出來、後端沒有的東西（書報核對那一版、翻譯）不會被合併弄掉；校正建議後端只有空殼，不能蓋掉這台完整的', () => {
  const p = synced(remoteOf(2, { stages: { para: ['一。'] } }));
  p.stages.quote = ['一。〔書報原文〕'];
  p.translation = { dir: 'zh-en', chunks: ['One.'], remote: { id: 'p123' } };
  p.corrections = [{ base: '一', edits: [{ from: '一', to: '壹', on: true, why: '測試' }] }];
  const r = remoteOf(3, { stages: { para: ['一。', '二。'] }, corrections: [{ from: '', to: '' }] });
  const m = mergeRemoteWork(p, r);
  assert.equal(m.ok, true);
  assert.deepEqual(p.stages.quote, ['一。〔書報原文〕']);
  assert.deepEqual(p.stages.para, ['一。', '二。']);
  assert.equal(p.translation.remote.id, 'p123', '這台正在進行的翻譯紀錄還在');
  assert.equal(p.corrections[0].edits.length, 1);
  // 單純載回也一樣：空殼不放進來
  const q = mk();
  applyWorkToProject(q, r);
  assert.equal(q.corrections, undefined);
  const real = remoteOf(4, { corrections: [{ base: '甲', edits: [] }] });
  applyWorkToProject(q, real);
  assert.deepEqual(q.corrections, [{ base: '甲', edits: [] }]);
});

test('0.30.25 以前同步的聚會沒有記「上次同步時的樣子」：沒有修改時補記；已經有修改就保守處理（空的補上，不一樣的才問）', () => {
  const r1 = remoteOf(3, { outline: { text: '甲', lang: 'zh', withVerses: false }, stages: { para: ['一。', '二。'] } });
  const p = synced(r1);
  delete p.workBase;   // 舊版同步的
  assert.equal(ensureWorkBase(p, r1), true, '還沒修改：補記（手上有後端同一版，兩半都記得到）');
  assert.equal(ensureWorkBase(p, r1), false, '記過就不再記');
  p.stages.para[0] = '一。（改）';
  const r2 = remoteOf(4, { outline: r1.outline, stages: { para: ['一。', '二。', '三。'] } });
  assert.equal(mergeRemoteWork(p, r2).ok, true);
  assert.deepEqual(p.stages.para, ['一。（改）', '二。', '三。']);

  // 已經有修改才升級：不知道上次的樣子
  const q = synced(r1);
  delete q.workBase;
  q.stages.para[0] = '一。（改）';
  assert.equal(ensureWorkBase(q, r1), false);
  const m = mergeRemoteWork(q, r2);
  assert.equal(m.ok, false, '第 1 段兩邊不一樣、又不知道是誰改的：問');
  assert.deepEqual(m.conflicts, [{ stage: 'para', i: 0 }]);
  const q2 = synced(r1); delete q2.workBase; q2.outline.text = '甲（改）';
  const m2 = mergeRemoteWork(q2, r2);
  assert.equal(m2.ok, false);
  assert.deepEqual(m2.conflicts, [{ field: 'outline' }]);
  // 舊版程式後來又同步過（記號對不上）：舊的紀錄不能用
  const z = synced(r1);
  z.workSyncedSig = 'changed-by-old-version';
  assert.equal(mergeRemoteWork(z, remoteOf(4, { outline: { text: '乙', lang: 'zh', withVerses: false }, stages: r1.stages })).ok, false);
});

test('打開聚會：兩邊都有修改就合併（不再跳衝突）；真的同一段都改了才打住並記下是哪幾處；帶版本上傳被搶先不算錯誤', async () => {
  const r1 = remoteOf(3, { stages: { para: ['一。'] } });
  const p = synced(r1);
  p.outline.text = '這台加的綱要';
  let saved = 0;
  const w = await syncWorkOnOpen(p, remoteOf(4, { stages: { para: ['一。', '二。'] } }), { saveProject: async () => { saved++; }, pushWork: async () => { throw new Error('不該直接傳'); } });
  assert.equal(w.action, 'merge');
  assert.equal(w.took, 1);
  assert.equal(saved, 1);
  assert.deepEqual(p.stages.para, ['一。', '二。']);
  assert.equal(p.outline.text, '這台加的綱要');
  assert.equal(shouldHoldWorkPush(p), false);

  const c = synced(r1);
  c.stages.para[0] = '一。（這台）';
  let told = 0;
  const w2 = await syncWorkOnOpen(c, remoteOf(4, { stages: { para: ['一。（另一台）'] } }), { saveProject: async () => {}, onConflict: () => { told++; } });
  assert.equal(w2.action, 'conflict');
  assert.equal(told, 1);
  assert.equal(shouldHoldWorkPush(c), true);
  assert.deepEqual(c.workConflicts, [{ stage: 'para', i: 0 }]);
  assert.equal(c.stages.para[0], '一。（這台）');

  const d = synced(r1);
  d.outline.text = '只有這台改';
  const w3 = await syncWorkOnOpen(d, r1, { saveProject: async () => {}, pushWork: async () => { throw Object.assign(new Error('雲端已有較新'), { status: 409 }); } });
  assert.equal(w3.action, 'later');
});

test('自動上傳：先讀後端、合併、再帶着後端的版本把合併後的整份傳上去（含錄音的時間區段）', async () => {
  const r1 = remoteOf(3, { stages: { raw: ['一'], para: ['一。'] } });
  const p = synced(r1, { audio: { mode: 'whole', duration: 420, cloud: { state: 'done', fileId: 'abcdef0123456789' }, chunks: [{ i: 0, start: 0, dur: 210 }, { i: 1, start: 208, dur: 212, overlap: 2 }] } });
  p.stages.para[0] = '一。（這台改）';
  const r2 = remoteOf(5, { stages: { raw: ['一', '二'], para: ['一。', '二。'] } });
  const calls = [];
  const api = async (path, opt = {}) => {
    calls.push({ path, method: opt.method || 'GET', body: opt.body });
    if (!opt.method) return { work: r2 };
    return { work: remoteOf(6, { stages: opt.body.work.stages }) };
  };
  let saves = 0;
  const out = await reconcileAndMaybePush(p, { api, saveProject: async () => { saves++; }, mode: 'auto' });
  assert.equal(out.action, 'merge');
  assert.equal(out.pushed, true);
  const post = calls.find(c => c.method === 'POST');
  assert.equal(post.body.mode, 'auto');
  assert.equal(post.body.workRev, 5, '帶的是合併時後端的版本');
  assert.deepEqual(post.body.work.stages.para, ['一。（這台改）', '二。']);
  assert.deepEqual(post.body.work.stages.raw, ['一', '二']);
  assert.deepEqual(post.body.source, { fileId: 'abcdef0123456789', duration: 420, chunks: [{ i: 0, start: 0, dur: 210 }, { i: 1, start: 208, dur: 212, overlap: 2 }] });
  assert.equal(p.workRev, 6);
  assert.equal(isWorkDirty(p), false);
  assert.ok(saves >= 2);
});

test('錄音的時間區段：有錄音才送；從後端補回來的那一份、貼上的文字稿、不連續的都不送', () => {
  assert.equal(sourceOf(mk()), null);
  assert.equal(sourceOf(mk({ audio: { mode: 'text', chunks: [{ i: 0, start: 0, dur: 1 }] } })), null);
  assert.equal(sourceOf(mk({ audio: { fromBackend: true, chunks: [{ i: 0, start: 0, dur: 1 }] } })), null);
  assert.equal(sourceOf(mk({ audio: { chunks: [{ i: 1, start: 0, dur: 1 }] } })), null);
  assert.equal(sourceOf(mk({ audio: { chunks: [{ i: 0, start: 0, dur: 0 }] } })), null);
  assert.deepEqual(sourceOf(mk({ audio: { duration: 9, serverFileId: 'f1', chunks: [{ i: 0, start: 0, dur: 9, blobKey: 'k' }] } })), { fileId: 'f1', duration: 9, chunks: [{ i: 0, start: 0, dur: 9 }] });
});

test('取回後端的結果：空的照放、交辦當下的舊內容照換、上次取回的照換；交辦之後使用者改過的不蓋', () => {
  const p = { stages: { raw: ['舊逐字一', '舊逐字二'], para: ['舊分段一'] } };
  const pl = { guard: 1, base: slotBase(p, [0, 1]), got: {} };
  assert.deepEqual(pl.base, { '0:raw': slotSig('舊逐字一'), '0:para': slotSig('舊分段一'), '1:raw': slotSig('舊逐字二') });
  assert.equal(takeServerSlot(p, pl, 'raw', 0, '新逐字一'), 'set', '還是交辦當下的樣子：換');
  assert.equal(takeServerSlot(p, pl, 'raw', 0, '新逐字一'), 'same');
  assert.equal(takeServerSlot(p, pl, 'clean', 0, '去贅字一'), 'set', '空的：放');
  assert.equal(takeServerSlot(p, pl, 'clean', 0, '去贅字一（後端又改）'), 'set', '還是上次取回的：換');
  p.stages.clean[0] = '去贅字一（我改過）';
  assert.equal(takeServerSlot(p, pl, 'clean', 0, '去贅字一（後端第三版）'), 'kept', '使用者改過：不蓋');
  assert.equal(p.stages.clean[0], '去贅字一（我改過）');
  p.stages.raw[1] = '逐字二（交辦之後我改的）';
  assert.equal(takeServerSlot(p, pl, 'raw', 1, '新逐字二'), 'kept');
  p.stages.para[1] = '我自己先打的';
  assert.equal(takeServerSlot(p, pl, 'para', 1, '後端的分段二'), 'kept', '交辦時是空的、後來使用者打了字：不蓋');
  // 0.30.25 以前交辦的流程（沒有 guard）：照舊直接放
  const old = { stages: { raw: ['我改過'] } };
  assert.equal(takeServerSlot(old, { id: 'x' }, 'raw', 0, '後端的'), 'set');
  assert.equal(old.stages.raw[0], '後端的');
});

test('這台裝置沒有錄音檔：照後端記的時間區段補一份「錄音在雲端」的紀錄；條件不齊就不補', () => {
  const files = [{ id: 'f1', kind: 'audio', name: '主日.m4a', size: 5000, mime: 'audio/mp4', duration: 421, sha256: 'ab' }, { id: 'ph', kind: 'photo', name: 'a.jpg', size: 9 }];
  const source = { fileId: 'f1', duration: 420, chunks: [{ i: 0, start: 0, dur: 210 }, { i: 1, start: 208, dur: 212, overlap: 2 }] };
  const p = mk({ stages: { para: ['一。', '二。'] } });
  const a = cloudAudioStub(p, files, source, { now: 7 });
  assert.equal(a.fromBackend, true);
  assert.equal(a.mode, 'whole');
  assert.equal(a.duration, 420);
  assert.deepEqual(a.chunks, [{ i: 0, start: 0, dur: 210, overlap: 0 }, { i: 1, start: 208, dur: 212, overlap: 2 }]);
  assert.deepEqual(a.cloud, { state: 'done', meetingId: 'srv1', uploadId: 'f1', fileId: 'f1', partSize: 0, size: 5000, name: '主日.m4a', mime: 'audio/mp4', sent: 5000, serverSize: 5000, sha256: 'ab', error: '', startedAt: 7, updatedAt: 7 });
  assert.equal(a.serverFileId, 'f1');
  assert.equal(a.shareConfirmed, true);
  assert.equal(sourceOf({ ...p, audio: a }), null, '補出來的那一份不再送回後端');
  // 不補的情形
  assert.equal(cloudAudioStub({ ...p, audio: { name: '已經有' } }, files, source), null);
  assert.equal(cloudAudioStub({ ...p, serverId: '' }, files, source), null);
  assert.equal(cloudAudioStub(p, files, null), null);
  assert.equal(cloudAudioStub(p, [], source), null, '後端沒有錄音檔');
  assert.equal(cloudAudioStub(p, files, { ...source, fileId: 'gone' }), null, '指名的錄音檔不在了');
  assert.equal(cloudAudioStub(p, files, { chunks: [{ i: 1, start: 0, dur: 9 }] }), null, '不是從第 1 段起連續');
  assert.equal(usableSource({ chunks: [{ i: 0, start: 0, dur: 0 }] }), null);
  // 沒指名錄音檔：只有一個錄音檔才用
  assert.equal(sourceAudioFile(files, { chunks: [] }).id, 'f1');
  assert.equal(sourceAudioFile([...files, { id: 'f2', kind: 'audio' }], { chunks: [] }), null);
  assert.equal(cloudAudioStub(p, files, { chunks: [{ i: 0, start: 0, dur: 300 }] }).duration, 421, '沒記總長度就用錄音檔的');
  assert.equal(hasAnyStageText(p), true);
  assert.equal(hasAnyStageText(mk({ stages: { para: ['', null] } })), false);
});

test('背景同步：後端比較新、這台沒有要傳的修改 → 不必把整份抓下來（打開那一場時才載）；這台有修改才去讀、合併、上傳', async () => {
  const r1 = remoteOf(3, { stages: { para: ['一。'] } });
  const clean = synced(r1, { id: 'clean', serverId: 'srvA' });
  const dirty = synced(r1, { id: 'dirty', serverId: 'srvB' });
  dirty.outline.text = '這台加的綱要';
  const r2 = remoteOf(5, { stages: { para: ['一。', '二。'] } });
  const calls = [];
  const api = async (path, opt = {}) => {
    calls.push((opt.method || 'GET') + ' ' + path);
    if (!opt.method) return { work: clone(r2) };
    return { work: remoteOf(6, { outline: opt.body.work.outline, stages: opt.body.work.stages }) };
  };
  const report = await autoSyncLinkedWork({
    projects: [clean, dirty], api, saveProject: async () => {}, getUser: () => ({ status: 'approved' }), isOnline: true,
    workStepsByMeetingId: { srvA: { transcript: true, rev: 5, updatedAt: 1005 }, srvB: { transcript: true, rev: 5, updatedAt: 1005 } },
  });
  assert.deepEqual(calls, ['GET /meetings/srvB/work', 'POST /meetings/srvB/work'], '沒有修改的那一場一個請求都不發');
  assert.deepEqual(report.results.map(x => [x.id, x.action]), [['dirty', 'merge']]);
  assert.deepEqual(dirty.stages.para, ['一。', '二。']);
  assert.equal(dirty.workRev, 6);
  assert.deepEqual(clean.stages.para, ['一。'], '背景不載回');
});

test('這台多出來、後端還沒有的東西（第一次寫的綱要、從沒傳過的逐字稿）合併後一定還算「沒上傳」，不會被當成已同步而永遠傳不上去', () => {
  // 後端只有逐字稿、沒有綱要；這台剛寫了第一份綱要，同時後端流程多寫了一段
  const r1 = remoteOf(3, { stages: { para: ['一。'] } });
  const p = synced(r1);
  p.outline.text = '壹　這台第一次寫的綱要';
  const r2 = remoteOf(4, { stages: { para: ['一。', '二。'] } });
  const m = mergeRemoteWork(p, r2);
  assert.equal(m.ok, true);
  assert.equal(m.dirty, true);
  assert.equal(isWorkDirty(p), true, '綱要還沒傳');
  assert.equal(decideWorkSync(p, r2), 'push');
  // 還沒傳上去，後端又多一段：再合併一次，綱要還在、還是算沒上傳
  const r3 = remoteOf(5, { stages: { para: ['一。', '二。', '三。'] } });
  assert.equal(mergeRemoteWork(p, r3).ok, true);
  assert.equal(p.outline.text, '壹　這台第一次寫的綱要');
  assert.deepEqual(p.stages.para, ['一。', '二。', '三。']);
  assert.equal(isWorkDirty(p), true);
  // 這時另一台也寫了綱要：兩邊都有、不一樣 → 要問，不能悄悄用後端的蓋掉這台還沒傳的
  const r4 = remoteOf(6, { outline: { text: '壹　另一台寫的綱要', lang: 'zh', withVerses: false }, stages: r3.stages });
  const m4 = mergeRemoteWork(p, r4);
  assert.equal(m4.ok, false);
  assert.deepEqual(m4.conflicts, [{ field: 'outline' }]);
  assert.equal(p.outline.text, '壹　這台第一次寫的綱要');

  // 後端完全沒有逐字稿（只有另一台寫的綱要）；這台有逐字稿、還沒傳過
  const q = synced(remoteOf(2, { outline: { text: '甲', lang: 'zh', withVerses: false } }));
  q.stages = { raw: ['這台辨識的第一段'], para: ['這台分好的第一段'] };
  const mq = mergeRemoteWork(q, remoteOf(3, { outline: { text: '甲（另一台補充）', lang: 'zh', withVerses: false } }));
  assert.equal(mq.ok, true);
  assert.equal(q.outline.text, '甲（另一台補充）');
  assert.deepEqual(q.stages.para, ['這台分好的第一段']);
  assert.equal(isWorkDirty(q), true, '這台的逐字稿還要傳上去');
});

test('亂數演練：兩台裝置隨機改、隨機同步幾百輪——只有一邊改的一定留下來、兩邊都改且不一樣才會問、同步完兩邊一致', async () => {
  let seed = Number(process.env.RT_SEED) || 20261130;   // 要換一組亂數重跑：RT_SEED=123 node --test test/work-merge.test.mjs
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const pick = a => a[Math.floor(rnd() * a.length)];
  const UNITS = ['outline', 'minutes', 'raw:0', 'raw:1', 'para:0', 'para:1', 'para:2'];
  // 假的後端：和真的一樣——帶版本的存檔，版本舊了回 409；空的存成空字串
  const server = { rev: 0, updatedAt: 0, outline: null, stages: null, minutes: '' };
  const serverWork = () => clone({ ...remoteOf(server.rev), outline: server.outline, stages: server.stages, minutes: server.minutes, updatedAt: server.updatedAt });
  const api = async (path, opt = {}) => {
    if (!opt.method) return { work: serverWork() };
    if (opt.body.mode === 'auto' && server.rev > opt.body.workRev) throw Object.assign(new Error('雲端已有較新'), { status: 409 });
    const w = opt.body.work;
    server.outline = w.outline ? { text: w.outline.text || '', lang: 'zh', withVerses: false } : null;
    server.stages = w.stages ? Object.fromEntries(Object.entries(w.stages).map(([k, a]) => [k, a.map(x => (x == null ? '' : x))])) : null;
    server.minutes = w.minutes || '';
    server.rev++; server.updatedAt += 10;
    return { work: serverWork() };
  };
  const getUnit = (src, u) => {
    if (u === 'outline') return (src.outline && src.outline.text) || '';
    if (u === 'minutes') return src.minutes || '';
    const [k, i] = u.split(':');
    return ((src.stages && src.stages[k]) || [])[+i] || '';
  };
  const setUnit = (p, u, v) => {
    if (u === 'outline') p.outline.text = v;
    else if (u === 'minutes') p.minutes = v;
    else { const [k, i] = u.split(':'); p.stages[k] = p.stages[k] || []; p.stages[k][+i] = v; }
  };
  const snap = src => Object.fromEntries(UNITS.map(u => [u, getUnit(src, u)]));
  const devs = ['A', 'B'].map(name => ({ name, p: mk({ id: name }), at: snap({}) }));   // at＝這台上次同步完時的內容
  let n = 0, asked = 0, merges = 0;
  for (let round = 0; round < 400; round++) {
    const d = pick(devs);
    if (rnd() < 0.6) { setUnit(d.p, pick(UNITS), rnd() < 0.12 ? '' : `${d.name}${++n}`); continue; }
    // 同步：先看這一輪「應該」發生什麼（對照這台上次同步完的內容）
    const before = snap(d.p), remote = snap(server);
    const lc = UNITS.filter(u => before[u] !== d.at[u]), rc = UNITS.filter(u => remote[u] !== d.at[u]);
    const clash = lc.filter(u => rc.includes(u) && before[u] !== remote[u] && before[u] && remote[u]);
    let out = await reconcileAndMaybePush(d.p, { api, saveProject: async () => {}, mode: 'auto', skipPull: false });
    if (out.action === 'merge') merges++;
    let prefer = '';
    if (out.action === 'conflict') {
      assert.ok(clash.length, `第 ${round} 輪：沒有同一塊兩邊都改，卻說有衝突（${JSON.stringify(out.conflicts)}）`);
      asked++;
      prefer = rnd() < 0.5 ? 'local' : 'remote';
      mergeRemoteWork(d.p, serverWork(), { prefer });
      if (isWorkDirty(d.p)) await pushProjectWorkAuto(d.p);
    } else assert.equal(clash.length, 0, `第 ${round} 輪：同一塊兩邊都改了而且不一樣（${clash}），卻沒有問`);
    const after = snap(d.p), srv = snap(server);
    for (const u of UNITS) {
      const tag = `第 ${round} 輪 ${d.name} 的 ${u}`;
      assert.equal(after[u], srv[u], tag + '：同步完兩邊要一致');
      if (clash.includes(u)) assert.equal(after[u], prefer === 'local' ? before[u] : remote[u], tag + '：照選的那一邊');
      else if (lc.includes(u) && !rc.includes(u)) assert.equal(after[u], before[u], tag + '：只有這台改的要留下來');
      else if (rc.includes(u) && !lc.includes(u)) assert.equal(after[u], remote[u], tag + '：只有後端改的要收下來');
    }
    if (server.rev) assert.equal(isWorkDirty(d.p), false, `第 ${round} 輪：同步完不該還有沒上傳的`);   // 兩邊都還是空的時候沒有東西可同步
    d.at = after;
  }
  assert.ok(asked > 2 && merges > 2, `演練要真的碰到衝突與合併（問了 ${asked} 次、合併 ${merges} 次）`);
  async function pushProjectWorkAuto(p) { const { pushProjectWork } = await import('../../js/collab-work.js'); return pushProjectWork(p, { api, saveProject: async () => {}, mode: 'auto' }); }
});
