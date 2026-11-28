// 各書報網站的原文候選：產生搜尋關鍵字、呼叫後端（/quote-search）、簡轉繁（含職事用字）、排序，以及「採用」時放進逐字稿的資料。
// 不改 js/text.js，只呼叫它已有的轉換與相似度函式。
import { normalizeChinese, t2s, textLang, containment } from './text.js';

const SPLIT = /[，。、；：？！「」『』（）()《》〈〉…—－─\s,.;:!?"'“”‘’\[\]【】]+/;

/** 取 3 個搜尋片語：首段、最長段、中段（簡體中文各取前 14 字；英文各取 6 個字） */
export function zhProbes(spoken) {
  const segs = t2s(String(spoken || '')).split(SPLIT).filter(s => s.length >= 5);
  const clip = s => s.slice(0, 14);
  const pick = [];
  const add = s => { const c = s && clip(s); if (c && c.length >= 4 && !pick.includes(c)) pick.push(c); };
  if (!segs.length) { add(t2s(String(spoken || '')).replace(SPLIT, '')); return pick; }
  add(segs[0]);
  add([...segs].sort((a, b) => b.length - a.length)[0]);
  add(segs[Math.floor(segs.length / 2)]);
  return pick.slice(0, 3);
}
export function enProbes(spoken) {
  const segs = String(spoken || '').split(/[.,;:!?()"“”‘’\n—-]+/).map(s => s.trim().split(/\s+/).filter(Boolean)).filter(w => w.length >= 3);
  const clip = w => w.slice(0, 6).join(' ');
  const pick = [];
  const add = w => { const c = w && clip(w); if (c && !pick.includes(c)) pick.push(c); };
  if (!segs.length) return [String(spoken || '').trim().split(/\s+/).slice(0, 6).join(' ')].filter(Boolean);
  add(segs[0]);
  add([...segs].sort((a, b) => b.length - a.length)[0]);
  add(segs[Math.floor(segs.length / 2)]);
  return pick.slice(0, 3);
}
export function buildSearchRequest(q) {
  const spoken = String((q && q.spoken) || '');
  const lang = textLang(spoken) === 'en' ? 'en' : 'zh';
  if (lang === 'en') return { lang, queries: enProbes(spoken), question: spoken.slice(0, 200) };
  return { lang, queries: zhProbes(spoken), question: t2s(spoken).replace(/\s+/g, '').slice(0, 120) };
}

const stripEdge = s => String(s || '').replace(/^[…\s]+|[…\s]+$/g, '').trim();
/** 簡體來源 → 繁體（先 OpenCC，再套職事用字：借着／借著→藉着）；英文原樣 */
export function convertCandidate(c, { wording = true } = {}) {
  const zh = String(c.lang || '').startsWith('zh');
  const f = s => (zh ? normalizeChinese(String(s || ''), { wording }) : String(s || ''));
  return { ...c, book: f(c.book), chapter: f(c.chapter), text: f(stripEdge(c.text)), converted: zh && c.lang !== 'zh-Hant' };
}
export function scoreCandidate(spoken, text) {
  const a = containment(spoken, text), b = containment(text, spoken);
  return Math.max(a, b * 0.9);
}
/** 轉繁、算吻合度、由高到低排序；吻合度太低的捨棄（但至少留 3 筆） */
export function rankCandidates(spoken, list, { wording = true, max = 8 } = {}) {
  const conv = (list || []).filter(c => c && c.text).map(c => {
    const t = convertCandidate(c, { wording });
    return { ...t, score: Math.round(scoreCandidate(spoken, t.text) * 100) / 100 };
  });
  const seen = new Set();
  const uniq = conv.filter(c => { const k = c.source + '|' + c.text.slice(0, 40); if (seen.has(k)) return false; seen.add(k); return true; });
  uniq.sort((a, b) => b.score - a.score);
  const keep = uniq.filter(c => c.score >= 0.12);
  return (keep.length >= 3 ? keep : uniq.slice(0, 3)).slice(0, max);
}

/** 打後端搜尋，回傳 {candidates（已轉繁、排序）, sources, lang}。call 預設用 auth.js 的 api */
export async function searchQuoteSites(q, { wording = true, call } = {}) {
  const req = buildSearchRequest(q);
  if (!req.queries.length) throw new Error('這一處沒有足夠的文字可以搜尋');
  const doCall = call || (async (path, opt) => (await import('./auth.js')).api(path, opt));
  const res = await doCall('/quote-search', { method: 'POST', body: req });
  return { lang: res.lang, sources: res.sources || [], candidates: rankCandidates(q.spoken, res.candidates || [], { wording }) };
}

/** 採用候選：資料寫成和一般「採用」一樣（result.title／where／text 與 useText），逐字稿重建時照原本的流程插入 */
export function applyCandidate(q, c) {
  const text = stripEdge(c.text);
  q.result = { found: true, title: c.book || '', where: c.chapter || '', text, url: c.url || '', confidence: c.score, engine: 'site', site: c.sourceName || c.source || '' };
  q.useText = text;
  q.status = 'accepted';
  return q;
}
/** 存進專案的精簡版（不含多餘欄位，最多 8 筆、每筆文字 1500 字內） */
export function slimCandidates(list) {
  return (list || []).slice(0, 8).map(c => ({ source: c.source, sourceName: c.sourceName, book: c.book, chapter: c.chapter, text: String(c.text || '').slice(0, 1500), lang: c.lang, url: c.url, partial: !!c.partial, score: c.score, kind: c.kind }));
}
export function sourceLine(s) {
  const name = s.name || s.id;
  if (s.status === 'ok') return `${name}：${s.count} 段`;
  if (s.status === 'empty') return `${name}：沒有符合的段落`;
  if (s.status === 'error') return `${name}：這次連不上（${s.note || '錯誤'}）`;
  if (s.status === 'nosearch') return `${name}：沒有站內搜尋，請手動查`;
  return `${name}：略過（${s.note || ''}）`;
}
