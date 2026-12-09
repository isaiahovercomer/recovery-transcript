// 邊錄邊加段落（live）：開關、建立、依序加段落（重送／亂序／內容核對）、邊錄邊辨識、結束才通知、引擎備援、缺段、清除
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { handlePipelines, runPipeline, sweepPipelines } from '../src/pipeline.js';
import { runJob } from '../src/jobs.js';
import { liveAllowed, liveEngine, liveJobSpec, liveKey, cleanMime } from '../src/live.js';
import { segPrompt } from '../src/seg-audio.js';

const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
function d1(db) {
  const runWith = (sql, args) => ({
    async first() { return db.prepare(sql).get(...args) || null; },
    async all() { return { results: db.prepare(sql).all(...args) }; },
    async run() { const info = db.prepare(sql).run(...args); return { success: true, meta: { changes: info.changes || 0 } }; },
  });
  return { prepare(sql) { return { ...runWith(sql, []), bind: (...args) => runWith(sql, args) }; }, async batch(stmts) { const out = []; for (const s of stmts) out.push(await s.run()); return out; } };
}
/** 假的 R2：put／get／delete／list（依前綴） */
function r2() {
  const m = new Map();
  return { m,
    put: async (key, bytes, opt = {}) => { m.set(key, { bytes: new Uint8Array(bytes), type: opt.httpMetadata && opt.httpMetadata.contentType }); },
    get: async key => { const o = m.get(key); return o ? { size: o.bytes.length, arrayBuffer: async () => o.bytes.buffer.slice(o.bytes.byteOffset, o.bytes.byteOffset + o.bytes.byteLength) } : null; },
    delete: async keys => { for (const k of [].concat(keys)) m.delete(k); },
    list: async ({ prefix }) => ({ objects: [...m.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key })), truncated: false }),
  };
}
function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  const kicks = [];
  const env = { DB: d1(db), FILES: r2(), kicks, JOBS: { idFromName: n => n, get: () => ({ fetch: async (u, init) => { try { kicks.push(JSON.parse(init.body)); } catch { /* 帳本的請求 */ } return new Response('ok'); } }) } };
  db.prepare("INSERT INTO meetings (id, owner_id, title, is_public, created_at, updated_at) VALUES ('m1', 'u1', '測試', 0, 0, 0)").run();
  db.prepare("INSERT INTO meetings (id, owner_id, title, is_public, created_at, updated_at) VALUES ('m2', 'u9', '別人的', 0, 0, 0)").run();
  return { db, env };
}
const mkDeps = keys => ({ getKey: async (env, name) => keys[name] || '', record: async () => {}, getConfig: async () => ({ cap: 0, textOrder: 'gemini', geminiTier: '2', geminiAudio: true }), monthCost: async () => 0 });
const user = { id: 'u1', role: 'user', status: 'approved' };
const admin = { id: 'u1', role: 'admin', status: 'approved' };
const ON = { liveMode: 'all', segMode: 'off', geminiAudio: true };
const tpl = { kind: 'generate', model: 'gemini-pro', body: { contents: [{ parts: [{ file_data: { file_uri: '__ORIG_URI__', mime_type: '__ORIG_MIME__' } }, { text: '請聽寫 __FROM__ 到 __TO__' }] }] } };
const startBody = (extra = {}) => ({ label: '測試', name: '主日信息', type: 'message', localId: 'L9', cfg: { models: { light: 'gemini-light', analyze: 'gemini-pro' }, glossary: ['神聖的經綸', '召會'] }, live: { meetingId: 'm1', sid: 'sess-0001', llm: tpl }, ...extra });
const call = (env, method, path, { body, conf = ON, who = user, headers = {} } = {}) => handlePipelines(env, new Request('https://x' + path, { method, ...(body != null ? { body } : {}), headers }), who, path.split('?')[0], conf);
const start = (env, body, conf = ON, who = user) => call(env, 'POST', '/pipelines', { body: JSON.stringify(body), conf, who });
const view = async (env, id) => (await call(env, 'GET', '/pipelines/' + id)).json();
const webm = (n, fill = 7) => { const b = new Uint8Array(n).fill(fill); b.set([0x1A, 0x45, 0xDF, 0xA3]); return b; };
const sha = b => createHash('sha256').update(b).digest('hex');
const putSeg = (env, id, i, bytes, { start = i * 300, dur = 300, overlap = i ? 2 : 0, mime = 'audio/webm;codecs=opus', q = '' } = {}) =>
  call(env, 'PUT', `/pipelines/${id}/segments/${i}?start=${start}&dur=${dur}&overlap=${overlap}${q}`, { body: bytes, headers: { 'content-type': mime } });
