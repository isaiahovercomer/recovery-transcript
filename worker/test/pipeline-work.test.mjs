// 後端流程做完直接寫進聚會（1.20.0，第 2 階段 2b）：只動流程自己做的那幾格；使用者手改過的不蓋；
// 沒帶 sync 的（舊版前台）完全照舊；聚會刪掉了不會又把文字建回來；和前台的存檔同時寫也不會互相蓋掉。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { handlePipelines, runPipeline, notifyLink } from '../src/pipeline.js';
import { flushPipelineWork, pipelineMeetingId, pipelineSource } from '../src/pipeline-work.js';
import { loadWork, saveWork, cleanSource, mergeSource, saveSource } from '../src/work.js';
import { slotSig, canOverwriteSlot } from '../../js/work-sig.js';

const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const MASTER_KEY = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');
const MID = 'a'.repeat(32), MID2 = 'b'.repeat(32);

function d1(db, hook = {}) {
  const runWith = (sql, args) => ({
    async first() { return db.prepare(sql).get(...args) || null; },
    async all() { return { results: db.prepare(sql).all(...args) }; },
    async run() { if (hook.beforeRun) hook.beforeRun(sql, args); const info = db.prepare(sql).run(...args); return { success: true, meta: { changes: Number(info.changes) || 0 } }; },
  });
  return {
    prepare(sql) { return { ...runWith(sql, []), bind: (...args) => runWith(sql, args) }; },
    async batch(stmts) { const out = []; for (const s of stmts) out.push(await s.run()); return out; },
  };
}
function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  const hook = {};
  const env = { DB: d1(db, hook), MASTER_KEY, JOBS: { idFromName: n => n, get: () => ({ fetch: async () => new Response('ok') }) } };
  const meeting = (id, owner, pub = 0) => db.prepare('INSERT INTO meetings (id, owner_id, title, is_public, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1)').run(id, owner, '主日信息', pub);
  return { db, env, hook, meeting };
}
const deps = { getKey: async (env, name) => (name === 'gemini' ? 'test-key' : ''), record: async () => {}, getConfig: async () => ({ cap: 0 }), monthCost: async () => 0 };
const sse = obj => new Response('data: ' + JSON.stringify(obj) + '\n\n', { status: 200 });
const reply = text => sse({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } });
function fakeFetch(log = { line: [] }) {
  return async (url, init = {}) => {
    url = String(url);
    if (url.includes('api.line.me')) { log.line.push(JSON.parse(init.body)); return new Response('{}', { status: 200 }); }
    if (url.includes('streamGenerateContent')) {
      const b = JSON.parse(init.body);
      const sys = (b.systemInstruction && b.systemInstruction.parts[0].text) || '';
      const user = b.contents[0].parts[0].text;
      if (sys.includes('"starts"')) return reply('{"starts":[2]}');
      if (sys.includes('"edits"')) return reply('{"edits":[]}');
      if (sys.includes('"verses"')) return reply('{"verses":[],"hymns":[],"books":[]}');
      return reply(user.replace('嗯，', ''));
    }
    return new Response('not found', { status: 404 });
  };
}
async function withFetch(fn, log) { const orig = globalThis.fetch; globalThis.fetch = fakeFetch(log); try { return await fn(); } finally { globalThis.fetch = orig; } }
async function drain(env, id) {
  for (let k = 0; k < 80; k++) { const r = await runPipeline(env, id, deps); if (!r.retryIn) return k; }
  throw new Error('流程沒有結束');
}
const user = { id: 'u1', role: 'user', status: 'approved' };
const RAW0 = '嗯，主耶穌是神聖的經綸。這是第一句。這是第二句。';
const RAW1 = '嗯，第二段的內容。主耶穌愛我們。這是末了一句。';
const start = async (env, body, who = user) => {
  const res = await handlePipelines(env, new Request('https://x/pipelines', { method: 'POST', body: JSON.stringify(body) }), who, '/pipelines');
  assert.equal(res.status, 200, await res.clone().text());
  return (await res.json()).id;
};
const bodyOf = (extra = {}) => ({
  label: '主日信息', name: '主日信息', type: 'message', localId: 'L1',
  cfg: { models: { light: 'gemini-light', analyze: 'gemini-pro' }, wording: true, glossary: [] },
  chunks: [{ i: 0, start: 0, dur: 600, overlap: 0, raw: RAW0 }, { i: 1, start: 600, dur: 540, overlap: 0, raw: RAW1 }],
  ...extra,
});
const view = async (env, id, who = user) => (await handlePipelines(env, new Request('https://x/pipelines/' + id), who, '/pipelines/' + id)).json();

