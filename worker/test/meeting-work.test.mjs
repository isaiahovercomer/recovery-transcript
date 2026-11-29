import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { handle } from '../src/index.js';
import { sanitizeWork, WORK_LIMITS, summarizeWorkFlags } from '../src/work.js';

const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const MASTER_KEY = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');

function d1(db) {
  const runWith = (sql, args) => ({
    sql, args,
    async first() { return db.prepare(sql).get(...args) || null; },
    async all() { return { results: db.prepare(sql).all(...args) }; },
    async run() {
      const info = db.prepare(sql).run(...args);
      return { success: true, meta: { changes: info.changes || 0 } };
    },
  });
  return {
    prepare(sql) { return { ...runWith(sql, []), bind: (...args) => runWith(sql, args) }; },
    async batch(stmts) {
      db.exec('BEGIN');
      try {
        const out = [];
        for (const s of stmts) out.push(await s.run());
        db.exec('COMMIT');
        return out;
      } catch (e) {
        try { db.exec('ROLLBACK'); } catch { /* 已結束 */ }
        throw e;
      }
    },
  };
}
function envOf(db) {
  return { DB: d1(db), FILES: { async put() {}, async get() { return null; }, async delete() {} }, MASTER_KEY, ALLOWED_ORIGINS: 'https://isaiahovercomer.github.io', GOOGLE_CLIENT_ID: 'g', LINE_CHANNEL_ID: 'l', LIFF_ID: 'liff' };
}
function fresh() {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  return db;
}
function req(path, { method = 'GET', token, body } = {}) {
  const h = new Headers();
  if (token) h.set('authorization', 'Bearer ' + token);
  let payload;
  if (body != null) { h.set('content-type', 'application/json'); payload = JSON.stringify(body); }
  return new Request('https://api.test' + path, { method, headers: h, body: payload });
}
async function read(res) {
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data };
}
function user(db, { id, name, status, role, token }) {
  const now = Date.now();
  db.prepare('INSERT INTO users (id, name, picture, status, role, note, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, name, '', status, role, '', now, now);
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, id, now + 864e5);
}

test('sanitizeWork 會擋超過上限的稿', () => {
  const huge = { outline: { text: '甲'.repeat(WORK_LIMITS.outline + 1) } };
  const clipped = sanitizeWork(huge);
  assert.ok(!clipped.error);
  assert.equal(clipped.packed.outline.text.length, WORK_LIMITS.outline);
  const tooBig = { stages: { raw: Array.from({ length: 12 }, () => '甲'.repeat(40000)) } };
  const bad = sanitizeWork(tooBig);
  assert.match(bad.error, /超過大小上限/);
});

