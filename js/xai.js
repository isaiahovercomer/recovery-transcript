// xAI Grok 語音辨識（grok-voice-transcribe-2.0）：中文可指定、可分辨發言者（diarize）、可帶專有名詞（keyterm）
import { settings } from './store.js';
import { API, session } from './auth.js';

const BASE = API + '/xai'; // 經後端轉送，金鑰在後端
export const XAI_MODEL = 'grok-voice-transcribe-2.0';
export const XAI_MAX_BYTES = 500 * 1024 * 1024; // 官方上限 500MB

function key() {
  if (!settings.get().xaiKey) throw new Error('管理者還沒有設定 Grok（xAI）金鑰。');
  const t = session.get(); if (!t) throw new Error('請先登入。');
  return t;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function testXaiKey() {
  const r = await fetch(`${BASE}/models`, { headers: { Authorization: 'Bearer ' + key() } });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error?.message || 'HTTP ' + r.status);
  return true;
}

/** 去掉空白過多與「借著」統一成「藉著」（中文字之間不留空白） */
export function xaiCleanText(text) {
  let t = String(text || '').trim();
  t = t.replace(/([\u3400-\u9fff\u3000-\u303f\uff00-\uffef])[ \t]+(?=[\u3400-\u9fff\u3000-\u303f\uff00-\uffef])/g, '$1');
  return t.replace(/借[著着]/g, '藉著');
}

/** 專有名詞：最多 100 個、每個最多 50 字，去重 */
export function xaiKeyterms(list, max = 100) {
  const out = [], seen = new Set();
  for (const t of list || []) {
    const w = String(t || '').trim();
    if (!w || w.length > 50 || seen.has(w)) continue;
    seen.add(w); out.push(w); if (out.length >= max) break;
  }
  return out;
}

/** 依文字決定兩個詞之間要不要補空白（英文與數字之間才補） */
const joinWord = (a, w) => (/[A-Za-z0-9]$/.test(a) && /^[A-Za-z0-9]/.test(w) ? ' ' : '') + w;
/**
 * 辨識結果 → 文字。diarize 且有 words[].speaker 時，照發言者分段成「@spk_1：…」（跟 Gemini 專用辨識同一種格式），
 * 否則回傳 text。speaker 是整數（0、1、2…）→ spk_1、spk_2…
 */
export function xaiResultText(d, { diarize = false } = {}) {
  const words = Array.isArray(d && d.words) ? d.words : [];
  if (diarize && words.some(w => w && w.speaker != null)) {
    const segs = [];
    for (const w of words) {
      const sp = w.speaker != null ? `spk_${Number(w.speaker) + 1}` : (segs.length ? segs[segs.length - 1].speaker : 'spk_1');
      const t = String(w.text == null ? '' : w.text);
      const last = segs[segs.length - 1];
      if (last && last.speaker === sp) last.text += joinWord(last.text, t);
      else segs.push({ speaker: sp, text: t });
    }
    return segs.map(sg => `@${sg.speaker}：${xaiCleanText(sg.text)}`).filter(l => l.length > 6).join('\n');
  }
  return xaiCleanText(d && d.text);
}

/** 錯誤訊息：額度不足說清楚怎麼辦；每分鐘太忙短就等 */
export function xaiErrorInfo(status, d, retryAfter) {
  const e = (d && d.error) || {};
  const msg = String(typeof e === 'string' ? e : e.message || (d && d.message) || '').slice(0, 300) || 'HTTP ' + status;
  if (status === 429 && /quota|billing|credit|balance|insufficient/i.test(msg)) {
    return { quota: true, message: 'Grok（xAI）額度不足：請管理者到 console.x.ai 儲值，再按「繼續」就會從這一段接著做。' };
  }
  if (status === 429) {
    const wait = parseFloat(retryAfter) || 20;
    return { rate: true, wait, message: `Grok（xAI）太忙（次數限制），約 ${Math.ceil(wait)} 秒後再試。` };
  }
  if (status === 502 && (e.code === 'xai_key' || /xai_key/.test(JSON.stringify(d || {})))) return { message: msg };
  return { message: 'Grok（xAI）' + status + '：' + msg };
}

/**
 * 把一段音訊（Blob）轉成文字。language 預設 zh；diarize 時回傳「@spk_N：…」分段文字。
 * 欄位順序：file 必須放在最後（官方規定）。
 */
export async function xaiTranscribe(blob, { name = 'audio.ogg', terms = [], language = 'zh', diarize = false, signal } = {}) {
  if (blob.size > XAI_MAX_BYTES) throw new Error(`這一段 ${(blob.size / 1048576).toFixed(0)}MB，超過 Grok 的 500MB 上限。`);
  let last;
  for (let i = 0; i < 4; i++) {
    const fd = new FormData();
    fd.append('model', XAI_MODEL);
    if (language) fd.append('language', language);
    if (diarize) fd.append('diarize', 'true');
    for (const t of xaiKeyterms(terms)) fd.append('keyterm', t);
    fd.append('file', blob, name);                       // 最後一個欄位
    let r;
    try { r = await fetch(`${BASE}/stt`, { method: 'POST', headers: { Authorization: 'Bearer ' + key() }, body: fd, signal }); }
    catch (e) { last = e; await sleep(2000 * (i + 1)); continue; }
    if (r.ok) return xaiResultText(await r.json(), { diarize });
    const d = await r.json().catch(() => ({}));
    const info = xaiErrorInfo(r.status, d, r.headers.get('retry-after'));
    last = new Error(info.message); last.status = r.status; last.xai = true;
    if (info.quota) { last.quota = true; last.status = 429; throw last; }
    if (info.rate) { if (info.wait <= 60) { await sleep((info.wait + 1) * 1000); continue; } last.quota = true; throw last; }
    if (r.status >= 500) { await sleep(3000 * (i + 1)); continue; }
    throw last;
  }
  throw last;
}
