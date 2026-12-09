// 1.23.0／0.30.31：Gemini 額度用完（Google 的每月花費上限）時，逐字辨識可以改用 OpenAI 接著做，已做好的段落不重做。
//   後端：整檔路線某一段遇到 Gemini 額度用完 → 有 OpenAI 金鑰就自動改用 OpenAI 切段辨識（交通會議除外）；
//         前台送 orig.engine = 'openai' → 這一次只用 OpenAI 切段辨識（不管後台的「真的切段」開關）。
//   前台：判斷上次是不是因為 Gemini 額度停下、顯示說明與「改用 OpenAI 接著做」。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { handlePipelines, runPipeline } from '../src/pipeline.js';
import { runJob } from '../src/jobs.js';
import { rateKind } from '../src/retry.js';
import { isGeminiQuotaMsg } from '../../js/ai-chain.js';
import { stoppedByGeminiQuota, geminiQuotaHelp } from '../../js/model-fallback.js';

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
function wav(sec) {
  const sr = 8000, n = sr * sec, b = new Uint8Array(44 + n * 2), v = new DataView(b.buffer);
  const w = (o, s) => [...s].forEach((c, i) => { b[o + i] = c.charCodeAt(0); });
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  return b;
}
function setup(bytes, { name = 'a.wav', mime = 'audio/wav' } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  const env = { DB: d1(db), FILES: r2(bytes), JOBS: { idFromName: n => n, get: () => ({ fetch: async () => new Response('ok') }) } };
  db.prepare("INSERT INTO meetings (id, owner_id, title, is_public, created_at, updated_at) VALUES ('m1', 'u1', '測試', 0, 0, 0)").run();
  db.prepare("INSERT INTO meeting_files (id, meeting_id, kind, name, mime, size, r2_key, uploader_id, created_at) VALUES ('abcdef12', 'm1', 'audio', ?, ?, ?, 'k', 'u1', 0)").run(name, mime, bytes.length);
  // 原檔已經交給 Gemini（整檔路線要的檔案網址）
  db.exec("CREATE TABLE IF NOT EXISTS gemini_files (file_id TEXT PRIMARY KEY, status TEXT, uri TEXT, mime TEXT, name TEXT, error TEXT, upload_url TEXT, sent INTEGER, expires_at INTEGER, created_at INTEGER, updated_at INTEGER, user_id TEXT, job TEXT)");
  return { db, env };
}
const mkDeps = keys => ({ getKey: async (env, k) => keys[k] || '', record: async () => {}, getConfig: async () => ({ cap: 0, textOrder: 'gemini', geminiTier: '2', geminiAudio: true }), monthCost: async () => 0 });
const user = { id: 'u1', role: 'user', status: 'approved' };
const tpl = { kind: 'generate', model: 'gemini-pro', body: { contents: [{ parts: [{ file_data: { file_uri: '__ORIG_URI__', mime_type: '__ORIG_MIME__' } }, { text: '請聽寫 __FROM__ 到 __TO__' }] }] } };
const startBody = (extra = {}, orig = {}) => ({ label: '測試', name: '主日信息', type: 'message', localId: 'L9', cfg: { models: { light: 'gemini-light', analyze: 'gemini-pro' }, glossary: ['召會'] }, orig: { meetingId: 'm1', fileId: 'abcdef12', duration: 1, llm: tpl, ...orig }, ...extra });
const start = (env, body, conf = { geminiTier: '2', geminiAudio: true }) => handlePipelines(env, new Request('https://x/pipelines', { method: 'POST', body: JSON.stringify(body) }), user, '/pipelines', conf);
const view = async (env, id) => (await handlePipelines(env, new Request('https://x/pipelines/' + id), user, '/pipelines/' + id)).json();
const sse = obj => new Response('data: ' + JSON.stringify(obj) + '\n\n', { status: 200 });
const reply = text => sse({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } });
const long = k => Array.from({ length: 220 }, (_, i) => `第${k}段第${i}句主耶穌是神聖的經綸。`).join('');
const CAP = { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Your project has exceeded its monthly spending cap. Please go to AI Studio at https://ai.studio/spend to manage your project spend cap.' } };
/** 假的 Gemini／OpenAI：聽寫（整檔、內嵌）一律回「每月花費上限」；文字工作照常；OpenAI 照 openai() 回 */
function fakeFetch(log, { openai = () => null, textCap = false } = {}) {
  return async (url, init = {}) => {
    url = String(url);
    if (url.includes('api.line.me')) return new Response('{}', { status: 200 });
    if (url.includes('api.openai.com/v1/audio/transcriptions')) { log.openai.push(init.body.get('model')); return openai(log.openai.length) || new Response(JSON.stringify({ text: long('O' + log.openai.length) }), { status: 200 }); }
    if (url.includes('generativelanguage.googleapis.com')) {
      const b = JSON.parse(init.body || '{}');
      const part = (b.contents && b.contents[0].parts[0]) || {};
      if (part.file_data || part.inline_data) { log.gemini.push('audio'); return new Response(JSON.stringify(CAP), { status: 429 }); }
      if (textCap) return new Response(JSON.stringify(CAP), { status: 429 });
      const sys = (b.systemInstruction && b.systemInstruction.parts[0].text) || '';
      if (sys.includes('"starts"')) return reply('{"starts":[2]}');
      if (sys.includes('"edits"')) return reply('{"edits":[]}');
      if (sys.includes('"verses"')) return reply('{"verses":[],"hymns":[],"books":[]}');
      return reply(part.text);
    }
    return new Response('not found', { status: 404 });
  };
}
async function drain(env, db, id, deps) {
  for (let k = 0; k < 80; k++) {
    for (const j of db.prepare("SELECT id FROM jobs WHERE status = 'queued'").all()) await runJob(env, j.id, deps);
    const r = await runPipeline(env, id, deps);
    if (!r.retryIn) return k;
  }
  const st = db.prepare('SELECT status, error FROM pipelines WHERE id = ?').get(id);
  throw new Error('流程沒有結束：' + JSON.stringify([st, db.prepare('SELECT i, stage, raw_mode, raw_job, error FROM pipeline_chunks WHERE pid = ?').all(id), db.prepare('SELECT kind, status, error, wait_until FROM jobs').all()]));
}
const ingested = db => db.prepare("INSERT OR REPLACE INTO gemini_files (file_id, status, uri, mime, expires_at, created_at, updated_at) VALUES ('abcdef12', 'done', 'https://g/files/zz', 'audio/wav', ?, 0, 0)").run(Date.now() + 40 * 3600e3);

test('每月花費上限（訊息裏沒寫 billing）也算「重試也沒用」，不會在背景空等', () => {
  assert.equal(rateKind('Gemini 429：Your project has exceeded its monthly spending cap. Please go to AI Studio at https://ai.studio/spend to manage your project spend cap.'), 'day');
  assert.equal(rateKind('Gemini 429：Quota exceeded per minute. Please retry in 30s'), 'minute');
});

test('判斷 Gemini 額度用完：每月花費上限、RESOURCE_EXHAUSTED 算；每分鐘上限、OpenAI、這個網站的月上限不算', () => {
  assert.equal(isGeminiQuotaMsg('Gemini 額度已用完（每日上限或帳單問題，重試也沒用）：Gemini 429：Your project has exceeded its monthly spending cap.'), true);
  assert.equal(isGeminiQuotaMsg('Gemini 額度不足：RESOURCE_EXHAUSTED'), true);
  assert.equal(isGeminiQuotaMsg('Gemini 429：Quota exceeded for requests per minute. Please retry in 30s'), false);
  assert.equal(isGeminiQuotaMsg('OpenAI 額度不足（請到 platform.openai.com 儲值）'), false);
  assert.equal(isGeminiQuotaMsg('本月的總額度已用完，請聯絡管理者。'), false);
  assert.equal(isGeminiQuotaMsg(''), false);
});

test('前台：上次因 Gemini 額度停下才顯示；有 OpenAI 金鑰就給「改用 OpenAI 接著做」，沒有就說要設定金鑰；交通會議提醒不分辨發言者', () => {
  const capMsg = 'Gemini 額度已用完（每日上限或帳單問題，重試也沒用）：Gemini 429：Your project has exceeded its monthly spending cap.';
  assert.equal(stoppedByGeminiQuota({ status: 'error', error: capMsg }), true);
  assert.equal(stoppedByGeminiQuota({ status: 'error', error: '後端處理出錯', failed: [{ i: 2, error: '逐字辨識失敗：' + capMsg }] }), true);
  assert.equal(stoppedByGeminiQuota({ status: 'done', error: capMsg }), false);
  assert.equal(stoppedByGeminiQuota({ status: 'error', error: '雲端原檔不見了' }), false);
  assert.equal(stoppedByGeminiQuota(null), false);
  const a = geminiQuotaHelp({ type: 'message', hasOpenai: true });
  assert.deepEqual(a.choices.map(c => c.engine), ['openai']);
  assert.match(a.choices[0].label, /OpenAI/);
  assert.ok(a.lines.some(t => /不會重做/.test(t)));
  assert.doesNotMatch(a.choices[0].note, /發言者/);
  assert.match(geminiQuotaHelp({ type: 'meeting', hasOpenai: true }).choices[0].note, /不能分辨發言者/);
  const b = geminiQuotaHelp({ type: 'message', hasOpenai: false });
  assert.equal(b.choices.length, 0);
  assert.ok(b.lines.some(t => /設定 OpenAI 金鑰/.test(t)));
  // 不用叉叉符號
  for (const t of [a.title, ...a.lines, ...a.choices.flatMap(c => [c.label, c.note]), ...b.lines]) assert.doesNotMatch(t, /[\u2715\u2716\u274C\u274E\u2717\u2718]/);
});

test('整檔路線：Gemini 每月花費上限 → 每一段自動改用 OpenAI 切段辨識，流程做完，不整條停下', async () => {
  const bytes = wav(660), { db, env } = setup(bytes);
  ingested(db);
  const deps = mkDeps({ openai: 'sk-o', gemini: 'g-key' });
  const log = { openai: [], gemini: [] };
  const orig = globalThis.fetch; globalThis.fetch = fakeFetch(log);
  try {
    const out = await (await start(env, startBody({}, { segSec: 300 }))).json();
    const n = out.chunks.length;
    assert.ok(n >= 2);
    await drain(env, db, out.id, deps);
    const v = await view(env, out.id);
    assert.equal(v.status, 'done', JSON.stringify([v.error, v.chunks.map(c => [c.stage, c.error])]));
    assert.equal(log.gemini.length, n, '每段先試一次 Gemini 整檔聽寫');
    assert.equal(log.openai.length, n, '然後各段改用 OpenAI');
    assert.ok(log.openai.every(m => m === 'gpt-transcribe'));
    for (const c of v.chunks) { assert.equal(c.mode, 'seg'); assert.match(c.data.flags['raw' + c.i], /Gemini 額度已用完.*自動改用 OpenAI/); assert.ok(c.data.para); }
  } finally { globalThis.fetch = orig; }
});

test('自動改用 OpenAI 也失敗（OpenAI 額度不足）→ 停下來說清楚；沒有 OpenAI 金鑰 → 照舊停下（Gemini 額度訊息）', async () => {
  const orig = globalThis.fetch;
  try {
    {
      const { db, env } = setup(wav(200)); ingested(db);
      const log = { openai: [], gemini: [] };
      globalThis.fetch = fakeFetch(log, { openai: () => new Response(JSON.stringify({ error: { message: 'You exceeded your current quota', code: 'insufficient_quota' } }), { status: 429 }) });
      const out = await (await start(env, startBody())).json();
      await drain(env, db, out.id, mkDeps({ openai: 'sk-o', gemini: 'g-key' }));
      const v = await view(env, out.id);
      assert.equal(v.status, 'error');
      assert.match(v.error, /Gemini 額度已用完，自動改用 OpenAI 也不行.*OpenAI 額度不足/);
      assert.equal(log.openai.length, 1, '不會一直重試');
    }
    {
      const { db, env } = setup(wav(200)); ingested(db);
      const log = { openai: [], gemini: [] };
      globalThis.fetch = fakeFetch(log);
      const out = await (await start(env, startBody())).json();
      await drain(env, db, out.id, mkDeps({ gemini: 'g-key' }));
      const v = await view(env, out.id);
      assert.equal(v.status, 'error'); assert.ok(isGeminiQuotaMsg(v.error), v.error);
      assert.equal(log.openai.length, 0);
    }
  } finally { globalThis.fetch = orig; }
});

test('交通會議不自動換（OpenAI 不分辨發言者）：停下；使用者選「改用 OpenAI」→ 只把沒做完的段落交給 OpenAI，做好的不重做', async () => {
  const { db, env } = setup(wav(660)); ingested(db);
  const deps = mkDeps({ openai: 'sk-o', gemini: 'g-key' });
  const log = { openai: [], gemini: [] };
  const orig = globalThis.fetch; globalThis.fetch = fakeFetch(log);
  try {
    const out = await (await start(env, startBody({ type: 'meeting' }, { segSec: 300 }))).json();
    await drain(env, db, out.id, deps);
    let v = await view(env, out.id);
    assert.equal(v.status, 'error'); assert.ok(isGeminiQuotaMsg(v.error));
    assert.equal(log.openai.length, 0);
    // 前台按「改用 OpenAI 接著做」：第 1 段已經有逐字稿（從去贅字接著做），其餘段落重新辨識
    const chunks = out.chunks.map(c => ({ ...c, ...(c.i === 0 ? { raw: '第一段已經做好的逐字稿。' } : {}) }));
    const res = await start(env, startBody({ type: 'meeting', localId: 'L10' }, { duration: 660, chunks, engine: 'openai' }));
    assert.equal(res.status, 200);
    const o2 = await res.json();
    assert.equal((await view(env, o2.id)).orig.seg, 'openai', '後台的「真的切段」沒開也照使用者的選擇');
    log.gemini.length = 0;
    await drain(env, db, o2.id, deps);
    v = await view(env, o2.id);
    assert.equal(v.status, 'done', JSON.stringify([v.error, v.chunks.map(c => [c.stage, c.error])]));
    assert.ok(out.chunks.length >= 2);
    assert.equal(log.openai.length, out.chunks.length - 1, '只辨識沒做完的段落');
    assert.equal(log.gemini.length, 0, '不再碰 Gemini 的語音辨識');
    assert.deepEqual(v.chunks.map(c => c.mode), ['', ...Array(out.chunks.length - 1).fill('seg')]);
    assert.match(v.chunks[0].data.raw, /第一段已經做好的逐字稿/);
  } finally { globalThis.fetch = orig; }
});

test('使用者選「改用 OpenAI」：格式切不了 → 直接說清楚（不開流程）；沒有 OpenAI 金鑰 → 停下說要設定金鑰', async () => {
  const orig = globalThis.fetch; const log = { openai: [], gemini: [] };
  globalThis.fetch = fakeFetch(log);
  try {
    const webm = new Uint8Array(4000); webm.set([0x1a, 0x45, 0xdf, 0xa3]);
    const w = setup(webm, { name: 'a.webm', mime: 'audio/webm' });
    const res = await start(w.env, startBody({}, { duration: 700, engine: 'openai' }));
    assert.equal(res.status, 400);
    const e = await res.json();
    assert.equal(e.error.code, 'no_seg'); assert.match(e.error.message, /不能由後端切成小段.*沒辦法改用 OpenAI/);
    assert.equal(w.db.prepare('SELECT COUNT(*) AS c FROM pipelines').get().c, 0);

    const { db, env } = setup(fx('seg-cbr.mp3'), { name: 'a.mp3', mime: 'audio/mpeg' });
    const out = await (await start(env, startBody({}, { duration: 24, engine: 'openai' }))).json();
    await drain(env, db, out.id, mkDeps({ gemini: 'g-key' }));
    const v = await view(env, out.id);
    assert.equal(v.status, 'error'); assert.match(v.error, /還沒有設定 OpenAI 金鑰/);
    assert.equal(log.gemini.length, 0);
  } finally { globalThis.fetch = orig; }
});
