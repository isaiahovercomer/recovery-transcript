// 文字類 AI 工作（去贅字、校正、分段、歸納、翻譯…）用三家：預設 Claude → OpenAI → Gemini（順序由管理者設定）。
// 某一家額度不足時：前台與後端都會照順序自動改用下一家（前台同時跳出醒目提醒、不等使用者按）。
// 前台與後端共用（不能用到瀏覽器專屬的東西）。
export const PROVIDER_ZH = { claude: 'Claude', openai: 'OpenAI', gemini: 'Gemini' };   // 文字工作只用這三家（DeepSeek、Groq 已移出；順序裡寫到會被忽略）
export const DEFAULT_TEXT_ORDER = ['claude', 'openai', 'gemini'];
export const DEFAULT_DEEPSEEK_MODEL = 'deepseek-chat';   // DeepSeek 文字備援
export const DEFAULT_OPENAI_TEXT_MODEL = 'gpt-6.2-sol';   // 文字工作用的 OpenAI 模型（管理後台可改）
export const DEFAULT_GROQ_TEXT_MODEL = 'openai/gpt-oss-120b';

const OLD_DEFAULT_ORDERS = ['claude,gemini,groq', 'claude,openai,gemini,groq', 'claude,openai,deepseek,gemini,groq'];

/** 設定的順序（字串或陣列）→ 去掉不認得的、去重複 */
export function textOrder(v) {
  const arr = (Array.isArray(v) ? v : String(v || '').split(/[\s,，>→]+/)).map(s => String(s).trim().toLowerCase());
  // 舊的預設順序（含已移除的 DeepSeek、Groq）自動升級成新預設（Claude → OpenAI → Gemini）；管理者明確選的其他順序不動
  if (OLD_DEFAULT_ORDERS.includes(arr.join())) return DEFAULT_TEXT_ORDER.slice();
  const out = [];
  for (const x of arr) if (PROVIDER_ZH[x] && !out.includes(x)) out.push(x);   // 不認得的（含已移除的 DeepSeek、Groq）一律略過
  return out.length ? out : DEFAULT_TEXT_ORDER.slice();
}

/** 這個錯誤是不是「額度不足／用量上限」（不是一般錯誤） */
export function isQuotaError(provider, status, message) {
  const m = String(message || '');
  if (/本月的總額度已用完/.test(m)) return false; // 這個網站自己的月上限，換哪一家都一樣
  if (/request too large|tokens per minute|\bTPM\b|context length|prompt is too long|too many tokens/i.test(m)) return false; // 單次太長：應切段或換模型，不是額度用完
  if (status === 402) return true;
  // Gemini 的每分鐘／每秒上限（會寫 retry in Ns）過一下就恢復，不是額度用完；每日上限與帳單問題仍算額度不足
  if (provider === 'gemini' && /per[ _]?minute|PerMinute|per[ _]?second|retry in \d/i.test(m) && !/per[ _]?day|PerDay/i.test(m)) return false;
  if (provider === 'claude') return /credit balance|billing|insufficient|quota|exceeded your|spend limit/i.test(m) || status === 429 && /rate|limit|quota/i.test(m) && /credit|usage|quota|limit reached/i.test(m);
  if (provider === 'gemini') return status === 429 || /RESOURCE_EXHAUSTED|quota|billing/i.test(m);
  if (provider === 'deepseek') return status === 402 || status === 429 || /insufficient balance|insufficient_quota|rate limit/i.test(m);   // DeepSeek 餘額不足或太忙：改用下一家
  if (provider === 'openai') return status === 402 || status === 429 || /insufficient_quota|billing|exceeded your current quota|rate limit/i.test(m);   // OpenAI 額度不足或太忙：文字工作改用下一家
  if (provider === 'groq') return status === 429 || /rate limit|quota|tokens per day|TPD|RPD/i.test(m);
  return false;
}
/**
 * 這段錯誤訊息是不是「Gemini 的額度／花費上限用完」（重試也沒用，要換別家或等額度恢復）。
 * 後端停下流程時寫的、背景工作記的、前台顯示的都用這一支判斷（前後端共用）。
 * 每分鐘上限（retry in Ns）不算；這個網站自己的月上限也不算。
 */
