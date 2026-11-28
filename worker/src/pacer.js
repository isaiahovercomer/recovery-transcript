// Gemini 每分鐘 token 預算的「排隊領號」：所有背景工作共用一個 Durable Object 裏的小帳本，
// 每個請求送出前先來領一個送出時間，確保任何連續 60 秒內送出的輸入 token 不超過預算；
// 碰到 429 時登記冷卻，所有同一模型的工作一起等到冷卻結束再依序出發（不會一起衝出去又一起被擋）。
export const WINDOW_MS = 60000;
export const SAFETY = 0.85;       // 從 429 訊息學到的上限，只用 85%

const slot = (st, model) => (st.m[model] = st.m[model] || { e: [], blocked: 0, limit: 0 });
export const newState = () => ({ m: {} });

/** 這個模型現在的預算（token／分鐘）；0 表示不事先限速 */
export function budgetFor(s, defaultBudget) {
  if (s.limit > 0) return Math.floor(s.limit * SAFETY);
  return defaultBudget > 0 ? defaultBudget : 0;
}

/**
 * 領號：回傳要等幾毫秒才能送出（0 = 可以馬上送）。已經把這次的預定送出時間記進帳本。
 * 一個請求本身就超過預算時（例如舊的 9 分鐘段落），只在視窗完全空了才放行，之後整個視窗都算它用掉。
 */
export function reserve(st, { model, tokens, now, defaultBudget = 0 }) {
  const s = slot(st, model);
  const budget = budgetFor(s, defaultBudget);
  s.e = s.e.filter(x => x.t > now - WINDOW_MS);
  const tok = Math.max(0, Math.round(tokens) || 0);
  let start = Math.max(now, s.blocked || 0);
  if (budget <= 0 || tok <= 0) return Math.max(0, start - now);
  // 保持先來先送：不早於前面已預約的最後一個時間
  for (const x of s.e) if (x.t > start) start = x.t;
  const cand = [start, ...s.e.map(x => x.t + WINDOW_MS)].filter(t => t >= start).sort((a, b) => a - b);
  for (const t of cand) {
    const load = s.e.filter(x => x.t > t - WINDOW_MS && x.t <= t).reduce((a, x) => a + x.tok, 0);
    if (load === 0 || load + tok <= budget) { start = t; break; }
  }
  s.e.push({ t: start, tok });
  return Math.max(0, start - now);
}

/** 登記 429 冷卻：到 until 之前這個模型都不送；limit 是訊息裏寫的每分鐘上限（學起來，之後照它的 85% 限速） */
export function cooldown(st, { model, until, limit = 0 }) {
  const s = slot(st, model);
  if (until > (s.blocked || 0)) s.blocked = until;
  s.e = [];                          // 被擋的那一輪不算；冷卻結束後視窗重新計算
  if (limit > 0) s.limit = limit;
  return s;
}
export const waitUntilOf = (st, model, now) => Math.max(0, ((st.m[model] || {}).blocked || 0) - now);
