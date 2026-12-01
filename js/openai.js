// OpenAI 語音辨識（gpt-transcribe）：中文很穩；不分辨發言者，交通會議仍用 Gemini
// 舊的 gpt-4o-transcribe 系列與 whisper-1 在 2027-02-26 關閉。真正送給 OpenAI 的請求由後端組（worker/src/openai-stt.js）：
// 一律先用 gpt-transcribe，不收才退回舊模型；這裏送的欄位就算直接轉給 OpenAI 也是 gpt-transcribe 看得懂的寫法。
import { settings } from './store.js';
import { API, session } from './auth.js';

const BASE = API + '/openai'; // 經後端轉送，金鑰在後端
export const OPENAI_MAX_BYTES = 25 * 1024 * 1024; // 每個檔案上限 25MB
export const OPENAI_MAX_SEC = 1380;               // 舊模型一次最多約 1400 秒（23 分鐘）；gpt-transcribe 文件只寫 25MB，退回舊模型時仍受這個限制，所以保留

function key() {
  if (!settings.get().openaiKey) throw new Error('管理者還沒有設定 OpenAI 金鑰。');
  const t = session.get(); if (!t) throw new Error('請先登入。');
  return t;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function testOpenaiKey() {
  const r = await fetch(`${BASE}/models`, { headers: { Authorization: 'Bearer ' + key() } });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error?.message || 'HTTP ' + r.status);
  return true;
}

/** 去掉模型偶爾原樣吐出的提示句，並把「借著」統一成「藉着」 */
export function openaiCleanText(text, prompt = '') {
  let t = String(text || '').trim();
  if (prompt && t.startsWith(prompt)) t = t.slice(prompt.length).trim();
  t = t.replace(/^繁體中文。召會聚會逐字稿。專有名詞：[^。]*。/, '').trim();
  return t.replace(/借[著着]/g, '藉着');
}

/** 錯誤訊息：額度不足要講清楚怎麼辦（不偷偷改用別家付費模型） */
export function openaiErrorInfo(status, d, retryAfter) {
  const e = (d && d.error) || {};
  const msg = String(e.message || '').slice(0, 300) || 'HTTP ' + status;
  if (status === 429 && (e.code === 'insufficient_quota' || /quota|billing/i.test(msg))) {
    return { quota: true, message: 'OpenAI 額度不足：請管理者到 platform.openai.com 的 Billing 儲值，再按「繼續」就會從這一段接著做。' };
  }
  if (status === 429) {
    const wait = parseFloat(retryAfter) || 20;
    return { rate: true, wait, message: `OpenAI 太忙（每分鐘次數限制），約 ${Math.ceil(wait)} 秒後再試。` };
  }
  if (status === 502 && e.code === 'openai_key') return { message: msg };
  return { message: 'OpenAI ' + status + '：' + msg };
}

/** 把一段音訊（Blob）轉成文字；prompt 提示繁體與專有名詞 */
export async function openaiTranscribe(blob, { name = 'audio.ogg', prompt = '', language = 'zh', durSec = 0, signal } = {}) {
  if (blob.size > OPENAI_MAX_BYTES) throw new Error(`這一段 ${(blob.size / 1048576).toFixed(1)}MB，超過 OpenAI 的 25MB 上限：請在設定把「每段長度」調短。`);
  if (durSec > OPENAI_MAX_SEC) throw new Error(`這一段 ${Math.round(durSec / 60)} 分鐘，超過 OpenAI 一次最多約 23 分鐘：請在設定把「每段長度」調短。`);
  let last;
  for (let i = 0; i < 4; i++) {
    const fd = new FormData();
    fd.append('model', 'gpt-transcribe');          // 後端會自己決定模型，這個欄位只是讓請求本身完整
    if (prompt) fd.append('prompt', prompt);       // 「…專有名詞：A、B。」後端會把詞拆出來改用 keywords[] 帶
    if (language) fd.append('languages[]', language === 'zh' ? 'zh-tw' : language);
    fd.append('file', blob, name);
    let r;
    // ?sec=：這一段幾秒。gpt-transcribe 依錄音長度計費，後端記用量要用
    try { r = await fetch(`${BASE}/audio/transcriptions?sec=${Math.round(durSec) || 0}`, { method: 'POST', headers: { Authorization: 'Bearer ' + key() }, body: fd, signal }); }
    catch (e) { last = e; await sleep(2000 * (i + 1)); continue; }
    if (r.ok) { const d = await r.json(); return openaiCleanText(d.text, prompt); }
    const d = await r.json().catch(() => ({}));
    const info = openaiErrorInfo(r.status, d, r.headers.get('retry-after'));
    last = new Error(info.message); last.status = r.status; last.openai = true;
    if (info.quota) { last.quota = true; last.status = 429; throw last; }
    if (info.rate) { if (info.wait <= 60) { await sleep((info.wait + 1) * 1000); continue; } last.quota = true; throw last; }
    if (r.status >= 500) { await sleep(3000 * (i + 1)); continue; }
    throw last;
  }
  throw last;
}
