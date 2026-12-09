// 段落檔辨識（真的切段）：後端從 R2 的原檔「無損切出」一小段真的聲音檔，交給語音辨識，
// 不再把整個原檔交給通用模型、靠提示詞說「只聽幾分到幾分」。
//   OpenAI gpt-transcribe：專用語音模型，可帶提示詞與關鍵詞（職事詞彙），依錄音長度計費，只算這一段。
//   Gemini（內嵌音訊）：把這一小段直接放進請求裏（不經 Files API），提示詞沿用前台給的聽寫範本。
//   1.31.0：ElevenLabs Scribe v3（主力，每小時約 0.2 美元，交通會議也能分辨發言者）→ Cloudflare Workers AI Whisper（備援，每小時約 0.03 美元）。
//   Gemini 音訊（每小時約 8 美元）改成管理者「明確開啟」才用（設定 geminiAudio，預設關）；OpenAI 語音只在管理者選 segMode=openai 時用。
// 每個工作只用一家；換另一家、或退回舊的整檔路線，由流程（pipeline.js）決定。
import { probeAudio, sliceAudio } from '../../js/audio-slice.js';
import { estimateTokens, bodyChars } from '../../js/gemini-tier.js';
import { fillTemplate } from './orig-pipeline.js';
import { geminiMime } from './orig-audio.js';
import { scribeTranscribe, scribeKeyterms, scribeOutput, splitWords, speakerNamer, RECOVERY_TERMS, SCRIBE_MODEL, SCRIBE_WHOLE_TIMEOUT_MS } from './scribe-stt.js';
import { cfWhisperTranscribe, cfPrompt, CF_WHISPER_MODEL, CF_NO_SPEAKER } from './cf-whisper.js';

export const SEG_SEC = 300;                 // 每段 5 分鐘（Gemini Tier 1 會再縮成 3.5 分鐘，備援才送得出去）
export const SEG_OVERLAP = 2;               // 每段多帶前 2 秒：接縫不漏字，重複的字由 dedupeHead 去掉
export const OPENAI_SEG_MODEL = 'gpt-transcribe';
export const KEYWORDS_MAX = 150;
export const SEG_STAGGER_MS = 2000;         // 各段錯開 2 秒送出（3 小時 36 段約多等 1 分鐘，換來不會一次撞上每分鐘上限）
const GEMINI = 'https://generativelanguage.googleapis.com';
const OPENAI = 'https://api.openai.com/v1';
const INLINE_MAX = 14 * 1024 * 1024;        // Gemini 內嵌請求上限 20MB（base64 會變大三分之一）
const STALL_MS = 16 * 60 * 1000;
const now = () => Date.now();

/** R2 上的檔案 → 切段模組要的來源（範圍讀取，不下載整個檔） */
export function r2Source(env, key, size) {
  return { size, read: async (offset, length) => {
    const len = Math.min(length, size - offset);
    if (!(len > 0)) return new Uint8Array(0);
    const obj = await env.FILES.get(key, { range: { offset, length: len } });
    return obj ? new Uint8Array(await obj.arrayBuffer()) : new Uint8Array(0);
  } };
}
/** 關鍵詞：一行一個、不能有 < > 與換行（OpenAI 的規定）；去重、太長的不要 */
export function cleanKeywords(list, max = KEYWORDS_MAX) {
  const out = [], seen = new Set();
  for (const raw of list || []) {
    const w = String(raw == null ? '' : raw).trim();
    if (!w || w.length > 40 || /[<>\r\n]/.test(w) || seen.has(w)) continue;
    seen.add(w); out.push(w);
    if (out.length >= max) break;
  }
  return out;
}
export const segPrompt = (type, name) => (`繁體中文（臺灣用字）。${type === 'meeting' ? '召會同工、長老的交通會議' : '主恢復召會聚會的信息'}逐字稿，逐字記錄，不要摘要。`
  + (name ? `聚會名稱：${String(name).slice(0, 60)}。` : '')).slice(0, 300);
