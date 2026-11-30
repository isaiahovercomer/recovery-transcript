// Gemini 429 有兩種：
//  1. 每分鐘上限（例如 Tier 1 的 10000 input tokens per minute）：訊息裏會寫「Please retry in 39s」，等冷卻就會恢復。
//     不放棄、不限次數（只設一個很長的時間上限，避免請求本身就超過上限而永遠重試）。
//  2. 每日上限或帳單問題：重試也沒用，直接停下來說清楚。
export const MAX_TRIES = 3;
export const MAX_TRIES_RATE = 6;                 // 舊介面保留；每分鐘上限改用 giveUp() 判斷
export const RATE_GIVE_UP_MS = 3 * 3600e3;       // 每分鐘上限最多連續等 3 小時
export const MAX_TRIES_UNKNOWN_429 = 8;          // 看不出是哪一種的 429：多試幾次（每次約 65 秒）
export const DEFAULT_COOLDOWN_MS = 65000;        // 沒有 retry-in 提示時的冷卻

const PER_MIN = /per[ _]?minute|PerMinute|per[ _]?second|retry in \d/i;
const PER_DAY = /per[ _]?day|PerDay/i;
const BILLING = /billing|exceeded your current quota|spending cap|spend cap/i;   // 1.23.0：Google 專案的每月花費上限（monthly spending cap）重試也沒用
/** 'day'：每日或帳單（不重試）；'minute'：每分鐘（等冷卻）；'other'：看不出來的 429；''：不是 429 類 */
export function rateKind(msg) {
  const m = String(msg || '');
  if (PER_DAY.test(m)) return 'day';
  if (PER_MIN.test(m)) return 'minute';       // 即使開頭寫 exceeded your current quota，有「retry in Ns」就是每分鐘上限
  if (BILLING.test(m)) return 'day';
  if (/\b429\b|rate limit|RESOURCE_EXHAUSTED|quota/i.test(m)) return 'other';
  return '';
}
export const isDailyQuotaMsg = msg => rateKind(msg) === 'day';
export const isRateLimitMsg = msg => { const k = rateKind(msg); return k === 'minute' || k === 'other'; };
export function maxTriesFor(msg) { return isRateLimitMsg(msg) ? MAX_TRIES_RATE : MAX_TRIES; }
/** 要不要放棄：attempts 已失敗次數，ageMs 工作建立至今 */
export function giveUp(msg, attempts, ageMs = 0) {
  const k = rateKind(msg);
  if (k === 'day') return true;
  if (k === 'minute') return ageMs > RATE_GIVE_UP_MS;
  if (k === 'other') return attempts >= MAX_TRIES_UNKNOWN_429;
  return attempts >= MAX_TRIES;
}
/** 從訊息抓出「retry in 39s」或 RetryInfo 的秒數（毫秒）；沒有回 0 */
export function hintMs(msg) {
  const m = String(msg || '').match(/retry in ([\d.]+)\s*s/i) || String(msg || '').match(/retryDelay"?\s*[:=]\s*"?([\d.]+)s/i);
  return m ? Math.ceil(Number(m[1]) * 1000) : 0;
}
/** 從訊息抓出每分鐘 token 上限（例如 limit: 10000 input tokens per minute）；沒有回 0 */
export function limitFromMsg(msg) {
  const m = String(msg || '').match(/limit:?\s*(\d[\d,]*)\s*(?:input\s*)?tokens?\s*per\s*minute/i);
  return m ? Number(m[1].replace(/,/g, '')) : 0;
}
/** 下次重試要等幾毫秒 */
export function retryDelayMs(msg, attempts) {
  const h = hintMs(msg);
  if (h) return Math.min(120000, h + 3000);
  const k = rateKind(msg);
  if (k === 'minute' || k === 'other') return DEFAULT_COOLDOWN_MS;
  return 15000 * Math.max(1, attempts);
}
