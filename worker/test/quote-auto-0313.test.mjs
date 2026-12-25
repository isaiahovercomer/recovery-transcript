// v0.30.13：逐字稿做完後自動核對宣讀的書報（只用假的網站、假的 Gemini／LINE／D1）
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import '../../js/opencc-global.js';
import {
  QUOTE_AUTO_HIGH, QUOTE_AUTO_LOW, fitScore, judgeQuote, quoteAutoSummary, quoteAutoLine, mergeServerQuotes, buildQuoteChunk, quoteChunkIntact,
  restoreAllAuto, needsAutoQuote, findLoose,
} from '../../js/quote-auto.js';
import { autoCheckAll, autoCheckOne, overlapsAdopted } from '../../js/quote-auto-run.js';
import { bulkDefaultChoice, rankCandidates } from '../../js/quote-sites.js';
import { quoteCounts, quoteEntryLabel } from '../../js/flow-ui.js';
import { handlePipelines, runPipeline } from '../src/pipeline.js';
import { quoteSummaryLine } from '../src/pipeline-notify.js';
import { sanitizeWork } from '../src/work.js';
import { encrypt, setSetting } from '../src/secrets.js';

const ZH = '神的經綸就是神要將祂自己作到人裏面，使人成為神，並使神的子民在生命、性情和榮耀上與神一樣。為著這個目的，神藉着祂的創造，把人造成一個器皿，使人能彀接受神作生命。基督是神的具體化身，祂成為肉體，經過人性生活、釘死、復活。';
const ZH_OTHER = '今天的世界充滿了各種各樣的娛樂和追求，人們忙碌地奔走，為著金錢、地位和名聲而勞苦。然而這一切都不能滿足人心深處的空虛，唯有主耶穌能夠給人真正的平安和喜樂。';
const EN = "The divine economy is God's plan to dispense Himself into His chosen people so that they may become the same as He is in life and nature, but not in the Godhead. Christ became a man in the flesh, passed through human living, crucifixion, and resurrection.";
const EN_OTHER = 'Every morning we should come to the Lord and open ourselves to Him, taking time to pray over His word. The busy world around us offers many pursuits, yet none of them can satisfy the deep hunger of the human heart.';
const cand = (text, extra = {}) => ({ source: 'logos-rhema', sourceName: '屬靈書報', book: '倪柝聲文集', chapter: '第一章', text, lang: 'zh-Hant', ...extra });

test('門檻是常數：高 0.75、低 0.45', () => {
  assert.equal(QUOTE_AUTO_HIGH, 0.75);
  assert.equal(QUOTE_AUTO_LOW, 0.45);
});

test('吻合度：英文不相干的長文章不會得高分（舊算法會得 0.6 以上）；口述只是原文的一部分也不算高', () => {
  assert.equal(fitScore(ZH, ZH).fit, 1);
  assert.ok(fitScore(ZH, ZH_OTHER).fit < 0.2);
  assert.equal(fitScore(EN, EN).fit, 1);
  const enFit = fitScore(EN_OTHER.slice(0, 120), (EN + ' ' + EN + ' ' + EN).slice(0, 700));
  assert.ok(enFit.fit < 0.2, JSON.stringify(enFit));
  const half = fitScore(ZH.slice(0, 60), ZH);
  assert.ok(half.cov > 0.9 && half.rev < 0.6 && half.fit < QUOTE_AUTO_HIGH, JSON.stringify(half));
});

