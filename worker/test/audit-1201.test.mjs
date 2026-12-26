import { readAppSource, readAdminSource } from './helpers/app-source.mjs';
// 1.27.0／0.35.0：全站檢查（2026-12-01）找到的後端問題
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { handle } from '../src/index.js';
import { resetSeedFlag } from '../src/templates.js';

const root = new URL('../../', import.meta.url);
const read = f => f === 'js/app.js' ? readAppSource() : f === 'js/admin.js' ? readAdminSource() : readFileSync(new URL(f, root), 'utf8');
const schema = read('worker/schema.sql');
const MASTER_KEY = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');

function d1(db, hooks) {
  const runWith = (sql, args) => ({
    async first() { await hooks.before(sql); return db.prepare(sql).get(...args) || null; },
    async all() { await hooks.before(sql); return { results: db.prepare(sql).all(...args) }; },
    async run() { await hooks.before(sql); const i = db.prepare(sql).run(...args); return { success: true, meta: { changes: i.changes || 0 } }; },
    runSync() { const i = db.prepare(sql).run(...args); return { success: true, meta: { changes: i.changes || 0 } }; },
  });
  return {
    prepare(sql) { return { ...runWith(sql, []), bind: (...a) => runWith(sql, a) }; },
    // D1 的 batch 是一個交易、中間不會插進別的請求：這裏同步執行，不讓出控制權
    async batch(stmts) { db.exec('BEGIN'); try { const o = []; for (const s of stmts) o.push(s.runSync()); db.exec('COMMIT'); return o; } catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; } },
  };
}
function setup() {
  resetSeedFlag();
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  const hooks = { before: async () => {} };
  const env = { DB: d1(db, hooks), MASTER_KEY, ALLOWED_ORIGINS: 'https://isaiahovercomer.github.io', GOOGLE_CLIENT_ID: 'g', LINE_CHANNEL_ID: 'l', LIFF_ID: 'liff' };
  const t = Date.now();
  for (const [id, name, status, role] of [['admin', '管理者', 'approved', 'admin'], ['alice', '甲弟兄', 'approved', 'user'], ['bob', '乙弟兄', 'approved', 'user']]) {
    db.prepare('INSERT INTO users (id, name, picture, status, role, note, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, name, '', status, role, '', t, t);
    db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(id + '-token', id, t + 864e5);
  }
  const call = async (path, { method = 'GET', as, body } = {}) => {
    const h = new Headers();
    if (as) h.set('authorization', 'Bearer ' + as + '-token');
    if (body != null) h.set('content-type', 'application/json');
    const res = await handle(new Request('https://api.test' + path, { method, headers: h, body: body == null ? undefined : JSON.stringify(body) }), env);
    const text = await res.text();
    let data = null; try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data };
  };
  return { db, env, call, hooks };
}
const newTemplate = async (call, as = 'alice', name = '北區交通') => (await call('/templates', { method: 'POST', as, body: { name, category: '交通會議', body: { schema: 1, standingSections: ['報告'] } } })).data.template;

test('範本：兩個人同時用同一版存，只有一個成功，另一個 409；版本紀錄不被蓋掉', async () => {
  const { db, call } = setup();
  const t = await newTemplate(call);
  const [a, b] = await Promise.all([
    call('/templates/' + t.id, { method: 'PUT', as: 'alice', body: { rev: t.rev, name: '甲改的' } }),
    call('/templates/' + t.id, { method: 'PUT', as: 'admin', body: { rev: t.rev, name: '管理者改的' } }),
  ]);
  const st = [a.status, b.status].sort();
  assert.deepEqual(st, [200, 409]);
  const winner = a.status === 200 ? '甲改的' : '管理者改的';
  const row = db.prepare('SELECT name, rev FROM minute_templates WHERE id = ?').get(t.id);
  assert.equal(row.name, winner);
  assert.equal(row.rev, t.rev + 1);
  const revs = db.prepare('SELECT rev, name FROM minute_template_revs WHERE template_id = ? ORDER BY rev').all(t.id);
  assert.equal(revs.filter(r => r.rev === t.rev + 1).length, 1);
  assert.equal(revs.find(r => r.rev === t.rev + 1).name, winner);
});

test('共用審核：管理者看的是第 N 版，建立者又改成 N+1 版時核准回 409；帶對的版本才核准', async () => {
  const { call } = setup();
  const t = await newTemplate(call);
  await call(`/templates/${t.id}/share`, { method: 'POST', as: 'alice', body: {} });
  const seen = (await call('/admin/templates', { as: 'admin' })).data.templates.find(x => x.id === t.id);
  await call('/templates/' + t.id, { method: 'PUT', as: 'alice', body: { rev: seen.rev, name: '偷改' } });
  const r = await call(`/admin/templates/${t.id}/review`, { method: 'POST', as: 'admin', body: { approve: true, rev: seen.rev } });
  assert.equal(r.status, 409);
  const fresh = (await call('/admin/templates', { as: 'admin' })).data.templates.find(x => x.id === t.id);
  const ok = await call(`/admin/templates/${t.id}/review`, { method: 'POST', as: 'admin', body: { approve: true, rev: fresh.rev } });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.template.shareStatus || ok.data.template.share_status, 'approved');
});

