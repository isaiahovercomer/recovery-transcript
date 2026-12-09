// 網頁逐字辨識要用哪一家、失敗時依序換哪幾家（純函式，不依賴瀏覽器，audio.js 用、測試也直接用）
// 0.43.0：engine 新值 'scribe'（預設）＝這台裝置切好的段落經後端 POST /stt/transcribe 辨識（ElevenLabs Scribe → Cloudflare Whisper，後端自己換）。
//   OpenAI 語音／Grok 語音只有管理者打開 legacyDirectFallback 才接在後面；Gemini 只有打開 geminiAudio 才在最後接手。
//   舊值 'openai'／'groq'／'xai'／'transcribe'／'llm'＝管理者手動選用，行為照舊。

/** 這台裝置直接送的辨識引擎（不交給後端整個做完）；cfwhisper 只在重跑時選「改用備援」出現 */
export const isDirectEngine = e => e === 'groq' || e === 'openai' || e === 'xai' || e === 'scribe' || e === 'cfwhisper';
export const isScribeEngine = e => e === 'scribe' || e === 'cfwhisper';
export const DIRECT_ZH = { groq: 'Groq', openai: 'OpenAI', xai: 'Grok', scribe: 'ElevenLabs Scribe', cfwhisper: 'Cloudflare Whisper' };
/** Scribe 每段最長 15 分鐘（Scribe 失敗改用 Cloudflare Whisper 時一次只收 25MB；和 OpenAI 的 23 分鐘上限一樣是保護） */
export const SCRIBE_MAX_SEC = 900;
/** Gemini 聽音訊（很貴）：管理者在後台明確打開才用 */
export const geminiAudioOn = s => !!(s && s.geminiAudio === true);

/**
 * 這一段要用哪種方式辨識：scribe／groq／openai／xai（這台裝置直接送）、transcribe（Gemini 專用語音轉文字）、llm（Gemini 聽寫）。
 * 原檔整檔模式（mode 'whole'）一律 'llm'：雲端原檔上傳好了由後端一條龍處理（後端 1.31.0 起也是 Scribe）；
 * engine 為 scribe 而 Gemini 音訊沒開時，audio.js 的 ensureUploaded 會擋下、不會真的交給 Gemini。
 */
export function pickRawEngine(p, s) {
  if (p && p._rawEngine) return p._rawEngine;
  const whole = !!(p && p.audio && p.audio.mode === 'whole');
  if (s.engine === 'scribe') return whole ? 'llm' : 'scribe';            // Scribe 能分辨發言者，交通會議也用
  if (s.engine === 'llm' || whole) return 'llm';
  if (s.engine === 'groq' && p.type !== 'meeting') return 'groq';
  if (s.engine === 'openai' && p.type !== 'meeting') return 'openai';
  if (s.engine === 'xai') return 'xai';                                   // Grok 能分辨發言者，交通會議也能用
  if (s.engine === 'openai' && s.xaiKey) return 'xai';                    // OpenAI 不能分辨發言者：有 Grok 金鑰就交給 Grok（順序 OpenAI → Grok → Gemini）
  return 'transcribe';
}

/** 這一段依序試哪幾家（直接送的引擎）。scribe：只有 legacyDirectFallback 打開才接 OpenAI／Grok；舊引擎照舊 */
export function directChain(eng, s, meeting) {
  const ok = x => !!s[x + 'Key'] && !(meeting && x === 'openai');           // OpenAI 不能分辨發言者，交通會議不用
  if (isScribeEngine(eng)) return [eng, ...(s.legacyDirectFallback === true ? ['openai', 'xai'].filter(ok) : [])];
  return [eng, ...['openai', 'xai'].filter(x => x !== eng && ok(x))];
}
/** 直接送的各家都失敗時，能不能再交給 Gemini 聽寫：scribe 要 Gemini 音訊有開；舊引擎照舊（有 Gemini 金鑰就可以） */
export const geminiFallbackOk = (eng, s) => !!s.apiKey && (!isScribeEngine(eng) || geminiAudioOn(s));

/** 重跑異常段時「改用備援轉錄模型」：scribe 在 Gemini 音訊沒開時改用 Cloudflare Whisper；舊引擎照舊 */
export function backupEngineFor(p, s) {
  const cur = pickRawEngine({ ...p, _rawEngine: null }, s);
  if (isScribeEngine(cur)) return geminiFallbackOk(cur, s) ? 'llm' : 'cfwhisper';
  return (cur === 'transcribe' || isDirectEngine(cur)) ? 'llm' : 'transcribe';
}

/** 不能分辨發言者的引擎：交通會議這一段改用 Gemini 專用辨識的提示（scribe 能分辨發言者，不會有這個提示） */
export function meetingFlagFor(p, s, eng) {
  if (p.type !== 'meeting' || !isDirectEngine(s.engine) || isScribeEngine(s.engine) || eng === 'xai') return '';
  return `${DIRECT_ZH[s.engine]} 不能分辨發言者，交通會議這一段改用 Gemini 專用辨識`;
}

/**
 * 每段幾秒：使用者設的「每段長度」，但交給 Gemini 聽的段落（原檔整檔模式、Gemini 引擎、需要分辨發言者的交通會議）
 * 依後台的 Gemini 方案縮短（tierSec）。OpenAI／Grok 直接送的段落不受影響；Scribe 不套 Gemini 方案，但最長 15 分鐘。
 */
export function chunkSecOf(p, s, forGemini, { tierSec, defMin = 9 }) {
  const want = Math.max(5, Number(s.chunkMin) || defMin) * 60;
  if (forGemini) return tierSec(s.geminiTier, want);
  if (s.engine === 'scribe') return Math.min(want, SCRIBE_MAX_SEC);
  const direct = isDirectEngine(s.engine) && !(p && p.type === 'meeting' && s.engine !== 'xai');
  return direct ? want : tierSec(s.geminiTier, want);
}