export function b64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const geminiAudioMime = mime => (mime === 'audio/mpeg' ? 'audio/mp3' : mime);
const E = (msg, o = {}) => Object.assign(new Error(msg), o);

/**
 * OpenAI 語音辨識（gpt-transcribe）：multipart，欄位 model／file／prompt／keywords[]／languages[]。
 * 關鍵詞數量的上限文件沒寫：被 400 拒絕而且看起來是提示詞或關鍵詞太長時，減半再試，最後不帶關鍵詞。
 */
export async function openaiTranscribe(key, { bytes, mime, ext, model = OPENAI_SEG_MODEL, prompt = '', keywords = [], languages = ['zh-tw'] }) {
  let kw = cleanKeywords(keywords, 400);
  const t0 = now();
  for (let round = 0; round < 5; round++) {
    const fd = new FormData();
    fd.append('model', model);
    if (prompt) fd.append('prompt', prompt);
    for (const w of kw) fd.append('keywords[]', w);
    for (const l of languages || []) fd.append('languages[]', l);
    fd.append('file', new Blob([bytes], { type: mime }), 'segment.' + ext);
    let r;
    try { r = await fetch(OPENAI + '/audio/transcriptions', { method: 'POST', headers: { Authorization: 'Bearer ' + key }, body: fd }); }
    catch (e) { throw E('連不上 OpenAI：' + (e && e.message || e), { retry: true }); }
    const raw = await r.text();
    let d = {}; try { d = JSON.parse(raw); } catch { /* 不是 JSON */ }
    if (r.ok) return { text: String(d.text == null ? '' : d.text), languages: d.languages || [], keywordsUsed: kw.length, ms: now() - t0, usage: d.usage || null };
    const msg = String((d.error && (d.error.message || d.error.code)) || raw || ('HTTP ' + r.status)).slice(0, 300);
    if (r.status === 400 && kw.length && /keyword|prompt|too (long|many|large)|length|limit|exceed/i.test(msg) && !/file|audio|duration/i.test(msg)) { kw = kw.slice(0, kw.length > 20 ? Math.floor(kw.length / 2) : 0); continue; }
    if (r.status === 401) throw E('OpenAI 金鑰無效或已被撤銷，請管理者重新設定。', { status: 401 });
    if (r.status === 429 && /insufficient_quota|billing|exceeded your current quota/i.test(raw)) throw E('OpenAI 額度不足（請到 platform.openai.com 儲值）：' + msg.slice(0, 160), { status: 429, quota: true });
    throw E(`OpenAI ${r.status}：${msg}`, { status: r.status, retry: r.status === 429 || r.status >= 500 });
  }
  throw E('OpenAI 不接受這一段的提示詞或關鍵詞');
}

