// 每日自我檢查（worker/src/selfcheck.js）：對外的請求、金鑰、通知都用假的
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { runSelfCheck, selfCheckAndNotify, sweepSelfCheck, handleAdminSelfCheck, lastSelfCheck, selfCheckText, taipeiDay, LAST_KEY, ALERT_KEY, CHECK_HOUR } from '../src/selfcheck.js';
import { getSetting } from '../src/secrets.js';
import { CORPUS_BASES } from '../../js/text.js';

const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
function d1(db) {
  const runWith = (sql, args) => ({
    async first() { return db.prepare(sql).get(...args) || null; },
    async all() { return { results: db.prepare(sql).all(...args) }; },
    async run() { const info = db.prepare(sql).run(...args); return { success: true, meta: { changes: info.changes || 0 } }; },
  });
  return { prepare(sql) { return { ...runWith(sql, []), bind: (...args) => runWith(sql, args) }; } };
}
const JOHN = { c: { 3: [[15, 'that every one…', '叫一切信入祂的都得永遠的生命。'], [16, 'For God so loved the world…', '神愛世[人]，甚至將祂的獨生子賜給他們，叫一切信入祂的，不至滅亡，反得永遠的生命。']] } };   // 真的語料就是這樣寫（方括號是補字記號）
const J = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json' } });

/** 一套假的世界。world 裏改什麼，就壞什麼。 */
function setup(world = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  const env = { DB: d1(db), APP_URL: 'https://app.example/' };
  const w = { corpus: [200, 200], john: JOHN, hymns: { fields: ['key', 'zh_title'], rows: [['h_395', '願你逐日維持的力']] }, site: { version: '0.30.21' }, keys: { gemini: 'g', openai: 'sk', anthropic: 'a' }, keyFail: {}, line: { basicId: '@oa', name: '逐字稿生成器' }, channels: [{ channel: 'LINE 推播', ok: true }], ...world };
  const sent = [], pushed = [], calls = [];
  const deps = {
    keyNames: ['gemini', 'groq', 'anthropic', 'openai', 'xai', 'deepseek'],
    getKey: async (e, n) => w.keys[n] || '',
    testKey: async (e, n) => { calls.push('key:' + n); const f = w.keyFail[n]; if (f) { const x = typeof f === 'function' ? f() : f; if (x) throw Object.assign(new Error(x.message), { status: x.status }); } return true; },
    lineOfficial: async () => w.line,
    sendAdminNotice: async (e, note) => { sent.push(note); return { ok: true, empty: !w.channels.length, results: w.channels }; },
    pushLine: async (e, to, text) => { pushed.push({ to, text }); return { ok: true }; },
    adminUrl: () => 'https://app.example/admin.html',
    wait: async () => {},
    fetch: async url => {
      url = String(url); calls.push(url);
      const i = CORPUS_BASES.findIndex(b => url.startsWith(b));
      if (i >= 0) {
        const st = typeof w.corpus[i] === 'function' ? w.corpus[i]() : w.corpus[i];
        if (st === 'net') throw new Error('fetch failed');
        if (st !== 200) return new Response('not found', { status: st });
        return J(url.endsWith('bible/John.json') ? w.john : w.hymns);
      }
      if (url === 'https://app.example/version.json') return w.site ? J(w.site) : new Response('x', { status: 500 });
      throw new Error('沒想到會打這個網址：' + url);
    },
  };
  return { db, env, deps, w, sent, pushed, calls };
}
const by = (res, id) => res.items.find(x => x.id === id);

test('全部正常：每一項都列出來，沒設定的金鑰是「略過」，不發通知', async () => {
  const { env, deps, sent, pushed } = setup();
  const res = await selfCheckAndNotify(env, deps);
  assert.equal(res.bad, 0); assert.equal(res.warn, 0);
  assert.deepEqual(res.items.map(x => [x.id, x.level]), [
    ['corpus:0', 'ok'], ['corpus:1', 'ok'], ['site', 'ok'],
    ['key:gemini', 'ok'], ['key:groq', 'skip'], ['key:anthropic', 'ok'], ['key:openai', 'ok'], ['key:xai', 'skip'], ['key:deepseek', 'skip'], ['line', 'ok'], ['line-quota', 'skip']]);
  assert.equal(by(res, 'site').detail, 'v0.30.21');
  assert.equal(sent.length + pushed.length, 0);
  assert.deepEqual((await lastSelfCheck(env)).items, res.items);
  assert.equal(await getSetting(env, ALERT_KEY), null);
});

