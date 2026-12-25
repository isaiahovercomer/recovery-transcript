// 1.31.0：ElevenLabs Scribe 為主、Cloudflare Workers AI Whisper 備援；Gemini 音訊預設關閉（ElevenLabs、Workers AI、Gemini 都用假的）
import { FRONT, API } from './_version.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { handlePipelines, runPipeline } from '../src/pipeline.js';
import { runJob } from '../src/jobs.js';
import { scribeTranscribe, scribeKeyterms, scribeOutput, speakerNamer, wordsToSegments, wordsToText, splitWords, KEYTERMS_MAX, RECOVERY_TERMS, SCRIBE_MODEL } from '../src/scribe-stt.js';
import { cfWhisperTranscribe, cfPrompt, CF_WHISPER, CF_NO_SPEAKER } from '../src/cf-whisper.js';
import { segChain, effectiveSegMode, geminiAudioOn, segKeyterms, engineReady } from '../src/seg-audio.js';
import { liveEngine, liveJobSpec } from '../src/live.js';
import { priceFor, PER_SECOND_MODELS } from '../src/pricing.js';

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
/** 假的 Workers AI：記下每次收到的參數，回簡體字（後端要轉成繁體） */
function fakeAI(log, { fail = false } = {}) {
  return { run: async (model, input) => {
    log.ai.push({ model, ...input, audio: typeof input.audio === 'string' ? input.audio.length : -1 });
    if (fail) throw new Error(fail === true ? 'AiError: invalid input' : fail);
    return { text: simp(log.ai.length), segments: [{ text: simp(log.ai.length) }], transcription_info: { duration: 300 } };
  } };
}
const simp = k => Array.from({ length: 220 }, (_, i) => `第${k}段第${i}句这是召会的经纶。`).join('');
function setup(bytes, { name = 'a.wav', mime = 'audio/wav', ai = null, env: extra = {} } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  const env = { DB: d1(db), FILES: r2(bytes), ...(ai ? { AI: ai } : {}), ...extra, JOBS: { idFromName: n => n, get: () => ({ fetch: async () => new Response('ok') }) } };
  db.prepare("INSERT INTO meetings (id, owner_id, title, is_public, created_at, updated_at) VALUES ('m1', 'u1', '測試', 0, 0, 0)").run();
  db.prepare("INSERT INTO meeting_files (id, meeting_id, kind, name, mime, size, r2_key, uploader_id, created_at) VALUES ('abcdef12', 'm1', 'audio', ?, ?, ?, 'k', 'u1', 0)").run(name, mime, bytes.length);
  return { db, env };
}
// 線上設定的樣子：getConfig 合併預設後 geminiAudio 是 false
const CONF = { cap: 0, textOrder: 'gemini', geminiTier: '1', geminiAudio: false, segMode: 'off', sharedVocab: '共用詞一\n共用詞二' };
const mkDeps = (keys, rows = []) => ({ getKey: async (env, name) => ({ gemini: 'g-text', ...keys })[name] || '', record: async (env, u, row) => { rows.push(row); }, getConfig: async () => CONF, monthCost: async () => 0 });
const user = { id: 'u1', role: 'user', status: 'approved' };
const tpl = { kind: 'generate', model: 'gemini-pro', body: { contents: [{ parts: [{ file_data: { file_uri: '__ORIG_URI__', mime_type: '__ORIG_MIME__' } }, { text: '請聽寫 __FROM__ 到 __TO__' }] }] } };
const startBody = (extra = {}) => ({ label: '測試', name: '主日信息', type: 'message', localId: 'L9', cfg: { models: { light: 'gemini-light', analyze: 'gemini-pro' }, glossary: ['神聖的經綸', '分賜', '壞<詞>'] }, orig: { meetingId: 'm1', fileId: 'abcdef12', duration: 1, llm: tpl }, ...extra });
const sse = obj => new Response('data: ' + JSON.stringify(obj) + '\n\n', { status: 200 });
const reply = text => sse({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } });
/** Scribe 的 words：每秒一個字，兩位發言者輪流（每 30 秒換人） */
function words(from, to, { speakers = true } = {}) {
  const out = [];
  for (let t = from; t < to; t++) {
    out.push({ text: (t % 10 === 9 ? '經綸。' : '主') + t, type: 'word', start: t, end: t + 0.8, ...(speakers ? { speaker_id: 'speaker_' + (Math.floor(t / 30) % 2) } : {}) });
    out.push({ text: ' ', type: 'spacing', start: t + 0.8, end: t + 1 });
  }
  return out;
}
function wav(sec) {
  const sr = 8000, n = sr * sec, b = new Uint8Array(44 + n * 2), v = new DataView(b.buffer);
  const w = (o, s) => [...s].forEach((c, i) => { b[o + i] = c.charCodeAt(0); });
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  return b;
}
/** 假的 ElevenLabs／Gemini／OpenAI：log 記每家被叫了幾次（Gemini 只記「聽音訊」的請求） */
function fakeFetch(log, { scribe = null } = {}) {
  return async (url, init = {}) => {
    url = String(url);
    if (url.includes('api.line.me')) return new Response('{}', { status: 200 });
    if (url.includes('api.elevenlabs.io/v1/speech-to-text')) {
      const fd = init.body; const f = {};
      for (const [k, v] of fd.entries()) { if (k === 'file') f.file = { name: v.name, type: v.type, size: v.size }; else (f[k] = f[k] || []).push(v); }
      f.key = init.headers['xi-api-key'];
      log.scribe.push(f);
      if (scribe) { const r = await scribe(log.scribe.length, f, init); if (r) return r; }
      return new Response(JSON.stringify({ language_code: 'zho', text: 'x', words: words(0, 300) }), { status: 200, headers: { 'character-cost': '300', 'x-request-id': 'r1' } });
    }
    if (url.includes('api.openai.com')) { log.openai.push(url); return new Response('{"error":{"message":"不該叫到"}}', { status: 500 }); }
    if (url.includes('generativelanguage.googleapis.com/upload') || url.includes('/files')) { log.gfiles.push(url); return new Response('{}', { status: 500 }); }
    if (url.includes('streamGenerateContent')) {
      const b = JSON.parse(init.body);
      const part = b.contents[0].parts[0];
      if (part.inline_data || part.file_data) { log.gaudio.push(url); return new Response('{"error":{"message":"不該叫到"}}', { status: 500 }); }
      const sys = (b.systemInstruction && b.systemInstruction.parts[0].text) || '';
      if (sys.includes('"starts"')) return reply('{"starts":[2]}');
      if (sys.includes('"edits"')) return reply('{"edits":[]}');
      if (sys.includes('"verses"')) return reply('{"verses":[],"hymns":[],"books":[]}');
      return reply(part.text);
    }
    return new Response('not found', { status: 404 });
  };
}
const newLog = () => ({ scribe: [], openai: [], gaudio: [], gfiles: [], ai: [] });
const start = (env, body, conf = CONF) => handlePipelines(env, new Request('https://x/pipelines', { method: 'POST', body: JSON.stringify(body) }), user, '/pipelines', conf);
const view = async (env, id) => (await handlePipelines(env, new Request('https://x/pipelines/' + id), user, '/pipelines/' + id)).json();
async function drain(env, db, id, deps) {
  for (let k = 0; k < 80; k++) {
    for (const j of db.prepare("SELECT id FROM jobs WHERE status = 'queued' AND kind = 'seg'").all()) await runJob(env, j.id, deps);
    const r = await runPipeline(env, id, deps);
    if (!r.retryIn) return k;
  }
  throw new Error('流程沒有結束');
}
const noGemini = (db, log) => {
  assert.equal(log.gaudio.length, 0, '沒有用 Gemini 聽音訊');
  assert.equal(log.openai.length, 0, '沒有用 OpenAI 語音');
  const t = db.prepare("SELECT name FROM sqlite_master WHERE name = 'gemini_files'").get();
  assert.equal(t ? db.prepare('SELECT COUNT(*) AS c FROM gemini_files').get().c : 0, 0, '沒有把原檔交給 Gemini');
};

