// 0.54.0／1.43.0：第二份錄音補強
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { handleLearnJobs, runLearnJob } from '../src/learn-job.js';
import { buildBlocks, cleanBoost, setBoostItem, receiveBoost, locate, secondTimeOf, diffCore, mainTimeOf } from '../../js/boost.js';

const A = '弟兄姊妹，我們來看這一點。\n神的經綸是要把祂自己分賜到我們裏面。\n~ 約一1　太初有話。\n這就是召會生活。';
const B = '弟兄姊妹我們來看這一點，神的經綸就是要把祂自己分賜到我們三部分的人裏面，太初有話話與神同在，這就是正當的召會生活';
const blk = { seg: 1, a: A };
const same = (items, score = 1) => cleanBoost('same', { items }, blk, B, score);

test('同語言：漏字、聽錯可收；造句、經文行、只差標點、找不到或不只一處的都不收', () => {
  const ok = same([{ from: '分賜到我們裏面', to: '分賜到我們三部分的人裏面', kind: 'missing', conf: 0.95, why: 'x' }]);
  assert.equal(ok.length, 1); assert.equal(ok[0].seg, 1); assert.equal(ok[0].kind, 'missing');
  assert.equal(ok[0].auto, false, '有數字的不自動採用');
  assert.equal(same([{ from: '這就是召會生活', to: '這就是正當的召會生活', kind: 'missing', conf: 0.95 }])[0].auto, true);
  assert.equal(same([{ from: '這就是召會生活', to: '這就是正當的召會生活', kind: 'missing', conf: 0.7 }])[0].auto, false);
  assert.equal(same([{ from: '這就是召會生活', to: '這就是正當的召會生活', kind: 'missing', conf: 0.95 }], 0.33)[0].auto, false);
  for (const bad of [{ from: '這就是召會生活', to: '這就是榮耀的召會生活' }, { from: '太初有話', to: '太初有話話與神同在' }, { from: '我們來看這一點。', to: '我們來看這一點，' }, { from: '沒有這句', to: '這就是正當的' }, { from: '我們', to: '我們三部分' }, { from: '', to: 'x' }])
    assert.deepEqual(same([{ conf: 1, ...bad }]), [], JSON.stringify(bad));
  assert.deepEqual(cleanBoost('same', null, blk, B), []);
});
test('互相重疊的只留把握大的', () => {
  const r = same([{ from: '這就是召會生活', to: '這就是正當的召會生活', conf: 0.6 }, { from: '就是召會', to: '就是正當的召會', conf: 0.9 }]);
  assert.equal(r.length, 1); assert.equal(r[0].conf, 0.9);
});
test('口譯：譯文有根據才自動採用；原稿的提醒永遠不自動；沒有對應原文就不提醒', () => {
  const b = { seg: 0, a: '神願意給我們生命。', o: 'God wants to dispense the light into us.' };
  const d = { tr: [{ from: '神願意給我們生命', to: '神願意把生命分賜給我們', conf: 0.95 }], src: [{ from: 'dispense the light', to: 'dispense the life', conf: 1 }] };
  const r = cleanBoost('interp', d, b, '神願意把生命分賜給我們阿們');
  assert.deepEqual(r.map(x => [x.target, x.auto]).sort(), [['src', false], ['tr', true]]);
  assert.equal(cleanBoost('interp', d, { ...b, o: '' }, '神願意').filter(x => x.target === 'src').length, 0);
  assert.equal(cleanBoost('interp', d, b, '完全不同的話').find(x => x.target === 'tr').auto, false);
});
const proj = () => ({ audio: { duration: 1200, chunks: [{ i: 0, start: 0, dur: 600 }, { i: 1, start: 600, dur: 600 }] },
  stages: { raw: ['甲', '乙'], para: ['第一段。', A.replace(/\n/g, '\n\n')], quote: ['第一段。', A.replace(/\n/g, '\n\n')] }, quotes: [{ chunk: 1, spoken: '這就是召會生活。', status: 'todo' }] });