/** Gemini：這一小段聲音直接內嵌在請求裏；tpl 是前台給的聽寫範本（含 __ORIG_URI__ 等佔位字） */
export async function geminiInline(key, { bytes, mime, model, tpl, dur }) {
  if (bytes.length > INLINE_MAX) throw E('這一段太大，Gemini 內嵌音訊放不下');
  const job = fillTemplate(tpl, { uri: 'inline', mime, start: 0, dur, clip: false });
  const body = job.body || {};
  for (const c of body.contents || []) c.parts = (c.parts || []).map(p => (p.file_data || p.fileData ? { inline_data: { mime_type: geminiAudioMime(mime), data: b64(bytes) } } : p));
  const t0 = now();
  let r;
  try { r = await fetch(`${GEMINI}/v1beta/models/${encodeURIComponent(model || job.model)}:streamGenerateContent?alt=sse`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body) }); }
  catch (e) { throw E('連不上 Gemini：' + (e && e.message || e), { retry: true }); }
  if (!r.ok) {
    const raw = await r.text().catch(() => '');
    let d = {}; try { d = JSON.parse(raw); if (Array.isArray(d)) d = d[0] || {}; } catch { /* 不是 JSON */ }
    let msg = String((d.error && d.error.message) || raw).slice(0, 300);
    const info = ((d.error && d.error.details) || []).find(x => x && x.retryDelay);
    if (info && !/retry in/i.test(msg)) msg += ` (Please retry in ${Math.ceil(parseFloat(info.retryDelay))}s)`;
    throw E(`Gemini ${r.status}：${msg}`, { status: r.status, retry: r.status === 429 || r.status >= 500 });
  }
  let text = '', finish = '', usage = {}, streamErr = '';
  for (const line of (await r.text()).split('\n')) {
    if (!line.startsWith('data:')) continue;
    let d; try { d = JSON.parse(line.slice(5).trim()); } catch { continue; }
    if (d.error) { streamErr = d.error.message || JSON.stringify(d.error); continue; }
    const c = d.candidates && d.candidates[0];
    if (c) { text += (c.content && c.content.parts || []).filter(p => !p.thought && p.text).map(p => p.text).join(''); if (c.finishReason) finish = c.finishReason; }
    if (d.usageMetadata) usage = d.usageMetadata;
  }
  if (streamErr) throw E('Gemini：' + streamErr.slice(0, 300), { retry: true });
  if (!finish) throw E('Gemini 串流提早結束（沒有收到結束訊號，內容可能不完整）', { retry: true });
  if (finish !== 'STOP' && finish !== 'MAX_TOKENS') throw E('模型停止：' + finish);
  return { text, finish, usage, ms: now() - t0 };
}

export const altEngine = e => (e === 'openai' ? 'gemini' : 'openai');   // 舊的兩家互為備援（segMode=openai／gemini）；新的順序見 segChain

/* ---------- 1.31.0：引擎順序 ---------- */
export const SEG_ENGINES = ['scribe', 'cfwhisper', 'openai', 'gemini'];
// 整檔 Scribe（切不了的格式）：檔案上限。串流送出、不放進記憶體；ElevenLabs 單檔上限遠大於此
export const SCRIBE_WHOLE_MAX = 1024 * 1024 * 1024;
/** Gemini 聽音訊（很貴）：管理者在後台明確打開才用 */
export const geminiAudioOn = conf => !!(conf && conf.geminiAudio === true);
/** 實際的切段模式：segMode=off 原本是「整個原檔交給 Gemini」，Gemini 音訊沒開時改用 Scribe */
export function effectiveSegMode(conf) {
  const m = String((conf && conf.segMode) || 'off');
  return m === 'off' && !geminiAudioOn(conf) ? 'scribe' : m;
}
/**
 * 這一段可以依序試哪幾家（sg＝spec.orig.seg 或 spec.live）：
 *   scribe      → Scribe、Cloudflare Whisper（交通會議也一樣，Scribe 能分辨發言者）；Gemini 音訊有開才再加 Gemini
 *   openai／gemini（舊模式）→ 聚會信息兩家互為備援、交通會議只用 Gemini；但 Gemini 音訊沒開就跳過 Gemini（交通會議改用 Scribe 的順序）
 *   forced（使用者在畫面上自己選的）→ 只用那一家
 */
