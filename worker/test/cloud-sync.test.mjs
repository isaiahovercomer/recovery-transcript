import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  hasLocalAudio, workPartLabels, normalizeCloudName, shareAudioName,
  audioSyncToken, matchServerAudio, matchServerPhoto, isAudioSynced, isPhotoSynced,
  isWorkUnsynced, localWorkUploadIssue, listLocalShareables, unsyncedItems, formatItemList, cloudStatus,
  shouldPromptCloudSync, publishConfirmText, privateConfirmText, shouldDeleteCloudOnPrivate,
  describeAudioSource, markAudioSynced, markPhotoSynced, reminderText, conflictText,
  skipCloudPrompt, wasCloudPromptSkipped, resetCloudPromptSkip, setCloudPromptOpen,
  setCloudSyncError, getCloudSyncError, syncToCloud, syncResultText,
} from '../../js/cloud-sync.js';
import { markWorkSynced, workSig, packWork } from '../../js/collab-work.js';

const base = (over = {}) => ({
  id: 'p1', name: '第二篇', collab: true, serverId: 'srv1',
  outline: { text: '', lang: 'zh', withVerses: false },
  stages: {}, merge: { overrides: {} }, photos: [],
  ...over,
});

test('normalizeCloudName 去掉副檔名與「壓縮」標示', () => {
  assert.equal(normalizeCloudName('現場（壓縮）.ogg'), normalizeCloudName('現場.m4a'));
  assert.equal(normalizeCloudName('黑板 1.jpg'), normalizeCloudName('黑板1'));
  assert.equal(shareAudioName('現場.m4a'), '現場（壓縮）.ogg');
});

test('listLocalShareables 列出錄音、照片、綱要與逐字稿', () => {
  const p = base({
    audio: { name: '現場.m4a', size: 1000, duration: 60, procKey: 'p1:proc' },
    photos: [{ id: 'a', name: '黑板1', key: 'photo:p1:a', w: 10, h: 10 }],
    outline: { text: '第一篇綱要', lang: 'zh' },
    stages: { para: ['講者說'] },
  });
  const items = listLocalShareables(p);
  assert.equal(formatItemList(items), '錄音、1 張照片、綱要與逐字稿');
  assert.equal(hasLocalAudio(p), true);
  assert.deepEqual(workPartLabels(p), ['綱要', '逐字稿']);
});

test('多張照片的清單用語', () => {
  const items = [
    { kind: 'audio' },
    { kind: 'photo' }, { kind: 'photo' }, { kind: 'photo' },
    { kind: 'work', parts: ['綱要'] },
  ];
  assert.equal(formatItemList(items), '錄音、3 張照片、綱要');
});

test('已標 serverFileId 或檔名對得上伺服器時不算未同步', () => {
  const p = base({
    audio: { name: '現場.m4a', size: 1000, duration: 120, serverFileId: 'f1', cloudSyncToken: audioSyncToken({ audio: { name: '現場.m4a', size: 1000, duration: 120 } }) },
    photos: [{ id: 'a', name: '黑板1', key: 'k', serverFileId: 'p1' }],
  });
  const files = [
    { id: 'f1', kind: 'audio', name: '現場（壓縮）.ogg', duration: 120 },
    { id: 'p1', kind: 'photo', name: '黑板1.jpg' },
  ];
  assert.equal(isAudioSynced(p, files), true);
  assert.equal(isPhotoSynced(p.photos[0], files), true);
  assert.equal(unsyncedItems(p, files).length, 0);
});

test('無名副檔名對應：本機尚未記下 serverFileId 時仍可依名稱與長度去重', () => {
  const p = base({
    audio: { name: '現場.m4a', size: 9, duration: 88 },
    photos: [{ id: 'a', name: '黑板1', key: 'k' }],
  });
  const files = [
    { id: 'f9', kind: 'audio', name: '現場（壓縮）.ogg', duration: 88 },
    { id: 'p9', kind: 'photo', name: '黑板1.jpg' },
  ];
  assert.ok(matchServerAudio(p, files));
  assert.ok(matchServerPhoto(p.photos[0], files));
  assert.equal(unsyncedItems(p, files).length, 0);
});

