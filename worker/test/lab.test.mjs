// 第 0.5 階段的小實驗（worker/src/lab.js）：OpenAI、Gemini 都用假的；確認每一步都有做、摘要裏沒有逐字稿內容
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { runLab, startLab, handleAdminLab, sweepLab, containment, glossaryHits, clipRange, textStats, labGlossary, sttSec } from '../src/lab.js';
import { ensurePipelines } from '../src/pipeline.js';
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
const r2 = bytes => ({ get: async (key, opt = {}) => { const r = opt.range || { offset: 0, length: bytes.length }; const s = bytes.slice(r.offset, r.offset + r.length); return { size: bytes.length, arrayBuffer: async () => s.buffer.slice(s.byteOffset, s.byteOffset + s.byteLength), body: null }; } });
function setup(bytes, { name = 'a.m4a', mime = 'audio/mp4', role = 'admin' } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  const kicks = [];
  const env = { DB: d1(db), FILES: r2(bytes), JOBS: { idFromName: n => n, get: id => ({ fetch: async () => { kicks.push(id); return new Response('ok'); } }) } };
  db.prepare("INSERT INTO users (id, name, status, role) VALUES ('u1', '管理者', 'approved', ?)").run(role);
  db.prepare("INSERT INTO meetings (id, owner_id, title, is_public, created_at, updated_at) VALUES ('m1', 'u1', '主日信息', 0, 0, 0)").run();
  db.prepare("INSERT INTO meeting_files (id, meeting_id, kind, name, mime, size, r2_key, uploader_id, created_at) VALUES ('abcdef12', 'm1', 'audio', ?, ?, ?, 'k', 'u1', 5)").run(name, mime, bytes.length);
  return { db, env, kicks };
}
const rows = [];
const deps = { getKey: async (env, n) => ({ openai: 'sk-o', gemini: 'g-key' })[n] || '', record: async (env, u, row) => { rows.push({ uid: u.id, ...row }); },
  getConfig: async () => ({ cap: 0, models: { analyze: 'gemini-pro' }, sharedVocab: '召會\n神聖的經綸', segOpenaiModel: 'gpt-transcribe' }), monthCost: async () => 0 };
const SECRET = '主耶穌是神聖的經綸的中心，召會是基督的身體。';
const SECRET_SIMP = '主耶稣是神圣的经纶的中心，召会是基督的身体。';
function fakeFetch(log) {
  return async (url, init = {}) => {
    url = String(url);
    if (url.includes('/audio/transcriptions')) { const kw = init.body.getAll('keywords[]'); log.push('openai:' + kw.length); return new Response(JSON.stringify({ text: kw.length ? SECRET : SECRET.replace('召會', '教會'), languages: ['zh'] }), { status: 200 }); }
    if (url.includes('/upload/v1beta/files')) { log.push('upload-start:' + init.headers['X-Goog-Upload-Header-Content-Type']); return new Response('{}', { status: 200, headers: { 'x-goog-upload-url': 'https://up/session1' } }); }
    if (url === 'https://up/session1') { log.push('upload:' + init.body.length); return new Response(JSON.stringify({ file: { name: 'files/abc', uri: 'https://g/files/abc', state: 'ACTIVE', mimeType: 'video/mp4' } }), { status: 200 }); }
    if (url.endsWith('/v1beta/files/abc')) { log.push(init.method === 'DELETE' ? 'delete' : 'get'); return new Response('{}', { status: 200 }); }
    if (url.includes(':streamGenerateContent')) { const b = JSON.parse(init.body); log.push('inline:' + (b.contents[0].parts[0].inline_data ? 'yes' : 'no')); return new Response('data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: SECRET }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 900, candidatesTokenCount: 30 } }) + '\n\n', { status: 200 }); }
    if (url.includes(':generateContent')) {
      const b = JSON.parse(init.body), part = b.contents[0].parts[0];
      log.push('generate:' + (part.video_metadata ? `${part.video_metadata.start_offset}-${part.video_metadata.end_offset}` : 'full') + ':' + part.file_data.mime_type);
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: part.video_metadata ? '召會是基督的身體。' : '0.4' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: part.video_metadata ? 260 : 900, candidatesTokenCount: 9 } }), { status: 200 });
    }
    return new Response('not found', { status: 404 });
  };
}
async function drain(env, id) { for (let k = 0; k < 12; k++) { const r = await runLab(env, id, deps); if (!r.retryIn) return k; } throw new Error('實驗沒有結束'); }