test('語料主要來源 404（2026-11-26 那種情況）：算壞了、會通知；備援還在就說明經文還查得到', async () => {
  const { env, deps, sent } = setup({ corpus: [404, 200] });
  const res = await selfCheckAndNotify(env, deps);
  assert.equal(res.bad, 1);
  assert.equal(by(res, 'corpus:0').level, 'bad');
  assert.match(by(res, 'corpus:0').detail, /HTTP 404；目前靠備援，經文還查得到/);
  assert.equal(by(res, 'corpus:1').level, 'ok');
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /1 項壞了/);
  assert.match(sent[0].message, /✗ 經文與詩歌語料（主要來源）：HTTP 404/);
  assert.match(sent[0].message, /管理後台：https:\/\/app\.example\/admin\.html/);
  assert.deepEqual(JSON.parse(await getSetting(env, ALERT_KEY)).ids, ['corpus:0']);
  assert.deepEqual(res.notify, [{ channel: 'LINE 推播', ok: true }]);
});

test('兩個語料來源都壞：說清楚經文與詩歌現在查不到；檔案讀得到但內容不對也算壞', async () => {
  const a = setup({ corpus: [404, 'net'] });
  const res = await runSelfCheck(a.env, a.deps);
  assert.equal(res.bad, 2);
  for (const id of ['corpus:0', 'corpus:1']) assert.match(by(res, id).detail, /每個來源都拿不到，經文與詩歌現在查不到/);
  const b = setup({ john: { c: { 3: [[16, 'x', '（空）']] } } });
  assert.match(by(await runSelfCheck(b.env, b.deps), 'corpus:0').detail, /約三16 的內容不對/);
  for (const hymns of [[], { fields: ['key'], rows: [] }, { fields: ['key'] }]) {
    const c = setup({ hymns });
    assert.match(by(await runSelfCheck(c.env, c.deps), 'corpus:0').detail, /詩歌目錄是空的/);
  }
});

test('主要來源正常、只有備援不能用（2026-11-29 線上的實際情況：舊的 github.io 來源回 404）：只標要留意，不通知', async () => {
  const { env, deps, sent, pushed } = setup({ corpus: [200, 404] });
  const res = await selfCheckAndNotify(env, deps);
  assert.equal(res.bad, 0); assert.equal(res.warn, 1);
  assert.equal(by(res, 'corpus:0').level, 'ok');
  assert.equal(by(res, 'corpus:1').level, 'warn');
  assert.match(by(res, 'corpus:1').detail, /HTTP 404；主要來源正常，不影響使用，但這個備援現在不能用/);
  assert.equal(sent.length + pushed.length, 0);
  assert.equal(await getSetting(env, ALERT_KEY), null);
});

test('偶發的一次失敗不算壞：第二次成功就是正常', async () => {
  let n = 0, k = 0;
  const { env, deps } = setup({ corpus: [() => (n++ === 0 ? 'net' : 200), 200], keyFail: { openai: () => (k++ === 0 ? { status: 503, message: 'overloaded' } : null) } });
  const res = await runSelfCheck(env, deps);
  assert.equal(by(res, 'corpus:0').level, 'ok');
  assert.equal(by(res, 'key:openai').level, 'ok');
  assert.equal(res.bad + res.warn, 0);
});

