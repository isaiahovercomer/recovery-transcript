// 第 4 步合併對齊：文字相似度，加上口說綱目編號（一大點／一中點／一小點…）強加分錨點
import { containment, REF_RE } from './text.js';
import { ZH_FULL_REF_RE } from './zh-refs.js';

/** 口說命中該點的層級＋序號時的基礎加分，足以單獨通過預設門檻 0.7 */
export const SPOKEN_ANCHOR_SCORE = 0.9;

const SP = String.raw`[\s　]*`;
const ZH_CAP = String.raw`(?:拾[壹貳贰參叁叄肆伍陸陆柒捌玖]|[壹貳贰參叁叄肆伍陸陆柒捌玖]拾|[壹貳贰參叁叄肆伍陸陆柒捌玖拾])`;
const ZH_PLAIN = String.raw`(?:[一二三四五六七八九]十[一二三四五六七八九]?|十[一二三四五六七八九]|[一二三四五六七八九十])`;
const EN_ORD = String.raw`(?:twentieth|nineteenth|eighteenth|seventeenth|sixteenth|fifteenth|fourteenth|thirteenth|twelfth|eleventh|tenth|ninth|eighth|seventh|sixth|fifth|fourth|third|second|first|\d{1,2}(?:st|nd|rd|th))`;
const EN_CARD = String.raw`(?:twenty[\s-]?one|twenty|nineteen|eighteen|seventeen|sixteen|fifteen|fourteen|thirteen|twelve|eleven|ten|nine|eight|seven|six|five|four|three|two|one)`;
const ROMAN = String.raw`(?:XXX|XX[IVX]|X[IVX]{0,3}|IX|IV|VI{0,3}|I{1,3}|xxx|xx[ivx]|x[ivx]{0,3}|ix|iv|vi{0,3}|i{1,3})`;
const ARABIC = String.raw`\d{1,2}`;
const NUM = String.raw`(?:${ZH_CAP}|${ZH_PLAIN}|${EN_ORD}|${EN_CARD}|${ROMAN}|${ARABIC})`;

const ZH_CAP_MAP = {
  壹: 1, 貳: 2, 贰: 2, 參: 3, 叁: 3, 叄: 3, 肆: 4, 伍: 5, 陸: 6, 陆: 6, 柒: 7, 捌: 8, 玖: 9, 拾: 10,
};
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

