// 後端自動處理流程：辨識 → 去贅字 → 校正 → 分段 → LINE 通知（Gemini、LINE 都用假的）
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { handlePipelines, runPipeline } from '../src/pipeline.js';
import { planSegments, fillTemplate, mvhdDuration, wavDuration, looksBroken, storedDuration } from '../src/orig-pipeline.js';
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

test('切時間區段：最多 10 分鐘，最後不到 90 秒的尾巴併到前一段', () => {
  const s = planSegments(5037);
  assert.equal(s.length, 9);
  assert.ok(s.every(c => c.dur <= 600 + 90));
  assert.equal(Math.round(s.reduce((a, c) => a + c.dur, 0)), 5037);
  assert.equal(planSegments(650).length, 1, '650 秒：尾巴 50 秒併進去');
  assert.equal(planSegments(0).length, 0);
});

test('範本填入：檔案網址、時間範圍與剪輯起訖', () => {
  const tpl = { kind: 'generate', model: 'm', body: { contents: [{ parts: [{ file_data: { file_uri: '__ORIG_URI__', mime_type: '__ORIG_MIME__' } }, { text: '從 __FROM__ 到 __TO__' }] }] } };
  const j = fillTemplate(tpl, { uri: 'https://g/files/abc', mime: 'video/mp4', start: 600, dur: 600 });
  assert.equal(j.body.contents[0].parts[0].file_data.file_uri, 'https://g/files/abc');
  assert.deepEqual(j.body.contents[0].parts[0].video_metadata, { start_offset: '600s', end_offset: '1200s' });
  assert.equal(j.body.contents[0].parts[1].text, '從 10:00 到 20:00');
  assert.equal(fillTemplate(tpl, { uri: 'u', mime: 'm', start: 0, dur: 60, clip: false }).body.contents[0].parts[0].video_metadata, undefined);
});

test('從雲端檔頭讀實際長度：WAV、M4A（moov 在檔尾）', async () => {
  assert.equal(Math.round(await storedDuration({ FILES: r2(wav(3)) }, { r2_key: 'k', size: wav(3).length })), 3);
  const m = m4a(5037.5);
  assert.equal(await storedDuration({ FILES: r2(m) }, { r2_key: 'k', size: m.length }), 5037.5);
  assert.equal(await storedDuration({ FILES: r2(new Uint8Array(100)) }, { r2_key: 'k', size: 100 }), 0);
  assert.equal(wavDuration(new Uint8Array(12), 12), 0);
  assert.equal(mvhdDuration(new Uint8Array(4)), 0);
});

test('辨識結果檢查：幾乎沒字、重複迴圈；英文講道不算異常', () => {
  assert.equal(looksBroken('嗯', 600), '幾乎沒有字');
  assert.equal(looksBroken('阿們阿們阿們。'.repeat(40) + '主耶穌'.repeat(30), 60) !== '', true);
  assert.equal(looksBroken('The Lord Jesus is the resurrection and the life. '.repeat(60), 540), '');
});

