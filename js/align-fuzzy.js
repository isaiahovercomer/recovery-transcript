// 第 4 步對齊的「模糊比對」：把綱要點與講稿都縮成「內容詞」，比重疊多少，不要求逐字相同。
// 做法（不靠斷詞套件）：
//   1. 統一異體字（祂／他、裡／裏、著／着…）與常見同義詞（教會→召會、聖靈→那靈）。
//   2. 拿掉虛詞（的、了、是、在、與…）與標點，留下內容字；同一小句內的內容字接起來取相鄰兩字。
//   3. 依「在整篇講稿裏有多少句出現過」加權：到處都有的詞（神、基督）權重低，少見的詞權重高。
//   4. 經節出處（歌二8＝雅歌二章八節＝Song 2:8）對得上就加分。
import { BOOKS } from './books.js';
import { extractRefs, chapterRangesForRef } from './zh-refs.js';

const SYNONYMS = [['教會', '召會'], ['聖靈', '那靈'], ['基督徒', '信徒'], ['借着', '藉着'], ['借著', '藉着'], ['藉著', '藉着']];
const CHAR_FOLD = {
  祂: '他', 她: '他', 牠: '他', 裡: '裏', 著: '着', 衆: '眾', 喫: '吃', 啓: '啟', 爲: '為', 衞: '衛', 綫: '線',
  甚: '什', 麼: '么', 麽: '么', 点: '點', 峯: '峰', 台: '臺', 臺: '臺', 却: '卻', 辦: '辦',
};
// 虛詞與太常見的單字：不當作內容
const STOP_CHARS = new Set([...'的了是在與和及就也都而又這那我你他們之乃為着把被有不要能使並但或一個以其於到對從往去來說會可還所己很更最如同然後時裏內中上下什么得過地已經將便因此故若若是凡每各另其他'
]);
const EN_STOP = new Set(('the a an of and to in is are was were be been being that this these those it its for with as on at by from or but not no you we he she they his her their our your i my me us them him who whom which what when where there here have has had do does did will would can could shall should may might so if then than also very more most just all any each one two three four five up out into over under again about because after before while only both such own same other some many much let us now come see look say says said'
).split(/\s+/));

const CLAUSE_SPLIT = /[\s　，。、；：？！「」『』（）()《》〈〉…─—－\-.,;:!?"'“”‘’~～\[\]【】·\/\\|<>=+*&^%$#@`_0-9０-９]+/;
const HAN = /[\u3400-\u9fff]/;

export function foldText(s) {
  let t = String(s || '');
  for (const [a, b] of SYNONYMS) if (t.includes(a)) t = t.split(a).join(b);
  let out = '';
  for (const ch of t) out += CHAR_FOLD[ch] || ch;
  return out;
}

function stemWord(w) {
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2);
  if (w.length > 4 && w.endsWith('es')) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  if (w.length > 5 && w.endsWith('ly')) return w.slice(0, -2);
  return w;
}

/** 回傳 {bi:Set（相鄰兩個內容字或一個英文實詞）, uni:Set（單一內容字）} */
export function contentFeatures(text) {
  const bi = new Set(), uni = new Set();
  const folded = foldText(text);
  for (const clause of folded.split(CLAUSE_SPLIT)) {
    if (!clause) continue;
    // 英文實詞
    for (const w of clause.match(/[A-Za-z]+/g) || []) {
      const lw = w.toLowerCase();
      if (lw.length < 3 || EN_STOP.has(lw)) continue;
      bi.add('w:' + stemWord(lw));
    }
    let run = '';
    for (const ch of clause) {
      if (HAN.test(ch) && !STOP_CHARS.has(ch)) run += ch;
    }
    for (let i = 0; i < run.length; i++) {
      uni.add(run[i]);
      if (i + 1 < run.length) bi.add(run.slice(i, i + 2));
    }
  }
  return { bi, uni };
}

export const EMPTY_FEATURES = Object.freeze({ bi: new Set(), uni: new Set() });

/* ---------- 加權（依整篇講稿裏出現的句數） ---------- */
const UNI_FACTOR = 0.35;

export function featureWeight(df, N, isUni) {
  if (!df) return isUni ? 0.6 : 1.2; // 講稿裏完全沒出現：不要罰太重（譯文可能換了詞）
  const w = Math.log((N + 1) / (df + 0.5));
  return Math.min(3.5, Math.max(0.25, w));
}

/**
 * 綱要點特徵在一個視窗（連續幾句）裏被涵蓋的比例。
 * windowFeats：視窗內各句的特徵陣列；weightOf(feature,isUni)。
 * 回傳 {score, matchedBi, firstHit}
 */
export function fuzzyCoverage(pf, windowFeats, weightOf) {
  let total = 0, got = 0, matchedBi = 0, firstHit = false;
  for (const g of pf.bi) {
    const w = weightOf(g, false);
    total += w;
    const k = windowFeats.findIndex(f => f.bi.has(g));
    if (k >= 0) { got += w; matchedBi++; if (k === 0) firstHit = true; }
  }
  for (const c of pf.uni) {
    const w = weightOf(c, true) * UNI_FACTOR;
    total += w;
    const k = windowFeats.findIndex(f => f.uni.has(c));
    if (k >= 0) { got += w; if (k === 0) firstHit = true; }
  }
  if (!total) return { score: 0, matchedBi: 0, firstHit: false };
  let score = got / total;
  const raw = score;
  const nB = pf.bi.size;
  // 太少證據不算：多字的點至少要有 2 組相同的詞，很短的點要全部對上
  if (nB >= 3 ? matchedBi < 2 : matchedBi < nB) score = Math.min(score, 0.25);
  if (!nB) score = 0;
  return { score, raw: nB ? raw : 0, matchedBi, firstHit };
}