test('指紋：空的都一樣、同樣的字一樣、差一個字就不一樣；可不可以寫的三種情況', () => {
  assert.equal(slotSig(''), ''); assert.equal(slotSig(null), ''); assert.equal(slotSig('  \n'), '');
  assert.equal(slotSig('主耶穌'), slotSig('主耶穌'));
  assert.notEqual(slotSig('主耶穌'), slotSig('主耶稣'));
  assert.notEqual(slotSig('ab'), slotSig('ba'));
  assert.equal(canOverwriteSlot('', {}), true, '空的可以寫');
  assert.equal(canOverwriteSlot(null, { base: slotSig('舊') }), true);
  assert.equal(canOverwriteSlot('舊的內容', { base: slotSig('舊的內容') }), true, '還是開始時的樣子');
  assert.equal(canOverwriteSlot('流程上次寫的', { got: slotSig('流程上次寫的') }), true, '還是流程自己寫的');
  assert.equal(canOverwriteSlot('使用者改過', { base: slotSig('舊的內容'), got: slotSig('流程上次寫的') }), false, '有人改過：不蓋');
  assert.equal(canOverwriteSlot('使用者打的', {}), false, '開始時是空的、現在有字：不蓋');
});

test('沒帶 sync（舊版前台）：完全照舊，聚會的文字一個字都不寫', async () => {
  const { db, env, meeting } = setup();
  meeting(MID, 'u1');
  await withFetch(async () => {
    const id = await start(env, bodyOf({ meetingId: MID }));   // 帶了代號但沒帶 sync
    await drain(env, id);
    assert.equal((await view(env, id)).status, 'done');
    assert.equal((await view(env, id)).sync, undefined);
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM meeting_work').get().c, 0);
  });
});

test('帶 sync：做完一段寫一段；做完時聚會裏四個階段都有、時間區段也有；通知的連結帶聚會代號；綱要不被動到', async () => {
  const { db, env, meeting } = setup();
  meeting(MID, 'u1');
  await saveWork(env, MID, { outline: { text: '壹　神愛世人', lang: 'zh' } });   // 原本就有綱要（rev 1）
  const log = { line: [] };
  await withFetch(async () => {
    db.prepare("INSERT INTO identities (provider, sub, user_id, created_at) VALUES ('line', 'U123', 'u1', 0)").run();
    const { setSetting, encrypt } = await import('../src/secrets.js');
    await setSetting(env, 'notify:lineToken', await encrypt(env, 'line-token'));
    const id = await start(env, bodyOf({ meetingId: MID, sync: 1 }));
    assert.equal((await view(env, id)).sync, true);
    // 交辦時帶來的逐字辨識（raw）：第一步就寫進聚會，不必等整條做完
    await runPipeline(env, id, deps);
    let w = await loadWork(env, MID);
    assert.deepEqual(w.stages.raw, [RAW0, RAW1]);
    assert.equal(w.outline.text, '壹　神愛世人', '綱要不能被動到');
    assert.equal(w.rev, 2);
    await drain(env, id);
    const v = await view(env, id);
    assert.equal(v.status, 'done');
    w = await loadWork(env, MID);
    for (const st of ['raw', 'clean', 'correct', 'para']) {
      assert.equal(w.stages[st].length, 2, st);
      assert.equal(w.stages[st][0], v.chunks[0].data[st], st + ' 要和流程的結果一字不差');
      assert.equal(w.stages[st][1], v.chunks[1].data[st], st);
    }
    assert.ok(!w.stages.clean[0].includes('嗯，'));
    assert.equal(w.outline.text, '壹　神愛世人');
    assert.deepEqual(w.source, { chunks: [{ i: 0, start: 0, dur: 600 }, { i: 1, start: 600, dur: 540 }] });
    assert.equal(log.line.length, 1);
    assert.match(log.line[0].messages[0].text, new RegExp(`#/p/L1/transcript/${MID}`));
    assert.ok(db.prepare('SELECT updated_at FROM meetings WHERE id = ?').get(MID).updated_at > 1, '聚會的更新時間要跟着動');
    // 都寫過了：再沖一次什麼都不做、版本不變
    const rev = w.rev;
    const pl = db.prepare('SELECT * FROM pipelines WHERE id = ?').get(id);
    assert.deepEqual(await flushPipelineWork(env, pl, JSON.parse(pl.spec)), { wrote: 0, kept: 0 });
    assert.equal((await loadWork(env, MID)).rev, rev);
  }, log);
});

