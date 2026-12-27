// 0.52.0：職事文字校對（工具 → 職事文字校對，按需載入）。
// 用字、綱目格式、經文與職事出處查核，規則對齊 recovery-outline-kit 的單一來源 data/outline-kit/rules-v1.2.json
// （職事文字用字規則 v1.2、recovery-format-guide v2）。上半部是純函式引擎（不碰 DOM，測試直接 import）；
// viewProofread 才畫畫面。檔案只在這台裝置的瀏覽器讀取與校對，不上傳伺服器。
// 原則：只有高把握的「安全修正」可以套用；「祂」「著（讀 zhuó）」「信息」「召會」等需要人工判斷的一律只提示，絕不自動改。
import { BIBLE_BY_ABBR, BIBLE_BY_NAME, SINGLE_CHAPTER, RULES_VERSION } from './bible-counts.js';
import { h, toast, withBusy, confirmBox } from './ui.js';
import { bindDropZone } from './drop-zone.js';
import { exportBar, loadExport } from './export-lazy.js';
import { safeFileStem } from './filenames.js';
import { docxText } from './docx-read.js';
import { extractPdfText } from './pdftext.js';
import { icon } from './icons.js';

export { RULES_VERSION };

/* ---------- 規則資料（與 rules-v1.2.json 同步；改規則請先改 recovery-outline-kit） ---------- */
const ZHU_WORDS = ['著作', '顯著', '著名', '著稱', '著述', '著錄', '名著', '專著', '巨著', '原著', '編著', '合著', '執著', '著者', '著書', '大著', '譯著', '論著', '遺著', '新著'];
const ZHUO_WORDS = ['著重', '著手', '着眼', '著眼', '著落', '著力', '著實', '著衣', '著裝', '著涼', '膠著', '附著'];
const CAI_NOUN_PREFIX = [...'人天口奇英秀鬼偏剛方適全庸奴蠢幹文多通'];
const CAI_ADVERB_NEXT = [...'可是算有得好用把領要會能'];
// 規則檔的例外，再加上用字規則 v1.2 對照表列的非進食義詞（吃吃、吃苦、吃醋、吃重、吃素、吃得消），保守不改
const CHI_KEEP = ['口吃', '小吃', '吃力', '吃虧', '吃緊', '吃驚', '吃香', '吃吃', '吃苦', '吃醋', '吃重', '吃素', '吃得消'];
const DENOMINATIONS = ['天主', '羅馬', '東正', '基督', '聖公', '長老', '浸信', '衛理', '信義', '路德'];
const WEI_WORDS = { 唯一: '惟一', 唯有: '惟有', 唯獨: '惟獨', 唯恐: '惟恐' };
const MI_WORDS = { 奧秘: '奧祕', 秘訣: '祕訣', 秘密: '祕密', 神秘: '神祕' };
const OLD_FORMS = { 軟: '輭', 耽: '躭', 毀: '譭', 群: '羣', 大衛: '大衞' };
export const DASH = '─';   // U+2500

/** 規則說明。kind：safe＝可自動修正、hint＝只提示；cat：wording 用字、outline 綱目、format 標點與出處格式、ref 經文與出處查核。
 *  W-JIAOHUI 在規則檔是 safe，這裏依 Isaiah 指示改為只提示（宗派名稱、引用他處都要人工判斷）。 */
export const RULES = {
  'W-LI': ['safe', 'wording', '裡→裏（單字替換）'],
  'W-ZUO': ['safe', 'wording', '所有「做」改「作」；「做作」不改'],
  'W-JIEZHE': ['safe', 'wording', '借着／借著／藉著→藉着'],
  'W-ZHE': ['safe', 'wording', '單獨的「著」→「着」；讀 zhù 的詞（著作、顯著…）保留「著」'],
  'W-ZHE-ZHU': ['safe', 'wording', '讀 zhù 的詞誤寫成「着」時改回「著」：着作→著作'],
  'W-ZHE-ZHUO': ['hint', 'wording', '讀 zhuó 的「著」（著重、著手等）規則未明定，保持原樣並提示'],
  'W-YU': ['safe', 'wording', '所有「預」字詞→「豫」（豫備、豫定、豫言…）'],
  'W-SHENME': ['safe', 'wording', '什麼／什麽／什嗎→甚麼'],
  'W-JIAOHUI': ['hint', 'wording', '教會→召會（宗派名稱、引用他處不改）；只提示，請人工確認'],
  'W-QISHI': ['safe', 'wording', '啟示→啓示；書名「啟示錄」與簡稱「啟」＋章節不改'],
  'W-QISHI-REV': ['safe', 'wording', '書名「啟示錄」與簡稱「啟」照官方寫法，誤寫成「啓」時改回「啟」'],
  'W-DENGTAI': ['safe', 'wording', '燈台→燈臺'],
  'W-CHI': ['safe', 'wording', '吃→喫；口吃、小吃、吃力、吃虧等非進食義不改'],
  'W-GOU': ['safe', 'wording', '夠→彀'],
  'W-WEI': ['safe', 'wording', '唯一、唯有、唯獨、唯恐→惟○'],
  'W-MI': ['safe', 'wording', '奧秘、秘訣、秘密、神秘→○祕'],
  'W-ZHONG': ['safe', 'wording', '衆→眾'],
  'W-WEIYANG': ['safe', 'wording', '餵養→餧養'],
  'W-ZUZHOU': ['safe', 'wording', '詛咒→咒詛'],
  'W-TANXI': ['safe', 'wording', '嘆息→歎息'],
  'W-MA': ['safe', 'wording', '「嗎」改「麼」；例外：嗎哪、甚麼嗎'],
  'W-CAI': ['safe', 'wording', '才能、才是等表「方始」的「才」→「纔」；人才、天才、口才等不改'],
  'W-ZIXUN': ['hint', 'wording', '「資訊」請確認是否應為「信息」（電腦術語可保留）'],
  'W-TA': ['hint', 'wording', '「他」若指神或主，官方寫「祂」；只提示，人工判斷'],
  'W-OLD': ['hint', 'wording', '沿用舊字形：輭、躭、譭、羣、大衞；只提示'],
  'W-ZHU': ['safe', 'wording', '恢復本註解出處寫「註」：見太五3註4'],
  'O-DUNHAO': ['safe', 'outline', '綱目編號後不加頓號，改用一個全形空格：壹、→壹　'],
  'O-SPACE': ['hint', 'outline', '綱目編號與文字之間用一個全形空格'],
  'O-L4-WIDTH': ['safe', 'outline', '第四層用半形小寫字母 a、b、c'],
  'O-L5-WIDTH': ['safe', 'outline', '第五層用半形小寫羅馬數字 i、ii、iii'],
  'O-L5-PAREN': ['hint', 'outline', '第五層寫成（一）時提示改為 i、ii、iii'],
  'O-SEQ': ['hint', 'outline', '同層編號應連續，且下層之前應有上層'],
  'D-DASH': ['safe', 'format', '長破折號統一用「─」（U+2500）'],
  'D-DASH-SPACE': ['safe', 'format', '長破折號與出處之間不加空格'],
  'R-ARABIC-CH': ['safe', 'format', '章用中文數字、節用阿拉伯數字，無冒號：約3:16→約三16'],
  'R-CH-SHI': ['safe', 'format', '章數不以「十」作中間位：二十一→二一'],
  'R-SEP': ['safe', 'format', '連續節用「～」，不連續節用全形逗號「，」'],
  'R-PAREN': ['safe', 'format', '括號內引用的標點放在全形右括號之內：（帖前一1，3～4，）'],
  'R-QUOTE': ['hint', 'format', '引用神的話官方綱目用『』，不用「」或“ ”'],
  'R-SPACE': ['safe', 'format', '書卷簡稱、章、節之間不留空格：太五 3→太五3'],
  'V-ABBR': ['hint', 'ref', '出處用附錄 A 官方書卷簡稱'],
  'V-ABBR-AMBIG': ['hint', 'ref', '約一／約二／約三與約壹／約貳／約參可能誤用'],
  'V-CHAPTER': ['hint', 'ref', '章數超出該卷總章數'],
  'V-VERSE': ['hint', 'ref', '節數超出該章總節數'],
  'V-ORDER': ['hint', 'ref', '範圍起訖倒置'],
  'V-SINGLE': ['hint', 'ref', '單章書卷（俄、門、約貳、約參、猶）只寫節'],
  'V-HYMN': ['hint', 'ref', '詩歌首數用中文數字、全形逗號'],
  'V-MIN-BOOK': ['hint', 'ref', '職事書報出處不加《》〈〉'],
  'V-MIN-PAGE': ['hint', 'ref', '職事書報頁碼用中文數字'],
  'V-MIN-RANGE': ['hint', 'ref', '職事書報頁碼範圍用「至」'],
  'V-MIN-COLON': ['hint', 'ref', '職事書報出處行結尾用全形冒號「：」'],
};
export const ruleKind = id => (RULES[id] || ['hint'])[0];
export const ruleCat = id => (RULES[id] || [, 'wording'])[1];
export const ruleDesc = id => (RULES[id] || [, , ''])[2];

