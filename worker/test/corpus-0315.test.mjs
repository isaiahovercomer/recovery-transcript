// v0.30.15：恢復本經文／詩歌語料的來源與備援（原本這條網路路徑完全沒有測試，所以原址搬家變 404 時沒人發現）、
// 校正步驟在語料連不上時不再悄悄略過、後端文字整理同時做幾段、完成通知的連結。全部用假的網路與資料庫。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import '../../js/opencc-global.js';
import { CORPUS_BASES, corpusJson, corpusStatus, getVerses, findHymn } from '../../js/text.js';
import { coreCorrect } from '../../js/stages-core.js';
import { handlePipelines, runPipeline, textParallel, notifyLink, TEXT_PARALLEL } from '../src/pipeline.js';

const NEW = 'https://hymn-translation.pages.dev/data/';
const OLD = 'https://cdn.jsdelivr.net/gh/isaiahovercomer/hymn-translation@main/data/';
const john = { b: 'John', c: { 3: [[16, 'For God so loved the world', '神愛世人，甚至將祂的獨生子賜給他們，叫一切信入祂的，不至滅亡，反得永遠的生命。']] } };
const jsonRes = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
const htmlRes = (status = 404) => new Response('<!doctype html><title>網站已搬到新網址</title>', { status, headers: { 'content-type': 'text/html' } });

/** 換掉全域 fetch；handler(url) 回 Response 或丟錯 */
async function withFetch(handler, fn) {
  const orig = globalThis.fetch; const seen = [];
  globalThis.fetch = async (url, init) => { url = String(url); seen.push(url); return handler(url, init); };
  try { return await fn(seen); } finally { globalThis.fetch = orig; }
}

test('語料來源：第一個是 Cloudflare Pages，jsDelivr（直接讀同一個 GitHub 庫）留作備援', () => {
  assert.equal(CORPUS_BASES[0], NEW);
  assert.ok(CORPUS_BASES.includes(OLD));
});

test('語料：主來源回 404（或轉址頁）就自動換備援，並記住能用的那一個', async () => {
  await withFetch(url => (url.startsWith(NEW) ? htmlRes(404) : url === OLD + 'bible/Jude.json' || url === OLD + 'bible/Phlm.json' ? jsonRes({ b: 'x', c: {} }) : htmlRes(404)), async seen => {
    assert.deepEqual(await corpusJson('bible/Jude.json'), { b: 'x', c: {} });
    assert.deepEqual(seen, [NEW + 'bible/Jude.json', OLD + 'bible/Jude.json']);
    assert.equal(corpusStatus().base, OLD);
    seen.length = 0;
    await corpusJson('bible/Phlm.json');
    assert.deepEqual(seen, [OLD + 'bible/Phlm.json'], '下一次直接問上次成功的來源');
  });
  // 之後主來源恢復、備援掛了：會換回來
  await withFetch(url => (url.startsWith(NEW) ? jsonRes({ ok: 1 }) : htmlRes(404)), async () => {
    assert.deepEqual(await corpusJson('bible/Jude.json'), { ok: 1 });
    assert.equal(corpusStatus().base, NEW);
  });
});

test('語料：回 200 但內容是 HTML（轉址頁）不會被當成經文', async () => {
  await withFetch(url => (url.startsWith(NEW) ? htmlRes(200) : jsonRes({ ok: 2 })), async () => {
    assert.deepEqual(await corpusJson('hymn/h_1.json'), { ok: 2 });
  });
});

test('語料：每個來源都連不上回 null、累計失敗次數；不會把「這卷沒有」記一輩子', async () => {
  const before = corpusStatus().fails;
  await withFetch(() => { throw new TypeError('fetch failed'); }, async () => {
    assert.deepEqual(await getVerses({ osis: 'John', ch: 3, from: 16, to: 16 }), []);
  });
  assert.ok(corpusStatus().fails > before);
  assert.ok(corpusStatus().failed > 0);
  // 網路恢復後同一卷再查一次就有了（舊版一失敗就整個工作階段都查不到）
  await withFetch(url => (url === NEW + 'bible/John.json' ? jsonRes(john) : htmlRes(404)), async () => {
    const vs = await getVerses({ osis: 'John', ch: 3, from: 16, to: 16 });
    assert.equal(vs.length, 1);
    assert.match(vs[0].zh, /神愛世人/);
    assert.equal(corpusStatus().failed, 0);
  });
});

