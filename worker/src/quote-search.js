// 原文候選搜尋：由後端到各書報網站抓搜尋結果頁，抽出書名、篇章與原文段落，交給前台轉繁體顯示。
// 只連固定的幾個網站（不接受使用者給的網址），結果快取一天，每人每 10 分鐘有次數上限。
import { json, err } from './http.js';

export const UA = 'Mozilla/5.0 (compatible; recovery-transcript-quote/1.0; +https://isaiahovercomer.github.io/recovery-transcript/)';
const FETCH_TIMEOUT = 12000;
const MAX_BYTES = 2 * 1024 * 1024;
const TEXT_MAX = 1500;
const CACHE_TTL = 86400;
const RATE_MAX = 40;
const RATE_WINDOW = 10 * 60 * 1000;

export const SOURCES = {
  'logos-rhema': { name: '屬靈書報 logos-rhema.com', lang: 'zh', home: 'https://logos-rhema.com/' },
  bibletool: { name: '職事書報真理檢索 bibletool.online', lang: 'zh', home: 'https://bibletool.online/truthSearch/' },
  ministrybooks: { name: 'LSM Online Publications ministrybooks.org', lang: 'en', home: 'https://www.ministrybooks.org/search/' },
  bibleread: { name: 'Bible Read bibleread.online（恢復本英文聖經）', lang: 'en', home: 'https://bibleread.online/bible-search-symphony/' },
};
export const NO_SEARCH = {
  'lsmchinese.org': '該站是靜態書頁目錄，沒有站內搜尋，也沒有可查詢的全文索引（robots 還禁止 /life-study-index），只能手動翻書。',
};

/* ---------------- 文字工具 ---------------- */
export function decodeEntities(s) {
  return String(s || '')
    .replace(/&#(\d+);/g, (_, n) => { const c = Number(n); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ''; })
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => { const c = parseInt(n, 16); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ''; })
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&mdash;/g, '—').replace(/&ndash;/g, '–').replace(/&hellip;/g, '…').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
}
export function stripTags(html) {
  return decodeEntities(String(html || '')
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/gi, '')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ''))
    .replace(/[ \t\u00a0\u3000]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{2,}/g, '\n').trim();
}
const oneLine = s => stripTags(s).replace(/\s+/g, ' ').trim();
const normKey = s => String(s || '').replace(/[\s\u3000，。、；：？！「」『』（）()《》〈〉…─—－\-.,;:!?"'“”‘’~～\[\]【】]/g, '').toLowerCase();
function bigrams(s) { const a = []; for (let i = 0; i < s.length - 1; i++) a.push(s.slice(i, i + 2)); return a; }
export function overlap(needle, hay) {
  const n = bigrams(normKey(needle)); if (!n.length) return 0;
  const h = new Set(bigrams(normKey(hay)));
  let hit = 0; for (const g of n) if (h.has(g)) hit++;
  return hit / n.length;
}
/** 太長的段落：以命中處為中心截一段，盡量在句號處切開 */
export function clipAround(text, needle, max = TEXT_MAX) {
  const t = String(text || '');
  if (t.length <= max) return t;
  const key = normKey(needle).slice(0, 6);
  let at = 0;
  if (key) { const i = t.indexOf(String(needle).slice(0, 4)); if (i > 0) at = i; }
  let start = Math.max(0, at - Math.floor(max / 4));
  const back = t.slice(0, start).search(/[。！？][^。！？]*$/);
  if (back >= 0 && start - back < 200) start = back + 1;
  let end = Math.min(t.length, start + max);
  const tail = t.slice(start, end);
  const cut = Math.max(tail.lastIndexOf('。'), tail.lastIndexOf('！'), tail.lastIndexOf('？'));
  if (end < t.length && cut > max * 0.5) end = start + cut + 1;
  return (start > 0 ? '…' : '') + t.slice(start, end).trim() + (end < t.length ? '…' : '');
}

/* ---------------- 網路：逾時、大小上限、快取、次數限制 ---------------- */
export async function fetchLimited(url, { method = 'GET', headers = {}, body, fetchImpl = fetch, timeoutMs = FETCH_TIMEOUT, jar } = {}) {
  const u = new URL(url);
  const ok = ['logos-rhema.com', 'bibletool.online', 'ministrybooks.org', 'www.ministrybooks.org', 'bibleread.online'];
  if (u.protocol !== 'https:' || !ok.includes(u.hostname)) throw new Error('不在允許的網站清單內');
  const h = { 'user-agent': UA, 'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8', ...headers };
  if (jar && jar.size) h.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { method, headers: h, body, signal: ac.signal, redirect: 'follow' });
    if (jar) {
      const sc = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [res.headers.get('set-cookie') || ''].filter(Boolean);
      for (const c of sc) { const m = String(c).match(/^([^=;\s]+)=([^;]*)/); if (m) jar.set(m[1], m[2]); }
    }
    return res;
  } finally { clearTimeout(timer); }
}
async function readTextLimited(res, max = MAX_BYTES) {
  const reader = res.body && res.body.getReader ? res.body.getReader() : null;
  if (!reader) return (await res.text()).slice(0, max);
  const chunks = []; let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length; chunks.push(value);
    if (n > max) { try { await reader.cancel(); } catch {} break; }
  }
  const all = new Uint8Array(Math.min(n, max + 65536));
  let o = 0; for (const c of chunks) { all.set(c.subarray(0, Math.max(0, all.length - o)), o); o += c.length; if (o >= all.length) break; }
  return new TextDecoder('utf-8').decode(all);
}
export async function getHtml(url, opts = {}) {
  const res = await fetchLimited(url, opts);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return readTextLimited(res);
}

