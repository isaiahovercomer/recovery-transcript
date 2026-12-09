// v0.30.12：只有整篇每一段都真的有文字才發「逐字稿完成」；部分處理不發；同一篇不重複通知、不重複開始；太短的錄音不自動辨識（Gemini、LINE 都用假的）
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { handlePipelines, runPipeline } from '../src/pipeline.js';
import { MIN_AUTO_SEC, normalizePiece, coversWholePiece, chunkReallyDone, judgeFinish, notifyText } from '../src/pipeline-notify.js';
import { encrypt, setSetting } from '../src/secrets.js';

const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const MASTER_KEY = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');

function d1(db) {
  const runWith = (sql, args) => ({
    async first() { return db.prepare(sql).get(...args) || null; },
    async all() { return { results: db.prepare(sql).all(...args) }; },
    async run() { const info = db.prepare(sql).run(...args); return { success: true, meta: { changes: info.changes || 0 } }; },
  });
  return {
    prepare(sql) { return { ...runWith(sql, []), bind: (...args) => runWith(sql, args) }; },
    async batch(stmts) { const out = []; for (const s of stmts) out.push(await s.run()); return out; },
  };
}
function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  const kicks = [];
  const env = {
    DB: d1(db), MASTER_KEY,
    JOBS: { idFromName: n => n, get: id => ({ fetch: async () => { kicks.push(id); return new Response('ok'); } }) },
  };
  return { db, env, kicks };
}
const deps = {
  getKey: async (env, name) => (name === 'gemini' ? 'test-key' : ''),
  record: async () => {},
  getConfig: async () => ({ cap: 0, geminiAudio: true }),
  monthCost: async () => 0,
};
const sse = obj => new Response('data: ' + JSON.stringify(obj) + '\n\n', { status: 200 });
const reply = text => sse({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } });

function fakeFetch(log) {
  return async (url, init = {}) => {
    url = String(url);
    if (url.includes('api.line.me')) { log.line.push(JSON.parse(init.body)); return new Response('{}', { status: 200 }); }
    if (url.includes('streamGenerateContent')) {
      const b = JSON.parse(init.body);
      const sys = (b.systemInstruction && b.systemInstruction.parts[0].text) || '';
      const user = b.contents[0].parts[0].text;
      log.gemini.push(sys.slice(0, 20));
      if (sys.includes('"starts"')) return reply('{"starts":[2]}');
      if (sys.includes('"edits"')) return reply(JSON.stringify({ edits: [{ from: '主耶穌', to: '主耶穌基督', why: '測試' }] }));
      if (sys.includes('"verses"')) return reply('{"verses":[],"hymns":[],"books":[]}');
      return reply(user.replace('嗯，', '')); // 去贅字
    }
    return new Response('not found', { status: 404 });
  };
}
async function drain(env, id, { completeJobs } = {}) {
  for (let k = 0; k < 60; k++) {
    if (completeJobs) completeJobs();
    const r = await runPipeline(env, id, deps);
    if (!r.retryIn) return k;
  }
  throw new Error('流程沒有結束');
}


function wav(sec) {
  const sr = 8000, n = sr * sec, b = new Uint8Array(44 + n * 2), v = new DataView(b.buffer);
  const w = (o, s) => [...s].forEach((c, i) => { b[o + i] = c.charCodeAt(0); });
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  return b;
}
function box(type, payload) { const b = new Uint8Array(8 + payload.length); new DataView(b.buffer).setUint32(0, b.length); for (let i = 0; i < 4; i++) b[4 + i] = type.charCodeAt(i); b.set(payload, 8); return b; }
function m4a(sec) {
  const mvhd = new Uint8Array(100); const dv = new DataView(mvhd.buffer); dv.setUint32(12, 1000); dv.setUint32(16, Math.round(sec * 1000));
  const ftyp = box('ftyp', new Uint8Array(16)), mdat = box('mdat', new Uint8Array(5000)), moov = box('moov', box('mvhd', mvhd));
  const out = new Uint8Array(ftyp.length + mdat.length + moov.length); out.set(ftyp, 0); out.set(mdat, ftyp.length); out.set(moov, ftyp.length + mdat.length); // moov 在檔尾
  return out;
}
const r2 = bytes => ({ get: async (key, opt = {}) => { const r = opt.range || { offset: 0, length: bytes.length }; const s = bytes.slice(r.offset, r.offset + r.length); return { size: bytes.length, arrayBuffer: async () => s.buffer.slice(s.byteOffset, s.byteOffset + s.byteLength), body: null }; } });


