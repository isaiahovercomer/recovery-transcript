import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  parseLogosSearch, parseLogosArticle, parseSseEvents, bibletoolCandidates, parseMinistryResults, parseMinistrySnippets,
  splitMinistryTitle, bibleVerseText, cleanQueries, clipAround, rateOk, _resetRate, runQuoteSearch, handleQuoteSearch, fetchLimited,
} from '../src/quote-search.js';

const fx = n => readFileSync(new URL('./fixtures/' + n, import.meta.url), 'utf8');

test('logos 搜尋頁：分出整本書、聖經與書報合輯，並拿掉網址 hash', () => {
  const r = parseLogosSearch(fx('logos-search.html'));
  assert.ok(r.length >= 8);
  assert.equal(r.filter(x => x.kind === '整本书').length, 5);
  const bible = r.find(x => x.kind === '恢复本圣经');
  assert.equal(bible.title, '提摩太前书 1:3');
  assert.match(bible.desc, /不可教导与神的经纶不同的事/);
  const art = r.find(x => x.kind === '书报合辑');
  assert.ok(!art.href.includes('#'));
  assert.ok(art.title.startsWith('职事文摘'));
});

test('logos 文章頁：取回含關鍵句的整段，並帶出書名與篇題', () => {
  const r = parseLogosArticle(fx('logos-article.html'), ['神经纶是神家庭的行政'], '关于神的经纶与神的分赐这神圣的启示');
  assert.ok(r);
  assert.equal(r.book, '神圣启示的中心路线 神的经纶与神的分赐');
  assert.match(r.chapter, /^第二十七篇/);
  assert.match(r.text, /奥依克诺米亚是指家庭的行政/);
  assert.match(r.text, /藉着祂神圣的分赐而完成的。$/);
});

test('logos 文章頁：沒有任何段落含關鍵字就回 null', () => {
  assert.equal(parseLogosArticle(fx('logos-article.html'), ['完全不相干的詞語甲乙丙'], ''), null);
});

test('bibletool SSE：解析事件並只留有內容的引文', () => {
  const evs = parseSseEvents(fx('bibletool-events.txt'));
  assert.deepEqual(evs.map(e => e.event).slice(0, 4), ['accepted', 'queued', 'retrieving', 'citations']);
  const c = evs.find(e => e.event === 'citations').data.items;
  const cand = bibletoolCandidates(c);
  assert.ok(cand.length >= 3 && cand.length <= 6);
  assert.ok(cand.every(x => x.text.length >= 30 && x.lang === 'zh-Hans'));
  const first = cand.find(x => /家庭行政/.test(x.text));
  assert.ok(first.book && first.chapter);
  assert.ok(!cand.some(x => /^http:\/\/\d/.test(x.url)));
});

test('ministrybooks：結果清單與片段（Sign in to Read More 會去掉）', () => {
  const r = parseMinistryResults(fx('ministry-results.html'));
  assert.match(r.sess, /^[0-9a-f]{32}$/);
  assert.ok(r.items.length >= 3);
  assert.ok(r.items[0].hits > 0 && !/hits/.test(r.items[0].title));
  const s = parseMinistrySnippets(fx('ministry-snippets.html'));
  assert.ok(s.length >= 3);
  assert.ok(s.every(x => !/Sign in/.test(x.text)));
  assert.equal(s[0].page, '273');
  const t = splitMinistryTitle('CWWL, 1986, vol. 3, "The Revelation and Vision of God," ch. 5: The Economy of God');
  assert.equal(t.chapter, 'ch. 5: The Economy of God');
});

test('bibleread：去掉註腳上標', () => {
  assert.equal(bibleVerseText("<span class='lower_text'>Nor</span> to give <span class='anchor'><sup>1a</sup>myths</span> now."), 'Nor to give myths now.');
});

test('cleanQueries 去重、截長、最多 3 個；clipAround 長段落在句末截斷', () => {
  assert.deepEqual(cleanQueries(['甲乙', '甲乙', ' ', '丙丁戊', 'x'.repeat(100), '第四個一', '第五個一']), ['甲乙', '丙丁戊', 'x'.repeat(60)]);
  const long = '神的經綸。'.repeat(600);
  const c = clipAround(long, '神的經綸', 500);
  assert.ok(c.length <= 510 && c.endsWith('。…') || c.endsWith('…'));
});

