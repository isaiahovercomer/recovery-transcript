import { readAppSource, readAdminSource } from './helpers/app-source.mjs';
// 0.37.0／1.28.1：Claude temperature、範本不可同名、版本紀錄看完整內容、發佈用字、完整度即時更新、管理頁頁尾、人工記錄
import { FRONT, API } from './_version.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { handle, VERSION, stripClaudeTemperature, dropTemperature } from '../src/index.js';
import { resetSeedFlag, normName } from '../src/templates.js';
import { encrypt, setSetting } from '../src/secrets.js';
import { claudeAcceptsTemperature, claudeRequest, deepseekRequest, groqRequest, openaiRequest } from '../../js/ai-chain.js';
import { P } from '../../js/prompts.js';
import { minutesTemplatePrompt } from '../../js/template-prompt.js';
import { OFFICIAL_SEEDS } from '../../js/template-seed.js';
import { normalizeTemplateDraft, templateRevRows } from '../../js/template-schema.js';
import { manualNotesSection, withManualNotes, exampleSources, readManualNotesFile, cleanManualNotes, MANUAL_NOTES_MAX } from '../../js/manual-notes.js';
import { copyName, copyTemplate } from '../../js/template-copy.js';

const root = new URL('../../', import.meta.url);
const read = f => f === 'js/app.js' ? readAppSource() : f === 'js/admin.js' ? readAdminSource() : readFileSync(new URL(f, root), 'utf8');
const schema = read('worker/schema.sql');
const MASTER_KEY = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');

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
  for (const [id, name, role] of [['admin', '管理者', 'admin'], ['alice', '甲弟兄', 'user'], ['bob', '乙弟兄', 'user']]) {
    db.prepare('INSERT INTO users (id, name, picture, status, role, note, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, name, '', 'approved', role, '', t, t);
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

/* ---------- 版本 ---------- */
test('版本：前台 0.48.7 五處一致、Worker 1.30.1（原為 0.37.0／1.28.1）', () => {
  for (const f of ['version.json', 'js/version.js', 'sw.js', 'index.html', 'page.html']) assert.ok(read(f).includes(FRONT), f);
  assert.equal(VERSION, API);
  for (const f of ['js/template-copy.js', 'js/manual-notes.js']) assert.ok(read('sw.js').includes(f), 'sw 快取有 ' + f);
});

/* ---------- Claude temperature ---------- */
test('claudeAcceptsTemperature：4 代以前（含 instant）送；5 代以後與認不得的名稱不送', () => {
  for (const m of ['claude-3-5-sonnet-20241022', 'claude-3-opus-20240229', 'claude-sonnet-4-5', 'claude-opus-4-1', 'claude-4-sonnet', 'claude-instant-1.2', 'claude-2.1', 'CLAUDE-SONNET-4-20250514'])
    assert.equal(claudeAcceptsTemperature(m), true, m);
  for (const m of ['claude-sonnet-5-5', 'claude-opus-5', 'claude-5-sonnet', 'claude-haiku-6-0', 'claude-x', '', null, 'gpt-5'])
    assert.equal(claudeAcceptsTemperature(m), false, String(m));
});

test('claudeRequest：claude-sonnet-5-5 不帶 temperature（去贅字原本會 400）；舊模型照帶；其他家照舊', () => {
  const opts = { system: '去贅字', temperature: 0.1 };
  assert.ok(!('temperature' in claudeRequest([{ text: '嗯' }], opts, 'claude-sonnet-5-5')));
  assert.equal(claudeRequest([{ text: '嗯' }], opts, 'claude-3-5-sonnet-20241022').temperature, 0.1);
  assert.equal(claudeRequest([{ text: '嗯' }], opts, 'claude-sonnet-4-5').temperature, 0.1);
  assert.ok(!('temperature' in claudeRequest([{ text: '嗯' }], { system: 'x' }, 'claude-sonnet-4-5')));
  assert.equal(deepseekRequest([{ text: '嗯' }], opts, 'deepseek-chat').temperature, 0.1);
  assert.equal(groqRequest([{ text: '嗯' }], opts, 'llama').temperature, 0.1);
  assert.ok(!('temperature' in openaiRequest([{ text: '嗯' }], opts, 'gpt-5')));
});

test('Worker 轉送：舊前台送來的 temperature 依模型拿掉；不是 JSON 原樣轉送', () => {
  const a = JSON.parse(stripClaudeTemperature(JSON.stringify({ model: 'claude-sonnet-5-5', temperature: 0.1, max_tokens: 5 })));
  assert.ok(!('temperature' in a)); assert.equal(a.max_tokens, 5);
  assert.equal(JSON.parse(stripClaudeTemperature(JSON.stringify({ model: 'claude-sonnet-4-5', temperature: 0.1 }))).temperature, 0.1);
  assert.equal(stripClaudeTemperature('not json'), 'not json');
  assert.ok(!('temperature' in JSON.parse(dropTemperature(JSON.stringify({ model: 'claude-sonnet-4-5', temperature: 0.1 })))));
  const same = JSON.stringify({ model: 'x' }); assert.equal(dropTemperature(same), same);
});

test('/claude 轉送：新模型不送 temperature；Claude 以 temperature 拒絕時拿掉再送一次', async () => {
  const { env, call } = setup();
  await setSetting(env, 'key:anthropic', await encrypt(env, 'sk-test'));
  const realFetch = globalThis.fetch; const sent = [];
  globalThis.fetch = async (u, init) => {
    if (!String(u).includes('anthropic.com')) return realFetch(u, init);
    const b = JSON.parse(String(init.body)); sent.push(b);
    if ('temperature' in b) return new Response(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: '`temperature` is deprecated for this model.' } }), { status: 400 });
    return new Response(JSON.stringify({ model: b.model, content: [{ type: 'text', text: '好' }], usage: { input_tokens: 1, output_tokens: 1 } }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    let r = await call('/claude/v1/messages', { as: 'alice', method: 'POST', body: { model: 'claude-sonnet-5-5', max_tokens: 10, temperature: 0.1, messages: [{ role: 'user', content: '嗯' }] } });
    assert.equal(r.status, 200); assert.equal(sent.length, 1); assert.ok(!('temperature' in sent[0]));
    sent.length = 0;
    r = await call('/claude/v1/messages', { as: 'alice', method: 'POST', body: { model: 'claude-sonnet-4-5', max_tokens: 10, temperature: 0.1, messages: [{ role: 'user', content: '嗯' }] } });
    assert.equal(r.status, 200); assert.equal(sent.length, 2, '第一次被拒，拿掉 temperature 再送');
    assert.ok('temperature' in sent[0] && !('temperature' in sent[1]));
  } finally { globalThis.fetch = realFetch; }
});

/* ---------- 範本不可同名 ---------- */
test('範本名稱：建立與改名不能跟自己其他範本同名（空白、大小寫不算不同）；別人的同名可以；名稱沒變照樣能存', async () => {
  const { db, call } = setup();
  const mk = (as, name) => call('/templates', { as, method: 'POST', body: { name, category: '交通會議', body: {} } });
  const a = await mk('alice', '大區交通');
  assert.equal(a.status, 200);
  for (const n of ['大區交通', ' 大區交通 ', '大區　交通'.replace('　', ''), '大區交通'.toUpperCase()]) {
    const r = await mk('alice', n);
    assert.equal(r.status, 409, n); assert.equal(r.data.error.code, 'duplicate_name');
    assert.match(r.data.error.message, /你已經有一個叫「大區交通」的範本，請換個名稱/);
  }
  assert.equal(normName('Ab  c　d '), 'ab c d');
  assert.equal((await mk('bob', '大區交通')).status, 200, '別人的範本同名不影響');
  const b = await mk('alice', '長老交通');
  const put = (id, body) => call('/templates/' + id, { as: 'alice', method: 'PUT', body });
  let r = await put(b.data.template.id, { name: '大區交通', rev: 1 });
  assert.equal(r.status, 409); assert.equal(r.data.error.code, 'duplicate_name');
  assert.equal((await put(b.data.template.id, { name: '長老交通（新）', rev: 1 })).status, 200);
  // 既有的同名範本（這版以前建的）照舊能存：名稱沒變不檢查
  const id2 = b.data.template.id;
  db.prepare("UPDATE minute_templates SET name = '大區交通' WHERE id = ?").run(id2);
  r = await put(id2, { name: '大區交通', description: '改說明', rev: 2 });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  // 封存（刪除）的範本不算
  const c = await mk('alice', '要刪的');
  assert.equal((await call('/templates/' + c.data.template.id + '/archive', { as: 'alice', method: 'POST', body: {} })).status, 200);
  assert.equal((await mk('alice', '要刪的')).status, 200);
});

test('複製成我的：名稱被用過就自動改成「（複本 2）」…；其他錯誤照丟', async () => {
  assert.equal(copyName('甲', 1), '甲（複本）');
  assert.equal(copyName('甲', 3), '甲（複本 3）');
  assert.ok(copyName('長'.repeat(100), 2, 80).length <= 80);
  const used = new Set(['甲（複本）', '甲（複本 2）']); const tried = [];
  const post = async body => { tried.push(body.name); if (used.has(body.name)) throw Object.assign(new Error('dup'), { code: 'duplicate_name' }); return { template: { id: 't', name: body.name } }; };
  const d = await copyTemplate({ name: '甲', body: {} }, { post });
  assert.equal(d.template.name, '甲（複本 3）'); assert.deepEqual(tried, ['甲（複本）', '甲（複本 2）', '甲（複本 3）']);
  await assert.rejects(copyTemplate({ name: '甲' }, { post: async () => { throw new Error('網路斷了'); } }), /網路斷了/);
  for (const f of ['js/templates-page.js', 'js/template-learn.js']) assert.doesNotMatch(read(f), /'（複本）'\)\.slice/, f + ' 改用 copyTemplate');
  assert.match(read('js/templates-page.js'), /e\.code === 'duplicate_name'\) \{ toast\(e\.message, 'err'\); if \(F\.name\)/);
});

