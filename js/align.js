// 第 4 步合併對齊（v0.28 重新設計，v0.30.8 起自動對齊不再產生「未念到」）：
//   1. 口說綱目編號（一大點／第二個中點／羅馬數字三／subpoint a…）一念到就直接對上，不看文字像不像。
//   2. 沒念編號時用「模糊比對」：內容詞大致相同就算（同義改寫、翻譯用字不同都可），經節出處（歌二8＝Song 2:8）對得上加分。
//   3. 順序一定由前往後。每一點都放在前後已定點之間；沒有高比例符合時，改放範圍內最相近的段落開頭（不切斷段落），信心低就標低百分比。只有使用者手動選「這點沒有念到」才會未對上。
//   4. 標題高度符合時，口說編號不一致（例如綱要是「二」、講者說「第四中點」）不得因此放棄。
import { containment, REF_RE } from './text.js';
import { ZH_FULL_REF_RE } from './zh-refs.js';
import { ZH_CAP_TOKEN, parseZhCap } from './zh-cap-num.js';
import { contentFeatures, EMPTY_FEATURES, featureWeight, fuzzyCoverage, extractAnyRefs, refsOverlap } from './align-fuzzy.js';

/** 口說命中該點的層級＋序號時的基礎加分，足以單獨通過預設門檻 0.7 */
export const SPOKEN_ANCHOR_SCORE = 0.9;

const SP = String.raw`[\s　]*`;
const ZH_CAP = ZH_CAP_TOKEN;
const GE = String.raw`(?:[個个]${SP})?`;
const ZH_PLAIN = String.raw`(?:[一二三四五六七八九]十[一二三四五六七八九]?|十[一二三四五六七八九]|[一二三四五六七八九十])`;
const EN_ORD = String.raw`(?:twentieth|nineteenth|eighteenth|seventeenth|sixteenth|fifteenth|fourteenth|thirteenth|twelfth|eleventh|tenth|ninth|eighth|seventh|sixth|fifth|fourth|third|second|first|\d{1,2}(?:st|nd|rd|th))`;
const EN_CARD = String.raw`(?:twenty[\s-]?one|twenty|nineteen|eighteen|seventeen|sixteen|fifteen|fourteen|thirteen|twelve|eleven|ten|nine|eight|seven|six|five|four|three|two|one)`;
const ROMAN = String.raw`(?:XXX|XX[IVX]|X[IVX]{0,3}|IX|IV|VI{0,3}|I{1,3}|xxx|xx[ivx]|x[ivx]{0,3}|ix|iv|vi{0,3}|i{1,3})`;
const ARABIC = String.raw`\d{1,2}`;
const NUM = String.raw`(?:${ZH_CAP}|${ZH_PLAIN}|${EN_ORD}|${EN_CARD}|${ROMAN}|${ARABIC})`;

const ZH_PLAIN_MAP = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
const EN_WORD = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  twentyone: 21,
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
  eleventh: 11, twelfth: 12, thirteenth: 13, fourteenth: 14, fifteenth: 15, sixteenth: 16, seventeenth: 17, eighteenth: 18, nineteenth: 19, twentieth: 20,
};

