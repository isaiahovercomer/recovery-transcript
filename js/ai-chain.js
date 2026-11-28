// 文字類 AI 工作（去贅字、校正、分段、歸納、翻譯…）可以用三家：Claude → Gemini → Groq（順序由管理者設定）。
// 某一家額度不足時：前台與後端都會照順序自動改用下一家（前台同時跳出醒目提醒、不等使用者按）。
// 前台與後端共用（不能用到瀏覽器專屬的東西）。
export const PROVIDER_ZH = { claude: 'Claude', gemini: 'Gemini', groq: 'Groq' };
export const DEFAULT_TEXT_ORDER = ['claude', 'gemini', 'groq'];
export const DEFAULT_GROQ_TEXT_MODEL = 'openai/gpt-oss-120b';

/** 設定的順序（字串或陣列）→ 去掉不認得的、去重複 */
export function textOrder(v) {
  const arr = Array.isArray(v) ? v : String(v || '').split(/[\s,，>→]+/);
  const out = [];
  for (const x of arr.map(s => String(s).trim().toLowerCase())) if (PROVIDER_ZH[x] && !out.includes(x)) out.push(x);
  return out.length ? out : DEFAULT_TEXT_ORDER.slice();
}

/** 這個錯誤是不是「額度不足／用量上限」（不是一般錯誤） */
export function isQuotaError(provider, status, message) {
  const m = String(message || '');
  if (/本月的總額度已用完/.test(m)) return false; // 這個網站自己的月上限，換哪一家都一樣
  if (/request too large|tokens per minute|\bTPM\b|context length|prompt is too long|too many tokens/i.test(m)) return false; // 單次太長：應切段或換模型，不是額度用完
  if (status === 402) return true;
  // Gemini 的每分鐘／每秒上限（會寫 retry in Ns）過一下就恢復，不是額度用完；每日上限與帳單問題仍算額度不足
  if (provider === 'gemini' && /per[ _]?minute|PerMinute|per[ _]?second|retry in \d/i.test(m) && !/per[ _]?day|PerDay|billing|exceeded your current quota/i.test(m)) return false;
  if (provider === 'claude') return /credit balance|billing|insufficient|quota|exceeded your|spend limit/i.test(m) || status === 429 && /rate|limit|quota/i.test(m) && /credit|usage|quota|limit reached/i.test(m);
  if (provider === 'gemini') return status === 429 || /RESOURCE_EXHAUSTED|quota|billing/i.test(m);
  if (provider === 'groq') return status === 429 || /rate limit|quota|tokens per day|TPD|RPD/i.test(m);
  return false;
}
export class QuotaError extends Error {
  constructor(provider, message) { super(`${PROVIDER_ZH[provider] || provider} 額度不足：${String(message || '').slice(0, 200)}`); this.quota = true; this.provider = provider; }
}

const textOf = parts => parts.map(p => p.text).join('\n\n');
const jsonNote = '\n\n【輸出格式】只輸出 JSON，不要加任何說明或 ``` 標記。';

/* ---------- Claude Messages API ---------- */
export function claudeRequest(parts, opts, model) {
  const b = {
    model, max_tokens: Math.min(opts.maxTokens || 32000, 32000),
    messages: [{ role: 'user', content: textOf(parts) + (opts.json ? jsonNote : '') }],
  };
  if (opts.system) b.system = opts.system;
  if (opts.temperature != null) b.temperature = Math.min(1, Math.max(0, opts.temperature));
  return b;
}
export function claudeText(d) {
  const text = (d.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
  const u = d.usage || {};
  return { text, inTok: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0), outTok: u.output_tokens || 0, finish: d.stop_reason || '' };
}

/* ---------- Groq（OpenAI 相容 chat completions） ---------- */
export function groqRequest(parts, opts, model) {
  const messages = [];
  if (opts.system) messages.push({ role: 'system', content: opts.system + (opts.json ? jsonNote : '') });
  messages.push({ role: 'user', content: textOf(parts) + (opts.json && !opts.system ? jsonNote : '') });
  const b = { model, messages, temperature: opts.temperature ?? 0.2, max_completion_tokens: Math.min(opts.maxTokens || 8192, 32000) };
  if (opts.json) b.response_format = { type: 'json_object' };
  return b;
}
export function groqText(d) {
  const c = d.choices && d.choices[0];
  const u = d.usage || {};
  return { text: (c && c.message && c.message.content) || '', inTok: u.prompt_tokens || 0, outTok: u.completion_tokens || 0, finish: (c && c.finish_reason) || '' };
}

/** 只有文字（沒有錄音、圖片、PDF、上網搜尋）的工作才能換別家 */
export const textOnly = (parts, opts = {}) => !opts.search && parts.every(p => p.text != null);
