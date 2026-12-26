import { readAppSource } from './helpers/app-source.mjs';
// 1.22.0／0.30.30：後端翻譯流程一結束，譯文就直接寫進這場聚會（meeting_work 的譯文），不必回到原來的瀏覽器取回。
// 規則和逐字稿（1.20.0／1.21.0）一樣：只寫空的、或還是流程建立當下樣子的那幾段；使用者改過的保留；
// 聚會裏放的不是同一份翻譯（方向、切法不同，或自己貼上的）就整份不寫。前台那邊：兩邊都動過譯文時一段一段合。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import '../../js/opencc-global.js';
import { handlePipelines, runPipeline, absorbPipeline, notifyLink } from '../src/pipeline.js';
import { absorbTranslate } from '../src/translate-run.js';
import { absorbTranslationUnits, captureTranslationBase, loadWork, saveWork, sanitizeWork } from '../src/work.js';
import { translateNotifyText } from '../src/pipeline-notify.js';
import { encrypt, setSetting } from '../src/secrets.js';
import { CORPUS_BASES } from '../../js/text.js';
import { finishTranslationText, prepTranslateSrc } from '../../js/translate-finish.js';
import { buildRemoteRequest, newRemoteDone } from '../../js/translate-remote.js';
import { slotSig, sameTranslationJob, translationTotal, translationHasText } from '../../js/work-sig.js';
import { mergeWork3, mergeTranslation, adoptTranslation, cellHashes } from '../../js/work-merge.js';
import { packWork, packRemoteWork, markWorkSynced, tryMergeRemote, applyWorkToProject, isWorkDirty, decideWorkSync } from '../../js/collab-work.js';
import { translationIsStale, textSig } from '../../js/merge-source.js';
import { inspectTranslation, writeTranslationUnit, splitTranslateUnits } from '../../js/translate-units.js';

const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const MASTER_KEY = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');
const MID = 'b'.repeat(32);
const OTHER = 'c'.repeat(32);
const BOOKS = {
  John: { c: { 3: [[16, 'For God so loved the world that He gave His only begotten Son.', '神愛世人，甚至將祂的獨生子賜給他們。']] } },
  Rom: { c: { 8: [[2, 'For the law of the Spirit of life has freed me in Christ Jesus from the law of sin and of death.', '因爲生命之靈的律，在基督耶穌裏已經釋放了我，使我脫離了罪與死的律。']] } },
  Eph: { c: { 3: [[16, 'That He would grant you to be strengthened with power through His Spirit into the inner man,', '願祂照着祂榮耀的豐富，藉着祂的靈，用大能使你們得以加強到裏面的人裏，'], [17, 'That Christ may make His home in your hearts through faith,', '使基督藉着信，安家在你們心裏，']] } },
};
function d1(db, hook = {}) {
  const runWith = (sql, args) => ({
    async first() { const r = db.prepare(sql).get(...args) || null; if (hook.after) hook.after(sql); return r; },
    async all() { return { results: db.prepare(sql).all(...args) }; },
    async run() { const info = db.prepare(sql).run(...args); return { success: true, meta: { changes: Number(info.changes) || 0 } }; },
  });
  return { prepare(sql) { return { ...runWith(sql, []), bind: (...args) => runWith(sql, args) }; }, async batch(stmts) { const out = []; for (const s of stmts) out.push(await s.run()); return out; } };
}
function setup(hook) {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  db.prepare("INSERT INTO meetings (id, owner_id, title, is_public, created_at, updated_at) VALUES (?, 'u1', '主日信息', 0, 1, 1)").run(MID);
  db.prepare("INSERT INTO meetings (id, owner_id, title, is_public, created_at, updated_at) VALUES (?, 'u2', '別人的私密聚會', 0, 1, 1)").run(OTHER);
  db.prepare("INSERT INTO identities (provider, sub, user_id, created_at) VALUES ('line', 'U123', 'u1', 0)").run();
  const env = { DB: d1(db, hook), MASTER_KEY, APP_URL: 'https://app.test/', JOBS: { idFromName: n => n, get: () => ({ fetch: async () => new Response('ok') }) } };
  return { db, env };
}
const user = { id: 'u1', role: 'user', status: 'approved' };
const deps = { getKey: async (e, name) => ({ openai: 'k' })[name] || '', record: async () => {}, getConfig: async () => ({ cap: 0, textOrder: 'openai', openaiTextModel: 'gpt-test' }), monthCost: async () => 0 };