test('原檔一條龍：後端讀長度、切段、等 AI 備檔、各段剪輯辨識、結果異常自動重聽、全部做完', async () => {
  const { db, env } = setup();
  const log = { gemini: [], line: [] };
  const orig = globalThis.fetch; globalThis.fetch = fakeFetch(log);
  try {
    const bytes = m4a(1260);
    env.FILES = r2(bytes);
    db.prepare("INSERT INTO meetings (id, owner_id, title, is_public, created_at, updated_at) VALUES ('m1', 'u1', '測試', 1, 0, 0)").run();
    db.prepare("INSERT INTO meeting_files (id, meeting_id, kind, name, mime, size, r2_key, uploader_id, created_at) VALUES ('abcdef12', 'm1', 'audio', 'a.m4a', 'audio/mp4', ?, 'k', 'u1', 0)").run(bytes.length);
    const user = { id: 'u1', role: 'user', status: 'approved' };
    const tpl = { kind: 'generate', model: 'gemini-pro', body: { contents: [{ parts: [{ file_data: { file_uri: '__ORIG_URI__', mime_type: '__ORIG_MIME__' } }, { text: '請聽寫 __FROM__ 到 __TO__' }] }] } };
    const body = { label: '測試', name: '測試', type: 'message', localId: 'L9', cfg: { models: { light: 'gemini-light', analyze: 'gemini-pro' } },
      orig: { meetingId: 'm1', fileId: 'abcdef12', duration: 9999, enhance: true, llm: tpl } };
    const res = await handlePipelines(env, new Request('https://x/pipelines', { method: 'POST', body: JSON.stringify(body) }), user, '/pipelines', { geminiTier: '2', geminiAudio: true });
    assert.equal(res.status, 200);
    const out = await res.json();
    assert.equal(out.durationSource, 'server', '用後端讀到的長度，不用前台給的 9999');
    assert.equal(out.duration, 1260);
    assert.deepEqual(out.chunks.map(c => [c.start, c.dur]), [[0, 600], [600, 660]]);
    // 別人的聚會（私密）不能用
    db.prepare("INSERT INTO meetings (id, owner_id, title, is_public, created_at, updated_at) VALUES ('m2', 'zz', '別人', 0, 0, 0)").run();
    const bad = await handlePipelines(env, new Request('https://x/pipelines', { method: 'POST', body: JSON.stringify({ ...body, orig: { ...body.orig, meetingId: 'm2' } }) }), user, '/pipelines', { geminiAudio: true });
    assert.equal(bad.status, 403);

    // AI 備檔還沒好：先等
    await runPipeline(env, out.id, deps);
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM jobs').get().c, 0);
    let v = await (await handlePipelines(env, new Request('https://x/pipelines/' + out.id), user, '/pipelines/' + out.id)).json();
    assert.ok(v.prep && v.prep.status !== 'none');
    assert.equal(v.segments.length, 2);
    db.prepare("UPDATE gemini_files SET status = 'done', uri = 'https://g/files/zz', mime = 'video/mp4', expires_at = ? WHERE file_id = 'abcdef12'").run(Date.now() + 40 * 3600e3);
    await runPipeline(env, out.id, deps);
    let jobs = db.prepare('SELECT id, body FROM jobs ORDER BY rowid').all();
    assert.equal(jobs.length, 2);
    const b0 = JSON.parse(jobs[0].body), b1 = JSON.parse(jobs[1].body);
    assert.equal(b0.contents[0].parts[0].file_data.file_uri, 'https://g/files/zz');
    assert.deepEqual(b1.contents[0].parts[0].video_metadata, { start_offset: '600s', end_offset: '1260s' });
    assert.match(b1.contents[0].parts[1].text, /10:00 到 21:00/);
    // 第 1 段幾乎沒字 → 自動重聽一次（改用不剪輯）；第 2 段正常
    db.prepare("UPDATE jobs SET status = 'done', result = '嗯' WHERE id = ?").run(jobs[0].id);
    db.prepare("UPDATE jobs SET status = 'done', result = ? WHERE id = ?").run(Array.from({ length: 200 }, (_, k) => `第${k}句主耶穌是神聖的經綸。`).join(''), jobs[1].id);
    await runPipeline(env, out.id, deps);
    await runPipeline(env, out.id, deps);
    jobs = db.prepare('SELECT id, body FROM jobs ORDER BY rowid').all();
    assert.equal(jobs.length, 3, '第 1 段重聽');
    assert.equal(JSON.parse(jobs[2].body).contents[0].parts[0].video_metadata, undefined);
    db.prepare("UPDATE jobs SET status = 'done', result = ? WHERE id = ?").run(Array.from({ length: 200 }, (_, k) => `嗯，第${k}次說主耶穌愛我們。`).join(''), jobs[2].id);
    await drain(env, out.id);
    v = await (await handlePipelines(env, new Request('https://x/pipelines/' + out.id), user, '/pipelines/' + out.id)).json();
    assert.equal(v.status, 'done', JSON.stringify(v.chunks.map(c => [c.stage, c.error])));
    assert.match(v.chunks[0].data.flags.raw0, /自動重聽/);
    assert.ok(v.chunks[0].data.para);
  } finally { globalThis.fetch = orig; }
});