test('比較用的數字', () => {
  assert.equal(containment('神聖的經綸', '這是神聖的經綸。'), 1);
  assert.equal(containment('神聖的經倫', '神聖的經綸'), 0.75);
  assert.equal(containment('', 'x'), 0);
  assert.deepEqual(glossaryHits('召會、召會與分賜', ['召會', '分賜', '經綸', '神']), { kinds: 2, n: 3 });
  assert.deepEqual(clipRange(300), [60, 120]); assert.deepEqual(clipRange(24), [6, 12]);
});

test('總字數與語言：只數字元的種類，分得出沒有文字、中文、英文、夾雜、其他文字', () => {
  assert.deepEqual(textStats(''), { total: 0, lang: 'none' });
  assert.deepEqual(textStats('。，！ 　'), { total: 0, lang: 'none' });
  assert.deepEqual(textStats(SECRET), { total: 20, lang: 'zh' });
  assert.deepEqual(textStats('主耶穌是主，Amen！'), { total: 6, lang: 'zh' });
  assert.deepEqual(textStats('Praise the Lord, hallelujah!'), { total: 4, lang: 'latin' });
  assert.deepEqual(textStats('我們來讀 John 3:16，God so loved the world'), { total: 12, lang: 'mixed' });
  assert.deepEqual(textStats('こんにちは、ありがとう'), { total: 10, lang: 'other' });
});

test('詞彙表：共用 → 這個檔上次流程帶的 → 內建職事詞；什麼都沒有時後端自己也帶得出 150 個', () => {
  const none = labGlossary('', null);
  assert.equal(none.words.length, 400);
  assert.deepEqual(none.from, { shared: 0, pipeline: 0, builtIn: 150 });
  assert.deepEqual(none.words.slice(0, 3), ['神聖的分賜', '神聖的經綸', '經綸']);
  const g = labGlossary('召會、神聖的經綸\n阿們', ['基督的身體', '召會', '哈利路亞']);
  assert.deepEqual(g.words.slice(0, 4), ['召會', '神聖的經綸', '基督的身體', '神聖的分賜'], '重複的不再排一次；阿們、哈利路亞不帶（容易誘發重複幻覺）');
  assert.deepEqual(g.from, { shared: 2, pipeline: 1, builtIn: 147 });
  assert.equal(new Set(g.words).size, g.words.length);
});