test('整篇有沒有湊滿：先前已完成的段落＋這次處理的段落', () => {
  const spec = (chunks, piece) => ({ chunks, orig: { duration: 1000, ...(piece ? { piece } : {}) } });
  assert.equal(coversWholePiece({ chunks: [{ i: 0, start: 0, dur: 5 }] }), true, '舊流程（沒有 orig）維持原本行為');
  assert.equal(coversWholePiece(spec([{ i: 0 }], { total: 5, done: [] })), false, '只做第 1 段：不是整篇');
  assert.equal(coversWholePiece(spec([{ i: 1 }, { i: 2 }, { i: 3 }, { i: 4 }], { total: 5, done: [0] })), true);
  assert.equal(coversWholePiece(spec([{ i: 1 }, { i: 2 }, { i: 3 }, { i: 4 }], { total: 5, done: [] })), false, '第 1 段沒人做');
  assert.equal(coversWholePiece(spec([{ i: 0, start: 0, dur: 500 }, { i: 1, start: 500, dur: 500 }])), true, '沒有整篇資訊：用時間範圍');
  assert.equal(coversWholePiece(spec([{ i: 1, start: 500, dur: 500 }])), false);
  assert.deepEqual(normalizePiece({ total: 5, done: [0, 0, 9, -1, '2'] }), { total: 5, done: [0, 2] });
  assert.equal(normalizePiece({ total: 0 }), null);
  assert.equal(MIN_AUTO_SEC, 10);
});

test('判斷做完：done 但分段文字是空的不算；全部失敗是 fail；部分失敗是 warn；只做一部分是 partial', () => {
  const row = (i, stage, para) => ({ i, stage, data: JSON.stringify(para == null ? {} : { para }) });
  const full = { chunks: [{ i: 0 }, { i: 1 }], orig: { duration: 400, piece: { total: 2, done: [] } } };
  assert.equal(chunkReallyDone(row(0, 'done', '有字')), true);
  assert.equal(chunkReallyDone(row(0, 'done', '  ')), false);
  assert.equal(chunkReallyDone(row(0, 'clean', '有字')), false);
  assert.equal(judgeFinish(full, [row(0, 'done', 'a'), row(1, 'done', 'b')]).kind, 'complete');
  assert.deepEqual(judgeFinish(full, [row(0, 'done', 'a'), row(1, 'done', '')]), { kind: 'warn', badIdx: [1], status: 'done' });
  assert.equal(judgeFinish(full, [row(0, 'error'), row(1, 'error')]).kind, 'fail');
  assert.equal(judgeFinish(full, [row(0, 'error'), row(1, 'error')]).status, 'error');
  const part = { chunks: [{ i: 0 }], orig: { duration: 5106, piece: { total: 25, done: [] } } };
  assert.equal(judgeFinish(part, [row(0, 'done', 'a')]).kind, 'partial');
  const t = notifyText({ kind: 'complete', label: 'X', spec: full, n: 2, link: 'L' });
  assert.match(t, /✅ 逐字稿完成：X/); assert.match(t, /每一段都有逐字稿/);
  assert.match(notifyText({ kind: 'warn', label: 'X', spec: full, n: 2, badIdx: [1, 3], link: 'L' }), /^⚠ .*第 2、4 段沒有成功/s);
  assert.doesNotMatch(notifyText({ kind: 'fail', label: 'X', spec: full, n: 2, link: 'L' }), /✅/);
});

async function fixture(sec) {
  const { db, env } = setup();
  const log = { gemini: [], line: [] };
  const bytes = m4a(sec);
  env.FILES = r2(bytes);
  await setSetting(env, 'notify:lineToken', await encrypt(env, 'line-token'));
  db.prepare("INSERT INTO identities (provider, sub, user_id, created_at) VALUES ('line', 'U123', 'u1', 0)").run();
  db.prepare("INSERT INTO meetings (id, owner_id, title, is_public, created_at, updated_at) VALUES ('m1', 'u1', '測試', 1, 0, 0)").run();
  db.prepare("INSERT INTO meeting_files (id, meeting_id, kind, name, mime, size, r2_key, uploader_id, created_at) VALUES ('abcdef12', 'm1', 'audio', 'a.m4a', 'audio/mp4', ?, 'k', 'u1', 0)").run(bytes.length);
  const user = { id: 'u1', role: 'user', status: 'approved' };
  const tpl = { kind: 'generate', model: 'gemini-pro', body: { contents: [{ parts: [{ file_data: { file_uri: '__ORIG_URI__', mime_type: '__ORIG_MIME__' } }, { text: '請聽寫 __FROM__ 到 __TO__' }] }] } };
  const post = orig => handlePipelines(env, new Request('https://x/pipelines', { method: 'POST', body: JSON.stringify({ label: '第三篇', name: '第三篇', type: 'message', localId: 'L9', cfg: { models: { light: 'gemini-light', analyze: 'gemini-pro' } }, orig: { meetingId: 'm1', fileId: 'abcdef12', duration: sec, llm: tpl, ...orig } }) }), user, '/pipelines', { geminiAudio: true });
  const good = Array.from({ length: 100 }, (_, k) => `嗯，第${k}句主耶穌是神聖的經綸。`).join('');
  const finish = id => drain(env, id, { completeJobs: () => {
    db.prepare("UPDATE gemini_files SET status = 'done', uri = 'https://g/files/zz', mime = 'video/mp4', expires_at = ? WHERE file_id = 'abcdef12'").run(Date.now() + 40 * 3600e3);
    db.prepare("UPDATE jobs SET status = 'done', result = ? WHERE status <> 'done'").run(good);
  } });
  return { db, env, log, post, finish };
}

