// 文字工具：簡轉繁、職事用字、經節出處解析與格式、恢復本經文查詢、斷句、相似度、差異顯示
import { BOOKS, BY_OSIS, BY_ABBR, BY_ZH } from './books.js';

// 語料來源（恢復本中英經文、詩歌）。GitHub Pages 原址在 2026-11 搬家後整站回 404（只剩轉址頁），
// 所以改以 Cloudflare Pages 為主、原址備援；哪一個通就記住用哪一個。只改來源網址，沒有動任何用字規則。
export const CORPUS_BASES = ['https://hymn-translation.pages.dev/data/', 'https://isaiahovercomer.github.io/hymn-translation/data/'];
let _corpusAt = 0;          // 上次成功的來源
let _corpusFail = 0;        // 連續「每個來源都拿不到」的次數（給畫面與後端判斷語料是不是連不上）
let _corpusFailTotal = 0;   // 累計失敗次數（只增不減；呼叫端比對前後就知道「這次查詢期間」有沒有失敗）
/** 語料讀取狀態：failed > 0 表示最近一次查詢每個來源都失敗（經文、詩歌會查不到）；fails 是累計失敗次數 */
export const corpusStatus = () => ({ base: CORPUS_BASES[_corpusAt], failed: _corpusFail, fails: _corpusFailTotal });
/** 依序向各來源要一個語料檔（JSON）；全部失敗回 null（不丟例外，呼叫端照舊處理「查不到」） */
export async function corpusJson(path) {
  for (let k = 0; k < CORPUS_BASES.length; k++) {
    const at = (_corpusAt + k) % CORPUS_BASES.length;
    try {
      const r = await fetch(CORPUS_BASES[at] + path);
      if (!r.ok) continue;
      const d = await r.json();
      _corpusAt = at; _corpusFail = 0;
      return d;
    } catch { /* 這個來源連不上或不是 JSON：試下一個 */ }
  }
  _corpusFail++; _corpusFailTotal++;
  return null;
}

/* ---------- 簡轉繁（OpenCC s2t，不做臺灣詞彙在地化） ---------- */
// 0.30.20 起前台不在開頁時就載 OpenCC（約 500KB，佔首頁下載量一半）：首頁畫完後才在背景載；
// 真的要轉換的地方（辨識、校正、翻譯、綱要、書報原文）在動手前都先 await loadOpenCC()。
// 後端（Worker）由 js/opencc-global.js 放到 globalThis，loadOpenCC() 在那裏立刻回來。
let _s2t = null, _t2s = null, _loading = null, _warned = false;

/** 載入 OpenCC（只載一次）。永遠不丟例外：載不到（離線又沒快取）時回 false，轉換會照原文放行，和以前載入失敗時一樣。 */
export function loadOpenCC() {
  if (globalThis.OpenCC) return Promise.resolve(true);
  if (typeof document === 'undefined') return Promise.resolve(false);
  if (!_loading) {
    _loading = new Promise(res => {
      const s = document.createElement('script');
      s.src = new URL('../vendor/opencc.js', import.meta.url).href;
      s.onload = () => res(!!globalThis.OpenCC);
      s.onerror = () => { s.remove(); _loading = null; console.warn('[opencc] 載入失敗，這次不做簡繁轉換'); res(false); };   // 下次再試
      document.head.appendChild(s);
    });
  }
  return _loading;
}
const conv = (from, to) => (globalThis.OpenCC ? globalThis.OpenCC.Converter({ from, to }) : null);
function missing(text) {
  // 還沒載到就被呼叫：不把「原樣放行」記下來（以前會記住，之後整頁都不再轉換），並在背景補載
  if (typeof document !== 'undefined') {
    if (!_warned) { _warned = true; console.warn('[opencc] 還沒載入就被呼叫，這一次照原文放行'); try { dispatchEvent(new CustomEvent('rt:opencc-missing')); } catch { /* 沒有畫面就不通知 */ } }
    loadOpenCC();
  }
  return text;
}
/* 0.39.0：OpenCC 的詞典把「名表→名錶」「是只→是隻」「和弦→和絃」「稽核→稽覈」等繁體本來就對的詞也改掉
   （報名表→報名錶、點名表→點名錶、不是只靠→不是隻靠）。轉換前先把這些詞換成私用區佔位字元，轉完再還原。
   簡體輸入（报名表、点名表、这是只猫）不受影響：簡體字不在白名單裏，照常轉成繁體。 */
