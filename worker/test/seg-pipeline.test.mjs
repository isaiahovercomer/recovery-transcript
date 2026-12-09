// 真的切段：後端從 R2 的原檔切出小段 → gpt-transcribe（帶關鍵詞）→ 失敗換 Gemini 內嵌音訊 → 再不行退回整檔路線（OpenAI、Gemini 都用假的）
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { handlePipelines, runPipeline } from '../src/pipeline.js';
import { handleJobs, runJob } from '../src/jobs.js';
import { cleanKeywords, segRange, segJobSpec, segPrompt, openaiTranscribe, KEYWORDS_MAX } from '../src/seg-audio.js';
import { probeAudio, bytesSource } from '../../js/audio-slice.js';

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
const r2 = bytes => ({ get: async (key, opt = {}) => { const r = opt.range || { offset: 0, length: bytes.length }; const s = bytes.slice(r.offset, r.offset + r.length); return { size: bytes.length, arrayBuffer: async () => s.buffer.slice(s.byteOffset, s.byteOffset + s.byteLength), body: null }; } });
function setup(bytes, { name = 'a.wav', mime = 'audio/wav' } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  const kicks = [];
  const env = { DB: d1(db), FILES: r2(bytes), kicks, JOBS: { idFromName: n => n, get: () => ({ fetch: async (u, init) => { try { kicks.push(JSON.parse(init.body)); } catch { /* 帳本的請求 */ } return new Response('ok'); } }) } };
  db.prepare("INSERT INTO meetings (id, owner_id, title, is_public, created_at, updated_at) VALUES ('m1', 'u1', '測試', 0, 0, 0)").run();
  db.prepare("INSERT INTO meeting_files (id, meeting_id, kind, name, mime, size, r2_key, uploader_id, created_at) VALUES ('abcdef12', 'm1', 'audio', ?, ?, ?, 'k', 'u1', 0)").run(name, mime, bytes.length);
  return { db, env };
}
const mkDeps = keys => ({ getKey: async (env, name) => keys[name] || '', record: async (env, u, row) => { (mkDeps.rows = mkDeps.rows || []).push(row); }, getConfig: async () => ({ cap: 0, textOrder: 'gemini', geminiTier: '2', geminiAudio: true }), monthCost: async () => 0 });
const user = { id: 'u1', role: 'user', status: 'approved' };
const tpl = { kind: 'generate', model: 'gemini-pro', body: { contents: [{ parts: [{ file_data: { file_uri: '__ORIG_URI__', mime_type: '__ORIG_MIME__' } }, { text: '請聽寫 __FROM__ 到 __TO__' }] }] } };
const startBody = (extra = {}) => ({ label: '測試', name: '主日信息', type: 'message', localId: 'L9', cfg: { models: { light: 'gemini-light', analyze: 'gemini-pro' }, glossary: ['神聖的經綸', '分賜', '召會', '壞<詞>'] }, orig: { meetingId: 'm1', fileId: 'abcdef12', duration: 1, llm: tpl }, ...extra });
const sse = obj => new Response('data: ' + JSON.stringify(obj) + '\n\n', { status: 200 });
const reply = text => sse({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } });
const long = k => Array.from({ length: 220 }, (_, i) => `第${k}段第${i}句主耶穌是神聖的經綸。`).join('');
/** 11 分鐘、8kHz 單聲道的 WAV（靜音）：夠切成兩段 */
function wav(sec) {
  const sr = 8000, n = sr * sec, b = new Uint8Array(44 + n * 2), v = new DataView(b.buffer);
  const w = (o, s) => [...s].forEach((c, i) => { b[o + i] = c.charCodeAt(0); });
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  return b;
}
/** 假的 OpenAI／Gemini：log.openai 記每次語音辨識收到的欄位；openai(n) 決定第 n 次怎麼回 */
function fakeFetch(log, { openai = () => null, inline = () => null } = {}) {
  return async (url, init = {}) => {
    url = String(url);
    if (url.includes('api.line.me')) return new Response('{}', { status: 200 });
    if (url.includes('api.openai.com/v1/audio/transcriptions')) {
      const fd = init.body, file = fd.get('file');
      const seen = { model: fd.get('model'), prompt: fd.get('prompt'), keywords: fd.getAll('keywords[]'), languages: fd.getAll('languages[]'), name: file.name, type: file.type, size: file.size, auth: init.headers.Authorization };
      seen.info = await probeAudio(bytesSource(new Uint8Array(await file.arrayBuffer())));
      log.openai.push(seen);
      return openai(log.openai.length, seen) || new Response(JSON.stringify({ text: long(log.openai.length), languages: ['zh'] }), { status: 200 });
    }
    if (url.includes('streamGenerateContent')) {
      const b = JSON.parse(init.body);
      const part = b.contents[0].parts[0];
      if (part.inline_data) { log.inline.push({ mime: part.inline_data.mime_type, b64: part.inline_data.data.length, text: b.contents[0].parts[1].text, url }); return inline(log.inline.length) || reply(long('G' + log.inline.length)); }
      const sys = (b.systemInstruction && b.systemInstruction.parts[0].text) || '';
      if (sys.includes('"starts"')) return reply('{"starts":[2]}');
      if (sys.includes('"edits"')) return reply('{"edits":[]}');
      if (sys.includes('"verses"')) return reply('{"verses":[],"hymns":[],"books":[]}');
      return reply(part.text);
    }
    return new Response('not found', { status: 404 });
  };
}
const start = (env, body, conf) => handlePipelines(env, new Request('https://x/pipelines', { method: 'POST', body: JSON.stringify(body) }), user, '/pipelines', conf);
const view = async (env, id) => (await handlePipelines(env, new Request('https://x/pipelines/' + id), user, '/pipelines/' + id)).json();
/** 流程走一步、把排隊中的段落工作都跑完，直到整條結束 */
async function drain(env, db, id, deps) {
  for (let k = 0; k < 80; k++) {
    for (const j of db.prepare("SELECT id FROM jobs WHERE status = 'queued' AND kind = 'seg'").all()) await runJob(env, j.id, deps);
    const r = await runPipeline(env, id, deps);
    if (!r.retryIn) return k;
  }
  throw new Error('流程沒有結束');
}