test('使用者手改過的不蓋：流程寫過的段落之後被改，流程不再碰；流程還沒寫、使用者先打了字的那一格也保留', async () => {
  const { db, env, meeting } = setup();
  meeting(MID, 'u1');
  await withFetch(async () => {
    const id = await start(env, bodyOf({ meetingId: MID, sync: 1 }));
    await runPipeline(env, id, deps);   // raw 寫進去了
    // 使用者（另一台裝置、或原本那台）改了第 1 段的逐字辨識，又先在第 2 段的「分段」那一格自己打了字
    const cur = await loadWork(env, MID);
    await saveWork(env, MID, { stages: { raw: ['我改過的第一段。', cur.stages.raw[1]], para: ['', '我自己先打的第二段分段。'] } });
    await drain(env, id);
    const v = await view(env, id);
    assert.equal(v.status, 'done');
    const w = await loadWork(env, MID);
    assert.equal(w.stages.raw[0], '我改過的第一段。', '流程寫過之後使用者改的：不蓋回去');
    assert.equal(w.stages.para[1], '我自己先打的第二段分段。', '流程還沒寫、使用者先打的：不蓋');
    assert.equal(w.stages.para[0], v.chunks[0].data.para, '空的那一格照寫');
    assert.equal(w.stages.clean[1], v.chunks[1].data.clean);
    assert.deepEqual(v.chunks[1].kept, ['para'], '畫面上看得出哪一格沒有寫');
    assert.equal(v.chunks[0].kept, undefined);
  });
});

test('重做：開始時那一格的舊內容可以換掉（還是開始時的樣子）；開始之後才改的不換', async () => {
  const { env, meeting } = setup();
  meeting(MID, 'u1');
  await saveWork(env, MID, { stages: { raw: [RAW0, RAW1], clean: ['上次做的去贅字一', '上次做的去贅字二'], para: ['上次的分段一', '上次的分段二'] } });
  await withFetch(async () => {
    const id = await start(env, bodyOf({ meetingId: MID, sync: 1 }));
    // 流程開始之後，使用者改了第 2 段的去贅字
    const cur = await loadWork(env, MID);
    await saveWork(env, MID, { stages: { ...cur.stages, clean: [cur.stages.clean[0], '開始之後我改的去贅字二'] } });
    await drain(env, id);
    const v = await view(env, id);
    const w = await loadWork(env, MID);
    assert.equal(w.stages.clean[0], v.chunks[0].data.clean, '舊內容換成新做的');
    assert.equal(w.stages.para[0], v.chunks[0].data.para);
    assert.equal(w.stages.clean[1], '開始之後我改的去贅字二');
    assert.equal(w.stages.para[1], v.chunks[1].data.para);
    assert.deepEqual(v.chunks[1].kept, ['clean']);
  });
});