/** 全形英數轉半形，簡體「点／罗马／数字」轉成對齊用的繁體標記 */
export function normalizeSpoken(text) {
  return String(text || '')
    .replace(/[ａ-ｚＡ-Ｚ０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/点/g, '點')
    .replace(/罗马/g, '羅馬')
    .replace(/数字/g, '數字');
}

function parseRoman(s) {
  const t = String(s || '').toUpperCase();
  if (!t || /[^IVXL]/.test(t)) return null;
  const val = { I: 1, V: 5, X: 10, L: 50 };
  let n = 0;
  for (let i = 0; i < t.length; i++) {
    const a = val[t[i]], b = val[t[i + 1]] || 0;
    n += a < b ? -a : a;
  }
  return n >= 1 && n <= 39 ? n : null;
}

function parseZhPlain(s) {
  const t = String(s || '');
  if (!t || /兩|两/.test(t)) return null;
  if (t === '十') return 10;
  const shi = t.indexOf('十');
  if (shi >= 0) {
    const tens = shi === 0 ? 1 : ZH_PLAIN_MAP[t[0]];
    if (!tens) return null;
    const onesPart = t.slice(shi + 1);
    const ones = onesPart ? ZH_PLAIN_MAP[onesPart] : 0;
    if (ones == null) return null;
    return tens * 10 + ones;
  }
  return ZH_PLAIN_MAP[t] || null;
}

function parseEnWord(s) {
  const t = String(s || '').toLowerCase().replace(/[\s-]+/g, '');
  if (EN_WORD[t]) return EN_WORD[t];
  const ord = t.match(/^(\d{1,2})(?:st|nd|rd|th)$/);
  return ord ? +ord[1] : null;
}

/** 把口說或標號裏的數字／字母讀成 1-based 序號；無法辨識則回 null */
/** A–Z／a–z 轉成第幾個字母（A／a＝1）。中點、第四層用這個，避免把 I 當成第九個字母。 */
export function parseLetterNumber(raw) {
  const s = normalizeSpoken(String(raw || '')).trim();
  if (!/^[A-Za-z]$/.test(s)) return null;
  return s.toUpperCase().charCodeAt(0) - 64;
}

export function parseSpokenNumber(raw) {
  const s = normalizeSpoken(String(raw || '')).trim();
  if (!s) return null;
  if (/^\d{1,2}$/.test(s)) {
    const n = +s;
    return n >= 1 && n <= 39 ? n : null;
  }
  return parseZhCap(s) || parseZhPlain(s) || parseEnWord(s) || parseRoman(s);
}

const TRAIL_SCRIPTURE = /^(?:[章節書篇卷]|：|:)/;

/** 從綱要點的層級與標號還原 {level, n} */
export function pointOrdinal(pt) {
  const level = pt && (pt.level | 0);
  if (!level) return null;
  let lab = normalizeSpoken(String((pt && pt.label) || '')).trim();
  lab = lab.replace(/[．.。、,，)）]+$/u, '').replace(/^[（(]+/u, '');
  if (!lab) return null;
  let n = null;
  if (level === 1) n = parseZhCap(lab) || parseRoman(lab) || parseSpokenNumber(lab);
  else if (level === 2) n = parseZhPlain(lab) || parseLetterNumber(lab);
  else if (level === 3) n = /^\d{1,2}$/.test(lab) ? +lab : parseSpokenNumber(lab);
  else if (level === 4) n = parseLetterNumber(lab);
  else n = parseSpokenNumber(lab) || parseLetterNumber(lab);
  return n >= 1 ? { level, n } : null;
}

const RULES = [
  // 大點（level 1）——較具體的寫法放前面
  { level: 1, re: new RegExp(String.raw`第${SP}(${NUM})${SP}${GE}大${SP}點`, 'g') },
  { level: 1, re: new RegExp(String.raw`(${NUM})${SP}大${SP}點`, 'g') },
  { level: 1, re: new RegExp(String.raw`大${SP}點${SP}[之的]?${SP}(${NUM})`, 'g') },
  { level: 1, re: new RegExp(String.raw`羅馬${SP}數字${SP}[之的]?${SP}(${NUM})(?:${SP}大${SP}點)?`, 'g') },
  { level: 1, re: new RegExp(String.raw`羅馬(?!書)${SP}(${NUM})${SP}大${SP}點`, 'g') },
  { level: 1, re: new RegExp(String.raw`羅馬(?!書)${SP}(${NUM})(?![章節書篇卷])`, 'g') },
  { level: 1, re: new RegExp(String.raw`第${SP}(${ROMAN})${SP}大${SP}點`, 'gi') },
  { level: 1, re: new RegExp(String.raw`\broman${SP}numerals?${SP}(${NUM})\b`, 'gi') },
  { level: 1, re: new RegExp(String.raw`\broman${SP}(${NUM})\b`, 'gi') },
  { level: 1, re: new RegExp(String.raw`\b(?:the${SP})?(${EN_ORD})${SP}major${SP}points?\b`, 'gi') },
  { level: 1, re: new RegExp(String.raw`\bmajor${SP}points?${SP}(${NUM})\b`, 'gi') },
  { level: 1, re: new RegExp(String.raw`\b(?:the${SP})?(${EN_ORD})${SP}main${SP}points?\b`, 'gi') },
  { level: 1, re: new RegExp(String.raw`\bmain${SP}points?${SP}(${NUM})\b`, 'gi') },
  { level: 1, re: new RegExp(String.raw`第${SP}(${NUM})${SP}個?${SP}主要${SP}點`, 'g') },

  // 中點（level 2）
  { level: 2, re: new RegExp(String.raw`第${SP}(${NUM})${SP}${GE}中${SP}點`, 'g') },
  { level: 2, re: new RegExp(String.raw`(${NUM})${SP}中${SP}點`, 'g') },
  { level: 2, re: new RegExp(String.raw`中${SP}點${SP}[之的]?${SP}(${NUM})`, 'g') },
  { letter: true, level: 2, re: new RegExp(String.raw`中${SP}點${SP}[之的]?${SP}([A-Z])`, 'g') },
  { letter: true, level: 2, re: new RegExp(String.raw`第${SP}([A-Z])${SP}中${SP}點`, 'g') },
  { letter: true, level: 2, re: new RegExp(String.raw`([A-Z])${SP}中${SP}點`, 'g') },
  { letter: true, level: 2, re: new RegExp(String.raw`大寫${SP}[的]?${SP}([A-Za-z])`, 'g') },
  { letter: true, level: 2, re: new RegExp(String.raw`大寫${SP}字母${SP}[的]?${SP}([A-Za-z])`, 'g') },
  { letter: true, level: 2, re: new RegExp(String.raw`大${SP}([A-Z])(?![A-Za-z])`, 'g') },
  { letter: true, level: 2, re: new RegExp(String.raw`\bsub-?points?${SP}([A-Z])\b`, 'gi') },
  { letter: true, level: 2, re: new RegExp(String.raw`\bcapitals?${SP}([A-Z])\b`, 'gi') },
  { letter: true, level: 2, re: new RegExp(String.raw`\bletters?${SP}([A-Z])\b`, 'gi') },
  { letter: true, level: 2, re: new RegExp(String.raw`\bpoints?${SP}([A-Z])\b`, 'gi') },
  { level: 2, re: new RegExp(String.raw`\b(?:the${SP})?(${EN_ORD})${SP}sub-?points?\b`, 'gi') },

  // 第四層「小點 a」須先於「小點一／1」，以免把 i／v／x 當成羅馬數字小點

  // 小點（level 3）——數字，不含單純字母
  { level: 3, re: new RegExp(String.raw`第${SP}(${NUM})${SP}${GE}小${SP}點`, 'g') },
  { level: 3, re: new RegExp(String.raw`(${NUM})${SP}小${SP}點`, 'g') },
  { level: 3, re: new RegExp(String.raw`小${SP}點${SP}[之的]?${SP}(${NUM})`, 'g') },
  { level: 3, re: new RegExp(String.raw`阿拉伯${SP}數字${SP}[之的]?${SP}(${NUM})`, 'g') },
  { level: 3, re: new RegExp(String.raw`(?<!阿)數字${SP}[之的]?${SP}(${NUM})`, 'g') },
  { level: 3, re: new RegExp(String.raw`\b(?:arabic${SP})?numbers?${SP}(${NUM})\b`, 'gi') },
  { level: 3, re: new RegExp(String.raw`\bsub-?points?${SP}(${ARABIC}|${EN_CARD}|${EN_ORD})\b`, 'gi') },
  { level: 3, re: new RegExp(String.raw`\bpoints?${SP}(${ARABIC}|${EN_CARD}|${EN_ORD})\b`, 'gi') },

  // 第四層（level 4）「第一分點／第二小分點／分點三」：講者念 a、b、c 這一層時多半說「第N分點」（a＝第一分點）。
  // 一定要有「第」或放在「分點」後面，避免「十分點出」「部分點」被當成編號（0.30.32）
  { level: 4, re: new RegExp(String.raw`第${SP}(${NUM})${SP}${GE}小?${SP}[分份]${SP}點`, 'g') },
  { level: 4, re: new RegExp(String.raw`(?<![部十百千萬万一二三四五六七八九\d])(${ZH_PLAIN})${SP}小${SP}[分份]${SP}點`, 'g') },
  { level: 4, re: new RegExp(String.raw`(?<![部大充十百千萬万])小?${SP}[分份]${SP}點${SP}[之的]?${SP}(${ZH_PLAIN}|${ARABIC})(?=[\s　，,。.：:；;、！!？?」』]|$)`, 'g') },
  { letter: true, level: 4, re: new RegExp(String.raw`(?<![A-Za-z])([a-z])${SP}小?${SP}[分份]${SP}點`, 'gi') },
  { letter: true, level: 4, re: new RegExp(String.raw`(?<![部大充十百千萬万])小?${SP}[分份]${SP}點${SP}[之的]?${SP}([a-z])(?=[\s　，,。.：:；;、！!？?」』]|$)`, 'gi') },
  // 第四層（level 4）小寫字母
  { letter: true, level: 4, re: new RegExp(String.raw`小寫${SP}[的]?${SP}([a-z])`, 'gi') },
  { letter: true, level: 4, re: new RegExp(String.raw`小寫${SP}字母${SP}[的]?${SP}([a-z])`, 'gi') },
  { letter: true, level: 4, re: new RegExp(String.raw`小${SP}點${SP}[之的]?${SP}([a-z])`, 'gi') },
  { letter: true, level: 4, re: new RegExp(String.raw`第${SP}([a-z])${SP}點`, 'gi') },
  { letter: true, level: 4, re: new RegExp(String.raw`小${SP}([a-z])(?![a-zA-Z點])`, 'gi') },
  { letter: true, level: 4, re: new RegExp(String.raw`\blowercases?${SP}([a-z])\b`, 'gi') },
  { letter: true, level: 4, re: new RegExp(String.raw`\blittle${SP}([a-z])\b`, 'gi') },
];

/**
 * 掃描一句（或一小段）講稿，找出口說綱目編號錨點。
 * 必須帶有明確標記詞，避免把「一章」「三一神」「只有一個」當成中點或小點。
 */
/** 預告或回顧的口說編號，不可當成該點的起點。 */
const PREVIEW_RE = /等一下|待會[兒儿]?|待會兒|稍後|回頭再|下一段再|下面還要|等下|等會兒|將來再|以後再|等我們到|到下一段|還要來看|稍後再|等會再|待會再|將來會|回頭會|稍後會/;
const REVIEW_RE = /剛剛|剛才|前面已經|上面已經|已經看過|已經看了|回頭看過|先前說過|剛才說的|我們已經看|剛才看的|前面看過|上面看過/;

export function spokenAnchorIsPreviewOrReview(text, start) {
  const s = String(text || '');
  const i = Math.max(0, Number(start) || 0);
  const before = s.slice(Math.max(0, i - 36), i);
  const around = s.slice(Math.max(0, i - 20), Math.min(s.length, i + 28));
  return PREVIEW_RE.test(before) || PREVIEW_RE.test(around) || REVIEW_RE.test(before) || REVIEW_RE.test(around);
}

/** 「還不是第二大點」「並非第一中點」是否定，不是該點起點。 */
const NEGATE_RE = /還不[是到會]|並不是|並非|尚未[是到]|還沒(?:有)?(?:到|看|講|到)|不是(?=第|[一二三四五六七八九十壹貳參肆伍陸柒捌玖拾])/;
export function spokenAnchorIsNegated(text, start) {
  const s = String(text || '');
  const i = Math.max(0, Number(start) || 0);
  const before = s.slice(Math.max(0, i - 8), i);
  return NEGATE_RE.test(before);
}

export function spokenAnchorIsNonStart(text, start) {
  return spokenAnchorIsPreviewOrReview(text, start) || spokenAnchorIsNegated(text, start);
}

export function parseSpokenAnchors(text) {
  const src = normalizeSpoken(text);
  if (!src) return [];
  const hits = [];
  for (const rule of RULES) {
    rule.re.lastIndex = 0;
    let m;
    while ((m = rule.re.exec(src))) {
      const raw = m[1];
      const n = rule.letter ? parseLetterNumber(raw) : parseSpokenNumber(raw);
      if (!(n >= 1)) continue;
      const start = m.index;
      const end = m.index + m[0].length;
      // 「羅馬一章」這類經文出處：標記後緊接章節書篇則不算
      if (TRAIL_SCRIPTURE.test(src.slice(end))) continue;
      // 預告「等一下再看第十二中點」、回顧「剛剛看過第十一中點」不算該點起點
      if (spokenAnchorIsNonStart(src, start)) continue;
      if (hits.some(h => h.start < end && start < h.end)) continue;
      hits.push({ level: rule.level, n, start, end, raw: m[0] });
    }
  }
  hits.sort((a, b) => a.start - b.start || b.end - a.end);
  return hits;
}

export function spokenBonus(pt, text) {
  const key = pointOrdinal(pt);
  if (!key) return 0;
  return parseSpokenAnchors(text).some(a => a.level === key.level && a.n === key.n)
    ? SPOKEN_ANCHOR_SCORE
    : 0;
}

/** 下一個非子孫點（兄或叔）若已在講稿裏被口說點名，對齊視窗就停在那一句之前 */
export function spokenFence(points, j, units, from = 0) {
  const cur = pointOrdinal(points[j]);
  const lv = (points[j] && points[j].level) || 0;
  const later = [];
  for (let k = j + 1; k < points.length; k++) {
    if ((points[k].level || 0) <= lv) {
      const key = pointOrdinal(points[k]);
      if (!key) continue;
      // 下一個父點底下也有「一中點／1.」時，不能把當前這一次的口說當成終點
      if (cur && key.level === cur.level && key.n === cur.n) continue;
      later.push(key);
    }
  }
  if (!later.length) return units.length;
  for (let u = from; u < units.length; u++) {
    if (units[u] && units[u].block) continue;
    const anchors = parseSpokenAnchors((units[u] && units[u].t) || '');
    if (anchors.some(a => later.some(p => a.level === p.level && a.n === p.n))) return u;
  }
  return units.length;
}

function findSpokenHit(pt, units, from, fence) {
  const key = pointOrdinal(pt);
  if (!key) return -1;
  for (let u = from; u < fence; u++) {
    if (units[u] && units[u].block) continue;
    if (parseSpokenAnchors((units[u] && units[u].t) || '').some(a => a.level === key.level && a.n === key.n)) return u;
  }
  return -1;
}

/** 讓綱要點方便比對：拿掉出處、編號後的標點 */
export const pointCore = t => String(t || '').replace(ZH_FULL_REF_RE, '').replace(REF_RE, '').replace(/[─—]+\s*$/, '').replace(/[─—]+(?=[。：:.])/, '');

/* ---------- 較寬鬆的口說編號：只說「第二點」「重點二」「the second point」 ---------- */
const LOOSE_RULES = [
  new RegExp(String.raw`第${SP}(${NUM})${SP}[個个]?${SP}(?:重點|要點|點)(?![鐘半數])`, 'g'),
  new RegExp(String.raw`[重要]點${SP}[之的]?${SP}(${NUM})(?![個个章節篇卷])`, 'g'),
  new RegExp(String.raw`\b(${EN_ORD})${SP}point\b`, 'gi'),
];

/** 沒說明是大點、中點或小點，只說「第N點」：回傳序號陣列，由對齊時依上下文決定歸給哪一點 */
export function parseLooseAnchors(text) {
  const src = normalizeSpoken(text);
  if (!src) return [];
  const strong = parseSpokenAnchors(src);
  const out = [];
  for (const re of LOOSE_RULES) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(src))) {
      const n = parseSpokenNumber(m[1]);
      if (!(n >= 1)) continue;
      const a = m.index, b = m.index + m[0].length;
      if (strong.some(h => h.start < b && a < h.end)) continue;
      if (TRAIL_SCRIPTURE.test(src.slice(b))) continue;
      if (spokenAnchorIsNonStart(src, a)) continue;
      if (!out.includes(n)) out.push(n);
    }
  }
  return out;
}