test('整個實驗走完：切一小段 → 帶／不帶關鍵詞 → Gemini 內嵌 → 影片型別剪輯；摘要只有數字', async () => {
  const bytes = fx('seg-tail.m4a'), { db, env, kicks } = setup(bytes);
  // 這個檔已經有後端做過的逐字稿（當對照），並帶著當時的詞彙表
  await ensurePipelines(env);
  db.prepare("INSERT INTO pipelines (id, user_id, label, status, spec, n, created_at, updated_at) VALUES ('p1', 'u1', 'x', 'done', ?, 1, 1, 1)").run(JSON.stringify({ type: 'message', cfg: { glossary: ['基督的身體'] }, chunks: [{ i: 0, start: 0, dur: 24, overlap: 0 }], orig: { fileId: 'abcdef12' } }));
  db.prepare("INSERT INTO pipeline_chunks (pid, i, stage, data, updated_at) VALUES ('p1', 0, 'done', ?, 1)").run(JSON.stringify({ raw: 'x', correct: SECRET }));
  const log = []; rows.length = 0;
  const orig = globalThis.fetch; globalThis.fetch = fakeFetch(log);
  try {
    const { id } = await handleAdminLab(env, { method: 'POST' }, {});
    assert.match(id, /^x[0-9a-f]{24}$/); assert.equal(kicks.length, 1);
    assert.equal((await handleAdminLab(env, { method: 'POST' }, {})).id, id, '還在跑就不重複開始');
    await drain(env, id);
    const state = await handleAdminLab(env, { method: 'GET' });
    const run = state.runs[0];
    assert.equal(run.status, 'done');
    assert.deepEqual(state.files.map(f => f.id), ['abcdef12']);
    assert.deepEqual(log, ['openai:150', 'openai:0', 'inline:yes', 'upload-start:video/mp4', 'upload:' + run.result.pick.bytes, 'generate:6s-12s:video/mp4', 'generate:full:video/mp4', 'delete']);
    const r = run.result, s = run.summary;
    assert.equal(r.pick.kind, 'mp4'); assert.equal(r.pick.hasRef, true); assert.equal(r.pick.keywords, 150);
    // 帶的 150 個：共用詞彙 2 個、這個檔上次流程帶的 1 個，其餘是後端內建的職事詞
    assert.deepEqual(r.pick.keywordsFrom, { shared: 2, pipeline: 1, builtIn: 147 }); assert.deepEqual(s.file.keywordsFrom, r.pick.keywordsFrom);
    const G = labGlossary('召會\n神聖的經綸', ['基督的身體']).words;
    assert.equal(r.a1.text, SECRET); assert.equal(r.a1.simToRef, 1); assert.ok(r.a2.simToRef < 1);
    assert.deepEqual(r.a1.glossary, glossaryHits(SECRET, G)); assert.ok(r.a1.glossary.kinds >= 3); assert.equal(r.a2.glossary.kinds, r.a1.glossary.kinds - 1, '不帶關鍵詞那次把「召會」聽成別的，少命中一種');
    assert.equal(r.a3.promptTokens, 900);
    assert.equal(r.b.clipWorks, true); assert.equal(r.b.clipped.promptTokens, 260); assert.equal(r.b.full.promptTokens, 900); assert.equal(r.b.clipInA1, 1);
    // 摘要：只有數字與狀態，沒有任何逐字稿文字、檔名、聚會名稱
    const flat = JSON.stringify(s);
    for (const secret of ['主耶穌', '召會', '主日信息', 'a.m4a']) assert.equal(flat.includes(secret), false, '摘要不能含 ' + secret);
    assert.equal(s.B.clipWorks, true); assert.equal(s.A.withKeywords.keywordsUsed, 150); assert.equal(s.A.withKeywords.simToExisting, 1); assert.equal(s.file.kind, 'mp4');
    // 摘要多了總字數與語言（只有數字與代碼）
    for (const k of ['withKeywords', 'noKeywords', 'geminiInline']) { assert.equal(s.A[k].chars, 20); assert.equal(s.A[k].totalChars, 20); assert.equal(s.A[k].lang, 'zh'); }
    assert.deepEqual(s.A.withKeywords.apiLanguages, ['zh']); assert.equal(s.A.geminiInline.apiLanguages, undefined);
    // 用量記在管理者名下：OpenAI 兩次（依秒數）、Gemini 三次
    assert.deepEqual(rows.map(x => [x.uid, x.provider, x.kind]), [['u1', 'openai', 'lab'], ['u1', 'openai', 'lab'], ['u1', 'gemini', 'lab'], ['u1', 'gemini', 'lab'], ['u1', 'gemini', 'lab']]);
    assert.equal(rows[0].inTok, 24);
  } finally { globalThis.fetch = orig; }
});

