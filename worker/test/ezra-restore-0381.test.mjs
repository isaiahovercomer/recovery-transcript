import { readAppSource, readAdminSource } from './helpers/app-source.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { restoreMissingOwnerMeetings } from '../../js/outline-split.js';
const read = f => f === 'js/app.js' ? readAppSource() : f === 'js/admin.js' ? readAdminSource() : readFileSync(new URL('../../' + f, import.meta.url), 'utf8');

test('0.38.1：登入／綁定／合併後也補回我的聚會（onAuthChange），且同時只跑一次', () => {
  const s = read('js/app.js');
  assert.match(s, /onAuthChange\(me => \{[\s\S]*?restoreOwnerMeetingsIfNeeded\(\)/);
  assert.match(s, /let restoreRunning = null;[\s\S]*?if \(!restoreRunning\) restoreRunning = restoreOwnerMeetingsOnce\(\)/);
});
test('0.38.1：只有本機代號的連結，用後端 localId 找回同一場', () => {
  const s = read('js/app.js');
  assert.match(s, /find\(x => x && x\.localId === b\)[\s\S]*?localForServerMeeting\(m\.id\)/);
});
test('0.38.1：換瀏覽器補回三場（含公開與私密），已連結的不重複', async () => {
  const saved = [];
  let n = 0;
  const remote = [
    { id: 'e7aef36249038786add098a8539fc215', title: '青少年組交通 2026-12-01', date: '2026-12-01', type: 'meeting', public: true, localId: 'pmx4l8mmhg3sx', mine: true },
    { id: 'b6a52bcda671baf538be0912c527ce8c', title: '2026-11-30 會議記錄', date: '2026-11-30', type: 'meeting', public: false, localId: 'pmx32lq7b4rvp', mine: true },
    { id: '12664e6d30556e1e193ccff873ea0364', title: '青少年組交通', date: '2026-11-23', type: 'meeting', public: true, localId: 'pmwyfb20sza29', mine: true, webPublished: true },
  ];
  const r = await restoreMissingOwnerMeetings({ local: [], remote, createProject: d => ({ id: 'n' + (n++), ...d }), saveProject: p => { saved.push(p); } });
  assert.equal(r.added, 3);
  assert.deepEqual(saved.map(p => p.serverId), remote.map(m => m.id));
  const r2 = await restoreMissingOwnerMeetings({ local: saved, remote, createProject: () => { throw new Error('不應再建'); }, saveProject: () => {} });
  assert.equal(r2.added, 0);
});
test('1.29.1：合併帳號時 gemini_files 也搬過來', () => {
  assert.match(read('worker/src/index.js'), /UPDATE gemini_files SET user_id = \? WHERE user_id = \?/);
});
