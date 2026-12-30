// 各家文字模型的「限制設定表」與共用的錯誤分類、等待時間、切段大小計算。
// 前台與後端（Worker）共用，不能用到瀏覽器專屬的東西。
//
// 這裏的數字都是「保守值」：官方的確切上限會依帳號等級、模型版本變動，查不到或不確定時一律取小，
// 寫成常數就是為了方便之後依實際帳號調整（只改這一個檔案）。
//   ctx     單次請求輸入上限（token）
//   maxOut  單次輸出上限（token）；超過會被截斷（finish_reason=length／stop_reason=max_tokens／MAX_TOKENS）
//   rpm     每分鐘請求數（0＝沒有固定上限，只靠 429 提示）
//   tpm     每分鐘 token 額度（0＝沒有固定上限）；tpmIn=true 表示只算輸入（Claude、Gemini），否則輸入＋輸出一起算
//   otpm    每分鐘「輸出」token 額度（Claude 有；0＝沒有）
//   tps     輸出速度（token／秒）：用來估「這一段要跑幾秒」，每段目標 callSec 秒內完成
//   callSec 一次請求的目標秒數（透過前台→Worker 的非串流請求，Cloudflare 約 100 秒就會 524，所以要遠低於 100）
//   edgeSec 前台等 Worker 回應最多等幾秒（略低於 Cloudflare 100 秒）
export const EDGE_SEC = 95;
export const CALL_SEC = 60;
export const AI_LIMITS = {
  claude:   { ctx: 200000,  maxOut: 32000, rpm: 50,  tpm: 30000, tpmIn: true, otpm: 8000, tps: 50,  note: 'Claude（Tier 1 保守值：每分鐘 50 次、輸入 3 萬 token）' },
  openai:   { ctx: 128000,  maxOut: 16000, rpm: 500, tpm: 30000, tps: 35,  note: 'OpenAI（Tier 1 保守值：每分鐘 3 萬 token；推理模型輸出較慢）' },
  deepseek: { ctx: 64000,   maxOut: 8192,  rpm: 0,   tpm: 0,     tps: 30,  note: 'DeepSeek（deepseek-chat 輸出上限 8192；沒有固定頻率上限，忙時會 429）' },
  gemini:   { ctx: 1000000, maxOut: 65536, rpm: 15,  tpm: 10000, tpmIn: true, tps: 80,  note: 'Gemini（Tier 1：每分鐘輸入 1 萬 token；Tier 2 以上不限）' },
  groq:     { ctx: 131072,  maxOut: 32000, rpm: 30,  tpm: 8000,  tps: 250, note: 'Groq gpt-oss-120b（免費方案：每分鐘 8000 token）' },
  xai:      { ctx: 131072,  maxOut: 16000, rpm: 60,  tpm: 0,     tps: 60,  note: 'Grok（xAI）：目前本站只用在語音辨識；文字備援沒有接，表上先備好數值' },
};
/** 某一家（與模型）的限制；gemini 依方案（tier）調整，Tier 2 以上不事先限速 */
export function limitsFor(provider, model = '', { tier = '1' } = {}) {
  const base = AI_LIMITS[provider] || { ctx: 32000, maxOut: 4096, rpm: 30, tpm: 8000, tps: 30, note: '未知的模型：用最保守的值' };
  const l = { ...base, provider, model: String(model || ''), callSec: CALL_SEC, edgeSec: EDGE_SEC };
  if (provider === 'gemini' && String(tier) === '2') { l.tpm = 0; l.rpm = 0; }
  // deepseek-reasoner 之類的推理模型輸出上限較高，但仍取 deepseek-chat 的保守值（本站只用 deepseek-chat）
  return l;
}