test('只動流程自己做的那幾段：其他段落、書報核對那一版都不碰；只重做一段時，時間區段是併進去不是換掉', async () => {
  const { env, meeting } = setup();
  meeting(MID, 'u1');
  await saveWork(env, MID, { stages: { raw: ['第一段原稿', '', '第三段原稿'], para: ['第一段分段', '', '第三段分段'], quote: ['第一段書報版'] } });
  await saveSource(env, MID, { fileId: 'f'.repeat(16), duration: 1800, chunks: [{ i: 0, start: 0, dur: 600 }, { i: 1, start: 600, dur: 600 }, { i: 2, start: 1200, dur: 600 }] });
  await withFetch(async () => {
    const id = await start(env, bodyOf({ meetingId: MID, sync: 1, chunks: [{ i: 1, start: 598, dur: 602, overlap: 2, raw: RAW1 }] }));
    await drain(env, id);
    const v = await view(env, id);
    const w = await loadWork(env, MID);
    assert.equal(w.stages.raw[0], '第一段原稿'); assert.equal(w.stages.raw[2], '第三段原稿');
    assert.equal(w.stages.para[0], '第一段分段'); assert.equal(w.stages.para[2], '第三段分段');
    assert.equal(w.stages.para[1], v.chunks[0].data.para);
    assert.deepEqual(w.stages.quote, ['第一段書報版']);
    assert.deepEqual(w.source, { fileId: 'f'.repeat(16), duration: 1800, chunks: [{ i: 0, start: 0, dur: 600 }, { i: 1, start: 598, dur: 602, overlap: 2 }, { i: 2, start: 1200, dur: 600 }] });
  });
});

test('聚會刪掉了：流程照常做完，但不會又把那場聚會的文字建回來', async () => {
  const { db, env, meeting } = setup();
  meeting(MID, 'u1');
  await withFetch(async () => {
    const id = await start(env, bodyOf({ meetingId: MID, sync: 1 }));
    await runPipeline(env, id, deps);
    db.prepare('DELETE FROM meeting_work WHERE meeting_id = ?').run(MID);
    db.prepare('DELETE FROM meetings WHERE id = ?').run(MID);
    await drain(env, id);
    assert.equal((await view(env, id)).status, 'done');
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM meeting_work').get().c, 0);
  });
});

test('別人的私密聚會：帶了 sync 也不會寫（流程照舊）；公開協作的可以', async () => {
  const { db, env, meeting } = setup();
  meeting(MID, 'someone-else');
  meeting(MID2, 'someone-else', 1);
  await withFetch(async () => {
    const id = await start(env, bodyOf({ meetingId: MID, sync: 1 }));
    await drain(env, id);
    assert.equal((await view(env, id)).sync, undefined);
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM meeting_work').get().c, 0);
    const id2 = await start(env, bodyOf({ meetingId: MID2, sync: 1, localId: 'L2' }));
    await drain(env, id2);
    assert.equal((await loadWork(env, MID2)).stages.para.length, 2);
  });
});

test('停止：按停止之前已經做好的段落也會先寫進聚會', async () => {
  const { env, meeting } = setup();
  meeting(MID, 'u1');
  await withFetch(async () => {
    const id = await start(env, bodyOf({ meetingId: MID, sync: 1 }));
    // 還沒跑任何一步就停止：交辦時帶來的逐字辨識也要寫進去
    const del = await handlePipelines(env, new Request('https://x/pipelines/' + id, { method: 'DELETE' }), user, '/pipelines/' + id);
    assert.equal(del.status, 200);
    assert.deepEqual((await loadWork(env, MID)).stages.raw, [RAW0, RAW1]);
  });
});

