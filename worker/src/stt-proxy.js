// 1.32.0：網頁「裝置端」辨識的轉送端點 POST /stt/transcribe。
// 瀏覽器把切好的一小段聲音（ogg／m4a／webm）送來，這裏照後端同一條鏈辨識：ElevenLabs Scribe v3 為主 → Cloudflare Workers AI Whisper 備援。
// 金鑰只在後端（Worker secret ELEVENLABS_API_KEY）；回應與錯誤訊息都不含金鑰。
// 這個端點絕對不會自動改用 OpenAI 或 Gemini（要不要再試別家，由前台依管理者明確開啟的設定決定）。
//
// 請求：multipart/form-data
//   file     聲音檔（必填，最多 100MB；Scribe 失敗要改用 Cloudflare 時只能 25MB 以內）
//   meeting  1＝交通會議（Scribe 分辨發言者，輸出「@spk_N：…」一行一位）；0＝聚會信息
//   sec      這一段幾秒（前台說的；計費秒數以後端讀到的為準，讀不出檔頭時只能「加」不能「減」）
//   terms    詞彙（JSON 陣列或換行分隔，最多取 100 個），排在管理者共用詞彙與內建主恢復詞彙前面
//   name     檔名（只用來看副檔名）
//   prefer   'cfwhisper'＝這一次直接用 Cloudflare Whisper（使用者在網頁上選「改用備援」重跑時）
// 回應：{ text, provider: 'scribe'|'cfwhisper', model, flag?, segments?, ms, audioSec?, keyterms? }（text 已轉繁體）
import { json, err } from './http.js';
import { scribeTranscribe, scribeKeyterms, RECOVERY_TERMS, SCRIBE_MODEL } from './scribe-stt.js';
import { deepgramTranscribe, DG_MODEL } from './deepgram-stt.js';
import { cfWhisperTranscribe, cfPrompt, CF_WHISPER_MODEL, CF_MAX_BYTES } from './cf-whisper.js';
import { cleanKeywords, forcedFail } from './seg-audio.js';
import { audioSeconds } from './openai-stt.js';

export const STT_MAX_BYTES = 100 * 1024 * 1024;   // Worker 一次最多收 100MB
export const STT_TERMS_MAX = 100;
export const SCRIBE_QUOTA_FLAG = 'Scribe 額度不足，這一段改用 Cloudflare';

const E = (msg, o = {}) => Object.assign(new Error(msg), o);
const MB = n => (n / 1048576).toFixed(1);
const extOf = name => { const m = /\.([A-Za-z0-9]{2,5})$/.exec(String(name || '')); return m ? m[1].toLowerCase() : ''; };
const EXT_MIME = { ogg: 'audio/ogg', opus: 'audio/ogg', m4a: 'audio/mp4', mp4: 'audio/mp4', webm: 'audio/webm', mp3: 'audio/mpeg', wav: 'audio/wav', aac: 'audio/aac' };

/** terms 欄位：JSON 陣列或換行分隔的文字 → 字串陣列（最多 100 個，不合規定的詞由 scribeKeyterms 再濾） */
export function parseTerms(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return [];
  let arr = null;
  if (s.startsWith('[')) { try { const a = JSON.parse(s); if (Array.isArray(a)) arr = a; } catch { /* 當成換行分隔 */ } }
  if (!arr) arr = s.split(/\r?\n/);
  return arr.map(x => String(x == null ? '' : x).trim()).filter(Boolean).slice(0, STT_TERMS_MAX);
}

/**
 * 辨識一段聲音：Scribe → Deepgram（有設金鑰才用）→ Cloudflare Whisper。成功回 { text, provider, model, flag?, segments?, ms, audioSec, keyterms? }；
 * 兩家都失敗丟錯（retry：暫時性的，前台可以稍後再試）。
 */