/* ---------- 模糊比對與整體對齊 ---------- */
/** 模糊分數的門檻 ＝ 使用者門檻 × 這個比例（預設 70% → 42%）；調低門檻就更寬鬆 */
export const FUZZY_RATIO = 0.6;
/** 只說「第N點」（沒有文字佐證）時的分數 */
export const LOOSE_ONLY_SCORE = 0.5;
const LEGACY_BAR = 0.7;

const _unitCtx = new WeakMap();
function unitContext(units) {
  const n = units.length;
  const sig = n ? `${n}|${(units[0] && units[0].t) || ''}|${(units[n - 1] && units[n - 1].t) || ''}` : '0';
  const hit = _unitCtx.get(units);
  if (hit && hit.sig === sig) return hit;
  const feats = new Array(n), anchors = new Array(n), loose = new Array(n), refs = new Array(n);
  const df = new Map(), index = new Map(), blocks = new Map();
  for (let i = 0; i < n; i++) {
    const u = units[i];
    if (!u || u.block) {
      feats[i] = EMPTY_FEATURES; anchors[i] = []; loose[i] = []; refs[i] = [];
      // 經文／引文整塊不當起點，但內容可以幫前一句：綱目點引的經文就是講者接著念的這一段（0.30.32）
      if (u && u.t) blocks.set(i, { feats: contentFeatures(u.t), refs: extractAnyRefs(u.t), t: u.t });
      continue;
    }
    const t = u.t || '';
    feats[i] = contentFeatures(t);
    anchors[i] = parseSpokenAnchors(t);
    loose[i] = parseLooseAnchors(t);
    refs[i] = extractAnyRefs(t);
    for (const g of feats[i].bi) {
      df.set(g, (df.get(g) || 0) + 1);
      const arr = index.get(g); if (arr) arr.push(i); else index.set(g, [i]);
    }
    for (const c of feats[i].uni) df.set(c, (df.get(c) || 0) + 1);
  }
  const ctx = { units, n, sig, feats, anchors, loose, refs, df, index, blocks, weightOf: (g, isUni) => featureWeight(df.get(g) || 0, n, isUni) };
  _unitCtx.set(units, ctx);
  return ctx;
}

