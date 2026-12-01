// 舊路線的 OpenAI 語音辨識（1.17.0）：前台把在裝置上切好的小段經 POST /openai/audio/transcriptions 送來。
//
// OpenAI 已宣布 gpt-4o-transcribe、gpt-4o-mini-transcribe、whisper-1 在 2027-02-26 關閉，接手的是 gpt-transcribe。
// 兩者欄位不一樣（gpt-transcribe：languages[] 取代 language、可帶 keywords[]、沒有 response_format／temperature），
// 所以不能只換模型名稱。這裏的作法：
//   1. 不管前台送什麼模型、什麼欄位（包括還沒更新的舊前台），一律先用 gpt-transcribe，請求由後端自己組
//      （用的是「真的切段」那條路已經在線上跑過的 seg-audio.js openaiTranscribe）。
//      舊提示句裏的「專有名詞：A、B、C。」拆出來改用 keywords[] 帶。
//   2. gpt-transcribe 不收這個請求（400／404／415／422）→ 先不帶提示再試一次；還是不收 → 退回舊模型、舊欄位。
//      退回只到停用日為止（之後舊模型不存在了，直接把 gpt-transcribe 的錯誤回給前台）。
//   3. 回給前台的仍是 { text }，新舊前台都看得懂。401／429／5xx 的狀態碼照舊，前台原本的重試與「額度不足」提示不用改。
import { openaiTranscribe, cleanKeywords } from './seg-audio.js';
import { probeAudio } from '../../js/audio-slice.js';

/** Ogg（Opus／Vorbis）的長度：最後一頁的 granule position ÷ 取樣率（Opus 先扣掉 pre-skip）。讀不出來回 0 */
export function oggSeconds(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (b.length < 28 || b[0] !== 0x4f || b[1] !== 0x67 || b[2] !== 0x67 || b[3] !== 0x53) return 0;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  // 第一頁的第一個封包：OpusHead 或 \x01vorbis
  const segs = b[26], body = 27 + segs;
  let rate = 0, preSkip = 0;
  const tag = String.fromCharCode(...b.subarray(body, body + 8));
  if (tag === 'OpusHead') { rate = 48000; preSkip = dv.getUint16(body + 10, true); }
  else if (b[body] === 1 && tag.slice(1, 7) === 'vorbis') rate = dv.getUint32(body + 12, true);
  if (!rate) return 0;
  // 從檔尾往前找最後一個 OggS 頁首
  for (let i = b.length - 27; i >= 0; i--) {
    if (b[i] === 0x4f && b[i + 1] === 0x67 && b[i + 2] === 0x67 && b[i + 3] === 0x53 && b[i + 4] === 0) {
      const lo = dv.getUint32(i + 6, true), hi = dv.getUint32(i + 10, true);
      if (hi === 0xffffffff && lo === 0xffffffff) continue;   // -1：這頁沒有結束的封包
      const g = hi * 4294967296 + lo;
      const sec = (g - preSkip) / rate;
      return sec > 0 && Number.isFinite(sec) ? sec : 0;
    }
  }
  return 0;
}

/** 1.27.0：計費秒數由後端自己從錄音讀（不再相信前台的 ?sec=）。
 *  Ogg、MP4/M4A、MP3、WAV 讀檔頭；讀不出來（例如 WebM）就照每秒約 2.5KB 估（前台送的 20kbps Opus 剛好是這個大小，較高音質會估多，不會估少）。 */
export async function audioSeconds(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  const est = Math.max(1, Math.round(b.length / 2500));
  try {
    const ogg = oggSeconds(b);
    if (ogg > 0) return { seconds: Math.max(1, Math.round(ogg)), how: 'ogg' };
    const info = await probeAudio({ size: b.length, read: async (o, l) => b.subarray(o, Math.min(b.length, o + l)) });
    if (info && info.duration > 0 && Number.isFinite(info.duration)) return { seconds: Math.max(1, Math.round(info.duration)), how: info.kind };
  } catch { /* 用估的 */ }
  return { seconds: est, how: 'size' };
}

