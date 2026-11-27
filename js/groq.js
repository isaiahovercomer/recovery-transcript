// Groq 語音辨識（Whisper，OpenAI 相容端點）：免費金鑰即可使用，速度快；不分辨發言者
import { settings } from './store.js';
import { API, session } from './auth.js';
import { groqTextFromResult } from './transcript-guard.js';
export { groqTextFromResult };

const BASE = API + '/groq'; // 經後端轉送，金鑰在後端
export const GROQ_MAX_BYTES = 25 * 1024 * 1024; // 免費方案每個檔案上限 25MB（壓縮後 25 分鐘約 4MB）

function key() {
  if (!settings.get().groqKey) throw new Error('管理者還沒有設定 Groq 金鑰。');
  const t = session.get(); if (!t) throw new Error('請先登入。');
  return t;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function testGroqKey() {
  const r = await fetch(`${BASE}/models`, { headers: { Authorization: 'Bearer ' + key() } });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error?.message || 'HTTP ' + r.status);
  return true;
}

/**
 * 把一段音訊（Blob）轉成文字。prompt 用來提示繁體與專有名詞（Whisper 只看最後約 224 tokens）。
 * 免費額度用完（429）時：等待時間短就自動等，太長就丟出清楚的錯誤，不偷偷改用付費模型。
 */
export async function groqTranscribe(blob, { name = 'audio.ogg', prompt = '', language = 'zh', signal } = {}) {
  if (blob.size > GROQ_MAX_BYTES) throw new Error(`這一段 ${(blob.size / 1048576).toFixed(1)}MB，超過 Groq 的 25MB 上限：請在設定把「每段長度」調短。`);
  const s = settings.get();
  let last;
  let extra = true;
  for (let i = 0; i < 4; i++) {
    const fd = new FormData();
    fd.append('file', blob, name);
    fd.append('model', s.groqModel || 'whisper-large-v3');
    fd.append('response_format', 'verbose_json');
    fd.append('temperature', '0');
    if (language) fd.append('language', language);
    if (prompt) fd.append('prompt', prompt);
    if (extra) fd.append('condition_on_previous_text', 'false');
    let r;
    try { r = await fetch(`${BASE}/audio/transcriptions`, { method: 'POST', headers: { Authorization: 'Bearer ' + key() }, body: fd, signal }); }
    catch (e) { last = e; await sleep(2000 * (i + 1)); continue; }
    if (r.ok) { const d = await r.json(); return groqTextFromResult(d); }
    if (r.status === 400 && extra) { extra = false; i -= 1; continue; } // 額外參數不被接受時，改送基本欄位再試
    const d = await r.json().catch(() => ({}));
    const msg = d.error?.message || 'HTTP ' + r.status;
    last = new Error('Groq ' + r.status + '：' + msg.slice(0, 300)); last.status = r.status; last.groq = true;
    if (r.status === 429) {
      const wait = parseFloat(r.headers.get('retry-after')) || 30;
      if (wait <= 90) { await sleep((wait + 1) * 1000); continue; }
      last = new Error(`Groq 免費額度暫時用完，約 ${Math.ceil(wait / 60)} 分鐘後再按「繼續」就會從這一段接著做。`);
      last.status = 429; last.groq = true; last.quota = true;
      throw last;
    }
    if (r.status >= 500) { await sleep(3000 * (i + 1)); continue; }
    throw last;
  }
  throw last;
}