test('判斷：高→採用；中間→灰色（維持口述）；低→維持口述；原文比宣讀長→灰色；太短不採用；沒結果', () => {
  const q = { spoken: ZH, chunk: 0, status: 'todo' };
  assert.equal(judgeQuote(q, [cand(ZH_OTHER), cand(ZH)]).decision, 'adopt', '從所有候選裡挑吻合度最高的');
  assert.equal(judgeQuote(q, [cand(ZH_OTHER)]).decision, 'low');
  const noisy = ZH.split('').map((c, i) => (i % 5 === 2 ? '＊' : c)).join('');   // 約 20% 的字不同
  const mid = judgeQuote({ spoken: noisy }, [cand(ZH)]);
  assert.ok(mid.fit >= QUOTE_AUTO_LOW && mid.fit < QUOTE_AUTO_HIGH, JSON.stringify(mid));
  assert.equal(mid.decision, 'gray');
  const wide = judgeQuote({ spoken: ZH.slice(0, 60) }, [cand(ZH + ZH_OTHER + ZH_OTHER)]);
  assert.equal(wide.decision, 'gray');
  assert.match(wide.reason, /比宣讀的長/);
  assert.equal(judgeQuote({ spoken: '主耶穌愛我們' }, [cand('主耶穌愛我們')]).decision, 'gray', '太短不自動採用');
  assert.equal(judgeQuote(q, []).decision, 'none');
  // 口述在逐字稿裡找不到位置：不採用
  assert.equal(judgeQuote(q, [cand(ZH)], { paraText: '完全不一樣的內容' }).decision, 'gray');
  assert.equal(judgeQuote(q, [cand(ZH)], { paraText: '前面。' + ZH + '後面。' }).decision, 'adopt');
  // 英文
  assert.equal(judgeQuote({ spoken: EN }, [cand(EN, { lang: 'en' })]).decision, 'adopt');
  assert.equal(judgeQuote({ spoken: EN }, [cand(EN_OTHER, { lang: 'en' })]).decision, 'low');
});

test('一鍵查全部的預設選擇：新資料用雙向吻合度，英文不相干的候選即使舊分數 0.67 也預設保留口述；舊資料維持原門檻', () => {
  const unrelated = rankCandidates(EN, [cand(EN_OTHER + EN_OTHER, { lang: 'en' })])[0];
  assert.ok(unrelated.fit < QUOTE_AUTO_LOW);
  assert.equal(bulkDefaultChoice({ spoken: EN, siteCandidates: [{ ...unrelated, score: 0.67 }] }), 'keep');
  const good = rankCandidates(EN, [cand(EN, { lang: 'en' })])[0];
  assert.equal(bulkDefaultChoice({ spoken: EN, siteCandidates: [good] }), 'adopt');
  assert.equal(bulkDefaultChoice({ siteCandidates: [{ text: 'x', score: 0.9 }] }), 'adopt', '沒有 fit 的舊資料：沿用 0.6');
});

test('採用只替換被判定為宣讀的範圍：分段稿不動、其他字一個不少、可以還原；不一致時不替換', () => {
  const para = '前面一段講者自己的話。\n\n' + ZH.slice(0, 40) + '\n' + ZH.slice(40) + '\n\n後面還有講者的話，一個字都不能少。';
  const q = { chunk: 0, spoken: ZH, status: 'todo' };
  const key = findLoose(para, q.spoken);
  assert.ok(key && key.includes('\n'), '分段後多了換行也找得回原片段');
  const j = judgeQuote(q, [cand(ZH)], { paraText: para });
  assert.equal(j.decision, 'adopt');
  // 寫回
  const qs = [q];
  const blockOf = (x, text) => `\n\n> 《書》『${text}』\n\n`;
  return autoCheckOne(q, { search: async () => ({ candidates: [cand(ZH)], sources: [] }), paraOf: () => para, siblings: qs }).then(res => {
    assert.equal(res.decision, 'adopt');
    assert.equal(q.status, 'accepted');
    assert.equal(q.spoken, ZH, '口述原文保留');
    assert.equal(q.auto.decision, 'adopt');
    const built = buildQuoteChunk(para, qs, blockOf);
    assert.ok(built.text.includes('前面一段講者自己的話。') && built.text.includes('後面還有講者的話，一個字都不能少。'));
    assert.equal(quoteChunkIntact(para, built), true);
    // 被竄改（多出或少掉一個字）就檢查不過
    assert.equal(quoteChunkIntact(para, { ...built, text: built.text.replace('前面', '前') }), false);
    assert.equal(quoteChunkIntact(para, { ...built, text: built.text + '多' }), false);
    // 還原
    assert.equal(restoreAllAuto(qs), 1);
    assert.equal(buildQuoteChunk(para, qs, blockOf).text, para.replace(/\n{3,}/g, '\n\n').trim());
    assert.equal(q.spoken, ZH);
  });
});

