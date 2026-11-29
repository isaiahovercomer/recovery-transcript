// 1.20.0：後端流程做完，結果直接寫進聚會（meeting_work）；存檔比對版本；校正建議照原樣存
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { handle } from '../src/index.js';
import { absorbPipelineRows, loadWork, saveWork, sanitizeWork, CORRECTIONS_BUDGET } from '../src/work.js';
import { absorbPipeline, notifyLink, specMeetingId } from '../src/pipeline.js';
import { mergeServerQuotes } from '../../js/quote-auto.js';

const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const MASTER_KEY = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');

/** onSql(sql)：每一句 SQL 執行「之後」叫一次，用來模擬「剛好有另一份存檔插進來」 */
function d1(db, hook = {}) {
  const runWith = (sql, args) => ({
    async first() { const r = db.prepare(sql).get(...args) || null; if (hook.after) hook.after(sql); return r; },
    async all() { return { results: db.prepare(sql).all(...args) }; },
    async run() { const info = db.prepare(sql).run(...args); return { success: true, meta: { changes: info.changes || 0 } }; },
  });
  return {
    prepare(sql) { return { ...runWith(sql, []), bind: (...args) => runWith(sql, args) }; },
    async batch(stmts) { const out = []; for (const s of stmts) out.push(await s.run()); return out; },
  };
}
function fresh(hook) {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  db.prepare("INSERT INTO meetings (id, owner_id, title, is_public, created_at, updated_at) VALUES ('m1', 'u1', '測試', 0, 0, 0)").run();
  const env = { DB: d1(db, hook), FILES: { async put() {}, async get() { return null; }, async delete() {} }, MASTER_KEY, ALLOWED_ORIGINS: 'https://isaiahovercomer.github.io', GOOGLE_CLIENT_ID: 'g', LINE_CHANNEL_ID: 'l', LINE_CHANNEL_SECRET: 's' };
  return { db, env };
}
const row = (i, data) => ({ i, data: JSON.stringify(data) });
const corr = base => ({ base, edits: [{ type: 'word', from: '主耶穌', to: '主耶穌基督', why: '測試', on: true }] });

test('流程的結果寫進聚會：只寫這條流程的那幾段、四個自動階段；失敗的段落不會把原有的蓋成空白；綱要、定稿、其他段都不動', async () => {
  const { env } = fresh();
  await saveWork(env, 'm1', {
    outline: { text: '壹　神的經綸', lang: 'zh' },
    stages: { raw: ['舊0', '舊1', '舊2'], para: ['舊段0', '舊段1', '舊段2'], final: ['定稿0', '定稿1'] },
    minutes: '會議記錄',
    quotes: [
      { chunk: 1, spoken: '這一句手動核對過', status: 'accepted', useText: '出版原文' },
      { chunk: 0, spoken: '第 0 段的書報', status: 'todo' },
    ],
  });
  const rows = [
    row(1, { raw: '新逐字1', clean: '新去贅字1', correct: '新校正1', para: '新分段1', correction: corr('新去贅字1'),
      quotes: [{ chunk: 1, spoken: '這一句手動核對過', status: 'todo' }, { chunk: 1, spoken: '後端新找到的一句', status: 'todo' }], flags: { raw1: '重聽過' } }),
    row(2, { flags: { raw2: '失敗' } }),          // 這一段失敗：沒有任何文字
    row(4, { raw: '新逐字4' }),                    // 只做到逐字；中間第 3 段不在這條流程裏
  ];
  const out = await absorbPipelineRows(env, 'm1', rows, { mergeQuotes: mergeServerQuotes });
  assert.equal(out.changed, true);
  assert.equal(out.rev, 2);
  const w = await loadWork(env, 'm1');
  assert.deepEqual(w.stages.raw, ['舊0', '新逐字1', '舊2', '', '新逐字4']);
  assert.deepEqual(w.stages.para, ['舊段0', '新分段1', '舊段2']);
  assert.deepEqual(w.stages.clean, ['', '新去贅字1']);
  assert.deepEqual(w.stages.final, ['定稿0', '定稿1'], '定稿不碰');
  assert.equal(w.outline.text, '壹　神的經綸');
  assert.equal(w.minutes, '會議記錄');
  assert.equal(w.corrections[1].base, '新去贅字1');
  assert.equal(w.corrections[1].edits[0].to, '主耶穌基督');
  assert.equal(w.corrections[0], null);
  const q1 = w.quotes.filter(q => q.chunk === 1);
  assert.equal(q1.length, 2);
  assert.equal(q1.find(q => q.spoken === '這一句手動核對過').status, 'accepted', '手動核對過的不被後端的蓋掉');
  assert.equal(w.quotes.filter(q => q.chunk === 0).length, 1, '別段的書報不動');

  // 同樣的結果再寫一次：內容沒有不同，不寫、版本不動（原來那個瀏覽器取回後又傳一次也不會一直加版本）
  const again = await absorbPipelineRows(env, 'm1', rows, { mergeQuotes: mergeServerQuotes });
  assert.equal(again.changed, false);
  assert.equal((await loadWork(env, 'm1')).rev, 2);
});

