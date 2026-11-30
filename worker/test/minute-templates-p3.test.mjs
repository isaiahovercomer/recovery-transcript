import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bigrams, similarity, pickExamples, rosterSuggestions, glossarySuggestions, normalizeLearned, applyLearning, learnPrompt } from '../../js/template-examples.js';

test('範例依釘選與相似度排列並限制字數', () => {
  assert.deepEqual([...bigrams('甲，乙 丙')], ['甲乙', '乙丙']);
  assert.equal(similarity('甲乙', '甲乙'), 1);
  assert.deepEqual(pickExamples([{id:'a',text:'甲乙'}, {id:'b',text:'其他內容',pinned:1}], '甲乙', {budget: 4, perExample: 2}).map(x => x.id), ['b','a']);
});

import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { handle } from '../src/index.js';
import { resetSeedFlag } from '../src/templates.js';
import { P } from '../../js/prompts.js';
const root = new URL('../../', import.meta.url);
const read = f => readFileSync(new URL(f, root), 'utf8');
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

test('migration 可在現有資料庫重複執行', () => {
  const sql = read('worker/migrations/0010_minute_examples.sql');
  assert.doesNotMatch(sql, /\b(ALTER|DROP|INSERT|UPDATE|DELETE)\b/i);
  const db = new DatabaseSync(':memory:'); db.exec(schema); db.exec(sql); db.exec(sql);
  assert.ok(schema.includes(sql.trim()));
});
test('學習建議去重且不修改原範本', () => {
  assert.deepEqual(rosterSuggestions('陳弟兄、王姊妹', ['陳弟兄']), ['王姊妹']);
  assert.deepEqual(glossarySuggestions([{edits:[{from:'錯字',to:'正字',on:true},{from:'甲',to:'乙',on:false}]}], []), ['正字（非錯字）']);
  assert.deepEqual(normalizeLearned({rules:[{text:'新規則',why:'理由'},{text:'新規則'},{text:'舊規則'}]}, ['舊規則']), [{text:'新規則',why:'理由'}]);
  const body = {roster:['陳弟兄'], learnedRules:[{text:'舊規則'}], glossary:[]};
  const out = applyLearning(body, {rules:[{text:'舊規則'},{text:'新規則'}], roster:['陳弟兄','王姊妹'], glossary:['正字']});
  assert.equal(body.roster.length, 1); assert.equal(out.learnedRules.length,2); assert.deepEqual(out.roster,['陳弟兄','王姊妹']);
  assert.match(learnPrompt({}), /JSON/); assert.match(learnPrompt({}), /不要建議刪除/);
});
test('無範例提示完全不變，有範例則加在最後', () => {
  const info = {title:'記要',date:'今日'}, tpl = {name:'範本', body:{}};
  assert.equal(P.minutes(info,tpl),P.minutes(info,tpl,[])); assert.equal(P.minutes(info,tpl),P.minutes(info,tpl,undefined));
  assert.equal(P.minutes(info),P.minutes(info,null,[{text:'不應出現'}]));
  assert.ok(P.minutes(info,tpl,[{title:'上次',text:'定稿'}]).endsWith('--- 範例 1：上次 ---\n定稿'));
});
test('範例權限、覆寫、釘選、刪除與退回版本', async () => {
  const {call} = setup();
  const created = await call('/templates', {as:'alice', method:'POST', body:{name:'測試',body:{standingSections:['甲']}}});
  const id=created.data.template.id, base='/templates/'+id;
  let r=await call(base+'/examples',{as:'alice',method:'POST',body:{meetingId:'m1',text:'健康完整紀錄'}}); assert.equal(r.status,200); assert.equal(r.data.replaced,false); const ex=r.data.example.id;
  r=await call(base+'/examples',{as:'alice',method:'POST',body:{meetingId:'m1',text:'更新'}}); assert.equal(r.data.replaced,true); assert.equal(r.data.example.id,ex);
  assert.equal((await call(base+'/examples',{as:'bob'})).status,404);
  assert.equal((await call(base+'/examples',{as:'admin'})).data.examples.length,1);
  assert.equal((await call(base+'/examples',{as:'alice',method:'POST',body:{text:'x'.repeat(30001)}})).status,400);
  r=await call(base+'/examples/'+ex+'/pin',{as:'alice',method:'POST',body:{pinned:true}}); assert.equal(r.data.example.pinned,true);
  await call(base,{as:'alice',method:'PUT',body:{body:{standingSections:['乙']},rev:1}});
  assert.equal((await call(base+'/revs',{as:'alice'})).data.revs.length,2);
  assert.equal((await call(base+'/revert',{as:'alice',method:'POST',body:{rev:1,currentRev:1}})).status,409);
  r=await call(base+'/revert',{as:'alice',method:'POST',body:{rev:1,currentRev:2}}); assert.equal(r.data.template.rev,3); assert.deepEqual(r.data.template.body.standingSections,['甲']);
  assert.equal((await call(base+'/revs',{as:'alice'})).data.revs[0].note,'退回第 1 版');
  assert.equal((await call(base+'/examples/'+ex,{as:'alice',method:'DELETE'})).status,200);
});
test('新模組離線快取且沒有圖示字元', () => {
  for (const f of ['js/template-examples.js','js/template-learn.js']) { assert.ok(read('sw.js').includes(f)); assert.doesNotMatch(read(f), /[\u{1F300}-\u{1FAFF}\u2600-\u27BF\u2020]/u); }
  assert.match(read('js/audio.js'), /p\.minutesDraft = out/);
});