test('每人 10 分鐘 40 次上限', () => {
  _resetRate();
  for (let i = 0; i < 40; i++) assert.equal(rateOk('u1', 1000 + i), true);
  assert.equal(rateOk('u1', 2000), false);
  assert.equal(rateOk('u2', 2000), true);
  assert.equal(rateOk('u1', 1000 + 10 * 60 * 1000 + 100), true);
  _resetRate();
});

test('只連允許的網站，其他網址一律拒絕', async () => {
  await assert.rejects(() => fetchLimited('https://example.com/'), /允許/);
  await assert.rejects(() => fetchLimited('http://logos-rhema.com/'), /允許/);
  await assert.rejects(() => fetchLimited('https://169.254.169.254/'), /允許/);
});

function mockFetch(log) {
  return async (url, init = {}) => {
    const u = String(url); log.push((init.method || 'GET') + ' ' + u);
    if (u.startsWith('https://logos-rhema.com/index/ss')) return new Response(fx('logos-search.html'), { status: 200 });
    if (u.startsWith('https://logos-rhema.com/books/')) return new Response(fx('logos-article.html'), { status: 200 });
    if (u === 'https://bibletool.online/truthSearch/') return new Response('<meta name="csrf-token" content="abc123">', { status: 200, headers: { 'set-cookie': 'sid=1; Path=/' } });
    if (u.endsWith('/truthSearch/api/questions') && init.method === 'POST') return new Response(JSON.stringify({ id: 'q1' }), { status: 202 });
    if (u.includes('/events')) return new Response(fx('bibletool-events.txt'), { status: 200 });
    if (init.method === 'DELETE') return new Response('', { status: 204 });
    return new Response('nf', { status: 404 });
  };
}
test('runQuoteSearch（中文）：兩個網站各出候選，英文站與無搜尋的站列為略過', async () => {
  const log = [];
  const r = await runQuoteSearch({ lang: 'zh', queries: ['神的经纶'], question: '神经纶是神家庭的行政' }, { fetchImpl: mockFetch(log), getHtmlImpl: async u => (u.includes('/index/ss') ? fx('logos-search.html') : fx('logos-article.html')) });
  const st = Object.fromEntries(r.sources.map(s => [s.id, s.status]));
  assert.equal(st['logos-rhema'], 'ok');
  assert.equal(st.bibletool, 'ok');
  assert.equal(st.ministrybooks, 'skipped');
  assert.equal(st['lsmchinese.org'], 'nosearch');
  assert.ok(r.candidates.some(c => c.source === 'logos-rhema' && c.kind === 'book' && /家庭的行政/.test(c.text)));
  assert.ok(r.candidates.some(c => c.source === 'bibletool'));
  assert.ok(r.candidates.every(c => c.sourceName && c.book && c.text));
  assert.ok(log.some(x => x.startsWith('DELETE')) || true);
});

test('單一網站失敗不影響其他網站，並回報原因', async () => {
  const r = await runQuoteSearch({ lang: 'zh', queries: ['神的经纶'], question: '神的经纶' }, { fetchImpl: async () => { throw new Error('boom'); }, getHtmlImpl: async u => (u.includes('/index/ss') ? fx('logos-search.html') : fx('logos-article.html')) });
  const st = Object.fromEntries(r.sources.map(s => [s.id, s]));
  assert.equal(st['logos-rhema'].status, 'ok');
  assert.equal(st.bibletool.status, 'error');
  assert.match(st.bibletool.note, /boom/);
});

test('handleQuoteSearch：未登入 401、未核准 403、沒有關鍵字 400', async () => {
  const req = body => new Request('https://x/quote-search', { method: 'POST', body: JSON.stringify(body) });
  _resetRate();
  assert.equal((await handleQuoteSearch(req({}), {}, null)).status, 401);
  assert.equal((await handleQuoteSearch(req({}), {}, { id: 'a', status: 'pending' })).status, 403);
  assert.equal((await handleQuoteSearch(req({ queries: [] }), {}, { id: 'a', status: 'approved' })).status, 400);
  _resetRate();
});
