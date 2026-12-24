import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chunkTranslation, pairChunks, cleanLessons, rulesNotes, judgePrompt } from '../../js/translate-learn.js';
import { handleLessons, activeRules, submitLessons, decideLesson, listLessons } from '../src/lessons.js';

test('chunkTranslation：照段落分塊、不超過上限', () => {
  const t = Array.from({ length: 10 }, (_, i) => '第' + i + '段。' + '字'.repeat(300)).join('\n');
  const c = chunkTranslation(t, 700);
  assert.ok(c.length >= 4 && c.every(x => x.length <= 1000));
});

test('pairChunks：英文與中文都找得到對應的口譯段落', () => {
  const ai = 'The church is the Body of Christ. We need to enjoy the divine dispensing every day.';
  const it = 'Good morning. The church is the Body of Christ. Every day we need to enjoy the divine dispensing. Amen.';
  const r = pairChunks(ai, it);
  assert.equal(r.length, 1);
  assert.match(r[0].interp, /divine dispensing/);
  const z = pairChunks('召會是基督的身體。我們每天需要享受神聖的分賜。', '今天我們看見召會就是基督的身體，我們每天都要享受神聖的分賜。');
  assert.match(z[0].interp, /分賜/);
  assert.equal(pairChunks('完全不相干的一段話在這裡。', '今天天氣很好。').filter(x => x.interp).length, 0);
});

test('cleanLessons：不是從原文摘的、一樣的都丟掉', () => {
  const pair = { ai: '我們需要享受神聖的分賜，這很重要。', interp: '我們要享受神聖的分賜。' };
  const out = cleanLessons({ lessons: [
    { ai: '我們需要享受神聖的分賜', interp: '我們要享受神聖的分賜', reason: 'x' },
    { ai: '憑空編的句子不在原文裡', interp: '我們要享受神聖的分賜' },
    { ai: '我們需要享受神聖的分賜', interp: '我們需要享受神聖的分賜' }] }, pair);
  assert.equal(out.length, 1);
  assert.equal(out[0].better, 'interp');
});

test('rulesNotes 與 judgePrompt', () => {
  assert.equal(rulesNotes({ glossary: [], style: [] }), '');
  const n = rulesNotes({ glossary: ['a＝b'], style: ['寫短句'] });
  assert.match(n, /術語：a＝b/); assert.match(n, /1）寫短句/);
  assert.match(judgePrompt('zh2en'), /中文到英文/);
});

// 簡易假的 D1
function fakeDB() {
  const lessons = [], rules = [];
  const q = sql => ({ bind: (...a) => ({
    async run() {
      if (/CREATE TABLE/.test(sql)) return {};
      if (/INSERT OR IGNORE INTO translate_lessons/.test(sql)) {
        if (lessons.some(l => l.hash === a[0])) return { meta: { changes: 0 } };
        lessons.push({ id: lessons.length + 1, hash: a[0], dir: a[1], src: a[2], ai_text: a[3], interp_text: a[4], better: a[5], reason: a[6], term_from: a[7], term_to: a[8], style_text: a[9], status: 'pending' });
        return { meta: { changes: 1 } };
      }
      if (/INSERT INTO translate_rules/.test(sql)) { rules.push({ id: rules.length + 1, dir: a[0], kind: a[1], text: a[2], enabled: 1 }); return { meta: { last_row_id: rules.length } }; }
      if (/UPDATE translate_lessons/.test(sql)) { const l = lessons.find(x => x.id === a[7]); Object.assign(l, { status: a[0], choice: a[1], final_text: a[2], rule_id: a[3] }); return {}; }
      return {};
    },
    async first() {
      if (/COUNT\(\*\) n FROM translate_lessons/.test(sql)) return { n: lessons.filter(l => l.status === 'pending').length };
      if (/FROM translate_lessons WHERE id/.test(sql)) return lessons.find(x => x.id === a[0]) || null;
      if (/FROM translate_rules WHERE dir = \? AND kind/.test(sql)) return rules.find(r => r.dir === a[0] && r.kind === a[1] && r.text === a[2]) || null;
      return null;
    },
    async all() { if (/FROM translate_rules/.test(sql)) return { results: rules.filter(r => r.dir === a[0] && r.enabled) }; return { results: [] }; },
  }), async run() { return {}; }, async all() { return { results: [] }; }, async first() { return q(sql).bind().first(); } });
  return { prepare: q, lessons, rules };
}

test('後端：送出 → 待確認，確認前不影響翻譯，確認後才有規則', async () => {
  const env = { DB: fakeDB() };
  const body = { dir: 'en2zh', lessons: [{ ai: '分配', interp: '分賜', term_from: 'dispensing', term_to: '分賜' }, { ai: 'x', interp: 'x' }] };
  const r1 = await (await submitLessons(env, { id: 1 }, body)).json();
  assert.equal(r1.added, 1);
  const r2 = await (await submitLessons(env, { id: 1 }, body)).json();
  assert.equal(r2.added, 0); assert.equal(r2.duplicate, 1);
  assert.deepEqual(await activeRules(env, 'en2zh'), { glossary: [], style: [] });
  const d = await decideLesson(env, { id: 9 }, { id: 1, choice: 'interp', addAs: 'glossary', term_from: 'dispensing', term_to: '分賜' });
  assert.equal(d.status, 200);
  assert.deepEqual((await activeRules(env, 'en2zh')).glossary, ['dispensing＝分賜']);
  assert.equal((await decideLesson(env, { id: 9 }, { id: 1, choice: 'bad' })).status, 409);   // 已處理過不能再改
  assert.equal((await decideLesson(env, { id: 9 }, { id: 99, choice: 'skip' })).status, 404);
});

test('權限：未核准的帳號不能送差異或讀規則，一般帳號不能進後台', async () => {
  const env = { DB: fakeDB() };
  const url = new URL('http://x/translate/lessons');
  const pending = { id: 3, status: 'pending', role: 'user' }, normal = { id: 2, status: 'approved', role: 'user' }, admin = { id: 1, status: 'approved', role: 'admin' };
  const post = path => new Request('http://x' + path, { method: 'POST' });
  assert.equal((await handleLessons(post('/translate/lessons'), env, pending, '/translate/lessons', url, { dir: 'en2zh', lessons: [] })).status, 403);
  assert.equal((await handleLessons(new Request('http://x/translate/rules?dir=en2zh'), env, pending, '/translate/rules', new URL('http://x/translate/rules?dir=en2zh'), {})).status, 403);
  assert.equal((await handleLessons(post('/admin/lessons/decide'), env, normal, '/admin/lessons/decide', url, { id: 1, choice: 'skip' })).status, 403);
  assert.equal((await handleLessons(new Request('http://x/admin/rules'), env, normal, '/admin/rules', url, {})).status, 403);
  assert.equal((await handleLessons(new Request('http://x/admin/rules'), env, admin, '/admin/rules', url, {})).status, 200);
});
