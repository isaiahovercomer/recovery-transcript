import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FILE_X, canDeleteSharedFile, canUploadSharedFiles, audioUploadLabel, photoUploadLabel,
  reuploadLabel, shareFilesIntro, unsyncLocalAfterRemoteDelete,
} from '../../js/file-card.js';

const user = { id: 'u1', status: 'approved', role: 'user' };
const meeting = { id: 'm1', public: true, ownerId: 'owner', mine: false };

test('叉叉是 X 形，不是十字架或加號', () => {
  assert.equal(FILE_X, '✕');
  assert.equal(/[✝✞✟†⛪+]/.test(FILE_X), false);
  assert.equal(/[✝✞✟†⛪+]/.test(shareFilesIntro()), false);
  assert.match(shareFilesIntro(), /✕/);
  assert.match(shareFilesIntro(), /已有檔案時仍可再傳/);
});

test('已核准的公開協作成員可刪、可再上傳（與後端 canEditContent 一致，不限上傳者）', () => {
  assert.equal(canDeleteSharedFile(user, meeting), true);
  assert.equal(canUploadSharedFiles(user, meeting), true);
  assert.equal(canDeleteSharedFile({ ...user, status: 'pending' }, meeting), false);
  assert.equal(canDeleteSharedFile(null, meeting), false);
  assert.equal(canDeleteSharedFile(user, { public: false, ownerId: 'owner', mine: false }), false);
  assert.equal(canDeleteSharedFile(user, { public: false, ownerId: 'u1', mine: false }), true);
  assert.equal(canDeleteSharedFile({ ...user, role: 'admin' }, { public: false, ownerId: 'other', mine: false }), true);
  assert.equal(canDeleteSharedFile({ ...user, id: 'x' }, { public: false, ownerId: 'z', mine: true }), true);
});

test('已有檔案時上傳入口改為「再上傳一段／張」，刪後可重新上傳', () => {
  assert.equal(audioUploadLabel(0), '上傳錄音');
  assert.equal(audioUploadLabel(1), '再上傳一段錄音');
  assert.equal(audioUploadLabel(3), '再上傳一段錄音');
  assert.equal(photoUploadLabel(0), '上傳照片');
  assert.equal(photoUploadLabel(2), '再上傳一張照片');
  assert.equal(reuploadLabel('audio'), '重新上傳錄音');
  assert.equal(reuploadLabel('photo'), '重新上傳照片');
});

test('刪除雲端檔後會解除本機已同步標記，才能再傳', () => {
  const p = {
    audio: { serverFileId: 'f1', shareConfirmed: true, cloudSyncToken: 't', origServerFileId: 'f2', origShareConfirmed: true },
    photos: [{ id: 'a', serverFileId: 'p1', cloudSyncToken: 'pt' }],
  };
  assert.equal(unsyncLocalAfterRemoteDelete(p, { id: 'f1' }), true);
  assert.equal(p.audio.serverFileId, '');
  assert.equal(p.audio.shareConfirmed, false);
  assert.equal(p.audio.origServerFileId, 'f2');
  assert.equal(unsyncLocalAfterRemoteDelete(p, { id: 'p1' }), true);
  assert.equal(p.photos[0].serverFileId, '');
  assert.equal(unsyncLocalAfterRemoteDelete(p, { id: 'missing' }), false);
});