async function cached(key, fn, { cacheApi = globalThis.caches && globalThis.caches.default } = {}) {
  const url = 'https://quote-cache.invalid/' + encodeURIComponent(key);
  if (cacheApi) {
    try { const hit = await cacheApi.match(url); if (hit) return await hit.json(); } catch {}
  }
  const v = await fn();
  if (cacheApi && v && !v.error) {
    try { await cacheApi.put(url, new Response(JSON.stringify(v), { headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${CACHE_TTL}` } })); } catch {}
  }
  return v;
}

const rate = new Map();
export function rateOk(userId, now = Date.now()) {
  const arr = (rate.get(userId) || []).filter(t => now - t < RATE_WINDOW);
  if (arr.length >= RATE_MAX) { rate.set(userId, arr); return false; }
  arr.push(now); rate.set(userId, arr);
  if (rate.size > 500) for (const [k, v] of rate) if (!v.some(t => now - t < RATE_WINDOW)) rate.delete(k);
  return true;
}
export const _resetRate = () => rate.clear();

/* ---------------- logos-rhema.com（簡體） ---------------- */
export function logosSearchUrl(q) {
  return 'https://logos-rhema.com/index/ss?sel=6&type=99&single=1&scopes=all&keywords=' + encodeURIComponent(q);
}
export function parseLogosSearch(html) {
  const out = [];
  const re = /<a href="([^"]+)" class="item" data-result-source="([^"]*)">([\s\S]*?)<\/a>/g;
  let m;
  while ((m = re.exec(html))) {
    const t = /class="search-result-title">([\s\S]*?)<\/span><\/div>/.exec(m[3]);
    const d = /<div class="description">([\s\S]*?)<\/div>/.exec(m[3]);
    out.push({ href: decodeEntities(m[1]).replace(/#.*$/, ''), kind: decodeEntities(m[2]), title: t ? oneLine(t[1]) : '', desc: d ? oneLine(d[1]) : '' });
  }
  return out;
}
/** 從文章頁取出：書名（h1）、各篇標題（h2–h6）、段落（p 與 div.O\d）；回傳含關鍵句的整段 */
export function parseLogosArticle(html, needles, snippet = '') {
  const body = String(html || '').replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/gi, '');
  const book = (/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(body) || [])[1];
  const re = /<h([2-6])[^>]*>([\s\S]*?)<\/h\1>|<p[^>]*>([\s\S]*?)<\/p>|<div class="O\d*"[^>]*>([\s\S]*?)<\/div>/g;
  let m, heading = ''; const paras = [];
  while ((m = re.exec(body))) {
    if (m[2] != null) { heading = oneLine(m[2]); continue; }
    const text = oneLine(m[3] != null ? m[3] : m[4]);
    if (text.length >= 8) paras.push({ heading, text });
  }
  const ns = (needles || []).map(normKey).filter(Boolean);
  const sn = String(snippet || '').replace(/^[…\.\s]+|[…\.\s]+$/g, '');
  let best = null, bestScore = 0;
  for (const p of paras) {
    const k = normKey(p.text);
    let s = 0;
    for (const n of ns) if (n && k.includes(n)) s += 10 + Math.min(n.length, 20) / 10;
    if (sn) s += overlap(sn, p.text) * 5;
    if (s > bestScore) { bestScore = s; best = p; }
  }
  if (!best || bestScore < 5) return null;
  return { book: book ? oneLine(book) : '', chapter: best.heading, text: clipAround(best.text, ns[0] || sn), score: bestScore };
}
async function searchLogos(queries, deps) {
  const { getHtmlImpl = getHtml } = deps || {};
  const found = [];
  let used = '';
  for (const q of queries.slice(0, 3)) {
    const html = await cached('logos:s:' + q, async () => ({ html: await getHtmlImpl(logosSearchUrl(q)) })).then(v => v.html);
    const items = parseLogosSearch(html).filter(x => x.kind !== '整本书');
    if (items.length) { found.push(...items); used = q; break; }
  }
  const out = [];
  const bibles = found.filter(x => x.kind === '恢复本圣经').slice(0, 3);
  for (const b of bibles) {
    const ref = /^(.+?)\s+(\d+:\d+)$/.exec(b.title);
    out.push({ book: '恢复本圣经', chapter: b.title, text: b.desc, lang: 'zh-Hans', url: abs('https://logos-rhema.com', b.href), query: used, partial: false, kind: 'bible', ref: ref ? ref[0] : b.title });
  }
  const arts = found.filter(x => x.kind !== '恢复本圣经' && /\.html?$|\/\d+-\d+$/.test(x.href.split('?')[0])).slice(0, 4);
  const pages = await Promise.allSettled(arts.map(a => cached('logos:a:' + a.href + '|' + used, async () => {
    const html = await getHtmlImpl(abs('https://logos-rhema.com', a.href));
    return parseLogosArticle(html, [used], a.desc) || { none: true };
  })));
  arts.forEach((a, i) => {
    const r = pages[i].status === 'fulfilled' ? pages[i].value : null;
    if (r && !r.none) out.push({ book: r.book || a.title.split(' · ')[0], chapter: r.chapter, text: r.text, lang: 'zh-Hans', url: abs('https://logos-rhema.com', a.href), query: used, partial: r.text.endsWith('…') || r.text.startsWith('…'), kind: 'book' });
    else if (a.desc && normKey(a.desc).includes(normKey(used))) out.push({ book: a.title, chapter: '', text: a.desc.replace(/^…/, ''), lang: 'zh-Hans', url: abs('https://logos-rhema.com', a.href), query: used, partial: true, kind: 'snippet' });
  });
  return out;
}
function abs(base, href) { try { return new URL(href, base).toString(); } catch { return base; } }

/* ---------------- bibletool.online 真理檢索（簡體；SSE） ---------------- */
export function parseSseEvents(text) {
  const out = [];
  for (const blk of String(text || '').split(/\n\n+/)) {
    const ev = /^event: (.+)$/m.exec(blk), da = /^data: (.*)$/m.exec(blk);
    if (ev) { let d = null; try { d = da ? JSON.parse(da[1]) : null; } catch {} out.push({ event: ev[1].trim(), data: d }); }
  }
  return out;
}
export function bibletoolCandidates(items) {
  return (items || []).filter(it => it && typeof it.text === 'string' && it.text.trim().length >= 30).slice(0, 6).map(it => ({
    book: oneLine(it.bookName || it.title || ''),
    chapter: oneLine(it.messageName || '') + (it.heading && it.heading !== it.messageName && !String(it.text).trim().startsWith(oneLine(it.heading).slice(0, 12)) ? '｜' + oneLine(it.heading) : ''),
    text: clipAround(it.text.trim(), ''),
    lang: 'zh-Hans', url: SOURCES.bibletool.home, partial: !!it.excerpt || it.text.length >= 1190, kind: 'retrieval',
  }));
}
async function searchBibletool(question, deps) {
  const { fetchImpl = fetch } = deps || {};
  const jar = new Map();
  const page = await getHtml('https://bibletool.online/truthSearch/', { jar, fetchImpl });
  const csrf = (/name="csrf-token" content="([0-9a-f]+)"/.exec(page) || [])[1];
  if (!csrf) throw new Error('取不到 CSRF 權杖');
  const post = await fetchLimited('https://bibletool.online/truthSearch/api/questions', { method: 'POST', jar, fetchImpl, headers: { 'content-type': 'application/json', 'x-csrf-token': csrf }, body: JSON.stringify({ question }) });
  const info = await post.json().catch(() => ({}));
  if (!post.ok || !info.id) throw new Error('提問被拒絕（HTTP ' + post.status + '）');
  const ev = await fetchLimited(`https://bibletool.online/truthSearch/api/questions/${encodeURIComponent(info.id)}/events?after=0`, { jar, fetchImpl, headers: { accept: 'text/event-stream' }, timeoutMs: 20000 });
  let buf = '', items = null;
  const reader = ev.body.getReader(), dec = new TextDecoder();
  const t0 = Date.now();
  try {
    while (Date.now() - t0 < 20000) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const evs = parseSseEvents(buf.replace(/\n\n$/, '\n\n'));
      const c = evs.find(e => e.event === 'citations' && e.data);
      if (c) { items = c.data.items || []; break; }
      if (evs.some(e => e.event === 'error' || e.event === 'done')) break;
      if (buf.length > MAX_BYTES) break;
    }
  } finally { try { await reader.cancel(); } catch {} }
  // 已拿到相關原文，就取消這次提問，不讓對方多算後面的 AI 回答
  fetchLimited(`https://bibletool.online/truthSearch/api/questions/${encodeURIComponent(info.id)}`, { method: 'DELETE', jar, fetchImpl, headers: { 'x-csrf-token': csrf }, timeoutMs: 5000 }).catch(() => {});
  return bibletoolCandidates(items || []);
}

/* ---------------- ministrybooks.org（英文） ---------------- */
export function parseMinistryResults(html) {
  const sess = (/id="search_sess" value="([0-9a-f]+)"/.exec(html) || [])[1] || '';
  const items = [];
  const re = /<li class="accordion-item[^"]*"[\s\S]*?data-content="([A-Za-z0-9]+)"[\s\S]*?<a href="#" class="accordion-title">([\s\S]*?)<\/a>/g;
  let m;
  while ((m = re.exec(html))) {
    const title = oneLine(m[2]).replace(/\s*\[\d+ hits?\]\s*$/, '');
    const hits = Number((/\[(\d+) hits?\]/.exec(stripTags(m[2])) || [])[1] || 0);
    items.push({ key: m[1], title, hits });
  }
  return { sess, items };
}
export function parseMinistrySnippets(html) {
  const out = [];
  const re = /<input[^>]*name='summarise_snippets\[\]'[^>]*value='[^']*'>([\s\S]*?)(?=<input[^>]*name='summarise_snippets|$)/g;
  let m;
  while ((m = re.exec(html))) {
    let t = oneLine(m[1]).replace(/\s*Sign in to Read More\s*$/i, '').replace(/\s+([.,;:!?])/g, '$1');
    const pg = /^p\. (\S+?):\s*/.exec(t);
    if (pg) t = t.slice(pg[0].length);
    if (t.length >= 20) out.push({ page: pg ? pg[1] : '', text: t });
  }
  return out;
}
export function splitMinistryTitle(title) {
  const m = /^(.*?[",”])\s*((?:ch|msg|sec)\. [\s\S]*)$/.exec(title);
  return m ? { book: m[1].trim().replace(/[,]$/, ''), chapter: m[2].trim() } : { book: title, chapter: '' };
}
async function searchMinistry(queries, deps) {
  const { fetchImpl = fetch } = deps || {};
  const q = queries[0];
  const jar = new Map();
  const res = await fetchLimited('https://www.ministrybooks.org/search/', { method: 'POST', jar, fetchImpl, headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ menu_quick_search: 'true', term: q }).toString() });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const html = await readTextLimited(res);
  const { sess, items } = parseMinistryResults(html);
  if (!sess || !items.length) return [];
  const top = items.sort((a, b) => b.hits - a.hits).slice(0, 3);
  const snips = await Promise.allSettled(top.map(it => fetchLimited('https://www.ministrybooks.org/search/utils/search_ajax_print_accordion_content.php', { method: 'POST', jar: new Map(jar), fetchImpl, headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ content_key: it.key, search_sess: sess }).toString() }).then(r => readTextLimited(r))));
  const out = [];
  top.forEach((it, i) => {
    if (snips[i].status !== 'fulfilled') return;
    const { book, chapter } = splitMinistryTitle(it.title);
    const list = parseMinistrySnippets(snips[i].value).map(s => ({ ...s, score: overlap(q, s.text) })).sort((a, b) => b.score - a.score).slice(0, 2);
    for (const s of list) out.push({ book, chapter: chapter + (s.page ? `（p. ${s.page}）` : ''), text: s.text, lang: 'en', url: SOURCES.ministrybooks.home, partial: true, kind: 'snippet' });
  });
  return out;
}