export const S2T_KEEP = ['報名表', '點名表', '和弦', '稽核', '考核', '核准', '核定', '核算', '待核'];
export const S2T_KEEP_SENT = ['是只'];   // 「是只」只在這一句沒有簡體字時保護：簡體「这是只猫」要轉成「這是隻貓」
const KEEP_BASE = 0xE000, KEEP_MAX = 255;
const _keepRe = new RegExp(S2T_KEEP.join('|'), 'g');
const _keepAny = new RegExp(S2T_KEEP.concat(S2T_KEEP_SENT).join('|'));
const _keepSentRe = new RegExp(S2T_KEEP_SENT.join('|'), 'g');
// 繁體文章裏也常出現、不能拿來判斷「這句是簡體」的字
const WEAK_SIMP = new Set([...'台吃干准里么麽叁秘']);
const _simpChar = new Map();
function strongSimplified(sentence) {
  for (const c of sentence) {
    if (c < '\u4e00' || WEAK_SIMP.has(c)) continue;
    let v = _simpChar.get(c);
    if (v === undefined) { v = _s2t(c) !== c; _simpChar.set(c, v); }
    if (v) return true;
  }
  return false;
}
function protectKeep(text) {
  const kept = [];
  const hold = m => { if (kept.length >= KEEP_MAX) return m; kept.push(m); return String.fromCharCode(KEEP_BASE + kept.length - 1); };
  let t = text.replace(_keepRe, hold);
  if (t.includes('是只')) {
    t = t.split(/(?<=[。！？；\n])/).map(sent => (sent.includes('是只') && !strongSimplified(sent)) ? sent.replace(_keepSentRe, hold) : sent).join('');
  }
  return { t, kept };
}
export function s2t(text) {
  if (!_s2t) _s2t = conv('cn', 't');
  if (!_s2t) return missing(text);
  const src = String(text == null ? '' : text);
  if (!_keepAny.test(src) || /[\uE000-\uE0FF]/.test(src)) return _s2t(src);   // 沒有白名單的詞（或原文本來就有私用區字元）：照舊
  const { t, kept } = protectKeep(src);
  if (!kept.length) return _s2t(src);
  return _s2t(t).replace(/[\uE000-\uE0FF]/g, ch => kept[ch.charCodeAt(0) - KEEP_BASE] ?? ch);
}
export function t2s(text) {
  if (!_t2s) _t2s = conv('t', 'cn');
  return _t2s ? _t2s(text) : missing(text);
}

/* ---------- 職事用字（移植自 recovery-library-agent/wording.py v1.2） ---------- */
const PAIRS = {
  '借着':'藉着','借著':'藉着','藉著':'藉着','因著':'因着','為著':'為着',
  '什麼':'甚麼','什麽':'甚麼','什嗎':'甚麼',
  '啓示錄':'啟示錄','啟示':'啓示',
  '燈台':'燈臺','大衛':'大衞',
  '餵養':'餧養','詛咒':'咒詛','嘆息':'歎息',
  '唯一':'惟一','唯有':'惟有','唯獨':'惟獨','唯恐':'惟恐',
  '奧秘':'奧祕','秘訣':'祕訣','秘密':'祕密',
  '夠資格':'彀資格','能夠':'能彀','不夠':'不彀','夠了':'彀了','夠用':'彀用','足夠':'足彀','就夠':'就彀','已夠':'已彀',
  '生命读经':'生命讀經','教會':'召會',
  '裡':'裏','預':'豫','軟':'輭','耽':'躭','毀':'譭','群':'羣','衆':'眾',
  '吃':'喫','做':'作','著':'着','嗎':'麼',
  '哈利路亞':'阿利路亞','哈裡路亞':'阿利路亞','哈里路亞':'阿利路亞','哈利路亚':'阿利路亞','哈雷路亞':'阿利路亞',
  '經倫':'經綸','神聖的分次':'神聖的分賜','巴伯姊妹':'和受恩姊妹','巴伯姐妹':'和受恩姊妹',
};
const DENOMS = ['天主','羅馬','東正','基督','聖公','長老','浸信','衛理','信義','路德'];
const PROTECTED = ['啟示錄','嗎哪','甚麼嗎','著作','顯著','著名','著稱','做作',
  '口吃','小吃','吃吃','吃力','吃虧','吃苦','吃香','吃醋','吃重','吃緊','吃素','吃得消',
  '人才','天才','口才', ...DENOMS.map(d => d + '教會')];