test('關鍵詞整理、切段範圍、交辦內容', () => {
  assert.deepEqual(cleanKeywords([' 召會 ', '召會', '', 'a<b', '換\n行', 'x'.repeat(41), '分賜']), ['召會', '分賜']);
  assert.equal(cleanKeywords(Array.from({ length: 500 }, (_, i) => 'w' + i)).length, KEYWORDS_MAX);
  assert.deepEqual(segRange({ start: 300, dur: 300, overlap: 2 }), { start: 298, dur: 302 });
  assert.deepEqual(segRange({ start: 0, dur: 300, overlap: 2 }), { start: 0, dur: 300 }, '第一段前面沒有東西可以多帶');
  const spec = { type: 'message', name: '主日信息', cfg: { glossary: ['召會', '壞<詞>'] }, orig: { fileId: 'f1', llm: tpl } };
  const o = segJobSpec(spec, { i: 1, start: 300, dur: 300, overlap: 2 }, 'openai', {});
  assert.equal(o.kind, 'seg'); assert.equal(o.model, 'gpt-transcribe');
  assert.deepEqual(o.body, { fileId: 'f1', start: 298, dur: 302, provider: 'openai', prompt: segPrompt('message', '主日信息'), keywords: ['召會'], languages: ['zh-tw'] });
  const g = segJobSpec(spec, { i: 1, start: 300, dur: 300, overlap: 2 }, 'gemini', {});
  assert.equal(g.model, 'gemini-pro'); assert.equal(g.body.tpl, tpl); assert.ok(g.est > 302 * 32);
  assert.match(segPrompt('meeting', ''), /交通會議/);
});