/* ---------- token 估算（保守：寧可估多） ---------- */
const CJK = /[\u3400-\u9fff\uf900-\ufaff\u3000-\u303f\uff00-\uffef]/g;
export function estTokens(text) {
  const s = String(text || '');
  const cjk = (s.match(CJK) || []).length;
  return Math.ceil(cjk * 1.0 + (s.length - cjk) / 3.6);
}
/** 翻譯：每個原文字元大約產生多少「輸出 token」、佔多少「輸入 token」（取偏大的值；用實際 OpenAI 用量校正過） */
export const TRANSLATE_RATIO = {
  en2zh: { inPerChar: 0.28, outPerChar: 0.3 },
  zh2en: { inPerChar: 1.0, outPerChar: 0.8 },
};
export const MIN_UNIT_CHARS = 1500;   // 再小就沒有意義了
export const MIN_SPLIT_CHARS = 400;   // 小於這個字數的一段不再切

/**
 * 依「這一家」的限制算出翻譯每段最多幾個字元，讓每段都穩穩在上限以內：
 *   1. 輸出 ≤ 輸出上限的 60%（留給推理與格式）
 *   2. 輸出 ≤ 輸出速度 × 目標秒數（每次請求約 60 秒內跑完，不撞 Cloudflare 100 秒）
 *   3. 輸入＋輸出 ≤ 每分鐘 token 額度的 70%（單次請求不會一次就超過每分鐘額度）
 *   4. 輸入 ≤ 輸入上限的一半
 * 回傳 { maxChars, outTokens, gapMs, why }；gapMs 是兩次請求之間要隔多久，讓平均用量不超過每分鐘額度。
 */
export function planTranslate(provider, model, dir, { sysTokens = 1500, capChars = 0, tier = '1' } = {}) {
  const l = limitsFor(provider, model, { tier });
  const r = TRANSLATE_RATIO[dir === 'zh2en' ? 'zh2en' : 'en2zh'];
  const cands = [];
  cands.push(['輸出上限', Math.floor(l.maxOut * 0.6 / r.outPerChar)]);
  cands.push(['輸出速度', Math.floor(l.tps * l.callSec / r.outPerChar)]);
  if (l.tpm > 0) cands.push(['每分鐘額度', Math.floor((l.tpm * 0.7 - sysTokens) / (l.tpmIn ? r.inPerChar : r.inPerChar + r.outPerChar))]);
  if (l.otpm > 0) cands.push(['每分鐘輸出額度', Math.floor(l.otpm * 0.7 / r.outPerChar)]);
  cands.push(['輸入上限', Math.floor((l.ctx * 0.5 - sysTokens) / r.inPerChar)]);
  let [why, maxChars] = cands.reduce((a, b) => (b[1] < a[1] ? b : a));
  if (capChars > 0 && capChars < maxChars) { maxChars = capChars; why = '全站每段上限'; }
  maxChars = Math.max(MIN_UNIT_CHARS, maxChars);
  const inTok = Math.ceil(maxChars * r.inPerChar) + sysTokens, outTok = Math.ceil(maxChars * r.outPerChar);
  const need = [2000];
  if (l.tpm > 0) need.push(Math.ceil((l.tpmIn ? inTok : inTok + outTok) / (l.tpm * 0.8) * 60000));
  if (l.otpm > 0) need.push(Math.ceil(outTok / (l.otpm * 0.8) * 60000));
  if (l.rpm > 0) need.push(Math.ceil(60000 / (l.rpm * 0.8)));
  const gapMs = Math.min(60000, Math.max(...need));
  return { maxChars, outTokens: l.maxOut, gapMs, why, provider, limits: l };
}

/** 判斷輸出是不是被截斷 */
export function isTruncatedFinish(finish) {
  return /^(length|max_tokens|max_output_tokens|MAX_TOKENS|model_context_window_exceeded)$/i.test(String(finish || '').trim());
}
export function truncatedError(provider, finish, extra = {}) {
  return Object.assign(new Error(`輸出被截斷（${provider || 'AI'}：${finish || 'length'}），會自動把這一段切小重做。`), { truncated: true, tooLarge: false, provider, finish, ...extra });
}

