import { readAppSource, readAdminSource } from './helpers/app-source.mjs';
// 0.31.0／1.26.0：會議記錄範本
import { FRONT, API } from './_version.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { execSync } from 'node:child_process';
import { handle, VERSION } from '../src/index.js';
import { resetSeedFlag, TEMPLATE_LIMITS, sanitizeTemplate } from '../src/templates.js';
import { P } from '../../js/prompts.js';
import { minutesTemplatePrompt, templateFor } from '../../js/template-prompt.js';
import { OFFICIAL_SEEDS, GENERIC_TEMPLATE_ID, GENERIC_TEMPLATE_NAME } from '../../js/template-seed.js';

const root = new URL('../../', import.meta.url);
const read = f => f === 'js/app.js' ? readAppSource() : f === 'js/admin.js' ? readAdminSource() : readFileSync(new URL(f, root), 'utf8');
const schema = read('worker/schema.sql');
const migration = read('worker/migrations/0009_minute_templates.sql');
const fixtures = JSON.parse(read('worker/test/fixtures/minutes-prompt-0.30.36.json'));
const SEED = OFFICIAL_SEEDS[0];
const MASTER_KEY = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');

/* ---------- 提示：通用交通會議與 0.30.36 一字不差 ---------- */
test('通用交通會議：P.minutes 與 0.30.36 的提示逐字相同（沒有第二個參數、null、templateFor 回 null 三種都一樣）', () => {
  assert.equal(fixtures.length, 3);
  for (const { info, prompt } of fixtures) {
    assert.equal(P.minutes(info), prompt);
    assert.equal(P.minutes(info, null), prompt);
    assert.equal(P.minutes(info, undefined), prompt);
    assert.equal(P.minutes(info, templateFor({ meeting: { templateId: GENERIC_TEMPLATE_ID } })), prompt);
    assert.equal(P.minutes(info, templateFor({})), prompt);
  }
});

test('templateFor：只有 templateId 與存下的範本內容對得上才套用', () => {
  const snap = { id: SEED.id, rev: 1, name: SEED.name, body: SEED.body };
  assert.equal(templateFor({ meeting: { templateId: SEED.id, templateSnap: snap } }), snap);
  assert.equal(templateFor({ meeting: { templateId: SEED.id } }), null);
  assert.equal(templateFor({ meeting: { templateId: 'tpl-other', templateSnap: snap } }), null);
  assert.equal(templateFor({ meeting: { templateId: '', templateSnap: snap } }), null);
  assert.equal(GENERIC_TEMPLATE_NAME, '通用交通會議');
});