test('詩歌：索引與內文都走同一套來源；索引拿不到下次會再試', async () => {
  await withFetch(() => htmlRes(404), async () => { assert.equal(await findHymn('ch', 1), null); });
  const idx = { fields: ['key', 'en_id', 'zh_id', 'en_title', 'zh_title'], rows: [['h_1', 'h/1', 'ch/1', 'Glory', '但願榮耀歸於聖父']] };
  await withFetch(url => (url === NEW + 'hymns.json' ? jsonRes(idx) : url === NEW + 'hymn/h_1.json' ? jsonRes({ stanzas: [{ zh: ['一'], en: ['a'] }] }) : htmlRes(404)), async () => {
    const hy = await findHymn('ch', 1);
    assert.equal(hy.zhTitle, '但願榮耀歸於聖父');
    assert.equal(hy.stanzas.length, 1);
  });
});

/* ---------- 校正步驟（前台與後端共用） ---------- */
const fakeAI = det => ({
  generate: async () => ({ text: '' }),
  generateJSON: async (parts, opts) => ({ data: String(opts.system).includes('"verses"') ? det : { edits: [] } }),
});
const newProject = text => ({ type: 'message', name: 't', audio: { chunks: [{ i: 0, start: 0, dur: 60 }] }, stages: { raw: [text], clean: [text] }, corrections: [], quotes: [], flags: {} });
const spokenDet = { verses: [{ osis: 'Rev', ch: 22, from: 21, to: 21, spoken: '願主耶穌的恩與眾聖徒同在阿們' }], hymns: [], books: [] };
const cfg = { models: { light: 'l', analyze: 'a' }, wording: true, glossary: [] };
const revBook = { b: 'Rev', c: { 22: [[21, 'The grace of the Lord Jesus be with all the saints. Amen.', '願主耶穌的恩與眾聖徒同在。阿們。']] } };

test('校正：語料連得上時，宣讀的經文換成恢復本原文', async () => {
  await withFetch(url => (url === NEW + 'bible/Rev.json' ? jsonRes(revBook) : htmlRes(404)), async () => {
    const p = newProject('最後我們來念，願主耶穌的恩與眾聖徒同在阿們，這是聖經的最後一節。');
    await coreCorrect(p, 0, { ai: fakeAI(spokenDet), cfg: { ...cfg, verseFill: true }, attempt: 0 });
    assert.match(p.stages.correct[0], /願主耶穌的恩與眾聖徒同在。阿們。/);
    assert.ok(p.corrections[0].edits.some(e => e.type === 'verse'));
    assert.ok(!p.flags.correct0);
    // 0.48.7：預設照講者原話，不補滿整節、不另起一行
    const q = newProject('最後我們來念，願主耶穌的恩與眾聖徒同在阿們，這是聖經的最後一節。');
    await coreCorrect(q, 0, { ai: fakeAI(spokenDet), cfg, attempt: 0 });
    assert.ok(!q.corrections[0].edits.some(e => e.type === 'verse'));
    assert.ok(!/\n/.test(q.stages.correct[0].trim()));
  });
});

test('校正：語料連不上時，後端先丟錯等自動重試；試過兩次仍不通才照做並標示原因（不再悄悄略過）', async () => {
  // 用另一卷書，避免前面測試已經載入過的快取
  const det = { verses: [{ osis: 'Jude', ch: 1, from: 25, to: 25, spoken: '願榮耀尊大權能權柄歸與祂' }], hymns: [], books: [] };
  await withFetch(() => htmlRes(404), async () => {
    const p = newProject('我們念，願榮耀尊大權能權柄歸與祂，阿們。');
    await assert.rejects(() => coreCorrect(p, 0, { ai: fakeAI(det), cfg, attempt: 0 }), /語料暫時連不上/);
    await assert.rejects(() => coreCorrect(p, 0, { ai: fakeAI(det), cfg, attempt: 1 }), /語料暫時連不上/);
    await coreCorrect(p, 0, { ai: fakeAI(det), cfg, attempt: 2 });
    assert.match(p.flags.correct0, /語料連不上/);
    assert.ok(p.stages.correct[0], '仍然有校正稿，逐字稿不會少');
    // 在網頁上手動做（沒有 attempt）：不丟錯，直接標示
    const p2 = newProject('我們念，願榮耀尊大權能權柄歸與祂，阿們。');
    await coreCorrect(p2, 0, { ai: fakeAI(det), cfg });
    assert.match(p2.flags.correct0, /語料連不上/);
  });
});