const _tokens = [...new Set([...Object.keys(PAIRS), ...PROTECTED])].sort((a, b) => b.length - a.length);
const _re = new RegExp(_tokens.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');

/** 套用職事用字；回傳 {text, changes:[{before,after}], warnings} */
export function ministryWording(text, { hymn = false } = {}) {
  const changes = [];
  const pairs = hymn ? { '裡': '裏', '因著': '因着', '為著': '為着' } : PAIRS;
  const out = text.replace(_re, m => {
    if (PROTECTED.includes(m)) return m;
    const n = pairs[m];
    if (!n || n === m) return m;
    changes.push({ before: m, after: n });
    return n;
  });
  const warnings = [];
  if (!hymn) {
    if (/才/.test(out)) warnings.push('「才／纔」須依語意人工確認');
    if (/他/.test(out)) warnings.push('「他／祂／她」須依指涉人工確認');
  }
  return { text: out, changes, warnings };
}

/** 若含簡體字就先轉繁，再套職事用字 */
export function normalizeChinese(text, { wording = true } = {}) {
  let t = s2t(text);
  if (wording) t = ministryWording(t).text;
  return t;
}

/* ---------- 中文數字 ---------- */
const DIG = { '○': 0, '〇': 0, '零': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
export function zhNumToInt(s) {
  if (!s) return NaN;
  if (/^\d+$/.test(s)) return +s;
  if (s.includes('十')) {
    const [a, b] = s.split('十');
    return (a ? DIG[a] : 1) * 10 + (b ? DIG[b] : 0);
  }
  return +[...s].map(c => DIG[c]).join('');
}
const ZD = ['○', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
export function intToZhChapter(n) {
  if (n <= 10) return n === 10 ? '十' : ZD[n];
  if (n < 20) return '十' + ZD[n - 10];
  if (n < 100 && n % 10 === 0) return ZD[n / 10] + '十';
  return String(n).split('').map(d => ZD[+d]).join('');
}

/* ---------- 經節出處：偵測（上色用）與解析（附經文用） ---------- */
const ABBRS = BOOKS.map(b => b.abbr).sort((a, b) => b.length - a.length);
const CH = '[一二三四五六七八九十○]+';
const VS = '\\d+[上下]?(?:[～~]\\d+[上下]?)?';
const ONE = `(?:${CH})?${VS}(?:節)?`;
export const REF_SOURCE = `(?:(?:參)?(?:${ABBRS.join('|')})|(?<=[─—]))${CH}${VS}(?:[，,](?:${ABBRS.join('|')})?${ONE})*`;
export const REF_RE = new RegExp(REF_SOURCE, 'g');

/** 解析「弗三16～19，四4～6」→ [{osis, ch, from, to}] */
export function parseRefs(str, defaultBook = null) {
  const out = [];
  const re = new RegExp(`(${ABBRS.join('|')})?(${CH})?(\\d+)[上下]?(?:[～~](\\d+)[上下]?)?`, 'g');
  let book = defaultBook ? BY_OSIS[defaultBook] : null, ch = null, m;
  const s = str.replace(/^參/, '');
  while ((m = re.exec(s))) {
    if (m[1]) { book = BY_ABBR[m[1]]; ch = null; }
    if (m[2]) ch = zhNumToInt(m[2]);
    if (!book) continue;
    if (ch == null) ch = book.ch === 1 ? 1 : null;
    if (ch == null) continue;
    out.push({ osis: book.osis, ch, from: +m[3], to: m[4] ? +m[4] : +m[3] });
  }
  return out;
}

/* 英文出處（formatRefEn 的反向）。書名照 books.js 的英文縮寫，句點可有可無、空白寬鬆（「1 Cor.」「1Cor」「S. S.」都認）。 */
const EN_KEY = s => String(s).replace(/[.\s]/g, '').toLowerCase();
const BY_EN = Object.fromEntries(BOOKS.map(b => [EN_KEY(b.en), b]));
const EN_NAMES = BOOKS.map(b => b.en.trim()).sort((a, b) => b.length - a.length)
  .map(n => n.split(/\s+/).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\.$/, '') + '\\.?').join('\\s*'));
/** 解析「Eph. 3:16-19; 4:4-6」「1 Cor. 12:12, 13」「Jude 24」→ [{osis, ch, from, to}]；只有章沒有節（「John 3」）不算 */
export function parseRefsEn(str) {
  const out = [];
  const re = new RegExp(`(?:(${EN_NAMES.join('|')})\\s*)?(?:(\\d+)\\s*:\\s*)?(\\d+)(?:\\s*[-–—~]\\s*(\\d+))?`, 'gi');
  let book = null, ch = null, m;
  while ((m = re.exec(String(str || '')))) {
    if (m[0] === '') { re.lastIndex++; continue; }
    if (m[1]) { book = BY_EN[EN_KEY(m[1])] || null; ch = null; }
    if (!book) continue;
    if (m[2]) ch = +m[2];
    if (ch == null) { if (book.ch === 1) ch = 1; else continue; }
    out.push({ osis: book.osis, ch, from: +m[3], to: m[4] ? +m[4] : +m[3] });
  }
  return out;
}

/** {osis,ch,from,to} → 「約三16～18」 */
export function formatRefZh({ osis, ch, from, to }) {
  const b = BY_OSIS[osis]; if (!b) return '';
  const c = b.ch === 1 ? '' : intToZhChapter(ch);
  return `${b.abbr}${c}${from}${to && to !== from ? '～' + to : ''}`;
}
/** 綱目附經文的標籤：「弗3:16」「弗3:16~19」；只有一章的書「猶24」 */
export function verseLabel({ osis, ch, from, to }) {
  const b = BY_OSIS[osis]; if (!b) return '';
  return `${b.abbr}${b.ch === 1 ? '' : ch + ':'}${from}${to && to !== from ? '~' + to : ''}`;
}
export function formatRefEn({ osis, ch, from, to }) {
  const b = BY_OSIS[osis]; if (!b) return '';
  return `${b.en} ${b.ch === 1 ? '' : ch + ':'}${from}${to && to !== from ? '-' + to : ''}`;
}

/** 依漢字與拉丁字母比例判斷主要語言（略過 ~／> 經文、引文行，避免已插入的經文干擾判斷） */
export function textLang(text) {
  const s = String(text || '').replace(/^[>~][^\n]*/gm, '');
  const han = (s.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) || []).length;
  const latin = (s.match(/[A-Za-z]/g) || []).length;
  if (latin > han) return 'en';
  if (han > latin) return 'zh';
  return latin > 0 ? 'en' : 'zh';
}