test('金鑰：被拒絕（401／403／金鑰無效）＝壞了要通知；限速、對方當機只是「這次沒連上」，不通知', async () => {
  const { env, deps, sent } = setup({ keyFail: {
    openai: { status: 401, message: 'Incorrect API key provided' },
    gemini: { status: 400, message: 'API key not valid. Please pass a valid API key.' },
    anthropic: { status: 529, message: 'Overloaded' } } });
  const res = await selfCheckAndNotify(env, deps);
  assert.equal(by(res, 'key:openai').level, 'bad');
  assert.match(by(res, 'key:openai').detail, /^被拒絕：Incorrect API key/);
  assert.equal(by(res, 'key:gemini').level, 'bad');
  assert.equal(by(res, 'key:anthropic').level, 'warn');
  assert.equal(res.bad, 2); assert.equal(res.warn, 1);
  assert.match(sent[0].message, /2 項壞了/);
  assert.match(sent[0].message, /△ Claude 金鑰：這次沒連上/);
  // 只有「這次沒連上」的不通知
  const b = setup({ keyFail: { openai: { status: 429, message: 'rate limited' } } });
  const r2 = await selfCheckAndNotify(b.env, b.deps);
  assert.equal(r2.bad, 0); assert.equal(r2.warn, 1); assert.equal(b.sent.length, 0);
});

test('LINE 官方帳號：Token 被拒絕＝壞了；沒設定＝略過並說明不會有 LINE 通知', async () => {
  const a = setup({ line: { basicId: '', error: 'HTTP 401' } });
  assert.equal(by(await runSelfCheck(a.env, a.deps), 'line').level, 'bad');
  const b = setup({ line: { basicId: '', name: '', addUrl: '' } });
  const x = by(await runSelfCheck(b.env, b.deps), 'line');
  assert.equal(x.level, 'skip'); assert.match(x.detail, /沒有設定 Channel Access Token/);
});

test('通知節奏：壞著的每天通知一次，修好時通知「恢復正常」一次，之後不再吵', async () => {
  const { env, deps, w, sent } = setup({ corpus: [404, 200] });
  const D = (d, h) => Date.UTC(2026, 10, d, h - 8, 5);   // 台北時間 11 月 d 日 h:05
  assert.equal(await sweepSelfCheck(env, deps, D(30, 3)), false, `台北 ${CHECK_HOUR} 點以前不做（半夜不吵人）`);
  assert.equal(sent.length, 0);
  assert.equal(await sweepSelfCheck(env, deps, D(30, 8)), true);
  assert.equal(sent.length, 1);
  assert.equal(await sweepSelfCheck(env, deps, D(30, 8) + 600e3), false, '同一天不重複');
  assert.equal(await sweepSelfCheck(env, deps, D(30, 23)), false);
  assert.equal(sent.length, 1);
  // 手動檢查：不通知，也不會讓隔天的自動檢查以為做過了、或今天再做一次
  const manual = await handleAdminSelfCheck(env, { method: 'POST' }, deps);
  assert.equal(manual.last.by, 'manual'); assert.equal(manual.last.bad, 1); assert.equal(manual.last.notify, undefined);
  assert.equal(sent.length, 1);
  assert.equal(await sweepSelfCheck(env, deps, D(30, 23) + 60e3), false);
  // 隔天還壞著：再通知一次
  assert.equal(await sweepSelfCheck(env, deps, Date.UTC(2026, 11, 1, 0, 5)), true);   // 台北 12/1 08:05
  assert.equal(sent.length, 2);
  // 修好了：通知恢復，清掉記號
  w.corpus = [200, 200];
  assert.equal(await sweepSelfCheck(env, deps, Date.UTC(2026, 11, 2, 0, 5)), true);
  assert.equal(sent.length, 3);
  assert.match(sent[2].subject, /已恢復正常/);
  assert.match(sent[2].message, /之前異常的項目都恢復正常了/);
  assert.equal(await getSetting(env, ALERT_KEY), null);
  // 之後正常的日子：不通知
  assert.equal(await sweepSelfCheck(env, deps, Date.UTC(2026, 11, 3, 0, 5)), true);
  assert.equal(sent.length, 3);
  assert.deepEqual((await handleAdminSelfCheck(env, { method: 'GET' }, deps)).last.day, '2026-12-03');
});

