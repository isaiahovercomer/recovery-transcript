// 後端自動處理流程：辨識 → 去贅字 → 校正 → 分段 → LINE 通知（Gemini、LINE 都用假的）
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { handlePipelines, runPipeline } from '../src/pipeline.js';
import { encrypt, setSetting } from '../src/secrets.js';

const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const MASTER_KEY = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');

function d1(db) {
  const runWith = (sql, args) => ({
    async first() { return db.prepare(sql).get(...args) || null; },
    async all() { return { results: db.prepare(sql).all(...args) }; },
    async run() { const info = db.prepare(sql).run(...args); return { success: true, meta: { changes: info.changes || 0 } }; },
  });
  return {
    prepare(sql) { return { ...runWith(sql, []), bind: (...args) => runWith(sql, args) }; },
    async batch(stmts) { const out = []; for (const s of stmts) out.push(await s.run()); return out; },
  };
}
function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  const kicks = [];
  const env = {
    DB: d1(db), MASTER_KEY,
    JOBS: { idFromName: n => n, get: id => ({ fetch: async () => { kicks.push(id); return new Response('ok'); } }) },
  };
  return { db, env, kicks };
}
const deps = {
  getKey: async (env, name) => (name === 'gemini' ? 'test-key' : ''),
  record: async () => {},
  getConfig: async () => ({ cap: 0 }),
  monthCost: async () => 0,
};
const sse = obj => new Response('data: ' + JSON.stringify(obj) + '\n\n', { status: 200 });
const reply = text => sse({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } });

function fakeFetch(log) {
  return async (url, init = {}) => {
    url = String(url);
    if (url.includes('api.line.me')) { log.line.push(JSON.parse(init.body)); return new Response('{}', { status: 200 }); }
    if (url.includes('streamGenerateContent')) {
      const b = JSON.parse(init.body);
      const sys = (b.systemInstruction && b.systemInstruction.parts[0].text) || '';
      const user = b.contents[0].parts[0].text;
      log.gemini.push(sys.slice(0, 20));
      if (sys.includes('"starts"')) return reply('{"starts":[2]}');
      if (sys.includes('"edits"')) return reply(JSON.stringify({ edits: [{ from: '主耶穌', to: '主耶穌基督', why: '測試' }] }));
      if (sys.includes('"verses"')) return reply('{"verses":[],"hymns":[],"books":[]}');
      return reply(user.replace('嗯，', '')); // 去贅字
    }
    return new Response('not found', { status: 404 });
  };
}
async function drain(env, id, { completeJobs } = {}) {
  for (let k = 0; k < 60; k++) {
    if (completeJobs) completeJobs();
    const r = await runPipeline(env, id, deps);
    if (!r.retryIn) return k;
  }
  throw new Error('流程沒有結束');
}