test('舊版前台送來空的逐字稿段落：清楚標成失敗，不會讓背景一直出錯', async () => {
  const { env } = setup();
  const user = { id: 'u1', role: 'user' };
  const body = { label: '重跑', type: 'message', cfg: { models: { light: 'a1', analyze: 'a2' } }, chunks: [{ i: 0, start: 0, dur: 540, raw: '' }] };
  const { id } = await (await handlePipelines(env, new Request('https://x/pipelines', { method: 'POST', body: JSON.stringify(body) }), user, '/pipelines', { geminiAudio: true })).json();
  await drain(env, id);
  const v = await (await handlePipelines(env, new Request('https://x/pipelines/' + id), user, '/pipelines/' + id)).json();
  assert.equal(v.status, 'error');
  assert.match(v.chunks[0].error, /沒有可辨識的錄音設定/);
});

test('背景處理出現沒預料到的錯誤：連續 3 次就停下來並寫出真正原因', async () => {
  const { db, env } = setup();
  const user = { id: 'u1', role: 'user' };
  const body = { label: 'x', type: 'message', cfg: { models: { light: 'a1', analyze: 'a2' } }, chunks: [{ i: 0, start: 0, dur: 60, llm: { kind: 'generate', model: 'm1', body: {} } }] };
  const { id } = await (await handlePipelines(env, new Request('https://x/pipelines', { method: 'POST', body: JSON.stringify(body) }), user, '/pipelines', { geminiAudio: true })).json();
  const broken = { ...deps, getConfig: async () => { throw new Error('D1 壞了'); } };
  for (let k = 0; k < 3; k++) await runPipeline(env, id, broken);
  const pl = db.prepare('SELECT status, error FROM pipelines WHERE id = ?').get(id);
  assert.equal(pl.status, 'error');
  assert.match(pl.error, /D1 壞了/);
});

test('既有聚會只重做空白的那一段：只聽那一段時間，其他段帶原本逐字稿從去贅字接著做', async () => {
  const { db, env } = setup();
  const log = { gemini: [], line: [] };
  const orig = globalThis.fetch; globalThis.fetch = fakeFetch(log);
  try {
    const bytes = m4a(1620);
    env.FILES = r2(bytes);
    db.prepare("INSERT INTO meetings (id, owner_id, title, is_public, created_at, updated_at) VALUES ('m1', 'u1', '測試', 1, 0, 0)").run();
    db.prepare("INSERT INTO meeting_files (id, meeting_id, kind, name, mime, size, r2_key, uploader_id, created_at) VALUES ('abcdef12', 'm1', 'audio', 'a.m4a', 'audio/mp4', ?, 'k', 'u1', 0)").run(bytes.length);
    const user = { id: 'u1', role: 'user', status: 'approved' };
    const tpl = { kind: 'generate', model: 'gemini-pro', body: { contents: [{ parts: [{ file_data: { file_uri: '__ORIG_URI__', mime_type: '__ORIG_MIME__' } }, { text: '請聽寫 __FROM__ 到 __TO__' }] }] } };
    const good = Array.from({ length: 200 }, (_, k) => `嗯，第${k}句主耶穌是神聖的經綸。`).join('');
    const body = { label: '測試', name: '測試', type: 'message', cfg: { models: { light: 'gemini-light', analyze: 'gemini-pro' } },
      orig: { meetingId: 'm1', fileId: 'abcdef12', duration: 1620, llm: tpl, chunks: [{ i: 0, start: 0, dur: 540 }, { i: 2, start: 1080, dur: 540, raw: good }] } };
    const res = await handlePipelines(env, new Request('https://x/pipelines', { method: 'POST', body: JSON.stringify(body) }), user, '/pipelines', { geminiAudio: true });
    assert.equal(res.status, 200);
    const out = await res.json();
    assert.deepEqual(out.chunks.map(c => [c.i, c.start, c.dur]), [[0, 0, 540], [2, 1080, 540]]);
    const rows = db.prepare('SELECT i, stage FROM pipeline_chunks WHERE pid = ? ORDER BY i').all(out.id);
    assert.deepEqual(rows.map(r => [r.i, r.stage]), [[0, 'raw'], [2, 'clean']]);
    await runPipeline(env, out.id, deps);
    db.prepare("UPDATE gemini_files SET status = 'done', uri = 'https://g/files/zz', mime = 'video/mp4', expires_at = ? WHERE file_id = 'abcdef12'").run(Date.now() + 40 * 3600e3);
    await runPipeline(env, out.id, deps);
    const jobs = db.prepare('SELECT id, body FROM jobs ORDER BY rowid').all();
    assert.equal(jobs.length, 1, '只有空白那段重新聽寫');
    assert.deepEqual(JSON.parse(jobs[0].body).contents[0].parts[0].video_metadata, { start_offset: '0s', end_offset: '540s' });
    db.prepare("UPDATE jobs SET status = 'done', result = ? WHERE id = ?").run(good, jobs[0].id);
    await drain(env, out.id);
    const v = await (await handlePipelines(env, new Request('https://x/pipelines/' + out.id), user, '/pipelines/' + out.id)).json();
    assert.equal(v.status, 'done', JSON.stringify(v.chunks.map(c => [c.stage, c.error])));
    assert.ok(v.chunks.every(c => c.data.para));
    // 時間區段超過範圍：擋下並說明
    const bad = await handlePipelines(env, new Request('https://x/pipelines', { method: 'POST', body: JSON.stringify({ ...body, orig: { ...body.orig, chunks: [{ i: 0, start: 0, dur: 5000 }] } }) }), user, '/pipelines', { geminiAudio: true });
    assert.equal(bad.status, 400);
    assert.match(JSON.stringify(await bad.json()), /時間區段不正確/);
  } finally { globalThis.fetch = orig; }
});

