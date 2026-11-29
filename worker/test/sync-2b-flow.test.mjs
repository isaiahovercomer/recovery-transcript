// 第 2 階段 2b 的整條路（後端 1.20.0＋前台 0.30.26 的同步程式，真的走 API）：
// 原本那台裝置一邊取回流程的結果、一邊自動同步，中間使用者手改了幾處；另一台裝置什麼都沒有，最後登入打開。
// 要成立的事：全程不跳「兩份不一樣」、使用者改的都沒有被蓋掉、後端與兩台裝置最後是同一份。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { handle } from '../src/index.js';
import { runPipeline } from '../src/pipeline.js';
import { reconcileAndMaybePush, syncWorkOnOpen, pushProjectWork, isWorkDirty, shouldHoldWorkPush, applyWorkToProject, isBlankNeverSynced } from '../../js/collab-work.js';
import { slotBase, takeServerSlot } from '../../js/work-sig.js';
import { cloudAudioStub } from '../../js/cloud-audio-stub.js';

const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const MASTER_KEY = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');
function d1(db) {
  const runWith = (sql, args) => ({
    async first() { return db.prepare(sql).get(...args) || null; },
    async all() { return { results: db.prepare(sql).all(...args) }; },
    async run() { const info = db.prepare(sql).run(...args); return { success: true, meta: { changes: Number(info.changes) || 0 } }; },
  });
  return { prepare(sql) { return { ...runWith(sql, []), bind: (...args) => runWith(sql, args) }; }, async batch(stmts) { const out = []; for (const s of stmts) out.push(await s.run()); return out; } };
}
const deps = { getKey: async (env, name) => (name === 'gemini' ? 'test-key' : ''), record: async () => {}, getConfig: async () => ({ cap: 0 }), monthCost: async () => 0 };
const sse = obj => new Response('data: ' + JSON.stringify(obj) + '\n\n', { status: 200 });
const reply = text => sse({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } });
const fakeFetch = async (url, init = {}) => {
  url = String(url);
  if (url.includes('api.line.me')) return new Response('{}', { status: 200 });
  if (url.includes('streamGenerateContent')) {
    const b = JSON.parse(init.body);
    const sys = (b.systemInstruction && b.systemInstruction.parts[0].text) || '';
    if (sys.includes('"starts"')) return reply('{"starts":[2]}');
    if (sys.includes('"edits"')) return reply('{"edits":[]}');
    if (sys.includes('"verses"')) return reply('{"verses":[],"hymns":[],"books":[]}');
    return reply(b.contents[0].parts[0].text.replace('嗯，', ''));
  }
  return new Response('not found', { status: 404 });
};