export function segChain(sg, type, conf = {}) {
  if (!sg || !sg.engine) return [];
  if (sg.forced) return [sg.engine];
  const gem = geminiAudioOn(conf);
  let list;
  if (sg.engine === 'scribe' || sg.engine === 'cfwhisper') list = ['scribe', 'cfwhisper', 'gemini'];
  else if (type === 'meeting') list = gem ? ['gemini'] : ['scribe', 'cfwhisper'];
  else list = [sg.engine, altEngine(sg.engine)];
  return list.filter(p => p !== 'gemini' || gem);
}
/** 這一家現在能不能用：Scribe 要 Worker secret（經 getKey('elevenlabs')）、Cloudflare Whisper 要 env.AI，其他看 D1 裏的金鑰 */
export async function engineReady(env, deps, prov) {
  if (prov === 'cfwhisper') return !!(env && env.AI && typeof env.AI.run === 'function');
  return !!(await deps.getKey(env, prov === 'scribe' ? 'elevenlabs' : prov).catch(() => ''));
}
/** 測試用：env.STT_FORCE_FAIL=scribe（或 cfwhisper、逗號分隔）強制那一家失敗，看備援。只認 env（正式環境不設） */
export const forcedFail = (env, prov) => String((env && env.STT_FORCE_FAIL) || '').split(/[\s,]+/).includes(prov);
const MODEL_OF = { scribe: SCRIBE_MODEL, cfwhisper: CF_WHISPER_MODEL };
/** Scribe 的 keyterms：個人詞彙（前台給的 glossary）＋管理者共用詞彙＋內建主恢復詞彙 */
export const segKeyterms = (spec, conf = {}) => scribeKeyterms([(spec.cfg && spec.cfg.glossary) || [], String(conf.sharedVocab || ''), RECOVERY_TERMS]);
/** scribe／cfwhisper 的工作內容（真的切段、邊錄邊傳、整檔共用）；其他家回 null */
export function sttJobSpec(spec, base, provider, conf = {}) {
  if (provider === 'scribe') return { kind: 'seg', model: SCRIBE_MODEL, body: { ...base, meeting: spec.type === 'meeting' ? 1 : 0, keyterms: segKeyterms(spec, conf) } };
  if (provider === 'cfwhisper') return { kind: 'seg', model: CF_WHISPER_MODEL, body: { ...base, meeting: spec.type === 'meeting' ? 1 : 0, prompt: cfPrompt(spec.type, cleanKeywords([...((spec.cfg && spec.cfg.glossary) || []), ...RECOVERY_TERMS])) } };
  return null;
}
/** 切不了的格式（WebM、分段式 MP4、影片…）：整個檔送 Scribe，回來再依各段時間分開（一個工作包辦這幾段） */
export function wholeJobSpec(spec, chunks, conf = {}) {
  const ranges = chunks.map(c => ({ i: c.i, start: Number(c.start) || 0, dur: Number(c.dur) || 0 }));
  return sttJobSpec(spec, { fileId: spec.orig.fileId, wholeFile: 1, ranges, start: 0, dur: ranges.reduce((m, r) => Math.max(m, r.start + r.dur), 0), provider: 'scribe' }, 'scribe', conf);
}
/** 這一段要切的時間範圍：往前多帶 overlap 秒 */
export function segRange(ch) {
  const ov = Math.max(0, Math.min(Number(ch.overlap) || 0, Number(ch.start) || 0));
  return { start: Math.max(0, (Number(ch.start) || 0) - ov), dur: (Number(ch.dur) || 0) + ov };
}
/** 交給 createJob 的內容：這一段用哪一家辨識 */
export function segJobSpec(spec, ch, provider, conf = {}) {
  const { start, dur } = segRange(ch);
  const base = { fileId: spec.orig.fileId, start, dur, provider };
  const stt = sttJobSpec(spec, base, provider, conf);
  if (stt) return stt;
  if (provider === 'gemini') {
    return { kind: 'seg', model: String(spec.orig.llm.model), body: { ...base, tpl: spec.orig.llm },
      est: estimateTokens({ audioSec: dur, chars: bodyChars(spec.orig.llm.body) }) };
  }
  return { kind: 'seg', model: String(conf.segOpenaiModel || OPENAI_SEG_MODEL),
    body: { ...base, prompt: segPrompt(spec.type, spec.name), keywords: cleanKeywords((spec.cfg && spec.cfg.glossary) || []), languages: ['zh-tw'] } };
}