test('同時寫不會互相蓋掉：流程要寫的那一瞬間前台先存了，流程會重讀再併；前台 mode=auto 的存檔被流程搶先則回報 raced', async () => {
  const { db, env, hook, meeting } = setup();
  meeting(MID, 'u1');
  await saveWork(env, MID, { outline: { text: '舊綱要' } });
  await withFetch(async () => {
    const id = await start(env, bodyOf({ meetingId: MID, sync: 1 }));
    // 流程正要 UPDATE meeting_work 的那一刻，前台存了新的綱要（rev 1 → 2）
    let fired = 0;
    hook.beforeRun = sql => {
      if (fired || !/^UPDATE meeting_work SET stages_json/.test(sql)) return;
      fired = 1;
      db.prepare("UPDATE meeting_work SET outline_json = ?, rev = rev + 1 WHERE meeting_id = ?").run(JSON.stringify({ text: '前台剛存的新綱要', lang: 'zh', withVerses: false }), MID);
    };
    await runPipeline(env, id, deps);
    hook.beforeRun = null;
    assert.equal(fired, 1);
    let w = await loadWork(env, MID);
    assert.equal(w.outline.text, '前台剛存的新綱要', '前台剛存的不能被流程蓋掉');
    assert.deepEqual(w.stages.raw, [RAW0, RAW1], '流程的也要寫進去');
    assert.equal(w.rev, 3);
    // 反過來：前台 mode=auto 的存檔，讀完版本、還沒寫的那一刻被流程搶先 → 不寫，回 raced
    hook.beforeRun = sql => {
      if (!/^INSERT INTO meeting_work/.test(sql.trim())) return;
      hook.beforeRun = null;
      db.prepare('UPDATE meeting_work SET rev = rev + 1 WHERE meeting_id = ?').run(MID);
    };
    const out = await saveWork(env, MID, { outline: { text: '會蓋掉流程結果的舊稿' } }, { guardRev: true });
    assert.equal(out.raced, true);
    w = await loadWork(env, MID);
    assert.equal(w.outline.text, '前台剛存的新綱要');
    assert.deepEqual(w.stages.raw, [RAW0, RAW1]);
    // 沒有 guardRev（使用者明確選「用本機覆蓋」）維持原本的行為：直接蓋
    const forced = await saveWork(env, MID, { outline: { text: '明確覆蓋' } });
    assert.equal(forced.work.outline.text, '明確覆蓋');
  });
});

test('前台存綱要、逐字稿不會動到時間區段；存完回傳的稿也帶着它', async () => {
  const { env, meeting } = setup();
  meeting(MID, 'u1');
  await saveWork(env, MID, { outline: { text: '甲' } });
  assert.equal(await saveSource(env, MID, { duration: 900, chunks: [{ i: 0, start: 0, dur: 900 }] }), true);
  assert.equal(await saveSource(env, MID, { duration: 900, chunks: [{ i: 0, start: 0, dur: 900 }] }), false, '一樣就不重寫');
  const out = await saveWork(env, MID, { outline: { text: '乙' } });
  assert.deepEqual(out.work.source, { duration: 900, chunks: [{ i: 0, start: 0, dur: 900 }] });
  assert.deepEqual((await loadWork(env, MID)).source, { duration: 900, chunks: [{ i: 0, start: 0, dur: 900 }] });
  assert.equal(await saveSource(env, MID, { chunks: 'x' }), false);
  assert.equal(await saveSource(env, MID, null), false);
});

test('時間區段的整理與合併', () => {
  assert.equal(cleanSource(null), null);
  assert.equal(cleanSource({ chunks: [] }), null);
  assert.deepEqual(cleanSource({ fileId: 'ABCDEF0123456789', duration: '60', chunks: [{ i: 1, start: 30, dur: 30, overlap: 2, junk: 1 }, { i: 0, start: 0, dur: 30 }, { i: 0, start: 5, dur: 5 }, { i: -1, start: 0, dur: 1 }, { i: 2, start: 0, dur: 0 }] }),
    { fileId: 'ABCDEF0123456789', duration: 60, chunks: [{ i: 0, start: 0, dur: 30 }, { i: 1, start: 30, dur: 30, overlap: 2 }] });
  assert.deepEqual(cleanSource({ fileId: '../etc', chunks: [{ i: 0, start: 0, dur: 1 }] }), { chunks: [{ i: 0, start: 0, dur: 1 }] });
  const a = { fileId: 'a'.repeat(16), duration: 100, chunks: [{ i: 0, start: 0, dur: 50 }, { i: 1, start: 50, dur: 50 }] };
  assert.deepEqual(mergeSource(a, { fileId: 'a'.repeat(16), chunks: [{ i: 1, start: 48, dur: 52, overlap: 2 }] }).chunks, [{ i: 0, start: 0, dur: 50 }, { i: 1, start: 48, dur: 52, overlap: 2 }]);
  assert.deepEqual(mergeSource(a, { fileId: 'c'.repeat(16), chunks: [{ i: 0, start: 0, dur: 9 }] }), { fileId: 'c'.repeat(16), chunks: [{ i: 0, start: 0, dur: 9 }] }, '換了錄音檔：整份換掉');
  assert.deepEqual(mergeSource(a, null), a);
  assert.deepEqual(mergeSource(null, a), a);
});

