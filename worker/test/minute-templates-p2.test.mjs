import { readAppSource, readAdminSource } from './helpers/app-source.mjs';
// 0.34.0：會議記錄範本第 2 階段（建立範本的頁面、由 AI 依樣本產生範本）
import { FRONT, API } from './_version.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { handle, VERSION } from '../src/index.js';
import { resetSeedFlag, sanitizeTemplate } from '../src/templates.js';
import { P } from '../../js/prompts.js';
import { minutesTemplatePrompt } from '../../js/template-prompt.js';
import { OFFICIAL_SEEDS } from '../../js/template-seed.js';
import { ministryWording } from '../../js/text.js';
import { normalizeTemplateDraft, combineSamples, templateGenPrompt, previewInfo, parseFrom, citeLabel, linesToList, listToLines,
  guessHeaderKey, DRAFT_LIMITS, KNOWN_APPENDICES, HEADER_KEYS } from '../../js/template-schema.js';
import { shareState, sampleKind, canStartAi, isQuotaStop, preloadFromMeeting, PRELOAD_KEY } from '../../js/template-builder-logic.js';

const root = new URL('../../', import.meta.url);
const read = f => f === 'js/app.js' ? readAppSource() : f === 'js/admin.js' ? readAdminSource() : readFileSync(new URL(f, root), 'utf8');
const schema = read('worker/schema.sql');
const MASTER_KEY = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');
const trad = s => ministryWording(s).text;

// 模擬 AI 回傳（有錯的 key、超出範圍的樣本號碼、重複項、字串型的 from、借著）
const AI = {
  name: '北區長老交通', category: '交通會議', description: '每月一次，借著交通豫備各項聖工',
  header: [{ key: 'DATE', label: '日期' }, { label: '會所' }, { key: 'chair', label: '主席', default: '甲弟兄' }, { key: 'chair', label: '主持' }, { label: '備註欄', hint: '例：無' }],
  standingSections: ['訓練中心', '訓練中心', '其他', ''],
  longFellowship: 1, mustCapture: '人數、金額', glossary: ['召會'], numberStyle: '日期用 12/8（二）',
  appendices: ['待辦事項總表', '下次會議'], footer: '',
  roster: [{ name: '甲弟兄', unit: '北區', role: '主席' }, '乙弟兄｜南區'],
  rules: [{ text: '決定的事句末加【決議】', from: [1, 2, 9] }, { text: '借著禱告開始', from: '樣本 2' }, { text: '決定的事句末加【決議】', from: [1] }, { text: '沒有出處的規則' }],
  evidence: { standingSections: [1, 2], glossary: '3', header: [7] },
};

test('AI 範本整理：表頭 key 依標籤補正、去重、補日期；預設值只給非日期欄位', () => {
  const { template } = normalizeTemplateDraft(AI, { nSamples: 3, toTrad: trad });
  const hd = template.body.header;
  assert.deepEqual(hd.map(x => x.key), ['date', 'place', 'chair', 'x1']);
  assert.equal(hd[1].label, '會所');
  assert.equal(hd[2].default, '甲弟兄');
  assert.equal(hd[3].hint, '例：無');
  const { template: t2 } = normalizeTemplateDraft({ name: 'a', header: [{ key: 'time', label: '時間' }] });
  assert.equal(t2.body.header[0].key, 'date', '缺日期時補在最前面');
  assert.equal(guessHeaderKey('請假／休養'), 'absent');
  assert.equal(guessHeaderKey('隨便'), '');
});

test('AI 範本整理：規則保留出處（只留 1～n 的樣本號碼），去重；沒出處的提出警告；evidence 也照樣過濾', () => {
  const { template, warnings } = normalizeTemplateDraft(AI, { nSamples: 3, toTrad: trad });
  const r = template.body.learnedRules;
  assert.equal(r.length, 3);
  assert.deepEqual(r[0], { text: '決定的事句末加【決議】', from: [1, 2], by: 'ai' });
  assert.deepEqual(r[1].from, [2]);
  assert.deepEqual(r[2].from, []);
  assert.ok(warnings.some(w => w.includes('沒有註明出自')));
  assert.deepEqual(template.body.evidence, { standingSections: [1, 2], glossary: [3] });
});

test('AI 範本整理：簡繁與職事用字，借著一律改成藉（不留「借著」）', () => {
  const { template } = normalizeTemplateDraft(AI, { nSamples: 3, toTrad: trad });
  const all = JSON.stringify(template);
  assert.equal(all.includes('借著'), false);
  assert.equal(all.includes('借着'), false);
  assert.ok(template.description.includes('藉'));
  assert.ok(template.body.learnedRules[1].text.startsWith('藉'));
});