export const STT_NEW = 'gpt-transcribe';
export const STT_DEPRECATED = ['gpt-4o-transcribe', 'gpt-4o-mini-transcribe', 'whisper-1'];
export const STT_SHUTDOWN_MS = Date.UTC(2027, 1, 26);   // 2027-02-26（UTC）
const OPENAI = 'https://api.openai.com/v1';

/** 後台存的辨識模型名稱 → 實際要用的：停用中的舊名稱一律當成 gpt-transcribe */
export const sttModel = name => (!name || STT_DEPRECATED.includes(name) ? STT_NEW : name);
/** 退回時用哪個舊模型：後台存的是舊名稱就用它，否則用 gpt-4o-transcribe */
export const legacyModel = name => (STT_DEPRECATED.includes(name) ? name : 'gpt-4o-transcribe');

/** 舊提示句「繁體中文。召會聚會逐字稿。專有名詞：召會、七會所。」→ { prompt: '繁體中文。召會聚會逐字稿。', keywords: ['召會', '七會所'] } */
export function splitLegacyPrompt(prompt) {
  const s = String(prompt || '');
  const m = s.match(/^([\s\S]*?)專有名詞[：:]\s*([\s\S]*)$/);
  if (!m) return { prompt: s.trim().slice(0, 300), keywords: [] };
  let words = m[2].split(/[、,，]/).map(w => w.trim());
  // 前台把整句裁到 300 字：沒有以句號收尾＝最後一個詞可能被切斷，丟掉
  if (words.length && !/[。.]$/.test(m[2].trim())) words = words.slice(0, -1);
  words = words.map(w => w.replace(/[。.]+$/, '').trim()).filter(Boolean);
  return { prompt: m[1].trim().slice(0, 300), keywords: cleanKeywords(words, 60) };
}

/** 從 multipart 拿出 { file, prompt, lang, model }；不是看得懂的 multipart（或沒有檔案）回 null */
async function readForm(contentType, body) {
  try {
    const fd = await new Response(body, { headers: { 'content-type': contentType || '' } }).formData();
    const file = fd.get('file');
    if (!file || typeof file === 'string' || typeof file.arrayBuffer !== 'function') return null;
    const lang = String(fd.get('language') || fd.getAll('languages[]')[0] || 'zh').toLowerCase();
    return { file, prompt: String(fd.get('prompt') || ''), lang, model: String(fd.get('model') || '') };
  } catch { return null; }
}
const extOf = name => { const m = /\.([A-Za-z0-9]{2,5})$/.exec(String(name || '')); return m ? m[1].toLowerCase() : 'ogg'; };
const errBody = (message, code) => JSON.stringify({ error: { message, ...(code ? { code } : {}) } });

/**
 * 處理一次辨識請求。回 { status, body（JSON 字串）, used: { model, seconds? , usage? } | null, note }
 *   note：'new' 用 gpt-transcribe 成功｜'new-bare' 不帶提示才成功｜'legacy' 退回舊模型｜'raw' 看不懂的請求原樣轉送｜'error'
 *   seconds：這一段錄音幾秒（1.27.0 起由後端讀錄音檔頭；讀不出來照每秒約 2.5KB 估）
 */