function pointInfo(pt) {
  const core = pointCore(pt && pt.text);
  return { pt, core, feats: contentFeatures(core), refs: extractAnyRefs((pt && pt.text) || ''), key: pointOrdinal(pt), quoted: pointIsQuoted(pt && pt.text) };
}

function scoreCtx(uc, pi, u, fence = uc.n, uncapped = false) {
  const units = uc.units;
  // 經文／引文整塊：只看內容像不像（綱目點本身就是經文時，講者念的這一段就是它的起點）
  if (units[u] && units[u].block) return blockScore(uc, pi, u);
  const need = pi.core.length * 1.4 + 4;
  const win = [];
  let len = 0, w = '';
  for (let k = u; k < uc.n && k < fence && k < u + 6; k++) {
    if (units[k] && units[k].block) break;
    if (win.length && len >= need) break;
    const piece = (units[k] && units[k].t) || '';
    win.push(k); len += piece.length; w += piece;
  }
  if (!win.length) return 0;
  // 標題全文與模糊分以「本句」為準；只有起頭是短引子（例如只唸了「第四中點：」）
  // 或本句已有一定重疊時，才用後面幾句補足。避免前一句因視窗含到下一句標題而得到 100%。
  // 口說編號與綱要編號不一致時，不扣標題分。
  const firstText = (units[u] && units[u].t) || '';
  const firstCov = fuzzyCoverage(pi.feats, [uc.feats[u]], uc.weightOf);
  const leadIn = firstText.length <= 10 || (/[:：]\s*$/.test(firstText.trim()) && firstText.length < 24);
  const firstExact = containment(pi.core, firstText);
  const allowWin = leadIn || firstCov.score >= 0.4 || firstCov.raw >= 0.4 || firstExact >= 0.4;
  const cov = allowWin ? fuzzyCoverage(pi.feats, win.map(k => uc.feats[k]), uc.weightOf) : firstCov;
  let text = uncapped ? cov.raw : cov.score;
  if (text > 0 && !cov.firstHit) text *= 0.85;   // 起頭這一句完全沒碰到，真正的起點多半在後面
  let exact = firstExact;
  if (exact < LEGACY_BAR && allowWin) exact = Math.max(exact, containment(pi.core, w));
  if (!cov.firstHit) exact *= 0.85;
  let sc = Math.max(text, exact >= LEGACY_BAR ? exact : 0);
  // 經文出處加分只算「本句」有出處，避免前一句把下一句的出處算進去。
  // 單獨靠出處不得壓過「標題高相似」或口說編號（上限 0.72，下限須過模糊門檻）。
  if (pi.refs.length && refsOverlap(pi.refs, uc.refs[u])) {
    const refOnly = text >= 0.12 ? Math.min(0.72, 0.48 + text * 0.35) : 0.52;
    sc = Math.max(sc, refOnly);
  }
  const key = pi.key;
  if (key && uc.anchors[u].some(a => a.level === key.level && a.n === key.n)) {
    // 口說編號只看本句，避免前一句因視窗加分而搶走真正唸編號的那一句
    sc = sc >= 0.15 ? Math.min(1, Math.max(sc + 0.25, 0.98)) : Math.max(sc, SPOKEN_ANCHOR_SCORE);
  } else if (key && uc.loose[u].includes(key.n)) {
    sc = Math.max(sc, text >= 0.15 ? Math.min(0.95, 0.65 + text * 0.5) : LOOSE_ONLY_SCORE);
  }
  return sc;
}

