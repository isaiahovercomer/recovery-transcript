// 1.27.0：串流（SSE）回應的用量記帳。
// 以前文字轉送一律 await r.text() 再當成一個 JSON 解析；前台若送 stream:true，回來的是事件串流，解析失敗就沒記到用量，
// 月上限也就不會增加。現在：串流請求把回應分成兩份，一份照樣直接轉給前台，另一份在背景讀完，從最後的用量事件記帳；
// 讀不到用量時，用字數估算記一筆（寧可多記，不要漏記）。

/** 這個請求是不是要串流（JSON 內容有 stream: true） */
export function wantsStream(bodyText) {
  if (!bodyText || !/"stream"\s*:\s*true/.test(bodyText)) return false;
  try { return JSON.parse(bodyText).stream === true; } catch { return false; }
}

/** OpenAI 相容（OpenAI、DeepSeek）的串流請求：加上 stream_options.include_usage，最後一個事件才會帶用量 */
export function withStreamUsage(bodyText) {
  try {
    const d = JSON.parse(bodyText);
    if (d.stream !== true) return bodyText;
    d.stream_options = { ...(d.stream_options || {}), include_usage: true };
    return JSON.stringify(d);
  } catch { return bodyText; }
}

/** 約略估算 tokens（中文一字約一個 token，英文約四個字母一個）：讀不到用量時用 */
export function roughTokens(text) {
  const s = String(text || '');
  const cjk = (s.match(/[\u3400-\u9fff\uf900-\ufaff]/g) || []).length;
  return Math.ceil(cjk + (s.length - cjk) / 4);
}

/**
 * 從整段 SSE 文字讀出用量。
 * provider：'openai' | 'deepseek' | 'groq' | 'claude'
 * 回 { inTok, outTok, extra, model, text }（text＝串流裏的輸出文字，估算用）；usage 讀不到時 inTok/outTok 為 null
 */
export function parseSseUsage(provider, sse) {
  let inTok = null, outTok = null, extra = 0, model = '', text = '';
  for (const line of String(sse || '').split('\n')) {
    if (!line.startsWith('data:')) continue;
    const raw = line.slice(5).trim();
    if (!raw || raw === '[DONE]') continue;
    let d; try { d = JSON.parse(raw); } catch { continue; }
    if (provider === 'claude') {
      if (d.type === 'message_start' && d.message) {
        model = d.message.model || model;
        const u = d.message.usage || {};
        inTok = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
        if (u.output_tokens != null) outTok = u.output_tokens;
      } else if (d.type === 'message_delta' && d.usage) {
        const u = d.usage;
        if (u.output_tokens != null) outTok = u.output_tokens;   // 累計值
        if (u.input_tokens) inTok = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
        if (u.server_tool_use && u.server_tool_use.web_search_requests) extra = u.server_tool_use.web_search_requests;
      } else if (d.type === 'content_block_delta' && d.delta && typeof d.delta.text === 'string') text += d.delta.text;
      continue;
    }
    model = d.model || model;
    const u = d.usage || (d.x_groq && d.x_groq.usage);
    if (u) { inTok = u.prompt_tokens || 0; outTok = u.completion_tokens || 0; }
    for (const c of d.choices || []) {
      const t = c.delta && (c.delta.content || c.delta.reasoning_content || c.delta.reasoning);
      if (typeof t === 'string') text += t;
    }
  }
  return { inTok, outTok, extra, model, text };
}

/**
 * 串流回應：一份直接回給前台，一份在背景讀完記帳。
 * bill(usage) 收到 { inTok, outTok, extra, model, estimated }；讀不到用量時用請求與輸出的字數估。
 */
export function teeAndBill(r, { provider, reqText = '', ctx = null, bill, headers }) {
  const [a, b] = r.body.tee();
  const job = (async () => {
    const sse = await new Response(b).text();
    const u = parseSseUsage(provider, sse);
    const estimated = u.inTok == null || u.outTok == null;
    await bill({
      inTok: u.inTok != null ? u.inTok : roughTokens(reqText),
      outTok: u.outTok != null ? u.outTok : roughTokens(u.text),
      extra: u.extra || 0, model: u.model, estimated,
    });
  })().catch(e => console.log(JSON.stringify({ level: 'warn', event: 'stream_bill_failed', provider, why: String(e && e.message || e).slice(0, 200) })));
  if (ctx && ctx.waitUntil) ctx.waitUntil(job);
  return { response: new Response(a, { status: r.status, headers }), job };
}