test('後端自動處理：兩段錄音一路做到分段，並用 LINE 通知', async () => {
  const { db, env } = setup();
  const log = { gemini: [], line: [] };
  const orig = globalThis.fetch; globalThis.fetch = fakeFetch(log);
  try {
    await setSetting(env, 'notify:lineToken', await encrypt(env, 'line-token'));
    db.prepare("INSERT INTO identities (provider, sub, user_id, created_at) VALUES ('line', 'U123', 'u1', 0)").run();
    const user = { id: 'u1', role: 'user' };
    const body = {
      label: '主日信息', name: '主日信息', type: 'message', localId: 'L1',
      cfg: { models: { light: 'gemini-light', analyze: 'gemini-pro' }, wording: true, glossary: ['神聖的經綸'] },
      chunks: [
        { i: 0, start: 0, dur: 600, overlap: 0, tx: { kind: 'transcribe', model: 'gemini-tx', body: { input: [] } }, llm: { kind: 'generate', model: 'gemini-pro', body: { contents: [] } } },
        { i: 1, start: 600, dur: 600, overlap: 0, tx: { kind: 'transcribe', model: 'gemini-tx', body: { input: [] } }, llm: { kind: 'generate', model: 'gemini-pro', body: { contents: [] } } },
      ],
    };
    const res = await handlePipelines(env, new Request('https://x/pipelines', { method: 'POST', body: JSON.stringify(body) }), user, '/pipelines');
    assert.equal(res.status, 200);
    const { id } = await res.json();

    // 第一次：交辦兩段辨識工作
    await runPipeline(env, id, deps);
    const jobs = db.prepare('SELECT id, kind FROM jobs ORDER BY created_at').all();
    assert.equal(jobs.length, 2);
    // 第 1 段專用辨識成功（簡體，要轉繁）；第 2 段專用辨識失敗 → 自動改用聽寫
    db.prepare("UPDATE jobs SET status = 'done', result = ? WHERE id = ?").run(JSON.stringify({ text: '嗯，主耶稣是神圣的经纶。这是第一句。这是第二句。' }), jobs[0].id);
    db.prepare("UPDATE jobs SET status = 'error', error = 'The input token count exceeds the maximum number of tokens allowed' WHERE id = ?").run(jobs[1].id);
    await runPipeline(env, id, deps);
    const llm = db.prepare("SELECT id FROM jobs WHERE kind = 'generate'").get();
    assert.ok(llm, '第 2 段應該改用聽寫');
    db.prepare("UPDATE jobs SET status = 'done', result = ? WHERE id = ?").run('第二段的內容。主耶穌愛我們。', llm.id);

    await drain(env, id);
    const view = await (await handlePipelines(env, new Request('https://x/pipelines/' + id), user, '/pipelines/' + id)).json();
    assert.equal(view.status, 'done');
    assert.deepEqual(view.chunks.map(c => c.stage), ['done', 'done']);
    const d0 = view.chunks[0].data;
    assert.match(d0.raw, /神聖的經綸/, '簡體要轉成繁體');
    assert.ok(!d0.clean.includes('嗯，'), '去贅字');
    assert.match(d0.correct, /主耶穌基督/, '校正');
    assert.equal(d0.para.replace(/\s+/g, ''), d0.correct.replace(/\s+/g, ''), '分段不改字');
    assert.match(view.chunks[1].data.flags.raw1, /錄音太長/);
    assert.equal(log.line.length, 1);
    assert.equal(log.line[0].to, 'U123');
    assert.match(log.line[0].messages[0].text, /逐字稿完成：主日信息/);
    assert.match(log.line[0].messages[0].text, /#\/p\/L1\/transcript/);
    assert.equal(view.notify.ok, true);

    // 停止／刪除
    const del = await handlePipelines(env, new Request('https://x/pipelines/' + id, { method: 'DELETE' }), user, '/pipelines/' + id);
    assert.equal(del.status, 200);
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM pipelines').get().c, 0);
  } finally { globalThis.fetch = orig; }
});

test('後端自動處理：別人看不到、沒有 LINE 也會完成並記下原因、已有逐字辨識的段落直接接著做', async () => {
  const { db, env } = setup();
  const log = { gemini: [], line: [] };
  const orig = globalThis.fetch; globalThis.fetch = fakeFetch(log);
  try {
    const user = { id: 'u2', role: 'user' };
    const body = {
      label: '交通', type: 'meeting', cfg: { models: { light: 'a1', analyze: 'a2' } },
      chunks: [{ i: 0, start: 0, dur: 300, raw: '@spk_1：弟兄們好。今天交通。' }],
    };
    const { id } = await (await handlePipelines(env, new Request('https://x/pipelines', { method: 'POST', body: JSON.stringify(body) }), user, '/pipelines')).json();
    const other = await handlePipelines(env, new Request('https://x/pipelines/' + id), { id: 'someone', role: 'user' }, '/pipelines/' + id);
    assert.equal(other.status, 404);
    await drain(env, id);
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM jobs').get()?.c ?? 0, 0, '已有逐字辨識就不用再辨識');
    const view = await (await handlePipelines(env, new Request('https://x/pipelines/' + id), user, '/pipelines/' + id)).json();
    assert.equal(view.status, 'done', JSON.stringify(view));
    assert.equal(view.notify.ok, false);
    assert.match(view.notify.error, /LINE/);
  } finally { globalThis.fetch = orig; }
});

test('後端自動處理：缺少內容、模型名稱不正確會被擋下', async () => {
  const { env } = setup();
  const user = { id: 'u3', role: 'user' };
  const post = b => handlePipelines(env, new Request('https://x/pipelines', { method: 'POST', body: JSON.stringify(b) }), user, '/pipelines');
  assert.equal((await post({ chunks: [] })).status, 400);
  assert.equal((await post({ cfg: { models: { light: 'bad model!', analyze: 'x1' } }, chunks: [{ i: 0, raw: 'a' }] })).status, 400);
  assert.equal((await post({ cfg: { models: { light: 'a1', analyze: 'a2' } }, chunks: [{ i: 0 }] })).status, 400);
});

test('後端自動處理：Claude 額度不足時自動改用 Gemini，並在 LINE 通知裏說明', async () => {
  const { db, env } = setup();
  const log = { gemini: [], line: [], claude: 0 };
  const base = fakeFetch(log);
  const orig = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('api.openai.com')) { log.openai = (log.openai || 0) + 1; return new Response(JSON.stringify({ error: { message: 'Rate limit reached', type: 'rate_limit_error' } }), { status: 429 }); }
    if (String(url).includes('api.deepseek.com')) { log.deepseek = (log.deepseek || 0) + 1; return new Response(JSON.stringify({ error: { message: 'Insufficient Balance' } }), { status: 402 }); }
    if (String(url).includes('api.anthropic.com')) { log.claude++; return new Response(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' } }), { status: 400 }); }
    return base(url, init);
  };
  try {
    await setSetting(env, 'notify:lineToken', await encrypt(env, 'line-token'));
    db.prepare("INSERT INTO identities (provider, sub, user_id, created_at) VALUES ('line', 'U9', 'u9', 0)").run();
    const user = { id: 'u9', role: 'user' };
    const allKeys = { ...deps, getKey: async () => 'k', getConfig: async () => ({ cap: 0, textOrder: 'claude,gemini,groq', claudeModel: 'claude-x' }) };
    const body = { label: '測試', type: 'message', cfg: { models: { light: 'a1', analyze: 'a2' } }, chunks: [{ i: 0, start: 0, dur: 300, raw: '嗯，主耶穌愛我們。這是第二句。' }] };
    const { id } = await (await handlePipelines(env, new Request('https://x/pipelines', { method: 'POST', body: JSON.stringify(body) }), user, '/pipelines')).json();
    for (let k = 0; k < 30; k++) { const r = await runPipeline(env, id, allKeys); if (!r.retryIn) break; }
    const view = await (await handlePipelines(env, new Request('https://x/pipelines/' + id), user, '/pipelines/' + id)).json();
    assert.equal(view.status, 'done');
    assert.ok(log.claude >= 1, '先試 Claude');
    assert.ok(log.gemini.length >= 3, '再改用 Gemini 做完');
    assert.deepEqual(view.chunks[0].data.aiNote, ['claude', 'openai', 'deepseek'], '舊預設順序自動升級：Claude → OpenAI（太忙）→ DeepSeek（餘額不足）→ Gemini');
    assert.match(log.line[0].messages[0].text, /Claude、OpenAI、DeepSeek 額度不足，已自動改用下一家/);
  } finally { globalThis.fetch = orig; }
});

test('後端文字工作：Claude 失敗後先用 OpenAI（chat completions），不必用到 Gemini', async () => {
  const { db, env } = setup();
  const log = { gemini: [], line: [], claude: 0, openai: [] };
  const base = fakeFetch(log);
  const orig = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('api.anthropic.com')) { log.claude++; return new Response(JSON.stringify({ error: { message: 'overloaded' } }), { status: 529 }); }
    if (String(url).includes('api.openai.com/v1/chat/completions')) {
      const b = JSON.parse(init.body);
      assert.ok(b.max_completion_tokens && !('temperature' in b), '新一代模型參數');
      const sys = b.messages[0].role === 'system' ? b.messages[0].content : ''; const user = b.messages.at(-1).content;
      log.openai.push(b.model);
      const out = sys.includes('"starts"') ? '{"starts":[2]}' : sys.includes('"edits"') ? JSON.stringify({ edits: [] }) : sys.includes('"verses"') ? '{"verses":[],"hymns":[],"books":[]}' : user.replace('嗯，', '');
      return new Response(JSON.stringify({ model: b.model, choices: [{ message: { content: out }, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 5 } }), { status: 200 });
    }
    return base(url, init);
  };
  try {
    const user = { id: 'u9', role: 'user' };
    const allKeys = { ...deps, getKey: async () => 'k', getConfig: async () => ({ cap: 0, textOrder: 'claude,openai,gemini,groq', openaiTextModel: 'gpt-6.2-sol' }) };
    const body = { label: '測試', type: 'message', cfg: { models: { light: 'a1', analyze: 'a2' } }, chunks: [{ i: 0, start: 0, dur: 300, raw: '嗯，主耶穌愛我們。這是第二句。' }] };
    const { id } = await (await handlePipelines(env, new Request('https://x/pipelines', { method: 'POST', body: JSON.stringify(body) }), user, '/pipelines')).json();
    for (let k = 0; k < 30; k++) { const r = await runPipeline(env, id, allKeys); if (!r.retryIn) break; }
    const view = await (await handlePipelines(env, new Request('https://x/pipelines/' + id), user, '/pipelines/' + id)).json();
    assert.equal(view.status, 'done');
    assert.ok(log.claude >= 1 && log.openai.length >= 3 && log.openai.every(m => m === 'gpt-6.2-sol'));
    assert.equal(log.gemini.length, 0, 'OpenAI 做得了就不用 Gemini');
  } finally { globalThis.fetch = orig; }
});