export async function sttChain(env, { bytes, mime, ext, meeting = false, terms = [], prefer = '', lang = 'zh' }, { getKey, getConfig }) {
  const en = lang === 'en';   // 0.47.7：口譯學習的錄音可能是英文（中翻英）：三家都改用英文辨識
  const conf = await getConfig(env);
  const tried = [];
  let scribeQuota = false, retry = false;
  if (prefer !== 'cfwhisper') {
    const key = await getKey(env, 'elevenlabs').catch(() => '');
    const keyterms = en ? [] : scribeKeyterms([terms, String(conf.sharedVocab || ''), RECOVERY_TERMS]);
    if (!key) tried.push('ElevenLabs 金鑰還沒設定');
    else {
      try {
        if (forcedFail(env, 'scribe')) throw E('ElevenLabs 測試：STT_FORCE_FAIL 強制失敗');
        const out = await scribeTranscribe(key, { bytes, mime, ext, keyterms, languageCode: en ? 'en' : 'zh', diarize: !!meeting, meeting: !!meeting });
        if (!String(out.text || '').trim()) throw E('ElevenLabs Scribe 沒有辨識出文字');
        return { text: out.text, provider: 'scribe', model: SCRIBE_MODEL, ...(out.segments ? { segments: out.segments } : {}), ms: out.ms, audioSec: out.audioSec || 0, keyterms: out.keytermsUsed, rawSimplified: out.rawSimplified, ...(out.credits ? { credits: out.credits } : {}) };
      } catch (e) {
        scribeQuota = !!(e && e.quota);
        retry = retry || !!(e && (e.retry || e.timeout));
        tried.push(String(e && e.message || e).slice(0, 200));
      }
    }
  }
  // 1.36.0：第二備援 Deepgram（金鑰沒設定就跳過；使用者按「改用備援」重跑時 prefer='cfwhisper' 也直接走 Cloudflare）
  if (prefer !== 'cfwhisper') {
    const dgKey = await getKey(env, 'deepgram').catch(() => '');
    if (dgKey) {
      try {
        if (forcedFail(env, 'deepgram')) throw E('Deepgram 測試：STT_FORCE_FAIL 強制失敗');
        const out = await deepgramTranscribe(dgKey, { bytes, mime, meeting: !!meeting, lang: en ? 'en' : 'zh' });
        const why = scribeQuota ? SCRIBE_QUOTA_FLAG.replace('Cloudflare', 'Deepgram') : tried.length ? `Scribe 失敗（${tried.join('；').slice(0, 80)}），這一段改用 Deepgram` : '這一段改用 Deepgram 辨識';
        return { text: out.text, provider: 'deepgram', model: DG_MODEL, ...(out.segments ? { segments: out.segments } : {}), flag: why, ms: out.ms, audioSec: out.audioSec || 0 };
      } catch (e) {
        retry = retry || !!(e && e.retry);
        tried.push(String(e && e.message || e).slice(0, 200));
      }
    }
  }
  if (bytes.length > CF_MAX_BYTES) {
    throw E(`${tried.length ? tried.join('；') + '；' : ''}這一段 ${MB(bytes.length)}MB，備援的 Cloudflare Whisper 一次最多 25MB：請在設定把「每段長度」調短，再重做這一段。`, { status: 413 });
  }
  try {
    if (forcedFail(env, 'cfwhisper')) throw E('Cloudflare Whisper 測試：STT_FORCE_FAIL 強制失敗');
    const out = await cfWhisperTranscribe(env, { bytes, prompt: en ? '' : cfPrompt(meeting ? 'meeting' : 'message', cleanKeywords([...terms, ...RECOVERY_TERMS])), meeting: !!meeting, language: en ? 'en' : 'zh' });
    if (!String(out.text || '').trim()) throw E('Cloudflare Whisper 沒有辨識出文字');
    const why = prefer === 'cfwhisper' ? '' : scribeQuota ? SCRIBE_QUOTA_FLAG : `Scribe 失敗（${tried.join('；').slice(0, 80)}），這一段改用 Cloudflare Whisper`;
    const flag = [why, out.flag].filter(Boolean).join('；');
    return { text: out.text, provider: 'cfwhisper', model: CF_WHISPER_MODEL, ...(out.segments ? { segments: out.segments } : {}), ...(flag ? { flag } : {}), ms: out.ms, audioSec: out.audioSec || 0, rawSimplified: out.rawSimplified };
  } catch (e) {
    retry = retry || !!(e && e.retry);
    tried.push(String(e && e.message || e).slice(0, 200));
    throw E(tried.join('；'), { retry });
  }
}