export function isGeminiQuotaMsg(message) {
  const m = String(message || '');
  if (!/Gemini/i.test(m) || /本月的總額度已用完/.test(m)) return false;
  if (/額度已用完|額度不足|spending cap|spend cap|RESOURCE_EXHAUSTED|exceeded your current quota|billing/i.test(m)) return !/per[ _]?minute|retry in \d/i.test(m) || /per[ _]?day|spending cap|spend cap|額度已用完/i.test(m);
  return false;
}
export class QuotaError extends Error {
  constructor(provider, message) { super(`${PROVIDER_ZH[provider] || provider} 額度不足：${String(message || '').slice(0, 200)}`); this.quota = true; this.provider = provider; }
}

const textOf = parts => parts.map(p => p.text).join('\n\n');
const jsonNote = '\n\n【輸出格式】只輸出 JSON，不要加任何說明或 ``` 標記。';

/* ---------- Claude Messages API ---------- */
/**
 * 0.37.0／1.28.1：新一代 Claude（5 代以後，例如 claude-sonnet-5-5）不接受 temperature（回「temperature is deprecated」400），
 * 去贅字等送了 temperature 的步驟會整步失敗。只有確定是 4 代以前（claude-3-5-sonnet…、claude-sonnet-4-5…）才送；
 * 看不出代數的一律不送（temperature 本來就是選填）。
 */
export function claudeAcceptsTemperature(model) {
  const m = String(model || '').toLowerCase();
  const g = m.match(/^claude-(\d+)(?:[-.]|$)/) || m.match(/^claude-(?:opus|sonnet|haiku|instant)-(\d+)(?:[-.]|$)/);
  if (/^claude-instant/.test(m)) return true;
  return !!g && Number(g[1]) <= 4;
}
/** 0.45.0：含圖片／PDF（inline: {mime, data(base64)}）時，送 Claude 的 content blocks；其他零件的文字照順序接在後面 */
export function claudeContent(parts) {
  return parts.map(p => {
    if (!p.inline) return { type: 'text', text: String(p.text || '') };
    const mime = p.inline.mime || 'image/jpeg';
    return mime === 'application/pdf'
      ? { type: 'document', source: { type: 'base64', media_type: mime, data: p.inline.data } }
      : { type: 'image', source: { type: 'base64', media_type: mime, data: p.inline.data } };
  });
}
export function claudeRequest(parts, opts, model) {
  const b = {
    model, max_tokens: Math.min(opts.maxTokens || 32000, 32000),
    messages: [{ role: 'user', content: parts.some(p => p.inline) ? claudeContent(parts) : textOf(parts) + (opts.json ? jsonNote : '') }],
  };
  if (opts.system) b.system = opts.system;
  if (opts.temperature != null && claudeAcceptsTemperature(model)) b.temperature = Math.min(1, Math.max(0, opts.temperature));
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

/* ---------- OpenAI（chat completions；新一代模型用 max_completion_tokens，不送 temperature） ---------- */
export function openaiRequest(parts, opts, model) {
  const messages = [];
  if (opts.system) messages.push({ role: 'system', content: opts.system + (opts.json ? jsonNote : '') });
  messages.push({ role: 'user', content: textOf(parts) + (opts.json && !opts.system ? jsonNote : '') });
  const b = { model, messages, max_completion_tokens: Math.min(opts.maxTokens || 16000, 64000) };
  if (opts.json) b.response_format = { type: 'json_object' };
  return b;
}
export const openaiText = groqText;

/* ---------- DeepSeek（OpenAI 相容 chat completions，deepseek-chat 輸出上限 8192） ---------- */
export function deepseekRequest(parts, opts, model) {
  const messages = [];
  if (opts.system) messages.push({ role: 'system', content: opts.system + (opts.json ? jsonNote : '') });
  messages.push({ role: 'user', content: textOf(parts) + (opts.json && !opts.system ? jsonNote : '') });
  const b = { model, messages, temperature: opts.temperature ?? 0.2, max_tokens: Math.min(opts.maxTokens || 8192, 8192) };
  if (opts.json) b.response_format = { type: 'json_object' };
  return b;
}
export const deepseekText = groqText;

/** 只有文字（沒有錄音、圖片、PDF、上網搜尋）的工作才能換別家 */
export const textOnly = (parts, opts = {}) => !opts.search && parts.every(p => p.text != null);
