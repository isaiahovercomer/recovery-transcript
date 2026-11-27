import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canPublishPage, isOwnerOrAdmin, isAdminUser } from '../../js/publish-access.js';

const other = { serverId: 'abc123', serverMine: false, name: '2026 感恩節特會 第一篇' };
const mine = { serverId: 'abc123', serverMine: true, name: '我的聚會' };
const local = { name: '本機聚會' };
const admin = { role: 'admin', status: 'approved', id: 'u1' };
const member = { role: 'user', status: 'approved', id: 'u2' };

test('管理者可對 serverMine === false 的聚會發佈公開網頁', () => {
  assert.equal(isAdminUser(admin), true);
  assert.equal(canPublishPage(other, admin), true);
  assert.equal(isOwnerOrAdmin(other, admin), true);
});

test('非管理者不能發佈別人的聚會', () => {
  assert.equal(canPublishPage(other, member), false);
  assert.equal(isOwnerOrAdmin(other, member), false);
  assert.equal(canPublishPage(other, null), false);
});

test('建立者或本機聚會可以發佈；管理者也可以發佈自己的', () => {
  assert.equal(canPublishPage(mine, member), true);
  assert.equal(canPublishPage(local, member), true);
  assert.equal(canPublishPage(mine, admin), true);
  assert.equal(isOwnerOrAdmin(mine, member), true);
});
