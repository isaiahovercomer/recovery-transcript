// 會議記錄範本第 2 階段（0.32.0）：把 AI 依樣本歸納的範本整理成第 1 階段的範本格式（template-prompt.js 讀的 body）。
// 純函式，不碰畫面，前台與測試共用。toTrad：簡轉繁＋職事用字（前台傳 normalizeChinese，借著會變成藉着）。

/** 0.39.0：標題寫法結尾的「記要」一律寫「紀要」（舊範本裏存的還是「記要」，產生時照新寫法） */
export const minutesTitleWording = s => String(s || '').replace(/記要$/, '紀要');
export const HEADER_KEYS = ['date', 'time', 'place', 'chair', 'recorder', 'attend', 'absent'];
export const HEADER_KEY_ZH = { date: '日期', time: '時間', place: '地點', chair: '主席', recorder: '記錄', attend: '出席', absent: '請假' };
// 標籤猜欄位（AI 沒給 key 或給錯時用）
const KEY_BY_LABEL = [
  [/日期|日子/, 'date'], [/時間/, 'time'], [/地點|地址|會所|場地/, 'place'], [/主席|主持/, 'chair'],
  [/記錄|紀錄|記要整理|紀要整理/, 'recorder'], [/出席|與會|參加/, 'attend'], [/請假|缺席|未到/, 'absent'],
];
export const KNOWN_APPENDICES = ['待辦事項總表', '重要日程', '下次會議', '數字摘要'];
export const DRAFT_LIMITS = { name: 80, category: 40, description: 500, item: 200, list: 60, rules: 40, rule: 600, text: 2000, header: 16, sampleChars: 24000, totalChars: 90000, samples: 8 };

const str = (v, n, f) => f(String(v == null ? '' : v).replace(/\s+$/g, '').replace(/^\s+/g, '')).slice(0, n);
const uniq = a => [...new Set(a)];

/** 「樣本 1、2」「[1,3]」「2」都轉成 [1,2]；只留 1～n 之間的號碼 */
export function parseFrom(v, n = DRAFT_LIMITS.samples) {
  const raw = Array.isArray(v) ? v.join(',') : String(v == null ? '' : v);
  const nums = (raw.match(/\d+/g) || []).map(Number).filter(x => Number.isInteger(x) && x >= 1 && x <= n);
  return uniq(nums).sort((a, b) => a - b);
}
export function citeLabel(from) {
  const a = Array.isArray(from) ? from : [];
  return a.length ? `依據：樣本 ${a.join('、')}` : '依據：未註明';
}
function strList(v, n, f) {
  const a = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/\n|、|；/) : [];
  const out = [];
  for (const x of a) {
    const s = str(typeof x === 'object' && x ? (x.text || x.name || '') : x, DRAFT_LIMITS.item, f);
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= n) break;
  }
  return out;
}
export function guessHeaderKey(label) {
  for (const [re, k] of KEY_BY_LABEL) if (re.test(String(label || ''))) return k;
  return '';
}

/**
 * AI 回傳（或使用者表單）→ { template: { name, category, description, body }, warnings }
 * body 與第 1 階段相同（schema 1），另外加：
 *   learnedRules: [{ text, from:[樣本號碼], by:'ai'|'user' }]（template-prompt 只取 text）
 *   evidence: { 欄位: [樣本號碼] }、sources: [{ n, label, kind, chars }]（只存來源名稱，不存原文）
 */