test('自動核對：手動核對過的不重做；失敗的那處先跳過、不寫 auto；範圍重疊的不重複採用', async () => {
  const para = ZH + '\n\n' + ZH_OTHER;
  const done = { chunk: 0, spoken: ZH, status: 'rejected' };
  const a = { chunk: 0, spoken: ZH_OTHER, status: 'todo' };
  const b = { chunk: 0, spoken: ZH_OTHER.slice(0, 50), status: 'todo' };
  const failing = { chunk: 0, spoken: ZH.slice(10, 80), status: 'todo' };
  const calls = [];
  const search = async q => {
    calls.push(q.spoken.slice(0, 6));
    if (q === failing) throw new Error('HTTP 502');
    return { candidates: [cand(q.spoken)], sources: [] };
  };
  const qs = [done, a, b, failing];
  assert.deepEqual(qs.filter(needsAutoQuote), [a, b, failing]);
  const out = await autoCheckAll(qs, { search, paraOf: () => para, sleep: async () => {}, gapMs: 0 });
  assert.deepEqual(out, { checked: 2, failed: 1 });
  assert.equal(done.status, 'rejected'); assert.ok(!done.auto, '手動核對過的不碰');
  assert.equal(a.status, 'accepted');
  assert.equal(b.status, 'todo', '範圍和 a 重疊：維持口述'); assert.equal(b.auto.decision, 'gray');
  assert.ok(!failing.auto && /502/.test(failing.bulkError), '失敗的不寫 auto，之後還會再試');
  assert.equal(overlapsAdopted(para, b, qs), true);
  // 查的時候使用者剛好手動處理了：不蓋掉
  const c = { chunk: 0, spoken: ZH, status: 'todo' };
  const r = await autoCheckOne(c, { search: async () => { c.status = 'rejected'; return { candidates: [cand(ZH)], sources: [] }; }, paraOf: () => para });
  assert.equal(r.decision, 'skipped'); assert.equal(c.status, 'rejected'); assert.ok(!c.auto);
});