test('聚會還沒有任何文字：流程做完就建立第一版', async () => {
  const { env, db } = fresh();
  const out = await absorbPipelineRows(env, 'm1', [row(0, { raw: '甲', para: '甲段' }), row(1, { raw: '乙', para: '乙段' })], { mergeQuotes: mergeServerQuotes });
  assert.equal(out.changed, true);
  assert.equal(out.rev, 1);
  assert.deepEqual((await loadWork(env, 'm1')).stages.para, ['甲段', '乙段']);
  // 全部失敗的流程：什麼都不寫
  db.prepare("INSERT INTO meetings (id, owner_id, title, is_public, created_at, updated_at) VALUES ('m2', 'u1', '空', 0, 0, 0)").run();
  const none = await absorbPipelineRows(env, 'm2', [row(0, { flags: { raw0: '失敗' } })], { mergeQuotes: mergeServerQuotes });
  assert.equal(none.changed, false);
  assert.equal(db.prepare("SELECT COUNT(*) AS c FROM meeting_work WHERE meeting_id = 'm2'").get().c, 0);
});

test('寫進聚會的那一瞬間，使用者剛好也存了一次：不蓋掉使用者的，重讀之後再併', async () => {
  let bumped = false;
  const hook = {};
  const { env, db } = fresh(hook);
  await saveWork(env, 'm1', { outline: { text: '原本的綱要' }, stages: { para: ['舊段0'] } });
  hook.after = sql => {
    // 後端流程讀完版本之後、寫入之前：使用者改了綱要（版本 1 → 2）
    if (!bumped && /SELECT rev, updated_at FROM meeting_work/.test(sql)) {
      bumped = true;
      db.prepare("UPDATE meeting_work SET outline_json = ?, rev = rev + 1 WHERE meeting_id = 'm1'").run(JSON.stringify({ text: '使用者剛改的綱要', lang: 'zh', withVerses: false }));
    }
  };
  const out = await absorbPipelineRows(env, 'm1', [row(0, { para: '新分段0' })], { mergeQuotes: mergeServerQuotes });
  assert.equal(bumped, true);
  assert.equal(out.changed, true);
  const w = await loadWork(env, 'm1');
  assert.equal(w.outline.text, '使用者剛改的綱要', '使用者那一次存檔還在');
  assert.deepEqual(w.stages.para, ['新分段0']);
  assert.equal(w.rev, 3);
});

test('存檔比對版本：expectRev 不對就不寫', async () => {
  const { env } = fresh();
  await saveWork(env, 'm1', { outline: { text: '一' } });
  await assert.rejects(() => saveWork(env, 'm1', { outline: { text: '二' } }, { expectRev: 0 }), e => e.code === 'work_raced' && e.status === 409);
  assert.equal((await loadWork(env, 'm1')).outline.text, '一');
  const ok = await saveWork(env, 'm1', { outline: { text: '二' } }, { expectRev: 1 });
  assert.equal(ok.work.rev, 2);
});

test('API：自動上傳和另一份存檔撞在同一瞬間 → 409（不覆蓋）；使用者選「用本機覆蓋」→ 重試後寫得進去', async () => {
  const hook = {};
  const { env, db } = fresh(hook);
  const now = Date.now();
  const MID = 'abababababababababababababababab';
  db.prepare("INSERT INTO meetings (id, owner_id, title, is_public, created_at, updated_at) VALUES (?, 'u1', '測試', 0, 0, 0)").run(MID);
  db.prepare("INSERT INTO users (id, name, picture, status, role, note, created_at, last_seen) VALUES ('u1', '甲', '', 'approved', 'user', '', ?, ?)").run(now, now);
  db.prepare("INSERT INTO sessions (token, user_id, expires_at) VALUES ('t1', 'u1', ?)").run(now + 864e5);
  const post = body => handle(new Request('https://api.test/meetings/' + MID + '/work', { method: 'POST', headers: { authorization: 'Bearer t1', 'content-type': 'application/json' }, body: JSON.stringify(body) }), env);
  assert.equal((await post({ work: { outline: { text: '第一版' } }, workRev: 0, mode: 'auto' })).status, 200);
  let n = 0;
  hook.after = sql => {
    if (/SELECT rev, updated_at FROM meeting_work/.test(sql) && n++ === 0) db.prepare('UPDATE meeting_work SET stages_json = ?, rev = rev + 1 WHERE meeting_id = ?').run(JSON.stringify({ para: ['後端剛寫進來的'] }), MID);
  };
  const raced = await post({ work: { outline: { text: '我改的' } }, workRev: 1, mode: 'auto' });
  assert.equal(raced.status, 409);
  const body = await raced.json();
  assert.equal(body.error.code, 'work_conflict');
  assert.deepEqual(body.work.stages.para, ['後端剛寫進來的'], '回給前台的是雲端現在這一份，前台才能把兩邊合起來');
  assert.equal(body.work.outline.text, '第一版');
  n = 0;
  const forced = await post({ work: { outline: { text: '用本機覆蓋' } }, workRev: 2 });
  assert.equal(forced.status, 200);
  assert.equal((await loadWork(env, MID)).outline.text, '用本機覆蓋');
});