export function normalizeTemplateDraft(raw, { nSamples = DRAFT_LIMITS.samples, toTrad = x => x, sources = null } = {}) {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const src = r.body && typeof r.body === 'object' ? { ...r, ...r.body } : r;
  const f = s => toTrad(String(s));
  const warnings = [];
  const L = DRAFT_LIMITS;

  let name = str(r.name, L.name, f);
  if (!name) { name = '新的交通會議範本'; warnings.push('AI 沒有給範本名稱，先用「新的交通會議範本」，請改成這類會議的名稱。'); }

  // 表頭：key 只能是已知欄位或 x1、x2…（自訂欄位）；同一個 key 只留第一個
  const header = [];
  let custom = 0;
  for (const x of Array.isArray(src.header) ? src.header : []) {
    if (!x || typeof x !== 'object') continue;
    const label = str(x.label, 20, f);
    let key = String(x.key || '').trim().toLowerCase();
    if (!HEADER_KEYS.includes(key) && !/^x\d{1,2}$/.test(key)) key = guessHeaderKey(label) || '';
    if (!key) key = 'x' + (++custom);
    if (header.some(y => y.key === key)) continue;
    const item = { key, label: label || HEADER_KEY_ZH[key] || '欄位' };
    const def = str(x.default, 80, f); if (def && key !== 'date') item.default = def;
    const hint = str(x.hint, 80, f); if (hint) item.hint = hint;
    header.push(item);
    if (header.length >= L.header) break;
  }
  if (!header.length) { for (const k of HEADER_KEYS) header.push({ key: k, label: HEADER_KEY_ZH[k] }); warnings.push('樣本看不出表頭欄位，先用通用的日期、時間、地點、主席、記錄、出席、請假。'); }
  else if (!header.some(x => x.key === 'date')) header.unshift({ key: 'date', label: '日期' });

  const roster = [];
  for (const x of Array.isArray(src.roster) ? src.roster : []) {
    const s = typeof x === 'string' ? str(x, L.item, f) : x && typeof x === 'object' ? [x.name, x.unit, x.role].map(v => str(v, 60, f)).filter(Boolean).join('｜') : '';
    if (s && !roster.includes(s)) roster.push(s);
    if (roster.length >= L.list) break;
  }

  const learnedRules = [];
  for (const x of [...(Array.isArray(src.rules) ? src.rules : []), ...(Array.isArray(src.learnedRules) ? src.learnedRules : [])]) {
    const text = str(typeof x === 'string' ? x : x && x.text, L.rule, f);
    if (!text || learnedRules.some(y => y.text === text)) continue;
    const from = parseFrom(x && typeof x === 'object' ? (x.from ?? x.source ?? x.samples) : '', nSamples);
    // 0.34.1：保留「從定稿學到的」（learned）來源，不再一律改成 ai
    learnedRules.push({ text, from, by: x && (x.by === 'user' || x.by === 'learned') ? x.by : 'ai' });
    if (learnedRules.length >= L.rules) break;
  }
  if (learnedRules.some(x => x.by === 'ai' && !x.from.length)) warnings.push('有些規則沒有註明出自哪一份樣本，請核對後再存。');

  const evidence = {};
  const ev = src.evidence && typeof src.evidence === 'object' ? src.evidence : {};
  for (const k of ['header', 'standingSections', 'mustCapture', 'glossary', 'numberStyle', 'appendices', 'footer', 'roster', 'longFellowship', 'recordPersonal', 'titlePattern']) {
    const a = parseFrom(ev[k], nSamples); if (a.length) evidence[k] = a;
  }

  const appendices = src.appendices == null ? KNOWN_APPENDICES.slice() : strList(src.appendices, 10, f);
  const body = {
    schema: 1,
    titlePattern: minutesTitleWording(str(src.titlePattern, 80, f) || '{date}{name}紀要'),
    header,
    standingSections: strList(src.standingSections, L.list, f),
    longFellowship: !!src.longFellowship,
    recordPersonal: src.recordPersonal == null ? true : !!src.recordPersonal,   // 健康、私事照記（Isaiah 定的原則）
    mustCapture: strList(src.mustCapture, L.list, f),
    glossary: strList(src.glossary, L.list, f),
    numberStyle: str(src.numberStyle, 400, f),
    appendices,
    footer: src.footer == null ? '記錄整理：AI 依錄音逐字稿整理，請記錄弟兄核對後發佈。' : str(src.footer, 300, f),
    roster,
    learnedRules,
    extraRules: str(src.extraRules, L.text, f),
    evidence,
  };
  // 0.34.1：「認出發言者」記下的提示要跟着範本走（以前在範本頁按儲存就被清掉）
  if (Array.isArray(src.speakerHints)) {
    body.speakerHints = src.speakerHints.filter(x => x && String(x.name || '').trim()).slice(0, 40).map(x => ({
      name: String(x.name).trim().slice(0, 40),
      topics: (Array.isArray(x.topics) ? x.topics : []).map(t => String(t || '').trim().slice(0, 40)).filter(Boolean).slice(0, 8),
      cues: (Array.isArray(x.cues) ? x.cues : []).map(t => String(t || '').trim().slice(0, 40)).filter(Boolean).slice(0, 8),
    }));
  }
  if (Array.isArray(sources)) body.sources = sources.slice(0, L.samples).map((s, i) => ({ n: i + 1, label: str(s.label, 120, x => x) || `樣本 ${i + 1}`, kind: String(s.kind || 'text').slice(0, 20), chars: Number(s.chars || (s.text || '').length) || 0 }));
  else if (Array.isArray(src.sources)) body.sources = src.sources.slice(0, L.samples);
  return {
    template: { name, category: str(r.category, L.category, f) || '交通會議', description: str(r.description, L.description, f), body },
    warnings,
  };
}

