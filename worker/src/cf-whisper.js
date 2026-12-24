// 1.31.0：Cloudflare Workers AI Whisper（@cf/openai/whisper-large-v3-turbo）——Scribe 失敗時的備援，每小時約 0.03 美元。
// 走 wrangler.toml 的 [ai] binding（env.AI），不需要金鑰。audio 參數是 base64 字串。
// 輸出常常是簡體：先用 OpenCC（和前台同一份 s2t）轉成繁體，再交給後面的文字鏈校正。
// 不分辨發言者：交通會議用這個備援時整段標成同一位（@spk_1），並在畫面上註明。
import '../../js/opencc-global.js';
import { s2t } from '../../js/text.js';

function b64(bytes) {   // 和 seg-audio.js 的一樣（不互相匯入）
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export const CF_WHISPER = '@cf/openai/whisper-large-v3-turbo';
export const CF_WHISPER_MODEL = 'cf-whisper-large-v3-turbo';   // 記帳用的名稱（和 Groq 的 whisper-large-v3-turbo 分開，那個依 token 記）
export const CF_MAX_BYTES = 25 * 1024 * 1024;                   // 一次最多 25MB（5 分鐘 m4a 約 5MB，夠用）
export const CF_NO_SPEAKER = '備援引擎無法分辨發言者';

const E = (msg, o = {}) => Object.assign(new Error(msg), o);

/** 提示詞：繁體中文提示＋關鍵詞，約 200 字內（Whisper 的 initial_prompt 太長會被截掉，也容易被模型照抄） */
export function cfPrompt(type, keywords = []) {
  let p = `以下是繁體中文（臺灣用字）的${type === 'meeting' ? '召會同工交通會議' : '主恢復召會聚會信息'}逐字稿。`;
  for (const w of keywords || []) {
    const s = String(w || '').trim();
    if (!s || /[<>\r\n]/.test(s)) continue;
    if (p.length + s.length + 1 > 200) break;
    p += (p.endsWith('。') ? '' : '、') + s;
  }
  return p.endsWith('。') ? p : p + '。';
}

/** 簡轉繁改了幾個字：a 是原文、b 是 s2t(a)；長度一樣就逐字比，不一樣（少見的詞組轉換）就一個字一個字轉來數 */
export function s2tChanged(a, b = s2t(a)) {
  const A = [...String(a || '')], B = [...String(b || '')];
  if (A.length === B.length) return A.reduce((n, ch, i) => n + (ch !== B[i] ? 1 : 0), 0);
  return A.filter(ch => s2t(ch) !== ch).length;
}

/** Whisper 的 segments 接成文字：一個 segment 一行（停頓處） */
function segText(d) {
  const segs = Array.isArray(d && d.segments) ? d.segments : [];
  const t = segs.length ? segs.map(s => String((s && s.text) || '').trim()).filter(Boolean).join('\n') : String((d && d.text) || '').trim();
  return t;
}

/**
 * 呼叫 Workers AI。回傳 { text, segments?, ms, audioSec, flag? }；交通會議整段標成一位發言者。
 * 錯誤帶 retry（暫時性的：連不上、5xx、太忙）。
 */
export async function cfWhisperTranscribe(env, { bytes, prompt = '', meeting = false, language = 'zh' } = {}) {
  if (!env || !env.AI || typeof env.AI.run !== 'function') throw E('後端還沒有設定 Cloudflare Workers AI（wrangler.toml 的 [ai] binding）');
  if (!bytes || !bytes.length) throw E('這一段是空的');
  if (bytes.length > CF_MAX_BYTES) throw E(`這一段太大（${Math.round(bytes.length / 1048576)}MB），Cloudflare Whisper 一次最多 25MB`);
  const t0 = Date.now();
  let d;
  try {
    d = await env.AI.run(CF_WHISPER, { audio: b64(bytes), task: 'transcribe', language, vad_filter: true, ...(prompt ? { initial_prompt: prompt } : {}), condition_on_previous_text: false });
  } catch (e) {
    const msg = String(e && e.message || e).slice(0, 300);
    throw E('Cloudflare Whisper：' + msg, { retry: /timeout|timed out|\b5\d\d\b|overloaded|capacity|temporar|network|unavailable|\b429\b|rate limit/i.test(msg) });
  }
  const raw = segText(d);
  const text = s2t(raw);
  const audioSec = Number(d && d.transcription_info && d.transcription_info.duration) || 0;
  const rawSimplified = s2tChanged(raw, text);   // 原始輸出有幾個字要轉繁（實驗用；runSegJob 不存）
  if (meeting) {
    const one = text.replace(/\n+/g, '');
    return { text: one ? `@spk_1：${one}` : '', segments: one ? [{ speaker: 'spk_1', start: 0, text: one }] : [], flag: CF_NO_SPEAKER, ms: Date.now() - t0, audioSec, rawSimplified };
  }
  return { text, ms: Date.now() - t0, audioSec, rawSimplified };
}
