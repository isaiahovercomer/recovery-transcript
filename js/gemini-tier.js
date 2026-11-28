// Gemini 方案（Tier）對應的分段長度與送出節奏。前台與後端（Worker）共用，不能用到瀏覽器專屬的東西。
// Tier 1 每分鐘最多 10000 個輸入 token（Gemini 聽音檔約每秒 32 token）：一段 5 分鐘就已約 9600，加上提示詞會超過，
// 所以 Tier 1 每段最長 3.5 分鐘（約 6700 token＋提示詞約 1000 ＝ 約 7700），並且每段之間依 token 預算錯開送出。
export const TOKENS_PER_AUDIO_SEC = 32;
export const TIERS = {
  '1': { name: 'Tier 1', tpm: 10000, budget: 8500, maxSegSec: 210 },   // budget：留 15% 安全餘裕
  '2': { name: 'Tier 2 以上', tpm: 0, budget: 0, maxSegSec: 600 },     // 0 = 不事先限速（碰到 429 仍會自動等冷卻）
};
export const DEFAULT_TIER = '1';
export const tierOf = v => (String(v) === '2' ? '2' : '1');
/** 這個方案下每段最長幾秒（want：使用者設定的每段長度，秒） */
export function segSecFor(tier, wantSec) {
  const cap = TIERS[tierOf(tier)].maxSegSec;
  const w = Number(wantSec) > 0 ? Number(wantSec) : cap;
  return Math.max(60, Math.min(cap, w));
}
/** 一次請求大約會用掉的輸入 token：音檔秒數×32＋文字（中文約 1.2 token／字）＋少量固定開銷 */
export function estimateTokens({ audioSec = 0, chars = 0 } = {}) {
  return Math.ceil(Math.max(0, audioSec) * TOKENS_PER_AUDIO_SEC + Math.max(0, chars) * 1.2 + 200);
}
/** 請求內容裏文字部分的字數（提示詞、系統指示） */
export function bodyChars(body) {
  let n = 0;
  try {
    for (const c of (body && body.contents) || []) for (const p of c.parts || []) if (p && typeof p.text === 'string') n += p.text.length;
    const si = body && (body.systemInstruction || body.system_instruction);
    for (const p of (si && si.parts) || []) if (p && typeof p.text === 'string') n += p.text.length;
    const tc = body && body.generation_config && body.generation_config.transcription_config;
    if (tc && Array.isArray(tc.custom_vocabulary)) n += tc.custom_vocabulary.join('').length;
  } catch { /* 算不出來就當 0 */ }
  return n;
}
/** 冷卻倒數的說明文字：「等待 Google 冷卻 42 秒後自動繼續（第 3/12 段）」 */
export function cooldownText(sec, i, n) {
  const s = Math.max(0, Math.ceil(sec));
  const t = s >= 60 ? `${Math.floor(s / 60)} 分 ${String(s % 60).padStart(2, '0')} 秒` : `${s} 秒`;
  return `等待 Google 冷卻 ${t}後自動繼續` + (n > 0 && i >= 0 ? `（第 ${i + 1}/${n} 段）` : '');
}