/** 組成「~ 恢復本經文（出處）」一行；英文稿用英文恢復本，沒有該語言正文就回空字串（不要改用另一種語言硬插） */
export function formatVerseLine(ref, { zh = '', en = '' } = {}, lang = 'zh') {
  if (lang === 'en') {
    const body = String(en || '').trim();
    if (!body) return '';
    return `~ ${body} (${formatRefEn(ref)})`;
  }
  const body = String(zh || '').trim();
  if (!body) return '';
  return `~ ${body}（${formatRefZh(ref)}）`;
}

/** 講者只提到出處、沒有念出經文內文時，不應整段換成恢復本 */
export function isCitationSpoken(spoken) {
  const s = String(spoken || '').replace(/\s+/g, ' ').trim()
    .replace(/^["“”'‘’「」『』]+|["“”'‘’「」『』]+$/g, '').trim();
  if (s.length < 8) return true;
  if (s.length > 56) return false;
  if (/^(?:(?:in|from|see|cf\.?|consider)\s+(?:a\s+verse\s+like\s+)?)?[A-Za-z][A-Za-z0-9. ]+\d+\s*[:：.]\s*\d+(?:\s*[-–—~～]\s*\d+)?(?:\s*[,，]?\s*it\s+says)?[,.，。]?$/i.test(s)) return true;
  if (/^(?:在)?[\u4e00-\u9fff]{1,10}(?:第)?[零〇一二三四五六七八九十百\d]+(?:章)?[零〇一二三四五六七八九十百\d]+(?:[～~\-至到]*[零〇一二三四五六七八九十百\d]+)?(?:節)?(?:這樣的經文)?(?:[裏里])?(?:說|講)?[：:，,。]?$/.test(s)) return true;
  return false;
}

function verseCore(s) {
  return String(s || '')
    .replace(/^~\s*/, '')
    .replace(/[「」『』"“”'‘’]/g, '')
    .replace(/\s+/g, '')
    .trim();
}

/** 合併連續重複的經文段，並清掉夾在中間的孤立引號 */
export function cleanupVerseArtifacts(text) {
  if (!text) return text;
  let t = String(text).replace(/\r\n/g, '\n');

  // 『經文』／「經文」（可跨行）後面又緊跟同一段時，只留前面帶引號的那一次
  t = t.replace(/([『「])[ \t]*\n?([^『「』」\n]{20,})\n?[ \t]*([』」])[ \t]*\n+(?:~[ \t]*)?\2[ \t]*(?=\n|$)/g, '$1\n$2\n$3');

  const isQuoteOnly = s => /^[ \t]*["“”'‘’「」『』]+[ \t]*$/.test(s);
  const isClosingCjk = s => /^[ \t]*[」』]+[ \t]*$/.test(s);
  const unmatchedOpen = lines => {
    const s = lines.join('\n');
    return (s.match(/[『「]/g) || []).length > (s.match(/[』」]/g) || []).length;
  };

  const paras = t.split(/\n\s*\n/).map(p => p.replace(/^\s+|\s+$/g, ''));
  const kept = [];
  for (const p of paras) {
    if (!p) continue;
    if (isQuoteOnly(p) && !(isClosingCjk(p) && unmatchedOpen(kept))) continue;
    const c = verseCore(p);
    if (!c && isQuoteOnly(p)) { kept.push(p); continue; }
    if (!c) continue;
    if (kept.length) {
      const prev = kept[kept.length - 1];
      const pc = verseCore(prev);
      if (c === pc) continue;
      if (c.length >= 20 && pc.includes(c)) continue;
      if (pc.length >= 20 && c.includes(pc) && /^\s*~\s/.test(prev)) kept.pop();
    }
    kept.push(p);
  }
  t = kept.join('\n\n');

  // 同一段裏相鄰行重複（中間可夾孤立引號；成對的中文收引號要保留）
  const lines = t.split('\n');
  const out = [];
  for (const ln of lines) {
    if (isQuoteOnly(ln)) {
      if (isClosingCjk(ln) && unmatchedOpen(out)) out.push(ln);
      continue;
    }
    const c = verseCore(ln);
    if (c && c.length >= 20) {
      let prevCore = '';
      for (let j = out.length - 1; j >= 0; j--) {
        if (!out[j].trim() || isQuoteOnly(out[j])) continue;
        prevCore = verseCore(out[j]);
        break;
      }
      if (prevCore && (c === prevCore || prevCore.includes(c))) continue;
    }
    out.push(ln);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function bookFromAny(name) {
  if (!name) return null;
  return BY_OSIS[name] || BY_ABBR[name] || BY_ZH[name] || BOOKS.find(b => b.en.replace('.', '') === name.replace('.', '')) || null;
}

/* ---------- 恢復本經文（使用 hymn-translation 專案已建的中英對照語料） ---------- */
const _bookCache = new Map();
/* 語料與恢復本節數不同之處：把語料裏合在一起的經節拆開，後面的節號往後移。
 * 已逐章比對全本（以英文標準分節為準，恢復本另有的 約參15、啟十二18 語料已正確；詩篇第 0 節是詩題）。
 * 格式：{ 書卷: { 章: [[被合併的節, 英文拆點, 中文拆點], …] } } */
const VERSE_SPLITS = {
  '2Cor': { 13: [[12, 'All the saints', '眾聖徒']] },   // 林後十三12～14（語料把 12、13 合成一節）
};
function fixVersification(osis, book) {
  const fx = VERSE_SPLITS[osis]; if (!book || !book.c || !fx) return book;
  for (const [ch, splits] of Object.entries(fx)) {
    let arr = book.c[ch]; if (!arr) continue;
    for (const [n, enAt, zhAt] of splits) {
      const i = arr.findIndex(v => v[0] === n); if (i < 0) continue;
      const [, en, zh] = arr[i];
      const ei = en.indexOf(enAt), zi = zh.indexOf(zhAt);
      if (ei <= 0 || zi <= 0) continue;   // 語料已修正就不動
      arr = [...arr.slice(0, i).map(v => v),
        [n, en.slice(0, ei).trim(), zh.slice(0, zi)],
        [n + 1, en.slice(ei).trim(), zh.slice(zi)],
        ...arr.slice(i + 1).map(v => [v[0] + 1, v[1], v[2]])];
    }
    book.c[ch] = arr;
  }
  return book;
}
async function loadBook(osis) {
  if (!_bookCache.has(osis)) {
    const pr = corpusJson(`bible/${osis}.json`).then(b => fixVersification(osis, b)).catch(() => null);
    _bookCache.set(osis, pr);
    // 沒拿到就不要記住「這卷沒有」：下次查會再試（原本一失敗就整個工作階段都查不到）
    pr.then(b => { if (!b && _bookCache.get(osis) === pr) _bookCache.delete(osis); });
  }
  return _bookCache.get(osis);
}
/** 回傳 [{n, zh, en}] */
export async function getVerses({ osis, ch, from, to }) {
  const book = await loadBook(osis);
  const arr = book && book.c && book.c[String(ch)];
  if (!arr) return [];
  return arr.filter(v => v[0] >= from && v[0] <= (to || from)).map(v => ({ n: v[0], en: v[1], zh: v[2] }));
}
export async function verseText(ref, lang = 'zh') {
  const vs = await getVerses(ref);
  return vs.map(v => (vs.length > 1 ? (lang === 'zh' ? v.n : v.n) + ' ' : '') + v[lang]).join(lang === 'zh' ? '' : ' ');
}

/* ---------- 詩歌（hymn-translation 語料：大本 ch／補充本 ts） ---------- */
let _hymns = null;
export async function findHymn(kind, num) {
  if (!_hymns) _hymns = corpusJson('hymns.json');
  const d = await _hymns; if (!d) { _hymns = null; return null; }   // 沒拿到：下次再試
  const F = Object.fromEntries(d.fields.map((f, i) => [f, i]));
  const id = `${kind}/${num}`;
  const row = d.rows.find(r => r[F.zh_id] === id || r[F.en_id] === id);
  if (!row) return null;
  const full = await corpusJson(`hymn/${row[F.key]}.json`);
  return { key: row[F.key], zhTitle: row[F.zh_title], enTitle: row[F.en_title], stanzas: full ? full.stanzas : [] };
}

/* ---------- 斷句、正規化、相似度 ---------- */
export function splitSentences(text) {
  const out = [];
  // 一行開頭的「。？！；」要跟著後面那句走；整行只有標點的單獨成一句。不能讓任何字被丟掉（分段核對要求一字不差）
  const re = /[。！？；!?」』”]*[^。！？；!?\n]+[。！？；!?」』”]*|[。！？；!?」』”]+|\n/g;
  let m;
  while ((m = re.exec(text))) { const s = m[0]; if (s.trim()) out.push(s); }
  return out;
}
export function norm(s) {
  return s.replace(/[\s　，。、；：？！「」『』（）()《》〈〉…─—－\-.,;:!?"'“”‘’~～\[\]【】]/g, '').toLowerCase();
}
function bigrams(s) {
  const a = [];
  for (let i = 0; i < s.length - 1; i++) a.push(s.slice(i, i + 2));
  if (s.length === 1) a.push(s);
  return a;
}
/** 綱要句 p 在 w 裏出現的程度（0～1）：p 的雙字組有多少比例出現在 w */
export function containment(p, w) {
  const bp = bigrams(norm(p)); if (!bp.length) return 0;
  const bw = new Map();
  for (const g of bigrams(norm(w))) bw.set(g, (bw.get(g) || 0) + 1);
  let hit = 0;
  for (const g of bp) { const c = bw.get(g); if (c) { hit++; bw.set(g, c - 1); } }
  return hit / bp.length;
}

/* ---------- 差異顯示（diff-match-patch） ---------- */
export function diffHtml(a, b) {
  const D = globalThis.diff_match_patch; if (!D) return escapeHtml(b);
  const dmp = new D(); const d = dmp.diff_main(a, b); dmp.diff_cleanupSemantic(d);
  return d.map(([op, t]) => op === 0 ? escapeHtml(t) : op === -1 ? `<del>${escapeHtml(t)}</del>` : `<ins>${escapeHtml(t)}</ins>`).join('');
}
/** 統計插入的實義字（不含標點空白）——用來警示 AI 是否偷加字 */
export function insertedWords(a, b) {
  const D = globalThis.diff_match_patch; if (!D) return '';
  const dmp = new D(); const d = dmp.diff_main(a, b); dmp.diff_cleanupSemantic(d);
  return d.filter(([op]) => op === 1).map(([, t]) => norm(t)).join('');
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
export function fmtTime(sec) {
  sec = Number.isFinite(sec) && sec >= 0 ? sec : 0;
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
  return (h ? h + ':' : '') + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}

/* ---------- 職事常用詞（給語音辨識「自訂詞彙」用，最多約 100 個效果最好） ---------- */
import { LEX_ASR_ZH } from './ministry-lexicon.js';
export const MINISTRY_TERMS_BASE = `神聖的分賜 神聖的經綸 經綸 分賜 召會 基督的身體 新耶路撒冷 生機的救恩 法理的救贖 變化 模成 榮化 那靈 賜生命的靈 包羅萬有 三一神 經過過程 終極完成 調和 調和的靈 神人 神人生活 神成為人 人在生命和性情上成為神 錫安 得勝者 職事 職事書報 晨興聖言 生命讀經 結晶讀經 李常受 倪柝聲 恢復本 主的恢復 地方召會 一的立場 長老 負責弟兄 全時間訓練 特會 申言 小排 牧養 人的靈 魂 心思 良心 十字架 復活 升天 喫主 享受基督 實際 實化 彰顯 建造 配搭 交通 禱讀 呼求主名 阿們 哈利路亞 以馬內利 七倍加強的靈 金燈臺 至聖所 帳幕 美地 神的國 國度 基督的豐富 內住 生命之律 生命的供應 成全聖徒 身體的實際 水流職事站 台灣福音書房 詩歌 補充本 綱目 篇題 讀經`.split(/\s+/);
/** 內建職事詞：原有的詞 + 主恢復用語庫的中文詞（人名、地名、用詞），給語音辨識的自訂詞彙用 */
export const MINISTRY_TERMS = [...new Set([...MINISTRY_TERMS_BASE, ...LEX_ASR_ZH])];