/* ---------- 中文數字 ---------- */
const ZHC = '一二三四五六七八九十百○〇零';
const DIGITS = '○一二三四五六七八九';
const DVAL = { '○': 0, '〇': 0, '零': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '壹': 1, '貳': 2, '參': 3, '肆': 4, '伍': 5, '陸': 6, '柒': 7, '捌': 8, '玖': 9 };

/** 中文數字轉整數：官方逐位寫法（二一＝21、一一九＝119）與十位寫法（十二、二十、二十一）。 */
export function zhToInt(s) {
  s = String(s ?? '').trim();
  if (!s) return null;
  if (/^[0-9]+$/.test(s)) return +s;
  if ([...s].some(c => !(c in DVAL) && !'十百千'.includes(c))) return null;
  if (s.includes('百')) {
    const [a, b] = [s.slice(0, s.indexOf('百')), s.slice(s.indexOf('百') + 1)];
    const rest = b ? zhToInt(b) : 0;
    return rest == null ? null : (a ? DVAL[a] ?? 1 : 1) * 100 + rest;
  }
  if (s.includes('十')) {
    const [a, b] = [s.slice(0, s.indexOf('十')), s.slice(s.indexOf('十') + 1)];
    if (b && (b.length !== 1 || !(b in DVAL))) return null;
    return (a ? DVAL[a] ?? 1 : 1) * 10 + (b ? DVAL[b] : 0);
  }
  return [...s].reduce((n, c) => n * 10 + DVAL[c], 0);
}

/** 官方章數寫法：整十寫「十、二十」；11～19 寫「十一」～「十九」；其餘逐位寫（二一、三二、一一九）。 */
export function zhChapter(n) {
  if (n <= 0) return String(n);
  if (n === 10) return '十';
  if (n < 10) return DIGITS[n];
  if (n <= 19) return '十' + DIGITS[n % 10];
  if (n % 10 === 0 && n < 100) return DIGITS[n / 10] + '十';
  return [...String(n)].map(c => DIGITS[+c]).join('');
}
const isNonstandardChapter = s => /^[二三四五六七八九]十[一二三四五六七八九]$/.test(s);

/* ---------- 用字 ---------- */
function* indexesOf(text, w) {
  for (let i = text.indexOf(w); i !== -1; i = text.indexOf(w, i + w.length)) yield i;
}
/** text 的第 i 個字是否落在 words 其中一個詞裏；是就回傳那個詞。 */
function containsAt(text, i, words) {
  for (const w of words) {
    for (let k = text.indexOf(w, Math.max(0, i - w.length + 1)); k !== -1 && k <= i; k = text.indexOf(w, k + 1)) {
      if (i < k + w.length) return w;
    }
  }
  return null;
}
const REV_ABBR_AFTER = new RegExp(`^(?:[${ZHC}]+[0-9０-９]|[0-9０-９])`);
const BOOK_BEFORE_NOTE = new RegExp(`[創出利民申書士得撒王代拉尼斯伯詩箴傳歌賽耶哀結但何珥摩俄拿彌鴻哈番該亞瑪太可路約徒羅林加弗腓西帖提多門來彼猶啟壹貳參前後][${ZHC}]*[0-9]+[上下]?[，,]?$`);

/** 一行文字的用字修正與提示。回傳 [{start, end, old, new, rule, kind, message}]；safe 之間不重疊。 */
export function wordingEdits(text) {
  text = String(text ?? '');
  const edits = [], occ = new Uint8Array(text.length + 1);
  const add = (s, e, neu, rule, kind, message) => {
    if (kind === 'safe') {
      for (let k = s; k < e; k++) if (occ[k]) return;
      occ.fill(1, s, e);
    }
    edits.push({ start: s, end: e, old: text.slice(s, e), new: neu, rule, kind, message });
  };
  const each = (w, fn) => { for (const i of indexesOf(text, w)) fn(i); };
  const word = (from, to, rule) => each(from, i => add(i, i + from.length, to, rule, 'safe', `${from}→${to}`));

  for (const w of ['借着', '借著', '藉著']) word(w, '藉着', 'W-JIEZHE');
  for (const w of ['什麼', '什麽', '什嗎']) word(w, '甚麼', 'W-SHENME');
  word('燈台', '燈臺', 'W-DENGTAI');
  word('餵養', '餧養', 'W-WEIYANG');
  word('詛咒', '咒詛', 'W-ZUZHOU');
  word('嘆息', '歎息', 'W-TANXI');
  for (const [w, r] of Object.entries(WEI_WORDS)) word(w, r, 'W-WEI');
  for (const [w, r] of Object.entries(MI_WORDS)) word(w, r, 'W-MI');
  each('啓示錄', i => add(i, i + 1, '啟', 'W-QISHI-REV', 'safe', '書名「啟示錄」照官方寫法'));
  each('啓', i => {
    if (text.startsWith('啓示', i)) return;
    if (REV_ABBR_AFTER.test(text.slice(i + 1, i + 6))) add(i, i + 1, '啟', 'W-QISHI-REV', 'safe', '啟示錄簡稱「啟」照官方寫法');
  });
  each('啟示', i => { if (!text.startsWith('啟示錄', i)) add(i, i + 1, '啓', 'W-QISHI', 'safe', '啟示→啓示'); });
  each('裡', i => add(i, i + 1, '裏', 'W-LI', 'safe', '裡→裏'));
  each('做', i => { if (!text.startsWith('做作', i)) add(i, i + 1, '作', 'W-ZUO', 'safe', '做→作'); });
  each('預', i => add(i, i + 1, '豫', 'W-YU', 'safe', '預→豫'));
  each('夠', i => add(i, i + 1, '彀', 'W-GOU', 'safe', '夠→彀'));
  for (const w of ['众', '衆']) each(w, i => add(i, i + 1, '眾', 'W-ZHONG', 'safe', `${w}→眾`));
  each('吃', i => { if (!containsAt(text, i, CHI_KEEP)) add(i, i + 1, '喫', 'W-CHI', 'safe', '吃→喫'); });
  each('教會', i => {
    const prev2 = text.slice(Math.max(0, i - 2), i);
    if (!DENOMINATIONS.some(d => prev2.endsWith(d))) add(i, i + 2, '召會', 'W-JIAOHUI', 'hint', '「教會」官方寫「召會」；宗派名稱或引用他處不改，請人工確認');
  });
  each('嗎', i => {
    if (text.startsWith('嗎哪', i) || ['甚麼', '什麼', '什麽'].includes(text.slice(Math.max(0, i - 2), i))) return;
    add(i, i + 1, '麼', 'W-MA', 'safe', '嗎→麼');
  });
  each('才', i => {
    const nxt = text[i + 1] || '', prv = text[i - 1] || '';
    if (!CAI_ADVERB_NEXT.includes(nxt)) return;
    if (CAI_NOUN_PREFIX.includes(prv)) {
      if (nxt === '能') add(i, i + 1, null, 'W-CAI', 'hint', `「${prv}才能」可能是名詞「${prv}才」加「能」，或「${prv}」加「纔能」，請人工確認`);
      return;
    }
    if (nxt === '能' && '有無的'.includes(prv) && prv) return add(i, i + 1, null, 'W-CAI', 'hint', `「${prv}才能」可能是才幹義，也可能是「纔能」，請人工確認`);
    add(i, i + 1, '纔', 'W-CAI', 'safe', `才${nxt}→纔${nxt}`);
  });
  each('著', i => {
    if (containsAt(text, i, ZHU_WORDS)) return;
    const w2 = containsAt(text, i, ZHUO_WORDS);
    if (w2) return add(i, i + 1, null, 'W-ZHE-ZHUO', 'hint', `「${w2}」的「著」讀 zhuó，規則未明定，保持原樣請確認`);
    add(i, i + 1, '着', 'W-ZHE', 'safe', '著→着');
  });
  const zhuWrong = ZHU_WORDS.map(w => w.replace('著', '着'));
  each('着', i => {
    const w = containsAt(text, i, zhuWrong);
    if (w) add(i, i + 1, '著', 'W-ZHE-ZHU', 'safe', `「${w.replace('着', '著')}」讀 zhù，保留「著」`);
  });
  each('注', i => {
    if (!/[0-9一二三四五六七八九十]/.test(text[i + 1] || '')) return;
    const before = text.slice(Math.max(0, i - 10), i);
    const stripped = before.replace(/[見與並及和，, ]+$/, '');
    if (before.endsWith('見') || (stripped.length < before.length && BOOK_BEFORE_NOTE.test(stripped)) || BOOK_BEFORE_NOTE.test(before)) {
      add(i, i + 1, '註', 'W-ZHU', 'safe', '註解出處寫「註」');
    }
  });
  each('資訊', i => add(i, i + 2, null, 'W-ZIXUN', 'hint', '「資訊」請確認是否應為「信息」（電腦術語可保留）'));
  each('他', i => {
    if (text[i + 1] === '們' || '其吉'.includes(text[i - 1] || '\0')) return;
    add(i, i + 1, null, 'W-TA', 'hint', '「他」若指神或主，官方寫「祂」；請人工判斷，不自動替換');
  });
  for (const [w, r] of Object.entries(OLD_FORMS)) each(w, i => add(i, i + w.length, null, 'W-OLD', 'hint', `舊字形沿用：「${w}」官方寫「${r}」；只提示`));
  return edits.sort((a, b) => a.start - b.start || a.end - b.end);
}