test('官方種子範本：名稱是「台灣福音工作照顧者交通」，套用後提示帶入範本的規則、詞彙、常見議題與附錄', () => {
  assert.equal(SEED.name, '台灣福音工作照顧者交通');
  const info = fixtures[2].info;
  const out = P.minutes(info, SEED);
  assert.notEqual(out, fixtures[2].prompt);
  assert.match(out, /套用「台灣福音工作照顧者交通」的記錄範本/);
  assert.match(out, /第一行：## 2026\/11\/30（一）青少年組交通記要/);
  assert.match(out, /記錄：陳弟兄/);
  assert.match(out, /時間：（從逐字稿判斷）/);
  assert.match(out, /訓練中心、壯年班、感恩節特會豫備/);
  assert.match(out, /生養教建（非生養教健）/);
  assert.match(out, /○○弟兄交通：/);
  assert.match(out, /個人健康、休養、請假與私事，照會議所說的記/);
  for (const a of ['待辦事項總表', '重要日程', '下次會議', '數字摘要']) assert.match(out, new RegExp('## ' + a));
  assert.match(out, /本文之後依序加上4個附錄/);
  assert.match(out, /最後一行：記錄整理：AI 依錄音逐字稿整理，請記錄弟兄核對後發佈。$/);
  assert.doesNotMatch(out, /預定議程】/);
  assert.doesNotMatch(out, /台島/);
});

test('範本提示：有議程就照議程；名單、學到的規則、補充規則與自訂附錄都會帶入；沒有的就不出現', () => {
  const info = fixtures[1].info;
  const tpl = { name: '長老交通', body: { header: [{ key: 'date', label: '日期' }, { key: 'place', label: '會所' }], standingSections: ['財務'], roster: [{ name: '王弟兄', unit: '一會所', role: '主席' }, '李弟兄'], learnedRules: [{ text: '主席一律寫在第一行之後' }], extraRules: '金額一律寫新臺幣', appendices: ['待辦事項總表', '奉獻統計'], footer: '' } };
  const out = minutesTemplatePrompt(info, tpl);
  assert.match(out, /照議程的大點、中點標題與順序當架構/);
  assert.doesNotMatch(out, /常見的議題有/);
  assert.match(out, /會所：中調、信基大樓五樓/);
  assert.doesNotMatch(out, /^主席：/m);
  assert.match(out, /王弟兄｜一會所｜主席；李弟兄/);
  assert.match(out, /主席一律寫在第一行之後/);
  assert.match(out, /金額一律寫新臺幣/);
  assert.match(out, /## 奉獻統計\n依逐字稿內容整理/);
  assert.doesNotMatch(out, /最後一行/);
  assert.match(out, /【預定議程】[^]*壹 訓練中心/);
  assert.doesNotMatch(out, /○○弟兄交通/);   // 沒開 longFellowship
  const bare = minutesTemplatePrompt({ title: 'X記要', date: '（從逐字稿判斷）' }, { name: '', body: { appendices: [] } });
  assert.match(bare, /套用「交通會議」的記錄範本/);
  assert.doesNotMatch(bare, /附錄/);
  assert.match(bare, /出席：（列出逐字稿中的發言者/);
});

test('範本內容沒有十字架符號', () => {
  for (const f of ['js/template-seed.js', 'js/template-prompt.js', 'js/template-ui.js', 'worker/src/templates.js', 'worker/migrations/0009_minute_templates.sql']) {
    assert.doesNotMatch(read(f), /[\u271D\u271E\u271F\u2020\u2626\u{1F547}]/u, f);
  }
  assert.doesNotMatch(P.minutes(fixtures[0].info, SEED), /[\u271D\u271E\u271F\u2020\u2626]/);
});

/* ---------- migration：只新增表 ---------- */
test('migration 0009 只建立新表與索引，不動既有的表；可以在舊資料庫上重複執行', () => {
  const stmts = migration.split('\n').filter(l => !l.trim().startsWith('--')).join('\n').split(';').map(s => s.trim()).filter(Boolean);
  assert.ok(stmts.length >= 4);
  for (const s of stmts) assert.match(s, /^CREATE (TABLE|INDEX) IF NOT EXISTS (minute_templates|minute_template_revs|idx_mt_\w+)/, s);
  assert.doesNotMatch(migration, /\b(ALTER|DROP|DELETE|UPDATE|INSERT|REPLACE)\b/i);
  // 舊版（main 8f26098）的 schema 加上 migration，跑兩次都沒問題
  let old;
  try { old = execSync('git show 8f26098:worker/schema.sql', { cwd: new URL('.', root).pathname, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { old = schema.slice(0, schema.indexOf('CREATE TABLE IF NOT EXISTS minute_templates')); }
  const db = new DatabaseSync(':memory:');
  db.exec(old);
  db.prepare("INSERT INTO users (id, name, status, role, created_at) VALUES ('u1', '舊使用者', 'approved', 'user', 1)").run();
  const before = db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' ORDER BY name").all();
  db.exec(migration); db.exec(migration);
  const after = db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' ORDER BY name").all();
  assert.deepEqual(after.filter(t => !t.name.startsWith('minute_')), before);
  assert.deepEqual(after.filter(t => t.name.startsWith('minute_')).map(t => t.name), ['minute_template_revs', 'minute_templates']);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1);
  // schema.sql 與 migration 一致
  assert.ok(schema.includes('CREATE TABLE IF NOT EXISTS minute_templates ('));
  assert.ok(schema.includes('CREATE TABLE IF NOT EXISTS minute_template_revs ('));
});

/* ---------- API ---------- */
function d1(db) {
  const runWith = (sql, args) => ({
    async first() { return db.prepare(sql).get(...args) || null; },
    async all() { return { results: db.prepare(sql).all(...args) }; },
    async run() { const i = db.prepare(sql).run(...args); return { success: true, meta: { changes: i.changes || 0 } }; },
  });
  return {
    prepare(sql) { return { ...runWith(sql, []), bind: (...a) => runWith(sql, a) }; },
    async batch(stmts) { db.exec('BEGIN'); try { const o = []; for (const s of stmts) o.push(await s.run()); db.exec('COMMIT'); return o; } catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; } },
  };
}
function setup() {
  resetSeedFlag();
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  const env = { DB: d1(db), MASTER_KEY, ALLOWED_ORIGINS: 'https://isaiahovercomer.github.io', GOOGLE_CLIENT_ID: 'g', LINE_CHANNEL_ID: 'l', LIFF_ID: 'liff' };
  const t = Date.now();
  for (const [id, name, status, role] of [['admin', '管理者', 'approved', 'admin'], ['alice', '甲弟兄', 'approved', 'user'], ['bob', '乙弟兄', 'approved', 'user'], ['pend', '待核准', 'pending', 'user']]) {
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
  return { db, env, call };
}
const ids = r => r.data.templates.map(t => t.id);

test('版本：Worker 1.30.1', () => { assert.equal(VERSION, API); });

test('清單：沒登入 401、未核准 403；核准使用者第一次查就看到官方種子範本，而且只寫入一次', async () => {
  const { db, call } = setup();
  assert.equal((await call('/templates')).status, 401);
  assert.equal((await call('/templates', { as: 'pend' })).status, 403);
  const r = await call('/templates', { as: 'alice' });
  assert.equal(r.status, 200);
  assert.deepEqual(ids(r), [SEED.id]);
  const t = r.data.templates[0];
  assert.equal(t.name, '台灣福音工作照顧者交通');
  assert.equal(t.scope, 'official');
  assert.equal(t.editable, false);
  assert.deepEqual(t.body, SEED.body);
  await call('/templates', { as: 'bob' });
  resetSeedFlag();
  await call('/templates', { as: 'bob' });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM minute_templates').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM minute_template_revs').get().n, 1);
});

test('自己的範本：建立、只有自己看得到、別人不能讀也不能改；一般使用者不能建官方範本、不能改官方範本', async () => {
  const { call } = setup();
  const c = await call('/templates', { method: 'POST', as: 'alice', body: { name: '  同工交通  ', category: '同工', body: { standingSections: ['財務'] } } });
  assert.equal(c.status, 200);
  const id = c.data.template.id;
  assert.match(id, /^tpl-[0-9a-f]{24}$/);
  assert.equal(c.data.template.name, '同工交通');
  assert.equal(c.data.template.scope, 'own');
  assert.equal(c.data.template.mine, true);
  assert.ok(ids(await call('/templates', { as: 'alice' })).includes(id));
  assert.ok(!ids(await call('/templates', { as: 'bob' })).includes(id));
  assert.equal((await call('/templates/' + id, { as: 'bob' })).status, 404);
  assert.equal((await call('/templates/' + id, { method: 'PUT', as: 'bob', body: { name: '改掉' } })).status, 404);
  assert.equal((await call('/templates', { method: 'POST', as: 'alice', body: { name: '假官方', scope: 'official' } })).status, 403);
  assert.equal((await call('/templates/' + SEED.id, { method: 'PUT', as: 'alice', body: { name: '改官方' } })).status, 403);
  assert.equal((await call('/templates/' + SEED.id + '/share', { method: 'POST', as: 'alice' })).status, 403);
  // 管理者看得到別人自己的範本（客服用），也能建官方範本
  assert.equal((await call('/templates/' + id, { as: 'admin' })).status, 200);
  const o = await call('/templates', { method: 'POST', as: 'admin', body: { name: '長老交通', scope: 'official' } });
  assert.equal(o.data.template.scope, 'official');
  assert.ok(ids(await call('/templates', { as: 'bob' })).includes(o.data.template.id));
});

test('共用：申請後要管理者核准別人才看得到；退回就回到自己的；建立者再修改要重新核准', async () => {
  const { call, db } = setup();
  const id = (await call('/templates', { method: 'POST', as: 'alice', body: { name: '照顧者交通（北區）' } })).data.template.id;
  assert.equal((await call(`/templates/${id}/share`, { method: 'POST', as: 'bob' })).status, 404);
  const s = await call(`/templates/${id}/share`, { method: 'POST', as: 'alice', body: { note: '北區都用這個' } });
  assert.equal(s.data.template.scope, 'shared');
  assert.equal(s.data.template.shareStatus, 'pending');
  assert.ok(!ids(await call('/templates', { as: 'bob' })).includes(id));
  assert.equal((await call('/admin/templates', { as: 'alice' })).status, 403);
  assert.equal((await call(`/admin/templates/${id}/review`, { method: 'POST', as: 'alice', body: { approve: true } })).status, 403);
  const pend = await call('/admin/templates', { as: 'admin' });
  assert.deepEqual(ids(pend), [id]);
  assert.equal(pend.data.templates[0].shareNote, '北區都用這個');
  assert.equal(pend.data.templates[0].owner.name, '甲弟兄');
  // 退回
  const rej = await call(`/admin/templates/${id}/review`, { method: 'POST', as: 'admin', body: { approve: false, note: '請補議題' } });
  assert.equal(rej.data.template.scope, 'own');
  assert.equal(rej.data.template.shareStatus, 'rejected');
  assert.equal(rej.data.template.shareNote, '請補議題');
  assert.equal((await call(`/admin/templates/${id}/review`, { method: 'POST', as: 'admin', body: { approve: true } })).status, 400);
  // 再申請、核准
  await call(`/templates/${id}/share`, { method: 'POST', as: 'alice' });
  const ok = await call(`/admin/templates/${id}/review`, { method: 'POST', as: 'admin', body: { approve: true } });
  assert.equal(ok.data.template.shareStatus, 'approved');
  const bobList = await call('/templates', { as: 'bob' });
  assert.ok(ids(bobList).includes(id));
  const forBob = bobList.data.templates.find(t => t.id === id);
  assert.equal(forBob.mine, false);
  assert.equal(forBob.editable, false);
  assert.equal((await call('/templates/' + id, { method: 'PUT', as: 'bob', body: { name: '別人改' } })).status, 403);
  // 建立者修改：版本加一、留歷史、重新等待核准
  const ed = await call('/templates/' + id, { method: 'PUT', as: 'alice', body: { name: '照顧者交通（北區）新版', body: { extraRules: '加一條' }, rev: 1 } });
  assert.equal(ed.status, 200);
  assert.equal(ed.data.template.rev, 2);
  assert.equal(ed.data.template.shareStatus, 'pending');
  assert.ok(!ids(await call('/templates', { as: 'bob' })).includes(id));
  assert.equal((await call('/templates/' + id, { method: 'PUT', as: 'alice', body: { name: '舊版本號', rev: 1 } })).status, 409);
  assert.deepEqual(db.prepare('SELECT rev, name FROM minute_template_revs WHERE template_id = ? ORDER BY rev').all(id).map(r => [r.rev, r.name]), [[1, '照顧者交通（北區）'], [2, '照顧者交通（北區）新版']]);
  // 管理者修改共用範本不用重新核准
  await call(`/admin/templates/${id}/review`, { method: 'POST', as: 'admin', body: { approve: true } });
  const ad = await call('/templates/' + id, { method: 'PUT', as: 'admin', body: { description: '管理者補說明' } });
  assert.equal(ad.data.template.shareStatus, 'approved');
  // 取消共用、封存
  await call(`/templates/${id}/unshare`, { method: 'POST', as: 'alice' });
  assert.ok(!ids(await call('/templates', { as: 'bob' })).includes(id));
  assert.equal((await call(`/templates/${id}/archive`, { method: 'POST', as: 'alice' })).status, 200);
  assert.ok(!ids(await call('/templates', { as: 'alice' })).includes(id));
});

test('管理者自己申請共用直接核准；檢查名稱與大小上限', async () => {
  const { call } = setup();
  const id = (await call('/templates', { method: 'POST', as: 'admin', body: { name: '管理者的範本' } })).data.template.id;
  const s = await call(`/templates/${id}/share`, { method: 'POST', as: 'admin' });
  assert.equal(s.data.template.shareStatus, 'approved');
  assert.equal((await call('/templates', { method: 'POST', as: 'alice', body: { name: '   ' } })).status, 400);
  assert.equal((await call('/templates', { method: 'POST', as: 'alice', body: { name: '甲'.repeat(TEMPLATE_LIMITS.name + 1) } })).status, 400);
  assert.equal((await call('/templates', { method: 'POST', as: 'alice', body: { name: '太大', body: { extraRules: '甲'.repeat(TEMPLATE_LIMITS.body) } } })).status, 400);
  assert.equal((await call('/templates', { method: 'POST', as: 'alice', body: { name: '陣列', body: [1] } })).status, 400);
  assert.equal(sanitizeTemplate({ name: 'a', body: {} }).fields.body_json, '{}');
  assert.equal((await call('/templates/not-an-id', { as: 'alice' })).status, 404);
});

/* ---------- 前台 ---------- */
test('前台：sw.js 快取新模組；首頁與第 5 步都有範本選單；匯出檔名規則不變', () => {
  const sw = read('sw.js');
  for (const f of ['js/template-seed.js', 'js/template-prompt.js', 'js/template-ui.js']) assert.ok(sw.includes(`'${f}'`), f);
  const app = read('js/app.js');
  assert.match(app, /tplField\.hidden = type\.value !== 'meeting'/);
  assert.match(app, /tplRow\(\),\n\s+h\('div\.mtgrid'/);
  assert.match(read('js/audio.js'), /P\.minutes\(meetingInfo\(p\), templateFor\(p\), examples\)/);
  assert.match(read('js/filenames.js'), /stem = \(title \|\| ''\) \+ '會議記錄'/);
  assert.match(read('js/admin.js'), /templatesCard\(\)/);
});