test('AI 範本整理：清單去重去空、字串清單也能拆；健康私事預設照記；附錄與結尾預設與第 1 階段相同', () => {
  const { template } = normalizeTemplateDraft(AI, { nSamples: 3, toTrad: trad });
  const b = template.body;
  assert.deepEqual(b.standingSections, ['訓練中心', '其他']);
  assert.deepEqual(b.mustCapture, ['人數', '金額']);
  assert.equal(b.longFellowship, true);
  assert.equal(b.recordPersonal, true);
  assert.deepEqual(b.roster, ['甲弟兄｜北區｜主席', '乙弟兄｜南區']);
  assert.equal(b.footer, '');
  assert.equal(b.schema, 1);
  const { template: e } = normalizeTemplateDraft({});
  assert.deepEqual(e.body.appendices, KNOWN_APPENDICES);
  assert.equal(e.body.footer, '記錄整理：AI 依錄音逐字稿整理，請記錄弟兄核對後發佈。');
  assert.equal(e.body.recordPersonal, true);
  assert.deepEqual(e.body.header.map(x => x.key), HEADER_KEYS);
});

test('AI 範本整理：亂七八糟的輸入不會壞掉；沒名稱給預設並警告；長度有上限，存得進後端（64KB）', () => {
  for (const bad of [null, undefined, 'x', 42, [], { header: 'x', rules: 'y', roster: 3 }]) {
    const { template } = normalizeTemplateDraft(bad);
    assert.equal(typeof template.name, 'string');
    assert.ok(Array.isArray(template.body.header));
  }
  const { template, warnings } = normalizeTemplateDraft({ name: '  ' });
  assert.equal(template.name, '新的交通會議範本');
  assert.ok(warnings.length);
  const big = { name: 'x'.repeat(500), standingSections: Array.from({ length: 500 }, (_, i) => '議題' + i + 'y'.repeat(400)),
    rules: Array.from({ length: 200 }, (_, i) => ({ text: i + 'z'.repeat(2000), from: [1] })), glossary: Array.from({ length: 300 }, (_, i) => 'g' + i) };
  const t = normalizeTemplateDraft(big).template;
  assert.equal(t.name.length, DRAFT_LIMITS.name);
  assert.equal(t.body.standingSections.length, DRAFT_LIMITS.list);
  assert.equal(t.body.learnedRules.length, DRAFT_LIMITS.rules);
  assert.ok(sanitizeTemplate(t).fields, '整理後一定通過後端檢查');
});

test('AI 範本整理：sources 只存樣本名稱與字數，不存原文；整理後的範本直接能給 P.minutes 用，出處號碼不會跑進提示', () => {
  const samples = [{ label: '十一月記錄', kind: 'pdf', text: '機密原文'.repeat(50) }, { label: '十月', kind: 'docx', text: 'abc' }];
  const { template } = normalizeTemplateDraft(AI, { nSamples: 2, toTrad: trad, sources: samples });
  assert.deepEqual(template.body.sources, [{ n: 1, label: '十一月記錄', kind: 'pdf', chars: 200 }, { n: 2, label: '十月', kind: 'docx', chars: 3 }]);
  assert.equal(JSON.stringify(template).includes('機密原文'), false);
  const prompt = P.minutes(previewInfo(template.name), template);
  assert.ok(prompt.includes('套用「北區長老交通」'));
  assert.ok(prompt.includes('決定的事句末加【決議】'));
  assert.ok(prompt.includes('甲弟兄｜北區｜主席'));
  assert.ok(prompt.includes('會所：（從逐字稿判斷）'));
  assert.ok(prompt.includes('主席：甲弟兄') === false, '預設值是給會議資料欄位填的，不直接寫進提示');
  assert.equal(/evidence|sources|"from"|by:/.test(prompt), false);
  assert.ok(prompt.includes('## 待辦事項總表') && prompt.includes('## 下次會議') && !prompt.includes('## 數字摘要'));
});

test('第 2 階段沒有改到官方種子範本的提示（名稱、規則都照舊）', () => {
  const seed = OFFICIAL_SEEDS[0];
  const info = previewInfo(seed.name);
  assert.equal(P.minutes(info, seed), minutesTemplatePrompt(info, seed));
  assert.equal(seed.name, '台灣福音工作照顧者交通');
});

test('樣本合併：照順序編號、帶名稱，空的略過；太長的截斷並回報；最多 8 份', () => {
  const r = combineSamples([{ label: '甲', text: '一' }, { label: '', text: '  ' }, { text: '二' }]);
  assert.equal(r.count, 2);
  assert.ok(r.text.startsWith('【樣本 1：甲】\n一\n【樣本 1 結束】'));
  assert.ok(r.text.includes('【樣本 2：未命名】\n二'));
  const long = combineSamples([{ label: 'a', text: 'x'.repeat(DRAFT_LIMITS.sampleChars + 10) }, { label: 'b', text: 'y' }]);
  assert.deepEqual(long.cut, [1]);
  const many = combineSamples(Array.from({ length: 12 }, (_, i) => ({ label: String(i), text: 't' + i })));
  assert.equal(many.count, DRAFT_LIMITS.samples);
  const total = combineSamples(Array.from({ length: 8 }, () => ({ text: 'z'.repeat(DRAFT_LIMITS.sampleChars) })));
  assert.ok(total.text.replace(/【[^】]*】/g, '').replace(/\s/g, '').length <= DRAFT_LIMITS.totalChars);
});