/** 一行一項的文字框 ⇄ 陣列 */
export const linesToList = (s, n = DRAFT_LIMITS.list) => uniq(String(s || '').split('\n').map(x => x.trim()).filter(Boolean)).slice(0, n);
export const listToLines = a => (Array.isArray(a) ? a : []).map(x => typeof x === 'string' ? x : x && x.text || '').filter(Boolean).join('\n');

/** 多份樣本合成給 AI 的一段文字；太長的截斷並回報 */
export function combineSamples(samples) {
  const L = DRAFT_LIMITS;
  const list = (Array.isArray(samples) ? samples : []).filter(s => s && String(s.text || '').trim()).slice(0, L.samples);
  let left = L.totalChars;
  const cut = [];
  const blocks = list.map((s, i) => {
    let t = String(s.text).trim();
    const cap = Math.min(L.sampleChars, Math.max(0, left));
    if (t.length > cap) { t = t.slice(0, cap); cut.push(i + 1); }
    left -= t.length;
    return `【樣本 ${i + 1}：${String(s.label || '').trim() || '未命名'}】\n${t}\n【樣本 ${i + 1} 結束】`;
  });
  return { text: blocks.join('\n\n'), count: list.length, cut };
}

/** 「由 AI 產生範本」的系統提示 */
export function templateGenPrompt({ count = 1, category = '交通會議' } = {}) {
  return `你是召會事奉交通的記錄弟兄，要從${count}份同一類會議的記錄樣本，歸納出這類「${category || '交通會議'}」的會議記錄範本，之後 AI 會照這個範本，把新的會議逐字稿整理成同樣格式的紀要。

【原則】
1. 只歸納樣本裏實際看得到的寫法；樣本沒有的不要自己編。每一條規則、每一個欄位都要註明出自哪幾份樣本（樣本號碼，例：[1,2]）。
2. 歸納的是「格式與寫法」，不是這幾次會議的內容：不要把某一次會議的具體決議、數字、日期寫成規則；但這類會議每次都會出現的議題（常設議題）、常出席的人與他們的職分、常用詞要列出來。
3. 個人健康、休養、請假與私事：樣本有記的，照樣歸納成「照記」的規則，不要建議刪除。
4. 全部用繁體中文，職事用字：裏、祂、甚麼、召會、豫備、藉着（不用借著）。
5. 不要使用任何表情符號或圖示。

【輸出】只輸出一個 JSON 物件，欄位如下：
{
  "name": "範本名稱（這類會議的名稱，例：台灣福音工作照顧者交通）",
  "category": "分類（例：交通會議）",
  "description": "一兩句話說明這個範本適用的會議與特色",
  "titlePattern": "標題寫法，用 {date}、{name} 代表日期與會議名稱，例：{date}{name}紀要",
  "header": [{ "key": "date|time|place|chair|recorder|attend|absent，其他欄位用 x1、x2", "label": "樣本用的標籤", "default": "每次都一樣的值（沒有就省略）", "hint": "寫法範例" }],
  "standingSections": ["常設議題（大點標題，照樣本常見的順序）"],
  "longFellowship": true 或 false（樣本是否把重要弟兄的長篇交通完整記錄、保留第一人稱），
  "recordPersonal": true 或 false（樣本是否記錄健康、請假、私事），
  "mustCapture": ["一定要記的項目，例：人數、金額、截止期限、負責人"],
  "glossary": ["常用詞與正確寫法，例：高峰（非高鋒）"],
  "numberStyle": "數字、日期、時間的寫法",
  "appendices": ["本文之後的附錄標題，例：待辦事項總表、重要日程、下次會議、數字摘要；樣本沒有附錄就給空陣列"],
  "footer": "最後一行固定的文字（沒有就給空字串）",
  "roster": [{ "name": "稱呼（例：○○弟兄）", "unit": "所屬", "role": "常負責的事" }],
  "rules": [{ "text": "一條具體的格式或寫法規則（例：會中決定的事句末加【決議】）", "from": [1, 2] }],
  "evidence": { "header": [1], "standingSections": [1, 2], "mustCapture": [1], "glossary": [2], "numberStyle": [1], "appendices": [1], "footer": [1], "roster": [1], "longFellowship": [1], "recordPersonal": [1] }
}
rules 寫 5～20 條，涵蓋：編號與層次、決議與待辦的標法、附件的寫法、長篇交通的記法、人名與稱呼、其他樣本一致的習慣。`;
}