test('檢查到一半就掛掉也不會每 10 分鐘重來：開始前先記下「今天做過了」', async () => {
  const { env, deps, sent } = setup();
  deps.lineOfficial = async () => { throw new Error('boom'); };            // 這個只會變成 warn
  deps.getKey = async () => { throw new Error('D1 掛了'); };               // 這個變成 bad
  const orig = deps.sendAdminNotice; deps.sendAdminNotice = async () => { throw new Error('通知也掛了'); };
  assert.equal(await sweepSelfCheck(env, deps, Date.UTC(2026, 10, 30, 0, 5)), true);
  const last = await lastSelfCheck(env);
  assert.equal(last.day, '2026-11-30');
  assert.ok(last.bad >= 1);
  assert.deepEqual(last.notify[0], { channel: '通知管道', ok: false, error: '通知也掛了' });
  deps.sendAdminNotice = orig;
  assert.equal(await sweepSelfCheck(env, deps, Date.UTC(2026, 10, 30, 0, 15)), false);
  assert.equal(sent.length, 0);
});

test('「審核通知設定」沒有設 LINE 時，推給有綁 LINE 的管理者本人（不推給一般使用者）', async () => {
  const { db, env, deps, sent, pushed } = setup({ corpus: [404, 200], channels: [{ channel: 'Email', ok: true }] });
  db.prepare("INSERT INTO users (id, name, status, role) VALUES ('a1', '管理者', 'approved', 'admin'), ('u2', '弟兄', 'approved', 'user')").run();
  db.prepare("INSERT INTO identities (provider, sub, user_id) VALUES ('line', 'Uadmin', 'a1'), ('google', 'g1', 'a1'), ('line', 'Uuser', 'u2')").run();
  const res = await selfCheckAndNotify(env, deps);
  assert.equal(sent.length, 1);
  assert.deepEqual(pushed.map(x => x.to), ['Uadmin']);
  assert.equal(pushed[0].text, sent[0].message);
  assert.deepEqual(res.notify, [{ channel: 'Email', ok: true }, { channel: 'LINE（管理者本人）', ok: true }]);
});

test('OpenAI 舊辨識模型：過去 24 小時有段落退回舊模型才列出來；離 2027-02-26 不到 60 天就算壞了', async () => {
  const { db, env, deps } = setup();
  const T = Date.UTC(2026, 10, 30, 0, 5);
  const ins = (ts, model) => db.prepare("INSERT INTO usage (user_id, month, ts, provider, model, kind, in_tokens, out_tokens, extra, cost) VALUES ('u', ?, ?, 'openai', ?, 'transcribe', 1, 1, 0, 0)").run(new Date(ts + 8 * 3600e3).toISOString().slice(0, 7), ts, model);
  assert.equal(by(await runSelfCheck(env, deps, T), 'stt-legacy'), undefined, '沒有就不列');
  ins(T - 3600e3, 'gpt-transcribe'); ins(T - 3 * 86400e3, 'gpt-4o-transcribe');
  assert.equal(by(await runSelfCheck(env, deps, T), 'stt-legacy'), undefined, '新模型的用量、超過一天的舊用量都不算');
  ins(T - 3600e3, 'gpt-4o-transcribe'); ins(T - 7200e3, 'gpt-4o-mini-transcribe');
  const far = by(await runSelfCheck(env, deps, T), 'stt-legacy');
  assert.equal(far.level, 'warn'); assert.match(far.detail, /有 2 段是 gpt-transcribe 不收、退回舊模型/);
  const near = Date.UTC(2027, 0, 15);
  ins(near - 3600e3, 'gpt-4o-transcribe');
  assert.equal(by(await runSelfCheck(env, deps, near), 'stt-legacy').level, 'bad');
});

test('通知文字與台北時間', () => {
  assert.deepEqual(taipeiDay(Date.UTC(2026, 10, 29, 23, 59)), { day: '2026-11-30', hour: 7 });
  assert.deepEqual(taipeiDay(Date.UTC(2026, 10, 30, 0, 0)), { day: '2026-11-30', hour: 8 });
  assert.deepEqual(taipeiDay(Date.UTC(2026, 10, 30, 16, 0)), { day: '2026-12-01', hour: 0 });
  const t = selfCheckText({ at: Date.UTC(2026, 10, 30, 0, 5), items: [
    { id: 'corpus:0', label: '經文與詩歌語料（主要來源）', level: 'bad', detail: 'HTTP 404' },
    { id: 'key:openai', label: 'OpenAI 金鑰', level: 'warn', detail: '這次沒連上' },
    { id: 'site', label: '前台網站', level: 'ok', detail: '' }, { id: 'key:xai', label: 'xAI 金鑰', level: 'skip', detail: '' }] }, { adminUrl: 'https://x/admin.html' });
  assert.equal(t, '【逐字稿生成器】每日自我檢查：1 項壞了（11/30 08:05）\n✗ 經文與詩歌語料（主要來源）：HTTP 404\n△ OpenAI 金鑰：這次沒連上\n其餘 1 項正常。修好之後會再通知一次。\n管理後台：https://x/admin.html');
});

