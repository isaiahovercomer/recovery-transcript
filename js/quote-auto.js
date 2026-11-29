// 自動核對宣讀的書報（純函式，前台與後端 Worker 共用；不碰 DOM、不連網）
// 原則：逐字稿「分段」那一版（p.stages.para）永遠不動；採用出版原文只發生在衍生的「書報核對」版本（p.stages.quote），
// 而且只換掉被判定為宣讀的那一段口述，其他字一個都不會少；口述原文（q.spoken）一直保留，隨時可以還原。
import { containment, textLang } from './text.js';

/** 吻合度 ≥ 這個值：直接採用出版原文（吻合度＝口述與原文「雙向」都對得上的程度，見 fitScore） */
export const QUOTE_AUTO_HIGH = 0.75;
/** 吻合度 < 這個值：視為不是同一段，維持口述；介於兩者之間是「灰色地帶」：也維持口述，但標出來讓人手動決定 */
export const QUOTE_AUTO_LOW = 0.45;
/** 口述太短（中文不到 12 字、英文不到 6 個字）無法可靠比對，不自動採用 */
export const QUOTE_AUTO_MIN_ZH = 12;
export const QUOTE_AUTO_MIN_EN = 6;
/** 一篇最多自動核對幾處（其餘留給手動） */
export const QUOTE_AUTO_MAX = 60;

