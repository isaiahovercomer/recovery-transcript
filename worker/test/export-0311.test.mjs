import { readAppSource } from './helpers/app-source.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { AUDIO_FILE_ACCEPT, acceptHasMediaWildcard, nextFileInputId, FILE_INPUT_CLASS, isVisuallyHiddenFileInput } from '../../js/media-accept.js';
import {
  audioComesFromRecording, recordingLinkedCloudIds, canDeleteRecordingCloudFile,
  deleteRecordingConfirmText, deleteWebRecording,
} from '../../js/rec-file.js';

const src = name => name === 'app.js' ? readAppSource() : readFileSync(new URL('../../js/' + name, import.meta.url), 'utf8');

test('選檔 accept 仍不用 media 萬用符', () => {
  assert.equal(acceptHasMediaWildcard(AUDIO_FILE_ACCEPT), false);
  assert.match(AUDIO_FILE_ACCEPT, /\.m4a/);
  assert.match(AUDIO_FILE_ACCEPT, /\.mp3/);
});

test('file-inv 不是 hidden，nextFileInputId 遞增', () => {
  const a = nextFileInputId('t');
  const b = nextFileInputId('t');
  assert.ok(a.startsWith('t-'));
  assert.notEqual(a, b);
  assert.equal(FILE_INPUT_CLASS, 'file-inv');
  assert.equal(isVisuallyHiddenFileInput({ className: 'file-inv', hidden: false, hasAttribute: () => false }), true);
  assert.equal(isVisuallyHiddenFileInput({ className: 'file-inv', hidden: true, hasAttribute: k => k === 'hidden' }), false);
});

