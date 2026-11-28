// Gemini 429（每分鐘 token／請求數上限，例如 Tier 1 的 10000 input tokens per minute）不是額度用完：
// 訊息裏會寫「Please retry in 39s」。依它等待，並多給幾次機會，不要在 15 秒、30 秒就放棄。
export const MAX_TRIES = 3;
export const MAX_TRIES_RATE = 6;
export const isRateLimitMsg = msg => /\b429\b|rate limit|per minute|retry in \d/i.test(String(msg || ''));
export function maxTriesFor(msg) { return isRateLimitMsg(msg) ? MAX_TRIES_RATE : MAX_TRIES; }
/** 下次重試要等幾毫秒 */
export function retryDelayMs(msg, attempts) {
  const m = String(msg || '').match(/retry in ([\d.]+)\s*s/i);
  if (m) return Math.min(120000, Math.ceil((Number(m[1]) + 3) * 1000));
  return 15000 * Math.max(1, attempts);
}