test('名單建議：去掉黏著的虛詞、排除泛稱；詞彙建議只取短詞、排除經文與關掉的修正', () => {
  assert.deepEqual(rosterSuggestions('請陳弟兄報告；由王小明弟兄負責；各位弟兄；眾弟兄；李姊妹休養；謝謝林弟兄', ['陳弟兄｜北區']), ['王小明弟兄', '李姊妹', '林弟兄']);
  assert.deepEqual(rosterSuggestions('', []), []);
  const corr = [{ edits: [{ from: '高鋒', to: '高峰', on: true }, { from: '秋李班', to: '秋季班', on: false }, { from: '約翰福音三章十六節神愛世人', to: '約三16', on: true, type: 'verse' }] }, null, { edits: [{ from: '預備', to: '豫備', on: true }] }];
  assert.deepEqual(glossarySuggestions(corr, ['豫備（非預備）']), ['高峰（非高鋒）']);
});

test('挑範例：最多 3 份、釘選優先、依相似度與議題標題、預算內截斷', () => {
  const ex = [
    { id: 'old', text: '壹、訓練中心 秋季班報名', updatedAt: 1 },
    { id: 'new', text: '壹、壯年班 報名截止', updatedAt: 5 },
    { id: 'pin', text: '完全無關的內容', pinned: true, updatedAt: 2 },
    { id: 'far', text: 'zzz', updatedAt: 9 },
  ];
  const got = pickExamples(ex, '這次交通訓練中心秋季班報名', { sections: ['訓練中心'] });
  assert.deepEqual(got.map(x => x.id), ['pin', 'old', 'new']);
  const clipped = pickExamples([{ id: 'a', text: 'x'.repeat(9000) }, { id: 'b', text: 'y'.repeat(9000) }, { id: 'c', text: 'z'.repeat(9000) }], 'x', { budget: 10000, perExample: 6000 });
  assert.deepEqual(clipped.map(x => x.text.length), [6000, 4000]);
  assert.deepEqual(pickExamples(null, 'x'), []);
});

test('學規則提示：說明 0 到 5 條、通則不是事實、健康私事不刪、列出既有規則；整理結果最多 5 條', () => {
  const s = learnPrompt({ template: { name: '北區照顧者交通', body: { learnedRules: [{ text: '決議句末加【決議】' }] } } });
  for (const k of ['0 到 5 條', '不要把這次會議的事實', '不要建議刪除', '- 決議句末加【決議】', '只輸出 JSON', '北區照顧者交通']) assert.ok(s.includes(k), k);
  const many = { rules: Array.from({ length: 9 }, (_, i) => ({ text: '規則' + i })) };
  assert.equal(normalizeLearned(many, []).length, 5);
  assert.equal(normalizeLearned({ rules: [{ text: '借著交通定案' }] }, [], t => t.replace('借著', '藉着'))[0].text, '藉着交通定案');
});

test('前台接線：產生記要前取範例、讓範本學習卡片、範本頁的範例與版本紀錄', () => {
  const app = read('js/app.js');
  assert.match(app, /pickExamples\(await examplesForGeneration\(p\), fullText\(p\)/);
  assert.match(app, /stepCard\('讓範本學習'/);
  assert.ok(app.indexOf("from './template-learn.js'") > app.indexOf('// 主恢復信息'), 'import 放在檔頭說明之後');
  const pg = read('js/templates-page.js');
  assert.match(pg, /'定稿範例'/); assert.match(pg, /'版本紀錄'/); assert.match(pg, /\/revert'/);
  const learn = read('js/template-learn.js');
  assert.match(learn, /canStartAi\(currentUser\(\)\)/); assert.match(learn, /isQuotaStop\(e\)/); assert.match(learn, /只有你和管理者看得到/);
  for (const f of ['version.json', 'js/version.js', 'sw.js', 'index.html', 'page.html']) assert.ok(read(f).includes('0.33.0'), f);
  assert.match(read('worker/src/index.js'), /VERSION = '1\.26\.0'/);
  assert.match(read('js/filenames.js'), /stem = \(title \|\| ''\) \+ '會議記錄'/);
});
