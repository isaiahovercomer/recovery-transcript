// 1.21.0／0.30.28：使用者手改過的段落不蓋。
// 後端流程結束把結果寫進聚會時、前台取回流程結果時，都只在「那一格是空的」或「還是流程開始時的樣子」才寫；
// 流程開始之後有人改過的那一格保留。第一次同步也不再整份拉下。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { handlePipelines, runPipeline } from '../src/pipeline.js';
import { absorbPipelineRows, captureSlotBase, loadWork, saveWork } from '../src/work.js';
import { notifyText, keptLine } from '../src/pipeline-notify.js';
import { encrypt, setSetting } from '../src/secrets.js';
import { mergeServerQuotes } from '../../js/quote-auto.js';
import { slotSig, canOverwriteSlot, slotBase, takeServerSlot } from '../../js/work-sig.js';
import { reconcileAndMaybePush, isWorkDirty, applyWorkToProject } from '../../js/collab-work.js';

const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const MASTER_KEY = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');
const MID = 'a'.repeat(32);
function d1(db) {
  const runWith = (sql, args) => ({
    async first() { return db.prepare(sql).get(...args) || null; },
    async all() { return { results: db.prepare(sql).all(...args) }; },
    async run() { const info = db.prepare(sql).run(...args); return { success: true, meta: { changes: Number(info.changes) || 0 } }; },
  });
  return { prepare(sql) { return { ...runWith(sql, []), bind: (...args) => runWith(sql, args) }; }, async batch(stmts) { const out = []; for (const s of stmts) out.push(await s.run()); return out; } };
}
function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  db.prepare("INSERT INTO meetings (id, owner_id, title, is_public, created_at, updated_at) VALUES (?, 'u1', '主日信息', 0, 1, 1)").run(MID);
  const env = { DB: d1(db), MASTER_KEY, JOBS: { idFromName: n => n, get: () => ({ fetch: async () => new Response('ok') }) } };
  return { db, env };
}
const deps = { getKey: async (env, name) => (name === 'gemini' ? 'test-key' : ''), record: async () => {}, getConfig: async () => ({ cap: 0 }), monthCost: async () => 0 };
const sse = obj => new Response('data: ' + JSON.stringify(obj) + '\n\n', { status: 200 });
const reply = text => sse({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } });
function fakeFetch(log) {
  return async (url, init = {}) => {
    url = String(url);
    if (url.includes('api.line.me')) { log.line.push(JSON.parse(init.body)); return new Response('{}', { status: 200 }); }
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
}
async function withFetch(fn, log = { line: [] }) { const orig = globalThis.fetch; globalThis.fetch = fakeFetch(log); try { return await fn(); } finally { globalThis.fetch = orig; } }
const user = { id: 'u1', role: 'user', status: 'approved' };
const RAW = ['嗯，第一段。主耶穌是神聖的經綸。這是第一句。', '嗯，第二段。神愛世人。這是第二句。'];
const row = (i, data) => ({ i, data: JSON.stringify(data) });
const start = async (env, extra = {}) => {
  const body = { label: '主日信息', name: '主日信息', type: 'message', localId: 'L1', meetingId: MID, cfg: { models: { light: 'gemini-light', analyze: 'gemini-pro' }, wording: true, glossary: [] },
    chunks: RAW.map((raw, i) => ({ i, start: i * 200, dur: 200, overlap: 0, raw })), ...extra };
  const res = await handlePipelines(env, new Request('https://x/pipelines', { method: 'POST', body: JSON.stringify(body) }), user, '/pipelines');
  assert.equal(res.status, 200, await res.clone().text());
  return (await res.json()).id;
};
const drain = async (env, id) => { for (let k = 0; k < 80; k++) { const r = await runPipeline(env, id, deps); if (!r.retryIn) return; } throw new Error('流程沒有結束'); };
const view = async (env, id) => (await handlePipelines(env, new Request('https://x/pipelines/' + id), user, '/pipelines/' + id)).json();

test('指紋與「可不可以寫」：空的可以；還是流程開始時的樣子可以；還是流程上次寫的可以；其餘＝有人改過，不蓋', () => {
  assert.equal(slotSig(''), ''); assert.equal(slotSig(null), ''); assert.equal(slotSig('  \n'), '');
  assert.equal(slotSig('主耶穌'), slotSig('主耶穌'));
  assert.notEqual(slotSig('主耶穌'), slotSig('主耶稣'));
  assert.notEqual(slotSig('ab'), slotSig('ba'));
  assert.equal(canOverwriteSlot('', {}), true);
  assert.equal(canOverwriteSlot(null, { base: slotSig('舊') }), true);
  assert.equal(canOverwriteSlot('舊的內容', { base: slotSig('舊的內容') }), true);
  assert.equal(canOverwriteSlot('流程上次寫的', { got: slotSig('流程上次寫的') }), true);
  assert.equal(canOverwriteSlot('使用者改過', { base: slotSig('舊的內容'), got: slotSig('流程上次寫的') }), false);
  assert.equal(canOverwriteSlot('使用者打的', {}), false, '開始時是空的、現在有字：不蓋');
});

test('後端寫進聚會（有帶流程開始時的樣子）：空的照寫、要重做的舊內容照換、開始之後使用者改過的保留並回報是哪幾格', async () => {
  const { env } = setup();
  await saveWork(env, MID, { outline: { text: '壹' }, stages: { raw: ['舊逐字0', '舊逐字1', '舊逐字2'], para: ['舊分段0', '舊分段1'] } });
  const base = await captureSlotBase(env, MID, [0, 1, 2]);
  assert.deepEqual(base, { 0: { raw: slotSig('舊逐字0'), para: slotSig('舊分段0') }, 1: { raw: slotSig('舊逐字1'), para: slotSig('舊分段1') }, 2: { raw: slotSig('舊逐字2') } });
  assert.deepEqual(await captureSlotBase(env, MID, [1]), { 1: base[1] }, '只記這條流程要做的段落');
  assert.deepEqual(await captureSlotBase(env, MID, null), base, 'null＝現有的每一段');
  assert.deepEqual(await captureSlotBase(env, 'none', [0]), {});
  // 流程開始之後：使用者改了第 2 段的分段，又自己先打了第 3 段的分段
  const cur = await loadWork(env, MID);
  await saveWork(env, MID, { ...cur, stages: { ...cur.stages, para: ['舊分段0', '舊分段1（我改過）', '第三段我自己分的'] } });
  const rows = [0, 1, 2].map(i => row(i, { raw: '新逐字' + i, clean: '新去贅字' + i, correct: '新校正' + i, para: '新分段' + i }));
  const out = await absorbPipelineRows(env, MID, rows, { mergeQuotes: mergeServerQuotes, base });
  assert.equal(out.changed, true);
  assert.deepEqual(out.kept, [{ i: 1, st: 'para' }, { i: 2, st: 'para' }]);
  const w = await loadWork(env, MID);
  assert.deepEqual(w.stages.raw, ['新逐字0', '新逐字1', '新逐字2'], '還是開始時的樣子：照換');
  assert.deepEqual(w.stages.clean, ['新去贅字0', '新去贅字1', '新去贅字2'], '空的：照寫');
  assert.deepEqual(w.stages.para, ['新分段0', '舊分段1（我改過）', '第三段我自己分的'], '使用者改過的兩格保留');
  assert.equal(w.outline.text, '壹');
  // 再寫一次（例如出錯停下後又收尾）：寫過的不重寫；之後使用者又改了流程寫過的那一格，也不蓋回去
  const w2 = await loadWork(env, MID);
  await saveWork(env, MID, { ...w2, stages: { ...w2.stages, raw: ['新逐字0（之後我又改）', '新逐字1', '新逐字2'] } });
  const again = await absorbPipelineRows(env, MID, rows, { mergeQuotes: mergeServerQuotes, base });
  assert.equal(again.changed, false);
  assert.deepEqual(again.kept, [{ i: 0, st: 'raw' }, { i: 1, st: 'para' }, { i: 2, st: 'para' }]);
  assert.equal((await loadWork(env, MID)).stages.raw[0], '新逐字0（之後我又改）');
  // 沒帶 base（1.20.0 建立、還在跑的流程）：照 1.20.0 的行為直接寫
  const legacy = await absorbPipelineRows(env, MID, rows, { mergeQuotes: mergeServerQuotes });
  assert.equal(legacy.changed, true);
  assert.deepEqual(legacy.kept, []);
  assert.equal((await loadWork(env, MID)).stages.para[1], '新分段1');
});

test('整條流程：交辦時記下各段的樣子；跑到一半使用者改的兩處，做完之後都還在；LINE 通知講是哪幾段', async () => {
  const { db, env } = setup();
  const log = { line: [] };
  await withFetch(async () => {
    await setSetting(env, 'notify:lineToken', await encrypt(env, 'line-token'));
    db.prepare("INSERT INTO identities (provider, sub, user_id, created_at) VALUES ('line', 'U123', 'u1', 0)").run();
    await saveWork(env, MID, { stages: { raw: RAW.slice() } });   // 原本那台已經把逐字辨識備份上去
    const id = await start(env);
    const spec = JSON.parse(db.prepare('SELECT spec FROM pipelines WHERE id = ?').get(id).spec);
    assert.deepEqual(spec.base, { 0: { raw: slotSig(RAW[0]) }, 1: { raw: slotSig(RAW[1]) } });
    await runPipeline(env, id, deps); await runPipeline(env, id, deps);
    // 流程還在跑：使用者（哪一台都一樣，已經同步到後端）改了第 1 段的逐字辨識，又自己先打了第 2 段的分段
    const cur = await loadWork(env, MID);
    await saveWork(env, MID, { ...cur, stages: { ...(cur.stages || {}), raw: ['第一段。（使用者手改的逐字）', RAW[1]], para: ['', '第二段。（使用者自己先分好的）'] } });
    await drain(env, id);
    const v = await view(env, id);
    assert.equal(v.status, 'done');
    const w = await loadWork(env, MID);
    assert.equal(w.stages.raw[0], '第一段。（使用者手改的逐字）', '1.20.0 這裏會被蓋回流程的版本');
    assert.equal(w.stages.para[1], '第二段。（使用者自己先分好的）', '1.20.0 這裏會被蓋回流程的版本');
    assert.equal(w.stages.raw[1], RAW[1]);
    assert.equal(w.stages.para[0], v.chunks[0].data.para, '沒人動過的照寫');
    assert.equal(w.stages.clean[1], v.chunks[1].data.clean);
    assert.equal(log.line.length, 1);
    assert.match(log.line[0].messages[0].text, /✏ 第 1、2 段你在處理期間自己改過，已保留你的修改/);
    assert.match(log.line[0].messages[0].text, new RegExp(`#/p/L1/transcript/${MID}`));
  }, log);
});

test('重做：交辦時那一格的舊內容（還是當時的樣子）做完會換成新的；沒有手改就不會出現「已保留」那一行', async () => {
  const { env } = setup();
  await withFetch(async () => {
    await saveWork(env, MID, { stages: { raw: RAW.slice(), clean: ['上次的去贅字0', '上次的去贅字1'], para: ['上次的分段0', '上次的分段1'] } });
    const id = await start(env);
    await drain(env, id);
    const v = await view(env, id);
    const w = await loadWork(env, MID);
    for (const st of ['clean', 'correct', 'para']) for (const i of [0, 1]) assert.equal(w.stages[st][i], v.chunks[i].data[st], `${st}[${i}]`);
  });
  assert.equal(keptLine([]), '');
  assert.equal(keptLine([0, 2]), '\n✏ 第 1、3 段你在處理期間自己改過，已保留你的修改，沒有換成這次的結果。');
  assert.doesNotMatch(notifyText({ kind: 'complete', label: '主日', n: 2, link: 'x' }), /自己改過/);
  assert.match(notifyText({ kind: 'warn', label: '主日', n: 3, badIdx: [1], link: 'x', keptSegs: [2] }), /第 3 段你在處理期間自己改過/);
});

test('前台取回流程結果：空的照放、交辦當下的舊內容照換、上次取回的照換；交辦之後使用者改過的不蓋', () => {
  const p = { stages: { raw: ['舊逐字一', '舊逐字二'], para: ['舊分段一'] } };
  const pl = { guard: 1, base: slotBase(p, [0, 1]), got: {} };
  assert.deepEqual(pl.base, { '0:raw': slotSig('舊逐字一'), '0:para': slotSig('舊分段一'), '1:raw': slotSig('舊逐字二') });
  assert.equal(takeServerSlot(p, pl, 'raw', 0, '新逐字一'), 'set');
  assert.equal(takeServerSlot(p, pl, 'raw', 0, '新逐字一'), 'same');
  assert.equal(takeServerSlot(p, pl, 'clean', 0, '去贅字一'), 'set');
  assert.equal(takeServerSlot(p, pl, 'clean', 0, '去贅字一（後端又改）'), 'set', '還是上次取回的：換');
  p.stages.clean[0] = '去贅字一（我改過）';
  assert.equal(takeServerSlot(p, pl, 'clean', 0, '去贅字一（後端第三版）'), 'kept');
  assert.equal(p.stages.clean[0], '去贅字一（我改過）');
  p.stages.raw[1] = '逐字二（交辦之後我改的）';
  assert.equal(takeServerSlot(p, pl, 'raw', 1, '新逐字二'), 'kept');
  p.stages.para[1] = '我自己先打的';
  assert.equal(takeServerSlot(p, pl, 'para', 1, '後端的分段二'), 'kept', '交辦時是空的、後來使用者打了字：不蓋');
  // 0.30.27 以前交辦的流程（沒有 guard）：照舊直接放
  const old = { stages: { raw: ['我改過'] } };
  assert.equal(takeServerSlot(old, { id: 'x' }, 'raw', 0, '後端的'), 'set');
  assert.equal(old.stages.raw[0], '後端的');
});

test('亂數演練：兩台裝置隨機改、隨機同步幾百輪——只有一邊改的一定留下來、兩邊都改且不一樣才會問、沒問的時候同步完兩邊一致', async () => {
  const clone = v => JSON.parse(JSON.stringify(v));
  const mk = id => ({ id, name: '主日信息', collab: false, serverMine: true, serverId: 'srv1', outline: { text: '', lang: 'zh', withVerses: false }, stages: {}, merge: { overrides: {} } });
  const blankWork = rev => ({ outline: null, stages: null, translation: null, merge: null, analysis: null, minutes: '', speakers: {}, corrections: [], quotes: [], updatedAt: 1000 + rev, rev });
  const UNITS = ['outline', 'minutes', 'raw:0', 'raw:1', 'para:0', 'para:1', 'para:2'];
  const getUnit = (src, u) => { if (u === 'outline') return (src.outline && src.outline.text) || ''; if (u === 'minutes') return src.minutes || ''; const [k, i] = u.split(':'); return ((src.stages && src.stages[k]) || [])[+i] || ''; };
  const setUnit = (p, u, v) => { if (u === 'outline') p.outline.text = v; else if (u === 'minutes') p.minutes = v; else { const [k, i] = u.split(':'); p.stages[k] = p.stages[k] || []; p.stages[k][+i] = v; } };
  const snap = src => Object.fromEntries(UNITS.map(u => [u, getUnit(src, u)]));
  let asked = 0, merges = 0;
  // 要換一組亂數重跑：RT_SEED=123 node --test test/keep-user-edits.test.mjs
  for (const seed0 of (process.env.RT_SEED ? [Number(process.env.RT_SEED)] : [20261130, 7932, 47527, 71284, 166312, 253421])) {
    let seed = seed0;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    const pick = a => a[Math.floor(rnd() * a.length)];
    // 假的後端：帶版本的存檔，版本舊了回 409；空的存成空字串
    const server = { rev: 0, updatedAt: 0, outline: null, stages: null, minutes: '' };
    const serverWork = () => clone({ ...blankWork(server.rev), outline: server.outline, stages: server.stages, minutes: server.minutes, updatedAt: server.updatedAt });
    const api = async (path, opt = {}) => {
      if (!opt.method) return { work: serverWork() };
      if (opt.body.mode === 'auto' && server.rev > opt.body.workRev) throw Object.assign(new Error('雲端已有較新'), { status: 409 });
      const w = opt.body.work;
      server.outline = w.outline ? { text: w.outline.text || '', lang: 'zh', withVerses: false } : null;
      server.stages = w.stages ? Object.fromEntries(Object.entries(w.stages).map(([k, a]) => [k, a.map(x => (x == null ? '' : x))])) : null;
      server.minutes = w.minutes || '';
      server.rev++; server.updatedAt += 10;
      return { work: serverWork() };
    };
    const devs = ['A', 'B'].map(name => ({ name, p: mk(name), at: snap({}) }));   // at＝這台上次同步完時的內容
    let n = 0;
    for (let round = 0; round < 400; round++) {
      const d = pick(devs);
      if (rnd() < 0.6) { setUnit(d.p, pick(UNITS), rnd() < 0.12 ? '' : `${d.name}${++n}`); continue; }
      const before = snap(d.p), remote = snap(server);
      const lc = UNITS.filter(u => before[u] !== d.at[u]), rc = UNITS.filter(u => remote[u] !== d.at[u]);
      const clash = lc.filter(u => rc.includes(u) && before[u] !== remote[u]);   // 同一格兩邊都改了，而且不一樣
      const out = await reconcileAndMaybePush(d.p, { api, saveProject: async () => {}, mode: 'auto', skipPull: false });
      const tag = `亂數 ${seed0} 第 ${round} 輪 ${d.name}`;
      if (out.action === 'merge') merges++;
      if (out.action === 'conflict') {
        assert.ok(clash.length, `${tag}：沒有同一格兩邊都改，卻跳衝突`);
        asked++;
        // 使用者選「用雲端取代本機」：這台整份換成雲端的（演練裏用一份全新的來載，雲端沒有的欄位這台也清掉）
        d.p = mk(d.name); applyWorkToProject(d.p, serverWork());
      } else {
        // 這台整份都是空的（把僅有的內容刪光）：既有的規則是「本機沒有就載回雲端的」，刪光不會傳上去、也不會問——只核對兩邊一致
        const localEmpty = UNITS.every(u => !before[u]);
        if (!localEmpty) assert.deepEqual(clash, [], `${tag}：同一格兩邊都改了而且不一樣，卻沒有問`);
        const after = snap(d.p), srv = snap(server);
        for (const u of UNITS) {
          assert.equal(after[u], srv[u], `${tag} 的 ${u}：同步完兩邊要一致`);
          if (localEmpty) continue;
          if (lc.includes(u) && !rc.includes(u)) assert.equal(after[u], before[u], `${tag} 的 ${u}：只有這台改的要留下來`);
          else if (rc.includes(u) && !lc.includes(u)) assert.equal(after[u], remote[u], `${tag} 的 ${u}：只有後端改的要收下來`);
        }
        if (server.rev) assert.equal(isWorkDirty(d.p), false, `${tag}：同步完不該還有沒上傳的`);
      }
      d.at = snap(d.p);
    }
  }
  assert.ok(asked > 5 && merges > 5, `演練要真的碰到衝突與合併（問了 ${asked} 次、合併 ${merges} 次）`);
});