test('公開協作可寫入綱要與逐字稿，GET 看得到，後寫覆蓋先寫，私密與未核准不可寫', async () => {
  const db = fresh();
  const env = envOf(db);
  user(db, { id: 'ownerownerownerowner', name: '建立者', status: 'approved', role: 'user', token: 'owner-token' });
  user(db, { id: 'peerpeerpeerpeerpeer', name: '同伴', status: 'approved', role: 'user', token: 'peer-token' });
  user(db, { id: 'pendpendpendpendpend', name: '待核准', status: 'pending', role: 'user', token: 'pend-token' });
  user(db, { id: 'adminadminadminadmin', name: '管理者', status: 'approved', role: 'admin', token: 'admin-token' });

  const created = await read(await handle(req('/meetings', {
    method: 'POST', token: 'owner-token',
    body: { title: '第二篇', date: '2026-11-27', public: true },
  }), env));
  assert.equal(created.status, 201);
  const id = created.data.id;
  assert.equal(created.data.work, undefined);

  const empty = await read(await handle(req('/meetings/' + id, { token: 'peer-token' }), env));
  assert.equal(empty.status, 200);
  assert.equal(empty.data.work.rev, 0);
  assert.equal(empty.data.work.outline, null);

  const deniedPend = await read(await handle(req('/meetings/' + id + '/work', {
    method: 'PATCH', token: 'pend-token', body: { work: { outline: { text: '不行' } } },
  }), env));
  assert.equal(deniedPend.status, 403);

  const first = await read(await handle(req('/meetings/' + id + '/work', {
    method: 'PATCH', token: 'owner-token',
    body: { work: { outline: { text: '第一版綱要', lang: 'zh', withVerses: true }, stages: { para: ['講者說了第一句。'] } } },
  }), env));
  assert.equal(first.status, 200);
  assert.equal(first.data.work.rev, 1);
  assert.equal(first.data.work.outline.text, '第一版綱要');
  assert.deepEqual(first.data.work.stages.para, ['講者說了第一句。']);
  const t1 = first.data.work.updatedAt;

  const second = await read(await handle(req('/meetings/' + id + '/work', {
    method: 'PATCH', token: 'peer-token',
    body: { work: { outline: { text: '同伴改的綱要', lang: 'zh' }, stages: { para: ['同伴補的逐字稿'] } }, workRev: 1 },
  }), env));
  assert.equal(second.status, 200);
  assert.equal(second.data.work.rev, 2);
  assert.ok(second.data.work.updatedAt >= t1);
  assert.equal(second.data.work.outline.text, '同伴改的綱要');

  const got = await read(await handle(req('/meetings/' + id, { token: 'admin-token' }), env));
  assert.equal(got.data.work.rev, 2);
  assert.equal(got.data.work.outline.text, '同伴改的綱要');

  const list = await read(await handle(req('/meetings/public', { token: 'peer-token' }), env));
  assert.equal(list.data.meetings[0].work, undefined, '列表不可下發完整工作稿');
  assert.equal(list.data.meetings[0].workSteps.outline, true);
  assert.equal(list.data.meetings[0].workSteps.transcript, true);
  assert.equal(list.data.meetings[0].workSteps.merge, false);
  assert.ok(!JSON.stringify(list.data.meetings[0]).includes('同伴改的綱要'), '列表不可含綱要正文');

  const closed = await read(await handle(req('/meetings/' + id, {
    method: 'PATCH', token: 'owner-token', body: { public: false },
  }), env));
  assert.equal(closed.data.public, false);
  // 1.19.0：私密聚會的綱要與逐字稿也存後端（以前回 403）。建立者與管理者讀寫得到，其他人讀寫都不行；改回私密時原有的稿不刪
  const kept = await read(await handle(req('/meetings/' + id + '/work', { token: 'owner-token' }), env));
  assert.equal(kept.status, 200);
  assert.equal(kept.data.work.outline.text, '同伴改的綱要', '改回私密不會把後端的稿刪掉');
  const saved = await read(await handle(req('/meetings/' + id + '/work', {
    method: 'PATCH', token: 'owner-token', body: { work: { outline: { text: '私密聚會的綱要' } } },
  }), env));
  assert.equal(saved.status, 200);
  assert.equal(saved.data.work.outline.text, '私密聚會的綱要');
  for (const [method, body] of [['GET', undefined], ['POST', { work: { outline: { text: '別人想改' } } }]]) {
    const r = await read(await handle(req('/meetings/' + id + '/work', { method, token: 'peer-token', body }), env));
    assert.equal(r.status, 403, `其他使用者不能${method === 'GET' ? '讀' : '寫'}私密聚會的稿`);
  }
  assert.equal((await read(await handle(req('/meetings/' + id, { token: 'peer-token' }), env))).status, 403);
  const again = await read(await handle(req('/meetings/' + id + '/work', { token: 'owner-token' }), env));
  assert.equal(again.data.work.outline.text, '私密聚會的綱要', '別人那一次沒有寫進去');
  const mine = await read(await handle(req('/meetings', { token: 'owner-token' }), env));
  assert.equal(mine.data.meetings.find(m => m.id === id).workSteps.outline, true, '我的聚會清單帶得到私密聚會的進度（背景同步靠它判斷要不要傳）');
  const pub = await read(await handle(req('/meetings/public', { token: 'peer-token' }), env));
  assert.ok(!pub.data.meetings.some(m => m.id === id), '私密聚會不出現在公開協作清單');
});

