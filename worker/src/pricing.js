// 1.27.0：價格表查價。
// 以前價格表裏沒有的模型一律算 0 元（用量照記、費用不記），月上限就擋不住。
// 現在：先找完全相同的名稱，再找「名稱開頭相同」的（例如 claude-sonnet-5-5-20260101 → claude-sonnet-5-5），
// 都沒有就用價格表裏最貴的文字模型價錢估（寧可多估，不要漏算）；管理者在後台補上價格後就照實際價格算。
// 依「秒數」計價的語音模型（in 欄位是每百萬秒）不拿來當最貴的估價，不然會變成天價。
// 1.31.0：ElevenLabs Scribe（scribe_v3）、Cloudflare Workers AI Whisper（cf-whisper-large-v3-turbo）也依秒數記
export const PER_SECOND_MODELS = new Set(['gpt-transcribe', 'grok-voice-transcribe-2.0', 'scribe_v3', 'cf-whisper-large-v3-turbo', 'deepgram-nova-3']);

export function maxKnownPrice(prices) {
  let inP = 0, outP = 0, web = 0;
  for (const [m, p] of Object.entries(prices || {})) {
    if (!p || PER_SECOND_MODELS.has(m)) continue;
    inP = Math.max(inP, Number(p.in) || 0);
    outP = Math.max(outP, Number(p.out) || 0);
    web = Math.max(web, Number(p.webSearch) || 0);
  }
  return { in: inP, out: outP, webSearch: web, estimated: true };
}

export function priceFor(prices, model) {
  const table = prices || {};
  const name = String(model || '');
  if (name && Object.prototype.hasOwnProperty.call(table, name)) return table[name] || {};
  let best = '';
  for (const k of Object.keys(table)) if (k && name.startsWith(k) && k.length > best.length) best = k;
  if (best) return table[best] || {};
  return maxKnownPrice(table);
}