/* ---------- 單元 ---------- */
test('keyterms：個人詞彙 → 共用詞彙 → 內建詞彙；去重、限長、過濾 < > { } [ ] \\，最多 100 個', () => {
  const k = scribeKeyterms([['召會', ' 召會 ', 'a<b', 'c{d}', 'e[f]', 'g\\h', 'x'.repeat(51), 'one two three four five six', '分賜'], '共用一\n共用二,共用三', RECOVERY_TERMS]);
  assert.deepEqual(k.slice(0, 5), ['召會', '分賜', '共用一', '共用二', '共用三']);
  assert.ok(!k.some(w => /[<>{}[\]\\]/.test(w) || w.length > 50));
  assert.equal(new Set(k).size, k.length);
  assert.equal(scribeKeyterms([Array.from({ length: 500 }, (_, i) => '詞' + i)]).length, KEYTERMS_MAX);
  assert.equal(KEYTERMS_MAX, 100);
  assert.ok(RECOVERY_TERMS.length >= 40 && RECOVERY_TERMS.includes('神聖的經綸') && RECOVERY_TERMS.includes('李常受'));
  const st = segKeyterms({ cfg: { glossary: ['個人詞'] } }, { sharedVocab: '共用詞' });
  assert.deepEqual(st.slice(0, 3), ['個人詞', '共用詞', RECOVERY_TERMS[0]]);
});