/* ---------- 等待時間 ---------- */
/** 解析 "6m0s"、"1.5s"、"250ms"、"1h2m3s"、"12"（秒）→ 毫秒；解析不了回 0 */
export function parseDurationMs(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return 0;
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s) * 1000);
  let ms = 0, hit = false;
  for (const m of s.matchAll(/(\d+(?:\.\d+)?)\s*(ms|h|m|s)/gi)) {
    hit = true;
    const n = Number(m[1]), u = m[2].toLowerCase();
    ms += u === 'ms' ? n : u === 's' ? n * 1000 : u === 'm' ? n * 60000 : n * 3600000;
  }
  return hit ? Math.round(ms) : 0;
}
/** 從回應標頭算「要等幾毫秒」：Retry-After（秒或日期）、OpenAI 的 x-ratelimit-reset-*（6m0s）、Claude 的 anthropic-ratelimit-*-reset（時間點）。headers 可以是 Headers 或普通物件 */
export function waitFromHeaders(headers, nowMs = Date.now()) {
  const get = k => { try { if (!headers) return ''; if (typeof headers.get === 'function') return headers.get(k) || ''; const key = Object.keys(headers).find(x => x.toLowerCase() === k); return key ? String(headers[key]) : ''; } catch { return ''; } };
  const out = [];
  const ra = get('retry-after');
  if (ra) {
    const sec = parseDurationMs(ra);
    if (sec) out.push(sec);
    else { const t = Date.parse(ra); if (t > nowMs) out.push(t - nowMs); }
  }
  for (const k of ['x-ratelimit-reset-tokens', 'x-ratelimit-reset-requests']) { const ms = parseDurationMs(get(k)); if (ms) out.push(ms); }
  for (const k of ['anthropic-ratelimit-tokens-reset', 'anthropic-ratelimit-input-tokens-reset', 'anthropic-ratelimit-output-tokens-reset', 'anthropic-ratelimit-requests-reset']) {
    const t = Date.parse(get(k)); if (t > nowMs) out.push(t - nowMs);
  }
  return out.length ? Math.max(...out.filter(x => x > 0), 0) : 0;
}
/** 從錯誤訊息抓「Please try again in 6.2s／1m30s／250ms」「retry in 39s」；沒有回 0 */
export function waitFromMessage(msg) {
  const m = String(msg || '').match(/(?:try again|retry|retry after|wait)(?:\s+(?:in|after))?\s+((?:\d+(?:\.\d+)?\s*(?:ms|h|m|s)\s*)+)/i);
  return m ? parseDurationMs(m[1].replace(/\s+/g, '')) : 0;
}
/** 指數退避：base × 2^attempt，最多 cap；attempt 從 0 起算。rand 可傳固定值方便測試（0～1，加上最多 20% 的亂數避免同時重試） */
export function backoffMs(attempt, { base = 2000, cap = 60000, rand = 0 } = {}) {
  const n = Math.max(0, attempt | 0);
  const ms = Math.min(cap, base * (2 ** Math.min(n, 16)));
  return Math.round(ms * (1 + 0.2 * rand));
}
export const MAX_WAIT_MS = 10 * 60 * 1000;   // 單次等待最長 10 分鐘（有給重置時間就等，但不無限等）

const RE_BILLING = /insufficient_quota|exceeded your current quota|billing|credit balance|insufficient balance|balance is too low|out of credits|spend(?:ing)? (?:limit|cap)|usage limit|額度不足|額度已用完/i;
const RE_TOO_LARGE = /request too large|context length|maximum context|prompt is too long|too many tokens|reduce the length|input is too long|超過模型單次上限/i;
const RE_RATE = /rate.?limit|too many requests|tokens per minute|requests per minute|\bTPM\b|\bRPM\b|retry in \d|try again in|per[ _]?minute|PerMinute|頻率限制/i;
const RE_TIMEOUT = /逾時|timeout|timed out|HTTP 52[2-4]|HTTP 50[48]|HTTP 408/i;
/**
 * 把一個錯誤歸類，決定要怎麼處理：
 *   truncated 輸出被截斷 → 把這段切小重做
 *   tooLarge  這次請求太大 → 把這段切小重做
 *   rate      每分鐘上限（可等）→ 等 waitMs 後重試同一家
 *   quota     額度／餘額用完 → 換下一家；都用完才停
 *   timeout   逾時 → 把這段切小，再重試
 *   busy      伺服器忙或 5xx → 指數退避重試
 *   network   連線問題 → 指數退避重試
 *   fatal     金鑰錯誤 → 停下來
 *   other     其他
 * 回傳 { kind, waitMs, retryable }
 */
