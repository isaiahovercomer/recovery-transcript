// Claude API（書報原文搜尋）：只在指定網站搜尋（allowed_domains），並能讀取整頁內容（web_fetch）
import { settings } from './store.js';
import { API, session } from './auth.js';
import { isQuotaError, QuotaError } from './ai-chain.js';

const URL_ = API + '/claude/v1/messages'; // 經後端轉送，金鑰在後端
const headers = () => {
  if (!settings.get().anthropicKey) throw new Error('管理者還沒有設定 Claude 金鑰，書報搜尋會改用 Gemini。');
  const t = session.get(); if (!t) throw new Error('請先登入。');
  return { Authorization: 'Bearer ' + t, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' };
};

export async function testClaudeKey() {
  const r = await fetch(API + '/claude/v1/models', { headers: headers() });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error?.message || 'HTTP ' + r.status);
  return true;
}

/** 回傳 {text, sources:[{title,uri}]} */
const SEARCH_TIMEOUT = 85000;
export async function claudeSearch(prompt, { domains = [], useFetch = true } = {}) {
  const s = settings.get();
  const tools = [{ type: 'web_search_20250305', name: 'web_search', max_uses: 6, allowed_domains: domains }];
  if (useFetch) tools.push({ type: 'web_fetch_20250910', name: 'web_fetch', max_uses: 4, allowed_domains: domains, max_content_tokens: 30000 });
  const messages = [{ role: 'user', content: prompt }];
  let all = [];
  for (let turn = 0; turn < 4; turn++) {
    const ac = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; ac.abort(); }, SEARCH_TIMEOUT);
    let r, raw = '';
    try {
      r = await fetch(URL_, { method: 'POST', signal: ac.signal, headers: headers(), body: JSON.stringify({ model: s.claudeModel, max_tokens: 4096, tools, messages }) });
      raw = await r.text();
    } catch (e) {
      if (timedOut) throw Object.assign(new Error('Claude 搜尋等待回應超過 85 秒（逾時）'), { status: 524, timeout: true });
      throw e;
    } finally { clearTimeout(timer); }
    let d = {}; try { d = JSON.parse(raw); } catch {}
    if (!r.ok) {
      const msg = d.error?.message || (r.status === 524 ? '伺服器等待回應逾時（HTTP 524）' : ('HTTP ' + r.status));
      if (useFetch && /web_fetch/i.test(msg)) return claudeSearch(prompt, { domains, useFetch: false }); // 這個模型不支援讀整頁就只用搜尋
      if (isQuotaError('claude', r.status, msg)) throw Object.assign(new QuotaError('claude', msg), { status: r.status }); // 額度不足：讓上層改用 Gemini
      const timeout = r.status === 524 || r.status === 504 || r.status === 408 || r.status === 529 || r.status === 502 || r.status === 503;
      throw Object.assign(new Error('Claude：' + msg), { status: r.status, timeout });
    }
    all = all.concat(d.content || []);
    if (d.stop_reason !== 'pause_turn') break; // 搜尋還沒做完就接著做
    messages.push({ role: 'assistant', content: d.content });
  }
  const text = all.filter(b => b.type === 'text').map(b => b.text).join('');
  const sources = [];
  for (const b of all) {
    if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) for (const c of b.content) if (c.url) sources.push({ title: c.title, uri: c.url });
    if (b.type === 'web_fetch_tool_result' && b.content && b.content.url) sources.push({ title: '讀取全文', uri: b.content.url });
  }
  return { text, sources };
}