test('錄音步驟與首頁用 label for 打開選檔，不在點擊時呼叫 openFilePicker 或 input.click', () => {
  const app = src('app.js');
  assert.match(app, /label\.btn\.primary\.big/);
  assert.match(app, /label\.drop\.big/);
  assert.match(app, /htmlFor: (homeFileId|audioPickId)/);
  assert.match(app, /data-pick': 'step-audio'/);
  assert.match(app, /data-pick': 'home-audio'/);
  assert.match(app, /input\.file-inv/);
  assert.equal(app.includes("openFilePicker("), false);
  assert.equal(/data-pick': 'step-audio'[\s\S]{0,400}onclick:[\s\S]{0,80}click\(/.test(app), false);
  // 登入檢查在選好檔之後
  assert.match(app, /已選好錄音檔。請先登入/);
  const pickSafe = app.split('const pickSafe')[1] || '';
  assert.ok(pickSafe.indexOf('requireApprovedUser') > 0);
  assert.ok(pickSafe.indexOf('await pick(f)') > pickSafe.indexOf('requireApprovedUser'));
});

test('公開協作與工具頁的錄音選檔也改用 label，不要 hidden input + click()', () => {
  const tools = src('tools.js');
  assert.match(tools, /label\.drop\.big/);
  assert.match(tools, /htmlFor: toolsPickId/);
  assert.equal(tools.includes('pick.click()'), false);
  const collab = src('collab.js');
  assert.match(collab, /htmlFor: shareAudioId/);
  assert.equal(collab.includes("onclick: () => openPicker"), false);
});

test('audioComesFromRecording／linked ids 只對這段網頁錄音', () => {
  const rec = { key: 'rec-1', name: '網頁錄音.ogg', duration: 2 };
  const other = { name: '別的.m4a', origKey: 'other', serverFileId: 'file-other', cloud: { fileId: 'cloud-other' } };
  const same = { name: '網頁錄音.ogg', origKey: 'rec-1', serverFileId: 'file-rec', cloud: { fileId: 'cloud-rec' }, origServerFileId: 'file-orig' };
  assert.equal(audioComesFromRecording({ recording: rec, audio: other }), false);
  assert.equal(audioComesFromRecording({ recording: rec, audio: same }), true);
  assert.deepEqual(recordingLinkedCloudIds({ recording: rec, audio: other }), []);
  assert.deepEqual(recordingLinkedCloudIds({ recording: rec, audio: same }).sort(), ['cloud-rec', 'file-orig', 'file-rec']);
  assert.deepEqual(recordingLinkedCloudIds({ recording: { ...rec, serverFileId: 'direct' }, audio: other }), ['direct']);
});

test('較短與較長錄音的確認文字都寫明長度；較長要強調無法復原', () => {
  const short = deleteRecordingConfirmText({ duration: 2 }, { hasCloud: false });
  assert.match(short.body, /00:02|0:02|2/);
  assert.match(short.body, /不會影響這場其他檔案/);
  const long = deleteRecordingConfirmText({ duration: 3723 }, { hasCloud: true });
  assert.match(long.body, /長度是/);
  assert.match(long.body, /無法復原/);
  assert.match(long.body, /雲端/);
  assert.match(long.body, /不會影響這場其他檔案/);
  assert.equal(long.ok, '刪除');
});

test('canDeleteRecordingCloudFile：只有上傳者或管理者', () => {
  const file = { id: 'f1', uploaderId: 'u1' };
  assert.equal(canDeleteRecordingCloudFile(null, file), false);
  assert.equal(canDeleteRecordingCloudFile({ status: 'approved', id: 'u2', role: 'user' }, file), false);
  assert.equal(canDeleteRecordingCloudFile({ status: 'approved', id: 'u1', role: 'user' }, file), true);
  assert.equal(canDeleteRecordingCloudFile({ status: 'approved', id: 'x', role: 'admin' }, file), true);
  assert.equal(canDeleteRecordingCloudFile({ status: 'pending', id: 'u1' }, file), false);
});

test('deleteWebRecording：取消不刪；確認後只刪本機這段與對應雲端檔', async () => {
  const removed = [];
  const deleted = [];
  const blobs = { remove: async k => { removed.push(k); } };
  const p = {
    id: 'p1', collab: true, serverId: 'meet-1',
    recording: { key: 'rec-1', name: '網頁錄音：第三篇.ogg', duration: 2, size: 10240 },
    audio: { name: '別的.m4a', origKey: 'other', serverFileId: 'file-other' },
    photos: [{ id: 'ph1', key: 'photo-1' }],
    stages: { para: ['不該被清掉'] },
  };
  const cancelled = await deleteWebRecording(p, {
    blobs, api: async () => { throw new Error('不該呼叫真實 API'); },
    confirm: async () => false,
  });
  assert.equal(cancelled.cancelled, true);
  assert.equal(p.recording.key, 'rec-1');
  assert.equal(removed.length, 0);

  const ok = await deleteWebRecording(p, {
    blobs,
    saveProject: async () => {},
    api: async (path, opts) => { deleted.push({ path, method: opts.method }); return { ok: true }; },
    user: { status: 'approved', id: 'u1', role: 'user' },
    files: [{ id: 'file-other', uploaderId: 'u1' }],
    confirm: async (t) => { assert.match(t.body, /00:02|0:02|2/); return true; },
  });
  assert.equal(ok.ok, true);
  assert.deepEqual(removed, ['rec-1']);
  assert.equal(p.recording, null);
  assert.equal(p.audio.name, '別的.m4a', '不是這段網頁錄音轉出來的，不要刪');
  assert.equal(p.photos[0].id, 'ph1');
  assert.deepEqual(p.stages.para, ['不該被清掉']);
  assert.deepEqual(deleted, [], '沒有對應雲端檔就不要打 API');
});

test('deleteWebRecording：本機錄音已處理並上傳時，只刪這一檔，且他人檔略過', async () => {
  const removed = [];
  const deleted = [];
  const p = {
    id: 'p2', collab: true, serverId: 'meet-2',
    recording: { key: 'rec-2', name: '網頁錄音.ogg', duration: 90 },
    audio: { name: '網頁錄音.ogg', origKey: 'rec-2', serverFileId: 'file-mine', cloud: { fileId: 'file-mine' } },
    blobKeys: ['rec-2', 'chunk-a'],
    photos: [{ id: 'ph9' }],
  };
  const blobs = { remove: async k => { removed.push(k); } };
  const r = await deleteWebRecording(p, {
    blobs,
    saveProject: async () => {},
    api: async (path, opts) => { deleted.push(path); return { ok: true }; },
    user: { status: 'approved', id: 'me', role: 'user' },
    files: [
      { id: 'file-mine', uploaderId: 'me' },
      { id: 'file-other', uploaderId: 'other' },
    ],
    confirm: async (t) => { assert.match(t.body, /長度是/); return true; },
  });
  assert.equal(r.ok, true);
  assert.ok(removed.includes('rec-2'));
  assert.equal(p.recording, null);
  assert.equal(p.audio, null);
  assert.equal(p.photos[0].id, 'ph9');
  assert.deepEqual(deleted, ['/meetings/meet-2/files/file-mine']);
  assert.equal(deleted.some(x => x.includes('file-other')), false);
});