const stripWs = s => String(s || '').replace(/\s+/g, '');
/** 分段後文字可能多了換行，這裏用「忽略空白」的方式找回原片段（回傳在 text 裏實際的寫法） */
export function findLoose(text, frag) {
  if (!frag) return null;
  if (text.includes(frag)) return frag;
  const pat = frag.replace(/\s+/g, '').split('').map(c => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*');
  if (!pat) return null;
  const m = text.match(new RegExp(pat)); return m ? m[0] : null;
}

const enWords = s => String(s || '').toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9']+/g, ' ').trim().split(' ').filter(Boolean);
function wordBigramContainment(p, w) {
  const a = enWords(p), b = enWords(w);
  if (a.length < 2 || b.length < 2) return 0;
  const bag = new Map();
  for (let i = 0; i < b.length - 1; i++) { const g = b[i] + ' ' + b[i + 1]; bag.set(g, (bag.get(g) || 0) + 1); }
  let hit = 0;
  for (let i = 0; i < a.length - 1; i++) { const g = a[i] + ' ' + a[i + 1]; const c = bag.get(g); if (c) { hit++; bag.set(g, c - 1); } }
  return hit / (a.length - 1);
}
/**
 * 口述 vs 原文的吻合度。cov＝口述有多少比例出現在原文；rev＝原文有多少比例出現在口述；fit＝兩者較小的那個。
 * 取較小的原因：只有「口述」和「要換進去的原文」差不多長、差不多內容時，換進去才不會多出或漏掉字。
 * 中文用字的雙字組；英文用「單字」的雙字組（用字母雙字組會讓不相干的長文章也得到很高的分數）。
 */
export function fitScore(spoken, text) {
  const en = textLang(spoken) === 'en';
  const f = en ? wordBigramContainment : containment;
  const cov = f(spoken, text), rev = f(text, spoken);
  return { lang: en ? 'en' : 'zh', cov: Math.round(cov * 100) / 100, rev: Math.round(rev * 100) / 100, fit: Math.round(Math.min(cov, rev) * 100) / 100 };
}
const longEnough = spoken => (textLang(spoken) === 'en' ? enWords(spoken).length >= QUOTE_AUTO_MIN_EN : stripWs(spoken).length >= QUOTE_AUTO_MIN_ZH);

/** 這一處還沒有人核對過、也沒被自動核對過 */
export const needsAutoQuote = q => !!q && q.status === 'todo' && !q.auto && !!q.spoken;

/**
 * 判斷一處書報：candidates 是已轉繁、算過分數的候選（至少要有 text）。
 * 回傳 { decision: 'adopt'|'gray'|'low'|'none', fit, cov, rev, best, reason }
 */
export function judgeQuote(q, candidates, { paraText = null } = {}) {
  const list = (candidates || []).filter(c => c && c.text);
  if (!list.length) return { decision: 'none', fit: 0, cov: 0, rev: 0, best: null, reason: '各網站都沒有找到相符的段落' };
  const scored = list.map(c => ({ c, ...fitScore(q.spoken, c.text) }));
  const top = scored.reduce((a, b) => (b.fit > a.fit ? b : a));
  const base = { fit: top.fit, cov: top.cov, rev: top.rev, best: top.c };
  const pct = x => Math.round(x * 100) + '%';
  if (!longEnough(q.spoken)) return { ...base, decision: top.fit >= QUOTE_AUTO_LOW ? 'gray' : 'low', reason: '宣讀的內容太短，無法可靠比對，維持口述' };
  if (top.fit >= QUOTE_AUTO_HIGH) {
    if (paraText != null && !findLoose(paraText, q.spoken)) return { ...base, decision: 'gray', reason: '吻合度夠高，但在逐字稿裡找不到這段口述的位置，維持口述' };
    return { ...base, decision: 'adopt', reason: `吻合 ${pct(top.fit)}，採用出版原文` };
  }
  // 口述幾乎整段都在原文裏，但原文長很多：講者可能只念了一部分，換進去會多出沒念的字，所以不自動換
  const wide = scored.reduce((a, b) => (b.cov > a.cov ? b : a));
  if (wide.cov >= QUOTE_AUTO_HIGH && wide.rev < QUOTE_AUTO_HIGH) {
    return { fit: wide.fit, cov: wide.cov, rev: wide.rev, best: wide.c, decision: 'gray', reason: `口述有 ${pct(wide.cov)} 在原文裡，但原文比宣讀的長（只對上 ${pct(wide.rev)}），可能只念了一部分，維持口述` };
  }
  if (top.fit >= QUOTE_AUTO_LOW) return { ...base, decision: 'gray', reason: `吻合 ${pct(top.fit)}，不夠高，維持口述；可手動採用` };
  return { ...base, decision: 'low', reason: `吻合只有 ${pct(top.fit)}，維持口述` };
}

/** 各狀態的筆數：autoAdopted 已自動採用；kept 自動核對後維持口述（含還原的）；gray 其中吻合度中等的；pending 還沒核對；manual 手動處理過的 */
export function quoteAutoSummary(qs) {
  const s = { total: 0, autoAdopted: 0, kept: 0, gray: 0, pending: 0, manual: 0, checked: 0 };
  for (const q of qs || []) {
    s.total++;
    if (q.auto) {
      s.checked++;
      if (q.auto.decision === 'adopt' && q.status === 'accepted') s.autoAdopted++;
      else if (q.status === 'accepted' || q.status === 'found' || q.status === 'notfound') s.manual++;
      else { s.kept++; if (q.auto.decision === 'gray' && q.status === 'todo') s.gray++; }
    } else if (q.status === 'todo') s.pending++;
    else s.manual++;
  }
  return s;
}
/** 「已自動採用 N 處，M 處維持口述」一句話；沒有自動核對過就回空字串 */
export function quoteAutoLine(qs) {
  const s = quoteAutoSummary(qs);
  if (!s.checked) return '';
  return `已自動採用 ${s.autoAdopted} 處出版原文，${s.kept} 處維持口述${s.gray ? `（其中 ${s.gray} 處吻合度中等，可手動採用）` : ''}${s.pending ? `；還有 ${s.pending} 處沒核對` : ''}`;
}

/** 還原一處自動採用：回到口述（口述原文一直都在 q.spoken） */
export function restoreSpoken(q) {
  if (q) q.status = 'rejected';
  return q;
}
/** 把所有「自動採用」的還原成口述，回傳還原幾處 */
export function restoreAllAuto(qs) {
  let n = 0;
  for (const q of qs || []) if (q.auto && q.auto.decision === 'adopt' && q.status === 'accepted') { restoreSpoken(q); n++; }
  return n;
}

/**
 * 後端傳來某一段的書報資料時，和這台裝置原有的合併：
 * 這台裝置上「手動核對過」的（有狀態、不是自動核對的）且口述相同的，保留手動的結果，不被後端的覆蓋。
 */
export function mergeServerQuotes(oldList, chunk, incoming) {
  const old = oldList || [];
  const others = old.filter(q => q.chunk !== chunk);
  const mine = old.filter(q => q.chunk === chunk);
  const merged = (incoming || []).map(nq => {
    const m = mine.find(o => o.spoken === nq.spoken && o.status !== 'todo' && !o.auto);
    return m || nq;
  });
  return others.concat(merged);
}

/**
 * 重建某一段的「書報核對」版本：從分段稿出發，只把被採用的那段口述換成出版原文。
 * blockOf(q, text)＝出版原文的排版；回傳 { text, used:[{ q, key, block }] }
 */
export function buildQuoteChunk(para, quotes, blockOf) {
  let t = para;
  const used = [];
  for (const q of quotes || []) {
    if (q.status !== 'accepted') continue;
    const key = findLoose(t, q.spoken);
    if (!key) continue;
    const block = blockOf(q, q.useText || (q.result && q.result.text) || '');
    t = t.replace(key, block);
    used.push({ q, key, block });
  }
  return { text: t.replace(/\n{3,}/g, '\n\n').trim(), used };
}
/** 完整性檢查：拿掉換進去的原文、也拿掉被換掉的口述之後，「書報核對」版本和分段稿必須一字不差（忽略空白） */
export function quoteChunkIntact(para, built) {
  let a = stripWs(para), b = stripWs(built.text);
  for (const u of built.used) {
    const k = stripWs(u.key), bl = stripWs(u.block);
    if (!a.includes(k) || !b.includes(bl)) return false;
    a = a.replace(k, ''); b = b.replace(bl, '');
  }
  return a === b;
}