test('words → 交通會議發言段（@spk_1：…一行一位）；聚會信息依停頓換行；整檔依時間分段', () => {
  const segs = wordsToSegments(words(0, 70));
  assert.deepEqual(segs.map(s => s.speaker), ['spk_1', 'spk_2', 'spk_1']);
  assert.equal(segs[1].start, 30);
  assert.ok(segs[0].text.startsWith('主0主1') && !segs[0].text.includes('主30'));
  const t = wordsToText([{ text: '一二三四五六七八九十一二三四五六七八九十', type: 'word', start: 0, end: 5 }, { text: '停頓之後', type: 'word', start: 8, end: 9 }]);
  assert.equal(t.split('\n').length, 2, '停頓 1.2 秒以上換行');
  const by = splitWords(words(0, 700), [{ i: 0, start: 0, dur: 300 }, { i: 1, start: 300, dur: 300 }, { i: 2, start: 600, dur: 90 }]);
  assert.equal(by.get(0).filter(w => w.type === 'word').length, 300);
  assert.equal(by.get(1)[0].start, 300);
  assert.equal(by.get(2).filter(w => w.type === 'word').length, 100, '最後一段之後的字也算最後一段');
});

// Scribe 的 words：字和 spacing 交錯（spacing 的 text 是空白）
const seq = (...ts) => ts.flatMap((t, i) => (i ? [{ text: ' ', type: 'spacing', start: i, end: i }] : []).concat({ text: t, type: 'word', start: i, end: i + 0.5 }));
test('1.31.1 words → 文字：英文標點後保留空格；中文之間不加空格；中英交界維持現狀', () => {
  assert.equal(wordsToText(seq('Yes,', 'entirely,', 'absolutely.', 'Dear', 'saints,', 'I', 'speak')), 'Yes, entirely, absolutely. Dear saints, I speak');
  assert.equal(wordsToText(seq('anymore.', 'We', 'pray;', 'Amen!', 'The', 'Lord', 'said:', 'Come', 'now"', 'and', 'see)', 'all', "saints'", '3', 'times.', 'Ok?', 'Yes')),
    'anymore. We pray; Amen! The Lord said: Come now" and see) all saints\' 3 times. Ok? Yes', '結尾 " ) \' 之後也補空格');
  assert.equal(wordsToText([{ text: 'Hello', type: 'word' }, { text: ',', type: 'word' }, { text: ' ', type: 'spacing' }, { text: 'world', type: 'word' }, { text: '.', type: 'word' }]), 'Hello, world.', '標點本身前面不加空格');
  assert.equal(wordsToText(seq('我們', '在', '召會', '中，', '大家', '都', '說。', '阿們')), '我們在召會中，大家都說。阿們');
  assert.equal(wordsToText(seq('我們', '讀', 'John', '3:16', '這', '一', '節。', 'Amen.', '主', '說', 'OK')), '我們讀John 3:16這一節。Amen.主說OK');
  assert.equal(wordsToSegments(seq('Dear', 'saints,', 'I', 'speak.', 'Amen')).map(s => s.text).join(''), 'Dear saints, I speak. Amen', '交通會議發言段也一樣');
});

test('scribeTranscribe：multipart 欄位、金鑰標頭、發言者、額度標頭', async () => {
  const orig = globalThis.fetch, log = newLog();
  try {
    globalThis.fetch = fakeFetch(log);
    const out = await scribeTranscribe('xi-test', { bytes: new Uint8Array(100), mime: 'audio/mp4', ext: 'm4a', keyterms: [...Array.from({ length: 150 }, (_, i) => '詞' + i), 'bad<term>'], meeting: true });
    const f = log.scribe[0];
    assert.equal(f.key, 'xi-test');
    assert.deepEqual(f.model_id, ['scribe_v3']); assert.deepEqual(f.language_code, ['zh']); assert.deepEqual(f.diarize, ['true']);
    assert.deepEqual(f.tag_audio_events, ['false']); assert.deepEqual(f.timestamps_granularity, ['word']);
    assert.equal(f.keyterms.length, 100, '最多帶 100 個（超過會每次至少算 20 秒）');
    assert.ok(!f.keyterms.includes('bad<term>'));
    assert.deepEqual(f.file, { name: 'audio.m4a', type: 'audio/mp4', size: 100 });
    assert.match(out.text, /^@spk_1：主0/); assert.match(out.text, /\n@spk_2：主30/);
    assert.equal(out.segments.length, 10); assert.equal(out.keytermsUsed, 100); assert.equal(out.audioSec, 300);
    assert.deepEqual(out.credits, { 'character-cost': '300' });
    // 聚會信息：純文字，沒有發言者標記
    const msg = await scribeTranscribe('xi-test', { bytes: new Uint8Array(10), meeting: false });
    assert.ok(!msg.text.includes('@spk')); assert.ok(msg.text.includes('主0主1'));
  } finally { globalThis.fetch = orig; }
});