/**
 * 計費秒數：後端讀得出檔頭（Ogg、MP4/M4A、MP3、WAV）就以它為準；讀不出來（例如 WebM）用辨識回來的長度（最後一個字的結束時間），
 * 和前台說的秒數取大者（前台的只能「加」不能「減」）；兩個都沒有才照大小估（每秒約 2.5KB）
 */
export async function billSeconds(bytes, claimed, audioSec) {
  const a = await audioSeconds(bytes);
  if (a.how !== 'size') return a.seconds;
  const c = Number(claimed) > 0 && Number.isFinite(Number(claimed)) ? Math.min(Math.round(Number(claimed)), 6 * 3600) : 0;
  const best = Math.max(Math.round(Number(audioSec) || 0), c);
  return best > 0 ? best : a.seconds;
}

/** POST /stt/transcribe（使用者核准、全體月上限由 index.js 先檢查） */
export async function handleSttTranscribe(env, req, user, deps) {
  if (req.method !== 'POST') return err('不允許的方法', 405);
  const len = Number(req.headers.get('content-length') || 0);
  if (len > STT_MAX_BYTES + 64 * 1024) return err(`這一段 ${MB(len)}MB，超過一次 100MB 的上限：請在設定把「每段長度」調短。`, 413);
  let fd;
  try { fd = await req.formData(); } catch { return err('請用 multipart/form-data 送聲音檔（file 欄位）', 400); }
  const file = fd.get('file');
  if (!file || typeof file === 'string' || typeof file.arrayBuffer !== 'function') return err('沒有收到聲音檔（file 欄位）', 400);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!bytes.length) return err('這一段是空的', 400);
  if (bytes.length > STT_MAX_BYTES) return err(`這一段 ${MB(bytes.length)}MB，超過一次 100MB 的上限：請在設定把「每段長度」調短。`, 413);
  const name = String(fd.get('name') || file.name || '');
  const ext = extOf(name) || extOf(file.name) || 'ogg';
  const mime = String(file.type || EXT_MIME[ext] || 'audio/ogg').toLowerCase().split(';')[0];
  const meeting = /^(1|true|yes|meeting)$/i.test(String(fd.get('meeting') || ''));
  const prefer = String(fd.get('prefer') || '') === 'cfwhisper' ? 'cfwhisper' : '';
  const terms = parseTerms(fd.get('terms'));
  let out;
  try { out = await sttChain(env, { bytes, mime, ext, meeting, terms, prefer }, deps); }
  catch (e) { return err(String(e && e.message || e).slice(0, 600), e.status === 413 ? 413 : 502, { code: 'stt_failed', retry: !!(e && e.retry) }); }
  const sec = await billSeconds(bytes, fd.get('sec'), out.audioSec);
  try {
    await deps.record(env, user, { provider: out.provider === 'scribe' ? 'elevenlabs' : out.provider === 'deepgram' ? 'deepgram' : 'cloudflare', model: out.model, kind: 'transcribe', inTok: sec, outTok: 0, extra: bytes.length });   // inTok 欄位記「秒數」（價格表是每百萬秒）
  } catch { /* 記帳失敗不影響結果 */ }
  // 繁簡指標、額度標頭只給後端的實驗看（lab.js 經 deps.inspect 取），不放進回應
  const { rawSimplified, credits, ...pub } = out;
  if (typeof deps.inspect === 'function') deps.inspect({ rawSimplified, credits: credits || null, sec });
  return json({ ...pub, audioSec: out.audioSec || sec });
}
