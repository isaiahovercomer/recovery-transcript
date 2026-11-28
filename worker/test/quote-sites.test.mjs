import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../../js/opencc-global.js';
import { zhProbes, enProbes, buildSearchRequest, convertCandidate, rankCandidates, searchQuoteSites, applyCandidate, slimCandidates, sourceLine } from '../../js/quote-sites.js';

const SPOKEN = '神的經綸就是神家庭的行政，在這行政裏有一個奇妙的安排，使神能將祂自己分賜到祂所揀選的人裏面。';

test('中文關鍵字：轉成簡體、每個最多 14 字、最多 3 個', () => {
  const p = zhProbes(SPOKEN);
  assert.ok(p.length >= 2 && p.length <= 3);
  assert.ok(p.every(x => x.length <= 14 && x.length >= 4));
  assert.ok(p[0].includes('经纶'), p[0]);
});
test('英文關鍵字：取 6 個字內的片語', () => {
  const p = enProbes('The economy of God is the household administration of God, which dispenses Christ into us.');
  assert.ok(p.length >= 1 && p.every(x => x.split(' ').length <= 6));
  assert.equal(buildSearchRequest({ spoken: 'The economy of God is the household administration.' }).lang, 'en');
  assert.equal(buildSearchRequest({ spoken: SPOKEN }).lang, 'zh');
});
test('簡體來源轉繁體，借着／借著都變成藉着，英文不動', () => {
  const c = convertCandidate({ lang: 'zh-Hans', book: '职事文摘 · 神圣启示', chapter: '第二十七篇 在神于基督里', text: '神的经纶是借着祂神圣的分赐而完成的。基督借著复活…' });
  assert.match(c.text, /藉着祂神聖的分賜/);
  assert.match(c.text, /基督藉着復活$/);
  assert.match(c.book, /神聖啓示|神聖啟示/);
  assert.equal(convertCandidate({ lang: 'en', book: 'CWWL', chapter: 'ch. 1', text: 'By the economy of God.' }).text, 'By the economy of God.');
});
test('排序：吻合度高的在前；重複與離題的被濾掉', () => {
  const list = [
    { source: 'a', lang: 'zh-Hans', book: 'X', chapter: '', text: '完全不相干的一段话，讲到别的事情上面去了。' },
    { source: 'a', lang: 'zh-Hans', book: 'Y', chapter: '', text: '神的经纶就是神家庭的行政，在这行政里有一个奇妙的安排，使神能将祂自己分赐到祂所拣选的人里面。' },
    { source: 'a', lang: 'zh-Hans', book: 'Y', chapter: '', text: '神的经纶就是神家庭的行政，在这行政里有一个奇妙的安排，使神能将祂自己分赐到祂所拣选的人里面。' },
    { source: 'a', lang: 'zh-Hans', book: 'Z', chapter: '', text: '神的经纶是指神家庭的行政。' },
    { source: 'a', lang: 'zh-Hans', book: 'W', chapter: '', text: '另一段没有关系的话语在这里出现了。' },
  ];
  const r = rankCandidates(SPOKEN, list);
  assert.equal(r[0].book, 'Y');
  assert.ok(r[0].score > 0.8);
  assert.equal(r.filter(x => x.book === 'Y').length, 1);
  assert.match(r[0].text, /家庭的行政/);
});
test('searchQuoteSites：送出簡體關鍵字、收到簡體候選後轉成繁體', async () => {
  let sent;
  const res = await searchQuoteSites({ spoken: SPOKEN }, { call: async (path, opt) => {
    sent = { path, opt };
    return { lang: 'zh', sources: [{ id: 'logos-rhema', name: '屬靈書報', status: 'ok', count: 1 }], candidates: [{ source: 'logos-rhema', sourceName: '屬靈書報 logos-rhema.com', book: '神圣启示的中心路线', chapter: '第二十七篇', text: '神的经纶就是神家庭的行政，借着祂神圣的分赐而完成。', lang: 'zh-Hans', url: 'https://logos-rhema.com/x' }] };
  } });
  assert.equal(sent.path, '/quote-search');
  assert.equal(sent.opt.method, 'POST');
  assert.ok(sent.opt.body.queries.length >= 2 && /经纶/.test(sent.opt.body.queries[0]));
  assert.match(res.candidates[0].text, /神的經綸就是神家庭的行政，藉着祂神聖的分賜/);
});
test('採用候選後，和一般採用一樣放進逐字稿（繁體、《書名》、『原文』）', () => {
  const cand = { source: 'logos-rhema', sourceName: '屬靈書報', book: '神聖啓示的中心路線', chapter: '第二十七篇', text: '…神的經綸就是神家庭的行政。', url: 'https://logos-rhema.com/x', score: 0.9 };
  const q = { chunk: 0, title: '神聖啓示的中心路線', spoken: SPOKEN, status: 'todo' };
  applyCandidate(q, cand);
  assert.equal(q.status, 'accepted');
  assert.equal(q.useText, '神的經綸就是神家庭的行政。');
  assert.equal(q.result.title, '神聖啓示的中心路線');
  assert.equal(q.result.where, '第二十七篇');
  assert.equal(q.result.text, q.useText);
  assert.equal(q.result.found, true);
});
test('slimCandidates 與 sourceLine', () => {
  assert.equal(slimCandidates(Array.from({ length: 12 }, () => ({ text: 'a'.repeat(3000) }))).length, 8);
  assert.equal(slimCandidates([{ text: 'a'.repeat(3000) }])[0].text.length, 1500);
  assert.match(sourceLine({ name: 'lsmchinese.org', status: 'nosearch' }), /沒有站內搜尋/);
  assert.match(sourceLine({ name: 'x', status: 'error', note: 'HTTP 403' }), /HTTP 403/);
});