test('換成新錄音後，舊的 serverFileId 不再視為已同步', () => {
  const p = base({
    audio: { name: '新的.m4a', size: 2000, duration: 30, serverFileId: 'old', cloudSyncToken: '現場.m4a|1000|120' },
  });
  const files = [{ id: 'old', kind: 'audio', name: '現場（壓縮）.ogg', duration: 120 }];
  assert.equal(isAudioSynced(p, files), false);
  assert.equal(unsyncedItems(p, files).some(i => i.kind === 'audio'), true);
});

test('工作稿：dirty、未上傳、或衝突暫緩都算未同步；已同步不算', () => {
  const dirty = base({ outline: { text: '我剛改的', lang: 'zh' }, workSyncedAt: 10, workSyncedSig: 'old' });
  assert.equal(isWorkUnsynced(dirty), true);
  const fresh = base({ outline: { text: '本機新稿', lang: 'zh' } });
  assert.equal(isWorkUnsynced(fresh), true);
  const held = base({ outline: { text: '衝突稿', lang: 'zh' }, workHoldSig: 'x' });
  assert.equal(isWorkUnsynced(held), true);
  const synced = base({ outline: { text: '已上雲', lang: 'zh' } });
  markWorkSynced(synced, { rev: 2, updatedAt: 20 });
  assert.equal(isWorkUnsynced(synced), false);
  // 0.30.25：我自己的私密聚會也同步文字，所以還沒傳的也算未同步；別人的私密、沒連到後端的不算
  assert.equal(isWorkUnsynced(base({ collab: false, outline: { text: '私密' } })), true);
  assert.equal(isWorkUnsynced(base({ collab: false, serverMine: false, outline: { text: '別人的私密' } })), false);
  assert.equal(isWorkUnsynced(base({ collab: false, serverId: null, outline: { text: '還沒連到後端' } })), false);
});

test('cloudStatus：已同步／有 N 項未同步／同步中／失敗', () => {
  const p = base({
    audio: { name: 'a.m4a', duration: 10, procKey: 'k' },
    photos: [{ id: '1', name: '圖' }, { id: '2', name: '圖2' }],
    outline: { text: '綱', lang: 'zh' },
  });
  const st = cloudStatus(p, []);
  assert.equal(st.key, 'pending');
  assert.equal(st.count, 3);
  assert.match(st.text, /有 3 項未同步/);
  assert.equal(cloudStatus(p, [], { syncing: true }).key, 'syncing');
  assert.equal(cloudStatus(p, [], { syncing: true }).text, '同步中');
  setCloudSyncError(p.id, '網路中斷');
  assert.equal(cloudStatus(p, []).key, 'failed');
  assert.equal(cloudStatus(p, []).text, '同步失敗');
  setCloudSyncError(p.id, '');
  const done = base({ audio: { name: 'a.m4a', duration: 10, serverFileId: 'f' } });
  markWorkSynced(done, { rev: 1, updatedAt: 1 });
  assert.equal(cloudStatus(done, [{ id: 'f', kind: 'audio', name: 'a.ogg', duration: 10 }]).key, 'synced');
  assert.equal(cloudStatus(done, [{ id: 'f', kind: 'audio', name: 'a.ogg', duration: 10 }]).text, '已同步');
});

test('改為公開的確認文案會說明上傳內容，且未登入要先登入', () => {
  const p = base({
    collab: false, serverId: null,
    audio: { name: '現場.m4a', duration: 20, procKey: 'k' },
    photos: [{ id: 'a', name: '黑板' }, { id: 'b', name: '簡報' }],
    outline: { text: '綱要本文', lang: 'zh' },
    stages: { para: ['一段'] },
  });
  const t = publishConfirmText(p);
  assert.match(t, /錄音、2 張照片、綱要與逐字稿/);
  assert.match(t, /已核准/);
  assert.match(t, /尚未登入或未經管理者核准/);
  assert.match(t, /上傳到雲端/);
});