/* ---------- 經文與職事出處解析（只處理出處字串，不含經文內容） ---------- */
// 空白一律限定最多 3 個：出處裏不會有長空白，也避免長空白讓相鄰的 \s* 大量回溯（畫面卡住）
const S = '\\s{0,3}';
const ARCH = `(?:[${ZHC}]+|[0-9]+(?=${S}[:：章]))`;
const SEP = '[～〜~－—–\\-至到]';
const HALF = '(?:上半|下半|上|下|半)';
const NONSTD_ABBR = {
  約一書: '約壹', 約二書: '約貳', 約三書: '約參', '約1書': '約壹', '約2書': '約貳', '約3書': '約參',
  約一: '約壹', 約二: '約貳', 約三: '約參', 約翰壹書: '約壹', 約翰貳書: '約貳', 約翰參書: '約參',
  啓: '啟', 歌前: '林前', 歌後: '林後',
};
const FULLNAME_ALT = { 啓示錄: '啟示錄', 曆代志上: '歷代志上', 曆代志下: '歷代志下', 馬拉基書: '瑪拉基書', 腓利比書: '腓立比書' };
const byLen = (a, b) => b.length - a.length;
const ABBR_ALT = Object.keys(BIBLE_BY_ABBR).sort(byLen).join('|');
const NAME_ALT = [...Object.keys(BIBLE_BY_NAME), ...Object.keys(FULLNAME_ALT)].sort(byLen).join('|');
const NONSTD_ALT = Object.keys(NONSTD_ABBR).sort(byLen).map(k => /^約[一二三]$/.test(k) ? `${k}(?![\\s0-9${ZHC}])` : k).join('|');
const HEAD_RE = new RegExp(`(參見|參|見)?${S}(${NONSTD_ALT}|${NAME_ALT}|${ABBR_ALT})(?![書卷])`, 'g');
const HEAD_SHU_RE = new RegExp(`(參見|參|見)?${S}(約[一二三123]書|約翰[一二三壹貳參]書)`, 'g');
const FIRST_RE = new RegExp(`${S}(?:(${ARCH})${S}[:：]?${S}(?:章${S})?)?${S}([0-9]+)${S}(節)?${S}(${HALF})?`, 'y');
const RANGE_RE = new RegExp(`(${S}${SEP}${S})(${ARCH})?${S}[:：]?${S}(?:章${S})?([0-9]+)${S}(?:節)?${S}(${HALF})?`, 'y');
const COMMA_RE = new RegExp(`([，,、;；])${S}(${ARCH})?${S}[:：]?${S}(?:章${S})?([0-9]+)${S}(節)?${S}(${HALF})?`, 'y');
const NOTE_RE = new RegExp(`${S}(?:[與並及和，,]${S})?[註注]${S}([0-9${ZHC}]+)`, 'y');
const LEFTOVER_COLON_RE = new RegExp(`${S}[:：]${S}([0-9]+)`, 'y');
const BOOK_PREV_OK = '參見與及和並在讀於的是為到至從';

function bookOf(t) {
  if (BIBLE_BY_ABBR[t]) return [t, null];
  if (NONSTD_ABBR[t]) return [NONSTD_ABBR[t], t];
  if (BIBLE_BY_NAME[t]) return [BIBLE_BY_NAME[t].abbr, t];
  if (FULLNAME_ALT[t]) return [BIBLE_BY_NAME[FULLNAME_ALT[t]].abbr, t];
  return [null, t];
}
const sticky = (re, text, pos) => { re.lastIndex = pos; return re.exec(text); };
const chapterOf = s => (s == null ? null : zhToInt(s));

function parseRefAt(text, start, bookText, lead, bodyStart) {
  const [book, nonstd] = bookOf(bookText);
  const k = text.indexOf(lead || bookText, start);
  if (k !== -1 && k < bodyStart) start = k;
  const ref = { raw: '', start, end: bodyStart, book, bookText, kind: 'scripture', segments: [], issues: [], see: lead === '參' || lead === '參見', note: '', lead: lead || '', singleWritten: false };
  const single = SINGLE_CHAPTER.includes(book);
  const m = sticky(FIRST_RE, text, bodyStart);
  if (!m) return null;
  const chText = m[1];
  // 不是單章書卷又沒寫章（例如行文中的「可3」）：不當成出處，避免誤報
  if (chText == null && !single) return null;
  if (nonstd && nonstd !== '啓') {
    if (/^約[一二三]$/.test(nonstd)) ref.issues.push(['V-ABBR-AMBIG', `「${nonstd}」若指約翰${nonstd[1]}書，應寫「${NONSTD_ABBR[nonstd]}」`, NONSTD_ABBR[nonstd]]);
    else ref.issues.push(['V-ABBR', `出處的書卷寫法「${nonstd}」不是官方簡稱，應寫「${book}」`, book]);
  }
  let chapter = chText == null ? 1 : chapterOf(chText);
  if (single && chText != null) ref.singleWritten = true;
  // 「約一五11」：約翰福音 11～19 章官方寫「十一」～「十九」，「一X」多半是約壹誤寫成約一
  if (bookText === '約' && chText && /^一[一二三四五六七八九]$/.test(chText)) {
    ref.issues.push(['V-ABBR-AMBIG', `「約${chText}」不是約翰福音的官方章數寫法（第 11～19 章寫「十一」～「十九」）；若指約翰一書，應寫「約壹${chText.slice(1)}${m[2]}」`, `約壹${chText.slice(1)}${m[2]}`]);
  }
  const segs = [[{ chapter, verse: +m[2], half: m[4] || '', chText: chText || '' }]];
  let pos = m.index + m[0].length;
  for (;;) {
    const rm = sticky(RANGE_RE, text, pos);
    if (rm) {
      if (rm[2] != null) chapter = chapterOf(rm[2]);
      segs[segs.length - 1].push({ chapter, verse: +rm[3], half: rm[4] || '', chText: rm[2] || '' });
      pos = rm.index + rm[0].length;
      continue;
    }
    const cm = sticky(COMMA_RE, text, pos);
    if (cm) {
      if (cm[2] != null) chapter = chapterOf(cm[2]);
      segs.push([{ chapter, verse: +cm[3], half: cm[5] || '', chText: cm[2] || '' }]);
      pos = cm.index + cm[0].length;
      continue;
    }
    break;
  }
  ref.segments = segs;
  ref.end = pos;
  // 「約一5:11」：約翰福音一章 5 節後面還跟着「:11」，多半是約翰一書五章 11 節
  const lc = bookText === '約' && /^[一二三]$/.test(chText) && segs.length === 1 && segs[0].length === 1 ? sticky(LEFTOVER_COLON_RE, text, pos) : null;
  if (lc) {
    const fix = `${NONSTD_ABBR['約' + chText]}${NONSTD_ABBR['約' + chText] === '約壹' ? zhChapter(+m[2]) : ''}${lc[1]}`;
    // 只提示、不把「:11」收進出處，免得被「章用中文數字」的安全修正改成「約一五11」
    ref.issues.push(['V-ABBR-AMBIG', `「約${chText}${m[2]}:${lc[1]}」看起來是約翰${chText}書的章:節，應寫「${fix}」`, fix]);
  }
  const nm = sticky(NOTE_RE, text, pos);
  if (nm) { ref.note = nm[1]; ref.kind = 'note'; ref.end = nm.index + nm[0].length; }
  ref.raw = text.slice(start, ref.end);
  return ref;
}

/** 逐一找出一行文字中的經文出處（含參看、註解）。 */
export function iterRefs(text) {
  text = String(text ?? '');
  const heads = [];
  for (const m of text.matchAll(HEAD_SHU_RE)) heads.push([m.index, m.index + m[0].length, m[2], m[1]]);
  const covered = heads.map(x => [x[0], x[1]]);
  for (const m of text.matchAll(HEAD_RE)) {
    if (covered.some(([a, b]) => a <= m.index && m.index < b)) continue;
    heads.push([m.index, m.index + m[0].length, m[2], m[1]]);
  }
  heads.sort((a, b) => a[0] - b[0]);
  const out = [];
  let lastEnd = -1;
  for (const [s, e, bt, lead] of heads) {
    if (s < lastEnd) continue;
    let bs = s + (lead ? lead.length : 0);
    while (bs < text.length && /\s/.test(text[bs])) bs++;
    // 書卷前一字是漢字（「工作」「你們」），多半是詞的一部分；破折號、標點、參見、與、及…之後才算出處
    if (!lead && bs > 0) {
      const prev = text[bs - 1];
      if (prev >= '\u4e00' && prev <= '\u9fff' && !BOOK_PREV_OK.includes(prev)) continue;
    }
    const ref = parseRefAt(text, s, bt, lead, e);
    if (!ref) continue;
    lastEnd = ref.end;
    out.push(ref);
  }
  return out;
}

