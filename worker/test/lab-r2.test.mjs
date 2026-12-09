// 1.32.0：lab.js stt 模式的 spec.r2Key（lab-test/ 底下的測試物件）與 spec.via（endpoint／whole）。R2、fetch、env.AI 都是假的
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { runLab, startLab, handleAdminLab, sweepLab, labR2Key, labRanges, LAB_RANGES } from '../src/lab.js';
import { setSetting } from '../src/secrets.js';

const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const fx = name => new Uint8Array(readFileSync(new URL('./fixtures/' + name, import.meta.url)));
function d1(db) {
  const runWith = (sql, args) => ({
    async first() { return db.prepare(sql).get(...args) || null; },
    async all() { return { results: db.prepare(sql).all(...args) }; },
    async run() { const info = db.prepare(sql).run(...args); return { success: true, meta: { changes: info.changes || 0 } }; },
  });
  return { prepare(sql) { return { ...runWith(sql, []), bind: (...args) => runWith(sql, args) }; }, async batch(stmts) { const out = []; for (const s of stmts) out.push(await s.run()); return out; } };
}
/** 假的 R2：只有 objects 裏的物件；記下讀了哪些 key */
function r2(objects, reads) {
  return { get: async (key, opt = {}) => {
    reads.push(key);
    const bytes = objects[key]; if (!bytes) return null;
    const r = opt.range || { offset: 0, length: bytes.length }; const s = bytes.slice(r.offset, r.offset + r.length);
    return { size: bytes.length, arrayBuffer: async () => s.buffer.slice(s.byteOffset, s.byteOffset + s.byteLength), body: null };
  } };
}
const SIMP = '主耶稣是神圣的经纶的中心，召会是基督的身体。';
const WEBM = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, ...new Array(200).fill(7)]);
function setup(objects = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  const log = [], reads = [], rows = [];
  const env = { DB: d1(db), FILES: r2(objects, reads), ELEVENLABS_API_KEY: 'el-test',
    JOBS: { idFromName: n => n, get: () => ({ fetch: async () => new Response('ok') }) },
    AI: { run: async model => { log.push('ai:' + model); return { text: '这是召会的经纶。', transcription_info: { duration: 24 } }; } } };
  db.prepare("INSERT INTO users (id, name, status, role, created_at) VALUES ('u0', '一般人', 'approved', 'user', 1), ('u1', '管理者', 'approved', 'admin', 2)").run();
  const deps = { getKey: async (e, n) => (n === 'elevenlabs' ? String(e.ELEVENLABS_API_KEY || '') : ''), record: async (e, u, row) => { rows.push({ uid: u.id, ...row }); },
    getConfig: async () => ({ cap: 0, models: { analyze: 'gemini-pro' }, sharedVocab: '召會', geminiAudio: true }), monthCost: async () => 0 };
  return { db, env, log, reads, rows, deps };
}
function scribeFetch(log) {
  return async (url, init = {}) => {
    url = String(url); log.push(url);
    if (url === 'https://api.elevenlabs.io/v1/speech-to-text') {
      log.push('scribe:' + init.body.get('file').size + ':' + init.body.get('diarize'));
      // 每個字隔 1.2 秒：0～15 秒是前 13 個字，其後是第二段
      const words = [...SIMP].map((t, i) => ({ text: t, type: 'word', start: i * 1.2, end: i * 1.2 + 1, speaker_id: 'speaker_0' }));
      return new Response(JSON.stringify({ language_code: 'zho', words }), { status: 200, headers: { 'character-cost': '30' } });
    }
    return new Response('not found', { status: 404 });
  };
}
async function drain(env, id, deps) { for (let k = 0; k < 6; k++) { const r = await runLab(env, id, deps); if (!r.retryIn) return; } throw new Error('實驗沒有結束'); }
const withFetch = async (f, fn) => { const orig = globalThis.fetch; globalThis.fetch = f; try { return await fn(); } finally { globalThis.fetch = orig; } };
const lastRun = async env => (await handleAdminLab(env, { method: 'GET' })).runs[0];
const noPaid = log => assert.equal(log.some(x => /googleapis|openai\.com/.test(x)), false, '不呼叫 Gemini／OpenAI');

