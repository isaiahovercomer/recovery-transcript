import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  packWork, workSig, hasLocalWork, workHasContent, isWorkDirty,
  decideWorkSync, applyWorkToProject, markWorkSynced, canSyncWork, syncWorkOnOpen,
  shouldHoldWorkPush, scheduleWorkPush, configureWorkSync, flushWorkPushes,
  sameWorkContent, autoSyncAuthReason, autoSyncLinkedWork, workFlagsHaveContent, linkLocalMeetingsForBackup, isBlankNeverSynced,
} from '../../js/collab-work.js';

const base = () => ({
  id: 'p1', name: '第二篇', collab: true, serverId: 'srv1',
  outline: { text: '', lang: 'zh', withVerses: false },
  stages: {}, merge: { overrides: {} },
});

test('哪些聚會會同步文字：公開協作、以及我自己的聚會（私密的也算，0.30.25 起）；沒連到後端、範例、別人的私密、後端已刪除的不同步', () => {
  assert.equal(canSyncWork(base()), true);
  assert.equal(canSyncWork({ ...base(), collab: false }), true, '我自己的私密聚會（舊資料沒有 serverMine 欄位）');
  assert.equal(canSyncWork({ ...base(), collab: false, serverMine: true }), true);
  assert.equal(canSyncWork({ ...base(), collab: false, serverMine: false }), false, '別人的私密聚會（管理者打開看的）');
  assert.equal(canSyncWork({ ...base(), collab: true, serverMine: false }), true, '別人的公開協作照舊');
  assert.equal(canSyncWork({ ...base(), serverId: null }), false);
  assert.equal(canSyncWork({ ...base(), sample: true }), false);
  assert.equal(canSyncWork({ ...base(), collab: false, serverGone: true }), false, '後端那一份已在別的裝置刪除');
});

test('還沒連到後端的私密聚會：有綱要或逐字稿才在後端建一列；一輪有上限；沒權限就整輪停', async () => {
  const mk = (id, extra = {}) => ({ ...base(), id, collab: false, serverId: null, ...extra });
  const withText = (id, extra) => mk(id, { outline: { text: '壹　神愛世人', lang: 'zh' }, ...extra });
  const list = [mk('empty'), withText('a'), withText('b'), withText('linked', { serverId: 'srv9' }), withText('sample', { sample: true }), withText('c')];
  const made = [];
  const ensure = async p => { made.push(p.id); p.serverId = 'new-' + p.id; p.serverMine = true; };
  assert.equal(await linkLocalMeetingsForBackup({ projects: list, ensure, limit: 2 }), 2);
  assert.deepEqual(made, ['a', 'b'], '空的、已連結的、範例都跳過；一輪最多 2 場');
  assert.equal(await linkLocalMeetingsForBackup({ projects: list, ensure, limit: 10 }), 1);
  assert.deepEqual(made, ['a', 'b', 'c']);
  // 斷線：這一場失敗，下一場照做；沒權限（401／403）：整輪停
  const flaky = [withText('x'), withText('y')];
  let n = 0;
  assert.equal(await linkLocalMeetingsForBackup({ projects: flaky, ensure: async p => { if (n++ === 0) throw new Error('fetch failed'); p.serverId = 's'; } }), 1);
  const denied = [withText('x'), withText('y')]; let calls = 0;
  assert.equal(await linkLocalMeetingsForBackup({ projects: denied, ensure: async () => { calls++; throw Object.assign(new Error('no'), { status: 403 }); } }), 0);
  assert.equal(calls, 1);
});

test('背景補傳：我自己的私密聚會也會把本機的綱要與逐字稿傳上去；別人的私密不傳', async () => {
  const mine = { ...base(), id: 'mine', serverId: 'srvM', collab: false, serverMine: true, outline: { text: '私密聚會的綱要', lang: 'zh', withVerses: false } };
  const theirs = { ...base(), id: 'theirs', serverId: 'srvT', collab: false, serverMine: false, outline: { text: '別人的', lang: 'zh', withVerses: false } };
  const pushed = [];
  const report = await autoSyncLinkedWork({
    projects: [mine, theirs], getUser: () => ({ status: 'approved' }), isOnline: true,
    workStepsByMeetingId: { srvM: { rev: 0, updatedAt: 0 }, srvT: { rev: 0, updatedAt: 0 } },
    pushWork: async p => { pushed.push(p.id); return { rev: 1, updatedAt: 5 }; },
  });
  assert.deepEqual(pushed, ['mine']);
  assert.equal(report.pushed, 1);
});