test('OpenAI 拒絕太多關鍵詞：減半再試；金鑰無效、額度不足說清楚', async () => {
  const orig = globalThis.fetch; const sizes = [];
  try {
    globalThis.fetch = async (u, init) => { const n = init.body.getAll('keywords[]').length; sizes.push(n); return n > 30 ? new Response(JSON.stringify({ error: { message: 'Too many keywords.' } }), { status: 400 }) : new Response('{"text":"好"}', { status: 200 }); };
    const out = await openaiTranscribe('k', { bytes: new Uint8Array(10), mime: 'audio/mp4', ext: 'm4a', keywords: Array.from({ length: 100 }, (_, i) => '詞' + i) });
    assert.deepEqual(sizes, [100, 50, 25]); assert.equal(out.keywordsUsed, 25); assert.equal(out.text, '好');
    globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'Incorrect API key' } }), { status: 401 });
    await assert.rejects(() => openaiTranscribe('k', { bytes: new Uint8Array(10), mime: 'audio/mp4', ext: 'm4a' }), /金鑰無效/);
    globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'You exceeded your current quota', code: 'insufficient_quota' } }), { status: 429 });
    await assert.rejects(() => openaiTranscribe('k', { bytes: new Uint8Array(10), mime: 'audio/mp4', ext: 'm4a' }), e => /額度不足/.test(e.message) && !e.retry);
    globalThis.fetch = async () => new Response('{"error":{"message":"Rate limit reached. Please try again in 20s."}}', { status: 429 });
    await assert.rejects(() => openaiTranscribe('k', { bytes: new Uint8Array(10), mime: 'audio/mp4', ext: 'm4a' }), e => e.retry === true);
  } finally { globalThis.fetch = orig; }
});

test('真的切段：每段 5 分鐘、多帶前 2 秒，各段是真的小聲音檔，交給 gpt-transcribe，全部做完；不經過 Gemini Files', async () => {
  const bytes = wav(660), { db, env } = setup(bytes);
  const deps = mkDeps({ openai: 'sk-o', gemini: 'g-key' }); mkDeps.rows = [];
  const log = { openai: [], inline: [] };
  const orig = globalThis.fetch; globalThis.fetch = fakeFetch(log);
  try {
    const res = await start(env, startBody(), { geminiTier: '2', segMode: 'openai', geminiAudio: true });
    assert.equal(res.status, 200);
    const out = await res.json();
    assert.equal(out.duration, 660); assert.equal(out.durationSource, 'server');
    assert.deepEqual(out.chunks.map(c => [c.start, c.dur, c.overlap]), [[0, 300, 0], [300, 360, 2]]);
    assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name = 'gemini_files'").get(), undefined, '沒有把整個原檔交給 Gemini');
    await runPipeline(env, out.id, deps);
    const jobs = db.prepare('SELECT * FROM jobs ORDER BY rowid').all();
    assert.equal(jobs.length, 2);
    assert.deepEqual(jobs.map(j => [j.kind, j.model]), [['seg', 'gpt-transcribe'], ['seg', 'gpt-transcribe']]);
    assert.deepEqual([JSON.parse(jobs[1].body).start, JSON.parse(jobs[1].body).dur], [298, 362]);
    assert.deepEqual(env.kicks.filter(k => String(k.id).startsWith('j')).map(k => k.delay), [0, 2000], '各段錯開 2 秒送出');
    let v = await view(env, out.id);
    assert.deepEqual(v.prep, { status: 'done', seg: true }, '畫面不會卡在「把雲端原檔交給 AI」');
    assert.equal(v.orig.seg, 'openai');
    await drain(env, db, out.id, deps);
    v = await view(env, out.id);
    assert.equal(v.status, 'done', JSON.stringify(v.chunks.map(c => [c.stage, c.error])));
    assert.deepEqual(v.chunks.map(c => c.mode), ['seg', 'seg']);
    assert.ok(v.chunks[0].data.para && v.chunks[1].data.para);
    // 送給 OpenAI 的是真的一小段：可單獨播放的 wav，長度就是那一段；帶提示詞、關鍵詞、語言
    assert.equal(log.openai.length, 2);
    const [a, b] = log.openai;
    assert.equal(a.model, 'gpt-transcribe'); assert.equal(a.auth, 'Bearer sk-o'); assert.equal(a.name, 'segment.wav');
    assert.deepEqual(a.keywords, ['神聖的經綸', '分賜', '召會']); assert.deepEqual(a.languages, ['zh-tw']); assert.match(a.prompt, /繁體中文.*主日信息/);
    assert.ok(Math.abs(a.info.duration - 300) < 0.01); assert.ok(Math.abs(b.info.duration - 362) < 0.01);
    assert.ok(a.size < bytes.length / 2 + 100);
    assert.equal(log.inline.length, 0);
    // 只重做第 2 段：上一段不在這次的流程裏，就不多帶前 2 秒（否則接縫會重複幾個字）
    const redo = await (await start(env, startBody({ orig: { meetingId: 'm1', fileId: 'abcdef12', duration: 660, llm: tpl, chunks: [{ i: 1, start: 300, dur: 360, overlap: 2 }] } }), { geminiTier: '2', segMode: 'openai', geminiAudio: true })).json();
    assert.deepEqual(redo.chunks.map(c => [c.i, c.start, c.overlap]), [[1, 300, 0]]);
    await runPipeline(env, redo.id, deps);
    assert.equal(JSON.parse(db.prepare('SELECT body FROM jobs ORDER BY rowid DESC LIMIT 1').get().body).start, 300);
    const both = await (await start(env, startBody({ localId: 'L11', orig: { meetingId: 'm1', fileId: 'abcdef12', duration: 660, llm: tpl, chunks: [{ i: 0, start: 0, dur: 300, overlap: 0, raw: '上一段已經有逐字稿。' }, { i: 1, start: 300, dur: 360, overlap: 2 }] } }), { geminiTier: '2', segMode: 'openai', geminiAudio: true }));
    assert.equal(both.status, 409, '同一段錄音同一時間範圍還在處理，不會重複開始');
    // 用量：依錄音長度記（秒）
    const segRows = mkDeps.rows.filter(r => r.kind === 'seg');
    assert.deepEqual(segRows.map(r => [r.provider, r.model, r.inTok]), [['openai', 'gpt-transcribe', 300], ['openai', 'gpt-transcribe', 362]]);
  } finally { globalThis.fetch = orig; }
});

