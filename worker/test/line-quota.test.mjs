// 1.39.3：LINE 本月推播額度（自我檢查一項＋lineQuota＋推播 429 的中文說明）。LINE 都用假的，不會真的打出去
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { runSelfCheck } from '../src/selfcheck.js';
import { lineQuota, linePushErrorText, pushLine, sendAdminNotice, sendTestNotice } from '../src/notify.js';
import { encrypt, setSetting } from '../src/secrets.js';
import { CORPUS_BASES } from '../../js/text.js';

const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const MASTER_KEY = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');
const TOKEN = 'fake-line-token-xyz';
const QUOTA_ZH = 'LINE 本月推播額度已用完（429），需等月初重置或升級方案';
function d1(db) {
  const runWith = (sql, args) => ({
    async first() { return db.prepare(sql).get(...args) || null; },
    async all() { return { results: db.prepare(sql).all(...args) }; },
    async run() { const info = db.prepare(sql).run(...args); return { success: true, meta: { changes: info.changes || 0 } }; },
  });
  return { prepare(sql) { return { ...runWith(sql, []), bind: (...args) => runWith(sql, args) }; } };
}
const J = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json' } });
async function makeEnv({ token = TOKEN, lineUserId = '' } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  const env = { DB: d1(db), MASTER_KEY, APP_URL: 'https://app.example/' };
  if (token) await setSetting(env, 'notify:lineToken', await encrypt(env, token));
  if (lineUserId) await setSetting(env, 'notify:lineUserId', lineUserId);
  return env;
}
/** 暫時把全域 fetch 換成假的（pushLine、dispatch 用的是全域 fetch） */
async function withFetch(fake, fn) {
  const orig = globalThis.fetch;
  globalThis.fetch = fake;
  try { return await fn(); } finally { globalThis.fetch = orig; }
}

// ── 自我檢查 ──
async function check(quota) {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  const env = { DB: d1(db) };
  const deps = {
    keyNames: [], getKey: async () => '', testKey: async () => true,
    lineOfficial: async () => ({ basicId: '@oa', name: 'OA' }),
    wait: async () => {},
    fetch: async url => {
      url = String(url);
      if (CORPUS_BASES.some(b => url.startsWith(b))) return J(url.endsWith('bible/John.json') ? { c: { 3: [[16, 'x', '神愛世人']] } } : { fields: ['key'], rows: [['h_1']] });
      throw new Error('沒想到會打這個網址：' + url);
    },
  };
  if (quota !== undefined) deps.lineQuota = typeof quota === 'function' ? quota : async () => quota;
  const res = await runSelfCheck(env, deps);
  const ids = res.items.map(x => x.id);
  assert.equal(ids.indexOf('line-quota'), ids.indexOf('line') + 1, '排在 LINE 官方帳號後面');
  return res.items.find(x => x.id === 'line-quota');
}

test('自我檢查：額度還夠（<80%）＝正常，列出剩幾則', async () => {
  const x = await check({ type: 'limited', value: 200, totalUsage: 120 });
  assert.equal(x.label, 'LINE 本月推播額度');
  assert.equal(x.level, 'ok');
  assert.equal(x.detail, '本月推播額度：120 / 200（剩餘 80 則）');
});

test('自我檢查：即將用完（>=80%）＝要留意', async () => {
  const x = await check({ type: 'limited', value: 200, totalUsage: 180 });
  assert.equal(x.level, 'warn');
  assert.equal(x.detail, 'LINE 本月推播額度即將用完（180 / 200，剩餘 20 則）');
});

test('自我檢查：用完（>=100%）＝壞了', async () => {
  const x = await check({ type: 'limited', value: 200, totalUsage: 200 });
  assert.equal(x.level, 'bad');
  assert.equal(x.detail, 'LINE 本月推播額度已用完（200 / 200），需等月初重置或升級方案');
  assert.equal((await check({ type: 'limited', value: 200, totalUsage: 230 })).level, 'bad');
});

test('自我檢查：無上限方案＝正常', async () => {
  const x = await check({ type: 'none', value: undefined, totalUsage: 1234 });
  assert.equal(x.level, 'ok');
  assert.equal(x.detail, '無上限方案，本月已用 1234 則');
});

test('自我檢查：沒設定（null 或沒提供 lineQuota）＝略過', async () => {
  for (const q of [null, undefined]) {
    const x = await check(q);
    assert.equal(x.level, 'skip');
    assert.equal(x.detail, '沒有設定 Channel Access Token');
  }
});