export function classifyAiError(e, { attempt = 0 } = {}) {
  const status = e && e.status;
  const msg = String((e && (e.rawMessage || e.message)) || e || '');
  const hint = (e && e.retryAfterMs) || waitFromMessage(msg);
  if (e && e.truncated) return { kind: 'truncated', waitMs: 0, retryable: true };
  if (e && (e.fatal && !e.quota) || status === 401 || status === 403) return { kind: 'fatal', waitMs: 0, retryable: false };
  if (e && e.tooLarge || RE_TOO_LARGE.test(msg) || status === 413) return { kind: 'tooLarge', waitMs: 0, retryable: true };
  if (status === 402 || RE_BILLING.test(msg) && !/rate.?limit reached|per minute|retry in/i.test(msg)) return { kind: 'quota', waitMs: 0, retryable: false };
  if (status === 429 || e && e.rate || RE_RATE.test(msg)) {
    const w = hint || backoffMs(attempt, { base: 10000, cap: 60000 });
    return { kind: 'rate', waitMs: Math.min(MAX_WAIT_MS, w + 1000), retryable: true };
  }
  if (e && e.quota) return { kind: 'quota', waitMs: 0, retryable: false };
  if (e && (e.timeout || e.network) || RE_TIMEOUT.test(msg) || status === 408 || status === 504 || status === 522 || status === 524) {
    return { kind: e && e.network ? 'network' : 'timeout', waitMs: backoffMs(attempt), retryable: true };
  }
  if (status >= 500 || status === 529 || /overloaded|unavailable|server error|連不上/i.test(msg)) return { kind: 'busy', waitMs: Math.min(MAX_WAIT_MS, hint || backoffMs(attempt, { base: 3000 })), retryable: true };
  return { kind: 'other', waitMs: backoffMs(attempt), retryable: true };
}

/* ---------- 譯文完整性：逐段檢查有沒有翻完 ---------- */
const countCjk = s => (String(s || '').match(CJK) || []).length;
const countLatin = s => (String(s || '').match(/[A-Za-z]/g) || []).length;
/**
 * 檢查一段譯文是否看起來是完整的：不是空白、有翻成目標語言、長度不離譜地短（被截斷或偷懶只翻一半）。
 * 回傳 { ok, reason }；太短的原文（< 200 字）只檢查非空。
 */
export function checkTranslated(src, out, dir) {
  const a = String(src || '').trim(), b = String(out || '').trim();
  if (!b) return { ok: false, reason: '沒有譯文' };
  if (a.length < 200) return { ok: true, reason: '' };
  if (dir === 'zh2en') {
    const need = countCjk(a) * 0.7, got = countLatin(b) / 3;   // 每個中文字約翻成 2.5～4 個英文字母
    if (got < need) return { ok: false, reason: `譯文太短（英文約 ${Math.round(got)}，原文中文 ${countCjk(a)} 字）` };
  } else {
    const need = countLatin(a) * 0.05, got = countCjk(b);      // 每個英文字母約翻成 0.1～0.3 個中文字
    if (got < need) return { ok: false, reason: `譯文太短（中文 ${got} 字，原文英文約 ${countLatin(a)} 字母）` };
    if (got < 20 && countLatin(b) > countLatin(a) * 0.6) return { ok: false, reason: '看起來沒有翻成中文' };
  }
  return { ok: true, reason: '' };
}