test('校正建議照原樣存（每段一筆 { base, edits }）；舊版存成的空資料不留；太大就整份不存', () => {
  const good = { base: '主耶穌愛我們', edits: [{ type: 'verse', from: '神愛世人', to: '\n\n約三16　神愛世人…\n\n', why: '宣讀 約三16，改用恢復本原文', on: false, ref: { osis: 'John', ch: 3, from: 16, to: 16 } }] };
  const out = sanitizeWork({ corrections: [good, null, { from: '', to: '' }, good, { from: 'x', to: 'y' }] });
  assert.ok(!out.error);
  const c = out.packed.extras.corrections;
  assert.equal(c.length, 4, '尾巴的舊資料去掉；中間的空位留着（索引＝第幾段）');
  assert.deepEqual(c[0], good);
  assert.equal(c[1], null);
  assert.equal(c[2], null, '1.19.0 以前存成的 { from, to } 不留');
  assert.deepEqual(c[3].edits[0].ref, { osis: 'John', ch: 3, from: 16, to: 16 });
  // 再洗一次結果相同（後端把流程結果併進來時會整份重洗）
  assert.deepEqual(sanitizeWork({ corrections: c }).packed.extras.corrections, c);
  const huge = sanitizeWork({ corrections: Array.from({ length: 6 }, () => ({ base: '甲'.repeat(30000), edits: [] })) });
  assert.ok(!huge.error, '太大不會讓整份存檔失敗');
  assert.deepEqual(huge.packed.extras ? (huge.packed.extras.corrections || []) : [], []);
  assert.ok(CORRECTIONS_BUDGET < 200000);
});

test('通知連結多帶後端的聚會代號；流程不知道是哪一場就不帶、也不寫', async () => {
  const env = { APP_URL: 'https://recovery-transcript.pages.dev' };
  assert.equal(notifyLink(env, { localId: 'L9', orig: { meetingId: 'abc123' } }), 'https://recovery-transcript.pages.dev/?openExternalBrowser=1#/p/L9/transcript/abc123');
  assert.equal(notifyLink(env, { localId: 'L9', inLine: true, live: { meetingId: 'abc123' } }), 'https://recovery-transcript.pages.dev/#/p/L9/transcript/abc123');
  assert.equal(notifyLink(env, { localId: 'L9' }), 'https://recovery-transcript.pages.dev/?openExternalBrowser=1#/p/L9/transcript');
  assert.equal(specMeetingId({ meetingId: 'a/b' }), '', '不是安全的代號就當成沒有');
  assert.equal(specMeetingId({ meetingId: 'm_1-x' }), 'm_1-x');
  const { env: e2, db } = fresh();
  db.exec(`CREATE TABLE IF NOT EXISTS pipeline_chunks (pid TEXT NOT NULL, i INTEGER NOT NULL, stage TEXT NOT NULL DEFAULT 'raw', raw_spec TEXT, raw_job TEXT, raw_mode TEXT, data TEXT NOT NULL DEFAULT '{}', error TEXT, attempts INTEGER NOT NULL DEFAULT 0, retry_at INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, PRIMARY KEY (pid, i))`);
  db.prepare("INSERT INTO pipeline_chunks (pid, i, stage, data, updated_at) VALUES ('p1', 0, 'done', ?, 0)").run(JSON.stringify({ raw: '甲', para: '甲段' }));
  assert.equal(await absorbPipeline(e2, { id: 'p1' }, { localId: 'L9' }), null);
  assert.equal(await absorbPipeline(e2, { id: 'p1' }, { translate: { dir: 'zh2en' }, meetingId: 'm1' }), null, '翻譯流程不走這裏');
  assert.equal(await absorbPipeline(e2, { id: 'p1' }, { orig: { meetingId: 'gone' } }), null, '聚會已經刪掉');
  const out = await absorbPipeline(e2, { id: 'p1' }, { orig: { meetingId: 'm1' } });
  assert.equal(out.changed, true);
  assert.deepEqual((await loadWork(e2, 'm1')).stages.para, ['甲段']);
  assert.ok(db.prepare("SELECT updated_at FROM meetings WHERE id = 'm1'").get().updated_at > 0, '聚會的更新時間跟着動，列表才看得到有新內容');
});
