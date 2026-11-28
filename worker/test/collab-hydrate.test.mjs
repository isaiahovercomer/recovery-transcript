import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  filesByKind, findLinkedProject, applyMeetingMeta, planCollabHydrate,
  applyCollabHydrate, summarizeHydrate, linkOrCreateLocal,
  isMediaCached, rememberCachedMedia, findCachedMedia, backfillSharedMarks,
  dedupeLocalMedia, attachSourceMarks, applySourceMarks, sourceMarksOf,
  shareBlobKey,
} from '../../js/collab-hydrate.js';

const meeting = {
  id: 'srv-2',
  title: '2026感恩節特會第二篇',
  date: '2026-11-27',
  type: 'message',
  public: true,
  mine: false,
  ownerName: '邱廣真Ruth',
  note: '備註',
  content: '共同筆記',
  files: [
    { id: 'a1', kind: 'audio', name: '第二篇.m4a', mime: 'audio/mp4', size: 1000 },
    { id: 'p1', kind: 'photo', name: '黑板1.jpg', mime: 'image/jpeg', size: 100 },
    { id: 'p2', kind: 'photo', name: '黑板2.jpg', mime: 'image/jpeg', size: 100 },
    { id: 'p3', kind: 'photo', name: '黑板3.jpg', mime: 'image/jpeg', size: 100 },
  ],
};

function memStore(initial = []) {
  const data = initial.map(p => ({ ...p, photos: (p.photos || []).map(x => ({ ...x })), outline: p.outline ? { ...p.outline } : { text: '' } }));
  let n = 0;
  return {
    data,
    list: async () => data,
    async create(d) {
      const p = { id: 'l' + (++n), name: d.name, date: d.date, type: d.type, note: d.note || '', content: d.content || '', outline: { text: '' }, photos: [], audio: null, serverId: null };
      data.push(p);
      return p;
    },
    async save(p) {
      const i = data.findIndex(x => x.id === p.id);
      if (i >= 0) data[i] = p; else data.push(p);
      return p;
    },
  };
}

test('卡片的錄音／照片數來自檔案清單，不是裝飾數字', () => {
  const { audios, photos } = filesByKind(meeting);
  assert.equal(audios.length, 1);
  assert.equal(photos.length, 3);
});

test('打開時若本機沒有連結，只建立一場並寫上 serverId；再打開不會重複建立', async () => {
  const store = memStore();
  const r1 = await linkOrCreateLocal([], meeting, { createProject: d => store.create(d), saveProject: p => store.save(p) });
  assert.equal(r1.created, true);
  assert.equal(r1.local.serverId, 'srv-2');
  assert.equal(r1.local.name, '2026感恩節特會第二篇');
  assert.equal(r1.local.content, '共同筆記');
  const r2 = await linkOrCreateLocal(await store.list(), meeting, { createProject: d => store.create(d), saveProject: p => store.save(p) });
  assert.equal(r2.created, false);
  assert.equal(r2.local.id, r1.local.id);
  assert.equal((await store.list()).length, 1);
});

test('空殼會列出尚未快取的伺服器錄音與照片；已認得的略過、不覆蓋', () => {
  const empty = { id: 'l1', photos: [], audio: null };
  const plan = planCollabHydrate(empty, meeting);
  assert.equal(plan.audioToImport, null); // 打開時不急著下載錄音
  assert.deepEqual(plan.audiosNeeded.map(f => f.id), ['a1']);
  assert.equal(plan.photosToImport.length, 3);
  assert.equal(plan.hasOutlineOnServer, false);

  const filled = {
    id: 'l2',
    audio: { name: '本機已有.m4a', serverFileId: 'a1', serverSize: 1000 },
    photos: [{ id: 'x', serverFileId: 'p1', name: '已載入' }],
    outline: { text: '本機綱要' },
  };
  const plan2 = planCollabHydrate(filled, meeting, { pendingAudio: false });
  assert.equal(plan2.audioToImport, null);
  assert.equal(plan2.audiosNeeded.length, 0);
  assert.equal(plan2.skippedAudio, 1);
  assert.deepEqual(plan2.photosToImport.map(f => f.id), ['p2', 'p3']);
  assert.equal(planCollabHydrate(empty, meeting, { pendingAudio: true }).audioToImport, null);
});

test('套用計畫會下載照片並標記 serverFileId，不改已有錄音與綱要', async () => {
  const p = { id: 'l1', photos: [], audio: null, outline: { text: '' } };
  const downloaded = [];
  const plan = planCollabHydrate(p, meeting);
  const result = await applyCollabHydrate(p, plan, {
    downloadFile: async f => { downloaded.push(f.id); return { type: f.mime, size: 4 }; },
    addPhoto: async (proj, file) => {
      const ent = { id: 'ph-' + file.name, name: file.name };
      proj.photos = proj.photos || [];
      proj.photos.push(ent);
      return ent;
    },
    saveProject: async proj => { proj.saved = true; return proj; },
  });
  assert.equal(result.photos, 3);
  assert.equal(result.audioPending, false);
  assert.equal(p.saved, true);
  assert.equal(p.audio, null);
  assert.equal(p.outline.text, '');
  assert.deepEqual(downloaded, ['p1', 'p2', 'p3']);
  assert.deepEqual(p.photos.map(x => x.serverFileId), ['p1', 'p2', 'p3']);

  const again = planCollabHydrate(p, meeting, { pendingAudio: true });
  assert.equal(again.photosToImport.length, 0);
  assert.equal(again.audioToImport, null);
  // 錄音尚未快取，但仍不在打開時下載
  assert.deepEqual(again.audiosNeeded.map(f => f.id), ['a1']);
});