/** 試產用的會議資料（沒有真的會議，日期與表頭從逐字稿判斷） */
export function previewInfo(name) {
  const date = '（從逐字稿判斷）';
  return { date, title: `${String(name || '').trim() || '交通會議'}紀要`, time: '', place: '', chair: '', recorder: '', attend: '', absent: '', agenda: '' };
}
export const PREVIEW_CHARS = 6000;

/** 0.37.0：版本紀錄「看內容」——列出退回時會還原的全部內容（名稱＋範本本體每一項），沒填的也標「（未填）」 */
export function templateRevRows(rev) {
  const b = (rev && rev.body && typeof rev.body === 'object') ? rev.body : {};
  const list = a => (Array.isArray(a) ? a : []).map(x => typeof x === 'string' ? x : x && (x.text || x.name) || '').filter(Boolean);
  const yes = v => v ? '是' : '否';
  const header = (Array.isArray(b.header) ? b.header : []).map(x => x && (x.label || HEADER_KEY_ZH[x.key] || x.key) + (x.default ? `（預設：${x.default}）` : '') + (x.hint ? `（提示：${x.hint}）` : '')).filter(Boolean);
  const hints = (Array.isArray(b.speakerHints) ? b.speakerHints : []).map(x => x && x.name ? x.name + ((x.topics || []).length ? `：${x.topics.join('、')}` : '') : '').filter(Boolean);
  const rows = [
    ['範本名稱', rev && rev.name || ''],
    ['紀要標題寫法', minutesTitleWording(b.titlePattern || '')],
    ['表頭欄位', header],
    ['常設議題', list(b.standingSections)],
    ['重要弟兄的長篇交通完整記錄', yes(b.longFellowship)],
    ['健康、請假與私事照會議所說的記', yes(b.recordPersonal == null ? true : b.recordPersonal)],
    ['一定要記的項目', list(b.mustCapture)],
    ['常用詞與正確寫法', list(b.glossary)],
    ['數字、日期、時間寫法', b.numberStyle || ''],
    ['附錄', list(b.appendices)],
    ['最後一行固定文字', b.footer || ''],
    ['常出席的人', list(b.roster)],
    ['寫法規則', list(b.learnedRules)],
    ['其他補充規則', b.extraRules || ''],
  ];
  if (hints.length) rows.push(['發言者提示', hints]);
  return rows.map(([label, v]) => ({ label, items: Array.isArray(v) ? v : [], text: Array.isArray(v) ? '' : String(v || ''), empty: Array.isArray(v) ? !v.length : !String(v || '').trim() }));
}