/** 綱要點本身是經文或引文：開頭是「」『』引號，或整點幾乎只剩引號裏的話與出處 */
export function pointIsQuoted(text) {
  const t = String(text || '').trim();
  return /^[「『"“]/.test(t) || /^[\s　]*[「『"“][^」』"”]+[」』"”][\s　]*[─—–-]/.test(t);
}

/** 經文／引文整塊當起點的分數上限：低於口說編號（0.98），講者先說「第一分點」再念經文時以那一句為準 */
export const BLOCK_START_MAX = 0.95;

/**
 * 經文／引文整塊與綱要點內容的相似度換算成分數（0＝不像）。
 * 綱要點本身是經文（a「百姓阿，你們當時時信靠祂…」—詩六二8）時門檻 0.55；一般的點要更像（0.75）才放在整塊前面。
 */
function blockScore(uc, pi, u) {
  const blk = uc.blocks.get(u);
  if (!blk || !pi.feats.bi.size) return 0;
  const cov = fuzzyCoverage(pi.feats, [blk.feats], uc.weightOf);
  const sim = Math.max(cov.score, containment(pi.core, blk.t));
  const refHit = !!(pi.refs.length && refsOverlap(pi.refs, blk.refs));
  const quoted = pi.quoted;
  if (sim >= (quoted ? 0.55 : 0.75)) return Math.min(BLOCK_START_MAX, (quoted ? 0.62 : 0.5) + sim * 0.3 + (refHit ? 0.05 : 0));
  if (quoted && refHit && sim >= 0.3) return 0.6;
  return 0;
}

