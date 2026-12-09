// 1.32.0：網頁裝置端辨識 POST /stt/transcribe（Scribe → Cloudflare Whisper）。ElevenLabs 用假的 fetch、Workers AI 用假的 env.AI
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { handle } from '../src/index.js';
import { parseTerms, billSeconds, SCRIBE_QUOTA_FLAG } from '../src/stt-proxy.js';
import { CF_NO_SPEAKER } from '../src/cf-whisper.js';

const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const MASTER_KEY = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');
const XI_KEY = 'xi-SECRET-KEY-9876';

function d1(db) {
  const runWith = (sql, args) => ({
    sql, args,
    async first() { return db.prepare(sql).get(...args) || null; },
    async all() { return { results: db.prepare(sql).all(...args) }; },
    async run() { const info = db.prepare(sql).run(...args); return { success: true, meta: { changes: info.changes || 0 } }; },
  });
  return {
    prepare(sql) { return { ...runWith(sql, []), bind: (...args) => runWith(sql, args) }; },
    async batch(stmts) { const out = []; for (const s of stmts) out.push(/^\s*(select|with)\b/i.test(s.sql || '') ? await s.all() : await s.run()); return out; },
  };
}
function user(db, { id, status = 'approved', role = 'user', token }) {
  const now = Date.now();
  db.prepare('INSERT INTO users (id, name, picture, status, role, note, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, id, '', status, role, '', now, now);
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, id, now + 864e5);
}
/** 假的 Workers AI：回簡體 */
function fakeAI(log, { fail = false } = {}) {
  return { run: async (model, input) => {
    log.ai.push({ model, prompt: input.initial_prompt || '', language: input.language });
    if (fail) throw new Error(fail === true ? 'AiError: 503 capacity temporarily exceeded' : fail);
    return { text: '这是召会的经纶', segments: [{ text: '这是召会的经纶' }, { text: '神圣的生命' }], transcription_info: { duration: 299 } };
  } };
}
function setup({ key = XI_KEY, ai = 'ok', env: extra = {} } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  const log = { scribe: [], ai: [], other: [] };
  const env = { DB: d1(db), MASTER_KEY, ALLOWED_ORIGINS: 'https://example.com', ...(key ? { ELEVENLABS_API_KEY: key } : {}), ...(ai ? { AI: fakeAI(log, { fail: ai === 'fail' ? true : false }) } : {}), ...extra };
  user(db, { id: 'u1', token: 'tok-1' });
  return { db, env, log };
}
/** Scribe 回應：簡體字；meeting 時兩位發言者 */
const scribeWords = meeting => [
  { text: '神圣', type: 'word', start: 0, end: 1, speaker_id: 'speaker_0' }, { text: '的', type: 'word', start: 1, end: 1.5, speaker_id: 'speaker_0' },
  { text: '经纶。', type: 'word', start: 1.5, end: 2, speaker_id: 'speaker_0' }, { text: ' ', type: 'spacing', start: 2, end: 2.2, speaker_id: 'speaker_0' },
  { text: '阿们', type: 'word', start: 3, end: 280.4, speaker_id: meeting ? 'speaker_1' : 'speaker_0' },
];
/** 假的 fetch：ElevenLabs 依 reply 回；OpenAI／Gemini 被叫到就記下來（不該發生） */
async function withFetch(log, reply, fn) {
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    url = String(url);
    if (url.startsWith('https://api.elevenlabs.io/v1/speech-to-text')) {
      const f = init.body;
      const got = { key: init.headers['xi-api-key'], diarize: f.get('diarize'), lang: f.get('language_code'), model: f.get('model_id'), keyterms: f.getAll('keyterms'), file: f.get('file') };
      log.scribe.push(got);
      const out = reply(got, log.scribe.length);
      if (out instanceof Error) throw out;
      return new Response(JSON.stringify(out.body), { status: out.status || 200, headers: { 'content-type': 'application/json' } });
    }
    log.other.push(url);
    return new Response('{}', { status: 500 });
  };
  try { return await fn(); } finally { globalThis.fetch = real; }
}
function sttReq({ token = 'tok-1', bytes = 25000, meeting = false, sec = 300, terms = ['七會所', '神聖的經綸'], name = '主日-1.ogg', prefer = '', method = 'POST' } = {}) {
  const h = new Headers(); if (token) h.set('authorization', 'Bearer ' + token);
  if (method !== 'POST') return new Request('https://api.test/stt/transcribe', { method, headers: h });
  const fd = new FormData();
  fd.append('meeting', meeting ? '1' : '0'); fd.append('sec', String(sec)); fd.append('terms', JSON.stringify(terms)); fd.append('name', name);
  if (prefer) fd.append('prefer', prefer);
  fd.append('file', new Blob([typeof bytes === 'number' ? new Uint8Array(bytes) : bytes], { type: 'audio/ogg' }), name);
  return new Request('https://api.test/stt/transcribe', { method: 'POST', headers: h, body: fd });
}
const usageRows = db => db.prepare('SELECT user_id, provider, model, kind, in_tokens, out_tokens FROM usage ORDER BY ts').all().map(r => ({ ...r }));
const noOtherProviders = log => assert.deepEqual(log.other.filter(u => /openai\.com|googleapis\.com|x\.ai|groq\.com|anthropic\.com/.test(u)), [], '不會自動呼叫 OpenAI／Gemini／Grok');