test('改回私人的確認文案說明雲端資料不會自動刪除', () => {
  const t = privateConfirmText();
  assert.match(t, /不會自動刪除/);
  assert.match(t, /另外確認/);
  assert.equal(shouldDeleteCloudOnPrivate(), false);
});

test('打開公開協作且有未同步項目才提醒；稍後後本次不再彈', () => {
  resetCloudPromptSkip();
  setCloudPromptOpen(false);
  const p = base({ audio: { name: 'a.m4a', duration: 5, procKey: 'k' } });
  const items = unsyncedItems(p, []);
  assert.equal(shouldPromptCloudSync(p, items), true);
  assert.match(reminderText(items), /這場是公開協作，這台裝置上有錄音尚未同步，要現在同步到雲端嗎？/);
  skipCloudPrompt(p.id);
  assert.equal(wasCloudPromptSkipped(p.id), true);
  assert.equal(shouldPromptCloudSync(p, items), false);
  assert.equal(shouldPromptCloudSync({ ...p, collab: false }, items), false);
  assert.equal(shouldPromptCloudSync({ ...p, sample: true }, items), false);
  resetCloudPromptSkip(p.id);
  assert.equal(shouldPromptCloudSync(p, items), true);
});

test('describeAudioSource 優先用壓縮檔', () => {
  const p = base({ audio: { name: '現場.m4a', duration: 9, procKey: 'p1:proc' }, recording: { key: 'rec' } });
  const s = describeAudioSource(p);
  assert.equal(s.available, true);
  assert.equal(s.via, 'proc');
  assert.equal(s.key, 'p1:proc');
  assert.equal(s.name, '現場（壓縮）.ogg');
  const missing = base({ audio: { name: '現場.m4a', duration: 9, mode: 'chunks', chunks: [{ i: 0 }] } });
  assert.equal(describeAudioSource(missing).available, false);
  assert.equal(describeAudioSource(missing).reason, 'missing-blob');
});

test('describeAudioSource 沒有壓縮檔時可用留下的原檔', () => {
  const p = base({ audio: { name: '現場.webm', duration: 9, origKey: 'p1:orig', origName: '現場.webm', origMime: 'audio/webm', origSize: 41 } });
  const s = describeAudioSource(p);
  assert.equal(s.available, true);
  assert.equal(s.via, 'orig');
  assert.equal(s.key, 'p1:orig');
  assert.equal(s.origSize, 41);
});

test('勾選也上傳原檔時，壓縮檔已上雲仍算未同步直到原檔確認', () => {
  const p = base({
    audio: {
      name: '現場.m4a', size: 1000, duration: 120, serverFileId: 'f1', procKey: 'p1:proc',
      cloudSyncToken: audioSyncToken({ audio: { name: '現場.m4a', size: 1000, duration: 120 } }),
      uploadOriginal: true, origShareConfirmed: false,
    },
  });
  const files = [{ id: 'f1', kind: 'audio', name: '現場（壓縮）.ogg', duration: 120 }];
  assert.equal(isAudioSynced(p, files), false);
  p.audio.origShareConfirmed = true;
  p.audio.origServerFileId = 'f2';
  files.push({ id: 'f2', kind: 'audio', name: '現場.m4a', duration: 120 });
  assert.equal(isAudioSynced(p, files), true);
});