test('本機空、伺服器有稿 → 拉下；本機有稿、伺服器空 → 補上傳', () => {
  const empty = base();
  const remote = { outline: { text: '第一篇綱要', lang: 'zh', withVerses: false }, updatedAt: 100, rev: 1 };
  assert.equal(decideWorkSync(empty, remote), 'pull');
  const local = { ...base(), outline: { text: '本機綱要', lang: 'zh', withVerses: false } };
  assert.equal(decideWorkSync(local, { rev: 0, updatedAt: 0 }), 'push');
});

test('本機未上傳且伺服器較新時保留本機，不當覆蓋', () => {
  const p = { ...base(), outline: { text: '我剛改的', lang: 'zh', withVerses: false }, workSyncedAt: 10, workSyncedSig: workSig(packWork({ outline: { text: '舊的', lang: 'zh', withVerses: false } })) };
  assert.equal(isWorkDirty(p), true);
  const remote = { outline: { text: '別人較新的', lang: 'zh' }, updatedAt: 50, rev: 3 };
  assert.equal(decideWorkSync(p, remote), 'conflict');
});

test('本機已同步且伺服器較新 → 拉下；套用後不視為 dirty', () => {
  const p = base();
  p.outline.text = '舊';
  markWorkSynced(p, { rev: 1, updatedAt: 10 });
  assert.equal(isWorkDirty(p), false);
  const remote = { outline: { text: '伺服器新稿', lang: 'zh', withVerses: true }, stages: { para: ['講者說'] }, updatedAt: 20, rev: 2 };
  assert.equal(decideWorkSync(p, remote), 'pull');
  applyWorkToProject(p, remote);
  assert.equal(p.outline.text, '伺服器新稿');
  assert.equal(p.outline.withVerses, true);
  assert.deepEqual(p.stages.para, ['講者說']);
  assert.equal(isWorkDirty(p), false);
  assert.equal(p.workRev, 2);
});

test('applyWork 不碰錄音與照片', () => {
  const p = { ...base(), audio: { name: 'a.m4a' }, photos: [{ id: 'ph' }] };
  applyWorkToProject(p, { outline: { text: '綱', lang: 'zh' }, rev: 1, updatedAt: 1 });
  assert.equal(p.audio.name, 'a.m4a');
  assert.equal(p.photos.length, 1);
});

test('syncWorkOnOpen：衝突叫 onConflict 且不覆寫、不自動推', async () => {
  const p = { ...base(), outline: { text: '本機未上傳', lang: 'zh', withVerses: false }, workSyncedAt: 1, workSyncedSig: 'old' };
  let conflict = 0, pushed = 0, saved = 0;
  const remote = { outline: { text: '伺服器較新', lang: 'zh' }, updatedAt: 9, rev: 4 };
  const r = await syncWorkOnOpen(p, remote, {
    pushWork: async () => { pushed++; return remote; },
    saveProject: async () => { saved++; },
    onConflict: () => { conflict++; },
  });
  assert.equal(r.action, 'conflict');
  assert.equal(conflict, 1);
  assert.equal(pushed, 0);
  assert.equal(saved, 0);
  assert.equal(p.outline.text, '本機未上傳');
});

test('hasLocalWork／workHasContent 判斷空稿', () => {
  assert.equal(hasLocalWork(base()), false);
  assert.equal(hasLocalWork({ outline: { text: '  ' } }), false);
  assert.equal(hasLocalWork({ outline: { text: '有' } }), true);
  assert.equal(hasLocalWork({ stages: { para: ['講了'] } }), true);
  assert.equal(workHasContent({ rev: 0, updatedAt: 0 }), false);
  assert.equal(workHasContent({ rev: 2, outline: { text: '' } }), true);
});