export function scoreAt(pt, units, u, fence = units.length) {
  return scoreCtx(unitContext(units), pointInfo(pt), u, fence);
}

/** 這一點可能從哪些句子開始：內容詞、口說編號、經節出處有任何一項碰到的句子，及其前面幾句 */
function candidateStarts(uc, pi) {
  const n = uc.n;
  const mark = new Uint8Array(n);
  for (const g of pi.feats.bi) { const arr = uc.index.get(g); if (arr) for (const i of arr) mark[i] = 1; }
  const key = pi.key;
  for (let i = 0; i < n; i++) {
    if (mark[i]) continue;
    if (key && (uc.anchors[i].some(a => a.level === key.level && a.n === key.n) || uc.loose[i].includes(key.n))) mark[i] = 1;
    else if (pi.refs.length && refsOverlap(pi.refs, uc.refs[i])) mark[i] = 1;
  }
  // 經文／引文整塊本身也是候選起點（內容或出處碰得到這一點）
  for (const [b, blk] of uc.blocks) {
    if (mark[b]) continue;
    let hit = pi.refs.length && refsOverlap(pi.refs, blk.refs);
    if (!hit) for (const g of pi.feats.bi) if (blk.feats.bi.has(g)) { hit = true; break; }
    if (hit) mark[b] = 1;
  }
  const starts = [];
  let next = -1;           // 往後（含自己）最近的標記
  const nearest = new Array(n);
  for (let i = n - 1; i >= 0; i--) { if (mark[i]) next = i; nearest[i] = next; }
  for (let i = 0; i < n; i++) if (nearest[i] >= 0 && nearest[i] - i <= 5) starts.push(i);
  return starts;
}