/** 從 R2 切出這一段（回傳切段結果；切不了就丟錯，訊息以「切段失敗」開頭） */
export async function cutSegment(env, fileId, start, dur) {
  const file = await env.DB.prepare('SELECT * FROM meeting_files WHERE id = ?').bind(String(fileId)).first();
  if (!file || !env.FILES) throw E('切段失敗：雲端原檔不見了（可能已被刪除）');
  const src = r2Source(env, file.r2_key, Number(file.size) || 0);
  const info = await probeAudio(src);
  if (!info.sliceable) throw E('切段失敗：' + info.why);
  try { return { ...(await sliceAudio(src, info, start, dur)), total: info.duration, kind: info.kind, name: file.name }; }
  catch (e) { throw E('切段失敗：' + (e && e.message || e), { retry: /讀取不完整/.test(String(e && e.message)) }); }
}

const EXT_OF = { 'audio/mp4': 'm4a', 'video/mp4': 'mp4', 'audio/webm': 'webm', 'video/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/aac': 'aac' };
/** 邊錄邊傳的小段：本身就是完整的小檔，整個讀出來（不必切） */
export async function wholeSegment(env, b) {
  if (!env.FILES) throw E('切段失敗：後端還沒有設定檔案儲存空間');
  const obj = await env.FILES.get(String(b.key || ''));
  if (!obj) throw E('切段失敗：這一小段錄音不在雲端了（可能已被清除）');
  const bytes = new Uint8Array(await obj.arrayBuffer());
  const mime = String(b.mime || 'audio/mp4').toLowerCase().split(';')[0];
  return { bytes, mime, ext: EXT_OF[mime] || 'm4a', start: 0, dur: Number(b.dur) || 0 };
}

/**
 * 整個 R2 物件（obj＝FILES.get 的結果）串流送 Scribe、照正式流程記帳，再把 words 依 ranges（[{ i, start, dur }]）分到各段。
 * 回 { out, total, parts: [{ i, text, segments?, rawSimplified }] }（text 已轉繁體）；Scribe 失敗就丟錯。runWholeScribe 與 lab.js 共用。
 */
export async function wholeScribe(env, obj, { key, size = 0, mime, ext, ranges = [], keyterms = [], meeting = false, dur = 0 }, { record, user, ref }) {
  const src = obj.body ? { stream: obj.body, size: Number(obj.size) || size } : { bytes: new Uint8Array(await obj.arrayBuffer()) };
  const out = await scribeTranscribe(key, { ...src, mime, ext, keyterms: keyterms || [], languageCode: 'zh', diarize: true, meeting: !!meeting, timeoutMs: SCRIBE_WHOLE_TIMEOUT_MS, raw: true });
  const total = Math.max(Number(dur) || 0, out.audioSec || 0);
  try { await record(env, user, { ref, provider: 'elevenlabs', model: SCRIBE_MODEL, kind: 'seg', inTok: Math.round(total), outTok: 0, extra: size }); } catch { /* 記帳失敗不影響結果 */ }
  const by = splitWords(out.words, ranges), name = speakerNamer();
  const parts = ranges.map(r => ({ i: r.i, ...scribeOutput({}, { meeting: !!meeting, words: by.get(r.i) || [], name }) }));
  return { out, total, parts };
}

/**
 * 1.31.0：整檔 Scribe（切不了的格式，Gemini 音訊又沒開）：整個原檔串流送 Scribe，拿 words 的時間戳依各段的 start／dur 分到各段。
 * 結果 parts: [{ i, text }]；發言者代號整個檔共用（同一人在各段都是同一個 spk_n）。Cloudflare Whisper 一次只收 25MB，不能當這條的備援。
 */