test('Scribe 回簡體（language_code=zho）：聚會信息、交通會議各發言段、整檔分段後都轉成繁體；@spk_ 格式不變；白名單照舊', async () => {
  const simpWords = (s, t0 = 0, spk = null) => [...s].map((ch, i) => ({ text: ch, type: 'word', start: t0 + i * 0.3, end: t0 + i * 0.3 + 0.2, ...(spk ? { speaker_id: spk } : {}) }));
  const A = '他进来时，先在门外把鞋子擦干净。', B = '请把報名表交给召会的同工。';   // 報名表是 s2t 白名單（不會變成「報名錶」）
  const ws = [...simpWords(A, 0, 'speaker_0'), ...simpWords(B, 10, 'speaker_1')];
  const orig = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ language_code: 'zho', text: A + B, words: ws }), { status: 200 });
    const m = await scribeTranscribe('k', { bytes: new Uint8Array(10), meeting: true });
    assert.equal(m.text, '@spk_1：他進來時，先在門外把鞋子擦乾淨。\n@spk_2：請把報名表交給召會的同工。');
    assert.deepEqual(m.segments.map(s => [s.speaker, s.start]), [['spk_1', 0], ['spk_2', 10]]);
    assert.equal(m.segments[0].text, '他進來時，先在門外把鞋子擦乾淨。');
    assert.equal(m.rawSimplified, 9, '进来时门干净 + 请给会');
    const msg = await scribeTranscribe('k', { bytes: new Uint8Array(10), meeting: false });
    assert.ok(msg.text.includes('他進來時') && msg.text.includes('擦乾淨') && msg.text.includes('報名表交給召會'));
    assert.ok(!/[进来时门干净请给会]/.test(msg.text), '沒有簡體字留下');
    assert.equal(msg.rawSimplified, 9);
    // 只有 text、沒有 words 也轉
    globalThis.fetch = async () => new Response(JSON.stringify({ language_code: 'zho', text: A }), { status: 200 });
    assert.equal((await scribeTranscribe('k', { bytes: new Uint8Array(10) })).text, '他進來時，先在門外把鞋子擦乾淨。');
  } finally { globalThis.fetch = orig; }
  // 整檔路線：字分到各段後再整理，每段都是繁體；發言者代號跨段一致
  const by = splitWords(ws, [{ i: 0, start: 0, dur: 10 }, { i: 1, start: 10, dur: 10 }]), name = speakerNamer();
  const parts = [0, 1].map(i => scribeOutput({}, { meeting: true, words: by.get(i), name }).text);
  assert.deepEqual(parts, ['@spk_1：他進來時，先在門外把鞋子擦乾淨。', '@spk_2：請把報名表交給召會的同工。']);
  assert.equal(scribeOutput({}, { words: by.get(0) }).text, '他進來時，先在門外把鞋子擦乾淨。');
});