test('套用與還原：換行不同也找得到；書報核對版與分段版一起改；改過的文字找不到就不動', () => {
  const p = proj(), before = JSON.stringify(p);
  const [it] = same([{ from: '這就是召會生活', to: '這就是正當的召會生活', conf: 0.95 }]);
  assert.equal(setBoostItem(p, it, true), true);
  assert.match(p.stages.para[1], /正當的召會生活/); assert.match(p.stages.quote[1], /正當的召會生活/); assert.match(p.quotes[0].spoken, /正當的/);
  assert.equal(setBoostItem(p, it, false), true); assert.equal(JSON.stringify(p), before);
  p.stages.quote[1] = '全改了'; assert.equal(setBoostItem(p, it, true), false); assert.equal(p.stages.quote[1], '全改了');
  assert.equal(mainTimeOf(proj(), it) > 1000, true);
});
test('同一句出現兩次：靠前後文分辨；分不出來就不動', () => {
  assert.equal(locate('甲來了。乙來了。', '來了', '乙', ''), 5); assert.equal(locate('甲來了。甲來了。', '來了', '甲', '。'), -1);
});
test('取回結果：有把握的先採用，其餘待確認；再補一次時採用過的留着，沒決定的換掉', () => {
  const p = proj();
  const items = same([{ from: '這就是召會生活', to: '這就是正當的召會生活', conf: 0.95 }, { from: '分賜到我們裏面', to: '分賜到我們三部分的人裏面', conf: 0.95 }]);
  p.boost = { items: [], job: { id: 'l1' } };
  assert.deepEqual(receiveBoost(p, { id: 'l1', kind: 'same' }, items), { auto: 1, todo: 1 });
  assert.equal(p.boost.job, undefined); assert.equal(p.boost.items.length, 2);
  receiveBoost(p, { id: 'l2', kind: 'same' }, []); assert.deepEqual(p.boost.items.map(x => x.state), ['auto']);
});
test('切塊與時間：每塊記得自己是第幾段；第二份錄音的位置跨段也算得對', () => {
  const b = buildBlocks(['一'.repeat(50), '', '二'.repeat(3000)], null); assert.deepEqual([...new Set(b.map(x => x.seg))], [0, 2]);
  assert.ok(buildBlocks(['譯文。'], ['source text'])[0].o.includes('source'));
  const t = secondTimeOf(['甲'.repeat(100), '乙'.repeat(50) + '丙丁戊己' + '乙'.repeat(46)], 600, '丙丁戊己', '', 900);
  assert.ok(Math.abs(t - 750) < 5, String(t));
  assert.deepEqual(diffCore('神愛人', '神愛世人'), { del: '', ins: '世' });
});

/* ---------- 後端工作 ---------- */
const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const d1 = db => { const w = (sql, a) => ({ async first() { return db.prepare(sql).get(...a) || null; }, async all() { return { results: db.prepare(sql).all(...a) }; }, async run() { db.prepare(sql).run(...a); return {}; } }); return { prepare: s => ({ ...w(s, []), bind: (...a) => w(s, a) }) }; };
const wav = sec => { const sr = 8000, n = sr * sec * 2, b = new Uint8Array(44 + n), v = new DataView(b.buffer), S = (o, s) => [...s].forEach((c, i) => { b[o + i] = c.charCodeAt(0); });
  S(0, 'RIFF'); v.setUint32(4, 36 + n, true); S(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); S(36, 'data'); v.setUint32(40, n, true); return b; };
function setup() {
  const db = new DatabaseSync(':memory:'); db.exec(schema);
  for (const u of ['u1', 'u2']) db.prepare("INSERT INTO users (id, name, picture, status, role, note, created_at, last_seen) VALUES (?,?,'','approved','user','',1,1)").run(u, u);
  const store = new Map();
  const FILES = { store, async createMultipartUpload(k) { return { uploadId: k }; },
    resumeMultipartUpload(k) { return { async uploadPart(n, b) { store.set(k, b); return { etag: 'e' }; }, async complete() {}, async abort() {} }; },
    async get(k, o) { let b = store.get(k); if (!b) return null; if (o && o.range) b = b.slice(o.range.offset, o.range.offset + o.range.length); return { arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) }; }, async delete(k) { store.delete(k); } };
  const env = { DB: d1(db), FILES, JOBS: { idFromName: n => n, get: () => ({ fetch: async () => new Response('ok') }) } };
  const deps = { getKey: async (e, n) => ({ elevenlabs: 'k', gemini: 'g' }[n] || ''), getConfig: async () => ({ models: { light: 'gemini-x', analyze: 'gemini-x' }, textOrder: 'gemini', sharedVocab: '' }), record: async () => {}, monthCost: async () => 0 };
  return { db, env, deps };
}
const call = (env, method, path, { body, bytes, uid = 'u1' } = {}) => { const url = new URL('https://api.test' + path);
  return handleLearnJobs(new Request(url, { method, ...(bytes ? { body: bytes } : body ? { body: JSON.stringify(body) } : {}) }), env, { id: uid, status: 'approved', role: 'user' }, url.pathname, url); };
