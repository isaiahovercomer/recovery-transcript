// 匯出／下載檔名：依聚會類型、篇數與輸出種類統一產生，並清掉檔案系統非法字元
const ILLEGAL = /[\\/:*?"<>|]+/g;

const ZH_DIGITS = { '零': 0, '〇': 0, '○': 0, '一': 1, '二': 2, '兩': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
const ZH_WORDS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
const EN_ORD = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20 };

/** 去掉非法字元、首尾與重複空白；空字時回傳 fallback */
export function safeFileStem(s, fallback = '未命名', max = 80) {
  const t = String(s || '').replace(ILLEGAL, ' ').replace(/\s+/g, ' ').trim();
  const out = t || fallback;
  const chars = [...out];
  return chars.length <= max ? out : chars.slice(0, max).join('').trim();
}

/** 中文數字（一、十一、二十一…，到 99）→ 整數 */
export function parseZhInt(s) {
  const t = String(s || '').trim();
  if (!t) return null;
  if (/^\d+$/.test(t)) return parseInt(t, 10);
  if (t === '十') return 10;
  let n = 0, i = 0;
  const dig = ch => (ch in ZH_DIGITS ? ZH_DIGITS[ch] : null);
  const bai = t.indexOf('百');
  if (bai >= 0) {
    const h = bai === 0 ? 1 : dig(t[0]);
    if (h == null) return null;
    n = h * 100; i = bai + 1;
  }
  const rest = t.slice(i);
  if (!rest) return n || null;
  const shi = rest.indexOf('十');
  if (shi >= 0) {
    const tens = shi === 0 ? 1 : dig(rest[0]);
    if (tens == null) return null;
    const onesPart = rest.slice(shi + 1);
    const ones = onesPart ? dig(onesPart) : 0;
    if (ones == null) return null;
    return n + tens * 10 + ones;
  }
  const d = dig(rest);
  return d == null ? null : n + d;
}

/** 1–99 → 一、十一、二十一 */
export function toZhInt(n) {
  n = n | 0;
  if (n <= 0 || n > 99) return String(n);
  if (n < 10) return ZH_WORDS[n];
  const tens = Math.floor(n / 10), ones = n % 10;
  const t = tens === 1 ? '十' : ZH_WORDS[tens] + '十';
  return ones ? t + ZH_WORDS[ones] : t;
}

const MSG_ZH = /第\s*([一二三四五六七八九十百零〇○兩\d]{1,6})\s*篇/;
const MSG_EN = /\bMessage\s+(?:No\.?\s*)?([A-Za-z]+|\d+)\b/i;
const MSG_EN_ROMAN = /\bMessage\s+(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII)\b/i;

function roman(s) {
  const m = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10, XI: 11, XII: 12 };
  return m[String(s || '').toUpperCase()] || null;
}

/**
 * 從聚會名稱或綱要文字找出篇數。
 * 回傳 { n, label }，label 為「第一篇」這種寫法；找不到則 null。
 */
export function extractMessageNo(...texts) {
  const blob = texts.filter(Boolean).join('\n');
  if (!blob) return null;
  const zh = blob.match(MSG_ZH);
  if (zh) {
    const n = parseZhInt(zh[1]);
    if (n > 0) return { n, label: '第' + toZhInt(n) + '篇' };
  }
  const rom = blob.match(MSG_EN_ROMAN);
  if (rom) {
    const n = roman(rom[1]);
    if (n) return { n, label: '第' + toZhInt(n) + '篇' };
  }
  const en = blob.match(MSG_EN);
  if (en) {
    const raw = en[1];
    const n = /^\d+$/.test(raw) ? parseInt(raw, 10) : (EN_ORD[raw.toLowerCase()] || null);
    if (n > 0) return { n, label: '第' + toZhInt(n) + '篇' };
  }
  return null;
}

function outlineText(p) {
  const o = p && p.outline;
  return o && o.text ? o.text : '';
}

/** 綱要裏的總題（「總題：神聖的分賜」→「神聖的分賜」）；沒有就回傳空字串 */
export function outlineSubject(text) {
  const m = String(text || '').match(/^[ \t　]*總題[：:][ \t　]*(.+)$/m);
  return m ? safeFileStem(m[1].trim(), '', 60) : '';
}

function rawName(p) {
  return String((p && p.name) || '').trim();
}