test('從未同步且本機綱要為空、伺服器已有綱要：綱要補上伺服器的，本機先有的逐字稿與會議記錄留着並接着傳（0.30.28 起逐格合併，不再整份拉下）', async () => {
  const p = { ...base(), stages: { para: ['本機先有的逐字稿'] }, minutes: '本機還沒傳過的會議記錄', outline: { text: '', lang: 'zh', withVerses: false } };
  const remote = { outline: { text: '伺服器綱要', lang: 'zh' }, stages: null, minutes: '', updatedAt: 50, rev: 2 };
  assert.equal(hasLocalWork(p), true);
  assert.equal(decideWorkSync(p, remote), 'conflict', '交給逐格合併');
  let told = 0, pushed = 0;
  const r = await syncWorkOnOpen(p, remote, { saveProject: async () => {}, onConflict: () => { told++; }, pushWork: async () => { pushed++; return null; } });
  assert.equal(r.action, 'merge');
  assert.equal(told, 0, '空的綱要不算衝突');
  assert.equal(p.outline.text, '伺服器綱要');
  assert.deepEqual(p.stages.para, ['本機先有的逐字稿']);
  assert.equal(p.minutes, '本機還沒傳過的會議記錄', '以前整份拉下時這裏會被清掉');
  assert.equal(pushed, 1, '本機獨有的接着傳上去');
  // 本機什麼都沒有：照舊直接拉下
  assert.equal(decideWorkSync({ ...base() }, remote), 'pull');
});

test('衝突時記下 workHoldSig，相同內容不可自動上傳', async () => {
  const { shouldHoldWorkPush } = await import('../../js/collab-work.js');
  const p = { ...base(), outline: { text: '本機未上傳', lang: 'zh', withVerses: false }, workSyncedAt: 1, workSyncedSig: 'old' };
  const remote = { outline: { text: '伺服器較新', lang: 'zh' }, updatedAt: 9, rev: 4 };
  const r = await syncWorkOnOpen(p, remote, { onConflict: () => {} });
  assert.equal(r.action, 'conflict');
  assert.ok(p.workHoldSig);
  assert.equal(shouldHoldWorkPush(p), true);
  p.outline.text = '本機又改了';
  assert.equal(shouldHoldWorkPush(p), false);
});

test('已排程的自動上傳在衝突打住後不可再送出', async () => {
  const p = { ...base(), outline: { text: '本機未上傳', lang: 'zh', withVerses: false }, workSyncedAt: 1, workSyncedSig: 'old' };
  let pushed = 0;
  configureWorkSync({
    api: async () => { pushed++; return { work: { rev: 5, updatedAt: 99, outline: { text: '本機未上傳', lang: 'zh' } } }; },
    saveProject: async () => {},
  });
  scheduleWorkPush(p);
  const remote = { outline: { text: '伺服器較新', lang: 'zh' }, updatedAt: 9, rev: 4 };
  const r = await syncWorkOnOpen(p, remote, {
    pushWork: async () => { pushed++; return remote; },
    saveProject: async () => {},
    onConflict: () => {},
  });
  assert.equal(r.action, 'conflict');
  assert.equal(shouldHoldWorkPush(p), true);
  await flushWorkPushes();
  await new Promise(res => setTimeout(res, 1400));
  assert.equal(pushed, 0);
  assert.equal(p.outline.text, '本機未上傳');
});


test('內容相同不算衝突', () => {
  const p = { ...base(), outline: { text: '同一份綱要', lang: 'zh', withVerses: false } };
  const remote = { outline: { text: '同一份綱要', lang: 'zh', withVerses: false }, rev: 3, updatedAt: 99 };
  assert.equal(sameWorkContent(p, remote), true);
  assert.equal(sameWorkContent(p, { outline: { text: '不一樣', lang: 'zh' }, rev: 3, updatedAt: 99 }), false);
});

test('未登入或未核准時說明原因，已核准可傳', () => {
  assert.match(autoSyncAuthReason(null), /尚未登入/);
  assert.match(autoSyncAuthReason({ status: 'pending' }), /尚未核准/);
  assert.match(autoSyncAuthReason({ status: 'disabled' }), /已停用/);
  assert.equal(autoSyncAuthReason({ status: 'approved' }), '');
});

