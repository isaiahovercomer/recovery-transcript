import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  filesByKind, findLinkedProject, applyMeetingMeta, planCollabHydrate,
  applyCollabHydrate, summarizeHydrate, linkOrCreateLocal,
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

test('空殼會計畫載入伺服器錄音與照片；已有內容則略過、不覆蓋', () => {
  const empty = { id: 'l1', photos: [], audio: null };
  const plan = planCollabHydrate(empty, meeting);
  assert.equal(plan.audioToImport.id, 'a1');
  assert.equal(plan.photosToImport.length, 3);
  assert.equal(plan.hasOutlineOnServer, false);

  const filled = {
    id: 'l2',
    audio: { name: '本機已有.m4a' },
    photos: [{ id: 'x', serverFileId: 'p1', name: '已載入' }],
    outline: { text: '本機綱要' },
  };
  const plan2 = planCollabHydrate(filled, meeting, { pendingAudio: false });
  assert.equal(plan2.audioToImport, null);
  assert.equal(plan2.skippedAudio, true);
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
  assert.equal(result.audioPending, true);
  assert.equal(p.saved, true);
  assert.equal(p.audio, null);
  assert.equal(p.outline.text, '');
  assert.deepEqual(downloaded, ['p1', 'p2', 'p3']);
  assert.deepEqual(p.photos.map(x => x.serverFileId), ['p1', 'p2', 'p3']);

  const again = planCollabHydrate(p, meeting, { pendingAudio: true });
  assert.equal(again.photosToImport.length, 0);
  assert.equal(again.audioToImport, null);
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