test('整條路：原本那台邊取回邊同步、使用者中途手改；另一台最後登入打開 → 不跳衝突、手改的都在、三邊同一份', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  const env = { DB: d1(db), FILES: { async put() {}, async get() { return null; }, async delete() {} }, MASTER_KEY, ALLOWED_ORIGINS: 'https://isaiahovercomer.github.io', GOOGLE_CLIENT_ID: 'g', LINE_CHANNEL_ID: 'l', LIFF_ID: 'liff',
    JOBS: { idFromName: n => n, get: () => ({ fetch: async () => new Response('ok') }) } };
  const now = Date.now();
  db.prepare("INSERT INTO users (id, name, picture, status, role, note, created_at, last_seen) VALUES ('u1u1u1u1u1u1u1u1u1u1', '弟兄', '', 'approved', 'user', '', ?, ?)").run(now, now);
  db.prepare("INSERT INTO sessions (token, user_id, expires_at) VALUES ('tok', 'u1u1u1u1u1u1u1u1u1u1', ?)").run(now + 864e5);
  /** 和前台 js/auth.js 的 api() 一樣：不是 2xx 就丟出帶 status 的錯誤 */
  const api = async (path, { method = 'GET', body } = {}) => {
    const h = new Headers({ authorization: 'Bearer tok' });
    if (body) h.set('content-type', 'application/json');
    const r = await handle(new Request('https://api.test' + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined }), env);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error((d.error && d.error.message) || 'HTTP ' + r.status); e.status = r.status; throw e; }
    return d;
  };
  const orig = globalThis.fetch; globalThis.fetch = fakeFetch;
  try {
    const meeting = await api('/meetings', { method: 'POST', body: { title: '主日信息', type: 'message' } });
    const mid = meeting.id;
    db.prepare("INSERT INTO meeting_files (id, meeting_id, kind, name, mime, size, r2_key, uploader_id, uploader_name, created_at) VALUES ('f1f1f1f1f1f1f1f1', ?, 'audio', '主日.m4a', 'audio/mp4', 9000, 'k', 'u1u1u1u1u1u1u1u1u1u1', '弟兄', ?)").run(mid, now);
    const RAW = ['嗯，第一段。主耶穌是神聖的經綸。這是第一句。', '嗯，第二段。神愛世人。這是第二句。', '嗯，第三段。在基督裏。這是第三句。'];
    const chunks = RAW.map((raw, i) => ({ i, start: i * 200, dur: 200 }));
    // 原本那台裝置（A）：有錄音、已經有逐字辨識、有一份還沒傳的綱要
    const A = { id: 'LA', name: '主日信息', collab: false, serverMine: true, serverId: mid, outline: { text: '壹　神愛世人', lang: 'zh', withVerses: false },
      stages: { raw: RAW.slice() }, merge: { overrides: {} }, audio: { mode: 'whole', duration: 600, cloud: { state: 'done', fileId: 'f1f1f1f1f1f1f1f1' }, chunks: chunks.map(c => ({ ...c })) } };
    let conflicts = 0;
    const actions = [];
    const saveA = async () => {};
    /** 存檔後 2.5 秒的自動上傳（js/collab-work.js 的 runPush）：409 就重新讀、重新合併再傳 */
    const autoPush = async p => {
      if (shouldHoldWorkPush(p)) return 'held';
      for (let k = 0; k < 4; k++) {
        try { const out = await reconcileAndMaybePush(p, { api, saveProject: saveA, onConflict: () => { conflicts++; }, mode: 'auto', skipPull: true }); actions.push(out.action); return out.action; }
        catch (e) { if (!(e && e.status === 409)) throw e; }
      }
      return 'busy';
    };
    assert.equal(await autoPush(A), 'push', '先把逐字辨識與綱要備份上去');
    // 交辦：三段都從去贅字接着做，做完直接寫進聚會
    const started = await api('/pipelines', { method: 'POST', body: { label: '主日信息', name: '主日信息', type: 'message', localId: 'LA', sync: 1, meetingId: mid,
      cfg: { models: { light: 'gemini-light', analyze: 'gemini-pro' }, wording: true, glossary: [] }, chunks: chunks.map((c, i) => ({ ...c, overlap: 0, raw: RAW[i] })) } });
    A.pipeline = { id: started.id, guard: 1, base: slotBase(A, [0, 1, 2]), got: {} };
    /** 第 2 步每幾秒取回一次（js/audio.js 的 pullServerPipeline 的核心） */
    const poll = async () => {
      const v = await api('/pipelines/' + started.id);
      let changed = false; const kept = [];
      for (const c of v.chunks) for (const st of ['raw', 'clean', 'correct', 'para']) {
        if (c.data[st] == null) continue;
        const r = takeServerSlot(A, A.pipeline, st, c.i, c.data[st]);
        if (r === 'set') changed = true; else if (r === 'kept') kept.push(c.i + ':' + st);
      }
      return { v, changed, kept };
    };
    const edits = {};
    let last = null;
    for (let step = 0; step < 80; step++) {
      const r = await runPipeline(env, started.id, deps);
      // 取回與自動上傳不是每一步都剛好發生：有時候後端先寫、有時候這台先取回
      if (step % 2 === 0) { last = await poll(); if (last.changed) await autoPush(A); }
      // 使用者中途手改：第 1 段的去贅字（流程已經做好、取回之後才改）、綱要、還有流程還沒做到的第 3 段「分段」自己先打了字
      if (!edits.clean0 && (A.stages.clean || [])[0]) { A.stages.clean[0] = '第一段。（我手改的去贅字）'; edits.clean0 = 1; await autoPush(A); }
      if (!edits.outline && step === 3) { A.outline.text = '壹　神愛世人—約三16'; edits.outline = 1; await autoPush(A); }
      if (!edits.para2 && step === 1 && !(A.stages.para || [])[2]) { A.stages.para = A.stages.para || []; A.stages.para[2] = '第三段我自己先分好的。'; edits.para2 = 1; await autoPush(A); }
      if (!r.retryIn) break;
    }
    last = await poll();
    await autoPush(A);
    assert.equal(last.v.status, 'done');
    assert.deepEqual(edits, { clean0: 1, para2: 1, outline: 1 }, '三處手改都真的發生了');
    assert.equal(conflicts, 0, '全程沒有跳「兩份不一樣」');
    assert.ok(actions.includes('merge'), '真的走到「兩邊都有修改 → 逐段合併」這條路：' + actions.join(','));
    if (process.env.SHOW_ACTIONS) console.log('actions:', actions.join(','));
    assert.equal(shouldHoldWorkPush(A), false);
    assert.equal(isWorkDirty(A), false, '最後這台沒有還沒傳的修改');

    const w = (await api('/meetings/' + mid + '/work')).work;
    const data = i => last.v.chunks[i].data;
    // 使用者改的三處都還在
    assert.equal(w.stages.clean[0], '第一段。（我手改的去贅字）');
    assert.equal(w.stages.para[2], '第三段我自己先分好的。');
    assert.equal(w.outline.text, '壹　神愛世人—約三16');
    assert.equal(A.stages.clean[0], '第一段。（我手改的去贅字）');
    assert.equal(A.stages.para[2], '第三段我自己先分好的。');
    // 其餘都是流程做的，一字不差
    for (const [st, i] of [['clean', 1], ['clean', 2], ['correct', 0], ['correct', 1], ['correct', 2], ['para', 0], ['para', 1]]) {
      assert.equal(w.stages[st][i], data(i)[st], `後端 ${st}[${i}]`);
      assert.equal(A.stages[st][i], data(i)[st], `這台 ${st}[${i}]`);
    }
    assert.deepEqual(w.stages.raw, RAW);
    assert.deepEqual(last.v.chunks[2].kept, ['para'], '後端知道第 3 段的分段是使用者的，沒有寫');
    assert.deepEqual(w.source, { fileId: 'f1f1f1f1f1f1f1f1', duration: 600, chunks });

    // 另一台裝置（B）：全新的瀏覽器，登入後用通知的連結打開——沒有錄音檔、沒有任何文字
    const m = await api('/meetings/' + mid);
    const B = { id: 'LB', name: m.title, collab: false, serverMine: true, serverId: mid, outline: { text: '', lang: 'zh', withVerses: false }, stages: {}, merge: { overrides: {} }, _work: m.work, _files: m.files };
    assert.equal(isBlankNeverSynced(B), true);
    applyWorkToProject(B, JSON.parse(JSON.stringify(B._work)));
    B.audio = cloudAudioStub(B, B._files, B._work.source);
    assert.ok(B.audio && B.audio.fromBackend, '照後端的時間區段補了錄音紀錄，第 2 步才進得去');
    assert.equal(B.audio.chunks.length, 3);
    assert.deepEqual(B.stages, w.stages);
    assert.equal(B.outline.text, '壹　神愛世人—約三16');
    assert.equal(isWorkDirty(B), false);
    // B 改第 2 段的分段 → 傳上去；A 再打開就載回來，而且 A 的時間區段沒有被 B 那份補出來的蓋掉
    B.stages.para[1] = '第二段。（另一台改的）';
    const outB = await reconcileAndMaybePush(B, { api, saveProject: async () => {}, mode: 'auto' });
    assert.equal(outB.action, 'push');
    const m2 = await api('/meetings/' + mid);
    assert.deepEqual(m2.work.source, w.source);
    const openA = await syncWorkOnOpen(A, m2.work, { saveProject: saveA, pushWork: p => pushProjectWork(p, { api, saveProject: saveA, mode: 'auto' }) });
    assert.equal(openA.action, 'pull');
    assert.equal(A.stages.para[1], '第二段。（另一台改的）');
    assert.equal(A.stages.clean[0], '第一段。（我手改的去贅字）');
  } finally { globalThis.fetch = orig; }
});