const sse = obj => new Response('data: ' + JSON.stringify(obj) + '\n\n', { status: 200 });
const reply = text => sse({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } });
const long = k => Array.from({ length: 220 }, (_, i) => `第${k}段第${i}句主耶穌是神聖的經綸。`).join('');
function fakeFetch(log, { openai = () => null, inline = () => null } = {}) {
  return async (url, init = {}) => {
    url = String(url);
    if (url.includes('api.line.me')) { log.line = (log.line || 0) + 1; return new Response('{}', { status: 200 }); }
    if (url.includes('api.openai.com/v1/audio/transcriptions')) {
      const fd = init.body, file = fd.get('file');
      const seen = { model: fd.get('model'), prompt: fd.get('prompt'), keywords: fd.getAll('keywords[]'), name: file.name, type: file.type, size: file.size };
      log.openai.push(seen);
      return openai(log.openai.length, seen) || new Response(JSON.stringify({ text: long(log.openai.length) }), { status: 200 });
    }
    if (url.includes('streamGenerateContent')) {
      const b = JSON.parse(init.body);
      const part = b.contents[0].parts[0];
      if (part.inline_data) { log.inline.push({ mime: part.inline_data.mime_type, text: b.contents[0].parts[1].text }); return inline(log.inline.length) || reply(long('G' + log.inline.length)); }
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
    for (const j of db.prepare("SELECT id FROM jobs WHERE status = 'queued' AND kind = 'seg'").all()) await runJob(env, j.id, deps);
    const r = await runPipeline(env, id, deps);
    if (!r.retryIn) return k;
  }
  throw new Error('流程沒有結束');
}
async function withFetch(f, fn) { const o = globalThis.fetch; globalThis.fetch = f; try { return await fn(); } finally { globalThis.fetch = o; } }

test('開關與小工具：預設關閉；admin 只給管理者；引擎；交辦內容', () => {
  assert.equal(liveAllowed({}, user), false); assert.equal(liveAllowed({ liveMode: 'off' }, admin), false);
  assert.equal(liveAllowed({ liveMode: 'admin' }, user), false); assert.equal(liveAllowed({ liveMode: 'admin' }, admin), true);
  assert.equal(liveAllowed({ liveMode: 'all' }, user), true);
  assert.equal(liveEngine('message', { segMode: 'off', geminiAudio: true }), 'openai'); assert.equal(liveEngine('message', { segMode: 'gemini', geminiAudio: true }), 'gemini');
  assert.equal(liveEngine('meeting', { segMode: 'openai', geminiAudio: true }), 'gemini', '交通會議要分辨發言者，只用 Gemini');
  assert.equal(cleanMime('audio/webm;codecs=opus'), 'audio/webm'); assert.equal(cleanMime('audio/x-m4a'), 'audio/mp4');
  const spec = { type: 'message', name: '主日信息', cfg: { glossary: ['召會', '壞<詞>'] }, live: { llm: tpl } };
  const rs = { live: 1, key: 'live/p1/1', mime: 'audio/mp4' };
  const o = liveJobSpec(spec, { i: 1, start: 300, dur: 300, overlap: 2 }, rs, 'openai', {});
  assert.deepEqual(o, { kind: 'seg', model: 'gpt-transcribe', body: { whole: 1, key: 'live/p1/1', mime: 'audio/mp4', dur: 302, provider: 'openai', prompt: segPrompt('message', '主日信息'), keywords: ['召會'], languages: ['zh-tw'] } });
  const g = liveJobSpec(spec, { i: 0, start: 0, dur: 300, overlap: 0 }, rs, 'gemini', {});
  assert.equal(g.model, 'gemini-pro'); assert.equal(g.body.tpl, tpl); assert.equal(g.body.whole, 1); assert.ok(g.est > 300 * 32);
});

test('建立：關閉時拒絕；不是自己的聚會拒絕；同一個 sid 重送拿到同一條', async () => {
  const { env, db } = setup();
  let r = await start(env, startBody(), { liveMode: 'off' });
  assert.equal(r.status, 403); assert.equal((await r.json()).error.code, 'live_off');
  assert.equal((await start(env, startBody(), { liveMode: 'admin' })).status, 403, '只開給管理者時，一般使用者不能用');
  assert.equal((await start(env, startBody(), { liveMode: 'admin' }, admin)).status, 200);
  db.exec('DELETE FROM pipelines');
  assert.equal((await start(env, startBody({ live: { meetingId: 'm2', sid: 'sess-0001', llm: tpl } }))).status, 403);
  assert.equal((await start(env, startBody({ live: { meetingId: 'm1', sid: 'x', llm: tpl } }))).status, 400);
  const a = await (await start(env, startBody())).json();
  assert.match(a.id, /^p[0-9a-f]{24}$/); assert.equal(a.n, 0); assert.equal(a.live, true);
  const b = await (await start(env, startBody())).json();
  assert.equal(b.id, a.id); assert.equal(b.dup, true);
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM pipelines').get().c, 1);
  const v = await view(env, a.id);
  assert.deepEqual(v.live, { open: true, engine: 'openai', source: 'rec' }); assert.deepEqual(v.segments, []); assert.equal(v.status, 'running');
  // 還沒有任何段落：流程醒來不能把自己當成「全部做完」
  assert.deepEqual(await runPipeline(env, a.id, mkDeps({ openai: 'k' })), {});
  assert.equal(db.prepare('SELECT status, notify FROM pipelines').get().status, 'running');
});

test('加段落：依序、重送不重複、亂序擋下、內容核對、格式與大小', async () => {
  const { env, db } = setup();
  const { id } = await (await start(env, startBody())).json();
  const s0 = webm(4000, 1), s1 = webm(5000, 2);
  let r = await putSeg(env, id, 1, s1);
  assert.equal(r.status, 409); assert.deepEqual((await r.json()).error, { message: '請先傳第 1 段', code: 'out_of_order', expect: 0 });
  r = await putSeg(env, id, 0, s0, { q: '&sha=' + 'a'.repeat(64) });
  assert.equal(r.status, 422); assert.equal((await r.json()).error.code, 'sha_mismatch');
  assert.equal(env.FILES.m.size, 0, '核對不過的不留在雲端');
  assert.equal((await putSeg(env, id, 0, s0, { mime: 'text/html' })).status, 400);
  assert.equal((await putSeg(env, id, 0, new TextEncoder().encode('<!doctype html>' + 'x'.repeat(100)))).status, 400, '內容不是聲音');
  assert.equal((await putSeg(env, id, 0, s0, { dur: 5000 })).status, 400, '一段太長');
  r = await putSeg(env, id, 0, s0, { q: '&sha=' + sha(s0) });
  assert.equal(r.status, 201); assert.deepEqual(await r.json(), { ok: true, i: 0, n: 1, size: 4000 });
  assert.deepEqual([...env.FILES.m.keys()], [liveKey(id, 0)]);
  assert.equal(env.kicks.filter(k => k.id === id).length, 1, '收到一段就叫醒流程');
  r = await putSeg(env, id, 0, webm(4000, 9));
  assert.equal(r.status, 200); assert.equal((await r.json()).dup, true);
  assert.deepEqual([...env.FILES.m.get(liveKey(id, 0)).bytes.slice(4, 6)], [1, 1], '重送不會蓋掉已經收到的那一段');
  assert.equal((await putSeg(env, id, 1, s1, { start: 300, dur: 290.5, overlap: 2.25 })).status, 201);
  const pl = db.prepare('SELECT n, spec FROM pipelines').get();
  assert.equal(pl.n, 2);
  assert.deepEqual(JSON.parse(pl.spec).chunks, [{ i: 0, start: 0, dur: 300, overlap: 0 }, { i: 1, start: 300, dur: 290.5, overlap: 2.25 }]);
  const rows = db.prepare('SELECT i, stage, raw_spec FROM pipeline_chunks ORDER BY i').all();
  assert.deepEqual(rows.map(x => [x.i, x.stage]), [[0, 'raw'], [1, 'raw']]);
  assert.deepEqual(JSON.parse(rows[1].raw_spec), { live: 1, key: liveKey(id, 1), mime: 'audio/webm', size: 5000, sha: sha(s1) });
  const have = await (await call(env, 'GET', `/pipelines/${id}/segments`)).json();
  assert.deepEqual(have, { id, status: 'running', n: 2, open: true, have: [0, 1] });
  // 別人不能加
  assert.equal((await call(env, 'PUT', `/pipelines/${id}/segments/2?start=600&dur=300`, { body: webm(100), headers: { 'content-type': 'audio/webm' }, who: { id: 'u2', role: 'user' } })).status, 404);
});

test('邊錄邊辨識：還在錄不收尾、不通知；按結束、全部做完才通知一次；接縫去重', async () => {
  const { env, db } = setup();
  const log = { openai: [], inline: [] };
  const deps = mkDeps({ openai: 'sk-test', gemini: 'g-test' });
  const tail = '這是上一段最後的一句話要接到下一段。';
  await withFetch(fakeFetch(log, { openai: n => new Response(JSON.stringify({ text: n === 1 ? long(1) + tail : tail + long(2) }), { status: 200 }) }), async () => {
    const { id } = await (await start(env, startBody())).json();
    await putSeg(env, id, 0, webm(4000, 1));
    await drain(env, db, id, deps);
    let v = await view(env, id);
    assert.equal(v.status, 'running'); assert.equal(v.notify, null); assert.equal(v.chunks[0].stage, 'done'); assert.equal(v.chunks[0].mode, 'seg');
    assert.equal(log.openai.length, 1);
    assert.deepEqual({ model: log.openai[0].model, name: log.openai[0].name, type: log.openai[0].type, size: log.openai[0].size, keywords: log.openai[0].keywords },
      { model: 'gpt-transcribe', name: 'segment.webm', type: 'audio/webm', size: 4000, keywords: ['神聖的經綸', '召會'] });
    // 人數不對不能結束
    let r = await call(env, 'POST', `/pipelines/${id}/finish`, { body: JSON.stringify({ n: 2, duration: 600 }) });
    assert.equal(r.status, 409); assert.deepEqual((await r.json()).error.have, 1);
    await putSeg(env, id, 1, webm(5000, 2));
    r = await call(env, 'POST', `/pipelines/${id}/finish`, { body: JSON.stringify({ n: 2, duration: 598.4 }) });
    assert.deepEqual(await r.json(), { ok: true, n: 2, status: 'running' });
    assert.equal((await putSeg(env, id, 2, webm(100))).status, 409, '按過結束就不能再加');
    await drain(env, db, id, deps);
    v = await view(env, id);
    assert.equal(v.status, 'done'); assert.equal(v.live.open, false);
    assert.equal(v.notify.kind, 'complete');
    const at = v.notify.at; await runPipeline(env, id, deps);
    assert.equal((await view(env, id)).notify.at, at, '通知只記一次');
    assert.ok(v.chunks[0].data.raw.endsWith(tail));
    assert.ok(!v.chunks[1].data.raw.includes('要接到下一段') && /^第?2段第0句/.test(v.chunks[1].data.raw), '第 2 段開頭和上一段重疊的那句被去掉：' + v.chunks[1].data.raw.slice(0, 30));
    assert.ok(v.chunks.every(c => c.data.para && c.data.para.trim()));
    assert.equal(JSON.parse(db.prepare('SELECT spec FROM pipelines').get().spec).live.duration, 598.4);
    assert.equal((await putSeg(env, id, 2, webm(100))).status, 409);
    // 取回後刪除：小段也從 R2 清掉
    assert.equal(env.FILES.m.size, 2);
    await call(env, 'DELETE', '/pipelines/' + id);
    assert.equal(env.FILES.m.size, 0); assert.equal(db.prepare('SELECT COUNT(*) AS c FROM pipelines').get().c, 0);
  });
});

test('引擎備援：OpenAI 失敗換 Gemini（webm 以 video/webm 內嵌）；兩家都失敗 → 這一段標成失敗、其餘照做', async () => {
  const { env, db } = setup();
  const log = { openai: [], inline: [] };
  const deps = mkDeps({ openai: 'sk-test', gemini: 'g-test' });
  await withFetch(fakeFetch(log, {
    openai: () => new Response(JSON.stringify({ error: { message: 'Unsupported file' } }), { status: 400 }),
    inline: n => (n === 2 ? new Response(JSON.stringify({ error: { message: 'bad audio' } }), { status: 400 }) : null),
  }), async () => {
    const { id } = await (await start(env, startBody())).json();
    await putSeg(env, id, 0, webm(4000, 1));
    await putSeg(env, id, 1, webm(4000, 2));
    await call(env, 'POST', `/pipelines/${id}/finish`, { body: JSON.stringify({ n: 2, duration: 600 }) });
    await drain(env, db, id, deps);
    const v = await view(env, id);
    assert.equal(log.inline[0].mime, 'video/webm'); assert.match(log.inline[0].text, /00:00 到 05:00/);
    assert.equal(v.chunks[0].stage, 'done'); assert.match(v.chunks[0].data.flags.raw0, /已自動換另一個辨識引擎重聽/);
    assert.equal(v.chunks[1].stage, 'error'); assert.match(v.chunks[1].error, /兩個辨識引擎都沒有成功.*整個錄音檔上傳完.*重做/);
    assert.equal(v.status, 'done'); assert.equal(v.notify.kind, 'warn');
  });
});

test('交通會議只用 Gemini；m4a 小段照 audio/mp4 送', async () => {
  const { env, db } = setup();
  const log = { openai: [], inline: [] };
  await withFetch(fakeFetch(log), async () => {
    const { id } = await (await start(env, startBody({ type: 'meeting' }), { liveMode: 'all', segMode: 'openai', geminiAudio: true })).json();
    const m4a = new Uint8Array(3000); m4a.set([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]);
    await putSeg(env, id, 0, m4a, { mime: 'audio/mp4', dur: 120 });
    await call(env, 'POST', `/pipelines/${id}/finish`, { body: JSON.stringify({ n: 1, duration: 120 }) });
    await drain(env, db, id, mkDeps({ openai: 'sk-test', gemini: 'g-test' }));
    assert.equal(log.openai.length, 0); assert.equal(log.inline[0].mime, 'audio/mp4'); assert.match(log.inline[0].text, /00:00 到 02:00/);
    assert.equal((await view(env, id)).status, 'done');
  });
});

test('缺段：手機上的暫存不見了，照樣佔位，後面的段落接得下去', async () => {
  const { env, db } = setup();
  const log = { openai: [], inline: [] };
  await withFetch(fakeFetch(log), async () => {
    const { id } = await (await start(env, startBody())).json();
    await putSeg(env, id, 0, webm(4000, 1));
    const r = await call(env, 'PUT', `/pipelines/${id}/segments/1?start=300&dur=300&overlap=2&missing=1`, {});
    assert.equal(r.status, 201); assert.equal(env.FILES.m.size, 1);
    await putSeg(env, id, 2, webm(4000, 3), { start: 600 });
    await call(env, 'POST', `/pipelines/${id}/finish`, { body: JSON.stringify({ n: 3, duration: 900 }) });
    await drain(env, db, id, mkDeps({ openai: 'sk-test', gemini: 'g-test' }));
    const v = await view(env, id);
    assert.deepEqual(v.chunks.map(c => c.stage), ['done', 'error', 'done']);
    assert.match(v.chunks[1].error, /暫存不見了/);
    assert.ok(v.chunks[2].data.raw.startsWith('第2段'), '缺段的下一段不等它、不去重');
    assert.equal(v.notify.kind, 'warn');
  });
});

test('一段都沒有就結束：直接收掉、不通知；過期清理連小段一起刪', async () => {
  const { env, db } = setup();
  const { id } = await (await start(env, startBody())).json();
  const r = await call(env, 'POST', `/pipelines/${id}/finish`, { body: JSON.stringify({ n: 0, duration: 3 }) });
  assert.deepEqual(await r.json(), { ok: true, n: 0, status: 'stopped' });
  assert.equal(db.prepare('SELECT notify FROM pipelines').get().notify, null);
  const b = await (await start(env, startBody({ live: { meetingId: 'm1', sid: 'sess-0002', llm: tpl } }))).json();
  await putSeg(env, b.id, 0, webm(4000, 1));
  assert.equal(env.FILES.m.size, 1);
  db.prepare('UPDATE pipelines SET created_at = 1').run();
  await sweepPipelines(env);
  assert.equal(env.FILES.m.size, 0); assert.equal(db.prepare('SELECT COUNT(*) AS c FROM pipelines').get().c, 0);
  // 同一個 sid 的流程結束後再建立：說清楚已經結束
  const c = await (await start(env, startBody({ live: { meetingId: 'm1', sid: 'sess-0003', llm: tpl } }))).json();
  await call(env, 'POST', `/pipelines/${c.id}/finish`, { body: JSON.stringify({ n: 0 }) });
  const again = await start(env, startBody({ live: { meetingId: 'm1', sid: 'sess-0003', llm: tpl } }));
  assert.equal(again.status, 409); assert.equal((await again.json()).error.code, 'closed');
});

test('1.31.0 邊錄邊傳：Gemini 音訊沒開 → 小段用 Scribe；Scribe 失敗換 Cloudflare Whisper；兩家都失敗標成失敗；絕不用 Gemini／OpenAI 聽', async () => {
  const { env, db } = setup();
  const log = { openai: [], inline: [], scribe: 0, ai: 0 };
  env.AI = { run: async () => { log.ai++; if (log.ai === 2) throw new Error('AiError: invalid input'); return { text: '', segments: [{ text: long('CF') }] }; } };
  const keys = { openai: 'sk-test', gemini: 'g-test', elevenlabs: 'xi-test' };
  const deps = { ...mkDeps(keys), getConfig: async () => ({ cap: 0, textOrder: 'gemini', geminiTier: '1', geminiAudio: false, segMode: 'off' }) };
  const base = fakeFetch(log);
  await withFetch(async (url, init) => {
    if (String(url).includes('api.elevenlabs.io')) {
      log.scribe++;
      assert.equal(init.body.get('model_id'), 'scribe_v3');
      // 第 1 段成功；第 2、3 段 Scribe 額度不足 → 換 Cloudflare（第 2 段 CF 成功、第 3 段 CF 也失敗）
      if (log.scribe > 1) return new Response(JSON.stringify({ detail: { status: 'quota_exceeded', message: 'quota' } }), { status: 401 });
      return new Response(JSON.stringify({ text: long('S'), words: [{ text: long('S'), type: 'word', start: 0, end: 299, speaker_id: 'speaker_0' }] }), { status: 200 });
    }
    return base(url, init);
  }, async () => {
    const { id } = await (await start(env, startBody(), { liveMode: 'all', segMode: 'off', geminiAudio: false })).json();
    for (let i = 0; i < 3; i++) await putSeg(env, id, i, webm(4000, i + 1));
    await call(env, 'POST', `/pipelines/${id}/finish`, { body: JSON.stringify({ n: 3, duration: 900 }) });
    await drain(env, db, id, deps);
    const v = await view(env, id);
    assert.equal(v.live.engine, 'scribe');
    assert.deepEqual(v.chunks.map(c => c.stage), ['done', 'done', 'error']);
    assert.match(v.chunks[1].data.flags.raw1, /換另一個辨識引擎/);
    assert.match(v.chunks[2].error, /兩個辨識引擎都沒有成功/);
    assert.equal(log.openai.length, 0); assert.equal(log.inline.length, 0);
    assert.deepEqual(db.prepare('SELECT model FROM jobs ORDER BY rowid').all().map(j => j.model).sort(), ['cf-whisper-large-v3-turbo', 'cf-whisper-large-v3-turbo', 'scribe_v3', 'scribe_v3', 'scribe_v3']);
  });
});