/** 假的世界：w.corpus（語料通不通，可以中途改）、w.ai(原文) → 譯文（丟出例外＝這一家壞了）、w.line 收到的 LINE */
async function withWorld(w, fn) {
  const real = globalThis.fetch;
  w.line = w.line || [];
  globalThis.fetch = async (url, init = {}) => {
    url = String(url);
    const base = CORPUS_BASES.find(b => url.startsWith(b));
    if (base) {
      const m = /^bible\/(\w+)\.json$/.exec(url.slice(base.length));
      if (w.corpus === false || !m || !BOOKS[m[1]]) return new Response('not found', { status: 404 });
      return new Response(JSON.stringify(BOOKS[m[1]]), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url.includes('api.line.me')) { w.line.push(JSON.parse(init.body).messages[0].text); return new Response('{}', { status: 200 }); }
    if (url.includes('api.openai.com')) {
      const body = JSON.parse(init.body);
      const src = body.messages[body.messages.length - 1].content;
      const status = w.aiStatus ? w.aiStatus(src) : 0;
      if (status) return new Response(JSON.stringify({ error: { message: 'Incorrect API key provided', code: 'invalid_api_key' } }), { status, headers: { 'content-type': 'application/json' } });
      return new Response(JSON.stringify({ model: 'gpt-test', choices: [{ message: { content: w.ai(src) }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response('not found', { status: 404 });
  };
  try { return await fn(); } finally { globalThis.fetch = real; }
}

// 三個翻譯單位（英翻中）。第 2 個有經文段，收尾時要換成中文恢復本
const U = [
  prepTranslateSrc('The apostle prayed for the saints in Ephesus.'),
  prepTranslateSrc('~ That He would grant you to be strengthened. (Eph. 3:16-17)\n\nThis is the second portion.'),
  prepTranslateSrc('This is the conclusion of the message today.'),
];
const RAW = {
  [U[0]]: '使徒为在以弗所的圣徒祷告。',
  [U[1]]: '~ 愿祂叫你们得以加强。（弗三16～17）\n\n这是第二部分，祢是我们的主。',
  [U[2]]: '这是今天信息的结语。',
};
const AI = src => RAW[src] || '这一段的翻译内容在这里。';
const SIGS = U.map(u => textSig(u));
const META = { sourceHash: textSig(U.join('\n\n')), unitSigs: SIGS, maxChars: 9000 };
const JOB = { dir: 'en2zh', total: 3, unitSigs: SIGS, sourceHash: META.sourceHash, maxChars: 9000 };
const fin = i => finishTranslationText(U[i], RAW[U[i]], 'en2zh', { wording: true });

async function start(env, { haveIdx = [], meetingId = MID, meta = META, who = user, units = U } = {}) {
  const req = buildRemoteRequest({ name: '主日信息', type: 'message', localId: 'L1', dir: 'en2zh', units, haveIdx, models: { light: 'gemini-light', analyze: 'gemini-pro' }, meta, meetingId });
  const res = await handlePipelines(env, new Request('https://x/pipelines', { method: 'POST', body: JSON.stringify(req) }), who, '/pipelines');
  assert.equal(res.status, 200, await res.clone().text());
  return (await res.json()).id;
}
const specOf = (db, id) => JSON.parse(db.prepare('SELECT spec FROM pipelines WHERE id = ?').get(id).spec);
const statusOf = (db, id) => db.prepare('SELECT status FROM pipelines WHERE id = ?').get(id).status;
async function drain(env, db, id) {
  for (let k = 0; k < 60; k++) { await runPipeline(env, id, deps); db.prepare('UPDATE pipeline_chunks SET retry_at = 0 WHERE pid = ?').run(id); if (statusOf(db, id) !== 'running') return; }
  throw new Error('流程沒有結束');
}
const view = async (env, id) => (await handlePipelines(env, new Request('https://x/pipelines/' + id), user, '/pipelines/' + id)).json();

/* ================= 後端：存檔的欄位 ================= */

test('存譯文時連「照哪一份原稿、怎麼切的」一起存（原稿指紋、各段指紋、每段上限）；只屬於某一台的欄位不存', () => {
  const s = sanitizeWork({ translation: { dir: 'en2zh', chunks: ['甲', '乙'], total: 2, status: 'done', sourceSig: '10:abc', unitSigs: ['5:a', '5:b'], maxChars: 9000.7, remote: { id: 'p1' }, junk: 1 } });
  assert.deepEqual(s.packed.translation, { dir: 'en2zh', chunks: ['甲', '乙'], stale: false, status: 'done', total: 2, pasted: false, sourceHash: '10:abc', unitSigs: ['5:a', '5:b'], maxChars: 9000 });
  // 舊資料沒有這些欄位：照舊，不會多出空的欄位
  assert.deepEqual(Object.keys(sanitizeWork({ translation: { dir: 'zh2en', chunks: ['Hello'] } }).packed.translation), ['dir', 'chunks', 'stale', 'status', 'total', 'pasted']);
  assert.equal(sanitizeWork({ translation: { dir: 'en2zh', chunks: ['甲'], sourceHash: 'h', sourceSig: 'old' } }).packed.translation.sourceHash, 'h', '兩個都有時用 sourceHash');
});

test('是不是同一份翻譯：方向、單位數、是否自行貼上都要一樣；兩邊都記了各段指紋時要逐一相同', () => {
  const a = { dir: 'en2zh', total: 3, unitSigs: SIGS, chunks: ['甲'] };
  assert.equal(sameTranslationJob(a, { dir: 'en2zh', total: 3, unitSigs: SIGS.slice() }), true);
  assert.equal(sameTranslationJob(a, { dir: 'en2zh', total: 3 }), true, '一邊沒記指紋（舊資料）：看方向與單位數');
  assert.equal(sameTranslationJob(a, { dir: 'zh2en', total: 3, unitSigs: SIGS }), false);
  assert.equal(sameTranslationJob(a, { dir: 'en2zh', total: 4, unitSigs: [...SIGS, 'x'] }), false);
  assert.equal(sameTranslationJob(a, { dir: 'en2zh', total: 3, unitSigs: [SIGS[0], 'changed', SIGS[2]] }), false, '原稿改過、切出來的某一段不一樣');
  assert.equal(sameTranslationJob(a, { dir: 'en2zh', total: 3, pasted: true }), false);
  assert.equal(sameTranslationJob({ dir: 'en2zh', chunks: ['甲', '乙'] }, { dir: 'en2zh', total: 2 }), true, '舊資料沒記 total：用段數');
  assert.equal(sameTranslationJob(null, a), false);
  assert.equal(sameTranslationJob({ dir: 'en2zh', chunks: [] }, { dir: 'en2zh', chunks: [] }), false, '兩邊都不知道切成幾段：不當成同一份');
  assert.equal(translationTotal({ total: 5, chunks: ['a'] }), 5);
  assert.equal(translationHasText({ chunks: ['', '  ', null] }), false);
  assert.equal(translationHasText({ chunks: ['', '甲'] }), true);
});

/* ================= 後端：寫進聚會的規則 ================= */

test('聚會裏還沒有譯文：流程翻好的就建立第一版；綱要、逐字稿、會議記錄都不動', async () => {
  const { env } = setup();
  await saveWork(env, MID, { outline: { text: '壹　神的經綸', lang: 'zh' }, stages: { raw: ['逐字0'], para: ['分段0'] }, minutes: '記錄' });
  const out = await absorbTranslationUnits(env, MID, [{ i: 0, text: '譯文0' }, { i: 2, text: '譯文2' }, { i: 1, text: '  ' }], { job: JOB });
  assert.deepEqual({ changed: out.changed, rev: out.rev, wrote: out.wrote, same: out.same, kept: out.kept }, { changed: true, rev: 2, wrote: 2, same: 0, kept: [] });
  const w = await loadWork(env, MID);
  assert.deepEqual(w.translation, { dir: 'en2zh', chunks: ['譯文0', '', '譯文2'], stale: false, status: 'partial', total: 3, pasted: false, sourceHash: META.sourceHash, unitSigs: SIGS, maxChars: 9000 });
  assert.equal(w.outline.text, '壹　神的經綸');
  assert.deepEqual(w.stages, { raw: ['逐字0'], para: ['分段0'] });
  assert.equal(w.minutes, '記錄');
  // 補上最後一段：狀態變成做完；再寫一次一樣的內容：不寫、版本不動
  const out2 = await absorbTranslationUnits(env, MID, [{ i: 1, text: '譯文1' }], { job: JOB });
  assert.equal(out2.rev, 3);
  assert.equal((await loadWork(env, MID)).translation.status, 'done');
  const out3 = await absorbTranslationUnits(env, MID, [{ i: 0, text: '譯文0' }, { i: 1, text: '譯文1' }], { job: JOB });
  assert.deepEqual({ changed: out3.changed, rev: out3.rev, same: out3.same }, { changed: false, rev: 3, same: 2 });
});

test('同一份翻譯：空的照寫、還是流程建立當下樣子的照換、開始之後有人改過的保留並回報是哪幾段', async () => {
  const { env } = setup();
  await saveWork(env, MID, { translation: { dir: 'en2zh', chunks: ['舊譯0', '舊譯1', ''], total: 3, status: 'partial', unitSigs: SIGS } });
  const base = await captureTranslationBase(env, MID, JOB, [0, 1, 2]);
  assert.deepEqual(base, { 0: slotSig('舊譯0'), 1: slotSig('舊譯1') });
  // 流程還在跑：使用者把第 2 段改了（已經同步到後端）
  const cur = await loadWork(env, MID);
  await saveWork(env, MID, { ...cur, translation: { ...cur.translation, chunks: ['舊譯0', '使用者自己改過的譯文1', ''] } });
  const out = await absorbTranslationUnits(env, MID, [{ i: 0, text: '新譯0' }, { i: 1, text: '新譯1' }, { i: 2, text: '新譯2' }], { job: JOB, base });
  assert.deepEqual(out.kept, [1]);
  assert.equal(out.wrote, 2);
  const tr = (await loadWork(env, MID)).translation;
  assert.deepEqual(tr.chunks, ['新譯0', '使用者自己改過的譯文1', '新譯2']);
  assert.equal(tr.status, 'done');
  // 沒有帶流程建立當下的樣子（讀不到）：只寫進空的，不是空的一律保留
  const { env: env2 } = setup();
  await saveWork(env2, MID, { translation: { dir: 'en2zh', chunks: ['舊譯0', ''], total: 3, status: 'partial' } });
  const o2 = await absorbTranslationUnits(env2, MID, [{ i: 0, text: '新譯0' }, { i: 1, text: '新譯1' }], { job: JOB });
  assert.deepEqual(o2.kept, [0]);
  assert.deepEqual((await loadWork(env2, MID)).translation.chunks, ['舊譯0', '新譯1']);
});

test('聚會裏放的不是同一份翻譯（方向不同、切法不同、使用者自己貼上的）：整份不寫，版本不動', async () => {
  for (const other of [
    { dir: 'zh2en', chunks: ['Hello', 'World', '!'], total: 3, status: 'done' },
    { dir: 'en2zh', chunks: ['甲', '乙'], total: 2, status: 'done' },
    { dir: 'en2zh', chunks: ['甲', '', ''], total: 3, status: 'partial', unitSigs: [SIGS[0], 'other', SIGS[2]] },
    { dir: 'en2zh', chunks: ['我自己貼上的整份譯文'], total: 1, status: 'done', pasted: true },
  ]) {
    const { env } = setup();
    await saveWork(env, MID, { translation: other });
    const before = await loadWork(env, MID);
    const out = await absorbTranslationUnits(env, MID, [{ i: 0, text: '新譯0' }, { i: 1, text: '新譯1' }], { job: JOB });
    assert.equal(out.skipped, 'other');
    assert.equal(out.changed, false);
    assert.deepEqual(await loadWork(env, MID), before, JSON.stringify(other));
    assert.deepEqual(await captureTranslationBase(env, MID, JOB), {}, '不是同一份：不記樣子');
  }
  // 只有空殼（別的方向開始過、一段都還沒有）：沒有東西可以弄丟，直接換成這一份
  const { env } = setup();
  await saveWork(env, MID, { translation: { dir: 'zh2en', chunks: [], total: 5, status: 'partial' } });
  const out = await absorbTranslationUnits(env, MID, [{ i: 0, text: '新譯0' }], { job: JOB });
  assert.equal(out.changed, true);
  assert.deepEqual((await loadWork(env, MID)).translation.chunks, ['新譯0']);
  assert.equal((await loadWork(env, MID)).translation.dir, 'en2zh');
});

test('寫進聚會的那一瞬間，使用者剛好也存了一次：不蓋掉使用者的，重讀之後再併——使用者的綱要與剛打的那一段都留着', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  db.prepare("INSERT INTO meetings (id, owner_id, title, is_public, created_at, updated_at) VALUES (?, 'u1', '主日信息', 0, 1, 1)").run(MID);
  const hook = {};
  const env = { DB: d1(db, hook), MASTER_KEY };
  await saveWork(env, MID, { outline: { text: '原綱要', lang: 'zh' } });
  let n = 0;
  hook.after = sql => {
    if (!/SELECT rev, updated_at FROM meeting_work/.test(sql) || n++) return;
    const s = sanitizeWork({ outline: { text: '使用者剛改的綱要', lang: 'zh' }, translation: { dir: 'en2zh', chunks: ['使用者剛打的譯文0'], total: 3, status: 'partial', unitSigs: SIGS } });
    db.prepare('UPDATE meeting_work SET outline_json = ?, translation_json = ?, rev = rev + 1, updated_at = updated_at + 7 WHERE meeting_id = ?').run(s.cols.outline_json, s.cols.translation_json, MID);
  };
  const out = await absorbTranslationUnits(env, MID, [{ i: 0, text: '後端的譯文0' }, { i: 1, text: '後端的譯文1' }], { job: JOB });
  assert.equal(out.changed, true);
  assert.deepEqual(out.kept, [0]);
  const w = await loadWork(env, MID);
  assert.equal(w.outline.text, '使用者剛改的綱要');
  assert.deepEqual(w.translation.chunks, ['使用者剛打的譯文0', '後端的譯文1']);
  assert.equal(w.rev, 3);
});

/* ================= 後端：整條流程 ================= */

test('整條流程：沒有任何瀏覽器開着，翻完譯文就在聚會裏（經文已換成恢復本）；LINE 說已經存進聚會，連結帶後端的聚會代號', async () => {
  const { db, env } = setup();
  const w = { ai: AI };
  await withWorld(w, async () => {
    await setSetting(env, 'notify:lineToken', await encrypt(env, 'line-token'));
    await saveWork(env, MID, { stages: { para: ['原文（英文逐字稿）'] } });
    const id = await start(env);
    const spec = specOf(db, id);
    assert.equal(spec.meetingId, MID);
    assert.deepEqual(spec.tbase, {});
    await drain(env, db, id);
    assert.equal(statusOf(db, id), 'done');
    const work = await loadWork(env, MID);
    const tr = work.translation;
    assert.deepEqual(tr.chunks, [await fin(0), await fin(1), await fin(2)], '和前台自己取回、收尾的結果一字不差');
    assert.match(tr.chunks[1], /^~ 願祂照着祂榮耀的豐富，藉着祂的靈/);
    assert.match(tr.chunks[1], /你是我們的主/, '「祢」改成「你」');
    assert.deepEqual({ dir: tr.dir, total: tr.total, status: tr.status, stale: tr.stale, sourceHash: tr.sourceHash, unitSigs: tr.unitSigs, maxChars: tr.maxChars },
      { dir: 'en2zh', total: 3, status: 'done', stale: false, sourceHash: META.sourceHash, unitSigs: SIGS, maxChars: 9000 });
    assert.deepEqual(work.stages, { para: ['原文（英文逐字稿）'] }, '逐字稿不動');
    assert.equal(work.rev, 2, '結束時寫一次');
    assert.equal(db.prepare('SELECT updated_at FROM meetings WHERE id = ?').get(MID).updated_at, work.updatedAt);
    assert.equal(w.line.length, 1);
    assert.match(w.line[0], /✅ 翻譯完成：主日信息/);
    assert.match(w.line[0], /譯文已經存進這場聚會，換瀏覽器或裝置登入也看得到（經文已換成另一語言的恢復本/);
    assert.match(w.line[0], new RegExp(`#/p/L1/transcript/${MID}$`));
    assert.doesNotMatch(w.line[0], /自動取回/);
    // 原來的瀏覽器之後照舊取得回來（流程裏的結果沒有動）
    const v = await view(env, id);
    assert.equal(newRemoteDone(v, []).length, 3);
  });
});

test('整條流程：接著翻完（只送沒翻的那幾段）——已經翻好的那一段不動，做完整份是「完成」', async () => {
  const { db, env } = setup();
  await withWorld({ ai: AI }, async () => {
    // 原來那台已經翻好第 1 段並同步上來
    await saveWork(env, MID, { translation: { dir: 'en2zh', chunks: ['第 1 段早就翻好、使用者還潤過字'], total: 3, status: 'partial', sourceHash: META.sourceHash, unitSigs: SIGS, maxChars: 9000 } });
    const id = await start(env, { haveIdx: [0] });
    assert.deepEqual(specOf(db, id).tbase, {}, '這條流程要做的第 2、3 段現在是空的');
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM pipeline_chunks WHERE pid = ?').get(id).c, 2);
    await drain(env, db, id);
    const tr = (await loadWork(env, MID)).translation;
    assert.deepEqual(tr.chunks, ['第 1 段早就翻好、使用者還潤過字', await fin(1), await fin(2)]);
    assert.equal(tr.status, 'done');
  });
});

test('整條流程：翻到一半使用者自己先打了某一段 → 那一段保留，LINE 講是哪一段；其餘照寫', async () => {
  const { db, env } = setup();
  const w = { ai: AI };
  await withWorld(w, async () => {
    await setSetting(env, 'notify:lineToken', await encrypt(env, 'line-token'));
    await saveWork(env, MID, { translation: { dir: 'en2zh', chunks: [], total: 3, status: 'partial', unitSigs: SIGS } });   // 原來那台開始翻譯時同步上來的空殼
    const id = await start(env);
    await runPipeline(env, id, deps);
    const cur = await loadWork(env, MID);
    await saveWork(env, MID, { ...cur, translation: { ...cur.translation, chunks: ['', '', '我自己先翻好的結語'] } });
    await drain(env, db, id);
    const tr = (await loadWork(env, MID)).translation;
    assert.deepEqual(tr.chunks, [await fin(0), await fin(1), '我自己先翻好的結語']);
    assert.equal(tr.status, 'done');
    assert.match(w.line[0], /✏ 譯文第 3 段你在處理期間自己改過，已保留你的修改/);
    assert.match(w.line[0], /譯文已經存進這場聚會/);
  });
});

test('整條流程：收尾時語料讀不到 → 原文留着，結束要寫進聚會時再收尾一次；成了就照寫，流程裏那一段也補上收尾好的版本', async () => {
  const { db, env } = setup();
  // 用這個檔案裏別的測試沒讀過的一卷（語料讀到一次就會留在記憶體裏）
  const src = prepTranslateSrc('~ The law of the Spirit of life has freed me. (Rom. 8:2)\n\nThis is the second portion.');
  const raw = '~ 生命之灵的律释放了我。（罗八2）\n\n这是第二部分。';
  const w = { ai: () => raw, corpus: false };
  await withWorld(w, async () => {
    const id = await start(env, { units: [src], meta: { sourceHash: textSig(src), unitSigs: [textSig(src)], maxChars: 9000 } });
    await runPipeline(env, id, deps);   // 翻好了，但語料不通：沒有 fin
    const d0 = JSON.parse(db.prepare('SELECT data FROM pipeline_chunks WHERE pid = ? AND i = 0').get(id).data);
    assert.equal(d0.fin, undefined);
    assert.equal(d0.src, src);
    assert.equal((await view(env, id)).chunks[0].data.src, undefined, '原文不回傳給前台');
    assert.equal((await loadWork(env, MID)).translation, null);
    w.corpus = true;                    // 語料恢復
    await drain(env, db, id);
    const want = await finishTranslationText(src, raw, 'en2zh', { wording: true });
    assert.match(want, /^~ 因爲生命之靈的律，在基督耶穌裏已經釋放了我/);
    assert.deepEqual((await loadWork(env, MID)).translation.chunks, [want]);
    const d1 = JSON.parse(db.prepare('SELECT data FROM pipeline_chunks WHERE pid = ? AND i = 0').get(id).data);
    assert.equal(d1.fin, want);
    assert.equal(d1.src, undefined);
  });
});

test('整條流程：到結束語料都讀不到 → 那一段不寫進聚會（不放經文沒換的半成品），LINE 維持「打開網頁就會自動取回」', async () => {
  const { db, env } = setup();
  const w = { ai: () => '~ 神爱世人，甚至将祂的独生子赐给他们。（约三16）', corpus: false };
  await withWorld(w, async () => {
    await setSetting(env, 'notify:lineToken', await encrypt(env, 'line-token'));
    const src = prepTranslateSrc('~ For God so loved the world. (John 3:16)');
    const id = await start(env, { units: [src], meta: { sourceHash: textSig(src), unitSigs: [textSig(src)], maxChars: 9000 } });
    await drain(env, db, id);
    assert.equal(statusOf(db, id), 'done');
    assert.equal((await loadWork(env, MID)).translation, null);
    assert.equal((await loadWork(env, MID)).rev, 0);
    assert.match(w.line[0], /打開網頁就會自動取回（經文會換成另一語言的恢復本/);
    const ab = await absorbTranslate(env, { id }, specOf(db, id));
    assert.deepEqual({ missed: ab.missed, inMeeting: ab.inMeeting, changed: ab.changed }, { missed: [0], inMeeting: false, changed: false });
  });
});

test('整條流程：金鑰壞了停下來 → 停下來之前翻好的段落已經在聚會裏；LINE 講已經存進聚會', async () => {
  const { db, env } = setup();
  const w = { ai: AI, aiStatus: src => (src === U[2] ? 401 : 0) };
  await withWorld(w, async () => {
    await setSetting(env, 'notify:lineToken', await encrypt(env, 'line-token'));
    const id = await start(env);
    await drain(env, db, id);
    assert.equal(statusOf(db, id), 'error');
    const tr = (await loadWork(env, MID)).translation;
    assert.deepEqual(tr.chunks, [await fin(0), await fin(1)]);
    assert.equal(tr.status, 'partial');
    assert.equal(tr.total, 3);
    assert.match(w.line[0], /⚠ 翻譯處理停止/);
    assert.match(w.line[0], /已翻好的段落都有保留（已經存進這場聚會）/);
  });
});

test('不寫的情形：使用者自己按停止；流程沒帶聚會代號（舊版前台）；沒帶切法；別人的私密聚會', async () => {
  await withWorld({ ai: AI }, async () => {
    // 使用者按停止：按的人就是原來那個瀏覽器，它會自己取回
    const a = setup();
    const id = await start(a.env);
    await runPipeline(a.env, id, deps);
    const res = await handlePipelines(a.env, new Request('https://x/pipelines/' + id, { method: 'DELETE' }), user, '/pipelines/' + id);
    assert.equal(res.status, 200);
    assert.equal(statusOf(a.db, id), 'stopped');
    await runPipeline(a.env, id, deps);
    assert.equal((await loadWork(a.env, MID)).translation, null);
    // 舊版前台：沒帶聚會代號
    const b = setup();
    const id2 = await start(b.env, { meetingId: '' });
    assert.equal(specOf(b.db, id2).meetingId, undefined);
    await drain(b.env, b.db, id2);
    assert.equal((await loadWork(b.env, MID)).translation, null);
    assert.equal(await absorbPipeline(b.env, { id: id2 }, specOf(b.db, id2)), null);
    assert.doesNotMatch(notifyLink(b.env, specOf(b.db, id2)), new RegExp(MID));
    // 沒帶切法（meta）：不知道整份切成幾段，不記
    const c = setup();
    const id3 = await start(c.env, { meta: null });
    assert.equal(specOf(c.db, id3).meetingId, undefined);
    // 別人的私密聚會：不記、不寫
    const d = setup();
    const id4 = await start(d.env, { meetingId: OTHER });
    assert.equal(specOf(d.db, id4).meetingId, undefined);
    await drain(d.env, d.db, id4);
    assert.equal((await loadWork(d.env, OTHER)).translation, null);
    // 聚會在流程跑的時候被刪掉：不寫、不出錯
    const e = setup();
    const id5 = await start(e.env);
    e.db.prepare('DELETE FROM meetings WHERE id = ?').run(MID);
    await drain(e.env, e.db, id5);
    assert.equal(statusOf(e.db, id5), 'done');
    assert.equal((await loadWork(e.env, MID)).rev, 0);
  });
});

test('LINE 文字：有沒有寫進聚會，講法不同；沒寫進去的和以前一字不差', () => {
  const base = { label: '主日信息', n: 3, link: 'https://app.test/#/p/L1/transcript', dir: 'en2zh' };
  assert.equal(translateNotifyText({ ...base, kind: 'complete' }),
    '✅ 翻譯完成：主日信息\n英文 → 中文；共 3 段，每一段都有譯文，已逐段檢查過。\n打開網頁就會自動取回（經文會換成另一語言的恢復本；書報引文請另行核對）：\nhttps://app.test/#/p/L1/transcript');
  assert.equal(translateNotifyText({ ...base, kind: 'complete', inMeeting: true }),
    '✅ 翻譯完成：主日信息\n英文 → 中文；共 3 段，每一段都有譯文，已逐段檢查過。\n譯文已經存進這場聚會，換瀏覽器或裝置登入也看得到（經文已換成另一語言的恢復本；書報引文請另行核對）：\nhttps://app.test/#/p/L1/transcript');
  assert.match(translateNotifyText({ ...base, kind: 'warn', badIdx: [1], inMeeting: true }), /其餘都有譯文。\n譯文已經存進這場聚會，換瀏覽器或裝置登入也看得到：\n/);
  assert.match(translateNotifyText({ ...base, kind: 'warn', badIdx: [1] }), /其餘都有譯文。\n打開網頁就會自動取回：\n/);
  assert.match(translateNotifyText({ ...base, kind: 'stop', error: '金鑰錯誤' }), /已翻好的段落都有保留，處理好後/);
  assert.doesNotMatch(translateNotifyText({ ...base, kind: 'fail', inMeeting: false }), /存進這場聚會/);
});

/* ================= 前台：交辦、取回、兩邊都動過譯文時怎麼合 ================= */

test('交辦內容：有後端的聚會代號才帶；app.js 交辦時帶的是「這台會同步文字的那一場」', () => {
  const common = { name: 'x', type: 'message', localId: 'L1', dir: 'en2zh', units: ['a'], haveIdx: [], models: { light: 'l', analyze: 'a' } };
  assert.equal(buildRemoteRequest({ ...common, meetingId: MID }).meetingId, MID);
  assert.equal('meetingId' in buildRemoteRequest(common), false);
  const app = readAppSource();
  assert.match(app, /buildRemoteRequest\(\{[^\n]*meetingId: canSyncWork\(p\) \? p\.serverId : ''/);
});

const proj = (o = {}) => ({ id: 'p1', name: '測試', collab: false, serverMine: true, serverId: MID, outline: { text: '', lang: 'zh', withVerses: false }, stages: { para: [U.join('\n\n')] }, merge: { overrides: {} }, ...o });
const server = (o = {}, rev = 1, updatedAt = 1000) => ({ outline: null, stages: { para: [U.join('\n\n')] }, translation: null, merge: null, analysis: null, minutes: '', speakers: {}, corrections: [], quotes: [], ...o, rev, updatedAt });
const localTr = (chunks, o = {}) => ({ dir: 'en2zh', chunks, stale: false, sourceSig: META.sourceHash, sourceHash: META.sourceHash, unitSigs: SIGS, total: 3, maxChars: 9000, status: chunks.filter(x => x && x.trim()).length >= 3 ? 'done' : 'partial', remote: { id: 'pabc', dir: 'en2zh', n: 3, at: 1 }, ...o });
const serverTr = (chunks, o = {}) => sanitizeWork({ translation: { dir: 'en2zh', chunks, total: 3, status: chunks.filter(x => x && x.trim()).length >= 3 ? 'done' : 'partial', sourceHash: META.sourceHash, unitSigs: SIGS, maxChars: 9000, ...o } }).packed.translation;

test('把後端的譯文放進這台：同一份翻譯時，這台正在跟的後端流程與原稿指紋留着；不是同一份就整份換', () => {
  const mine = localTr(['甲', '', '']);
  const got = adoptTranslation(mine, serverTr(['甲', '乙', '丙']));
  assert.deepEqual(got.chunks, ['甲', '乙', '丙']);
  assert.equal(got.status, 'done');
  assert.deepEqual(got.remote, mine.remote);
  assert.equal(got.sourceSig, META.sourceHash);
  // 舊版後端存的（沒有指紋）：同一份翻譯 → 這台的指紋留着
  const old = { dir: 'en2zh', chunks: ['甲', '乙', '丙'], stale: false, status: 'done', total: 3, pasted: false };
  assert.deepEqual(adoptTranslation(mine, old).unitSigs, SIGS);
  assert.equal(adoptTranslation(mine, old).maxChars, 9000);
  // 不是同一份（別台改翻另一個方向）：整份換，這台的流程紀錄不留
  const other = adoptTranslation(mine, { dir: 'zh2en', chunks: ['Hello'], stale: false, status: 'done', total: 1, pasted: false });
  assert.equal(other.remote, undefined);
  assert.equal(other.unitSigs, undefined);
  // 這台原本沒有譯文（別台裝置）：補上判斷「有沒有過時」用的指紋
  assert.equal(adoptTranslation(null, serverTr(['甲', '乙', '丙'])).sourceSig, META.sourceHash);
  assert.equal(adoptTranslation(mine, null), null);
});

test('別台裝置載回後端寫好的譯文：不會被當成「可能過時」；沒翻完的也接得上（知道是哪一份原稿、怎麼切的）', () => {
  const src = [1, 2, 3, 4].map(k => `Paragraph ${k}. ` + 'The apostle prayed for the saints that they would be strengthened into the inner man. '.repeat(4).trim()).join('\n\n');
  const units = splitTranslateUnits(src, 500);   // 故意用一個不是預設值的上限：別台只能靠後端存的 maxChars 才切得出同樣的段
  assert.equal(units.length, 4);
  assert.equal(splitTranslateUnits(src).length, 1, '用預設的上限切，段數對不上');
  const tr = sanitizeWork({ translation: { dir: 'en2zh', chunks: ['第一段的譯文'], total: units.length, status: 'partial', sourceHash: textSig(src), unitSigs: units.map(u => textSig(u)), maxChars: 500 } }).packed.translation;
  const b = proj({ stages: { para: [src] } });
  applyWorkToProject(b, server({ translation: tr }, 3, 3000));
  assert.equal(translationIsStale(b, src), false, '0.30.29 以前載回來的譯文沒有指紋，一律顯示成可能過時');
  assert.equal(translationIsStale(b, src + '（原稿後來改過）'), true);
  assert.equal(isWorkDirty(b), false);
  const info = inspectTranslation(b, src, 'en2zh');
  assert.deepEqual({ mode: info.mode, done: info.done, total: info.total, realign: !!info.realign }, { mode: 'resume', done: 1, total: units.length, realign: false });
  // 0.30.29 以前後端只存譯文本身：同一份資料拿掉那三個欄位，別台就接不上原本的切法
  const old = proj({ stages: { para: [src] } });
  applyWorkToProject(old, server({ translation: { dir: tr.dir, chunks: tr.chunks, stale: false, status: 'partial', total: tr.total, pasted: false } }, 3, 3000));
  assert.equal(translationIsStale(old, src), true);
});

test('兩邊都動過譯文、是同一份翻譯：一段一段合', () => {
  const base = localTr(['甲', '', '']);
  // 這台又取回第 2 段；後端流程結束，把三段都寫進去了
  const m = mergeTranslation(localTr(['甲', '乙', '']), base, serverTr(['甲', '乙', '丙']));
  assert.deepEqual(m.value.chunks, ['甲', '乙', '丙']);
  assert.equal(m.value.status, 'done');
  assert.equal(m.tookRemote, true);
  assert.deepEqual(m.value.remote, base.remote, '這台正在跟的流程留着');
  assert.deepEqual(m.value.unitSigs, SIGS);
  // 這台改了第 1 段的字，後端寫進第 3 段：兩個都在
  const m2 = mergeTranslation(localTr(['甲（我潤過）', '', '']), base, serverTr(['甲', '', '丙']));
  assert.deepEqual(m2.value.chunks, ['甲（我潤過）', '', '丙']);
  assert.equal(m2.value.status, 'partial');
  assert.equal(m2.keptLocal && m2.tookRemote, true);
  // 這台是空的（剛按重新翻譯清掉）、後端有新的：用後端的
  assert.deepEqual(mergeTranslation(localTr(['', '', '']), localTr(['舊甲', '舊乙', '舊丙']), serverTr(['新甲', '舊乙', '舊丙'])).value.chunks, ['新甲', '', '']);
  // 同一段兩邊都改了而且不一樣：合不起來
  assert.equal(mergeTranslation(localTr(['甲（我潤過）', '', '']), base, serverTr(['甲（別台也改了）', '', ''])), null);
  // 不是同一份翻譯：合不起來
  assert.equal(mergeTranslation(localTr(['甲', '', '']), base, { dir: 'zh2en', chunks: ['Hello'], total: 1 }), null);
  assert.equal(mergeTranslation(null, base, serverTr(['甲', '', ''])), null);
});

test('最常見的情形：這台開着取回、後端同時把譯文寫進聚會 → 不跳衝突；合完兩邊一致，這台多的欄位照樣在', () => {
  const src = U.join('\n\n');
  const a = proj({ translation: localTr(['', '', '']) });
  markWorkSynced(a, server({ translation: serverTr(['', '', '']) }, 1, 1000));   // 開始翻譯時這台把空殼同步上去
  // 這台取回了前兩段（還沒上傳）；後端流程結束，三段都寫進去（版本 2）
  writeTranslationUnit(a, 0, '甲', { total: 3 }); writeTranslationUnit(a, 1, '乙', { total: 3 });
  const remote = server({ translation: serverTr(['甲', '乙', '丙']) }, 2, 2000);
  assert.equal(decideWorkSync(a, remote), 'conflict', '照舊的判斷會進到「兩邊都改了」');
  const r = tryMergeRemote(a, remote);
  assert.equal(r.ok, true, JSON.stringify(r.conflicts));
  assert.deepEqual(a.translation.chunks, ['甲', '乙', '丙']);
  assert.equal(a.translation.status, 'done');
  assert.deepEqual(a.translation.remote, { id: 'pabc', dir: 'en2zh', n: 3, at: 1 });
  assert.equal(translationIsStale(a, src), false);
  assert.deepEqual(r.fromRemote, ['translation']);
  // 0.30.29 的作法（整份譯文當一格）在這裏會回報衝突：用同樣的資料驗一次確實是「兩邊都改了而且不一樣」
  const l = packWork(proj({ translation: localTr(['甲', '乙', '']) })), bse = packWork(proj({ translation: localTr(['', '', '']) }));
  const s = packRemoteWork(remote);
  assert.notEqual(JSON.stringify(l.translation), JSON.stringify(s.translation));
  assert.equal(mergeWork3({ local: l, base: bse, remote: s, remoteBase: cellHashes(packRemoteWork(server({ translation: serverTr(['', '', '']) }))) }).ok, true);
});

test('真的衝突照舊請人選：同一段譯文兩邊改得不一樣；或兩邊是不同的兩份翻譯', () => {
  const a = proj({ translation: localTr(['甲', '乙', '丙']) });
  markWorkSynced(a, server({ translation: serverTr(['甲', '乙', '丙']) }, 1, 1000));
  a.translation.chunks[1] = '乙（我在這台潤過）';
  const r = tryMergeRemote(a, server({ translation: serverTr(['甲', '乙（別台也潤過，不一樣）', '丙']) }, 2, 2000));
  assert.equal(r.ok, false);
  assert.deepEqual(r.conflicts, ['translation']);
  assert.equal(a.translation.chunks[1], '乙（我在這台潤過）', '合不起來就不動這台的');
  const b = proj({ translation: localTr(['甲', '乙', '丙']) });
  markWorkSynced(b, server({ translation: serverTr(['甲', '乙', '丙']) }, 1, 1000));
  b.translation.chunks[0] = '甲（改過）';
  const r2 = tryMergeRemote(b, server({ translation: { dir: 'zh2en', chunks: ['Hello'], stale: false, status: 'done', total: 1, pasted: false } }, 2, 2000));
  assert.equal(r2.ok, false);
});

test('亂數演練：原來那台隨機取回／手改、後端隨機寫進幾段、隨機同步——沒問的時候兩邊一致，手改過的字一定還在', () => {
  let seed = 20261130;
  const rnd = n => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
  let asks = 0, merges = 0;
  for (let round = 0; round < 400; round++) {
    const N = 3;
    const pipe = ['後端譯文0', '後端譯文1', '後端譯文2'];       // 流程翻出來的三段（兩邊拿到的是同一批）
    let srv = server({ translation: serverTr(['', '', '']) }, 1, 1000);
    const a = proj({ translation: localTr(['', '', '']) });
    markWorkSynced(a, srv);
    const edited = new Map();   // 這台手改過的段 → 最後的字
    let asked = false;
    for (let step = 0; step < 8 && !asked; step++) {
      const act = rnd(4), i = rnd(N);
      if (act === 0 && !String(a.translation.chunks[i] || '').trim()) writeTranslationUnit(a, i, pipe[i], { total: N });   // 這台取回一段
      else if (act === 1 && String(a.translation.chunks[i] || '').trim()) { a.translation.chunks[i] = `這台手改${round}-${step}`; edited.set(i, a.translation.chunks[i]); }
      else if (act === 2) {   // 後端寫進幾段（只寫空的）
        const ch = srv.translation.chunks.slice(); let wrote = false;
        for (let k = 0; k < N; k++) if (rnd(2) && !String(ch[k] || '').trim()) { ch[k] = pipe[k]; wrote = true; }
        if (wrote) srv = server({ translation: serverTr(ch) }, srv.rev + 1, srv.updatedAt + 1000);
      } else {   // 同步
        const action = decideWorkSync(a, srv);
        if (action === 'pull') applyWorkToProject(a, srv);
        else if (action === 'conflict') { if (!tryMergeRemote(a, srv).ok) { asked = true; break; } }
        if (!asked && isWorkDirty(a)) { srv = server({ translation: sanitizeWork(packWork(a)).packed.translation }, srv.rev + 1, srv.updatedAt + 1000); markWorkSynced(a, srv); }
      }
    }
    // 收尾：再同步一次
    if (!asked) {
      const action = decideWorkSync(a, srv);
      if (action === 'pull') applyWorkToProject(a, srv);
      else if (action === 'conflict' && !tryMergeRemote(a, srv).ok) asked = true;
      if (!asked && isWorkDirty(a)) { srv = server({ translation: sanitizeWork(packWork(a)).packed.translation }, srv.rev + 1, srv.updatedAt + 1000); markWorkSynced(a, srv); }
    }
    const pad = arr => Array.from({ length: N }, (_, k) => (arr || [])[k] || '');
    if (asked) {
      // 會問，一定是真的：這台手改過的某一段，後端也剛寫進了流程的結果（兩邊都有字而且不一樣）。問了就不動這台的
      asks++;
      assert.ok([...edited].some(([i, text]) => pad(srv.translation.chunks)[i] && pad(srv.translation.chunks)[i] !== text), `第 ${round} 輪：沒有真的衝突卻問了`);
      for (const [i, text] of edited) assert.equal(a.translation.chunks[i], text, `第 ${round} 輪：問了也不會動手改的第 ${i + 1} 段`);
      continue;
    }
    merges++;
    assert.deepEqual(pad(a.translation.chunks), pad(srv.translation.chunks), `第 ${round} 輪：同步完兩邊一致`);
    for (const [i, text] of edited) assert.equal(a.translation.chunks[i], text, `第 ${round} 輪：手改的第 ${i + 1} 段還在`);
    assert.deepEqual(a.translation.remote, { id: 'pabc', dir: 'en2zh', n: 3, at: 1 }, '這台正在跟的流程紀錄沒有被洗掉');
    assert.equal(a.translation.sourceSig, META.sourceHash);
  }
  assert.ok(merges > 200 && asks > 5, `合得起來 ${merges} 輪、真的要問 ${asks} 輪`);   // 兩種情形都要演練到
});
