// Claude API（書報原文搜尋）：只在指定網站搜尋（allowed_domains），並能讀取整頁內容（web_fetch）
import { settings } from './store.js';

const URL_ = 'https://api.anthropic.com/v1/messages';
const headers = () => {
  const k = settings.get().anthropicKey;
  if (!k) throw new Error('還沒有設定 Claude API 金鑰：請到「設定」貼上，或把書報搜尋改回 Gemini。');
  return { 'x-api-key': k, 'anthropic-version': '2023-06-01', 'content-type': 'application/json', 'anthropic-dangerous-direct-browser-access': 'true' };
};

export async function testClaudeKey() {
  const r = await fetch('https://api.anthropic.com/v1/models?limit=1', { headers: headers() });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error?.message || 'HTTP ' + r.status);
  return true;
}

/** 回傳 {text, sources:[{title,uri}]} */
export async function claudeSearch(prompt, { domains = [], useFetch = true } = {}) {
  const s = settings.get();
  const tools = [{ type: 'web_search_20250305', name: 'web_search', max_uses: 6, allowed_domains: domains }];
  if (useFetch) tools.push({ type: 'web_fetch_20250910', name: 'web_fetch', max_uses: 4, allowed_domains: domains, max_content_tokens: 30000 });
  const messages = [{ role: 'user', content: prompt }];
  let all = [];
  for (let turn = 0; turn < 4; turn++) {
    const r = await fetch(URL_, { method: 'POST', headers: headers(), body: JSON.stringify({ model: s.claudeModel, max_tokens: 4096, tools, messages }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = d.error?.message || 'HTTP ' + r.status;
      if (useFetch && /web_fetch/i.test(msg)) return claudeSearch(prompt, { domains, useFetch: false }); // 這個模型不支援讀整頁就只用搜尋
      throw new Error('Claude：' + msg);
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