test('自我檢查：查詢失敗或丟例外＝要留意，不讓整個檢查失敗', async () => {
  const x = await check({ error: 'HTTP 500' });
  assert.equal(x.level, 'warn');
  assert.equal(x.detail, '這次沒查到：HTTP 500');
  const y = await check(async () => { throw new Error('boom'); });
  assert.equal(y.level, 'warn');
  assert.match(y.detail, /^這次沒查到：boom/);
});

// ── lineQuota ──
test('lineQuota：打 quota 與 quota/consumption 兩個唯讀網址，帶 token，回 { type, value, totalUsage }', async () => {
  const env = await makeEnv();
  const calls = [];
  const out = await lineQuota(env, async (url, init) => {
    calls.push({ url: String(url), method: (init && init.method) || 'GET', auth: init && init.headers && init.headers.authorization });
    if (String(url).endsWith('/quota')) return J({ type: 'limited', value: 200 });
    if (String(url).endsWith('/quota/consumption')) return J({ totalUsage: 185 });
    throw new Error('沒想到會打這個網址：' + url);
  });
  assert.deepEqual(out, { type: 'limited', value: 200, totalUsage: 185 });
  assert.deepEqual(calls.map(c => c.url).sort(), ['https://api.line.me/v2/bot/message/quota', 'https://api.line.me/v2/bot/message/quota/consumption']);
  for (const c of calls) { assert.equal(c.method, 'GET'); assert.equal(c.auth, 'Bearer ' + TOKEN); }
});

test('lineQuota：沒設 token 回 null，而且不打任何網址', async () => {
  const env = await makeEnv({ token: '' });
  let n = 0;
  assert.equal(await lineQuota(env, async () => { n++; return J({}); }), null);
  assert.equal(n, 0);
});

test('lineQuota：HTTP 錯誤、連線錯誤、JSON 壞掉都回 { error }，不含 token', async () => {
  const env = await makeEnv();
  const a = await lineQuota(env, async url => (String(url).endsWith('/quota') ? J({ message: 'Authentication failed ' + TOKEN }, 401) : J({ totalUsage: 1 })));
  assert.deepEqual(a, { error: 'HTTP 401' });
  const b = await lineQuota(env, async () => { throw new Error('fetch failed ' + TOKEN); });
  assert.ok(b.error); assert.ok(!b.error.includes(TOKEN));
  const c = await lineQuota(env, async () => new Response('not json', { status: 200 }));
  assert.ok(c.error); assert.ok(!JSON.stringify(c).includes(TOKEN));
});

// ── 推播 429 ──
test('linePushErrorText：429 或 monthly limit 才回中文，其餘 null', () => {
  assert.equal(linePushErrorText(429, 'whatever'), QUOTA_ZH);
  assert.equal(linePushErrorText(400, 'You have reached your Monthly Limit.'), QUOTA_ZH);
  assert.equal(linePushErrorText(400, 'Invalid reply token'), null);
});

const limit429 = async () => J({ message: 'You have reached your monthly limit.' }, 429);

test('pushLine：LINE 回 429（本月額度用完）→ ok:false，錯誤是中文說明', async () => {
  const env = await makeEnv();
  const r = await withFetch(limit429, () => pushLine(env, 'Uxxx', 'hi'));
  assert.equal(r.ok, false);
  assert.equal(r.error, QUOTA_ZH);
  assert.equal(r.status, 429);
});

test('pushLine：其他錯誤（400）維持原本的訊息', async () => {
  const env = await makeEnv();
  const r = await withFetch(async () => J({ message: 'The user hasn\'t added the LINE Official Account as a friend.' }, 400), () => pushLine(env, 'Uxxx', 'hi'));
  assert.equal(r.ok, false);
  assert.match(r.error, /^還不是 LINE 官方帳號好友（或已封鎖）.*hasn't added/);
});

test('dispatch：sendAdminNotice／sendTestNotice 的 LINE 推播 429 也是這句中文；其他錯誤維持原訊息', async () => {
  const env = await makeEnv({ lineUserId: 'Uadmin' });
  const a = await withFetch(limit429, () => sendAdminNotice(env, { subject: 's', message: 'm' }));
  assert.deepEqual(a.results, [{ channel: 'LINE 推播', ok: false, error: QUOTA_ZH }]);
  const b = await withFetch(limit429, () => sendTestNotice(env));
  assert.deepEqual(b.results, [{ channel: 'LINE 推播', ok: false, error: QUOTA_ZH }]);
  const c = await withFetch(async () => J({ message: 'The request body has 1 error(s)' }, 400), () => sendAdminNotice(env, { subject: 's', message: 'm' }));
  assert.deepEqual(c.results, [{ channel: 'LINE 推播', ok: false, error: 'The request body has 1 error(s)' }]);
});