test('parseTerms：JSON 陣列或換行分隔，最多 100 個', () => {
  assert.deepEqual(parseTerms('["召會"," 職事 ",""]'), ['召會', '職事']);
  assert.deepEqual(parseTerms('召會\n職事\r\n\n經綸'), ['召會', '職事', '經綸']);
  assert.deepEqual(parseTerms(''), []); assert.deepEqual(parseTerms(null), []);
  assert.equal(parseTerms(JSON.stringify(Array.from({ length: 150 }, (_, i) => 'w' + i))).length, 100);
});

test('計費秒數：讀得出檔頭以它為準；讀不出來取辨識長度與前台秒數的較大者；都沒有照大小估', async () => {
  assert.equal(await billSeconds(new Uint8Array(25000), 300, 280.4), 300);
  assert.equal(await billSeconds(new Uint8Array(25000), 100, 280.4), 280);
  assert.equal(await billSeconds(new Uint8Array(25000), 0, 0), 10);
});

test('Scribe 成功：簡體轉繁體、keyterms 前台詞在前、聚會信息不分辨發言者；記帳 elevenlabs/scribe_v3（秒數）；回應不含金鑰；不呼叫 OpenAI／Gemini', async () => {
  const { db, env, log } = setup();
  await withFetch(log, () => ({ body: { language_code: 'zho', words: scribeWords(false) } }), async () => {
    const res = await handle(sttReq(), env);
    const raw = await res.text();
    assert.equal(res.status, 200, raw);
    assert.ok(!raw.includes(XI_KEY), '回應不含金鑰');
    const d = JSON.parse(raw);
    assert.equal(d.provider, 'scribe'); assert.equal(d.model, 'scribe_v3');
    assert.match(d.text, /神聖的經綸。/); assert.ok(!/[圣纶们]/.test(d.text), '已轉繁體：' + d.text);
    assert.ok(!d.flag); assert.equal(d.keyterms, log.scribe[0].keyterms.length);
    assert.equal(log.scribe.length, 1);
    assert.equal(log.scribe[0].key, XI_KEY); assert.equal(log.scribe[0].diarize, 'false'); assert.equal(log.scribe[0].lang, 'zh'); assert.equal(log.scribe[0].model, 'scribe_v3');
    assert.deepEqual(log.scribe[0].keyterms.slice(0, 2), ['七會所', '神聖的經綸']); assert.ok(log.scribe[0].keyterms.includes('召會'), '後面接內建詞'); assert.ok(log.scribe[0].keyterms.length <= 100);
    assert.equal(log.ai.length, 0);
    noOtherProviders(log);
  });
  assert.deepEqual(usageRows(db), [{ user_id: 'u1', provider: 'elevenlabs', model: 'scribe_v3', kind: 'transcribe', in_tokens: 300, out_tokens: 0 }]);
});