test('OpenAI 失敗 → 這一段自動換 Gemini 內嵌音訊重聽；兩家都失敗 → 退回整檔路線', async () => {
  const bytes = fx('seg-tail.m4a'), { db, env } = setup(bytes, { name: 'a.m4a', mime: 'audio/mp4' });
  const deps = mkDeps({ openai: 'sk-o', gemini: 'g-key' });
  const log = { openai: [], inline: [] };
  const orig = globalThis.fetch;
  try {
    globalThis.fetch = fakeFetch(log, { openai: () => new Response(JSON.stringify({ error: { message: 'Incorrect API key' } }), { status: 401 }) });
    const out = await (await start(env, startBody(), { geminiTier: '2', segMode: 'openai', geminiAudio: true })).json();
    assert.equal(out.chunks.length, 1); assert.ok(Math.abs(out.duration - 24) < 0.2);
    await drain(env, db, out.id, deps);
    let v = await view(env, out.id);
    assert.equal(v.status, 'done', JSON.stringify(v.chunks.map(c => [c.stage, c.error])));
    assert.match(v.chunks[0].data.flags.raw0, /換另一個辨識引擎/);
    assert.equal(log.openai.length, 1); assert.equal(log.inline.length, 1);
    assert.equal(log.inline[0].mime, 'audio/mp4'); assert.match(log.inline[0].text, /00:00 到 00:24/); assert.match(log.inline[0].url, /models\/gemini-pro:/);
    assert.ok(log.inline[0].b64 > 20000, '音訊內嵌在請求裏');
    assert.deepEqual(db.prepare('SELECT kind, model, status FROM jobs ORDER BY rowid').all().map(j => [j.kind, j.model, j.status]), [['seg', 'gpt-transcribe', 'error'], ['seg', 'gemini-pro', 'done']]);

    // 兩家都失敗：退回整檔路線（這時才把原檔交給 Gemini Files）
    globalThis.fetch = fakeFetch(log, { openai: () => new Response('{"error":{"message":"bad"}}', { status: 400 }), inline: () => new Response('{"error":{"message":"Invalid audio"}}', { status: 400 }) });
    const out2 = await (await start(env, startBody({ localId: 'L10' }), { geminiTier: '2', segMode: 'gemini', geminiAudio: true })).json();
    for (let k = 0; k < 6; k++) { for (const j of db.prepare("SELECT id FROM jobs WHERE status = 'queued' AND kind = 'seg'").all()) await runJob(env, j.id, deps); await runPipeline(env, out2.id, deps); }
    v = await view(env, out2.id);
    assert.equal(v.orig.seg, 'gemini');
    assert.match(v.chunks[0].data.flags.raw0, /改用整檔方式重聽/);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM gemini_files WHERE file_id = 'abcdef12'").get().c, 1, '開始把原檔交給 Gemini');
    assert.notEqual(v.prep.status, 'done');
    db.prepare("UPDATE gemini_files SET status = 'done', uri = 'https://g/files/zz', mime = 'audio/mp4', expires_at = ? WHERE file_id = 'abcdef12'").run(Date.now() + 40 * 3600e3);
    await runPipeline(env, out2.id, deps);
    const last = db.prepare('SELECT kind, body FROM jobs ORDER BY rowid DESC LIMIT 1').get();
    assert.equal(last.kind, 'generate'); assert.equal(JSON.parse(last.body).contents[0].parts[0].file_data.file_uri, 'https://g/files/zz');
  } finally { globalThis.fetch = orig; }
});