export async function proxyTranscribe({ key, contentType, body, claimedSeconds = 0, configModel = '', nowMs = Date.now() }) {
  const form = await readForm(contentType, body);
  const size = body ? body.byteLength : 0;
  // 1.27.0：秒數一律由後端讀錄音（看不懂的請求用整個請求大小估）；前台的 ?sec= 不再採用
  // 讀不出檔頭（例如 WebM）只能照大小估：這時前台說的秒數只能「加」不能「減」（取兩者較大的），低位元率的檔不會少記
  const claimed = Number(claimedSeconds) > 0 && Number.isFinite(Number(claimedSeconds)) ? Math.min(Math.round(Number(claimedSeconds)), 6 * 3600) : 0;
  let sec = Math.max(1, Math.round(size / 2500), claimed);
  let fileBytes = null;
  if (form) {
    fileBytes = new Uint8Array(await form.file.arrayBuffer());
    const a = await audioSeconds(fileBytes);
    sec = a.how === 'size' ? Math.max(a.seconds, claimed) : a.seconds;
  }

  // 看不懂的請求：照舊原樣轉給 OpenAI（由它回錯誤），模型記後台設定的
  if (!form) {
    const r = await fetch(OPENAI + '/audio/transcriptions', { method: 'POST', headers: new Headers({ Authorization: 'Bearer ' + key, 'content-type': contentType || 'application/octet-stream' }), body });
    const text = await r.text();
    let usage = null; try { usage = JSON.parse(text).usage || null; } catch { /* 不是 JSON */ }
    // 回來的用量是 tokens＝舊模型（依 tokens 計費）；否則當作 gpt-transcribe（依秒數計費）
    const tokens = usage && (usage.input_tokens || usage.output_tokens);
    return { status: r.status, body: text, used: r.ok ? { model: tokens ? legacyModel(configModel) : sttModel(configModel), seconds: sec, usage } : null, note: 'raw' };
  }

  const bytes = fileBytes;
  const mime = form.file.type || 'audio/ogg', ext = extOf(form.file.name);
  const hint = splitLegacyPrompt(form.prompt);
  const languages = [form.lang === 'zh' || form.lang.startsWith('zh-') ? 'zh-tw' : form.lang];
  const model = sttModel(configModel);
  const tryNew = (prompt, keywords) => openaiTranscribe(key, { bytes, mime, ext, model, prompt, keywords, languages });
  const ok = (r, note) => ({ status: 200, body: JSON.stringify({ text: r.text, languages: r.languages || [], model }), used: { model, seconds: sec }, note });
  const rejected = e => !e.retry && e.status !== 401 && e.status !== 429 && !(e.status >= 500);

  let err;
  try { return ok(await tryNew(hint.prompt, hint.keywords), 'new'); }
  catch (e) { err = e; }
  if (rejected(err) && (hint.prompt || hint.keywords.length)) {
    try { return ok(await tryNew('', []), 'new-bare'); }
    catch (e) { err = e; }
  }
  if (rejected(err) && nowMs < STT_SHUTDOWN_MS) {
    // 退回舊模型、舊欄位（和 1.16.0 以前前台送的一樣）
    const old = legacyModel(configModel);
    const fd = new FormData();
    fd.append('file', new Blob([bytes], { type: mime }), form.file.name || 'audio.' + ext);
    fd.append('model', old);
    fd.append('response_format', 'json');
    fd.append('temperature', '0');
    fd.append('language', form.lang.startsWith('zh') ? 'zh' : form.lang);
    if (form.prompt) fd.append('prompt', form.prompt);
    let r;
    try { r = await fetch(OPENAI + '/audio/transcriptions', { method: 'POST', headers: new Headers({ Authorization: 'Bearer ' + key }), body: fd }); }
    catch (e) { return { status: 503, body: errBody('連不上 OpenAI：' + (e && e.message || e)), used: null, note: 'error' }; }
    const text = await r.text();
    let usage = null; try { usage = JSON.parse(text).usage || null; } catch { /* 不是 JSON */ }
    console.log(JSON.stringify({ level: 'warn', event: 'stt_legacy_fallback', model: old, status: r.status, why: String(err && err.message || err).slice(0, 200) }));
    return { status: r.status, body: text, used: r.ok ? { model: old, usage } : null, note: 'legacy' };
  }
  // 沒辦法了：把狀態碼照前台看得懂的方式回去
  const msg = String(err && err.message || err).slice(0, 300);
  if (err.status === 401) return { status: 401, body: errBody(msg), used: null, note: 'error' };
  if (err.status === 429) return { status: 429, body: errBody(msg, err.quota ? 'insufficient_quota' : 'rate_limit_exceeded'), used: null, note: 'error' };
  if (err.status >= 500 || err.retry) return { status: err.status >= 500 ? err.status : 503, body: errBody(msg), used: null, note: 'error' };
  return { status: err.status || 400, body: errBody(msg), used: null, note: 'error' };
}