async function runWholeScribe(env, j, b, key, { record, fail, attempts }) {
  const file = await env.DB.prepare('SELECT * FROM meeting_files WHERE id = ?').bind(String(b.fileId)).first();
  if (!file || !env.FILES) return fail('切段失敗：雲端原檔不見了（可能已被刪除）', false);
  const size = Number(file.size) || 0;
  if (size > SCRIBE_WHOLE_MAX) return fail(`這個錄音檔太大（${Math.round(size / 1048576)}MB），請先分成兩個檔`, false);
  const obj = await env.FILES.get(file.r2_key);
  if (!obj) return fail('切段失敗：雲端原檔不見了（可能已被刪除）', false);
  const mime = String(file.mime || 'audio/mp4').toLowerCase().split(';')[0];
  const ext = EXT_OF[mime] || String(file.name || '').split('.').pop().slice(0, 5) || 'm4a';
  let w;
  try { w = await wholeScribe(env, obj, { key, size, mime, ext, ranges: Array.isArray(b.ranges) ? b.ranges : [], keyterms: b.keyterms, meeting: b.meeting, dur: b.dur }, { record, user: { id: j.user_id }, ref: 'seg:' + j.id + ':' + attempts }); }
  catch (e) { return fail(String(e && e.message || e), !!(e && e.retry)); }
  const { out, total } = w;
  const parts = w.parts.map(p => ({ i: p.i, text: p.text }));
  if (!parts.some(p => String(p.text || '').trim())) return fail('這一段沒有辨識出文字', false);
  const result = { provider: 'scribe', model: SCRIBE_MODEL, wholeFile: 1, parts, dur: total, bytes: size, ms: out.ms, keyterms: out.keytermsUsed, ...(out.credits ? { credits: out.credits } : {}) };
  await env.DB.prepare("UPDATE jobs SET status = 'done', result = ?, finish = 'STOP', error = NULL, finished_at = ?, updated_at = ? WHERE id = ?").bind(JSON.stringify(result), now(), now(), j.id).run();
  return {};
}