test('排程撿起 lab:queue；不是管理者的錄音不能用；不是 m4a 就跳過 B；Gemini 不接受就照實記錄', async () => {
  const orig = globalThis.fetch;
  try {
    // 一般使用者的錄音：不拿來做實驗
    const other = setup(fx('seg-tail.m4a'), { role: 'user' });
    await setSetting(other.env, 'lab:queue', '1');
    await sweepLab(other.env);
    assert.equal(other.db.prepare("SELECT v FROM settings WHERE k = 'lab:queue'").get(), undefined, '撿起來就清掉');
    const oid = other.db.prepare('SELECT id FROM lab_runs').get().id;
    await runLab(other.env, oid, deps);
    const bad = other.db.prepare('SELECT status, summary FROM lab_runs').get();
    assert.equal(bad.status, 'error'); assert.match(JSON.parse(bad.summary).file.error, /管理者的聚會裏還沒有雲端錄音/);

    // mp3：A 照做，B 不適用
    const log = []; globalThis.fetch = fakeFetch(log);
    const mp3 = setup(fx('seg-cbr.mp3'), { name: 'a.mp3', mime: 'audio/mpeg' });
    const id = await startLab(mp3.env, { fileId: 'abcdef12', start: 5 });
    await drain(mp3.env, id);
    let run = (await handleAdminLab(mp3.env, { method: 'GET' })).runs[0];
    assert.equal(run.status, 'done'); assert.match(run.summary.B.skipped, /不適用/); assert.ok(run.result.a1.ok && run.result.a3.ok);
    assert.equal(run.result.pick.reqStart, 0, '錄音比 5 分鐘短：起點收回到開頭，聽整段');

    // Gemini 拒絕剪輯（400）：clipWorks = false，錯誤訊息留著
    const base = fakeFetch([]);
    globalThis.fetch = async (url, init) => (String(url).includes(':generateContent') && JSON.parse(init.body).contents[0].parts[0].video_metadata
      ? new Response(JSON.stringify({ error: { message: 'video_metadata is not supported for this file' } }), { status: 400 }) : base(url, init));
    const m4a = setup(fx('seg-tail.m4a'));
    const id2 = await startLab(m4a.env, {});
    await drain(m4a.env, id2);
    run = (await handleAdminLab(m4a.env, { method: 'GET' })).runs[0];
    assert.equal(run.summary.B.clipWorks, false); assert.equal(run.summary.B.clipped.status, 400); assert.match(run.summary.B.clipped.error, /not supported/);
    assert.equal(run.summary.file.hasExistingTranscript, false); assert.equal(run.summary.A.withKeywords.simToExisting, null);
    // 這個檔沒有做過逐字稿：關鍵詞照樣帶滿（共用 2 個＋內建 148 個），不會再是 0 個
    assert.equal(run.summary.file.keywords, 150); assert.deepEqual(run.summary.file.keywordsFrom, { shared: 2, pipeline: 0, builtIn: 148 }); assert.equal(run.summary.A.withKeywords.keywordsUsed, 150);
  } finally { globalThis.fetch = orig; }
});