test('syncToCloud：上傳未同步的錄音與照片並去重，工作稿可推可拉', async () => {
  const blobs = new Map();
  blobs.set('p1:proc', { type: 'audio/ogg', data: 'ogg' });
  blobs.set('photo:k', { type: 'image/jpeg', data: 'jpg' });
  const p = base({
    audio: { name: '現場.m4a', size: 8, duration: 11, procKey: 'p1:proc' },
    photos: [{ id: 'a', name: '黑板1', key: 'photo:k', w: 8, h: 8 }],
    outline: { text: '本機綱要', lang: 'zh' },
  });
  const uploaded = [];
  class FakeFile { constructor(parts, name, opts) { this.parts = parts; this.name = name; this.type = opts && opts.type; } }
  const r = await syncToCloud(p, {
    pullMeta: async proj => { proj._files = []; proj._work = { rev: 0, updatedAt: 0 }; },
    blobs: { get: k => blobs.get(k) },
    FileCtor: FakeFile,
    uploadMeetingFile: async (id, file, kind) => {
      uploaded.push({ id, name: file.name, kind });
      return { id: kind + '-1', kind, name: file.name };
    },
    saveProject: async () => {},
    pushWork: async proj => { proj.workRev = 1; return { rev: 1 }; },
  });
  assert.equal(uploaded.length, 2);
  assert.equal(uploaded[0].kind, 'photo');
  assert.equal(uploaded[1].kind, 'audio');
  assert.equal(p.audio.serverFileId, 'audio-1');
  assert.equal(p.photos[0].serverFileId, 'photo-1');
  assert.equal(r.work, 'push');
  assert.equal(r.errors.length, 0);

  // 第二次：已同步，不再上傳
  uploaded.length = 0;
  p._files = [
    { id: 'audio-1', kind: 'audio', name: '現場（壓縮）.ogg', duration: 11 },
    { id: 'photo-1', kind: 'photo', name: '黑板1.jpg' },
  ];
  markWorkSynced(p, { rev: 1, updatedAt: 5 });
  const r2 = await syncToCloud(p, {
    pullMeta: async proj => { proj._work = { rev: 1, updatedAt: 5, outline: { text: '本機綱要', lang: 'zh' } }; },
    blobs: { get: k => blobs.get(k) },
    FileCtor: FakeFile,
    uploadMeetingFile: async () => { uploaded.push('nope'); return { id: 'x' }; },
    saveProject: async () => {},
    pushWork: async () => { uploaded.push('work'); },
  });
  assert.equal(uploaded.length, 0);
  assert.equal(r2.uploaded.length, 0);
  assert.equal(r2.work, 'none');
  assert.match(syncResultText(r2), /已與雲端同步/);
});

test('syncToCloud：伺服器工作稿較新且本機未改 → 拉下', async () => {
  const p = base({ outline: { text: '舊', lang: 'zh' } });
  markWorkSynced(p, { rev: 1, updatedAt: 10 });
  const r = await syncToCloud(p, {
    pullMeta: async proj => { proj._work = { outline: { text: '伺服器新稿', lang: 'zh' }, updatedAt: 20, rev: 2 }; proj._files = []; },
    uploadMeetingFile: async () => { throw new Error('不該上傳'); },
    saveProject: async () => {},
    pushWork: async () => { throw new Error('不該推'); },
  });
  assert.equal(r.work, 'pull');
  assert.equal(p.outline.text, '伺服器新稿');
  assert.equal(p.workRev, 2);
});

test('syncToCloud：衝突時保留本機，forceWork 可覆蓋或取代', async () => {
  const p = base({ outline: { text: '本機未上傳', lang: 'zh' }, workSyncedAt: 1, workSyncedSig: 'old' });
  const remote = { outline: { text: '伺服器較新', lang: 'zh' }, updatedAt: 9, rev: 4 };
  let pushed = 0;
  const r = await syncToCloud(p, {
    pullMeta: async proj => { proj._work = remote; proj._files = []; },
    saveProject: async () => {},
    pushWork: async () => { pushed++; },
  });
  assert.equal(r.work, 'conflict');
  assert.equal(p.outline.text, '本機未上傳');
  assert.equal(pushed, 0);
  assert.match(conflictText(), /同一段兩邊都改過/);
  assert.match(conflictText('綱要、逐字稿第 3 段（分段）'), /要你決定：綱要、逐字稿第 3 段（分段）。/);
  assert.match(syncResultText(r), /衝突/);

  const r2 = await syncToCloud(p, {
    pullMeta: async proj => { proj._work = remote; },
    saveProject: async () => {},
    pushWork: async () => { pushed++; p.workRev = 5; },
    forceWork: 'local',
  });
  assert.equal(r2.work, 'push');
  assert.equal(pushed, 1);
  assert.equal(p.outline.text, '本機未上傳');
  assert.equal(p.workHoldSig, '');

  const p3 = base({ outline: { text: '本機未上傳', lang: 'zh' }, workSyncedAt: 1, workSyncedSig: 'old' });
  const r3 = await syncToCloud(p3, {
    pullMeta: async proj => { proj._work = remote; },
    saveProject: async () => {},
    pushWork: async () => { pushed++; },
    forceWork: 'remote',
  });
  assert.equal(r3.work, 'pull');
  assert.equal(p3.outline.text, '伺服器較新');
  assert.equal(pushed, 1);
});