function parseZhCap(s) {
  const t = String(s || '');
  if (!t) return null;
  if (t === '拾') return 10;
  if (t.startsWith('拾') && t.length > 1) {
    const ones = ZH_CAP_MAP[t.slice(1)];
    return ones ? 10 + ones : null;
  }
  if (t.endsWith('拾') && t.length > 1) {
    const tens = ZH_CAP_MAP[t[0]];
    return tens ? tens * 10 : null;
  }
  return ZH_CAP_MAP[t] || null;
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
  { level: 1, re: new RegExp(String.raw`第${SP}(${NUM})${SP}大${SP}點`, 'g') },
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

  // 中點（level 2）
  { level: 2, re: new RegExp(String.raw`第${SP}(${NUM})${SP}中${SP}點`, 'g') },
  { level: 2, re: new RegExp(String.raw`(${NUM})${SP}中${SP}點`, 'g') },
  { level: 2, re: new RegExp(String.raw`中${SP}點${SP}[之的]?${SP}(${NUM})`, 'g') },
  { letter: true, level: 2, re: new RegExp(String.raw`中${SP}點${SP}[之的]?${SP}([A-Z])`, 'g') },
  { letter: true, level: 2, re: new RegExp(String.raw`第${SP}([A-Z])${SP}中${SP}點`, 'g') },
  { letter: true, level: 2, re: new RegExp(String.raw`([A-Z])${SP}中${SP}點`, 'g') },
  { letter: true, level: 2, re: new RegExp(String.raw`大寫${SP}[的]?${SP}([A-Za-z])`, 'g') },
  { letter: true, level: 2, re: new RegExp(String.raw`大${SP}([A-Z])(?![A-Za-z])`, 'g') },
  { letter: true, level: 2, re: new RegExp(String.raw`\bsub-?points?${SP}([A-Z])\b`, 'gi') },
  { letter: true, level: 2, re: new RegExp(String.raw`\bcapitals?${SP}([A-Z])\b`, 'gi') },
  { letter: true, level: 2, re: new RegExp(String.raw`\bletters?${SP}([A-Z])\b`, 'gi') },
  { letter: true, level: 2, re: new RegExp(String.raw`\bpoints?${SP}([A-Z])\b`, 'gi') },
  { level: 2, re: new RegExp(String.raw`\b(?:the${SP})?(${EN_ORD})${SP}sub-?points?\b`, 'gi') },

  // 第四層「小點 a」須先於「小點一／1」，以免把 i／v／x 當成羅馬數字小點

  // 小點（level 3）——數字，不含單純字母
  { level: 3, re: new RegExp(String.raw`第${SP}(${NUM})${SP}小${SP}點`, 'g') },
  { level: 3, re: new RegExp(String.raw`(${NUM})${SP}小${SP}點`, 'g') },
  { level: 3, re: new RegExp(String.raw`小${SP}點${SP}[之的]?${SP}(${NUM})`, 'g') },
  { level: 3, re: new RegExp(String.raw`阿拉伯${SP}數字${SP}[之的]?${SP}(${NUM})`, 'g') },
  { level: 3, re: new RegExp(String.raw`(?<!阿)數字${SP}[之的]?${SP}(${NUM})`, 'g') },
  { level: 3, re: new RegExp(String.raw`\b(?:arabic${SP})?numbers?${SP}(${NUM})\b`, 'gi') },
  { level: 3, re: new RegExp(String.raw`\bsub-?points?${SP}(${ARABIC}|${EN_CARD}|${EN_ORD})\b`, 'gi') },
  { level: 3, re: new RegExp(String.raw`\bpoints?${SP}(${ARABIC}|${EN_CARD}|${EN_ORD})\b`, 'gi') },

  // 第四層（level 4）小寫字母
  { letter: true, level: 4, re: new RegExp(String.raw`小寫${SP}[的]?${SP}([a-z])`, 'gi') },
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

export function scoreAt(pt, units, u, fence = units.length) {
  const core = pointCore(pt && pt.text);
  let w = '';
  const need = core.length * 1.4 + 4;
  for (let k = u; k < units.length && k < fence && k < u + 6; k++) {
    if (units[k] && units[k].block) break;
    const piece = (units[k] && units[k].t) || '';
    if (w.length < need) w += piece;
    else break;
  }
  let sc = containment(core, w);
  // 口說編號只看本句，避免前一句因視窗加分而搶走真正唸編號的那一句
  const bonus = spokenBonus(pt, (units[u] && units[u].t) || '');
  if (bonus) {
    if (sc >= 0.15) sc = Math.min(1, Math.max(sc + 0.25, 0.98));
    else sc = Math.max(sc, bonus);
  }
  return sc;
}

export function align(points, units, { threshold = 0.7, overrides = {} } = {}) {
  const res = []; let ptr = 0;
  points.forEach((pt, j) => {
    if (overrides[j] != null) {
      const u = overrides[j];
      res.push({ j, unit: u, score: u >= 0 ? scoreAt(pt, units, u) : 0, manual: true });
      if (u >= 0) ptr = u + 1;
      return;
    }
    const fence = Math.min(units.length, ptr + 600, spokenFence(points, j, units, ptr));
    let best = -1, bestScore = 0;
    const spokenAt = findSpokenHit(pt, units, ptr, fence);
    const start = spokenAt >= 0 ? spokenAt : ptr;
    if (spokenAt >= 0) {
      best = spokenAt;
      bestScore = scoreAt(pt, units, spokenAt, fence);
      for (let v = spokenAt + 1; v < Math.min(fence, spokenAt + 6); v++) {
        if (units[v] && units[v].block) break;
        const s2 = scoreAt(pt, units, v, fence);
        if (s2 >= bestScore - 0.03) { best = v; bestScore = Math.max(bestScore, s2); } else break;
      }
    } else {
      const limit = fence;
      for (let u = start; u < limit; u++) {
        if (units[u] && units[u].block) continue;
        const sc = scoreAt(pt, units, u, fence);
        if (sc >= threshold) {
          best = u; bestScore = sc;
          for (let v = u + 1; v < Math.min(limit, u + 6); v++) {
            if (units[v] && units[v].block) break;
            const s2 = scoreAt(pt, units, v, fence);
            if (s2 >= bestScore - 0.03) { best = v; bestScore = Math.max(bestScore, s2); } else break;
          }
          break;
        }
      }
    }
    res.push({ j, unit: best, score: bestScore });
    if (best >= 0) ptr = best + 1;
  });
  return res;
}

/** 給「手動指定」用：找分數最高的幾句 */
export function candidates(point, units, n = 8) {
  return units.map((u, i) => ({ i, t: u.t, score: u.block ? 0 : scoreAt(point, units, i) }))
    .sort((a, b) => b.score - a.score).slice(0, n);
}