const BARE_VERSE_RE = new RegExp(`(?<![0-9${ZHC}])([0-9]+(?:\\s*[～~－\\-]\\s*[0-9]+)?(?:\\s*[，,]\\s*[0-9]+(?:\\s*[～~－\\-]\\s*[0-9]+)?)*)\\s*節`, 'g');
const HYMN_RE = new RegExp(`(補充本)?詩歌(，|,)?\\s*([0-9${ZHC}]+(?:\\s*[，,、]\\s*[0-9${ZHC}]+)*)\\s*首`, 'g');
const MINISTRY_RE = new RegExp(`(《?[^，。；：《\\n》、─]*?(?:文集|生命讀經)[^，。；：《\\n]*?)((?:，[^，。；：\\n]*?)*)[，,]\\s*([0-9${ZHC}]+)\\s*(?:頁)?\\s*(至|到|[～~－—–\\-])?\\s*([0-9${ZHC}]+)?\\s*頁\\s*([：:]?)`, 'g');

function refLabel(ref) {
  const parts = [];
  let prev = null;
  ref.segments.forEach((group, gi) => {
    parts.push(group.map((seg, si) => {
      let p = si === 0 && gi === 0 ? (ref.book || ref.bookText) : '';
      if (SINGLE_CHAPTER.includes(ref.book)) p += seg.verse;
      else {
        const ch = seg.chapter;
        if (ch != null && !(si > 0 && ch === group[0].chapter) && !(gi > 0 && si === 0 && ch === prev)) p += zhChapter(ch);
        p += seg.verse;
      }
      return p + seg.half.replace('半', '');
    }).join('～'));
    prev = group[group.length - 1].chapter;
  });
  let s = parts.join('，');
  if (ref.see) s = '參' + s;
  if (ref.note) s = (ref.lead === '見' ? '見' : '') + s + '註' + ref.note;
  return s;
}

function boundsIssues(ref) {
  const b = BIBLE_BY_ABBR[ref.book];
  if (!b) return [];
  const out = [];
  if (SINGLE_CHAPTER.includes(ref.book) && ref.singleWritten) {
    out.push(['V-SINGLE', `「${b.name}」是單章書卷，引用時只寫節，不寫章數`, ref.book + ref.segments[0][0].verse, 'error']);
  }
  for (const group of ref.segments) {
    for (const seg of group) {
      const ch = seg.chapter;
      if (ch == null) continue;
      if (ch < 1 || ch > b.chapters) {
        out.push(['V-CHAPTER', `章數 ${ch} 超出「${b.name}」的總章數 ${b.chapters}`, `確認章數（${b.name}共 ${b.chapters} 章）`, 'error']);
        continue;
      }
      const vmax = b.verses[ch - 1];
      if (seg.verse < 1 || seg.verse > vmax) out.push(['V-VERSE', `節數 ${seg.verse} 超出「${b.name}」第${zhChapter(ch)}章的總節數 ${vmax}`, `確認節數（該章共 ${vmax} 節）`, 'error']);
    }
    if (group.length >= 2) {
      const a = group[0], z = group[group.length - 1];
      if (a.chapter != null && z.chapter != null) {
        if (z.chapter < a.chapter || (z.chapter === a.chapter && z.verse < a.verse)) {
          out.push(['V-ORDER', `範圍起訖倒置：${a.verse}～${z.chapter !== a.chapter ? zhChapter(z.chapter) : ''}${z.verse}`, '範圍應由小到大', 'error']);
        } else if (z.chapter === a.chapter && z.verse === a.verse) out.push(['V-ORDER', '範圍起訖相同', '單節不必寫範圍', 'warning']);
      }
    }
  }
  return out;
}

/**
 * 經文與職事出處查核（verify-refs）：章節越界、單章書卷、範圍倒置、約一／約壹、詩歌與職事書報出處格式。
 * 回傳 { issues: [{line, col, text, rule, message, suggestion, severity}], entries: [{line, text, kind, normalized, bad}] }
 */
export function verifyLines(lines) {
  const issues = [], entries = [];
  lines.forEach((line, i) => {
    const ln = i + 1;
    const add = (col, text, rule, message, suggestion, severity = 'error') => issues.push({ line: ln, col, text: text.trim(), rule, message, suggestion: suggestion || '', severity });
    const refs = iterRefs(line), occupied = [];
    for (const ref of refs) {
      occupied.push([ref.start, ref.end]);
      const n0 = issues.length;
      for (const [rule, msg, sug] of ref.issues) add(ref.start + 1, ref.raw, rule, msg, sug, rule === 'V-ABBR-AMBIG' ? 'warning' : 'error');
      for (const [rule, msg, sug, sev] of boundsIssues(ref)) add(ref.start + 1, ref.raw, rule, msg, sug, sev);
      entries.push({ line: ln, text: ref.raw.trim(), kind: ref.kind, normalized: refLabel(ref), bad: issues.length > n0 });
    }
    // 只有節：1，4節（以同一行前一個出處的章查節數）
    for (const m of line.matchAll(BARE_VERSE_RE)) {
      if (occupied.some(([a, b]) => a <= m.index && m.index < b)) continue;
      const n0 = issues.length;
      const base = refs.filter(r => r.end <= m.index).pop();
      const b = base && BIBLE_BY_ABBR[base.book];
      if (b) {
        const last = base.segments[base.segments.length - 1];
        const ch = last[last.length - 1].chapter || 1;
        if (ch >= 1 && ch <= b.chapters) {
          const vmax = b.verses[ch - 1];
          for (const n of m[1].match(/[0-9]+/g)) if (+n > vmax) add(m.index + 1, m[0], 'V-VERSE', `節數 ${n} 超出「${b.name}」第${zhChapter(ch)}章的總節數 ${vmax}`, '確認節數');
        }
      }
      entries.push({ line: ln, text: m[0].trim(), kind: 'bare', normalized: m[0].replace(/\s+/g, '').replace(/[~\-－]/g, '～').replace(/,/g, '，'), bad: issues.length > n0 });
    }
    for (const m of line.matchAll(HYMN_RE)) {
      const n0 = issues.length, body = m[3];
      if (/[0-9]/.test(body)) add(m.index + 1, m[0], 'V-HYMN', '詩歌首數用中文數字', '如：詩歌二三五，二三七首');
      if (m[2] === ',') add(m.index + 1, m[0], 'V-HYMN', '「補充本詩歌，四三一首」的逗號用全形', '，', 'warning');
      if (/[,、]/.test(body)) add(m.index + 1, m[0], 'V-HYMN', '詩歌首數之間用全形逗號「，」', '，', 'warning');
      entries.push({ line: ln, text: m[0], kind: 'hymn', normalized: m[0].replace(/,/g, '，'), bad: issues.length > n0 });
    }
    // 職事書報出處行（文集、生命讀經）；很長又沒有「頁」的行不跑，免得正則太慢
    if (/文集|生命讀經/.test(line) && line.includes('頁') && line.length < 600) {
      for (const m of line.matchAll(MINISTRY_RE)) {
        const n0 = issues.length, raw = m[0];
        if (/[《》]/.test(raw)) add(m.index + 1, raw, 'V-MIN-BOOK', '職事書報出處不加《》', raw.replace(/[《》]/g, ''));
        if (/[〈〉]/.test(raw)) add(m.index + 1, raw, 'V-MIN-BOOK', '篇名不加〈〉', raw.replace(/[〈〉]/g, ''), 'warning');
        if (/[0-9]/.test(m[3]) || (m[5] && /[0-9]/.test(m[5]))) add(m.index + 1, raw, 'V-MIN-PAGE', '頁碼用中文數字', '如：二五八至二五九頁');
        if (m[4] && m[4] !== '至') add(m.index + 1, raw, 'V-MIN-RANGE', `頁碼範圍用「至」，不用「${m[4]}」`, '至');
        if (m[6] === ':') add(m.index + 1, raw, 'V-MIN-COLON', '出處行結尾用全形冒號「：」', '：', 'warning');
        entries.push({ line: ln, text: raw.trim(), kind: 'ministry', normalized: raw.trim(), bad: issues.length > n0 });
      }
    }
  });
  return { issues, entries };
}

export const KIND_ZH = { scripture: '經文', note: '註解', bare: '只有節', hymn: '詩歌', ministry: '職事書報' };

/** 去重的經文與出處核對清單（依類別、出處排序）。 */
export function dedupeRefs(entries) {
  const seen = new Map();
  for (const e of entries) {
    const key = e.kind + '\u0000' + e.normalized;
    if (!seen.has(key)) seen.set(key, { kind: e.kind, normalized: e.normalized, lines: [], variants: [], bad: false });
    const d = seen.get(key);
    if (!d.lines.includes(e.line)) d.lines.push(e.line);
    if (!d.variants.includes(e.text)) d.variants.push(e.text);
    d.bad = d.bad || !!e.bad;
  }
  const order = { scripture: 0, note: 1, bare: 2, hymn: 3, ministry: 4 };
  return [...seen.values()].sort((a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9) || (a.normalized < b.normalized ? -1 : a.normalized > b.normalized ? 1 : 0));
}