test('scribeTranscribe 錯誤分類：401 金鑰、402／quota_exceeded 額度、429 與 5xx 重試、連不上、逾時', async () => {
  const orig = globalThis.fetch;
  const call = () => scribeTranscribe('k', { bytes: new Uint8Array(10), timeoutMs: 50 });
  const with_ = (status, body) => { globalThis.fetch = async () => new Response(JSON.stringify(body), { status }); };
  try {
    with_(401, { detail: { status: 'invalid_api_key', message: 'Invalid API key' } });
    await assert.rejects(call, e => /金鑰無效/.test(e.message) && e.status === 401 && !e.retry && !e.quota);
    with_(401, { detail: { status: 'quota_exceeded', message: 'This request exceeds your quota.' } });
    await assert.rejects(call, e => /額度不足/.test(e.message) && e.quota === true && !e.retry);
    with_(402, { detail: { message: 'Payment required' } });
    await assert.rejects(call, e => e.quota === true && e.status === 402);
    with_(429, { detail: { status: 'too_many_concurrent_requests', message: 'busy' } });
    await assert.rejects(call, e => e.retry === true && e.status === 429 && !e.quota);
    with_(503, { detail: 'unavailable' });
    await assert.rejects(call, e => e.retry === true && e.status === 503);
    with_(400, { detail: { message: 'bad file' } });
    await assert.rejects(call, e => !e.retry && /ElevenLabs 400/.test(e.message));
    globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
    await assert.rejects(call, e => e.retry === true && /連不上 ElevenLabs/.test(e.message));
    globalThis.fetch = (u, init) => new Promise((res, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
    await assert.rejects(call, e => e.retry === true && e.timeout === true && /逾時/.test(e.message));
  } finally { globalThis.fetch = orig; }
});

test('Cloudflare Whisper：參數（base64、zh、vad、提示詞）、簡轉繁、交通會議整段一位發言者、太大不送', async () => {
  const log = newLog(), env = { AI: fakeAI(log) };
  const out = await cfWhisperTranscribe(env, { bytes: new Uint8Array(3000), prompt: cfPrompt('message', ['神聖的經綸', '分賜']) });
  const a = log.ai[0];
  assert.equal(a.model, CF_WHISPER); assert.equal(a.task, 'transcribe'); assert.equal(a.language, 'zh'); assert.equal(a.vad_filter, true); assert.equal(a.condition_on_previous_text, false);
  assert.equal(a.audio, 4000, 'audio 是 base64 字串');
  assert.match(a.initial_prompt, /^以下是繁體中文.*神聖的經綸、分賜。$/); assert.ok(a.initial_prompt.length <= 201);
  assert.ok(out.text.includes('這是召會的經綸') && !out.text.includes('这是'), '轉成繁體');
  assert.equal(out.audioSec, 300);
  const m = await cfWhisperTranscribe(env, { bytes: new Uint8Array(10), meeting: true });
  assert.match(m.text, /^@spk_1：/); assert.equal(m.text.split('\n').length, 1); assert.equal(m.flag, CF_NO_SPEAKER);
  await assert.rejects(() => cfWhisperTranscribe(env, { bytes: new Uint8Array(26 * 1024 * 1024) }), /25MB/);
  await assert.rejects(() => cfWhisperTranscribe({}, { bytes: new Uint8Array(10) }), /Workers AI/);
  assert.ok(cfPrompt('meeting', Array.from({ length: 100 }, (_, i) => '很長的詞彙' + i)).length <= 201);
});

test('引擎順序：Gemini 音訊沒開時絕不選 Gemini；scribe 也不自動換 OpenAI；交通會議也走 Scribe', () => {
  const off = { geminiAudio: false };
  assert.equal(geminiAudioOn({}), false); assert.equal(geminiAudioOn({ geminiAudio: 'true' }), false, '只認真的 true');
  assert.equal(effectiveSegMode({ segMode: 'off' }), 'scribe', '線上存的 off：Gemini 音訊沒開就照 scribe 做');
  assert.equal(effectiveSegMode({ segMode: 'off', geminiAudio: true }), 'off');
  assert.deepEqual(segChain({ engine: 'scribe' }, 'message', off), ['scribe', 'cfwhisper']);
  assert.deepEqual(segChain({ engine: 'scribe' }, 'meeting', off), ['scribe', 'cfwhisper']);
  assert.deepEqual(segChain({ engine: 'scribe' }, 'message', { geminiAudio: true }), ['scribe', 'cfwhisper', 'gemini']);
  assert.deepEqual(segChain({ engine: 'openai' }, 'message', off), ['openai'], '舊模式 openai：Gemini 備援要開了才有');
  assert.deepEqual(segChain({ engine: 'gemini' }, 'message', off), ['openai'], '舊模式 gemini：沒開就跳過 Gemini');
  assert.deepEqual(segChain({ engine: 'gemini' }, 'meeting', off), ['scribe', 'cfwhisper']);
  assert.deepEqual(segChain({ engine: 'gemini' }, 'meeting', { geminiAudio: true }), ['gemini']);
  assert.deepEqual(segChain({ engine: 'openai', forced: true }, 'meeting', off), ['openai'], '使用者自己選的照舊');
  for (const type of ['message', 'meeting']) for (const segMode of ['scribe', 'off']) assert.equal(liveEngine(type, { segMode, geminiAudio: false }), 'scribe');
  assert.equal(liveEngine('meeting', { segMode: 'openai', geminiAudio: false }), 'scribe');
  assert.equal(liveEngine('message', { segMode: 'gemini', geminiAudio: false }), 'openai');
  const spec = { type: 'meeting', name: 'x', cfg: { glossary: ['個人詞'] }, live: { llm: tpl } };
  const lj = liveJobSpec(spec, { dur: 300, overlap: 2 }, { key: 'live/p/0', mime: 'audio/mp4' }, 'scribe', { sharedVocab: '共用詞' });
  assert.equal(lj.model, SCRIBE_MODEL); assert.equal(lj.body.provider, 'scribe'); assert.equal(lj.body.whole, 1); assert.equal(lj.body.meeting, 1); assert.equal(lj.body.dur, 302);
  assert.deepEqual(lj.body.keyterms.slice(0, 2), ['個人詞', '共用詞']);
  const cj = liveJobSpec(spec, { dur: 300 }, { key: 'k', mime: 'audio/mp4' }, 'cfwhisper', {});
  assert.equal(cj.model, 'cf-whisper-large-v3-turbo'); assert.match(cj.body.prompt, /交通會議/);
});

test('記帳：scribe_v3、cf-whisper-large-v3-turbo 依秒數計價（每百萬秒），不拿來當最貴估價', async () => {
  const { VERSION } = await import('../src/index.js');
  assert.equal(VERSION, API);
  assert.ok(PER_SECOND_MODELS.has('scribe_v3') && PER_SECOND_MODELS.has('cf-whisper-large-v3-turbo'));
  const prices = { scribe_v3: { in: 55.56, out: 0 }, 'cf-whisper-large-v3-turbo': { in: 8.61, out: 0 }, 'whisper-large-v3-turbo': { in: 0, out: 0 } };
  assert.equal(priceFor(prices, 'cf-whisper-large-v3-turbo').in, 8.61, '不會配到 Groq 的 whisper-large-v3-turbo');
  assert.ok(Math.abs(3600 * 55.56 / 1e6 - 0.2) < 0.001); assert.ok(Math.abs(3600 * 8.61 / 1e6 - 0.031) < 0.001);
  const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
  assert.match(toml, /\[ai\]\s*\nbinding = "AI"/);
  assert.doesNotMatch(toml, /^STT_FORCE_FAIL\s*=/m, '正式環境不設強制失敗');
});

/* ---------- 流程 ---------- */
test('線上設定 segMode=off、Gemini 音訊沒開：每段 5 分鐘交給 Scribe（帶 keyterms），全部做完；不經過 Gemini／OpenAI', async () => {
  const bytes = wav(660), log = newLog(), rows = [];
  const { db, env } = setup(bytes, { ai: fakeAI(log), env: { ELEVENLABS_API_KEY: 'xi-k' } });
  const deps = mkDeps({ elevenlabs: 'xi-k', gemini: 'g', openai: 'o' }, rows);
  const orig = globalThis.fetch; globalThis.fetch = fakeFetch(log, { scribe: (n, f) => new Response(JSON.stringify({ words: words(0, Math.round(Number(f.file.size) > 5e6 ? 362 : 300)) }), { status: 200 }) });
  try {
    const out = await (await start(env, startBody())).json();
    assert.deepEqual(out.chunks.map(c => [c.start, c.dur, c.overlap]), [[0, 300, 0], [300, 360, 2]], 'Tier 1 也不縮成 3.5 分鐘（不會用到 Gemini）');
    await drain(env, db, out.id, deps);
    const v = await view(env, out.id);
    assert.equal(v.status, 'done', JSON.stringify(v.chunks.map(c => [c.stage, c.error])));
    assert.equal(v.orig.seg, 'scribe');
    assert.equal(log.scribe.length, 2); assert.equal(log.ai.length, 0);
    assert.deepEqual(log.scribe[0].keyterms.slice(0, 4), ['神聖的經綸', '分賜', '共用詞一', '共用詞二']);
    noGemini(db, log);
    const jobs = db.prepare('SELECT model, result FROM jobs ORDER BY rowid').all();
    assert.deepEqual(jobs.map(j => [j.model, JSON.parse(j.result).provider, JSON.parse(j.result).model]), [['scribe_v3', 'scribe', 'scribe_v3'], ['scribe_v3', 'scribe', 'scribe_v3']]);
    assert.deepEqual(rows.filter(r => r.kind === 'seg').map(r => [r.provider, r.model, r.inTok]), [['elevenlabs', 'scribe_v3', 300], ['elevenlabs', 'scribe_v3', 362]]);
  } finally { globalThis.fetch = orig; }
});

test('STT_FORCE_FAIL=scribe：Scribe 失敗 → 這一段改用 Cloudflare Whisper（簡轉繁），流程做完；記帳 provider=cloudflare', async () => {
  const log = newLog(), rows = [];
  const { db, env } = setup(wav(300), { ai: fakeAI(log), env: { STT_FORCE_FAIL: 'scribe' } });
  const deps = mkDeps({ elevenlabs: 'xi-k' }, rows);
  const orig = globalThis.fetch; globalThis.fetch = fakeFetch(log);
  try {
    const out = await (await start(env, startBody(), { ...CONF, segMode: 'scribe' })).json();
    await drain(env, db, out.id, deps);
    const v = await view(env, out.id);
    assert.equal(v.status, 'done', JSON.stringify(v.chunks.map(c => [c.stage, c.error])));
    assert.equal(log.scribe.length, 0, '強制失敗時沒有真的送出'); assert.equal(log.ai.length, 1);
    assert.match(v.chunks[0].data.flags.raw0, /換另一個辨識引擎/);
    assert.ok(v.chunks[0].data.raw.includes('召會的經綸'));
    noGemini(db, log);
    assert.deepEqual(db.prepare('SELECT model, status FROM jobs ORDER BY rowid').all().map(j => [j.model, j.status]), [['scribe_v3', 'error'], ['cf-whisper-large-v3-turbo', 'done']]);
    assert.equal(JSON.parse(db.prepare("SELECT result FROM jobs WHERE status = 'done'").get().result).provider, 'cfwhisper');
    assert.deepEqual(rows.filter(r => r.kind === 'seg').map(r => [r.provider, r.model, r.inTok]), [['cloudflare', 'cf-whisper-large-v3-turbo', 300]]);
  } finally { globalThis.fetch = orig; }
});

test('Scribe 額度用完、Cloudflare 也失敗：這一段標成失敗（可在網頁重做），不退回 Gemini 整檔、不改用 OpenAI', async () => {
  const log = newLog();
  const { db, env } = setup(wav(300), { ai: fakeAI(log, { fail: true }) });
  const deps = mkDeps({ elevenlabs: 'xi-k', gemini: 'g', openai: 'o' });
  const orig = globalThis.fetch; globalThis.fetch = fakeFetch(log, { scribe: () => new Response(JSON.stringify({ detail: { status: 'quota_exceeded', message: 'quota' } }), { status: 401 }) });
  try {
    const out = await (await start(env, startBody())).json();
    await drain(env, db, out.id, deps);
    const v = await view(env, out.id);
    assert.equal(v.chunks[0].stage, 'error');
    assert.match(v.chunks[0].error, /這一小段兩個辨識引擎都沒有成功.*可以在網頁上重做/);
    assert.notEqual(v.status, 'running');
    assert.equal(log.scribe.length, 1); assert.ok(log.ai.length >= 1);
    noGemini(db, log);
  } finally { globalThis.fetch = orig; }
});

test('沒有 ElevenLabs 金鑰：直接用 Cloudflare Whisper；兩家都不能用：標成失敗、說清楚', async () => {
  const log = newLog();
  const a = setup(wav(300), { ai: fakeAI(log) });
  const orig = globalThis.fetch; globalThis.fetch = fakeFetch(log);
  try {
    assert.equal(await engineReady(a.env, mkDeps({}), 'cfwhisper'), true);
    assert.equal(await engineReady(a.env, mkDeps({}), 'scribe'), false);
    const out = await (await start(a.env, startBody())).json();
    await drain(a.env, a.db, out.id, mkDeps({ gemini: 'g' }));
    assert.equal((await view(a.env, out.id)).status, 'done');
    assert.equal(log.scribe.length, 0); assert.equal(log.ai.length, 1);
    const b = setup(wav(300));
    const o2 = await (await start(b.env, startBody())).json();
    await drain(b.env, b.db, o2.id, mkDeps({ gemini: 'g' }));
    const v = await view(b.env, o2.id);
    assert.equal(v.chunks[0].stage, 'error'); assert.match(v.chunks[0].error, /ElevenLabs 金鑰或 Cloudflare Workers AI/);
    noGemini(b.db, log);
  } finally { globalThis.fetch = orig; }
});

test('交通會議：也走 Scribe（@spk_n 一行一位）；備援 Cloudflare 時整段一位並註明無法分辨發言者', async () => {
  const log = newLog();
  const orig = globalThis.fetch; globalThis.fetch = fakeFetch(log);
  try {
    const { db, env } = setup(fx('seg-cbr.mp3'), { name: 'a.mp3', mime: 'audio/mpeg', ai: fakeAI(log) });
    const out = await (await start(env, startBody({ type: 'meeting' }))).json();
    await drain(env, db, out.id, mkDeps({ elevenlabs: 'xi-k', gemini: 'g' }));
    const v = await view(env, out.id);
    assert.equal(v.orig.seg, 'scribe'); assert.equal(log.scribe.length, 1); assert.deepEqual(log.scribe[0].diarize, ['true']);
    assert.match(v.chunks[0].data.raw, /^@spk_1：/); assert.match(v.chunks[0].data.raw, /\n@spk_2：/);
    noGemini(db, log);

    const f = setup(fx('seg-cbr.mp3'), { name: 'a.mp3', mime: 'audio/mpeg', ai: { run: async () => ({ text: '', segments: [{ text: simp(1).slice(0, 200) }] }) }, env: { STT_FORCE_FAIL: 'scribe' } });
    const o2 = await (await start(f.env, startBody({ type: 'meeting', localId: 'L2' }))).json();
    await drain(f.env, f.db, o2.id, mkDeps({ elevenlabs: 'xi-k' }));
    const v2 = await view(f.env, o2.id);
    assert.equal(v2.chunks[0].stage === 'error', false, JSON.stringify(v2.chunks[0]));
    assert.match(v2.chunks[0].data.raw, /^@spk_1：.*召會/); assert.ok(!v2.chunks[0].data.raw.includes('@spk_2'));
    assert.match(v2.chunks[0].data.flags.raw0, new RegExp(CF_NO_SPEAKER));
  } finally { globalThis.fetch = orig; }
});

test('切不了的格式（WebM）：不退回 Gemini，整個檔送 Scribe 一次，依字的時間分到各段', async () => {
  const log = newLog(), rows = [];
  const webm = new Uint8Array(4000); webm.set([0x1a, 0x45, 0xdf, 0xa3]);
  const { db, env } = setup(webm, { name: 'a.webm', mime: 'audio/webm', ai: fakeAI(log) });
  const deps = mkDeps({ elevenlabs: 'xi-k', gemini: 'g', openai: 'o' }, rows);
  const orig = globalThis.fetch; globalThis.fetch = fakeFetch(log, { scribe: () => new Response(JSON.stringify({ words: words(0, 700) }), { status: 200 }) });
  try {
    const out = await (await start(env, startBody({ type: 'meeting', orig: { meetingId: 'm1', fileId: 'abcdef12', duration: 700, llm: tpl } }))).json();
    assert.deepEqual(out.chunks.map(c => [c.start, c.dur, c.overlap]), [[0, 300, 0], [300, 300, 0], [600, 100, 0]]);
    await drain(env, db, out.id, deps);
    const v = await view(env, out.id);
    assert.equal(v.status, 'done', JSON.stringify(v.chunks.map(c => [c.stage, c.error])));
    assert.equal(v.orig.seg, 'scribe'); assert.deepEqual(v.prep, { status: 'done', seg: true });
    assert.equal(log.scribe.length, 1, '整個檔只送一次'); assert.deepEqual(log.scribe[0].file, { name: 'audio.webm', type: 'audio/webm', size: 4000 });
    assert.deepEqual(v.chunks.map(c => c.mode), ['whole', 'whole', 'whole']);
    assert.match(v.chunks[1].data.raw, /主300/); assert.ok(!v.chunks[1].data.raw.includes('主299'));
    assert.match(v.chunks[2].data.raw, /經綸。699/);
    noGemini(db, log);
    assert.deepEqual(rows.filter(r => r.kind === 'seg').map(r => [r.provider, r.model, r.inTok]), [['elevenlabs', 'scribe_v3', 700]]);
    // Gemini 音訊有開、舊模式（openai）：照舊走 Gemini 整檔路線
    const g = setup(webm, { name: 'a.webm', mime: 'audio/webm' });
    const o3 = await (await start(g.env, startBody({ orig: { meetingId: 'm1', fileId: 'abcdef12', duration: 700, llm: tpl } }), { segMode: 'openai', geminiAudio: true })).json();
    assert.equal((await view(g.env, o3.id)).orig.seg, undefined);
  } finally { globalThis.fetch = orig; }
});

test('整檔 Scribe 失敗：每段標成失敗並說明原因，不會卡住', async () => {
  const log = newLog();
  const webm = new Uint8Array(4000); webm.set([0x1a, 0x45, 0xdf, 0xa3]);
  const { db, env } = setup(webm, { name: 'a.webm', mime: 'audio/webm' });
  const orig = globalThis.fetch; globalThis.fetch = fakeFetch(log, { scribe: () => new Response('{"detail":{"message":"Invalid API key"}}', { status: 401 }) });
  try {
    const out = await (await start(env, startBody({ orig: { meetingId: 'm1', fileId: 'abcdef12', duration: 400, llm: tpl } }))).json();
    await drain(env, db, out.id, mkDeps({ elevenlabs: 'xi-bad' }));
    const v = await view(env, out.id);
    assert.deepEqual(v.chunks.map(c => c.stage), ['error', 'error']);
    assert.match(v.chunks[0].error, /整個檔送 ElevenLabs Scribe.*金鑰無效/);
    noGemini(db, log);
  } finally { globalThis.fetch = orig; }
});