test('autoSyncLinkedWork：未登入與離線都不打 api', async () => {
  let calls = 0;
  const api = async () => { calls++; throw new Error('不該打真實或測試伺服器以外的 API'); };
  const local = { ...base(), outline: { text: '本機綱要', lang: 'zh', withVerses: false } };
  const auth = await autoSyncLinkedWork({ projects: [local], api, getUser: () => null, pushWork: async () => { calls++; } });
  assert.equal(auth.skipped, 'auth');
  assert.match(auth.reason, /尚未登入/);
  assert.equal(calls, 0);
  const off = await autoSyncLinkedWork({
    projects: [local], api, getUser: () => ({ status: 'approved' }), isOnline: () => false,
    pushWork: async () => { calls++; },
  });
  assert.equal(off.skipped, 'offline');
  assert.match(off.reason, /離線/);
  assert.equal(calls, 0);
});

test('autoSyncLinkedWork：雲端沒有或較舊才上傳；舊場未寫入也會補傳', async () => {
  const pushes = [];
  const getUser = () => ({ status: 'approved' });
  const isOnline = () => true;
  const emptyCloud = { ...base(), id: 'legacy', serverId: 'srv-legacy', outline: { text: 'CORS 失敗後留下的綱要', lang: 'zh', withVerses: false } };
  const r1 = await autoSyncLinkedWork({
    projects: [emptyCloud], getUser, isOnline,
    workStepsByMeetingId: { 'srv-legacy': { outline: false, transcript: false, merge: false, rev: 0, updatedAt: 0 } },
    pushWork: async p => { pushes.push(p.id); return { rev: 1, updatedAt: 10, outline: p.outline }; },
  });
  assert.equal(r1.pushed, 1);
  assert.deepEqual(pushes, ['legacy']);

  const synced = { ...base(), id: 'ok', serverId: 'srv-ok', outline: { text: '已上雲', lang: 'zh', withVerses: false } };
  markWorkSynced(synced, { rev: 2, updatedAt: 20 });
  const r2 = await autoSyncLinkedWork({
    projects: [synced], getUser, isOnline,
    workStepsByMeetingId: { 'srv-ok': { outline: true, rev: 2, updatedAt: 20 } },
    pushWork: async () => { pushes.push('should-not'); return null; },
    api: async () => { throw new Error('已同步不該再取稿'); },
  });
  assert.equal(r2.pushed, 0);
  assert.ok(!pushes.includes('should-not'));
});

test('autoSyncLinkedWork：雲端較新且內容不同則衝突、不上傳；相同則記同步', async () => {
  const getUser = () => ({ status: 'approved' });
  const isOnline = () => true;
  const p = {
    ...base(), id: 'c1', serverId: 'srv-c',
    outline: { text: '本機未上傳', lang: 'zh', withVerses: false },
    workSyncedAt: 1, workSyncedSig: 'old',
  };
  let pushed = 0;
  const remote = { outline: { text: '別人較新', lang: 'zh', withVerses: false }, rev: 4, updatedAt: 50 };
  const r = await autoSyncLinkedWork({
    projects: [p], getUser, isOnline,
    workStepsByMeetingId: { 'srv-c': { outline: true, rev: 4, updatedAt: 50 } },
    api: async () => ({ work: remote }),
    pushWork: async () => { pushed++; return remote; },
  });
  assert.equal(r.conflicts, 1);
  assert.equal(pushed, 0);
  assert.equal(shouldHoldWorkPush(p), true);
  assert.equal(p.outline.text, '本機未上傳');

  const same = {
    ...base(), id: 's1', serverId: 'srv-s',
    outline: { text: '同一份', lang: 'zh', withVerses: false },
  };
  const remoteSame = { outline: { text: '同一份', lang: 'zh', withVerses: false }, rev: 3, updatedAt: 9 };
  const r2 = await autoSyncLinkedWork({
    projects: [same], getUser, isOnline,
    api: async () => ({ work: remoteSame }),
    pushWork: async () => { pushed++; return remoteSame; },
    saveProject: async () => {},
  });
  assert.equal(pushed, 0);
  assert.equal(r2.results[0].action, 'same');
  assert.equal(same.workRev, 3);
  assert.equal(isWorkDirty(same), false);
});