test('交通會議：Scribe diarize=true，輸出「@spk_N：…」一行一位', async () => {
  const { env, log } = setup();
  await withFetch(log, () => ({ body: { words: scribeWords(true) } }), async () => {
    const d = await (await handle(sttReq({ meeting: true }), env)).json();
    assert.equal(log.scribe[0].diarize, 'true');
    assert.equal(d.text, '@spk_1：神聖的經綸。\n@spk_2：阿們');
    assert.deepEqual(d.segments.map(s => s.speaker), ['spk_1', 'spk_2']);
  });
});

test('Scribe 額度不足（402）→ Cloudflare 成功：算成功，flag 註明；記帳 cloudflare/cf-whisper-large-v3-turbo；交通會議整段一位並註明', async () => {
  const { db, env, log } = setup();
  await withFetch(log, () => ({ status: 402, body: { detail: { status: 'quota_exceeded', message: 'You have run out of credits' } } }), async () => {
    const res = await handle(sttReq({ meeting: true }), env);
    const raw = await res.text();
    assert.equal(res.status, 200, raw); assert.ok(!raw.includes(XI_KEY));
    const d = JSON.parse(raw);
    assert.equal(d.provider, 'cfwhisper'); assert.equal(d.model, 'cf-whisper-large-v3-turbo');
    assert.equal(d.text, '@spk_1：這是召會的經綸神聖的生命');
    assert.ok(d.flag.includes(SCRIBE_QUOTA_FLAG), d.flag); assert.ok(d.flag.includes(CF_NO_SPEAKER), d.flag);
    assert.equal(log.ai.length, 1); assert.equal(log.ai[0].language, 'zh'); assert.match(log.ai[0].prompt, /交通會議/);
    noOtherProviders(log);
  });
  assert.deepEqual(usageRows(db).map(r => [r.provider, r.model, r.in_tokens]), [['cloudflare', 'cf-whisper-large-v3-turbo', 300]]);
});

test('Scribe 5xx／逾時連線失敗 → Cloudflare（聚會信息，flag 寫原因，換行保留）', async () => {
  for (const reply of [() => ({ status: 503, body: { detail: 'overloaded' } }), () => new TypeError('network down')]) {
    const { env, log } = setup();
    await withFetch(log, reply, async () => {
      const d = await (await handle(sttReq(), env)).json();
      assert.equal(d.provider, 'cfwhisper');
      assert.equal(d.text, '這是召會的經綸\n神聖的生命');
      assert.match(d.flag, /^Scribe 失敗（.+），這一段改用 Cloudflare Whisper$/);
      assert.ok(!d.flag.includes(XI_KEY));
    });
  }
});

test('兩家都失敗：502＋可再試的旗標，訊息含兩家的原因、不含金鑰；不記帳；不改用 OpenAI／Gemini', async () => {
  const { db, env, log } = setup({ ai: 'fail' });
  await withFetch(log, () => ({ status: 500, body: { detail: 'internal' } }), async () => {
    const res = await handle(sttReq(), env);
    const raw = await res.text();
    assert.equal(res.status, 502); assert.ok(!raw.includes(XI_KEY));
    const e = JSON.parse(raw).error;
    assert.equal(e.code, 'stt_failed'); assert.equal(e.retry, true);
    assert.match(e.message, /ElevenLabs 500/); assert.match(e.message, /Cloudflare Whisper/);
    noOtherProviders(log);
  });
  assert.deepEqual(usageRows(db), []);
});

test('STT_FORCE_FAIL=scribe：不呼叫 ElevenLabs，直接用 Cloudflare；prefer=cfwhisper 也是；沒設 ElevenLabs 金鑰也直接用 Cloudflare', async () => {
  for (const [opts, req, why] of [[{ env: { STT_FORCE_FAIL: 'scribe' } }, {}, /STT_FORCE_FAIL/], [{}, { prefer: 'cfwhisper' }, null], [{ key: '' }, {}, /金鑰還沒設定/]]) {
    const { env, log } = setup(opts);
    await withFetch(log, () => { throw new Error('不該呼叫 ElevenLabs'); }, async () => {
      const d = await (await handle(sttReq(req), env)).json();
      assert.equal(d.provider, 'cfwhisper'); assert.equal(log.scribe.length, 0);
      if (why) assert.match(d.flag, why); else assert.ok(!d.flag);
    });
  }
});