test('1.28.1 後端文字工作：claude-sonnet-5-5 不送 temperature；萬一還是被以 temperature 拒絕，拿掉再送一次就做完', async () => {
  const { env } = setup();
  const log = { gemini: [], line: [], claude: [] };
  const base = fakeFetch(log);
  const orig = globalThis.fetch;
  let rejectOnce = false;
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('api.anthropic.com')) {
      const b = JSON.parse(init.body); log.claude.push(b);
      if (rejectOnce && 'temperature' in b) return new Response(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: '`temperature` is deprecated for this model.' } }), { status: 400 });
      return new Response(JSON.stringify({ model: b.model, content: [{ type: 'text', text: b.system && /JSON/.test(b.messages[0].content) ? '{"paragraphs":["主耶穌愛我們。"]}' : '主耶穌愛我們。' }], usage: { input_tokens: 1, output_tokens: 1 }, stop_reason: 'end_turn' }), { status: 200 });
    }
    return base(url, init);
  };
  try {
    const user = { id: 'u9', role: 'user' };
    for (const [model, reject] of [['claude-sonnet-5-5', false], ['claude-sonnet-4-5', true]]) {
      log.claude.length = 0; rejectOnce = reject;
      const keys = { ...deps, getKey: async (e, n) => n === 'anthropic' ? 'k' : n === 'gemini' ? 'g' : '', getConfig: async () => ({ cap: 0, textOrder: 'claude', claudeModel: model }) };
      const body = { label: '測試', type: 'message', cfg: { models: { light: 'a1', analyze: 'a2' } }, chunks: [{ i: 0, start: 0, dur: 300, raw: '嗯，主耶穌愛我們。' }] };
      const { id } = await (await handlePipelines(env, new Request('https://x/pipelines', { method: 'POST', body: JSON.stringify(body) }), user, '/pipelines')).json();
      for (let k = 0; k < 30; k++) { const r = await runPipeline(env, id, keys); if (!r.retryIn) break; }
      const view = await (await handlePipelines(env, new Request('https://x/pipelines/' + id), user, '/pipelines/' + id)).json();
      assert.ok(log.claude.length >= 1, model + ' 有用 Claude');
      if (!reject) assert.ok(log.claude.every(b => !('temperature' in b)), 'claude-sonnet-5-5 一律不送 temperature');
      else assert.ok(log.claude.some(b => 'temperature' in b) && log.claude.some(b => !('temperature' in b)), '舊模型先送 temperature，被拒才拿掉重送');
      assert.notEqual(view.status, 'error', JSON.stringify(view.error || view.chunks.map(c => c.error)));
      assert.ok(!(view.chunks[0].error || '').includes('temperature'));
    }
  } finally { globalThis.fetch = orig; }
});