test('結果摘要、卡片上的字、LINE 一行；後端合併時手動核對過的不被覆蓋', () => {
  const qs = [
    { status: 'accepted', auto: { decision: 'adopt', fit: 0.9 }, spoken: 'a' },
    { status: 'accepted', auto: { decision: 'adopt', fit: 0.9 }, spoken: 'b' },
    { status: 'todo', auto: { decision: 'gray', fit: 0.6 }, spoken: 'c' },
    { status: 'todo', auto: { decision: 'low', fit: 0.1 }, spoken: 'd' },
    { status: 'rejected', auto: { decision: 'adopt', fit: 0.9 }, spoken: 'e' },
    { status: 'accepted', spoken: 'f' },
    { status: 'todo', spoken: 'g' },
  ];
  const s = quoteAutoSummary(qs);
  assert.deepEqual(s, { total: 7, autoAdopted: 2, kept: 3, gray: 1, pending: 1, manual: 1, checked: 5 });
  assert.match(quoteAutoLine(qs), /已自動採用 2 處出版原文，3 處維持口述（其中 1 處吻合度中等，可手動採用）；還有 1 處沒核對/);
  assert.equal(quoteAutoLine([{ status: 'todo' }]), '');
  const c = quoteCounts(qs);
  assert.equal(c.autoAdopted, 2); assert.equal(c.autoKept, 2);
  assert.match(quoteEntryLabel(qs), /共 7 處：已自動採用 2 處，2 處維持口述/);
  assert.match(quoteEntryLabel([{ status: 'todo' }]), /\(?（1 處）/);
  assert.match(quoteSummaryLine({ total: 16, checked: 16, autoAdopted: 9, kept: 7, gray: 3, pending: 0 }), /共 16 處：已自動採用出版原文 9 處，7 處維持口述（其中 3 處吻合度中等/);
  assert.equal(quoteSummaryLine({ total: 0 }), '');
  const old = [{ chunk: 0, spoken: 'x', status: 'accepted', useText: '我手動貼的' }, { chunk: 1, spoken: 'y', status: 'todo' }];
  const merged = mergeServerQuotes(old, 0, [{ chunk: 0, spoken: 'x', status: 'todo', auto: { decision: 'low' } }, { chunk: 0, spoken: 'z', status: 'todo' }]);
  assert.equal(merged.find(q => q.spoken === 'x').useText, '我手動貼的');
  assert.equal(merged.find(q => q.spoken === 'z').status, 'todo');
  assert.ok(merged.some(q => q.spoken === 'y'), '別段的不動');
});

test('雲端工作稿保留書報的口述原文、狀態與自動核對結果（新增欄位，舊欄位照舊）', () => {
  const out = sanitizeWork({ stages: { para: ['x'] }, quotes: [{ title: '書', chunk: 2, spoken: ZH, status: 'accepted', useText: '原文', hint: 'h', result: { found: true, title: 'T', where: 'W', text: '很長'.repeat(2000), engine: 'site' }, auto: { decision: 'adopt', fit: 0.9, cov: 0.9, rev: 0.9, reason: 'r', at: 1 }, junk: 'x' }] });
  const q = out.packed.extras.quotes[0];
  assert.equal(q.title, '書'); assert.equal(q.chunk, 2); assert.equal(q.spoken, ZH); assert.equal(q.status, 'accepted'); assert.equal(q.auto.decision, 'adopt');
  assert.equal(q.result.title, 'T'); assert.equal(q.result.text, undefined); assert.equal(q.junk, undefined);
});

/* ---- 後端流程：整篇每一段都有文字後才核對書報，做完才發一次 LINE ---- */
const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const MASTER_KEY = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');
function d1(db) {
  const runWith = (sql, args) => ({
    async first() { return db.prepare(sql).get(...args) || null; },
    async all() { return { results: db.prepare(sql).all(...args) }; },
    async run() { const info = db.prepare(sql).run(...args); return { success: true, meta: { changes: info.changes || 0 } }; },
  });
  return { prepare(sql) { return { ...runWith(sql, []), bind: (...args) => runWith(sql, args) }; }, async batch(stmts) { const out = []; for (const s of stmts) out.push(await s.run()); return out; } };
}
const sse = obj => new Response('data: ' + JSON.stringify(obj) + '\n\n', { status: 200 });
const reply = text => sse({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } });
const RAW = ZH + '講者自己的話，一個字都不能少。';
function fakeFetch(log) {
  return async (url, init = {}) => {
    url = String(url);
    if (url.includes('api.line.me')) { log.line.push(JSON.parse(init.body)); return new Response('{}', { status: 200 }); }
    if (url.includes('streamGenerateContent')) {
      const b = JSON.parse(init.body);
      const sys = (b.systemInstruction && b.systemInstruction.parts[0].text) || '';
      const user = b.contents[0].parts[0].text;
      if (sys.includes('"starts"')) return reply('{"starts":[]}');
      if (sys.includes('"edits"')) return reply('{"edits":[]}');
      if (sys.includes('"verses"')) return reply(JSON.stringify({ verses: [], hymns: [], books: [{ title: '倪柝聲文集', spoken: ZH, hint: '' }] }));
      return reply(user);
    }
    return new Response('not found', { status: 404 });
  };
}
const deps = (extra = {}) => ({ getKey: async (env, name) => (name === 'gemini' ? 'test-key' : ''), record: async () => {}, getConfig: async () => ({ cap: 0 }), monthCost: async () => 0, ...extra });
async function runAll(env, id, d) {
  const steps = [];
  for (let k = 0; k < 80; k++) { const r = await runPipeline(env, id, d); steps.push(r); if (!r.retryIn) return steps; }
  throw new Error('流程沒有結束');
}
async function make({ autoQuotes }) {
  const db = new DatabaseSync(':memory:'); db.exec(schema);
  const env = { DB: d1(db), MASTER_KEY, JOBS: { idFromName: n => n, get: () => ({ fetch: async () => new Response('ok') }) } };
  await setSetting(env, 'notify:lineToken', await encrypt(env, 'line-token'));
  db.prepare("INSERT INTO identities (provider, sub, user_id, created_at) VALUES ('line', 'U123', 'u1', 0)").run();
  const user = { id: 'u1', role: 'user' };
  const chunk = i => ({ i, start: i * 600, dur: 600, overlap: 0, rawFlag: '', raw: RAW });
  const res = await handlePipelines(env, new Request('https://x/pipelines', { method: 'POST', body: JSON.stringify({
    label: '感恩節', name: '感恩節', type: 'message', localId: 'L1', cfg: { models: { light: 'gemini-light', analyze: 'gemini-pro' }, wording: false, glossary: [], ...(autoQuotes ? { autoQuotes: true } : {}) },
    chunks: [chunk(0), chunk(1)] }) }), user, '/pipelines');
  assert.equal(res.status, 200);
  const { id } = await res.json();
  return { db, env, id, user };
}
const view = async ({ env, id, user }) => (await handlePipelines(env, new Request('https://x/pipelines/' + id), user, '/pipelines/' + id)).json();