/** 執行一個段落檔工作（在 Durable Object 的 alarm 裏）。h：jobs.js 的 gate／failJob（避免互相匯入） */
export async function runSegJob(env, j, deps, h) {
  const { getKey, record, getConfig, monthCost } = deps;
  const t = now();
  if (j.status === 'running' && j.started_at && t - j.started_at < STALL_MS) return {};   // 另一次執行還在跑
  const attempts = j.attempts + 1;
  const fail = (msg, retry) => h.failJob(env, j, { msg, retry, attempts });
  if (j.status === 'queued' && j.wait_until && j.wait_until > t + 1500) return { retryIn: j.wait_until - t };
  let b; try { b = JSON.parse(j.body); } catch { return fail('段落工作的內容壞了', false); }
  const c = await getConfig(env);
  if (c.cap > 0 && await monthCost(env) >= c.cap) return fail('本月的總額度已用完，請聯絡管理者。', false);
  const prov = SEG_ENGINES.includes(b.provider) ? b.provider : 'openai';
  const PROV_ZH = { gemini: 'Gemini', openai: 'OpenAI', scribe: 'ElevenLabs', cfwhisper: 'Cloudflare Workers AI' };
  // 金鑰：Scribe 從 Worker secret（getKey('elevenlabs')）；Cloudflare Whisper 不用金鑰，要 env.AI
  const key = prov === 'cfwhisper' ? '' : await getKey(env, prov === 'scribe' ? 'elevenlabs' : prov);
  if (prov === 'cfwhisper' ? !(await engineReady(env, deps, prov)) : !key) return fail(prov === 'cfwhisper' ? '後端還沒有設定 Cloudflare Workers AI（wrangler.toml 的 [ai] binding）。' : `管理者還沒有設定 ${PROV_ZH[prov]} 金鑰。`, false);
  if (prov === 'gemini') { const w = await h.gate(env, j, deps); if (w > 0) return { retryIn: w }; }   // 限速只對 Gemini
  await env.DB.prepare("UPDATE jobs SET status = 'running', attempts = ?, started_at = ?, updated_at = ?, error = NULL WHERE id = ?").bind(attempts, now(), now(), j.id).run();
  if (forcedFail(env, prov)) return fail(`${PROV_ZH[prov]} 測試：STT_FORCE_FAIL 強制失敗`, false);
  if (b.wholeFile) return runWholeScribe(env, j, b, key, { record, fail, attempts });
  let piece;
  try { piece = b.whole ? await wholeSegment(env, b) : await cutSegment(env, b.fileId, Number(b.start) || 0, Number(b.dur) || 0); }
  catch (e) { return fail(String(e && e.message || e), !!(e && e.retry)); }
  try {
    let out;
    const ref = 'seg:' + j.id + ':' + attempts;
    if (prov === 'scribe') {
      out = await scribeTranscribe(key, { bytes: piece.bytes, mime: piece.mime, ext: piece.ext, keyterms: b.keyterms || [], languageCode: 'zh', diarize: true, meeting: !!b.meeting });
      // Scribe 依錄音長度計費：in_tokens 記「秒數」（價格表是每百萬秒；帶 keyterms 多收的 20% 不另計）
      try { await record(env, { id: j.user_id }, { ref, provider: 'elevenlabs', model: SCRIBE_MODEL, kind: 'seg', inTok: Math.round(piece.dur), outTok: 0, extra: piece.bytes.length }); } catch { /* 記帳失敗不影響結果 */ }
    } else if (prov === 'cfwhisper') {
      out = await cfWhisperTranscribe(env, { bytes: piece.bytes, prompt: b.prompt || '', meeting: !!b.meeting });
      try { await record(env, { id: j.user_id }, { ref, provider: 'cloudflare', model: CF_WHISPER_MODEL, kind: 'seg', inTok: Math.round(piece.dur), outTok: 0, extra: piece.bytes.length }); } catch { /* 同上 */ }
    } else if (prov === 'openai') {
      out = await openaiTranscribe(key, { bytes: piece.bytes, mime: piece.mime, ext: piece.ext, model: j.model, prompt: b.prompt, keywords: b.keywords, languages: b.languages });
      // gpt-transcribe 依錄音長度計費：in_tokens 記「秒數」，價格表用「每百萬秒」換算（見 index.js 的 prices）
      try { await record(env, { id: j.user_id }, { ref: 'seg:' + j.id + ':' + attempts, provider: 'openai', model: j.model, kind: 'seg', inTok: Math.round(piece.dur), outTok: 0, extra: piece.bytes.length }); } catch { /* 記帳失敗不影響結果 */ }
    } else {
      out = await geminiInline(key, { bytes: piece.bytes, mime: b.whole ? geminiMime(piece.mime) : piece.mime, model: j.model, tpl: b.tpl, dur: piece.dur });
      const u = out.usage || {};
      try { await record(env, { id: j.user_id }, { ref: 'seg:' + j.id + ':' + attempts, provider: 'gemini', model: j.model, kind: 'seg', inTok: u.promptTokenCount || 0, outTok: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) }); } catch { /* 同上 */ }
    }
    if (!String(out.text || '').trim()) return fail('這一段沒有辨識出文字', false);
    const result = { text: out.text, provider: prov, model: MODEL_OF[prov] || j.model, start: piece.start, dur: piece.dur, bytes: piece.bytes.length, ms: out.ms, ...(out.keywordsUsed != null ? { keywords: out.keywordsUsed } : {}),
      ...(out.keytermsUsed != null ? { keyterms: out.keytermsUsed } : {}), ...(out.segments ? { segments: out.segments } : {}), ...(out.flag ? { flag: out.flag } : {}), ...(out.credits ? { credits: out.credits } : {}) };
    await env.DB.prepare("UPDATE jobs SET status = 'done', result = ?, finish = 'STOP', error = NULL, finished_at = ?, updated_at = ? WHERE id = ?").bind(JSON.stringify(result), now(), now(), j.id).run();
    return {};
  } catch (e) { return fail(String(e && e.message || e), !!(e && e.retry)); }
}
