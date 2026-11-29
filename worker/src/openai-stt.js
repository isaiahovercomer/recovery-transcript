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
 *   seconds：這一段錄音幾秒（前台用 ?sec= 告訴後端；沒給就照每秒約 2.5KB 的語音專用格式估）
 */
export async function proxyTranscribe({ key, contentType, body, seconds = 0, configModel = '', nowMs = Date.now() }) {
  const form = await readForm(contentType, body);
  const size = body ? body.byteLength : 0;
  const sec = seconds > 0 ? Math.round(seconds) : Math.max(1, Math.round(size / 2500));

  // 看不懂的請求：照舊原樣轉給 OpenAI（由它回錯誤），模型記後台設定的
  if (!form) {
    const r = await fetch(OPENAI + '/audio/transcriptions', { method: 'POST', headers: new Headers({ Authorization: 'Bearer ' + key, 'content-type': contentType || 'application/octet-stream' }), body });
    const text = await r.text();
    let usage = null; try { usage = JSON.parse(text).usage || null; } catch { /* 不是 JSON */ }
    // 回來的用量是 tokens＝舊模型（依 tokens 計費）；否則當作 gpt-transcribe（依秒數計費）
    const tokens = usage && (usage.input_tokens || usage.output_tokens);
    return { status: r.status, body: text, used: r.ok ? { model: tokens ? legacyModel(configModel) : sttModel(configModel), seconds: sec, usage } : null, note: 'raw' };
  }

  const bytes = new Uint8Array(await form.file.arrayBuffer());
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