/** 只查經文出處（「生成綱目附經文」的簡明提示用）。 */
export function checkRefs(text) {
  const { issues, entries } = verifyLines(splitLines(text));
  return { issues, checklist: dedupeRefs(entries) };
}

/* ---------- 綱目編號 ---------- */
const L1 = '壹貳參肆伍陸柒捌玖拾', L2 = '一二三四五六七八九十';
const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii', 'xiii', 'xiv', 'xv'];
const FW_ROMAN = { 'ⅰ': 'i', 'ⅱ': 'ii', 'ⅲ': 'iii', 'ⅳ': 'iv', 'ⅴ': 'v', 'ⅵ': 'vi', 'ⅶ': 'vii', 'ⅷ': 'viii', 'ⅸ': 'ix', 'ⅹ': 'x' };
const LABEL_RES = [
  [1, new RegExp(`^([${L1}]+)([、.．])?([\\s\\u3000]*)`)],
  [5, /^(i|ii|iii|iv|v|vi|vii|viii|ix|x|xi|xii)(?![a-z])([、.．])?([\s\u3000]*)/],
  [5, /^([ⅰⅱⅲⅳⅴⅵⅶⅷⅸⅹ]+)([、.．])?([\s\u3000]*)/],
  [4, /^([a-z])(?![a-z])([、.．])?([\s\u3000]*)/],
  [4, /^([ａ-ｚ])(?![ａ-ｚ])([、.．])?([\s\u3000]*)/],
  [3, /^([0-9]+)([、.．])?([\s\u3000]*)/],
  [2, new RegExp(`^([${L2}]+)([、.．])?([\\s\\u3000]*)`)],
];

/** 一行是否為綱目點。和 recovery-outline-kit 不同：編號後面沒有頓號也沒有空白的（「一切」「參加」「2026年」）一律不算，避免一般文字被誤改。 */
export function detectLabel(line) {
  const stripped = line.replace(/^[ \t\u3000]+/, '');
  const indent = line.length - stripped.length;
  if (!stripped) return null;
  for (const [level, rx] of LABEL_RES) {
    const m = rx.exec(stripped);
    if (!m) continue;
    const [all, label, dun = '', sp = ''] = m;
    const rest = stripped.slice(all.length);
    if (!rest) continue;
    if (level === 2 && label === '十' && /^[字架]/.test(rest)) return null;
    if (!dun && !sp) continue;
    if (dun && /^[0-9０-９]/.test(rest)) continue;   // 1.5 倍、3.14
    if ((level === 2 || level === 3) && label.length > 3) continue;
    return { level, label, dun, sp, rest, start: indent, end: indent + all.length };
  }
  return null;
}
function labelValue(level, lab) {
  if (level <= 2) return zhToInt(lab);
  if (level === 3) return +lab;
  if (level === 4) return (lab >= 'ａ' && lab <= 'ｚ' ? lab.charCodeAt(0) - 0xFEE0 : lab.charCodeAt(0)) - 96;
  const r = [...lab].map(c => FW_ROMAN[c] || c).join('');
  return ROMAN.includes(r) ? ROMAN.indexOf(r) + 1 : null;
}
const isEnglishLine = line => {
  const cjk = (line.match(/[\u4e00-\u9fff]/g) || []).length, latin = (line.match(/[A-Za-z]/g) || []).length;
  return latin > 0 && latin > cjk * 2;
};
/** 整份看起來是綱目（至少三個綱目點，且有壹或一級）才檢查編號連續與（一）寫法，免得一般文章滿是提示。 */
function looksLikeOutline(lines) {
  let n = 0, top = false;
  for (const l of lines) {
    if (isEnglishLine(l)) continue;
    const info = detectLabel(l);
    if (info) { n++; if (info.level <= 2) top = true; }
  }
  return n >= 3 && top;
}

/* ---------- 一行的格式檢查（安全修正 safe、提示 hint） ---------- */
function dashChecks(line, safe) {
  for (const m of line.matchAll(/－|—|–|―|(?<!-)--(?!-)/g)) {
    const a = line[m.index - 1] || '', z = line[m.index + m[0].length] || '';
    if (/[0-9]/.test(a) && /[0-9]/.test(z)) continue;   // 數字之間是節的範圍，交給 R-SEP 改成「～」
    safe(m.index, m.index + m[0].length, DASH, 'D-DASH', `長破折號「${m[0]}」應統一用「─」（U+2500）`);
  }
  for (const m of line.matchAll(/[─－—–―]([ \u3000]+)(?=\S)/g)) {
    const s = m.index + 1;
    safe(s, s + m[1].length, '', 'D-DASH-SPACE', '長破折號與出處之間不加空格');
  }
  for (const m of line.matchAll(/(\S)([ \u3000]+)(?=[─－—–―])/g)) {
    const s = m.index + 1;
    safe(s, s + m[2].length, '', 'D-DASH-SPACE', '文字與長破折號之間不加空格');
  }
}

function refChecks(line, safe) {
  for (const ref of iterRefs(line)) {
    const raw = ref.raw, o = ref.start;
    // 阿拉伯數字章＋冒號：約3:16→約三16；單章書卷的「1:」直接拿掉
    for (const m of raw.matchAll(/(?<![0-9])([0-9]+)\s*[:：章]\s*(?=[0-9])/g)) {
      const ch = +m[1];
      if (SINGLE_CHAPTER.includes(ref.book) && ch === 1) safe(o + m.index, o + m.index + m[0].length, '', 'R-ARABIC-CH', '單章書卷只寫節');
      else if (ch > 0) safe(o + m.index, o + m.index + m[0].length, zhChapter(ch), 'R-ARABIC-CH', `章用中文數字、節用阿拉伯數字，不用冒號：${m[0].trim()}→${zhChapter(ch)}`);
    }
    for (const m of raw.matchAll(/[二三四五六七八九]十[一二三四五六七八九]/g)) {
      safe(o + m.index, o + m.index + 3, zhChapter(zhToInt(m[0])), 'R-CH-SHI', `章數「${m[0]}」不以「十」作中間位`);
    }
    for (const m of raw.matchAll(new RegExp(`(?<=[0-9上下半])\\s*([~〜～－—–\\-]|至|到)\\s*(?=[0-9${ZHC}])`, 'g'))) {
      if (m[0] !== '～') safe(o + m.index, o + m.index + m[0].length, '～', 'R-SEP', `連續節用全形波浪號「～」，不用「${m[1]}」`);
    }
    for (const m of raw.matchAll(new RegExp(`(?<=[0-9上下半])\\s*([,;；、]|，\\s+)\\s*(?=[0-9${ZHC}])`, 'g'))) {
      safe(o + m.index, o + m.index + m[0].length, '，', 'R-SEP', `不連續節用全形逗號「，」，不用「${m[1].trim() || m[0]}」`);
    }
    for (const m of raw.matchAll(new RegExp(`(?<=[${ZHC}])[ \\u3000]+(?=[0-9])|(?<=[約創出民申書士得伯詩箴傳歌賽耶哀結但何珥摩俄拿彌鴻哈番該亞瑪太可路徒羅加弗腓西多門來猶啟前後上下壹貳參])[ \\u3000]+(?=[0-9${ZHC}])`, 'g'))) {
      if (m.index + m[0].length < raw.trimEnd().length) safe(o + m.index, o + m.index + m[0].length, '', 'R-SPACE', '書卷簡稱、章、節之間不留空格');
    }
  }
}

function parenChecks(line, safe, hint) {
  for (const m of line.matchAll(/（([^（）]*)）([，。；、])/g)) {
    const inner = m[1];
    if (!iterRefs(inner).length && !/[0-9]\s*節/.test(inner)) continue;
    if (/[，。；、]$/.test(inner)) continue;
    const close = m.index + 1 + inner.length;
    safe(close, close + 2, m[2] + '）', 'R-PAREN', '括號內引用的標點放在全形右括號之內');
  }
  for (const m of line.matchAll(/\(([^()]*[\u4e00-\u9fff][^()]*)\)/g)) {
    if (iterRefs(m[1]).length) hint(m.index, m.index + m[0].length, '（' + m[1] + '）', 'R-PAREN', '中文綱目引用用全形括號（　）');
  }
}

export const splitLines = text => String(text ?? '').replace(/\r\n?/g, '\n').replace(/\f/g, '').split('\n');

/**
 * 完整校對。回傳
 *   lines：原稿各行；findings：[{id, line, col, start, end, rule, kind, cat, original, suggestion, message, severity}]
 *   （kind＝safe 可勾選套用；hint 只提示；cat＝ref 為經文出處異常）；checklist：去重出處清單；summary：{safe, hint, ref, total}
 */