/* ---------- 經節出處（中文簡稱／全稱與英文） ---------- */
const EN_FULL = {
  Gen: ['Genesis'], Exod: ['Exodus'], Lev: ['Leviticus'], Num: ['Numbers'], Deut: ['Deuteronomy'], Josh: ['Joshua'], Judg: ['Judges'], Ruth: ['Ruth'],
  '1Sam': ['1 Samuel'], '2Sam': ['2 Samuel'], '1Kgs': ['1 Kings'], '2Kgs': ['2 Kings'], '1Chr': ['1 Chronicles'], '2Chr': ['2 Chronicles'],
  Ezra: ['Ezra'], Neh: ['Nehemiah'], Esth: ['Esther'], Job: ['Job'], Ps: ['Psalms', 'Psalm'], Prov: ['Proverbs'], Eccl: ['Ecclesiastes'],
  Song: ['Song of Songs', 'Song of Solomon', 'Song'], Isa: ['Isaiah'], Jer: ['Jeremiah'], Lam: ['Lamentations'], Ezek: ['Ezekiel'], Dan: ['Daniel'],
  Hos: ['Hosea'], Joel: ['Joel'], Amos: ['Amos'], Obad: ['Obadiah'], Jonah: ['Jonah'], Mic: ['Micah'], Nah: ['Nahum'], Hab: ['Habakkuk'],
  Zeph: ['Zephaniah'], Hag: ['Haggai'], Zech: ['Zechariah'], Mal: ['Malachi'], Matt: ['Matthew'], Mark: ['Mark'], Luke: ['Luke'], John: ['John'],
  Acts: ['Acts'], Rom: ['Romans'], '1Cor': ['1 Corinthians'], '2Cor': ['2 Corinthians'], Gal: ['Galatians'], Eph: ['Ephesians'], Phil: ['Philippians'],
  Col: ['Colossians'], '1Thess': ['1 Thessalonians'], '2Thess': ['2 Thessalonians'], '1Tim': ['1 Timothy'], '2Tim': ['2 Timothy'], Titus: ['Titus'],
  Phlm: ['Philemon'], Heb: ['Hebrews'], Jas: ['James'], '1Pet': ['1 Peter'], '2Pet': ['2 Peter'], '1John': ['1 John'], '2John': ['2 John'],
  '3John': ['3 John'], Jude: ['Jude'], Rev: ['Revelation'],
};
const EN_NAME_TO_OSIS = new Map();
for (const b of BOOKS) {
  const names = [...(EN_FULL[b.osis] || []), b.en.replace(/\.$/, '')];
  for (const n of names) EN_NAME_TO_OSIS.set(n.toLowerCase().replace(/\.\s*/g, '. ').replace(/\s+/g, ' ').trim(), b.osis);
}
const EN_NAMES_RE = [...EN_NAME_TO_OSIS.keys()]
  .sort((a, b) => b.length - a.length)
  .map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\.\s/g, '\\.?\\s*').replace(/ /g, '\\s*'))
  .join('|');
const EN_REF_SOURCE = String.raw`\b(${EN_NAMES_RE})\.?\s*(\d{1,3})\s*[:：]\s*(\d{1,3})(?:\s*[-–—~～]\s*(?:(\d{1,3})\s*[:：]\s*)?(\d{1,3}))?`;
function normEnName(s) {
  return s.toLowerCase().replace(/\.\s*/g, '. ').replace(/\s+/g, ' ').trim();
}

/** 抽出文字裏所有經節出處（中文與英文），格式同 extractRefs */
export function extractAnyRefs(text) {
  const s = String(text || '');
  if (!s) return [];
  const out = [];
  try { out.push(...extractRefs(s)); } catch { /* 解析失敗就當沒有 */ }
  if (/[A-Za-z]/.test(s) && /\d/.test(s)) {
    const re = new RegExp(EN_REF_SOURCE, 'gi');
    let m;
    while ((m = re.exec(s))) {
      let osis = EN_NAME_TO_OSIS.get(normEnName(m[1]));
      if (!osis) osis = EN_NAME_TO_OSIS.get(normEnName(m[1]).replace(/\.$/, ''));
      if (!osis) continue;
      const ch = +m[2], from = +m[3];
      if (m[4]) out.push({ osis, ch, from, to: from, endCh: +m[4], endTo: +m[5], half: '' });
      else out.push({ osis, ch, from, to: m[5] ? +m[5] : from, half: '' });
    }
  }
  return out;
}

function spans(ref) {
  return chapterRangesForRef(ref).map(x => ({ osis: x.osis, ch: x.ch, from: x.from, to: x.to }));
}

/** 兩組出處有任何一節重疊 */
export function refsOverlap(as, bs) {
  if (!as.length || !bs.length) return false;
  const sb = bs.flatMap(spans);
  for (const a of as) {
    for (const x of spans(a)) {
      for (const y of sb) {
        if (x.osis === y.osis && x.ch === y.ch && x.from <= y.to && y.from <= x.to) return true;
      }
    }
  }
  return false;
}