/* ---------------- bibleread.online（英文恢復本聖經） ---------------- */
export function bibleVerseText(html) {
  return oneLine(String(html || '').replace(/<sup[^>]*>[\s\S]*?<\/sup>/gi, ''));
}
async function searchBibleread(queries, deps) {
  const { fetchImpl = fetch } = deps || {};
  for (const q of queries.slice(0, 2)) {
    const res = await fetchLimited('https://bibleread.online/api/verses/find?query=' + encodeURIComponent(q), { fetchImpl, headers: { accept: 'application/json', 'x-requested-with': 'XMLHttpRequest' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const d = JSON.parse(await readTextLimited(res));
    const list = Array.isArray(d) ? d : d.resultCollection || [];
    if (list.length) return list.slice(0, 4).map(v => ({ book: 'The Bible — Recovery Version', chapter: `v. ${v.number}`, text: bibleVerseText(v.text), lang: 'en', url: SOURCES.bibleread.home, partial: false, kind: 'bible' }));
  }
  return [];
}

/* ---------------- 彙整 ---------------- */
export function cleanQueries(list, max = 3, len = 60) {
  const seen = new Set(), out = [];
  for (const x of Array.isArray(list) ? list : []) {
    const s = String(x || '').replace(/\s+/g, ' ').trim().slice(0, len);
    if (s.length >= 2 && !seen.has(s)) { seen.add(s); out.push(s); }
    if (out.length >= max) break;
  }
  return out;
}
export async function runQuoteSearch({ lang, queries, question }, deps = {}) {
  const qs = cleanQueries(queries);
  if (!qs.length) throw Object.assign(new Error('沒有可搜尋的關鍵字'), { status: 400 });
  const q2 = String(question || qs[0]).replace(/\s+/g, ' ').trim().slice(0, 300);
  const jobs = lang === 'en'
    ? { ministrybooks: () => searchMinistry(qs, deps), bibleread: () => searchBibleread(qs, deps) }
    : { 'logos-rhema': () => searchLogos(qs, deps), bibletool: () => searchBibletool(q2, deps) };
  const ids = Object.keys(jobs);
  const settled = await Promise.allSettled(ids.map(id => cached(`${id}:${id === 'bibletool' ? q2 : qs.join('|')}`, async () => ({ list: await jobs[id]() }), deps).then(v => v.list)));
  const candidates = [], sources = [];
  ids.forEach((id, i) => {
    const r = settled[i], src = SOURCES[id];
    if (r.status === 'fulfilled') {
      for (const c of r.value) candidates.push({ source: id, sourceName: src.name, ...c });
      sources.push({ id, name: src.name, status: r.value.length ? 'ok' : 'empty', count: r.value.length, url: src.home });
    } else sources.push({ id, name: src.name, status: 'error', count: 0, url: src.home, note: String(r.reason && r.reason.message || r.reason).slice(0, 120) });
  });
  for (const id of Object.keys(SOURCES).filter(x => !ids.includes(x))) sources.push({ id, name: SOURCES[id].name, status: 'skipped', count: 0, url: SOURCES[id].home, note: lang === 'en' ? '中文站，這段是英文' : '英文站，這段是中文' });
  for (const [host, note] of Object.entries(NO_SEARCH)) sources.push({ id: host, name: host, status: 'nosearch', count: 0, url: 'https://www.' + host + '/', note });
  return { lang, candidates, sources };
}

export async function handleQuoteSearch(req, env, user, deps = {}) {
  if (!user) return err('還沒有登入', 401, { code: 'login' });
  if (user.status !== 'approved') return err(user.status === 'disabled' ? '你的帳號已被停用' : '等待管理者核准後才能使用', 403, { code: user.status });
  if (!rateOk(user.id)) return err('原文搜尋太頻繁，請等幾分鐘再試', 429);
  let body;
  try { body = await req.json(); } catch { return err('內容格式不正確'); }
  const lang = body && body.lang === 'en' ? 'en' : 'zh';
  try { return json(await runQuoteSearch({ lang, queries: body && body.queries, question: body && body.question }, deps)); }
  catch (e) { return err(e.message || '原文搜尋失敗', e.status || 502); }
}