test('接線：排程那一拍先問自我檢查，做了就只做它；管理後台有 /admin/selfcheck；狀態裏帶最近一次結果', () => {
  const src = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  const sched = src.split('async scheduled(e, env) {')[1];
  assert.ok(sched.indexOf('sweepSelfCheck(env, selfDeps())') < sched.indexOf('sweepJobs(env)'));
  assert.match(sched, /if \(await sweepSelfCheck\(env, selfDeps\(\)\)\) return;/);
  assert.match(src, /path === '\/admin\/selfcheck'/);
  assert.match(src, /selfcheck: await lastSelfCheck\(env\)/);
  assert.match(src, /Object\.assign\(new Error\([^\n]*\{ status: r\.status \}\)/, 'testKey 要把 HTTP 狀態帶出來，才能分辨被拒絕和暫時連不上');
});

/* ---- 管理後台卡片的文字（js/selfcheck-view.js） ---- */
import { selfCheckSummary, selfCheckRows, selfCheckNotifyText } from '../../js/selfcheck-view.js';

test('後台卡片：一句話總結、每一列、通知送到哪裏', async () => {
  assert.equal(selfCheckSummary(null).tone, 'none');
  assert.equal(selfCheckSummary({ items: [] }).tone, 'none');
  const a = setup({ corpus: [200, 404] });
  const warnOnly = await selfCheckAndNotify(a.env, a.deps, { notify: false, by: 'manual' });
  assert.deepEqual(selfCheckSummary(warnOnly), { tone: 'warn', text: '沒有壞掉的項目；1 項要留意，不影響使用（手動檢查）' });
  const b = setup({ corpus: [404, 200], keyFail: { anthropic: { status: 529, message: 'Overloaded' } } });
  const bad = await selfCheckAndNotify(b.env, b.deps);
  assert.deepEqual(selfCheckSummary(bad), { tone: 'bad', text: '1 項壞了、1 項要留意（每日自動檢查）' });
  assert.deepEqual(selfCheckRows(bad).slice(0, 4), [
    ['✗', '經文與詩歌語料（主要來源）', 'HTTP 404；目前靠備援，經文還查得到'],
    ['✓', '經文與詩歌語料（備援 1）', '正常'],
    ['✓', '前台網站', 'v0.30.21'],
    ['✓', 'Gemini 金鑰', '正常']]);
  assert.deepEqual(selfCheckRows(bad).find(r => r[1] === 'Groq 金鑰'), ['－', 'Groq 金鑰', '沒有設定']);
  assert.equal(selfCheckNotifyText(bad), '這次的通知：LINE 推播已送出');
  assert.equal(selfCheckNotifyText({ notify: [{ channel: 'Email', ok: false, error: 'HTTP 403' }] }), '這次的通知：Email沒送出（HTTP 403）');
  assert.equal(selfCheckNotifyText(warnOnly), '');
  const c = setup();
  assert.deepEqual(selfCheckSummary(await selfCheckAndNotify(c.env, c.deps)), { tone: 'ok', text: '7 項全部正常（每日自動檢查）' });
});

test('h() 不認 #id：管理後台的卡片 id 都用 { id } 給（「等待核准」「自我檢查」的捲動連結才找得到）', () => {
  const admin = readFileSync(new URL('../../js/admin.js', import.meta.url), 'utf8');
  assert.doesNotMatch(admin, /h\('[a-z0-9.]+#[a-z]/i);
  for (const id of ['users', 'selfcheck', 'lab', 'gmodels']) assert.match(admin, new RegExp(`\\{ id: '${id}' \\}`), id);
});