/**
 * 對齊：每個綱要點找「從哪一句開始」。
 * 先算每點的候選句與分數，再用動態規劃找整體最佳、由前往後的排法（可跳過沒念到的點）。
 */
export function align(points, units, { threshold = 0.7, overrides = {} } = {}) {
  const uc = unitContext(units);
  const thr = Math.max(0.2, threshold * FUZZY_RATIO);
  const P = points.length, N = units.length;
  const nodes = [];
  // Fenwick：依句子序號求「前面所有已選點」的最大累計值
  const tree = new Array(N + 2).fill(null);
  // tree[i] 存的是 nodes 下標；0 是合法節點，不能用 !tree[i] 判斷空位
  const update = (u, ni) => { for (let i = u + 1; i <= N; i += i & -i) { if (tree[i] == null || nodes[ni].best > nodes[tree[i]].best) tree[i] = ni; } };
  const query = u => { let m = null; for (let i = u + 1; i > 0; i -= i & -i) { if (tree[i] != null && (m == null || nodes[tree[i]].best > nodes[m].best)) m = tree[i]; } return m; };
  for (let j = 0; j < P; j++) {
    const pi = pointInfo(points[j]);
    const cand = [];
    if (overrides[j] != null) {
      const u = overrides[j];
      if (u >= 0 && u < N) cand.push({ j, u, s: scoreCtx(uc, pi, u), v: 100, manual: true });
    } else if (pi.feats.bi.size || pi.key || pi.refs.length) {
      for (const u of candidateStarts(uc, pi)) {
        if (units[u] && units[u].block && !uc.blocks.has(u)) continue;
        const s = scoreCtx(uc, pi, u);
        if (s >= thr) cand.push({ j, u, s, v: s * s });
      }
    }
    const made = [];
    for (const c of cand) {
      const q = c.u > 0 ? query(c.u - 1) : null;
      c.best = c.v + (q == null ? 0 : nodes[q].best);
      c.prev = q;
      nodes.push(c); made.push(nodes.length - 1);
    }
    for (const ni of made) update(nodes[ni].u, ni);
  }
  const res = points.map((_, j) => ({ j, unit: -1, score: 0 }));
  let cur = N ? query(N - 1) : null;
  while (cur != null) {
    const c = nodes[cur];
    res[c.j] = { j: c.j, unit: c.u, score: c.s, ...(c.manual ? { manual: true } : {}) };
    cur = c.prev;
  }
  points.forEach((_, j) => { if (overrides[j] != null && overrides[j] < 0) res[j] = { j, unit: overrides[j], score: 0, manual: true }; });
  preferBetterStarts(uc, points, res, overrides, threshold);
  preferSpokenStarts(uc, points, res, overrides);
  enforceMonotonicStarts(res, units);
  placeRemainingStarts(uc, points, res, overrides, threshold);
  preferSpokenStarts(uc, points, res, overrides);
  enforceMonotonicStarts(res, units);
  return res;
}

/** 各點起點必須單調不減，且不得超過稿長。後面的點若倒退，只往前推（必要時與下一點同一起點），不把前面已定的點往回拉，也不再自動改成未對上。 */
export function enforceMonotonicStarts(alignment, units) {
  const res = alignment || [];
  const n = (units && units.length) || 0;
  let last = -1;
  for (let i = 0; i < res.length; i++) {
    const a = res[i];
    if (!a || !(a.unit >= 0)) continue;
    let u = a.unit;
    if (u > n) u = n;
    if (u < last) u = last < n ? last + 1 : n;
    if (u !== a.unit) res[i] = { ...a, unit: u, snapped: true };
    last = u;
  }
  return res;
}

/** 若該點稍後有明確口說編號，不要因為標題詞碰巧出現在前一點的引文／句子裏，就把切分提前。 */
function preferSpokenStarts(uc, points, res, overrides) {
  for (let j = 0; j < points.length; j++) {
    if (!res[j] || res[j].manual || (overrides && overrides[j] != null) || !(res[j].unit >= 0)) continue;
    const key = pointOrdinal(points[j]);
    if (!key) continue;
    const u0 = res[j].unit;
    if ((uc.anchors[u0] || []).some(a => a.level === key.level && a.n === key.n)) continue;
    let lo = 0;
    for (let k = j - 1; k >= 0; k--) if (res[k].unit >= 0) { lo = res[k].unit + 1; break; }
    let fence = uc.n;
    for (let k = j + 1; k < points.length; k++) if (res[k].unit >= 0) { fence = res[k].unit; break; }
    const hit = findSpokenHit(points[j], uc.units, lo, fence);
    if (hit >= lo && hit < fence && hit !== u0) res[j] = { ...res[j], unit: hit, snapped: true };
  }
}

