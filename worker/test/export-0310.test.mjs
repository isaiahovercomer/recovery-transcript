import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { localWorkUploadIssue, setCloudSyncError } from '../../js/cloud-sync.js';
import { markWorkSynced, canSyncWork } from '../../js/collab-work.js';

const base = (extra = {}) => ({
  id: 'p1', name: '第二篇', collab: true, serverId: 'srv1',
  outline: { text: '本機已有綱要', lang: 'zh', withVerses: false },
  ...extra,
});

test('已連結場次可同步；僅本機較新時不視為卡片上的「未上傳」', () => {
  assert.equal(canSyncWork(base()), true);
  assert.equal(localWorkUploadIssue(base(), { online: true }), null);
});

test('衝突、離線、失敗才顯示未上傳問題', () => {
  const conflict = base({ workHoldSig: 'held' });
  assert.equal(localWorkUploadIssue(conflict, { online: true }).key, 'conflict');
  assert.equal(localWorkUploadIssue(base(), { online: false }).key, 'offline');
  const p = base();
  setCloudSyncError(p.id, '沒有權限上傳這場聚會的工作稿：不能修改這場聚會');
  assert.equal(localWorkUploadIssue(p, { online: true }).key, 'failed');
  setCloudSyncError(p.id, '');
  const synced = base();
  markWorkSynced(synced, { rev: 1, updatedAt: 1 });
  assert.equal(localWorkUploadIssue(synced, { online: true }), null);
});

test('公開協作說明改為自動上傳，不再要求先按立即上傳', () => {
  const src = readFileSync(new URL('../../js/collab.js', import.meta.url), 'utf8');
  assert.match(src, /自動把較新的工作稿傳到雲端/);
  assert.match(src, /只有離線、失敗或與雲端衝突時/);
  assert.doesNotMatch(src, /若本機還有未上傳的內容，請在場次裏按「立即上傳本機變更」/);
  assert.match(src, /立即上傳本機變更/);
});