test('沒有壓縮檔時錄音列為未同步但標 missing，上傳會記錄錯誤而不中斷照片', async () => {
  const p = base({
    audio: { name: '現場.m4a', duration: 4, mode: 'chunks', chunks: [{ i: 0 }] },
    photos: [{ id: 'a', name: '圖', key: 'missing' }],
  });
  const items = unsyncedItems(p, []);
  assert.equal(items.find(i => i.kind === 'audio').missing, true);
  const r = await syncToCloud(p, {
    pullMeta: async proj => { proj._files = []; },
    blobs: { get: async () => null },
    FileCtor: class { constructor() {} },
    uploadMeetingFile: async () => { throw new Error('不該上傳'); },
    saveProject: async () => {},
    pushWork: async () => {},
  });
  assert.equal(r.errors.length, 2);
  assert.match(r.errors[0].message, /照片已不在/);
  assert.match(r.errors[1].message, /錄音檔已不在/);
  assert.equal(getCloudSyncError(p.id).length > 0, true);
  setCloudSyncError(p.id, '');
});

test('私密或未連結不會呼叫同步上傳', async () => {
  await assert.rejects(() => syncToCloud(base({ collab: false })), /還不是公開協作/);
  await assert.rejects(() => syncToCloud(base({ serverId: null })), /還不是公開協作/);
});

test('離線時狀態顯示「離線，有 N 項待同步」', () => {
  const p = base({
    audio: { name: 'a.m4a', duration: 10, procKey: 'k' },
    photos: [{ id: '1', name: '圖' }],
    outline: { text: '綱', lang: 'zh' },
  });
  const st = cloudStatus(p, [], { online: false, pendingCount: 3 });
  assert.equal(st.key, 'offline');
  assert.equal(st.text, '離線，有 3 項待同步');
  const none = cloudStatus(base(), [], { online: false, pendingCount: 0 });
  assert.equal(none.text, '離線中');
});


test('localWorkUploadIssue：只在離線、失敗或衝突時有值', () => {
  const unsynced = base({ outline: { text: '本機新稿', lang: 'zh' } });
  assert.equal(localWorkUploadIssue(unsynced, { online: true }), null);
  assert.equal(localWorkUploadIssue(unsynced, { online: false }).key, 'offline');
  const held = base({ outline: { text: '衝突稿', lang: 'zh' }, workHoldSig: 'x' });
  assert.equal(localWorkUploadIssue(held, { online: true }).key, 'conflict');
  const failed = base({ outline: { text: '本機新稿', lang: 'zh' } });
  setCloudSyncError(failed.id, '沒有權限上傳這場聚會的工作稿');
  assert.equal(localWorkUploadIssue(failed, { online: true }).key, 'failed');
  assert.match(localWorkUploadIssue(failed, { online: true }).text, /沒有權限/);
  setCloudSyncError(failed.id, '');
  const synced = base({ outline: { text: '已上雲', lang: 'zh' } });
  markWorkSynced(synced, { rev: 1, updatedAt: 1 });
  assert.equal(localWorkUploadIssue(synced, { online: true }), null);
});