test('哪些流程會寫、帶什麼時間區段、通知連結', () => {
  assert.equal(pipelineMeetingId({ sync: 1, meetingId: MID }), MID);
  assert.equal(pipelineMeetingId({ sync: 1, orig: { meetingId: MID } }), MID);
  assert.equal(pipelineMeetingId({ sync: 1, live: { meetingId: MID } }), MID);
  assert.equal(pipelineMeetingId({ meetingId: MID }), '', '沒帶 sync');
  assert.equal(pipelineMeetingId({ sync: 1, translate: {}, meetingId: MID }), '', '翻譯流程不寫');
  assert.equal(pipelineSource({ chunks: [] }), null);
  assert.deepEqual(pipelineSource({ chunks: [{ i: 0, start: 0, dur: 9 }], orig: { fileId: 'ff', duration: 9 } }), { fileId: 'ff', duration: 9, chunks: [{ i: 0, start: 0, dur: 9 }] });
  const env = { APP_URL: 'https://recovery-transcript.pages.dev' };
  assert.equal(notifyLink(env, { localId: 'L1', orig: { meetingId: MID } }), `https://recovery-transcript.pages.dev/?openExternalBrowser=1#/p/L1/transcript/${MID}`);
  assert.equal(notifyLink(env, { localId: 'L1', inLine: true, meetingId: MID }), `https://recovery-transcript.pages.dev/#/p/L1/transcript/${MID}`);
  assert.equal(notifyLink(env, { localId: 'L1', meetingId: '../x' }), 'https://recovery-transcript.pages.dev/?openExternalBrowser=1#/p/L1/transcript', '怪代號不帶');
  assert.equal(notifyLink(env, { localId: 'L1' }), 'https://recovery-transcript.pages.dev/?openExternalBrowser=1#/p/L1/transcript');
});

test('同一毫秒內連續做好幾步（時間戳都一樣）也不會漏寫：每一步做好的都看得到，收尾時每一段都重新核對過', async () => {
  const { env, meeting } = setup();
  meeting(MID, 'u1');
  const realNow = Date.now;
  Date.now = () => 1795968000000;   // 時間停住：每一次更新的時間都一樣
  try {
    await withFetch(async () => {
      const id = await start(env, bodyOf({ meetingId: MID, sync: 1 }));
      let steps = 0;
      for (; steps < 80; steps++) {
        const r = await runPipeline(env, id, deps);
        // 每做完一步，上一步做好的東西都已經在聚會裏（沒有因為「時間沒變」被當成處理過）
        const v = await view(env, id);
        const w = await loadWork(env, MID);
        if (steps > 0) for (const c of v.chunks) for (const st of ['raw', 'clean', 'correct']) {
          if (c.data[st] && c.data.para) assert.equal(((w.stages || {})[st] || [])[c.i], c.data[st], `第 ${steps} 步 ${st}[${c.i}]`);
        }
        if (!r.retryIn) break;
      }
      const v = await view(env, id);
      assert.equal(v.status, 'done');
      const w = await loadWork(env, MID);
      for (const st of ['raw', 'clean', 'correct', 'para']) for (const i of [0, 1]) assert.equal(w.stages[st][i], v.chunks[i].data[st], `${st}[${i}]`);
    });
  } finally { Date.now = realNow; }
});
