import { readAppSource } from './helpers/app-source.mjs';
// 後端翻完一個單位就自己收尾（1.18.0）：經文段換成另一語言的恢復本。語料與各家 AI 都用假的。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import '../../js/opencc-global.js';
import { finishTranslationText, prepTranslateSrc } from '../../js/translate-finish.js';
import { finishOnBackend } from '../src/translate-run.js';
import { buildRemoteRequest, newRemoteDone } from '../../js/translate-remote.js';
import { handlePipelines, runPipeline } from '../src/pipeline.js';
import { encrypt, setSetting } from '../src/secrets.js';
import { CORPUS_BASES, parseRefsEn, formatRefEn } from '../../js/text.js';
import { BOOKS as BOOK_ROWS } from '../../js/books.js';

const BOOKS = {
  John: { c: { 3: [[16, 'For God so loved the world that He gave His only begotten Son.', '神愛世人，甚至將祂的獨生子賜給他們。']] } },
  Eph: { c: { 3: [[16, 'That He would grant you to be strengthened with power through His Spirit into the inner man,', '願祂照着祂榮耀的豐富，藉着祂的靈，用大能使你們得以加強到裏面的人裏，'], [17, 'That Christ may make His home in your hearts through faith,', '使基督藉着信，安家在你們心裏，']] } },
};
/** 假的語料：corpus = true 正常｜false 每個來源都 404。其他網址交給 next。 */
function withWorld({ corpus = true, ai = null }, fn) {
  const real = globalThis.fetch, hits = [];
  globalThis.fetch = async (url, init = {}) => {
    url = String(url);
    const base = CORPUS_BASES.find(b => url.startsWith(b));
    if (base) {
      hits.push(url.slice(base.length));
      const m = /^bible\/(\w+)\.json$/.exec(url.slice(base.length));
      if (!corpus || !m || !BOOKS[m[1]]) return new Response('not found', { status: 404 });
      return new Response(JSON.stringify(BOOKS[m[1]]), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url.includes('api.line.me')) return new Response('{}', { status: 200 });
    if (ai && url.includes('api.openai.com')) { const body = JSON.parse(init.body); return new Response(JSON.stringify({ model: 'gpt-test', choices: [{ message: { content: ai(body.messages[body.messages.length - 1].content) }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }), { status: 200, headers: { 'content-type': 'application/json' } }); }
    return new Response('not found', { status: 404 });
  };
  return fn(hits).finally(() => { globalThis.fetch = real; });
}

const SRC_EN = prepTranslateSrc('The apostle prayed for the saints.\n\n~ That He would grant you to be strengthened. (Eph. 3:16-17)\n\n> The inner man is our regenerated spirit.\n\nThis is the conclusion of the message today.');
const RAW_ZH = '使徒为圣徒祷告。\n\n~ 愿祂叫你们得以加强。（弗三16～17）\n\n> 里面的人就是我们重生的灵。\n\n这是今天信息的结语，祢是我们的主。';

test('收尾（前後端同一支）：英翻中——經文段換成中文恢復本、簡轉繁、「祢」改「你」、書報引文加註記', async () => {
  await withWorld({}, async () => {
    const out = await finishTranslationText(SRC_EN, RAW_ZH, 'en2zh', { wording: true });
    const blocks = out.split('\n\n');
    assert.equal(blocks[0], '使徒爲聖徒禱告。');   // OpenCC 的繁體用「爲」
    assert.equal(blocks[1], '~ 願祂照着祂榮耀的豐富，藉着祂的靈，用大能使你們得以加強到裏面的人裏，使基督藉着信，安家在你們心裏，（弗三16～17）');
    assert.equal(blocks[2], '> 裏面的人就是我們重生的靈。（已出版中文原文待核對）');
    assert.equal(blocks[3], '這是今天信息的結語，你是我們的主。');
  });
});

test('英文出處讀得懂（formatRefEn 的反向）：66 卷都能讀回來；多個出處、省略書名、只有一章的書', () => {
  for (const b of BOOK_ROWS) {
    const r = { osis: b.osis, ch: b.ch === 1 ? 1 : 2, from: 3, to: 5 };
    assert.deepEqual(parseRefsEn(formatRefEn(r)), [r], formatRefEn(r));
  }
  const brief = s => parseRefsEn(s).map(r => `${r.osis} ${r.ch}:${r.from}${r.to !== r.from ? '-' + r.to : ''}`);
  assert.deepEqual(brief('Eph. 3:16-19; 4:4-6'), ['Eph 3:16-19', 'Eph 4:4-6']);
  assert.deepEqual(brief('1 Cor. 12:12, 13'), ['1Cor 12:12', '1Cor 12:13']);
  assert.deepEqual(brief('1 John 4:8; John 3:16'), ['1John 4:8', 'John 3:16']);
  assert.deepEqual(brief('Jude 24'), ['Jude 1:24']);
  assert.deepEqual(brief('S. S. 2:1'), ['Song 2:1']);
  assert.deepEqual(brief('Rom 8:2'), ['Rom 8:2'], '少了句點也認');
  assert.deepEqual(brief('John 3'), [], '只有章沒有節不算');
  assert.deepEqual(brief('no reference here 12'), []);
  assert.deepEqual(parseRefsEn(null), []);
});

test('收尾：中翻英——經文段換成英文恢復本並附英文出處', async () => {
  await withWorld({}, async () => {
    const src = prepTranslateSrc('神愛世人。\n\n~ 神愛世人，甚至將祂的獨生子賜給他們。（約三16）');
    const out = await finishTranslationText(src, 'God loves the world.\n\n~ For God loved the world so much. (John 3:16)', 'zh2en');
    assert.equal(out, 'God loves the world.\n\n~ For God so loved the world that He gave His only begotten Son. (John 3:16)');
  });
});

test('後端收尾：語料讀得到才給結果；語料讀不到（或譯文是空的）回空字串，交回前台處理', async () => {
  await withWorld({}, async () => {
    const fin = await finishOnBackend(SRC_EN, RAW_ZH, 'en2zh');
    assert.match(fin, /~ 願祂照着祂榮耀的豐富/);
  });
  await withWorld({ corpus: false }, async hits => {
    // 換一卷還沒快取的書：兩個來源都 404
    const src = prepTranslateSrc('~ 起初神創造諸天與地。（創一1）');
    assert.equal(await finishOnBackend(src, '~ In the beginning God created the heavens and the earth. (Gen. 1:1)', 'zh2en'), '', '語料讀不到：不存半成品');
    assert.ok(hits.some(h => h === 'bible/Gen.json'));
    assert.equal(await finishOnBackend('x', '   ', 'zh2en'), '');
  });
  // 沒有經文段的單位：不必讀語料，照樣收尾
  await withWorld({ corpus: false }, async hits => {
    assert.equal(await finishOnBackend('Hello saints.', '圣徒们平安。', 'en2zh'), '聖徒們平安。');
    assert.equal(hits.length, 0);
  });
});

/* ---------- 整條後端流程 ---------- */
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
async function make(units, extra = {}) {
  const db = new DatabaseSync(':memory:'); db.exec(schema);
  const env = { DB: d1(db), MASTER_KEY, JOBS: { idFromName: n => n, get: () => ({ fetch: async () => new Response('ok') }) } };
  await setSetting(env, 'notify:lineToken', await encrypt(env, 'line-token'));
  const user = { id: 'u1', role: 'user' };
  const deps = { getKey: async (e, name) => ({ openai: 'k' })[name] || '', record: async () => {}, getConfig: async () => ({ cap: 0, textOrder: 'openai', openaiTextModel: 'gpt-test' }), monthCost: async () => 0 };
  const req = buildRemoteRequest({ name: '翻譯', type: 'message', localId: 'L1', dir: 'en2zh', units, haveIdx: [], models: { light: 'gemini-light', analyze: 'gemini-pro' }, meta: { sourceHash: 'abc', unitSigs: units.map((_, i) => 's' + i) }, ...extra });
  const res = await handlePipelines(env, new Request('https://x/pipelines', { method: 'POST', body: JSON.stringify(req) }), user, '/pipelines');
  assert.equal(res.status, 200, await res.clone().text());
  const { id } = await res.json();
  const run = async () => { for (let k = 0; k < 50; k++) { await runPipeline(env, id, deps); db.prepare('UPDATE pipeline_chunks SET retry_at = 0 WHERE pid = ?').run(id); if (db.prepare('SELECT status FROM pipelines WHERE id = ?').get(id).status !== 'running') return; } throw new Error('流程沒有結束'); };
  const view = async () => (await handlePipelines(env, new Request('https://x/pipelines/' + id), user, '/pipelines/' + id)).json();
  return { db, id, run, view, req };
}
// 假的模型：照固定對照回譯文（故意回簡體、經文段亂翻）
const AI = text => ({ [SRC_EN]: RAW_ZH })[text] || '这一段的翻译内容在这里，长度足够通过检查。';

test('整條流程：後端翻完就把收尾好的譯文（fin）存起來，前台取回時直接拿到換好經文的版本；原始譯文（out）照舊保留', async () => {
  await withWorld({ ai: AI }, async () => {
    const f = await make([SRC_EN]);
    await f.run();
    const v = await f.view();
    assert.equal(v.status, 'done');
    const c = v.chunks[0];
    assert.equal(c.data.out, RAW_ZH);
    assert.match(c.data.fin, /~ 願祂照着祂榮耀的豐富，藉着祂的靈/);
    assert.match(c.data.fin, /使徒爲聖徒禱告。/);
    assert.deepEqual(newRemoteDone(v, []), [{ i: 0, out: RAW_ZH, fin: c.data.fin }]);
    assert.equal(c.data.fin, await finishTranslationText(SRC_EN, RAW_ZH, 'en2zh'), '和前台自己收尾的結果一字不差');
  });
});

test('整條流程：收尾時語料讀不到 → 不存 fin，前台照舊自己收尾（不會拿到經文沒換的半成品）', async () => {
  await withWorld({ ai: () => '~ 历代志下的经文翻译在这里，长度足够通过检查。（代下一1）', corpus: false }, async () => {
    const f = await make([prepTranslateSrc('~ And Solomon the son of David strengthened himself over his kingdom, and Jehovah was with him. (2 Chron. 1:1)')]);
    await f.run();
    const v = await f.view();
    assert.equal(v.status, 'done');
    assert.equal(v.chunks[0].data.fin, undefined);
    assert.ok(v.chunks[0].data.out);
    assert.deepEqual(Object.keys(newRemoteDone(v, [])[0]), ['i', 'out']);
  });
});

test('交辦內容：關掉「職事用字」才帶 wording:false，後端記在流程裏；預設不帶', async () => {
  assert.equal('wording' in buildRemoteRequest({ dir: 'en2zh', units: ['a'], models: { light: 'l', analyze: 'a' } }).translate, false);
  assert.equal(buildRemoteRequest({ dir: 'en2zh', units: ['a'], models: { light: 'l', analyze: 'a' }, wording: false }).translate.wording, false);
  await withWorld({ ai: AI }, async () => {
    const f = await make(['Hello saints, this is a long enough sentence for the check.'], { wording: false });
    assert.equal(JSON.parse(f.db.prepare('SELECT spec FROM pipelines WHERE id = ?').get(f.id).spec).translate.wording, false);
    const g = await make(['Hello saints, this is a long enough sentence for the check.']);
    assert.equal('wording' in JSON.parse(g.db.prepare('SELECT spec FROM pipelines WHERE id = ?').get(g.id).spec).translate, false);
  });
});

test('前台：後端有 fin 就直接用，沒有才自己收尾；audio.js 的 finishTranslation 用的是共用的那一支', () => {
  const app = readAppSource();
  assert.match(app, /const text = c\.fin \? plainSecondPersonYou\(c\.fin\) : await finishRemoteUnit\(units\[c\.i\], c\.out, dir\.value\);/);
  assert.match(app, /wording: s0\.wording !== false/);
  const audio = readFileSync(new URL('../../js/audio.js', import.meta.url), 'utf8');
  assert.match(audio, /return finishTranslationText\(src, rawText, dir, \{ wording: settings\.get\(\)\.wording \}\);/);
  assert.doesNotMatch(audio, /已出版中文原文待核對/, '收尾的本體只留在 translate-finish.js 一處');
});