test('後端：勾了自動核對 → 每段都有文字後一處一處核對、寫回各段；做完才收尾並只發一封 LINE（附核對結果）', async () => {
  const f = await make({ autoQuotes: true });
  const log = { line: [] };
  const orig = globalThis.fetch; globalThis.fetch = fakeFetch(log);
  try {
    let searches = 0;
    const d = deps({ quoteSearch: async req => { searches++; assert.ok(req.queries.length); return { candidates: [cand(ZH)], sources: [] }; } });
    // 先讓各段走到 done（核對書報前）
    let sawRunningWithQuotes = false;
    for (let k = 0; k < 80; k++) {
      const r = await runPipeline(f.env, f.id, d);
      const rows = f.db.prepare('SELECT stage FROM pipeline_chunks WHERE pid = ?').all(f.id);
      const pl = f.db.prepare('SELECT status, notify FROM pipelines WHERE id = ?').get(f.id);
      if (rows.every(x => x.stage === 'done') && pl.status === 'running') { sawRunningWithQuotes = true; assert.equal(pl.notify, null, '核對書報時還沒發通知'); assert.equal(log.line.length, 0); }
      if (!r.retryIn) break;
    }
    assert.ok(sawRunningWithQuotes, '各段都做完後，流程仍在 running，接著核對書報');
    assert.equal(searches, 2, '兩段各一處書報，各查一次');
    const v = await view(f);
    assert.equal(v.status, 'done');
    for (const c of v.chunks) {
      assert.equal(c.data.quotes.length, 1);
      assert.equal(c.data.quotes[0].status, 'accepted');
      assert.equal(c.data.quotes[0].auto.decision, 'adopt');
      assert.equal(c.data.quotes[0].spoken, ZH, '口述原文保留');
      assert.equal(c.data.para.replace(/[\uE010\uE011「」]|（倪柝聲文集）/g, '').replace(/\s+/g, ''), RAW.replace(/\s+/g, ''), '分段稿一字不少（0.48.4 起書報引文加「」與（出處））');
    }
    assert.equal(v.quoteAuto.autoAdopted, 2);
    assert.equal(log.line.length, 1, '只有一封 LINE');
    const text = log.line[0].messages[0].text;
    assert.match(text, /✅ 逐字稿完成：感恩節/);
    assert.match(text, /宣讀的書報共 2 處：已自動採用出版原文 2 處，0 處維持口述/);
    assert.equal(v.notify.quote.autoAdopted, 2);
  } finally { globalThis.fetch = orig; }
});

test('後端：沒勾自動核對 → 照舊（不查書報、書報維持待核對、完成就發 LINE）', async () => {
  const f = await make({ autoQuotes: false });
  const log = { line: [] };
  const orig = globalThis.fetch; globalThis.fetch = fakeFetch(log);
  try {
    let searches = 0;
    await runAll(f.env, f.id, deps({ quoteSearch: async () => { searches++; return { candidates: [], sources: [] }; } }));
    assert.equal(searches, 0);
    const v = await view(f);
    assert.equal(v.status, 'done');
    assert.equal(v.chunks[0].data.quotes[0].status, 'todo');
    assert.equal(log.line.length, 1);
    assert.doesNotMatch(log.line[0].messages[0].text, /書報/);
    assert.equal(v.quoteAuto, undefined);
  } finally { globalThis.fetch = orig; }
});

test('後端：核對書報失敗（網站連不上）也不卡住流程：試兩次後標記、照樣完成並只發一封；吻合度低的維持口述', async () => {
  const f = await make({ autoQuotes: true });
  const log = { line: [] };
  const orig = globalThis.fetch; globalThis.fetch = fakeFetch(log);
  try {
    let n = 0;
    await runAll(f.env, f.id, deps({ quoteSearch: async () => { n++; if (n <= 2) throw new Error('HTTP 502'); return { candidates: [cand(ZH_OTHER)], sources: [] }; } }));
    const v = await view(f);
    assert.equal(v.status, 'done');
    const [a, b] = v.chunks.map(c => c.data.quotes[0]);
    assert.equal(a.auto.decision, 'error'); assert.equal(a.status, 'todo');
    assert.equal(b.auto.decision, 'low'); assert.equal(b.status, 'todo');
    assert.equal(log.line.length, 1);
    assert.match(log.line[0].messages[0].text, /2 處維持口述/);
  } finally { globalThis.fetch = orig; }
});