export function proofread(text) {
  const lines = splitLines(text);
  const outline = looksLikeOutline(lines);
  const findings = [];
  const counters = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let seen = new Set();
  lines.forEach((line, i) => {
    const ln = i + 1, safeEdits = [], english = isEnglishLine(line);
    const safe = (start, end, suggestion, rule, message) => safeEdits.push({ start, end, suggestion, rule, message });
    const hint = (start, end, suggestion, rule, message) => findings.push({ line: ln, col: start + 1, start, end, rule, kind: 'hint', cat: ruleCat(rule), original: line.slice(start, end), suggestion: suggestion || '', message });
    for (const e of wordingEdits(line)) {
      if (e.kind === 'safe') safe(e.start, e.end, e.new, e.rule, e.message);
      else hint(e.start, e.end, e.new, e.rule, e.message);
    }
    const info = english ? null : detectLabel(line);
    if (info) {
      const { level: lv, label: lab, start: s0 } = info, labEnd = s0 + lab.length;
      if (lv === 4 && lab >= 'ａ' && lab <= 'ｚ') safe(s0, labEnd, String.fromCharCode(lab.charCodeAt(0) - 0xFEE0), 'O-L4-WIDTH', '第四層用半形小寫字母');
      if (lv === 5 && [...lab].some(c => FW_ROMAN[c])) safe(s0, labEnd, [...lab].map(c => FW_ROMAN[c] || c).join(''), 'O-L5-WIDTH', '第五層用半形小寫羅馬數字');
      if (info.dun) safe(labEnd, info.end, '\u3000', 'O-DUNHAO', `綱目編號後不加「${info.dun}」，改為一個全形空格`);
      else if (info.sp !== '\u3000') hint(labEnd, info.end, '\u3000', 'O-SPACE', '編號後官方用一個全形空格；目前的空白不是單一個全形空格，請確認');
      if (outline) {
        const val = labelValue(lv, lab);
        if (lv > 1 && !seen.has(lv - 1)) hint(s0, labEnd, '', 'O-SEQ', `第 ${lv} 層綱目點之前沒有出現第 ${lv - 1} 層`);
        if (val != null) {
          const expected = counters[lv] + 1;
          if (val !== expected && val !== 1) hint(s0, labEnd, '', 'O-SEQ', `第 ${lv} 層編號不連續：預期第 ${expected} 個，實際為「${lab}」`);
          counters[lv] = val;
        }
        for (let d = lv + 1; d <= 5; d++) counters[d] = 0;
        seen.add(lv);
        if (lv === 1) seen = new Set([1]);
      }
    }
    if (!english) {
      const pm = outline && line.match(new RegExp(`^[\\s\\u3000]*（[${L2}]+）`));
      if (pm) { const s = pm[0].indexOf('（'); hint(s, pm[0].length, 'i', 'O-L5-PAREN', '第五層官方用半形小寫羅馬數字 i、ii、iii；（一）是網頁版寫法，請確認層級'); }
      dashChecks(line, safe);
      refChecks(line, safe);
      parenChecks(line, safe, hint);
      const q = line.search(/[「」“”]/);
      if (q >= 0) hint(q, q + 1, '『』', 'R-QUOTE', '引用神的話官方綱目用『』，不用「」或“ ”；一般引號可保留，請確認');
    }
    // 重疊的安全修正只留先出現的一個（同位置先留用字），保證套用結果固定、可重複套用
    safeEdits.sort((a, b) => a.start - b.start || a.end - b.end);
    let pos = -1;
    for (const e of safeEdits) {
      if (e.start < pos || (e.start === pos && e.end === e.start)) continue;
      if (line.slice(e.start, e.end) === e.suggestion) continue;
      findings.push({ line: ln, col: e.start + 1, start: e.start, end: e.end, rule: e.rule, kind: 'safe', cat: ruleCat(e.rule), original: line.slice(e.start, e.end), suggestion: e.suggestion, message: e.message });
      pos = e.end;
    }
  });
  const { issues, entries } = verifyLines(lines);
  for (const it of issues) {
    findings.push({ line: it.line, col: it.col, start: it.col - 1, end: it.col - 1 + it.text.length, rule: it.rule, kind: 'hint', cat: 'ref', original: it.text, suggestion: it.suggestion, message: it.message, severity: it.severity });
  }
  findings.sort((a, b) => a.line - b.line || a.col - b.col || (a.kind === 'safe' ? 0 : 1) - (b.kind === 'safe' ? 0 : 1));
  findings.forEach((f, k) => { f.id = `f${k}`; });
  return { lines, findings, checklist: dedupeRefs(entries), summary: summarize(findings), outline };
}

export function summarize(findings) {
  const safe = findings.filter(f => f.kind === 'safe').length;
  const ref = findings.filter(f => f.cat === 'ref').length;
  return { safe, hint: findings.length - safe - ref, ref, total: findings.length };
}

/** 依選取的安全修正產生修正後各行；selected 是 id 的 Set，省略＝全部安全修正。「只提示」永遠不套用。 */
export function applyFixLines(lines, findings, selected = null) {
  const byLine = new Map();
  for (const f of findings) {
    if (f.kind !== 'safe' || (selected && !selected.has(f.id))) continue;
    if (!byLine.has(f.line)) byLine.set(f.line, []);
    byLine.get(f.line).push(f);
  }
  return lines.map((line, i) => {
    const list = byLine.get(i + 1);
    return list ? applyEdits(line, list) : line;
  });
}
function applyEdits(line, edits) {
  let out = '', pos = 0;
  for (const e of [...edits].sort((a, b) => a.start - b.start || a.end - b.end)) {
    if (e.start < pos) continue;
    out += line.slice(pos, e.start) + e.suggestion;
    pos = e.end;
  }
  return out + line.slice(pos);
}
export const applyFixes = (lines, findings, selected = null) => applyFixLines(lines, findings, selected).join('\n');

/** 套用全部安全修正（批次、測試用）。 */
export function fixText(text) {
  const r = proofread(text);
  return applyFixes(r.lines, r.findings);
}

/** 一行的改前／改後片段：[{t, del?, ins?}]，畫面只用文字節點畫（不解析 HTML）。 */
export function lineDiff(line, edits) {
  const before = [], after = [];
  let pos = 0;
  for (const e of [...edits].sort((a, b) => a.start - b.start || a.end - b.end)) {
    if (e.start < pos) continue;
    if (e.start > pos) { const t = line.slice(pos, e.start); before.push({ t }); after.push({ t }); }
    if (e.end > e.start) before.push({ t: line.slice(e.start, e.end), del: true });
    if (e.suggestion) after.push({ t: e.suggestion, ins: true });
    pos = e.end;
  }
  if (pos < line.length) { const t = line.slice(pos); before.push({ t }); after.push({ t }); }
  return { before, after };
}

/** 空白看得見：全形空格、半形空格、刪除。 */
export function visible(s) {
  if (s === '' || s == null) return '（刪除）';
  return String(s).replace(/\u3000/g, '〔全形空格〕').replace(/ /g, '〔空格〕').replace(/\t/g, '〔Tab〕');
}

/** Markdown 表格儲存格：跳脫 HTML 與表格符號，報告在任何 Markdown 檢視器裏都不會執行使用者的文字。 */
export function mdCell(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|').replace(/`/g, '\\`').replace(/\r?\n/g, ' ');
}

const CAT_ZH = { safe: '可自動修正', hint: '只提示', ref: '經文出處' };
const catOf = f => (f.cat === 'ref' ? 'ref' : f.kind);

/** 校對對照報告（Markdown）。 */
export function buildReport(result, { name = '', selected = null, date = new Date() } = {}) {
  const { lines, findings, checklist, summary } = result;
  const fixed = applyFixLines(lines, findings, selected);
  const applied = f => f.kind === 'safe' && (!selected || selected.has(f.id));
  const stamp = new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16).replace('T', ' ');
  const out = [
    `# 職事文字校對報告${name ? '：' + mdCell(name) : ''}`, '',
    `- 產生時間：${stamp}`,
    `- 規則：職事文字用字規則 v${RULES_VERSION}（recovery-outline-kit rules-v${RULES_VERSION}.json）`,
    `- 共 ${summary.total} 項：可自動修正 ${summary.safe} 項（已套用 ${findings.filter(applied).length} 項）、只提示 ${summary.hint} 項、經文出處異常 ${summary.ref} 項`,
    '', '## 逐項清單', '',
  ];
  if (!findings.length) out.push('沒有發現需要修正或提示的項目。');
  else {
    out.push('| 行 | 類別 | 規則 | 原文 | 建議 | 說明 | 已套用 |', '|---|---|---|---|---|---|---|');
    for (const f of findings) {
      out.push(`| ${f.line} | ${CAT_ZH[catOf(f)]} | ${f.rule} | ${mdCell(f.kind === 'safe' ? visible(f.original) : f.original)} | ${mdCell(f.kind === 'safe' ? visible(f.suggestion) : f.suggestion)} | ${mdCell(f.message)} | ${applied(f) ? '是' : '否'} |`);
    }
  }
  const changed = lines.map((l, i) => i).filter(i => lines[i] !== fixed[i]);
  out.push('', '## 改前／改後對照', '');
  if (!changed.length) out.push('沒有套用任何修正。');
  else {
    out.push('| 行 | 改前 | 改後 |', '|---|---|---|');
    for (const i of changed) out.push(`| ${i + 1} | ${mdCell(lines[i])} | ${mdCell(fixed[i])} |`);
  }
  out.push('', '## 經文與出處核對清單（去重）', '');
  if (!checklist.length) out.push('沒有找到經文或職事出處。');
  else {
    out.push('| 類別 | 出處 | 原文寫法 | 出現行 | 狀態 |', '|---|---|---|---|---|');
    for (const d of checklist) out.push(`| ${KIND_ZH[d.kind] || d.kind} | ${mdCell(d.normalized)} | ${mdCell(d.variants.join('；'))} | ${d.lines.join(', ')} | ${d.bad ? '需確認' : '格式正常'} |`);
  }
  out.push('', '> 「只提示」的項目（如「他／祂」、讀 zhuó 的「著」、「資訊／信息」、「教會／召會」、引號）需要人工判斷，本工具不會自動修改。', '');
  return out.join('\n');
}