test('超過 25MB 而 Scribe 失敗：清楚的錯誤（請把每段長度調短），不送 Cloudflare', async () => {
  const { env, log } = setup();
  await withFetch(log, () => ({ status: 429, body: { detail: 'too many' } }), async () => {
    const res = await handle(sttReq({ bytes: 26 * 1024 * 1024 }), env);
    assert.equal(res.status, 413);
    assert.match((await res.json()).error.message, /25MB.*每段長度/);
    assert.equal(log.ai.length, 0);
  });
});

test('Scribe 成功時不受 25MB 限制', async () => {
  const { env, log } = setup();
  await withFetch(log, () => ({ body: { words: scribeWords(false) } }), async () => {
    const res = await handle(sttReq({ bytes: 26 * 1024 * 1024 }), env);
    assert.equal(res.status, 200); assert.equal((await res.json()).provider, 'scribe');
  });
});

test('未核准的使用者、沒登入被擋；超過全體月上限回 402（前台認得的「額度」）；只收 POST', async () => {
  const { db, env, log } = setup();
  user(db, { id: 'u2', status: 'pending', token: 'tok-2' });
  await withFetch(log, () => ({ body: { words: scribeWords(false) } }), async () => {
    let res = await handle(sttReq({ token: 'tok-2' }), env);
    assert.equal(res.status, 403); assert.equal((await res.json()).error.code, 'pending');
    res = await handle(sttReq({ token: '' }), env);
    assert.equal(res.status, 401);
    res = await handle(sttReq({ method: 'GET' }), env);
    assert.equal(res.status, 405);
    db.prepare('INSERT INTO usage (ref, user_id, month, ts, provider, model, kind, in_tokens, out_tokens, extra, cost) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(null, 'u1', new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 7), Date.now(), 'x', 'x', 'text', 0, 0, 0, 999);
    res = await handle(sttReq(), env);
    assert.equal(res.status, 402);
    const e = (await res.json()).error;
    assert.equal(e.code, 'quota'); assert.match(e.message, /額度/);
    assert.equal(log.scribe.length, 0);
  });
});

test('設定：預設 engine=scribe；後台可存 scribe 與 legacyDirectFallback；舊值 openai 照存；/me 帶 geminiAudio、legacyDirectFallback（不帶金鑰）', async () => {
  const { db, env } = setup();
  user(db, { id: 'ua', role: 'admin', token: 'tok-a' });
  const post = body => handle(new Request('https://api.test/admin/config', { method: 'POST', headers: { authorization: 'Bearer tok-a', 'content-type': 'application/json' }, body: JSON.stringify(body) }), env);
  let me = await (await handle(new Request('https://api.test/me', { headers: { authorization: 'Bearer tok-1' } }), env)).json();
  assert.equal(me.config.engine, 'scribe'); assert.equal(me.config.geminiAudio, false); assert.equal(me.config.legacyDirectFallback, false);
  let st = await (await post({ engine: 'openai', legacyDirectFallback: 'yes' })).json();
  assert.equal(st.config.engine, 'openai', '管理者明確選的舊值照存'); assert.equal(st.config.legacyDirectFallback, false, '只認 true');
  st = await (await post({ engine: 'scribe', legacyDirectFallback: true, geminiAudio: true })).json();
  assert.equal(st.config.engine, 'scribe'); assert.equal(st.config.legacyDirectFallback, true);
  const raw = await (await handle(new Request('https://api.test/me', { headers: { authorization: 'Bearer tok-1' } }), env)).text();
  me = JSON.parse(raw);
  assert.equal(me.config.geminiAudio, true); assert.equal(me.config.legacyDirectFallback, true);
  assert.ok(!raw.includes(XI_KEY));
});

test('原始碼：端點不引用 OpenAI／Gemini；路由走 isProxy（核准＋月上限）', () => {
  const src = readFileSync(new URL('../src/stt-proxy.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /openai\.com|googleapis|geminiInline|openaiTranscribe/);
  const idx = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.match(idx, /const isProxy = path === '\/stt\/transcribe' \|\|/);
});