test('校正：模型說的章節不存在（不是連不上）不算語料故障，不標示也不重試', async () => {
  await withFetch(url => (url === NEW + 'bible/Rev.json' ? jsonRes(revBook) : htmlRes(404)), async () => {
    const p = newProject('這裏其實沒有念經文，只是提到啟示錄。');
    await coreCorrect(p, 0, { ai: fakeAI({ verses: [{ osis: 'Rev', ch: 30, from: 1, to: 1, spoken: '' }], hymns: [], books: [] }), cfg, attempt: 0 });
    assert.ok(!p.flags.correct0);
  });
});

// 「生成綱目附經文」連不上語料時的提示（js/merge.js 的 outlineBlocks 用到瀏覽器專屬模組）改在瀏覽器實測，見 HANDOFF v0.30.15。

test('Service Worker：新來源的語料也會進離線快取，舊來源的規則還在', () => {
  const sw = readFileSync(new URL('../../sw.js', import.meta.url), 'utf8');
  assert.match(sw, /hymn-translation\.pages\.dev/);
  assert.match(sw, /\/hymn-translation\/data\//);
});

/* ---------- 後端：文字整理同時做幾段 ---------- */
test('同時做幾段：預設 3；有段落在等每分鐘上限冷卻時退回 1；可用 TEXT_PARALLEL 調整', () => {
  const t = 1000;
  assert.equal(TEXT_PARALLEL, 3);
  assert.equal(textParallel({}, [{ stage: 'clean', retry_at: 0, error: null }], t), 3);
  assert.equal(textParallel({}, [{ stage: 'clean', retry_at: t + 5000, error: 'Claude 429：rate limit' }], t), 1);
  assert.equal(textParallel({}, [{ stage: 'clean', retry_at: t + 5000, error: '分段核對失敗：文字有變動' }], t), 3, '不是限速的重試不用降速');
  assert.equal(textParallel({}, [{ stage: 'done', retry_at: t + 5000, error: 'Claude 429' }], t), 3, '已做完的段不算');
  assert.equal(textParallel({ TEXT_PARALLEL: '1' }, [], t), 1);
  assert.equal(textParallel({ TEXT_PARALLEL: '99' }, [], t), 6);
});

const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
function d1(db) {
  const runWith = (sql, args) => ({
    async first() { return db.prepare(sql).get(...args) || null; },
    async all() { return { results: db.prepare(sql).all(...args) }; },
    async run() { const info = db.prepare(sql).run(...args); return { success: true, meta: { changes: info.changes || 0 } }; },
  });
  return { prepare(sql) { return { ...runWith(sql, []), bind: (...args) => runWith(sql, args) }; }, async batch(stmts) { const out = []; for (const s of stmts) out.push(await s.run()); return out; } };
}
const deps = { getKey: async (env, name) => (name === 'gemini' ? 'k' : ''), record: async () => {}, getConfig: async () => ({ cap: 0 }), monthCost: async () => 0 };
const sse = text => new Response('data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: {} }) + '\n\n', { status: 200 });

async function runTextPipeline(n, envExtra = {}, ua = '') {
  const db = new DatabaseSync(':memory:'); db.exec(schema);
  const env = { DB: d1(db), JOBS: { idFromName: x => x, get: () => ({ fetch: async () => new Response('ok') }) }, ...envExtra };
  const stat = { now: 0, max: 0, calls: 0 };
  const orig = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    url = String(url);
    if (!url.includes('streamGenerateContent')) return new Response('nf', { status: 404 });
    stat.now++; stat.calls++; stat.max = Math.max(stat.max, stat.now);
    await new Promise(r => setTimeout(r, 5));
    stat.now--;
    const b = JSON.parse(init.body); const sys = (b.systemInstruction && b.systemInstruction.parts[0].text) || '';
    if (sys.includes('"starts"')) return sse('{"starts":[2]}');
    if (sys.includes('"edits"')) return sse('{"edits":[]}');
    if (sys.includes('"verses"')) return sse('{"verses":[],"hymns":[],"books":[]}');
    return sse(b.contents[0].parts[0].text.replace('嗯，', ''));
  };
  try {
    const body = { label: '平行', name: '平行', type: 'message', localId: 'LP', cfg: { models: { light: 'g-l', analyze: 'g-a' }, wording: true, glossary: [] },
      chunks: Array.from({ length: n }, (_, i) => ({ i, start: i * 200, dur: 200, overlap: 0, raw: `嗯，這是第${i + 1}段的第一句。這是第${i + 1}段的第二句。` })) };
    const res = await handlePipelines(env, new Request('https://x/pipelines', { method: 'POST', body: JSON.stringify(body), headers: ua ? { 'user-agent': ua } : {} }), { id: 'u1', role: 'user' }, '/pipelines');
    const { id } = await res.json();
    let steps = 0;
    for (; steps < 200; steps++) { const r = await runPipeline(env, id, deps); if (!r.retryIn) break; }
    const rows = db.prepare('SELECT * FROM pipeline_chunks WHERE pid = ? ORDER BY i').all(id);
    const pl = db.prepare('SELECT * FROM pipelines WHERE id = ?').get(id);
    return { rows, pl, stat, steps };
  } finally { globalThis.fetch = orig; }
}

test('後端一條龍：7 段同時最多做 3 段，每段結果都對、沒有串到別段', async () => {
  const { rows, pl, stat, steps } = await runTextPipeline(7);
  assert.equal(pl.status, 'done');
  assert.equal(stat.max, 3, '同時進行的 AI 呼叫最多 3 個');
  assert.equal(rows.length, 7);
  for (const r of rows) {
    assert.equal(r.stage, 'done');
    const d = JSON.parse(r.data);
    assert.equal(d.clean, `這是第${r.i + 1}段的第一句。這是第${r.i + 1}段的第二句。`);
    assert.equal(d.para.replace(/\s+/g, ''), d.clean);
    assert.equal(d.raw, `嗯，這是第${r.i + 1}段的第一句。這是第${r.i + 1}段的第二句。`);
  }
  assert.equal(stat.calls, 7 * 4, '每段 4 次 AI 呼叫（去贅字、找經文、校正、分段），沒有重做');
  const seq = await runTextPipeline(7, { TEXT_PARALLEL: '1' });
  assert.equal(seq.stat.max, 1);
  assert.ok(steps < seq.steps / 2, `同時做的步數（${steps}）應明顯少於一段一段做（${seq.steps}）`);
  assert.deepEqual(rows.map(r => JSON.parse(r.data).para), seq.rows.map(r => JSON.parse(r.data).para), '結果和一段一段做完全一樣');
});

/* ---------- 完成通知的連結 ---------- */
test('完成通知連結：一般瀏覽器開始的加 openExternalBrowser=1；在 LINE 內建瀏覽器開始的照舊', async () => {
  const env = { APP_URL: 'https://recovery-transcript.pages.dev/' };
  assert.equal(notifyLink(env, { localId: 'L1' }), 'https://recovery-transcript.pages.dev/?openExternalBrowser=1#/p/L1/transcript');
  assert.equal(notifyLink(env, { localId: 'L1', inLine: true }), 'https://recovery-transcript.pages.dev/#/p/L1/transcript');
  assert.equal(notifyLink(env, {}), 'https://recovery-transcript.pages.dev/');
  const safari = await runTextPipeline(1, {}, 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile/15E148 Safari/604.1');
  assert.ok(!JSON.parse(safari.pl.spec).inLine);
  const line = await runTextPipeline(1, {}, 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 Safari Line/15.1.0');
  assert.equal(JSON.parse(line.pl.spec).inLine, true);
});