async function run(env, deps, id, sttText, answer) {
  const real = globalThis.fetch;
  globalThis.fetch = async u => String(u).includes('elevenlabs') ? new Response(JSON.stringify({ language_code: 'zho', words: [{ text: sttText, type: 'word', start: 0, end: 30, speaker_id: 's' }] }), { status: 200 })
    : new Response('data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] }, finishReason: 'STOP' }], usageMetadata: {} }) + '\n\n', { status: 200, headers: { 'content-type': 'text/event-stream' } });
  try { let r = await runLearnJob(env, id, deps); for (let i = 0; i < 5 && r.retryIn; i++) r = await runLearnJob(env, id, deps); } finally { globalThis.fetch = real; }
}
async function make(env, over = {}, dir = 'same') {
  const bytes = wav(30);
  const text = JSON.stringify({ lang: 'zh', terms: ['分賜'], main: { meetingId: 'm1', fileId: 'f1' }, blocks: [{ seg: 1, a: A }], ...over });
  const r = await call(env, 'POST', '/translate/learn-jobs', { body: { dir, text, name: 'b.wav', mime: 'audio/wav', size: bytes.length, meetingId: 'p1' } });
  if (r.status !== 201) return r.status;
  const { id } = await r.json();
  await call(env, 'PUT', `/translate/learn-jobs/${id}/part?part=1`, { bytes }); await call(env, 'POST', `/translate/learn-jobs/${id}/complete`, { body: {} });
  return id;
}
test('後端：辨識 → 比對 → 結果留給前台取、錄音留着回聽；不進「待確認」規則，口譯學習清單也看不到', async () => {
  const { env, deps } = setup(); const id = await make(env);
  await run(env, deps, id, B, { items: [{ from: '這就是召會生活', to: '這就是正當的召會生活', kind: 'missing', conf: 0.95, why: '漏字' }] });
  const v = await (await call(env, 'GET', '/translate/learn-jobs/' + id)).json();
  assert.equal(v.status, 'done', JSON.stringify(v)); assert.equal(v.items.length, 1); assert.equal(v.items[0].auto, true); assert.ok(v.items[0].t2 > 15 && v.items[0].t2 <= 30, String(v.items[0].t2));
  assert.equal(env.FILES.store.has('learn/' + id), true);
  assert.equal((await (await call(env, 'GET', '/translate/learn-jobs?meeting=p1')).json()).jobs.length, 0);
  assert.equal((await (await call(env, 'GET', '/translate/learn-jobs?meeting=p1&kind=boost')).json()).jobs.length, 1);
  const c = await call(env, 'GET', `/translate/learn-jobs/${id}/clip?which=second&t=25`); assert.equal(c.status, 200); assert.match(c.headers.get('content-type'), /audio/);
  assert.ok((await c.arrayBuffer()).byteLength < 16000 * 21 + 100);
  assert.equal((await call(env, 'GET', `/translate/learn-jobs/${id}/clip?t=1`, { uid: 'u2' })).status, 404);
});
test('回聽主錄音：看得到那場聚會的人才行', async () => {
  const { env, db } = setup(); const id = await make(env);
  assert.equal((await call(env, 'GET', `/translate/learn-jobs/${id}/clip?which=main&t=3`)).status, 404);
  const ins = (t, o) => { const need = db.prepare(`PRAGMA table_info(${t})`).all().filter(c => c.notnull && c.dflt_value == null && !(c.name in o)); for (const c of need) o[c.name] = /INT|REAL/i.test(c.type) ? 1 : 'x'; const k = Object.keys(o); db.prepare(`INSERT INTO ${t} (${k}) VALUES (${k.map(() => '?')})`).run(...Object.values(o)); };
  const w = wav(30); env.FILES.store.set('main', w);
  ins('meetings', { id: 'm1', owner_id: 'u2', is_public: 0 }); ins('meeting_files', { id: 'f1', meeting_id: 'm1', kind: 'audio', r2_key: 'main', size: w.length, name: 'a.wav', mime: 'audio/wav' });
  assert.equal((await call(env, 'GET', `/translate/learn-jobs/${id}/clip?which=main&t=3`)).status, 404, '別人的私密聚會不能聽');
  db.prepare("UPDATE meetings SET owner_id = 'u1'").run();
  assert.equal((await call(env, 'GET', `/translate/learn-jobs/${id}/clip?which=main&t=3`)).status, 200);
});
test('選錯語言、選錯檔案：說清楚原因，不出結果；內容不對不收', async () => {
  const { env, deps } = setup();
  const a = await make(env); await run(env, deps, a, 'This is an English message about the church life and nothing else at all.', { items: [] });
  assert.match((await (await call(env, 'GET', '/translate/learn-jobs/' + a)).json()).error, /英文.*改選/);
  const b = await make(env); await run(env, deps, b, '今天股市大漲三百點成交量放大外資買超電子股領軍上攻收盤創下新高', { items: [] });
  assert.match((await (await call(env, 'GET', '/translate/learn-jobs/' + b)).json()).error, /選錯檔案/);
  assert.equal(await make(env, { blocks: [] }), 400); assert.equal(await make(env, { lang: 'fr' }), 400);
});