test('交通會議只用 Gemini（要分辨發言者）；切不了的格式與沒開切段時照舊走整檔路線；前台不能自己交辦段落工作', async () => {
  const orig = globalThis.fetch; const log = { openai: [], inline: [] };
  globalThis.fetch = fakeFetch(log);
  try {
    const { db, env } = setup(fx('seg-cbr.mp3'), { name: 'a.mp3', mime: 'audio/mpeg' });
    const deps = mkDeps({ openai: 'sk-o', gemini: 'g-key' });
    const out = await (await start(env, startBody({ type: 'meeting' }), { geminiTier: '1', segMode: 'openai', geminiAudio: true })).json();
    await drain(env, db, out.id, deps);
    assert.equal(log.openai.length, 0); assert.equal(log.inline.length, 1); assert.equal(log.inline[0].mime, 'audio/mp3');
    assert.equal((await view(env, out.id)).orig.seg, 'gemini');

    // WebM：切不了 → 沒有 seg，馬上開始把原檔交給 Gemini（原本的行為）
    const webm = new Uint8Array(4000); webm.set([0x1a, 0x45, 0xdf, 0xa3]);
    const w = setup(webm, { name: 'a.webm', mime: 'audio/webm' });
    const res = await start(w.env, startBody({ orig: { meetingId: 'm1', fileId: 'abcdef12', duration: 700, llm: tpl } }), { geminiTier: '2', segMode: 'openai', geminiAudio: true });
    const o2 = await res.json();
    assert.equal(o2.durationSource, 'client');
    assert.equal((await view(w.env, o2.id)).orig.seg, undefined);
    assert.equal(w.db.prepare('SELECT COUNT(*) AS c FROM gemini_files').get().c, 1);
    // 沒開：同一個 mp3 也走整檔路線
    const off = setup(fx('seg-cbr.mp3'), { name: 'a.mp3', mime: 'audio/mpeg' });
    const o3 = await (await start(off.env, startBody({ orig: { meetingId: 'm1', fileId: 'abcdef12', duration: 24, llm: tpl } }), { geminiTier: '2', geminiAudio: true })).json();
    assert.equal((await view(off.env, o3.id)).orig.seg, undefined);
    // 前台直接 POST /jobs kind=seg：拒絕
    const bad = await handleJobs(env, new Request('https://x/jobs', { method: 'POST', body: JSON.stringify({ kind: 'seg', model: 'gpt-transcribe', body: { contents: [], fileId: 'abcdef12' } }) }), user, '/jobs');
    assert.equal(bad.status, 400);
  } finally { globalThis.fetch = orig; }
});
