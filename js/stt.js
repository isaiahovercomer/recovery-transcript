// 1.32.0／0.43.0：網頁「裝置端」辨識：把這台裝置切好的一小段聲音送到後端 POST /stt/transcribe，
// 後端用 ElevenLabs Scribe v3 辨識（交通會議能分辨發言者），失敗自動改用 Cloudflare Whisper；輸出已轉繁體。
// 金鑰只在後端；這裏只帶登入憑證。這個端點不會自動改用 OpenAI 或 Gemini。
import { API, session } from './auth.js';

const URL_STT = API + '/stt/transcribe';
export const STT_MAX_BYTES = 100 * 1024 * 1024;   // 後端一次最多收 100MB（每段最長 15 分鐘見 raw-engine.js 的 SCRIBE_MAX_SEC）

function token() {
  const t = session.get(); if (!t) throw new Error('請先登入。');
  return t;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** 錯誤訊息：太忙就等；後端說可以再試（暫時性）才重試；其他照後端的訊息 */
export function sttErrorInfo(status, d, retryAfter) {
  const e = (d && d.error) || {};
  const msg = String(e.message || '').slice(0, 400) || 'HTTP ' + status;
  if (status === 429) {
    const wait = parseFloat(retryAfter) || 20;
    return { rate: true, wait, message: `語音辨識太忙，約 ${Math.ceil(wait)} 秒後再試。` };
  }
  if (status === 401 || status === 402 || status === 403) return { fatal: true, message: msg };
  return { retry: status >= 500 && (status !== 502 || !!e.retry), message: msg };
}

/**
 * 把一段音訊（Blob）轉成文字。回傳 { text, flag, provider }；flag 是「改用 Cloudflare」等要寫進畫面旗標的說明。
 * prefer：'cfwhisper'＝這一次直接用 Cloudflare Whisper（重跑時選「改用備援」）
 */
export async function scribeTranscribe(blob, { name = 'audio.ogg', terms = [], meeting = false, durSec = 0, prefer = '', signal } = {}) {
  if (blob.size > STT_MAX_BYTES) throw new Error(`這一段 ${(blob.size / 1048576).toFixed(1)}MB，超過一次 100MB 的上限：請在設定把「每段長度」調短。`);
  let last;
  for (let i = 0; i < 4; i++) {
    const fd = new FormData();
    fd.append('meeting', meeting ? '1' : '0');
    fd.append('sec', String(Math.round(durSec) || 0));
    fd.append('terms', JSON.stringify((terms || []).slice(0, 100)));
    fd.append('name', name);
    if (prefer) fd.append('prefer', prefer);
    fd.append('file', blob, name);
    let r;
    try { r = await fetch(URL_STT, { method: 'POST', headers: { Authorization: 'Bearer ' + token() }, body: fd, signal }); }
    catch (e) { if (e && e.name === 'AbortError') throw e; last = e; await sleep(2000 * (i + 1)); continue; }
    if (r.ok) { const d = await r.json(); return { text: String(d.text || '').trim(), flag: d.flag || '', provider: d.provider || '' }; }
    const d = await r.json().catch(() => ({}));
    const info = sttErrorInfo(r.status, d, r.headers.get('retry-after'));
    last = new Error(info.message); last.status = r.status; last.stt = true;
    if (info.rate) { if (info.wait <= 60) { await sleep((info.wait + 1) * 1000); continue; } throw last; }
    if (info.retry) { await sleep(3000 * (i + 1)); continue; }
    throw last;
  }
  throw last;
}