/* ---------- 讀檔：只在瀏覽器本機處理 ---------- */
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const PROOF_ACCEPT = '.pdf,.docx,.doc,.txt,.md,.markdown,application/pdf,' + DOCX_MIME + ',application/msword,text/plain,text/markdown';
const MAX_FILE = 50 * 1024 * 1024;

/** 讀一個檔案的文字：PDF（pdf.js 抽文字層）、Word .docx、TXT／Markdown。回傳 {text, note}；無法讀取時丟出清楚的錯誤。 */
export async function readProofFile(file, onProgress, { pdfText = extractPdfText } = {}) {
  const name = String((file && file.name) || '檔案'), low = name.toLowerCase(), type = String((file && file.type) || '');
  if (file.size > MAX_FILE) throw new Error(`「${name}」超過 50MB，請分成幾個檔案，或把要校對的文字直接貼上。`);
  if (/\.doc$/.test(low) || type === 'application/msword') throw new Error(`「${name}」是舊版 Word（.doc），瀏覽器無法讀取：請在 Word 用「另存新檔」存成 .docx 或 PDF 後再上傳。`);
  if (/\.docx$/.test(low) || type === DOCX_MIME) {
    const r = await docxText(file).catch(e => { throw new Error(`讀取「${name}」失敗：${e.message || e}`); });
    if (!r.text.trim()) throw new Error(`「${name}」裏沒有讀到文字（可能整份都是圖片），請改用有文字的檔案或直接貼上。`);
    return { text: r.text, note: r.numbered > 3 ? '這份 Word 用了自動編號，壹、一、1 等編號讀不到，綱目編號的檢查可能不完整。' : '' };
  }
  if (/\.pdf$/.test(low) || type === 'application/pdf') {
    let r;
    try { r = await pdfText(file, onProgress, { lines: true }); } catch (e) {
      const pw = e && /password/i.test(e.name + ' ' + e.message);
      throw new Error(pw ? `「${name}」有密碼保護，請先解除密碼再上傳。` : `讀取「${name}」失敗（檔案可能損毀，或不是 PDF）：${(e && e.message) || e}`);
    }
    const text = r.text.replace(/\f/g, '').replace(/\n{3,}/g, '\n\n').trim();
    // 只要抽得出文字就接受（一兩句的短 PDF 也行）；完全沒有文字才當成掃描檔
    if (!text) throw new Error(`「${name}」沒有文字層（掃描檔或圖片 PDF），無法在本機抽出文字。請改用有文字的 PDF 或 Word 檔，或先用 OCR 辨識後把文字貼上。`);
    return { text, note: r.thin && (r.pageCount || 0) > 1 ? '這份 PDF 有不少頁幾乎沒有文字（可能是掃描頁），那些頁沒有校對到。' : '' };
  }
  if (/\.(txt|md|markdown)$/.test(low) || /^text\/(plain|markdown)/.test(type)) {
    const text = (await file.text()).replace(/^\uFEFF/, '');
    const bad = (text.match(/\uFFFD/g) || []).length;
    return { text, note: bad > Math.max(3, text.length / 200) ? '這個文字檔可能不是 UTF-8 編碼，部分字變成亂碼；請用記事本另存為 UTF-8 再上傳。' : '' };
  }
  throw new Error(`不支援「${name}」的格式。可用 PDF、Word（.docx）、TXT、Markdown（.md），或直接把文字貼上。`);
}

/** 上傳檔案的匯出名稱：去掉副檔名。 */
export const proofNameFromFile = name => String(name || '').replace(/\.[^.]+$/, '').trim();

/* ---------- 畫面 ---------- */
const STORE = 'rt-tool-proofread';
const LIST_CAP = 400, DIFF_CAP = 300;
const FILTERS = [['all', '全部'], ['safe', '可自動修正'], ['hint', '只提示'], ['ref', '經文出處']];