test('r2Key：一定要 lab-test/ 開頭、副檔名 webm/ogg/m4a/mp3/wav；不合格就拒絕', async () => {
  assert.deepEqual(labR2Key('lab-test/a.WebM'), { key: 'lab-test/a.WebM', ext: 'webm', mime: 'audio/webm' });
  assert.equal(labR2Key('lab-test/x/b.m4a').mime, 'audio/mp4');
  assert.equal(labR2Key('lab-test/b.mp3').mime, 'audio/mpeg');
  for (const bad of ['meetings/m1/a.m4a', 'lab-test/', 'Lab-test/a.m4a', '/lab-test/a.m4a', 'lab-test/a.flac', 'lab-test/a', 42, null]) assert.throws(() => labR2Key(bad), e => e.status === 400, String(bad));
  const { db, env } = setup();
  await assert.rejects(startLab(env, { mode: 'stt', r2Key: 'meetings/m1/secret.m4a' }), /lab-test\//);
  await assert.rejects(startLab(env, { mode: 'stt', r2Key: 'lab-test/a.flac' }), /副檔名/);
  await assert.rejects(startLab(env, { r2Key: 'lab-test/a.m4a' }), /mode=stt/);
  await assert.rejects(startLab(env, { mode: 'stt', via: 'gemini' }), /endpoint 或 whole/);
  await assert.rejects(startLab(env, { mode: 'stt', via: 'whole' }), /要指定 r2Key/);
  // 管理後台 POST：丟 status 400（index.js 轉成 400 回應）
  await assert.rejects(handleAdminLab(env, { method: 'POST' }, { mode: 'stt', r2Key: '../x.m4a' }), e => e.status === 400);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM lab_runs').get().n, 0, '被拒絕的沒有排進去');
  // lab:queue：被拒絕也留一筆 error，看得到原因
  await setSetting(env, 'lab:queue', '{"mode":"stt","r2Key":"meetings/m1/a.m4a"}');
  await sweepLab(env);
  const row = db.prepare('SELECT status, result, summary FROM lab_runs').get();
  assert.equal(row.status, 'error'); assert.match(JSON.parse(row.summary).rejected, /lab-test\//); assert.equal(JSON.parse(row.result).pick.ok, false);
  // ranges
  assert.deepEqual(labRanges([[0, 10], { start: 10, dur: 20 }, [5, 1], 'x']), [{ i: 0, start: 0, dur: 10 }, { i: 1, start: 10, dur: 20 }]);
  assert.equal(labRanges('x'), null); assert.equal(labRanges([]), null);
});

test('r2Key 物件不在 R2：pick 失敗，不送任何辨識', async () => {
  const { env, log, deps } = setup({});
  await withFetch(scribeFetch(log), async () => {
    const id = await startLab(env, { mode: 'stt', r2Key: 'lab-test/none.m4a', via: 'endpoint' });
    await drain(env, id, deps);
  });
  const run = await lastRun(env);
  assert.equal(run.status, 'error'); assert.match(run.result.pick.error, /沒有這個測試物件/);
  assert.equal(log.length, 0);
});

test('via=endpoint：組成和瀏覽器一樣的請求交給 /stt/transcribe 的處理函式；只跑 s1、記帳和端點同一筆（kind=transcribe、管理者）', async () => {
  const bytes = fx('seg-tail.m4a');
  const { db, env, log, reads, rows, deps } = setup({ 'lab-test/a.m4a': bytes });
  await withFetch(scribeFetch(log), async () => {
    const id = await startLab(env, { mode: 'stt', r2Key: 'lab-test/a.m4a', via: 'endpoint', meeting: 1, ranges: [[0, 5]] });
    assert.deepEqual(JSON.parse(db.prepare('SELECT spec FROM lab_runs').get().spec), { mode: 'stt', sec: 40, r2Key: 'lab-test/a.m4a', via: 'endpoint', meeting: 1 });
    await drain(env, id, deps);
  });
  const run = await lastRun(env), r = run.result, s = run.summary;
  assert.equal(run.status, 'done');
  assert.ok(reads.every(k => k === 'lab-test/a.m4a'), '只讀測試物件');
  assert.deepEqual(log.filter(x => /^https?:/.test(x)), ['https://api.elevenlabs.io/v1/speech-to-text']); noPaid(log);
  assert.equal(log.find(x => x.startsWith('scribe:')), `scribe:${bytes.length}:true`, '整個物件送出；meeting=1 分辨發言者');
  assert.equal(r.pick.r2Key, 'lab-test/a.m4a'); assert.equal(r.pick.mime, 'audio/mp4'); assert.equal(r.pick.bytes, bytes.length); assert.equal(r.pick.via, 'endpoint');
  assert.equal(r.s2, undefined, '不跑 s2');
  assert.deepEqual([r.s1.engine, r.s1.ok, r.s1.provider, r.s1.model, r.s1.flag], ['endpoint', true, 'scribe', 'scribe_v3', undefined]);
  assert.match(r.s1.text, /^@spk_1：主耶穌是神聖的經綸/); assert.equal(r.s1.simplified, 0); assert.ok(r.s1.rawSimplified >= 6);
  assert.deepEqual(r.s1.credits, { 'character-cost': '30' }); assert.equal(r.fallback, undefined);
  assert.deepEqual(rows.map(x => [x.uid, x.provider, x.model, x.kind, x.inTok, x.extra]), [['u1', 'elevenlabs', 'scribe_v3', 'transcribe', r.s1.billedSec, bytes.length]]);
  assert.ok(r.s1.billedSec > 0);
  assert.equal(s.via, 'endpoint'); assert.equal(s.s1.provider, 'scribe'); assert.equal(s.file.r2, 1);
  const flat = JSON.stringify(s);
  for (const secret of ['主耶穌', 'lab-test', 'character-cost']) assert.equal(flat.includes(secret), false, '摘要不能含 ' + secret);
});

test('via=endpoint＋forceFail：和 STT_FORCE_FAIL=scribe 一樣，Scribe 不送、端點換成 Cloudflare Whisper', async () => {
  const { env, log, rows, deps } = setup({ 'lab-test/b.webm': WEBM });
  await withFetch(scribeFetch(log), async () => {
    const id = await startLab(env, { mode: 'stt', r2Key: 'lab-test/b.webm', via: 'endpoint', forceFail: 'scribe' });
    await drain(env, id, deps);
  });
  const run = await lastRun(env), r = run.result;
  assert.equal(run.status, 'done');
  assert.equal(log.filter(x => /^https?:/.test(x)).length, 0, 'ElevenLabs 一次都沒送');
  assert.deepEqual(log, ['ai:@cf/openai/whisper-large-v3-turbo']);
  assert.equal(env.STT_FORCE_FAIL, undefined, '沒有改到真的 env');
  assert.equal(r.pick.kind, 'webm'); assert.equal(r.pick.dur, 0, 'WebM 讀不出長度');
  assert.deepEqual([r.s1.ok, r.s1.forced, r.s1.provider, r.s1.model], [true, true, 'cfwhisper', 'cf-whisper-large-v3-turbo']);
  assert.match(r.s1.flag, /Scribe 失敗.*強制失敗.*改用 Cloudflare Whisper/);
  assert.equal(r.s1.text, '這是召會的經綸。'); assert.equal(r.s1.simplified, 0); assert.ok(r.s1.rawSimplified >= 3);
  assert.equal(r.fallback, 'cfwhisper'); assert.equal(run.summary.fellBack, 1); assert.equal(run.summary.s1.flagged, 1);
  // 讀不出長度：不說 sec，計費秒數用辨識回來的長度
  assert.deepEqual(rows.map(x => [x.uid, x.provider, x.kind, x.inTok]), [['u1', 'cloudflare', 'transcribe', 24]]);
});

test('via=whole：整個物件送 Scribe（wholeScribe），依兩個假段落 0–15／15–30 秒分段、簡轉繁；記帳照整檔路線', async () => {
  const { db, env, log, rows, deps } = setup({ 'lab-test/c.webm': WEBM });
  await withFetch(scribeFetch(log), async () => {
    const id = await startLab(env, { mode: 'stt', r2Key: 'lab-test/c.webm', via: 'whole' });
    assert.deepEqual(JSON.parse(db.prepare('SELECT spec FROM lab_runs').get().spec), { mode: 'stt', sec: 40, r2Key: 'lab-test/c.webm', via: 'whole' });
    await drain(env, id, deps);
  });
  const run = await lastRun(env), r = run.result;
  assert.equal(run.status, 'done'); noPaid(log);
  assert.equal(log.find(x => x.startsWith('scribe:')), `scribe:${WEBM.length}:true`);
  assert.equal(log.some(x => x.startsWith('ai:')), false, '不跑 s2'); assert.equal(r.s2, undefined);
  assert.deepEqual([r.s1.engine, r.s1.via, r.s1.ok, r.s1.provider, r.s1.model], ['scribe', 'whole', true, 'scribe', 'scribe_v3']);
  assert.deepEqual(r.s1.parts.map(p => [p.i, p.start, p.dur]), LAB_RANGES.map(x => [x.i, x.start, x.dur]));
  assert.equal(r.s1.parts[0].text, '主耶穌是神聖的經綸的中心，');
  assert.equal(r.s1.parts[1].text, '召會是基督的身體。');
  assert.ok(r.s1.parts.every(p => p.simplified === 0), '各段都已轉繁體');
  assert.deepEqual(r.s1.parts.map(p => p.rawSimplified), [4, 2], 'Scribe 原始輸出是簡體（稣圣经纶／会体）');
  assert.equal(r.s1.rawSimplified, 6); assert.deepEqual(r.s1.credits, { 'character-cost': '30' });
  assert.deepEqual(rows.map(x => [x.uid, x.provider, x.model, x.kind, x.inTok, x.extra]), [['u1', 'elevenlabs', 'scribe_v3', 'seg', 26, WEBM.length]]);
  assert.match(rows[0].ref, /^lab:x[0-9a-f]+:s1:/);
  assert.deepEqual(run.summary.s1.parts, [{ han: 12, simplified: 0, rawSimplified: 4 }, { han: 8, simplified: 0, rawSimplified: 2 }]);
  assert.equal(JSON.stringify(run.summary).includes('主耶穌'), false);
});

test('via=whole：spec.ranges 覆蓋預設；forceFail 直接回失敗、不送也不記帳', async () => {
  const a = setup({ 'lab-test/d.m4a': fx('seg-tail.m4a') });
  await withFetch(scribeFetch(a.log), async () => {
    const id = await startLab(a.env, { mode: 'stt', r2Key: 'lab-test/d.m4a', via: 'whole', ranges: [[0, 6], [6, 100]] });
    await drain(a.env, id, a.deps);
  });
  const r = (await lastRun(a.env)).result;
  assert.deepEqual(r.s1.parts.map(p => [p.start, p.dur, p.text]), [[0, 6, '主耶穌是神'], [6, 94, '聖的經綸的中心，召會是基督的身體。']]);

  const b = setup({ 'lab-test/e.m4a': fx('seg-tail.m4a') });
  await withFetch(scribeFetch(b.log), async () => {
    const id = await startLab(b.env, { mode: 'stt', r2Key: 'lab-test/e.m4a', via: 'whole', forceFail: 'scribe' });
    await drain(b.env, id, b.deps);
  });
  const run = await lastRun(b.env);
  assert.equal(run.status, 'done');
  assert.deepEqual([run.result.s1.ok, run.result.s1.forced, run.result.s1.via], [false, true, 'whole']); assert.match(run.result.s1.error, /強制失敗/);
  assert.equal(b.log.length, 0); assert.equal(b.rows.length, 0);
  assert.deepEqual(run.summary.s1, { ok: false, forced: true });
});

test('沒有 via、有 r2Key：照舊 s1(Scribe)→s2(CF)，只是改用測試物件', async () => {
  const bytes = fx('seg-tail.m4a');
  const { env, log, reads, rows, deps } = setup({ 'lab-test/f.m4a': bytes });
  await withFetch(scribeFetch(log), async () => {
    const id = await startLab(env, { mode: 'stt', r2Key: 'lab-test/f.m4a' });
    await drain(env, id, deps);
  });
  const run = await lastRun(env), r = run.result;
  assert.equal(run.status, 'done'); noPaid(log);
  assert.ok(reads.every(k => k === 'lab-test/f.m4a'));
  assert.equal(r.s1.engine, 'scribe'); assert.equal(r.s1.ok, true); assert.equal(r.s2.engine, 'cfwhisper'); assert.equal(r.s2.ok, true);
  assert.deepEqual(rows.map(x => [x.uid, x.provider, x.kind]), [['u1', 'elevenlabs', 'lab'], ['u1', 'cloudflare', 'lab']]);
});