test('產生範本的提示：說明份數與分類、要求每條註明樣本出處、只輸出 JSON、欄位與第 1 階段一致、健康私事照記、職事用字', () => {
  assert.equal(P.template, templateGenPrompt);
  const s = P.template({ count: 3, category: '長老交通' });
  assert.ok(s.includes('3份同一類會議'));
  assert.ok(s.includes('「長老交通」'));
  assert.ok(s.includes('註明出自哪幾份樣本'));
  assert.ok(s.includes('只輸出一個 JSON 物件'));
  for (const k of ['"name"', '"header"', '"standingSections"', '"longFellowship"', '"recordPersonal"', '"mustCapture"', '"glossary"', '"numberStyle"', '"appendices"', '"footer"', '"roster"', '"rules"', '"from"', '"evidence"']) assert.ok(s.includes(k), k);
  assert.ok(s.includes('不要建議刪除'));
  assert.ok(s.includes('藉着（不用借著）'));
  assert.ok(s.includes('不是這幾次會議的內容'));
  assert.equal(/[\u{1F300}-\u{1FAFF}\u2600-\u27BF\u271D\u2020]/u.test(s), false);
});

test('樣本號碼與出處文字', () => {
  assert.deepEqual(parseFrom('樣本 3、1、1', 3), [1, 3]);
  assert.deepEqual(parseFrom([2, '5', 0], 4), [2]);
  assert.deepEqual(parseFrom(null), []);
  assert.equal(citeLabel([1, 2]), '依據：樣本 1、2');
  assert.equal(citeLabel([]), '依據：未註明');
  assert.deepEqual(linesToList(' a \n\nb\na'), ['a', 'b']);
  assert.equal(listToLines(['a', { text: 'b' }, '']), 'a\nb');
});

test('範本頁邏輯：共用狀態、樣本類型、AI 前的檢查（含本月額度停用）、額度用完要停', () => {
  assert.equal(shareState({ scope: 'official' }).text, '官方');
  assert.equal(shareState({ scope: 'shared', shareStatus: 'pending', mine: true }).cls, 'pending');
  assert.equal(shareState({ scope: 'shared', shareStatus: 'approved', mine: true }).text, '已共用給所有人');
  assert.equal(shareState({ scope: 'shared', shareStatus: 'approved', mine: false }).text, '共用');
  assert.equal(shareState({ scope: 'own', shareStatus: 'rejected' }).cls, 'rejected');
  assert.equal(shareState({ scope: 'own', shareStatus: 'none' }).text, '只有自己用');
  assert.equal(sampleKind('docx'), 'Word');
  assert.ok(canStartAi(null));
  assert.ok(canStartAi({ status: 'pending' }).includes('核准'));
  assert.ok(canStartAi({ status: 'approved', quota: { paused: true } }).includes('額度'));
  assert.equal(canStartAi({ status: 'approved', quota: { paused: false } }), '');
  assert.equal(isQuotaStop(Object.assign(new Error('x'), { quota: true })), true);
  assert.equal(isQuotaStop({ status: 402, message: '' }), true);
  assert.equal(isQuotaStop(new Error('Your project has exceeded its monthly spending cap')), true);
  assert.equal(isQuotaStop(new Error('Claude 額度不足，也沒有其他可以改用的 AI')), true);
  assert.equal(isQuotaStop(new Error('網路連線中斷')), false);
  const pre = preloadFromMeeting({ id: 'p1', date: '2026-11-30', name: '錄音', minutes: ' 壹、訓練中心 ', meeting: { name: '照顧者交通' } }, () => '@甲：逐字稿');
  assert.deepEqual(pre, { label: '2026-11-30 照顧者交通', text: '壹、訓練中心', transcript: '@甲：逐字稿', projectId: 'p1' });
  assert.equal(PRELOAD_KEY, 'rt.tplPreload');
});

