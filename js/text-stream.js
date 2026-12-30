// 0.56.1：Claude、OpenAI 的串流回應（SSE）。長會議的歸納總結要寫好幾分鐘，等整份寫完再收會撞到 Cloudflare 約 100 秒的上限；
// 串流只要一直有資料就不會斷。純函式，不碰畫面，可在 Node 測試。
const ZH = { claude: 'Claude', openai: 'OpenAI' };

/** 一個事件 → 累積到 acc（{ text, finish }） */
export function applyTextEvent(prov, d, acc) {
  if (!d || typeof d !== 'object') return acc;
  if (d.error) throw Object.assign(new Error(String(d.error.message || d.error.type || d.error).slice(0, 300)), { sse: true, status: /overloaded/i.test(d.error.type || '') ? 529 : d.error.status || 0 });
  if (prov === 'claude') {
    if (d.type === 'content_block_delta' && d.delta && d.delta.type === 'text_delta') acc.text += d.delta.text || '';
    if (d.type === 'message_delta' && d.delta && d.delta.stop_reason) acc.finish = d.delta.stop_reason;
  } else {
    const c = d.choices && d.choices[0]; if (!c) return acc;
    if (c.delta && typeof c.delta.content === 'string') acc.text += c.delta.content;
    if (c.finish_reason) acc.finish = c.finish_reason;
  }
  return acc;
}

/** 讀完整個串流。idleMs：多久完全沒有資料算逾時；maxMs：最長多久。沒收到結束訊號（傳到一半斷線）算失敗，不收下半份。 */
export async function readTextStream(response, prov, { idleMs = 120000, maxMs = 600000, onText } = {}) {
  const reader = response.body.getReader(), dec = new TextDecoder(), acc = { text: '', finish: '' }, end = Date.now() + maxMs; let buf = '';
  const late = ms => Object.assign(new Error(`${ZH[prov]} 等待回應超過 ${Math.round(ms / 1000)} 秒（逾時）`), { status: 524, timeout: true, provider: prov });
  const eat = line => { if (!line.startsWith('data:')) return; const raw = line.slice(5).trim(); if (!raw || raw === '[DONE]') return; let d; try { d = JSON.parse(raw); } catch { return; } applyTextEvent(prov, d, acc); };
  try {
    for (;;) {
      const left = end - Date.now(); if (left <= 0) throw late(maxMs);
      let timer; const v = await Promise.race([reader.read(), new Promise((_, no) => { timer = setTimeout(() => no(late(left < idleMs ? maxMs : idleMs)), Math.min(idleMs, left)); })]).finally(() => clearTimeout(timer));
      if (v.done) break;
      const before = acc.text; buf += dec.decode(v.value, { stream: true });
      const lines = buf.split('\n'); buf = lines.pop(); for (const l of lines) eat(l.trim());
      if (onText && acc.text !== before) { try { onText(acc.text); } catch { /* 顯示失敗不影響收資料 */ } }
    }
    eat((buf + dec.decode()).trim());
  } catch (e) { try { reader.cancel().catch(() => {}); } catch { /* 已經關了 */ } throw e; }
  if (!acc.finish) throw Object.assign(new Error(`${ZH[prov]} 回應傳到一半斷了（連線逾時）`), { status: 524, timeout: true, provider: prov });
  return acc;
}
