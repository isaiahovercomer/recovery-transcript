// 0.34.1：新聚會剛連上後端那幾秒的存檔競爭（背景同步那份與畫面那份互相蓋掉）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveSave, keyHashes, hashValue, cleanRecord } from '../../js/save-merge.js';

const clone = o => JSON.parse(JSON.stringify(o));
const base0 = () => ({ id: 'p1', name: '週六交通', localRev: 1, updated: 1, serverId: null, outline: { text: '' }, stages: {}, _tmp: 1 });

test('不是舊的：整份寫入、版本加一、底線欄位不存', () => {
  const p = base0();
  const r = resolveSave(p, clone(cleanRecord(p)), null, 50);
  assert.equal(r.stale, false);
  assert.equal(r.record.localRev, 2);
  assert.equal(r.record.updated, 50);
  assert.equal('_tmp' in r.record, false);
});

test('畫面那份比較舊（背景剛存了 serverId）：保留畫面打的字，也保留 serverId', () => {
  const stored = cleanRecord(base0());
  const base = keyHashes(stored);
  const view = clone(stored), bg = clone(stored);
  bg.serverId = 'm-123'; bg.serverMine = true;
  const r1 = resolveSave(bg, stored, base, 10);           // 背景先存：版本 2
  const cur = r1.record;
  view.outline.text = '總題：神聖的分賜';                   // 畫面這份還是版本 1
  const r2 = resolveSave(view, cur, base, 20);
  assert.equal(r2.stale, true);
  assert.deepEqual(r2.changed, ['outline']);
  assert.equal(r2.record.outline.text, '總題：神聖的分賜');
  assert.equal(r2.record.serverId, 'm-123');
  assert.equal(r2.record.serverMine, true);
  assert.equal(r2.record.localRev, 3);
  assert.ok(r2.adopted.includes('serverId'));
});

test('背景那份比較舊（畫面剛存了修改）：背景晚到的存檔只寫入 serverId，不把剛打的字蓋回去', () => {
  const stored = cleanRecord(base0());
  const base = keyHashes(stored);
  const view = clone(stored), bg = clone(stored);
  view.stages = { raw: ['第一段剛改好的逐字稿'] };
  const cur = resolveSave(view, stored, base, 10).record;  // 畫面先存：版本 2
  bg.serverId = 'm-9';
  const r = resolveSave(bg, cur, base, 20);
  assert.equal(r.stale, true);
  assert.deepEqual(r.changed, ['serverId']);
  assert.deepEqual(r.record.stages, { raw: ['第一段剛改好的逐字稿'] });
  assert.equal(r.record.serverId, 'm-9');
  assert.ok(r.adopted.includes('stages'));
});

test('舊的那份刪掉一個欄位：合併後也刪掉', () => {
  const stored = { ...cleanRecord(base0()), serverGone: true };
  const base = keyHashes(stored);
  const a = clone(stored), b = clone(stored);
  a.name = '改名';
  const cur = resolveSave(a, stored, base, 5).record;
  delete b.serverGone;
  const r = resolveSave(b, cur, base, 6);
  assert.equal('serverGone' in r.record, false);
  assert.equal(r.record.name, '改名');
});

test('不知道當時內容（別的分頁存的）：內容以手上這份為準，但補上 serverId 與較新的同步版本', () => {
  const cur = { id: 'p1', localRev: 5, name: 'A', serverId: 'm-1', serverMine: true, workRev: 4, workSyncedSig: 'x', stages: { raw: ['舊'] } };
  const p = { id: 'p1', localRev: 3, name: 'B', serverId: null, workRev: 2, workSyncedSig: 'y', stages: { raw: ['新'] } };
  const r = resolveSave(p, cur, null, 9);
  assert.equal(r.stale, true);
  assert.equal(r.record.name, 'B');
  assert.deepEqual(r.record.stages, { raw: ['新'] });
  assert.equal(r.record.serverId, 'm-1');
  assert.equal(r.record.workRev, 4);
  assert.equal(r.record.workSyncedSig, 'x');
  assert.equal(r.record.localRev, 6);
});

test('hashValue：內容一樣雜湊一樣，不同就不同', () => {
  assert.equal(hashValue({ a: [1, 2] }), hashValue({ a: [1, 2] }));
  assert.notEqual(hashValue({ a: [1, 2] }), hashValue({ a: [1, 3] }));
  assert.notEqual(hashValue(undefined), hashValue(null));
});

test('目前那份刪掉、手上那份沒改的欄位：合併後也從手上那份拿掉', async () => {
  const { resolveSave, keyHashes } = await import('../../js/save-merge.js');
  const base = { id: 'a', name: 'x', tmp: 1, localRev: 1 };
  const cur = { id: 'a', name: 'x', localRev: 2 };
  const p = { id: 'a', name: 'y', tmp: 1, localRev: 1 };
  const out = resolveSave(p, cur, keyHashes(base), 5);
  assert.equal('tmp' in out.record, false);
  assert.ok(out.adopted.includes('tmp'));
  assert.equal(out.record.name, 'y');
});
