// 解析 Gemini streamGenerateContent（SSE）。可在 Node 測試，不依賴 DOM。
// 重點：一邊收資料一邊組字，有資料就重置閒置計時；不要等整份結束才讀，以免思考模型被 30 秒總時長掐掉。

export function parseGeminiSseJson(d, acc) {
  const a = acc || { text: '', finish: '', um: null, feedback: null, got: false, chunks: [] };
  if (!d || typeof d !== 'object') return a;
  if (d.error) {
    const msg = (d.error.message || JSON.stringify(d.error)).slice(0, 300);
    const err = new Error('Gemini：' + msg);
    if (d.error.code) err.status = d.error.code;
    throw err;
  }
  if (d.promptFeedback) a.feedback = d.promptFeedback;
  if (d.usageMetadata) a.um = d.usageMetadata;
  const c = d.candidates && d.candidates[0];
  if (!c) return a;
  a.got = true;
  a.text += (c.content && c.content.parts || []).filter(p => !p.thought && p.text).map(p => p.text).join('');
  if (c.finishReason) a.finish = c.finishReason;
  if (c.groundingMetadata && c.groundingMetadata.groundingChunks) a.chunks.push(...c.groundingMetadata.groundingChunks);
  return a;
}

/** 把緩衝區裏完整的 SSE 行解析掉，留下最後不完整的半行。回傳是否有解析到任何資料列。 */
export function consumeGeminiSseBuffer(buf, acc) {
  const parts = String(buf || '').split('\n');
  const rest = parts.pop() ?? '';
  let activity = false;
  for (const line of parts) {
    const s = line.replace(/\r$/, '');
    if (!s.startsWith('data:')) continue;
    const raw = s.slice(5).trim();
    if (!raw || raw === '[DONE]') continue;
    let d;
    try { d = JSON.parse(raw); } catch { continue; }
    parseGeminiSseJson(d, acc);
    activity = true;
  }
  return { rest, activity };
}

export function geminiTimeoutError(ms, kind = 'idle') {
  const sec = Math.max(1, Math.round((Number(ms) || 0) / 1000));
  const msg = kind === 'max'
    ? `Gemini 整次等候超過 ${sec} 秒（逾時）`
    : `Gemini 等待回應超過 ${sec} 秒（逾時）`;
  return Object.assign(new Error(msg), { status: 524, timeout: true, provider: 'gemini', timeoutKind: kind });
}

function newAcc() {
  return { text: '', finish: '', um: null, feedback: null, got: false, chunks: [] };
}

function emitText(opts, acc, prev) {
  if (acc.text === prev) return acc.text;
  const fn = opts.onText || opts.onChunk;
  if (fn) { try { fn(acc.text); } catch {} }
  return acc.text;
}

function finalizeGeminiAcc(acc) {
  if (!acc.got) throw new Error('模型沒有回應' + (acc.feedback ? `（${JSON.stringify(acc.feedback)}）` : ''));
  if (!acc.text && acc.finish) throw new Error('模型停止：' + acc.finish);
  if (!acc.text || !String(acc.text).trim()) throw new Error('Gemini 沒有回傳文字' + (acc.finish ? `（${acc.finish}）` : ''));
  const sources = (acc.chunks || []).map(g => g.web).filter(Boolean).map(w => ({ title: w.title, uri: w.uri }));
  return { text: acc.text, sources, finish: acc.finish, um: acc.um };
}

/**
 * 讀取已開始的 SSE 回應。
 * idleMs：多久沒收到新資料才算逾時（便於改試備援）。
 * maxMs：整次最長等待（預設 300 秒，12,000–24,000 字大段只要持續有輸出就不會被掐斷）。
 * 有資料（含 thought 部分）就重置 idle，不會因為「從開始算已過 30 秒」而把已收到的字丟掉。
 * onText / onChunk：每收到一段正文就回傳目前已組好的全文，方便畫面即時顯示。
 */
export async function consumeGeminiSse(response, opts = {}) {
  const idleMs = opts.idleMs != null ? opts.idleMs : 45000;
  const maxMs = opts.maxMs != null ? opts.maxMs : 300000;
  const signal = opts.signal;
  const now = opts.now || (() => Date.now());
  if (!response || !response.body || typeof response.body.getReader !== 'function') {
    const raw = await response.text();
    const acc = newAcc();
    consumeGeminiSseBuffer(raw.endsWith('\n') ? raw : raw + '\n', acc);
    emitText(opts, acc, '');
    return finalizeGeminiAcc(acc);
  }
  const reader = response.body.getReader();
  const dec = new TextDecoder();
  const acc = newAcc();
  let buf = '';
  const t0 = now();
  let last = t0;

  const timedOut = () => {
    if (signal && signal.aborted) return (signal.reason && signal.reason.timeout) ? signal.reason : Object.assign(new Error('已取消'), { cancelled: true });
    const t = now();
    if (maxMs > 0 && t - t0 >= maxMs) return geminiTimeoutError(maxMs, 'max');
    if (idleMs > 0 && t - last >= idleMs) return geminiTimeoutError(idleMs, 'idle');
    return null;
  };

  let curTimer = null; // 每輪讀取結束就清掉計時器，不留下等著觸發的計時器
  const wait = ms => new Promise((res, rej) => {
    if (ms <= 0) return res('timeout');
    const timer = curTimer = setTimeout(() => res('timeout'), ms);
    const onAbort = () => { clearTimeout(timer); rej((signal && signal.reason) || Object.assign(new Error('已取消'), { cancelled: true })); };
    if (signal) {
      if (signal.aborted) { clearTimeout(timer); return onAbort(); }
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });

  try {
    while (true) {
      const early = timedOut();
      if (early) throw early;
      const t = now();
      const remain = Math.max(0, Math.min(
        idleMs > 0 ? idleMs - (t - last) : Infinity,
        maxMs > 0 ? maxMs - (t - t0) : Infinity,
      ));
      const cap = Number.isFinite(remain) ? remain : 60000;
      const raced = await Promise.race([
        reader.read().then(v => ({ kind: 'data', ...v }), e => {
          // 取消或逾時由上面處理；其他（連線被重置、網路中斷）標成「串流中斷」讓呼叫端可以重試
          if (signal && signal.aborted) throw e;
          throw Object.assign(new Error('連線中斷：Gemini 回應傳到一半被切斷'), { network: true, streamDropped: true, cause: e });
        }),
        wait(cap).then(v => ({ kind: v })),
      ]);
      clearTimeout(curTimer);
      if (raced.kind === 'timeout') {
        const why = timedOut() || geminiTimeoutError(idleMs, 'idle');
        throw why;
      }
      if (raced.done) break;
      last = now();
      buf += dec.decode(raced.value, { stream: true });
      const before = acc.text;
      const { rest, activity } = consumeGeminiSseBuffer(buf, acc);
      buf = rest;
      if (activity) last = now();
      emitText(opts, acc, before);
    }
    buf += dec.decode();
    if (buf) {
      const before = acc.text;
      consumeGeminiSseBuffer(buf.endsWith('\n') ? buf : buf + '\n', acc);
      emitText(opts, acc, before);
    }
    return finalizeGeminiAcc(acc);
  } finally {
    try { reader.releaseLock && reader.releaseLock(); } catch {}
    try { typeof response.body.cancel === 'function' && Promise.resolve(response.body.cancel()).catch(() => {}); } catch {}
  }
}