test('POST /work 與 PATCH 相同可寫入；POST 更新聚會亦可', async () => {
  const db = fresh();
  const env = envOf(db);
  user(db, { id: 'ownerownerownerowner', name: '建立者', status: 'approved', role: 'user', token: 'owner-token' });
  const created = await read(await handle(req('/meetings', {
    method: 'POST', token: 'owner-token',
    body: { title: '測試同步', date: '2026-11-29', public: true },
  }), env));
  assert.equal(created.status, 201);
  const id = created.data.id;
  const posted = await read(await handle(req('/meetings/' + id + '/work', {
    method: 'POST', token: 'owner-token',
    body: { work: { outline: { text: 'POST 寫入的綱要', lang: 'zh' }, stages: { para: ['這是測試用逐字稿。'] } } },
  }), env));
  assert.equal(posted.status, 200);
  assert.equal(posted.data.work.rev, 1);
  assert.equal(posted.data.work.outline.text, 'POST 寫入的綱要');
  assert.deepEqual(posted.data.work.stages.para, ['這是測試用逐字稿。']);
  const got = await read(await handle(req('/meetings/' + id + '/work', { token: 'owner-token' }), env));
  assert.equal(got.status, 200);
  assert.equal(got.data.work.outline.text, 'POST 寫入的綱要');
  const meta = await read(await handle(req('/meetings/' + id, {
    method: 'POST', token: 'owner-token', body: { title: '測試同步（已更名）' },
  }), env));
  assert.equal(meta.status, 200);
  assert.equal(meta.data.title, '測試同步（已更名）');
});