test('前台：導覽列有「會議範本」、路由、第 5 步入口、sw 快取、.doc 提醒、刪除要確認、AI 用 analyze 模型；版本 0.34.0、Worker 不變', () => {
  const idx = read('index.html');
  assert.match(idx, /<a href="#\/templates"><span class="nav-full">會議範本<\/span><span class="nav-short">範本<\/span><\/a>/);
  const app = read('js/app.js');
  // 0.42.0：範本頁改成用到才載
  assert.match(app, /if \(a === 'templates'\) \{\s*current = null; const el = main\(\);\s*const \{ viewTemplates \} = await import\('\.\/templates-page\.js'\);[\s\S]{0,120}return await viewTemplates\(el, b\);/);
  assert.match(app, /用這場的記錄建立新範本/);
  assert.match(app, /sessionStorage\.setItem\(PRELOAD_KEY, JSON\.stringify\(preloadFromMeeting\(p, fullText\)\)\)/);
  const sw = read('sw.js');
  for (const f of ['js/template-schema.js', 'js/template-builder-logic.js', 'js/templates-page.js']) assert.ok(sw.includes(`'${f}'`), f);
  const pg = read('js/templates-page.js');
  assert.match(pg, /另存成 \.docx 或 PDF/);
  assert.match(pg, /confirmBox\('刪除這個範本？'[^\n]+\{ danger: true \}\)/);
  assert.match(pg, /\/archive'/);
  assert.match(pg, /generateJSON\(\[\{ text: comb\.text \}\][\s\S]{0,200}models\.analyze/);
  assert.match(pg, /canStartAi\(currentUser\(\)\)/);
  assert.match(pg, /textFromPdf/);
  assert.match(pg, /docxText/);
  assert.match(pg, /\/ingest\/url/);
  assert.match(pg, /PREVIEW_CHARS/);
  for (const f of ['js/templates-page.js', 'js/template-schema.js', 'js/template-builder-logic.js']) {
    assert.equal(/[\u{1F300}-\u{1FAFF}\u2600-\u27BF\u271D\u2020]/u.test(read(f)), false, f + ' 沒有表情符號或十字架');
  }
  assert.match(read('js/source.js'), /export async function textFromPdf\(/);
  assert.match(read('js/filenames.js'), /stem = \(title \|\| ''\) \+ '會議記錄'/);
  for (const f of ['version.json', 'js/version.js', 'sw.js', 'index.html', 'page.html']) assert.ok(read(f).includes(FRONT), f);
  assert.equal(VERSION, API);
});

/* ---------- 後端：第 2 階段用第 1 階段的端點就夠（建立、修改成新版本、複製、刪除＝封存） ---------- */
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
  for (const [id, status, role] of [['admin', 'approved', 'admin'], ['alice', 'approved', 'user'], ['bob', 'approved', 'user']]) {
    db.prepare('INSERT INTO users (id, name, picture, status, role, note, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, id, '', status, role, '', t, t);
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
  return { db, call };
}

test('後端流程：AI 整理後的範本存得進去，修改存成第 2 版（有版本紀錄與說明），複製官方範本成自己的，刪除後清單看不到', async () => {
  const { db, call } = setup();
  const { template } = normalizeTemplateDraft(AI, { nSamples: 3, toTrad: trad, sources: [{ label: 'a', text: 'x' }] });
  const c = await call('/templates', { method: 'POST', as: 'alice', body: template });
  assert.equal(c.status, 200);
  const id = c.data.template.id;
  assert.deepEqual(c.data.template.body.learnedRules[0].from, [1, 2]);
  const u = await call('/templates/' + id, { method: 'PUT', as: 'alice', body: { ...template, name: '北區長老交通（修）', rev: 1, note: '依 1 份樣本修改' } });
  assert.equal(u.status, 200);
  assert.equal(u.data.template.rev, 2);
  const revs = db.prepare('SELECT rev, note FROM minute_template_revs WHERE template_id = ? ORDER BY rev').all(id);
  assert.deepEqual(revs.map(r => [r.rev, r.note]), [[1, '建立'], [2, '依 1 份樣本修改']]);
  const stale = await call('/templates/' + id, { method: 'PUT', as: 'alice', body: { name: 'x', rev: 1 } });
  assert.equal(stale.status, 409);
  const seed = (await call('/templates/' + OFFICIAL_SEEDS[0].id, { as: 'bob' })).data.template;
  const dup = await call('/templates', { method: 'POST', as: 'bob', body: { name: seed.name + '（複本）', category: seed.category, description: seed.description, body: seed.body } });
  assert.equal(dup.status, 200);
  assert.equal(dup.data.template.scope, 'own');
  assert.equal(dup.data.template.editable, true);
  assert.deepEqual(dup.data.template.body, OFFICIAL_SEEDS[0].body);
  assert.equal((await call('/templates/' + id + '/archive', { method: 'POST', as: 'bob', body: {} })).status, 404, '別人看不到也不能刪');
  assert.equal((await call('/templates/' + id + '/archive', { method: 'POST', as: 'alice', body: {} })).status, 200);
  const list = await call('/templates', { as: 'alice' });
  assert.equal(list.data.templates.some(t => t.id === id), false);
});