/* ---------- 版本紀錄看完整內容 ---------- */
test('版本紀錄「看內容」：列出退回時會還原的全部項目（名稱＋範本每一項），沒填的標未填', () => {
  const seed = OFFICIAL_SEEDS[0];
  const rows = templateRevRows({ rev: 3, name: seed.name, body: seed.body });
  const labels = rows.map(r => r.label);
  for (const l of ['範本名稱', '紀要標題寫法', '表頭欄位', '常設議題', '重要弟兄的長篇交通完整記錄', '健康、請假與私事照會議所說的記', '一定要記的項目', '常用詞與正確寫法', '數字、日期、時間寫法', '附錄', '常出席的人', '寫法規則', '其他補充規則', '最後一行固定文字'])
    assert.ok(labels.includes(l), l);
  assert.equal(rows.find(r => r.label === '範本名稱').text, seed.name);
  assert.ok(rows.find(r => r.label === '表頭欄位').items.length >= 3);
  assert.equal(rows.find(r => r.label === '最後一行固定文字').text, seed.body.footer);
  const empty = templateRevRows({ rev: 1, name: 'x', body: {} });
  assert.ok(empty.find(r => r.label === '常設議題').empty);
  const page = read('js/templates-page.js');
  assert.match(page, /await modal\(`第 \$\{r\.rev\} 版的完整內容`, revContent\(rev\)\)/);
  assert.doesNotMatch(page, /'常設議題：' \+ \(b\.standingSections/);
});

/* ---------- 發佈 ---------- */
test('記要結尾一律「發佈」：通用提示、範本預設、官方種子（種子改版 2）', () => {
  const info = { title: '記要', date: '今日' };
  assert.match(P.minutes(info), /核對後發佈。/);
  assert.match(minutesTemplatePrompt(info, { name: '範本', body: {} }), /核對後發佈。/);
  assert.match(normalizeTemplateDraft({ name: 'x' }).template.body.footer, /發佈。$/);
  assert.equal(OFFICIAL_SEEDS[0].rev, 2); assert.match(OFFICIAL_SEEDS[0].body.footer, /發佈。$/);
  for (const f of ['js/prompts.js', 'js/samples.js', 'js/template-schema.js', 'js/template-prompt.js', 'js/template-seed.js']) assert.doesNotMatch(read(f), /發布/, f);
});

/* ---------- 完整度、管理頁 ---------- */
test('完整度檢查放在可重算的框裏，改了逐字稿 refreshStageCounts 會重算；管理後台頁尾寫「管理後台」（0.38.0 統一用字）', () => {
  const app = read('js/app.js');
  assert.equal((app.match(/onServer \? null : completeSlot\(\),/g) || []).length, 2);
  assert.match(app, /slot\._refresh = \(\) => \{ const b = completeBox\(\);/);
  const fn = app.slice(app.indexOf('function refreshStageCounts('), app.indexOf('const autoQuoteBusy'));
  assert.match(fn, /querySelectorAll\('\.complete-slot'\)\.forEach\(el => \{ try \{ el\._refresh && el\._refresh\(\);/);
  const admin = read('js/admin.js');
  assert.equal((admin.match(/管理後台 v\$\{ADMIN_VERSION\}/g) || []).length, 2);
  assert.doesNotMatch(admin, /管理頁/);
});

/* ---------- 人工記錄 ---------- */
test('人工記錄：沒填時提示完全不變；有填時加在最後，事實以人工記錄為準', () => {
  const info = { title: '記要', date: '今日' };
  const base = P.minutes(info);
  assert.equal(withManualNotes(base, ''), base);
  assert.equal(withManualNotes(base, '   \n '), base);
  assert.equal(withManualNotes(base, undefined), base);
  const out = withManualNotes(base, '出席：王、李弟兄\n決議：12/20 開始報名');
  assert.ok(out.startsWith(base + '\n\n【人工記錄】'));
  assert.match(out, /人名、稱呼、職稱、數字、金額、日期、時間、地點，以及會中決定的事與交辦的事.*以人工記錄為準/);
  assert.match(out, /決議：12\/20 開始報名\n---$/);
  const long = manualNotesSection('x'.repeat(MANUAL_NOTES_MAX + 50));
  assert.ok(long.includes('x'.repeat(MANUAL_NOTES_MAX) + '\n---') && !long.includes('x'.repeat(MANUAL_NOTES_MAX + 1)), '超過上限的部分不送');
  assert.equal(cleanManualNotes('\uFEFF甲  \r\n乙\n\n\n\n\n丙'), '甲\n乙\n\n\n丙');
  // 套範本與範例記號：記號仍在提示裏（後端照樣換成範例）
  const tplOut = withManualNotes(minutesTemplatePrompt(info, { name: '範本', body: {} }, '[[RT_EXAMPLES:tpl-abcd1234]]'), '筆記');
  assert.ok(tplOut.includes('[[RT_EXAMPLES:tpl-abcd1234]]') && tplOut.endsWith('筆記\n---'));
});

test('人工記錄：產生歸納總結時帶進提示；存在會議資料；可上傳 .txt／.docx；可當「存成範例」的來源', async () => {
  const audio = read('js/audio.js');
  assert.match(audio, /system: withManualNotes\(P\.minutes\(meetingInfo\(p\), templateFor\(p\), examples\), p\.meeting && p\.meeting\.manualNotes\)/);
  const app = read('js/app.js');
  assert.match(app, /manualNotesCard\(\),\n    stepCard\('產生歸納總結'/);
  assert.match(app, /bindAutosave\(ta, \{ write: v => \{ p\.meeting\.manualNotes = cleanManualNotes\(v\); \}/);
  assert.match(app, /accept: '\.txt,\.docx,/);
  // 讀檔
  assert.equal(await readManualNotesFile({ name: 'a.txt', type: 'text/plain', text: async () => '\uFEFF甲\r\n乙' }), '甲\n乙');
  assert.equal(await readManualNotesFile({ name: 'a.DOCX' }, { docxText: async () => ({ text: '壹、會議\n一、報告' }) }), '壹、會議\n一、報告');
  await assert.rejects(readManualNotesFile({ name: 'a.doc' }), /\.doc）讀不到/);
  await assert.rejects(readManualNotesFile({ name: 'a.pdf', type: 'application/pdf' }), /只能上傳 \.txt 或 \.docx/);
  // 存成範例的來源
  assert.deepEqual(exampleSources({ id: 'p1', minutes: '定稿', meeting: { manualNotes: '筆記' } }).map(x => [x.key, x.meetingId, x.text]), [['final', 'p1', '定稿'], ['manual', 'p1:manual', '筆記']]);
  assert.deepEqual(exampleSources({ id: 'p1', minutes: '定稿', meeting: {} }).map(x => x.key), ['final']);
  const learn = read('js/template-learn.js');
  assert.match(learn, /body: \{ meetingId: pick\.meetingId, source: pick\.key,/);
});

test('人工記錄存成範例：和定稿各存一份，不會互相蓋掉（後端 meetingId 接受「:manual」）', async () => {
  const { call } = setup();
  const t = await call('/templates', { as: 'alice', method: 'POST', body: { name: '我的', category: '交通會議', body: {} } });
  const base = '/templates/' + t.data.template.id + '/examples';
  assert.equal((await call(base, { as: 'alice', method: 'POST', body: { meetingId: 'p1', source: 'final', text: '定稿' } })).status, 200);
  const r = await call(base, { as: 'alice', method: 'POST', body: { meetingId: 'p1:manual', source: 'manual', text: '筆記' } });
  assert.equal(r.status, 200); assert.equal(r.data.replaced, false);
  const list = (await call(base, { as: 'alice' })).data.examples;
  assert.deepEqual(list.map(x => x.source).sort(), ['final', 'manual']);
});

test('1.29.0 退回舊版：還原的名稱跟自己另一個範本同名就擋下（409 duplicate_name）；另一個改名後可以退回', async () => {
  const { call } = setup();
  const mk = name => call('/templates', { as: 'alice', method: 'POST', body: { name, category: '交通會議', body: {} } });
  const a = (await mk('甲區交通')).data.template;
  assert.equal((await call('/templates/' + a.id, { as: 'alice', method: 'PUT', body: { name: '乙區交通', rev: 1 } })).status, 200);
  const b = (await mk('甲區交通')).data.template;
  const revert = () => call('/templates/' + a.id + '/revert', { as: 'alice', method: 'POST', body: { rev: 1, currentRev: 2 } });
  let r = await revert();
  assert.equal(r.status, 409); assert.equal(r.data.error.code, 'duplicate_name');
  assert.match(r.data.error.message, /第 1 版的名稱是「甲區交通」，你已經有另一個範本叫這個名稱，所以不能退回這一版/);
  assert.equal((await call('/templates/' + b.id, { as: 'alice', method: 'PUT', body: { name: '丙區交通', rev: 1 } })).status, 200);
  r = await revert();
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.template.name, '甲區交通');
});