test('前台改用 POST 寫入工作稿與聚會，避免 PATCH 被 CORS 預檢擋住', () => {
  const root = new URL('../../js/', import.meta.url);
  const work = readFileSync(new URL('./collab-work.js', root), 'utf8');
  const collab = readFileSync(new URL('./collab.js', root), 'utf8');
  assert.match(work, /method: 'POST'/);
  assert.equal(/\/work', \{ method: 'PATCH'/.test(work), false);
  assert.equal((collab.match(/method: 'POST', body/g) || []).length >= 3, true);
  assert.equal(/method: 'PATCH', body/.test(collab), false);
});

test('summarizeWorkFlags 只依內容判斷步驟，空稿全是 false', () => {
  assert.deepEqual(summarizeWorkFlags(null), {
    outline: false, transcript: false, merge: false, analyze: false, minutes: false, rev: 0, updatedAt: 0,
  });
  const flags = summarizeWorkFlags({
    outline: { text: '  綱要  ' },
    stages: { raw: [''], para: ['第一句。'] },
    merge: { result: { alignment: [1] } },
    analysis: { tags: { 0: 'key' } },
    minutes: '',
    rev: 3,
    updatedAt: 99,
  });
  assert.equal(flags.outline, true);
  assert.equal(flags.transcript, true);
  assert.equal(flags.merge, true);
  assert.equal(flags.analyze, true);
  assert.equal(flags.minutes, false);
  assert.equal(flags.rev, 3);
});

test('公開協作列表附帶步驟進度，沒有工作稿時全是未完成', async () => {
  const db = fresh();
  const env = envOf(db);
  user(db, { id: 'ownerownerownerowner', name: '建立者', status: 'approved', role: 'user', token: 'owner-token' });
  const created = await read(await handle(req('/meetings', {
    method: 'POST', token: 'owner-token',
    body: { title: '第五篇', date: '2026-11-27', public: true },
  }), env));
  const id = created.data.id;
  const empty = await read(await handle(req('/meetings/public', { token: 'owner-token' }), env));
  const row = empty.data.meetings.find(m => m.id === id);
  assert.ok(row);
  assert.equal(row.work, undefined);
  assert.deepEqual(row.workSteps, { outline: false, transcript: false, merge: false, analyze: false, minutes: false, rev: 0, updatedAt: 0 });
  const saved = await read(await handle(req('/meetings/' + id + '/work', {
    method: 'POST', token: 'owner-token',
    body: { work: { outline: { text: '第五篇綱要正文不應出現在列表', lang: 'zh' } } },
  }), env));
  assert.equal(saved.status, 200);
  const listed = await read(await handle(req('/meetings/public', { token: 'owner-token' }), env));
  const after = listed.data.meetings.find(m => m.id === id);
  assert.equal(after.workSteps.outline, true);
  assert.equal(after.workSteps.transcript, false);
  assert.equal(after.work, undefined);
  assert.ok(!JSON.stringify(after).includes('第五篇綱要正文不應出現在列表'));
});


test('POST /work mode=auto：雲端較新時 409 不覆蓋；未帶 mode 仍 last-write-wins', async () => {
  const db = fresh();
  const env = envOf(db);
  user(db, { id: 'ownerownerownerowner', name: '建立者', status: 'approved', role: 'user', token: 'owner-token' });
  const created = await read(await handle(req('/meetings', {
    method: 'POST', token: 'owner-token',
    body: { title: '自動同步衝突', date: '2026-11-29', public: true },
  }), env));
  const id = created.data.id;
  const first = await read(await handle(req('/meetings/' + id + '/work', {
    method: 'POST', token: 'owner-token',
    body: { work: { outline: { text: '雲端已有的綱要', lang: 'zh' } } },
  }), env));
  assert.equal(first.status, 200);
  assert.equal(first.data.work.rev, 1);

  const blocked = await read(await handle(req('/meetings/' + id + '/work', {
    method: 'POST', token: 'owner-token',
    body: { mode: 'auto', workRev: 0, work: { outline: { text: '本機想覆蓋的綱要', lang: 'zh' } } },
  }), env));
  assert.equal(blocked.status, 409);
  assert.equal(blocked.data.error.code, 'work_conflict');
  assert.equal(blocked.data.work.outline.text, '雲端已有的綱要');

  const still = await read(await handle(req('/meetings/' + id + '/work', { token: 'owner-token' }), env));
  assert.equal(still.data.work.outline.text, '雲端已有的綱要');
  assert.equal(still.data.work.rev, 1);

  const lww = await read(await handle(req('/meetings/' + id + '/work', {
    method: 'POST', token: 'owner-token',
    body: { workRev: 0, work: { outline: { text: '手動覆蓋的綱要', lang: 'zh' } } },
  }), env));
  assert.equal(lww.status, 200);
  assert.equal(lww.data.work.outline.text, '手動覆蓋的綱要');
  assert.equal(lww.data.work.rev, 2);

  const okAuto = await read(await handle(req('/meetings/' + id + '/work', {
    method: 'POST', token: 'owner-token',
    body: { mode: 'auto', workRev: 2, work: { outline: { text: '以目前 rev 為基準的更新', lang: 'zh' } } },
  }), env));
  assert.equal(okAuto.status, 200);
  assert.equal(okAuto.data.work.outline.text, '以目前 rev 為基準的更新');
  assert.equal(okAuto.data.work.rev, 3);
});

test('1.20.0：存稿時可以順便帶錄音的時間區段（source），讀回來拿得到；一般存稿不會把它弄丟；mode=auto 版本舊了回 409 並附上後端那一份', async () => {
  const db = fresh();
  const env = envOf(db);
  user(db, { id: 'ownerownerownerowner', name: '建立者', status: 'approved', role: 'user', token: 'owner-token' });
  const made = await read(await handle(req('/meetings', { method: 'POST', token: 'owner-token', body: { title: '主日', type: 'message' } }), env));
  const id = made.data.id;
  const source = { fileId: 'abcdef0123456789', duration: 420, chunks: [{ i: 0, start: 0, dur: 210 }, { i: 1, start: 208, dur: 212, overlap: 2 }] };
  const first = await read(await handle(req('/meetings/' + id + '/work', { method: 'POST', token: 'owner-token', body: { work: { outline: { text: '壹' } }, workRev: 0, mode: 'auto', source } }), env));
  assert.equal(first.status, 200);
  assert.deepEqual(first.data.work.source, source);
  // 第二次存稿沒帶 source：原有的還在
  const second = await read(await handle(req('/meetings/' + id + '/work', { method: 'POST', token: 'owner-token', body: { work: { outline: { text: '貳' } }, workRev: 1, mode: 'auto' } }), env));
  assert.equal(second.status, 200);
  assert.equal(second.data.work.rev, 2);
  assert.deepEqual(second.data.work.source, source);
  // 亂七八糟的 source 不影響存稿
  const junk = await read(await handle(req('/meetings/' + id + '/work', { method: 'POST', token: 'owner-token', body: { work: { outline: { text: '參' } }, workRev: 2, mode: 'auto', source: { chunks: [{ i: 'x' }] } } }), env));
  assert.equal(junk.status, 200);
  assert.deepEqual(junk.data.work.source, source);
  // 版本舊了：409，附上後端那一份（前台拿它來逐段合併）
  const stale = await read(await handle(req('/meetings/' + id + '/work', { method: 'POST', token: 'owner-token', body: { work: { outline: { text: '舊裝置的稿' } }, workRev: 1, mode: 'auto' } }), env));
  assert.equal(stale.status, 409);
  assert.equal(stale.data.work.outline.text, '參');
  assert.equal(stale.data.work.rev, 3);
  const got = await read(await handle(req('/meetings/' + id + '/work', { token: 'owner-token' }), env));
  assert.equal(got.data.work.outline.text, '參');
  assert.deepEqual(got.data.work.source, source);
});