test('v0.30.12：太短的錄音（誤錄的 2 秒）自動開始會被擋下，手動開始仍可以；不建立流程、不發 LINE', async () => {
  const { db, log, post } = await fixture(2);
  const orig = globalThis.fetch; globalThis.fetch = fakeFetch(log);
  try {
    const auto = await post({ auto: true });
    assert.equal(auto.status, 400);
    const body = await auto.json();
    assert.equal(body.error.code, 'too_short');
    assert.match(body.error.message, /只有 2 秒/);
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM pipelines').get().c, 0);
    const manual = await post({});
    assert.equal(manual.status, 200, '使用者自己按「開始轉逐字稿」仍然可以');
    assert.equal(log.line.length, 0);
  } finally { globalThis.fetch = orig; }
});

test('v0.30.12：只處理第 1 段不發「完成」；剩下的段落做完湊滿整篇才發一次；同一條不會重複通知', async () => {
  const { db, env, log, post, finish } = await fixture(840);   // 840 秒，每段最長 210 秒 → 4 段
  const orig = globalThis.fetch; globalThis.fetch = fakeFetch(log);
  try {
    const a = await post({ chunks: [{ i: 0, start: 0, dur: 210 }], piece: { total: 4, done: [] } });
    assert.equal(a.status, 200);
    const idA = (await a.json()).id;
    // 第一條還在跑時，再開一條時間重疊的：被擋下，並告訴前台接哪一條
    const dup = await post({ chunks: [{ i: 0, start: 0, dur: 210 }], piece: { total: 4, done: [] } });
    assert.equal(dup.status, 409);
    const dupBody = await dup.json();
    assert.equal(dupBody.error.code, 'already_running'); assert.equal(dupBody.error.id, idA);
    await finish(idA);
    assert.equal(log.line.length, 0, '只做了第 1 段，不能說整篇完成');
    const vA = await (await handlePipelines(env, new Request('https://x/pipelines/' + idA), { id: 'u1', role: 'user' }, '/pipelines/' + idA)).json();
    assert.equal(vA.status, 'done');
    assert.equal(vA.notify.skipped, 'partial');

    // 剩下 1～3 段（第 0 段先前已完成）：不重疊所以可以開；做完才發 LINE
    const b = await post({ chunks: [1, 2, 3].map(i => ({ i, start: i * 210, dur: 210 })), piece: { total: 4, done: [0] } });
    assert.equal(b.status, 200);
    const idB = (await b.json()).id;
    await finish(idB);
    assert.equal(log.line.length, 1);
    assert.match(log.line[0].messages[0].text, /✅ 逐字稿完成：第三篇/);
    assert.match(log.line[0].messages[0].text, /錄音長度 14:00/);
    // 就算流程被重新叫醒再跑一次收尾，也不會重複發送
    db.prepare("UPDATE pipelines SET status = 'running' WHERE id = ?").run(idB);
    await finish(idB);
    assert.equal(log.line.length, 1, '同一條流程只通知一次');
  } finally { globalThis.fetch = orig; }
});

test('前台：整篇資訊（共幾段、哪幾段已完成）與自動辨識門檻', async () => {
  const { pieceInfo, MIN_AUTO_SEC: fe } = await import('../../js/piece.js');
  assert.equal(fe, MIN_AUTO_SEC, '前台與後端的門檻一致');
  const p = { audio: { chunks: [{ i: 0 }, { i: 1 }, { i: 2 }] }, stages: { para: ['這是我們', '', undefined] } };
  assert.deepEqual(pieceInfo(p), { total: 3, done: [0] });
});