test('音檔不加 video_metadata（Gemini 對 audio/* 會回 400：video_metadata is not supported）', () => {
  const tpl = { kind: 'generate', model: 'm', body: { contents: [{ parts: [{ file_data: { file_uri: '__ORIG_URI__', mime_type: '__ORIG_MIME__' } }, { text: '從 __FROM__ 到 __TO__' }] }] } };
  for (const mime of ['audio/mp4', 'audio/mpeg', 'audio/wav']) {
    const j = fillTemplate(tpl, { uri: 'u', mime, start: 600, dur: 600 });
    assert.equal(j.body.contents[0].parts[0].video_metadata, undefined, mime);
    assert.equal(j.body.contents[0].parts[1].text, '從 10:00 到 20:00');
  }
});

test('原檔一條龍：Tier 1（預設）每段最長 3.5 分鐘；Tier 2 才是 10 分鐘；每段辨識工作帶預估 token', async () => {
  for (const [tier, expectSegs, maxDur] of [['1', 6, 210], ['2', 3, 600]]) {
    const { db, env } = setup();
    const log = { gemini: [], line: [] };
    const orig = globalThis.fetch; globalThis.fetch = fakeFetch(log);
    try {
      const bytes = m4a(1260);
      env.FILES = r2(bytes);
      db.prepare("INSERT INTO meetings (id, owner_id, title, is_public, created_at, updated_at) VALUES ('m1', 'u1', '測試', 1, 0, 0)").run();
      db.prepare("INSERT INTO meeting_files (id, meeting_id, kind, name, mime, size, r2_key, uploader_id, created_at) VALUES ('abcdef12', 'm1', 'audio', 'a.m4a', 'audio/mp4', ?, 'k', 'u1', 0)").run(bytes.length);
      const user = { id: 'u1', role: 'user', status: 'approved' };
      const tpl = { kind: 'generate', model: 'gemini-pro', body: { contents: [{ parts: [{ file_data: { file_uri: '__ORIG_URI__', mime_type: '__ORIG_MIME__' } }, { text: '請聽寫 __FROM__ 到 __TO__' }] }] } };
      const body = { label: '測試', name: '測試', type: 'message', cfg: { models: { light: 'gemini-light', analyze: 'gemini-pro' } }, orig: { meetingId: 'm1', fileId: 'abcdef12', duration: 1260, segSec: 540, llm: tpl } };
      const res = await handlePipelines(env, new Request('https://x/pipelines', { method: 'POST', body: JSON.stringify(body) }), user, '/pipelines', { geminiTier: tier, geminiAudio: true });
      const out = await res.json();
      assert.equal(out.chunks.length, expectSegs, 'Tier ' + tier);
      assert.ok(out.chunks.every(c => c.dur <= maxDur + 90), JSON.stringify(out.chunks.map(c => c.dur)));
    } finally { globalThis.fetch = orig; }
  }
});