test('applyMeetingMeta 不清除本機錄音、照片、綱要', () => {
  const p = { name: '舊名', serverId: 'srv-2', audio: { name: 'a' }, photos: [{ id: '1' }], outline: { text: '綱要' }, content: '舊筆記' };
  applyMeetingMeta(p, meeting);
  assert.equal(p.name, '2026感恩節特會第二篇');
  assert.equal(p.content, '共同筆記');
  assert.equal(p.audio.name, 'a');
  assert.equal(p.photos.length, 1);
  assert.equal(p.outline.text, '綱要');
  assert.equal(p.collab, true);
  assert.equal(findLinkedProject([p, { id: 'x', serverId: 'srv-2', sample: true }], 'srv-2'), p);
});

test('結果說明只講已載入的錄音與照片', () => {
  const plan = planCollabHydrate({ photos: [], audio: null }, meeting);
  const s = summarizeHydrate({ photos: 3, audioPending: true }, plan);
  assert.match(s, /照片 3 張/);
  assert.match(s, /錄音 1 段/);
  assert.equal(/綱要與逐字稿沒有存在伺服器/.test(s), false);
});

test('已下載過的錄音以 serverFileId 加大小或雜湊認得，重複打開不必再下載', () => {
  const p = { id: 'l1', audio: null, photos: [], mediaCache: [{ id: 'a1', kind: 'audio', size: 1000, sha256: 'abc', blobKey: 'l1:share:a1' }] };
  assert.equal(isMediaCached(p, meeting.files[0]), true);
  const plan = planCollabHydrate(p, meeting);
  assert.equal(plan.audiosNeeded.length, 0);
  assert.equal(plan.audioToImport, null);
  // 大小變了視為新檔
  const changed = { ...meeting.files[0], size: 2000, sha256: 'abc' };
  assert.equal(isMediaCached(p, changed), false);
  assert.equal(isMediaCached({ id: 'l1', audio: { serverFileId: 'a1', serverSize: 1000, serverSha256: 'abc' } }, meeting.files[0]), true);
});

test('第 1 步處理後仍保留來源標記，之後仍認得不必再下載', () => {
  const src = { id: 'a1', kind: 'audio', name: '第二篇（壓縮）.ogg', size: 12182712, sha256: 'deadbeef', duration: 5037 };
  const file = attachSourceMarks({ name: '第二篇.m4a', size: 41 * 1024 * 1024 }, src);
  const marks = sourceMarksOf(file);
  assert.equal(marks.serverFileId, 'a1');
  assert.equal(marks.serverSize, 12182712);
  const audio = { name: '第二篇.m4a', size: 41 * 1024 * 1024, procSize: 12182712, duration: 5037, procKey: 'l1:proc' };
  applySourceMarks(audio, marks);
  const p = { id: 'l1', audio, photos: [] };
  assert.equal(isMediaCached(p, src), true);
  assert.equal(planCollabHydrate(p, { ...meeting, files: [src] }).audiosNeeded.length, 0);
});

test('伺服器新增的檔才需要下載；舊檔已快取則略過', () => {
  const p = {
    id: 'l1',
    audio: { serverFileId: 'a1', serverSize: 1000 },
    photos: [{ id: 'x', serverFileId: 'p1' }],
  };
  const extra = {
    ...meeting,
    files: [
      ...meeting.files,
      { id: 'a2', kind: 'audio', name: '第三篇.ogg', size: 50 },
      { id: 'p4', kind: 'photo', name: '黑板4.jpg', size: 80 },
    ],
  };
  const plan = planCollabHydrate(p, extra);
  assert.deepEqual(plan.audiosNeeded.map(f => f.id), ['a2']);
  assert.deepEqual(plan.photosToImport.map(f => f.id), ['p2', 'p3', 'p4']);
});

test('rememberCachedMedia 寫入快取；backfill 為舊錄音補上 serverFileId', async () => {
  const store = new Map();
  const blobs = { put: (k, v) => store.set(k, v), get: k => store.get(k) };
  const p = { id: 'l9', audio: { name: '第二篇（壓縮）.ogg', procSize: 1000, duration: 12 }, photos: [] };
  const file = meeting.files[0];
  await rememberCachedMedia(p, file, { size: 1000, type: 'audio/mp4' }, blobs);
  assert.equal(findCachedMedia(p, file).blobKey, shareBlobKey('l9', 'a1'));
  assert.equal(store.has('l9:share:a1'), true);
  const q = { id: 'l8', audio: { name: '第二篇.m4a', procSize: 1000, duration: 12 }, photos: [] };
  assert.equal(backfillSharedMarks(q, meeting), true);
  assert.equal(q.audio.serverFileId, 'a1');
  assert.equal(q.audio.serverSize, 1000);
});

test('本機重複照片與快取可合併去重，不影響雲端檔清單', () => {
  const p = {
    photos: [
      { id: 'local-1', serverFileId: 'p1', name: 'a' },
      { id: 'local-2', serverFileId: 'p1', name: 'a-copy' },
      { id: 'local-3', serverFileId: 'p2', name: 'b' },
    ],
    mediaCache: [
      { id: 'p1', kind: 'photo', blobKey: 'k1' },
      { id: 'p1', kind: 'photo', blobKey: 'k1-dup' },
    ],
  };
  const r = dedupeLocalMedia(p);
  assert.equal(r.photos, 1);
  assert.equal(r.cache, 1);
  assert.equal(p.photos.length, 2);
  assert.equal(p.mediaCache.length, 1);
});