/** 去掉名稱裏已有的篇數、舊後綴，得到「聚會／會議名稱」本身 */
export function gatheringName(p) {
  let s = rawName(p);
  s = s.replace(MSG_ZH, ' ').replace(MSG_EN_ROMAN, ' ').replace(MSG_EN, ' ');
  s = s.replace(/[（(]?\s*翻譯\s*[）)]?/g, ' ');
  s = s.replace(/信息逐字稿|會議逐字稿|會議記錄|歸納總結|重點標註|綱目與逐字稿|綱目附經文|信息錄音/g, ' ');
  s = s.replace(/[－\-]\s*(逐字稿|譯文|綱要|錄音)\s*$/g, ' ');
  s = s.replace(/[（(]\s*聚會信息\s*[）)]|[（(]\s*交通會議\s*[）)]/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}

function messageMeta(p) {
  return extractMessageNo(rawName(p), outlineText(p));
}

function withMsg(title, msg, tail) {
  // tail 如「信息逐字稿」：有篇數時「名稱 第一篇信息逐字稿」，沒有時「名稱 信息逐字稿」
  const head = title ? title + ' ' : '';
  return (head + (msg ? msg.label : '') + tail).replace(/\s+/g, ' ').trim();
}

/**
 * 依輸出種類產生不含副檔名的檔名。
 * kind: transcript | translation | merged | analysis | summary | minutes | recording | outline | outlineVerses
 */
export function exportBasename(p, kind = 'transcript') {
  const meeting = p && p.type === 'meeting';
  // 0.30.36：沒有名稱的綱要（工具頁「生成綱目附經文」名稱留空）改用綱要的「總題」
  const fullTitle = gatheringName(p) || (!meeting && (kind === 'outline' || kind === 'outlineVerses') ? outlineSubject(outlineText(p)) : '');
  // 0.34.1：檔名最長 80 字。名稱太長時只縮短名稱，篇數、「信息逐字稿／會議記錄」與日期一定留着
  //（以前整串截到 80 字，後面的種類和日期會被切掉，不同種類的檔案變成同一個名字）
  const fb = meeting ? '會議記錄' : (kind === 'recording' ? '錄音' : '信息逐字稿');
  const full = buildStem(p, kind, fullTitle, meeting);
  const over = [...safeFileStem(full, fb, 10000)].length - 80;
  if (over <= 0 || !fullTitle) return safeFileStem(full, fb);
  const short = [...fullTitle].slice(0, Math.max(1, [...fullTitle].length - over)).join('').trim();
  return safeFileStem(buildStem(p, kind, short, meeting), fb);
}

function buildStem(p, kind, title, meeting) {
  const msg = meeting ? null : messageMeta(p);
  const date = p && /^\d{4}-\d{2}-\d{2}$/.test(p.date || '') ? p.date : '';

  let stem;
  if (meeting) {
    if (kind === 'transcript') stem = (title || '') + '會議逐字稿';
    else if (kind === 'recording') stem = (title || '') + (title ? ' ' : '') + '錄音';
    else stem = (title || '') + '會議記錄'; // minutes、歸納總結等
    if (!title && kind === 'recording') stem = '錄音';
    if (!title && kind === 'transcript') stem = '會議逐字稿';
    if (!title && kind !== 'recording' && kind !== 'transcript') stem = '會議記錄';
  } else {
    if (kind === 'translation') stem = withMsg(title, msg, '信息逐字稿（翻譯）');
    else if (kind === 'recording') stem = withMsg(title, msg, msg ? '信息錄音' : '錄音');
    else if (kind === 'outlineVerses') stem = withMsg(title, msg, '信息綱目附經文') || '綱目附經文';
    else if (kind === 'outline') stem = withMsg(title, msg, '信息綱要') || '綱要';
    else stem = withMsg(title, msg, '信息逐字稿'); // transcript、merged、analysis、summary
    if (!stem) {
      stem = kind === 'recording' ? '錄音' : kind === 'outline' ? '綱要' : kind === 'outlineVerses' ? '綱目附經文' : '信息逐字稿';
    }
  }

  if (kind === 'recording' && date && !stem.includes(date)) stem = stem + ' ' + date;
  return stem;
}

/** 檔名加上副檔名（副檔名不要點以外的雜訊） */
export function withExt(stem, ext) {
  const e = String(ext || '').replace(/^\./, '').replace(/[^.a-zA-Z0-9]+/g, '');
  const s = safeFileStem(stem, '未命名');
  return e ? s + '.' + e : s;
}