test('中文字數是 0 的時候，摘要分得出「沒有聲音」和「有人講話但不是中文」；摘要裏仍然沒有任何文字', async () => {
  const orig = globalThis.fetch;
  try {
    const ENGLISH = 'Praise the Lord. Let us pray together, brothers and sisters.';
    const base = fakeFetch([]);
    globalThis.fetch = async (url, init = {}) => {
      url = String(url);
      // 帶關鍵詞那次：聽到英文；不帶那次：什麼都沒聽到；Gemini：只回一個狀聲標記
      if (url.includes('/audio/transcriptions')) return new Response(JSON.stringify(init.body.getAll('keywords[]').length ? { text: ENGLISH, languages: ['en', 'zh-TW', '這不是語言代碼 Praise'] } : { text: '' }), { status: 200 });
      if (url.includes(':streamGenerateContent')) return new Response('data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: '（音樂）' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 900, candidatesTokenCount: 3 } }) + '\n\n', { status: 200 });
      return base(url, init);
    };
    const { env } = setup(fx('seg-tail.m4a'));
    const id = await startLab(env, {});
    await drain(env, id);
    const run = (await handleAdminLab(env, { method: 'GET' })).runs[0], A = run.summary.A;
    assert.equal(run.status, 'done');
    assert.equal(A.withKeywords.chars, 0); assert.equal(A.withKeywords.totalChars, 10); assert.equal(A.withKeywords.lang, 'latin'); assert.deepEqual(A.withKeywords.apiLanguages, ['en', 'zh-TW']);
    assert.equal(A.noKeywords.chars, 0); assert.equal(A.noKeywords.totalChars, 0); assert.equal(A.noKeywords.lang, 'none'); assert.equal(A.noKeywords.apiLanguages, undefined);
    assert.equal(A.geminiInline.chars, 2); assert.equal(A.geminiInline.totalChars, 2); assert.equal(A.geminiInline.lang, 'zh');
    const flat = JSON.stringify(run.summary);
    for (const secret of ['Praise', 'pray', '音樂', '這不是', '主日信息', 'a.m4a']) assert.equal(flat.includes(secret), false, '摘要不能含 ' + secret);
    assert.equal(run.result.a1.text, ENGLISH, '文字只留在管理後台讀得到的 result');
  } finally { globalThis.fetch = orig; }
});

/* ---------- C：stt 模式（Scribe → Cloudflare Whisper），絕不呼叫 Gemini／OpenAI ---------- */
const sttDeps = { ...deps, getKey: async (env, n) => (n === 'elevenlabs' ? String(env.ELEVENLABS_API_KEY || '') : ({ openai: 'sk-o', gemini: 'g-key' })[n] || ''),
  // Gemini 音訊故意打開：segChain 裏有 Gemini，也不能真的去呼叫
  getConfig: async () => ({ cap: 0, models: { analyze: 'gemini-pro' }, sharedVocab: '召會\n神聖的經綸', segOpenaiModel: 'gpt-transcribe', geminiAudio: true }) };
const SIMP = '这是召会的经纶，神圣的分赐。';
function sttEnv(bytes, log) {
  const s = setup(bytes);
  s.env.ELEVENLABS_API_KEY = 'el-test';
  s.env.AI = { run: async (model, inp) => { log.push('ai:' + model + ':' + (inp.initial_prompt || '').slice(0, 6)); return { text: SIMP, transcription_info: { duration: 24 } }; } };
  return s;
}
function sttFetch(log) {
  return async (url, init = {}) => {
    url = String(url); log.push(url);
    if (url === 'https://api.elevenlabs.io/v1/speech-to-text') {
      log.push('keyterms:' + init.body.getAll('keyterms').length + ':' + init.body.get('language_code') + ':' + init.body.get('diarize') + ':' + init.headers['xi-api-key']);
      // Scribe 用 language_code=zh 回的是簡體（後端要轉成繁體）
      const words = [...SECRET_SIMP].map((t, i) => ({ text: t, type: 'word', start: i * 0.5, end: i * 0.5 + 0.4, speaker_id: 'speaker_0' }));
      return new Response(JSON.stringify({ language_code: 'zho', words }), { status: 200, headers: { 'character-cost': '24', 'x-region': 'us' } });
    }
    return new Response('not found', { status: 404 });
  };
}
async function drainStt(env, id) { for (let k = 0; k < 8; k++) { const r = await runLab(env, id, sttDeps); if (!r.retryIn) return; } throw new Error('實驗沒有結束'); }

test('stt 模式：lab:queue 開始、spec 留 mode／sec；只打 ElevenLabs 與 env.AI，不碰 Gemini／OpenAI；摘要只有數字', async () => {
  const log = [], { db, env } = sttEnv(fx('seg-tail.m4a'), log); rows.length = 0;
  const orig = globalThis.fetch; globalThis.fetch = sttFetch(log);
  try {
    await setSetting(env, 'lab:queue', '{"mode":"stt","sec":40}');
    await sweepLab(env);
    const row = db.prepare('SELECT id, spec FROM lab_runs').get();
    assert.deepEqual(JSON.parse(row.spec), { mode: 'stt', sec: 40 });
    await drainStt(env, row.id);
    const run = (await handleAdminLab(env, { method: 'GET' })).runs[0], r = run.result, s = run.summary;
    assert.equal(run.status, 'done');
    // 網路：只有 ElevenLabs 一次；Gemini、OpenAI 一次都沒有
    const urls = log.filter(x => /^https?:/.test(x));
    assert.deepEqual(urls, ['https://api.elevenlabs.io/v1/speech-to-text']);
    assert.equal(log.some(x => /googleapis|openai\.com|generateContent|audio\/transcriptions/.test(x)), false);
    assert.equal(log.filter(x => x.startsWith('ai:')).length, 1); assert.match(log.find(x => x.startsWith('ai:')), /^ai:@cf\/openai\/whisper-large-v3-turbo:以下是繁體中$/);
    const kt = log.find(x => x.startsWith('keyterms:')).split(':');
    assert.ok(+kt[1] > 0, '有帶 keyterms'); assert.deepEqual(kt.slice(2), ['zh', 'true', 'el-test']);
    // 結果
    assert.equal(r.pick.sec, 40); assert.ok(r.pick.dur <= 40 && r.pick.dur > 20); assert.equal(r.pick.keyterms, +kt[1]);
    assert.deepEqual([r.s1.engine, r.s1.ok, r.s1.text, r.s1.han, r.s1.simplified, r.s1.keytermsUsed], ['scribe', true, SECRET, 20, 0, +kt[1]]);
    assert.equal(r.s1.rawSimplified, 6, 'Scribe 原始輸出是簡體（稣圣经纶会体）');
    assert.deepEqual(r.s1.credits, { 'character-cost': '24' });
    assert.equal(r.s2.engine, 'cfwhisper'); assert.equal(r.s2.ok, true); assert.equal(r.s2.simplified, 0, '輸出已轉成繁體'); assert.ok(r.s2.rawSimplified >= 5, 'Whisper 原始輸出是簡體');
    assert.ok(r.s2.text.includes('這是召會的經綸')); assert.equal(r.fallback, undefined, 'Scribe 成功就沒有換引擎');
    // 記帳：各一次，依秒數
    assert.deepEqual(rows.map(x => [x.provider, x.model, x.kind, x.inTok]), [['elevenlabs', 'scribe_v3', 'lab', Math.round(r.pick.dur)], ['cloudflare', 'cf-whisper-large-v3-turbo', 'lab', Math.round(r.pick.dur)]]);
    // 摘要：沒有文字
    assert.equal(s.mode, 'stt'); assert.equal(s.s1.han, 20); assert.equal(s.s1.rawSimplified, 6); assert.equal(s.s2.rawSimplified, r.s2.rawSimplified);
    const flat = JSON.stringify(s);
    for (const secret of ['主耶穌', '召會', '召会', '主日信息', 'a.m4a', 'character-cost']) assert.equal(flat.includes(secret), false, '摘要不能含 ' + secret);
  } finally { globalThis.fetch = orig; }
});

test('stt 模式 forceFail=scribe：s1 失敗（不送出）、依 segChain 換成 cfwhisper、s2 成功；sec 夾在 10～60', async () => {
  const log = [], { db, env } = sttEnv(fx('seg-tail.m4a'), log); rows.length = 0;
  const orig = globalThis.fetch; globalThis.fetch = sttFetch(log);
  try {
    const id = await startLab(env, { mode: 'stt', sec: 999, forceFail: 'scribe', extra: 'x' });
    assert.deepEqual(JSON.parse(db.prepare('SELECT spec FROM lab_runs').get().spec), { mode: 'stt', sec: 60, forceFail: 'scribe' });
    await drainStt(env, id);
    const run = (await handleAdminLab(env, { method: 'GET' })).runs[0], r = run.result;
    assert.equal(run.status, 'done');
    assert.equal(log.filter(x => /^https?:/.test(x)).length, 0, '強制失敗：ElevenLabs 也不送');
    assert.equal(r.s1.ok, false); assert.equal(r.s1.forced, true); assert.match(r.s1.error, /強制失敗/);
    assert.equal(r.fallback, 'cfwhisper'); assert.equal(run.summary.fellBack, 1);
    assert.equal(r.s2.ok, true); assert.equal(r.s2.engine, 'cfwhisper');
    assert.deepEqual(rows.map(x => x.provider), ['cloudflare']);
    assert.deepEqual(run.summary.s1, { ok: false, forced: true });
  } finally { globalThis.fetch = orig; }
  assert.deepEqual([sttSec(undefined), sttSec(3), sttSec(45), sttSec(999), sttSec('abc')], [40, 10, 45, 60, 40]);
});