test('autoSyncLinkedWork：沒有權限時記錄原因且不拋到外層', async () => {
  const p = { ...base(), outline: { text: '本機綱要', lang: 'zh', withVerses: false } };
  const err = Object.assign(new Error('不能修改這場聚會'), { status: 403 });
  const r = await autoSyncLinkedWork({
    projects: [p],
    getUser: () => ({ status: 'approved' }),
    isOnline: () => true,
    api: async () => { throw err; },
    pushWork: async () => { throw new Error('不該推'); },
  });
  assert.equal(r.errors, 1);
  assert.match(r.results[0].reason, /沒有權限/);
});

test('autoSyncLinkedWork：別人的私密、沒連到後端的、範例都略過', async () => {
  let pushed = 0;
  const r = await autoSyncLinkedWork({
    projects: [
      { ...base(), collab: false, serverMine: false, outline: { text: '別人的私密' } },
      { ...base(), collab: false, serverId: null, outline: { text: '還沒連到後端' } },
      { ...base(), collab: false, serverGone: true, outline: { text: '後端已刪除' } },
      { ...base(), sample: true, outline: { text: '範例' } },
    ],
    getUser: () => ({ status: 'approved' }),
    isOnline: () => true,
    pushWork: async () => { pushed++; },
  });
  assert.equal(pushed, 0);
  assert.equal(r.results.length, 0);
});

test('autoSyncLinkedWork：新裝置剛補回來的空聚會，背景直接把後端的文字載回來', async () => {
  const remote = { rev: 3, updatedAt: 500, outline: { text: '後端的綱要', lang: 'zh', withVerses: false }, stages: {}, merge: { overrides: {} } };
  const fresh = { ...base(), collab: false, serverMine: true };          // 沒有任何文字、從來沒同步過
  let saved = 0, pushed = 0;
  const r = await autoSyncLinkedWork({
    projects: [fresh],
    getUser: () => ({ status: 'approved' }),
    isOnline: () => true,
    workStepsByMeetingId: { srv1: { outline: true, rev: 3, updatedAt: 500 } },
    api: async () => ({ work: remote }),
    saveProject: async () => { saved++; },
    pushWork: async () => { pushed++; },
  });
  assert.equal(r.pulled, 1);
  assert.equal(pushed, 0);
  assert.equal(saved, 1);
  assert.equal(fresh.outline.text, '後端的綱要');
  assert.equal(fresh.workRev, 3);
  assert.equal(isWorkDirty(fresh), false, '載回來之後算已同步，下一輪不會又傳回去');
});

test('autoSyncLinkedWork：同步過之後自己清空的、或本機已經有字的，背景不載（留給打開時處理）', async () => {
  const remote = { rev: 3, updatedAt: 500, outline: { text: '後端的綱要', lang: 'zh', withVerses: false }, stages: {}, merge: { overrides: {} } };
  const cleared = { ...base(), collab: false, serverMine: true, workSyncedSig: 'x', workSyncedAt: 400, workRev: 2 };
  const hasText = { ...base(), id: 'p2', collab: false, serverMine: true, stages: { raw: ['本機已經有逐字稿'] } };
  assert.equal(isBlankNeverSynced(cleared), false);
  assert.equal(isBlankNeverSynced(hasText), false);
  assert.equal(isBlankNeverSynced({ ...base() }), true);
  const r = await autoSyncLinkedWork({
    projects: [cleared],
    getUser: () => ({ status: 'approved' }),
    isOnline: () => true,
    workStepsByMeetingId: { srv1: { outline: true, rev: 3, updatedAt: 500 } },
    api: async () => ({ work: remote }),
    saveProject: async () => {},
    pushWork: async () => { throw new Error('不該推'); },
  });
  assert.equal(r.pulled, 0);
  assert.equal((cleared.outline && cleared.outline.text) || '', '');
});

test('workFlagsHaveContent 看旗標與 rev', () => {
  assert.equal(workFlagsHaveContent({}), false);
  assert.equal(workFlagsHaveContent({ outline: true, rev: 1, updatedAt: 1 }), true);
  assert.equal(workFlagsHaveContent({ rev: 2 }), true);
});