test('版本紀錄清單只給建立者與管理者（共用範本的其他人看不到舊名稱與備註）', async () => {
  const { call } = setup();
  const t = await newTemplate(call, 'alice', '私人名稱');
  await call(`/templates/${t.id}/share`, { method: 'POST', as: 'alice', body: {} });
  const rv = (await call('/admin/templates', { as: 'admin' })).data.templates.find(x => x.id === t.id).rev;
  await call(`/admin/templates/${t.id}/review`, { method: 'POST', as: 'admin', body: { approve: true, rev: rv } });
  assert.equal((await call(`/templates/${t.id}/revs`, { as: 'bob' })).status, 403);
  assert.equal((await call(`/templates/${t.id}/revs`, { as: 'alice' })).status, 200);
  assert.equal((await call(`/templates/${t.id}/revs`, { as: 'admin' })).status, 200);
});

test('定稿範例：會議編號太長或格式怪異會被擋', async () => {
  const { call } = setup();
  const t = await newTemplate(call);
  const bad = await call(`/templates/${t.id}/examples`, { method: 'POST', as: 'alice', body: { text: '定稿', meetingId: 'x'.repeat(500) } });
  assert.equal(bad.status, 400);
  const ok = await call(`/templates/${t.id}/examples`, { method: 'POST', as: 'alice', body: { text: '定稿', meetingId: 'abc123def456' } });
  assert.equal(ok.status, 200);
});

test('協作者改筆記時，建立者剛改成私密：協作者那次存檔不會把「公開」寫回去', async () => {
  const { db, call, hooks } = setup();
  const m = (await call('/meetings', { method: 'POST', as: 'alice', body: { title: '公開協作', public: true } })).data;
  assert.ok(m.id);
  let flipped = false;
  hooks.before = async sql => {
    // 協作者讀完那一列、還沒寫入前，建立者改成私密
    if (!flipped && /^UPDATE meetings SET/.test(sql)) { flipped = true; db.prepare('UPDATE meetings SET is_public = 0 WHERE id = ?').run(m.id); }
  };
  const r = await call('/meetings/' + m.id, { method: 'POST', as: 'bob', body: { note: '協作者的筆記' } });
  assert.ok(flipped);
  assert.ok(r.status === 200 || r.status === 403, String(r.status));
  const row = db.prepare('SELECT is_public, note FROM meetings WHERE id = ?').get(m.id);
  assert.equal(row.is_public, 0);
});

test('自動上傳：檢查版本後、寫入前別人剛存了一次，回 409，不蓋掉', async () => {
  const { db, call, hooks } = setup();
  const m = (await call('/meetings', { method: 'POST', as: 'alice', body: { title: '私密' } })).data;
  const first = await call(`/meetings/${m.id}/work`, { method: 'POST', as: 'alice', body: { work: { minutes: '第一版' }, workRev: 0 } });
  assert.equal(first.status, 200);
  let sneaked = false;
  hooks.before = async sql => {
    if (!sneaked && /^SELECT rev, updated_at FROM meeting_work/.test(sql)) {
      sneaked = true;
      db.prepare("UPDATE meeting_work SET minutes = '另一台的修改', rev = rev + 1, updated_at = updated_at + 1 WHERE meeting_id = ?").run(m.id);
    }
  };
  const r = await call(`/meetings/${m.id}/work`, { method: 'POST', as: 'alice', body: { work: { minutes: '舊的那份' }, workRev: 1, mode: 'auto' } });
  assert.ok(sneaked);
  assert.equal(r.status, 409);
  assert.equal(db.prepare('SELECT minutes FROM meeting_work WHERE meeting_id = ?').get(m.id).minutes, '另一台的修改');
});

test('發言者對應：每段各自的鍵可以存到 2000 筆（以前 200 筆後面的會悄悄不見）', async () => {
  const { call } = setup();
  const m = (await call('/meetings', { method: 'POST', as: 'alice', body: { title: '長會議' } })).data;
  const speakers = {};
  for (let i = 0; i < 600; i++) speakers[`${i}#spk_1`] = '王弟兄';
  const r = await call(`/meetings/${m.id}/work`, { method: 'POST', as: 'alice', body: { work: { minutes: 'x', speakers }, workRev: 0 } });
  assert.equal(r.status, 200);
  const got = r.data.work.speakers || (r.data.work.extras || {}).speakers || {};
  assert.equal(Object.keys(got).length, 600);
});

test('被改成待核准的管理者，舊的登入不能再用管理功能', async () => {
  const { db, call } = setup();
  assert.equal((await call('/admin/templates', { as: 'admin' })).status, 200);
  db.prepare("UPDATE users SET status = 'pending' WHERE id = 'admin'").run();
  assert.equal((await call('/admin/state', { as: 'admin' })).status, 403);
});

test('合併帳號：範本、範例、後端工作也一起搬', () => {
  const src = read('worker/src/index.js');
  for (const t of ['minute_templates SET owner_id', 'minute_examples SET owner_id', 'jobs SET user_id', 'pipelines SET user_id']) assert.ok(src.includes(t), t);
});