/** 工具 → 職事文字校對 */
export function viewProofread(box) {
  let st; try { st = JSON.parse(localStorage.getItem(STORE)) || {}; } catch { st = {}; }
  const state = { name: typeof st.name === 'string' ? st.name : '', result: null, selected: new Set(), filter: 'all' };
  const keep = () => { try { localStorage.setItem(STORE, JSON.stringify({ name: state.name, text: ta.value.length <= 300000 ? ta.value : '' })); } catch { /* 空間不足就不存 */ } };
  const status = h('div.pr-status', { role: 'status', 'aria-live': 'polite' });
  const say = (msg, kind = '') => status.replaceChildren(msg ? h('p.notice' + (kind ? '.' + kind : ''), null, msg) : null);
  const pick = h('input', { type: 'file', accept: PROOF_ACCEPT, hidden: true, onchange: () => { const f = pick.files[0]; pick.value = ''; if (f) loadFile(f); } });
  const drop = h('div.drop', { 'data-drop': 'proofread' },
    h('b', null, '上傳稿件'),
    h('span', null, '把 PDF、Word（.docx）、TXT 或 Markdown 拖到這裏，或按「選檔案」；也可以直接把文字貼到下方'),
    h('div.row.wrap.center', null, h('button.btn.primary', { type: 'button', onclick: () => pick.click() }, icon('file'), '選檔案')),
    pick);
  bindDropZone(drop, { onFiles: fs => fs.length > 1 ? say('一次校對一個檔案；請只拖一個檔案進來。', 'warn') : loadFile(fs[0]) });
  const nm = h('input.inp', { value: state.name, placeholder: '檔名（匯出時使用；例：2026 秋季特會 第一篇）', oninput: () => { state.name = nm.value.trim(); keep(); } });
  const ta = h('textarea.editor.pr-input', { spellcheck: false, value: typeof st.text === 'string' ? st.text : '', placeholder: '把要校對的文字貼在這裏（綱目、信息、逐字稿、文章都可以）。\n\n例：\n壹、在基督裡藉著祂的生命 — 弗3:16-19。\n一、我們什麼時候才能吃祂？（約六57），' });
  const results = h('div.pr-results');
  let staleT;
  ta.addEventListener('input', () => {
    clearTimeout(staleT);
    staleT = setTimeout(keep, 400);
    if (state.result) { state.result = null; results.replaceChildren(h('p.notice', null, '文字已修改，請按「開始校對」重新檢查。')); }
  });
  const runBtn = h('button.btn.primary', { type: 'button', onclick: e => withBusy(e.currentTarget, '正在校對…', async () => { await new Promise(res => setTimeout(res, 30)); run(); }) }, icon('search'), '開始校對');
  const clearBtn = h('button.btn', { type: 'button', onclick: async () => {
    if (ta.value.trim() && !await confirmBox('清除文字？', '清掉目前貼上或讀進來的文字和校對結果。', '清除')) return;
    ta.value = ''; state.name = ''; nm.value = ''; state.result = null; results.replaceChildren(); say(''); keep();
  } }, '清除');
  box.append(
    h('h1.pagetitle', null, '職事文字校對'),
    h('p.hint', null, `依「職事文字用字規則 v${RULES_VERSION}」與官方綱目格式，檢查用字、綱目編號、破折號與括號標點，並用 66 卷 1,189 章節數表查核經文出處。檔案只在這台裝置的瀏覽器讀取與校對，不會上傳到伺服器。`),
    drop, status,
    h('label.fld', null, h('span', null, '名稱'), nm),
    h('div.col', null, h('div.colhead', null, h('b', null, '要校對的文字')), ta),
    h('div.row.wrap', null, runBtn, clearBtn),
    results);
  if (ta.value.trim()) run();

  async function loadFile(file) {
    if (!file) return;
    say(`正在讀取「${file.name}」…`);
    try {
      const r = await readProofFile(file, (v, note) => say(note || `正在讀取「${file.name}」…（${Math.round(v * 100)}%）`));
      ta.value = r.text;
      state.name = proofNameFromFile(file.name); nm.value = state.name;   // 每次上傳新檔都改用新檔名

      keep();
      say(`已讀取「${file.name}」（${r.text.length.toLocaleString()} 字）` + (r.note ? '。' + r.note : ''), r.note ? 'warn' : '');
      run();
    } catch (e) {
      say((e && e.message) || '讀取失敗', 'warn');
    }
  }

  function run() {
    const text = ta.value;
    if (!text.trim()) { toast('請先上傳檔案或貼上文字', 'err'); return; }
    state.result = proofread(text);
    state.selected = new Set();
    state.filter = 'all';
    renderResults();
  }

  function renderResults() {
    const r = state.result;
    const { summary } = r;
    const list = h('ol.pr-list');
    const more = h('p.hint');
    const count = h('span.muted.pr-count');
    const preview = h('div.pr-diff');
    const stat = (key, label, n) => h('button.pr-stat.' + key, { type: 'button', 'aria-label': `${label} ${n} 項，只看這一類`, onclick: () => setFilter(key) }, h('b', null, String(n)), h('span', null, label));
    const filterBar = h('div.pr-filters', { role: 'group', 'aria-label': '篩選' });
    const setFilter = key => { state.filter = key; paintFilters(); paintList(); };
    const paintFilters = () => filterBar.replaceChildren(...FILTERS.map(([key, label]) => {
      const n = key === 'all' ? summary.total : summary[key];
      return h('button.btn.sm.pr-filter' + (state.filter === key ? '.on' : ''), { type: 'button', 'aria-pressed': String(state.filter === key), onclick: () => setFilter(key) }, `${label} ${n}`);
    }));
    const paintList = () => {
      const all = r.findings.filter(f => state.filter === 'all' || catOf(f) === state.filter);
      list.replaceChildren(...all.slice(0, LIST_CAP).map(itemRow));
      more.textContent = all.length > LIST_CAP ? `只列出前 ${LIST_CAP} 項（共 ${all.length} 項）；完整清單請下載校對對照報告。` : all.length ? '' : '這一類沒有項目。';
    };
    const itemRow = f => {
      const line = r.lines[f.line - 1] || '';
      const ctx = line.slice(Math.max(0, f.start - 14), f.start) + '【' + line.slice(f.start, Math.max(f.start, f.end)) + '】' + line.slice(f.end, f.end + 14);
      const change = f.kind === 'safe'
        ? h('div.pr-change', null, h('del', null, visible(f.original)), h('span.pr-arrow', { 'aria-hidden': 'true' }, ' → '), h('ins', null, visible(f.suggestion)))
        : h('div.pr-change', null, h('span.pr-orig', null, f.original), f.suggestion ? [h('span.pr-arrow', { 'aria-hidden': 'true' }, ' → '), h('span.pr-sug', null, f.suggestion)] : null);
      const body = h('div.pr-body', null,
        h('div.pr-head', null, h('span.pr-line', null, `第 ${f.line} 行`), h('span.chip.pr-kind.' + catOf(f), null, CAT_ZH[catOf(f)]), h('span.pr-rule', null, f.rule)),
        change,
        h('div.pr-msg', null, f.message),
        h('div.pr-ctx', null, ctx));
      if (f.kind !== 'safe') return h('li.pr-item.' + catOf(f), null, body);
      const cb = h('input', { type: 'checkbox', checked: state.selected.has(f.id), onchange: () => { if (cb.checked) state.selected.add(f.id); else state.selected.delete(f.id); refreshSelection(); } });
      return h('li.pr-item.safe', null, h('label.pr-pick', { title: '勾選＝套用這一項修正' }, cb, h('span.sr-only', null, `套用第 ${f.line} 行：${visible(f.original)} 改成 ${visible(f.suggestion)}`)), body);
    };
    const safeAll = r.findings.filter(f => f.kind === 'safe');
    const applyAll = h('button.btn.primary', { type: 'button', disabled: !safeAll.length, onclick: () => { safeAll.forEach(f => state.selected.add(f.id)); paintList(); refreshSelection(); toast(`已勾選全部 ${safeAll.length} 項安全修正`); } }, `一鍵套用全部安全修正（${safeAll.length}）`);
    const noneBtn = h('button.btn', { type: 'button', disabled: !safeAll.length, onclick: () => { state.selected.clear(); paintList(); refreshSelection(); } }, '全部取消');
    const writeBack = h('button.btn', { type: 'button', disabled: true, onclick: async () => {
      if (!await confirmBox('把修正寫回原稿？', `把已勾選的 ${state.selected.size} 項安全修正寫回上方的文字，然後重新校對。「只提示」的項目不會改。`, '寫回並重新校對')) return;
      ta.value = currentText(); keep(); run();
      say('已寫回原稿並重新校對。');
    } }, '寫回原稿並重新校對');
    function refreshSelection() {
      count.textContent = `已勾選 ${state.selected.size}／${safeAll.length} 項`;
      writeBack.disabled = !state.selected.size;
      paintPreview();
    }
    function paintPreview() {
      const byLine = new Map();
      for (const f of safeAll) if (state.selected.has(f.id)) { if (!byLine.has(f.line)) byLine.set(f.line, []); byLine.get(f.line).push(f); }
      const rows = [...byLine.keys()].sort((a, b) => a - b);
      if (!rows.length) { preview.replaceChildren(h('p.hint', null, '勾選上面的安全修正，或按「一鍵套用全部安全修正」，這裏會列出改前／改後對照。')); return; }
      const seg = s => s.del ? h('del', null, s.t) : s.ins ? h('ins', null, s.t) : s.t;
      preview.replaceChildren(...rows.slice(0, DIFF_CAP).map(ln => {
        const d = lineDiff(r.lines[ln - 1], byLine.get(ln));
        return h('div.pr-row', null, h('span.pr-line', null, `第 ${ln} 行`),
          h('div.pr-before', null, h('span.pr-tagline', null, '改前'), ...d.before.map(seg)),
          h('div.pr-after', null, h('span.pr-tagline', null, '改後'), ...d.after.map(seg)));
      }), rows.length > DIFF_CAP ? h('p.hint', null, `只列出前 ${DIFF_CAP} 行（共 ${rows.length} 行）；完整對照請下載報告。`) : null);
    }
    const refTable = r.checklist.length
      ? h('div.pr-tablewrap', null, h('table.tbl.pr-refs', null,
        h('thead', null, h('tr', null, h('th', null, '類別'), h('th', null, '出處'), h('th', null, '原文寫法'), h('th', null, '出現行'), h('th', null, '狀態'))),
        h('tbody', null, r.checklist.map(d => h('tr' + (d.bad ? '.bad' : ''), null,
          h('td', { 'data-label': '類別' }, KIND_ZH[d.kind] || d.kind), h('td', { 'data-label': '出處' }, d.normalized), h('td', { 'data-label': '原文寫法' }, d.variants.join('；')),
          h('td', { 'data-label': '出現行' }, d.lines.join(', ')), h('td', { 'data-label': '狀態' }, d.bad ? '需確認' : '格式正常'))))))
      : h('p.hint', null, '沒有找到經文或職事出處。');
    const nameOf = () => (state.name || '校對稿') + '（已校對）';
    const reportBtn = h('button.btn', { type: 'button', onclick: e => withBusy(e.currentTarget, '正在產生報告…', async () => {
      const m = await loadExport();
      const md = buildReport(r, { name: state.name, selected: state.selected });
      const filename = safeFileStem((state.name || '校對稿') + ' 校對對照報告', '校對對照報告', 80) + '.md';
      await m.downloadOrShare(new Blob(['\uFEFF' + md], { type: 'text/markdown;charset=utf-8' }), filename, { mime: 'text/markdown;charset=utf-8', toastMsg: `已產生報告：${filename}` });
    }, { err: '報告下載失敗：' }) }, '下載校對對照報告（Markdown）');
    results.replaceChildren(
      h('section.card.pr-summary', { 'aria-label': '校對結果' },
        h('h2', null, '校對結果'),
        summary.total ? null : h('p.notice', null, '沒有發現需要修正或提示的項目。'),
        h('div.pr-stats', null, stat('safe', '可自動修正', summary.safe), stat('hint', '只提示', summary.hint), stat('ref', '經文出處異常', summary.ref)),
        filterBar,
        h('div.row.wrap.pr-actions', null, applyAll, noneBtn, writeBack, count),
        h('p.hint', null, '勾選的「可自動修正」才會套用；「只提示」（他／祂、讀 zhuó 的著、資訊／信息、教會／召會、引號等）需要人工判斷，不會自動修改。'),
        list, more),
      h('section.card', null, h('h2', null, '改前／改後對照'), preview),
      h('section.card', null, h('h2', null, '經文與出處核對清單'), h('p.hint', null, `去重後共 ${r.checklist.length} 筆；章節依 66 卷 1,189 章節數表查核。`), refTable),
      h('section.card', null, h('h2', null, '匯出'),
        h('p.hint', null, '匯出內容＝原稿套用已勾選的安全修正（沒有勾選就是原稿）。'),
        exportBar(() => currentText().split('\n').map(t => ({ k: 'text', runs: [{ t }], verbatim: true })), nameOf, { label: '匯出修正後稿件', lead: true }),
        h('div.row.wrap', null, reportBtn)));
    paintFilters();
    paintList();
    refreshSelection();
  }

  function currentText() {
    const r = state.result;
    return r ? applyFixes(r.lines, r.findings, state.selected) : ta.value;
  }
}