/** 這一點可插入的句子範圍：上一已定點起點之後、下一已定點起點之前（含手動起點）。 */
export function candidateWindow(alignment, j, n) {
  const res = alignment || [];
  let lo = 0;
  for (let k = j - 1; k >= 0; k--) if (res[k] && res[k].unit >= 0) { lo = res[k].unit + 1; break; }
  let hi = n;
  for (let k = j + 1; k < res.length; k++) if (res[k] && res[k].unit >= 0) { hi = res[k].unit; break; }
  if (lo < 0) lo = 0;
  if (lo > n) lo = n;
  if (hi > n) hi = n;
  if (hi < lo) { lo = n; hi = n; }
  return { lo, hi };
}

/** 段落開頭：與上一單位不同段、或前一單位是整塊（經文／引文）。沒有 pi 時，每一句都當段首。 */
export function isParagraphStart(units, u) {
  if (!(u >= 0) || !units || u >= units.length) return false;
  const cur = units[u];
  if (!cur || cur.block) return false;
  if (u === 0) return true;
  const prev = units[u - 1];
  if (!prev || prev.block) return true;
  if (cur.pi == null && prev.pi == null) return true;
  return cur.pi !== prev.pi;
}

/** 已對上的點若在前後點範圍內另有明顯更好的起點（尤其是標題高符合），就改過去。 */
function preferBetterStarts(uc, points, res, overrides, highBar) {
  const bar = highBar == null ? 0.7 : highBar;
  for (let j = 0; j < points.length; j++) {
    if (!res[j] || res[j].manual || (overrides && overrides[j] != null) || !(res[j].unit >= 0)) continue;
    const { lo, hi } = candidateWindow(res, j, uc.n);
    if (lo >= hi) continue;
    const pi = pointInfo(points[j]);
    const u0 = res[j].unit;
    let best = u0, bs = scoreCtx(uc, pi, u0, hi, true);
    for (let u = lo; u < hi; u++) {
      const s = scoreCtx(uc, pi, u, hi, true);
      if (s > bs + 0.05) { bs = s; best = u; }
    }
    if (best !== u0 && (bs >= bar || bs >= (res[j].score || 0) + 0.15)) {
      res[j] = { ...res[j], unit: best, score: bs, snapped: true };
    }
  }
}

/**
 * 自動對齊不產生「未念到」：還沒對上、且不是手動跳過的點，一律放在前後點之間。
 * 有高比例符合就用該句；否則用範圍內最相近的段落開頭；沒有段落開頭就放在下一點起點之前。
 */
function placeRemainingStarts(uc, points, res, overrides, highBar) {
  const bar = highBar == null ? 0.7 : highBar;
  const n = uc.n;
  for (let j = 0; j < points.length; j++) {
    if (overrides && overrides[j] != null && overrides[j] < 0) continue;
    if (res[j] && res[j].unit >= 0) continue;
    const { lo, hi } = candidateWindow(res, j, n);
    const pi = pointInfo(points[j]);
    let best = -1, bs = -1;
    for (let u = lo; u < hi; u++) {
      const s = scoreCtx(uc, pi, u, hi, true);
      if (s > bs) { bs = s; best = u; }
    }
    if (best >= 0 && bs >= bar) {
      res[j] = { j, unit: best, score: bs };
      continue;
    }
    let bestPara = -1, bp = -1;
    for (let u = lo; u < hi; u++) {
      if (!isParagraphStart(uc.units, u)) continue;
      const s = scoreCtx(uc, pi, u, hi, true);
      if (s > bp) { bp = s; bestPara = u; }
    }
    if (bestPara >= 0) res[j] = { j, unit: bestPara, score: Math.max(0, bp), weak: !(bp >= bar) };
    else res[j] = { j, unit: Math.min(hi, n), score: 0, weak: true };
  }
}

/** 給「手動指定」用：找分數最高的幾句。若有 alignment＋index，只列前後已定點之間。 */
export function candidates(point, units, n = 8, opts = {}) {
  const uc = unitContext(units), pi = pointInfo(point);
  const list = units || [];
  let lo = 0, hi = list.length;
  if (opts && opts.alignment && opts.index != null) {
    ({ lo, hi } = candidateWindow(opts.alignment, opts.index, list.length));
  } else if (opts && (opts.lo != null || opts.hi != null)) {
    if (opts.lo != null) lo = Math.max(0, opts.lo);
    if (opts.hi != null) hi = Math.min(list.length, opts.hi);
  }
  const out = [];
  for (let i = lo; i < hi; i++) {
    const u = list[i];
    out.push({ i, t: (u && u.t) || '', score: !u ? 0 : scoreCtx(uc, pi, i, hi) });
  }
  return out.sort((a, b) => b.score - a.score || a.i - b.i).slice(0, n);
}
