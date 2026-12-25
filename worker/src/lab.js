// 第 0.5 階段的兩個小實驗（只有管理者能用）：用真的金鑰、雲端上真的錄音，切一小段出來各聽一次。
//   A. gpt-transcribe 帶職事關鍵詞有沒有比較準？同一段聲音：帶關鍵詞／不帶關鍵詞／Gemini 內嵌音訊，各聽一次。
//   B. m4a 改以影片型別（video/mp4）交給 Gemini，能不能用 video_metadata 剪輯？看輸入 token 是不是只算剪出來的那一分鐘。
// 結果存在 D1 的 lab_runs：result 含逐字稿文字（只有管理後台看得到）；summary 只有數字，不含任何內容。
// 兩種開始方式：管理後台按鈕（POST /admin/lab），或在 D1 的 settings 放一列 k='lab:queue'（每 10 分鐘的排程會撿起來跑，給部署的人用）。
//   C.（1.31.0，spec.mode='stt'）新引擎驗證：同一段聲音只跑 s1＝ElevenLabs Scribe、s2＝Cloudflare Whisper，絕不呼叫 Gemini／OpenAI。
//      spec.sec 切幾秒（預設 40，10～60）；spec.forceFail='scribe' 讓 s1 直接當成失敗，用 segChain 同一套判斷記下換成哪一家（result.fallback）。
//      1.32.0：spec.r2Key（lab-test/ 開頭）不挑檔，直接用 R2 的測試物件；spec.via 只跑 s1：
//        'endpoint' 組成和瀏覽器一樣的請求，直接呼叫 POST /stt/transcribe 的處理函式（forceFail＝STT_FORCE_FAIL=scribe，看 Cloudflare 備援）；
//        'whole' 整個物件送 Scribe（和 runSegJob 整檔路線同一個 wholeScribe），再依 spec.ranges（預設 0–15、15–30 秒）分段。
// 1.15.1：內建職事詞由後端自己帶（不必靠這個檔以前做過的流程），排程自動跑時「帶關鍵詞」也真的有詞；
//         摘要多了每一次的總字數與語言，看數字就分得出「沒有聲音」和「有人講話但不是中文」。
import '../../js/opencc-global.js';
import { normalizeChinese, MINISTRY_TERMS } from '../../js/text.js';
import { CORPUS_TERMS, STAT_TERMS } from '../../js/vocab.js';
import { filterAsrGlossary } from '../../js/transcript-guard.js';
import { P } from '../../js/prompts.js';
import { buildBody } from '../../js/stages-core.js';
import { probeAudio, sliceAudio } from '../../js/audio-slice.js';
import { getSetting, setSetting } from './secrets.js';
import { kick } from './jobs.js';
import { ensurePipelines } from './pipeline.js';
import { r2Source, cleanKeywords, segPrompt, openaiTranscribe, geminiInline, OPENAI_SEG_MODEL, sttJobSpec, segChain, engineReady, forcedFail, wholeScribe, SCRIBE_WHOLE_MAX } from './seg-audio.js';
import { scribeTranscribe, SCRIBE_MODEL } from './scribe-stt.js';
import { cfWhisperTranscribe, CF_WHISPER_MODEL, s2tChanged } from './cf-whisper.js';
import { handleSttTranscribe, STT_MAX_BYTES } from './stt-proxy.js';

const GEMINI = 'https://generativelanguage.googleapis.com';
const WINDOW_SEC = 300, MIN_SEC = 20;
const GLOSSARY_MAX = 400, KEYWORDS_SENT = 150;   // 詞彙表最多幾個；gpt-transcribe 一次帶幾個關鍵詞
/** B 實驗要剪的範圍：夠長就聽第 2 分鐘；短的錄音取四分之一到二分之一處 */
export const clipRange = dur => (dur >= 150 ? [60, 120] : [Math.floor(dur * 0.25), Math.max(Math.floor(dur * 0.25) + 1, Math.floor(dur * 0.5))]);
const STEPS = ['pick', 'a1', 'a2', 'a3', 'b'];
const STT_STEPS = ['pick', 's1', 's2'];
const VIA_STEPS = ['pick', 's1'];   // via=endpoint／whole：只跑 s1
/** stt 模式切幾秒：預設 40，最少 10、最多 60 */
export const sttSec = v => { const n = Math.round(Number(v)); return n > 0 ? Math.max(10, Math.min(60, n)) : 40; };
const now = () => Date.now();
const bad = msg => Object.assign(new Error(msg), { status: 400 });

/* ---------- 1.32.0：stt 模式的測試物件（spec.r2Key）與走哪條路（spec.via） ---------- */
export const LAB_R2_PREFIX = 'lab-test/';
const LAB_EXT_MIME = { webm: 'audio/webm', ogg: 'audio/ogg', m4a: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav' };
export const LAB_VIA = ['endpoint', 'whole'];
/** whole 模式預設的兩個假段落（0–15 秒、15–30 秒） */
export const LAB_RANGES = [{ i: 0, start: 0, dur: 15 }, { i: 1, start: 15, dur: 15 }];
/** r2Key：一定要在 lab-test/ 底下、副檔名 webm／ogg／m4a／mp3／wav（mime 依副檔名）；不合格丟錯（status 400） */
export function labR2Key(v) {
  const key = typeof v === 'string' ? v : '';
  if (!key.startsWith(LAB_R2_PREFIX) || key.length <= LAB_R2_PREFIX.length) throw bad(`r2Key 必須是 ${LAB_R2_PREFIX} 開頭的測試物件`);
  if (key.length > 300) throw bad('r2Key 太長');
  const m = /\.([A-Za-z0-9]+)$/.exec(key), ext = m ? m[1].toLowerCase() : '';
  if (!LAB_EXT_MIME[ext]) throw bad('r2Key 的副檔名只能是 ' + Object.keys(LAB_EXT_MIME).join('／'));
  return { key, ext, mime: LAB_EXT_MIME[ext] };
}
/** spec.ranges：[{ start, dur }] 或 [[start, end]]，最多 20 段；不合格或沒給回 null（用預設） */
export function labRanges(v) {
  if (!Array.isArray(v)) return null;
  const out = [];
  for (const r of v.slice(0, 20)) {
    const [start, dur] = Array.isArray(r) ? [Number(r[0]), Number(r[1]) - Number(r[0])] : [Number(r && r.start), Number(r && r.dur)];
    if (start >= 0 && dur > 0 && Number.isFinite(start + dur)) out.push({ i: out.length, start, dur });
  }
  return out.length ? out : null;
}
/** stt 模式另外留的欄位：r2Key、via、meeting、ranges（沒給就不留，舊的 spec 不變） */
function sttExtra(spec) {
  const o = {};
  if (spec.r2Key != null && spec.r2Key !== '') o.r2Key = labR2Key(spec.r2Key).key;
  if (spec.via != null && spec.via !== '') {
    if (!LAB_VIA.includes(spec.via)) throw bad('via 只能是 endpoint 或 whole');
    if (spec.via === 'whole' && !o.r2Key) throw bad(`via=whole 要指定 r2Key（${LAB_R2_PREFIX} 底下的測試物件），不會把整個聚會錄音送出去`);
    o.via = spec.via;
  }
  if (spec.meeting === true || /^(1|true|meeting)$/i.test(String(spec.meeting == null ? '' : spec.meeting))) o.meeting = 1;
  const ranges = o.via === 'whole' && labRanges(spec.ranges);
  if (ranges) o.ranges = ranges;
  return o;
}
const rid = (n = 12) => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
const round = (n, k = 3) => Math.round(n * 10 ** k) / 10 ** k;

const ensured = new WeakSet();
export async function ensureLab(env) {
  if (ensured.has(env.DB)) return;
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS lab_runs (
    id TEXT PRIMARY KEY, status TEXT NOT NULL DEFAULT 'queued', spec TEXT NOT NULL DEFAULT '{}', result TEXT NOT NULL DEFAULT '{}',
    summary TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`).run();
  ensured.add(env.DB);
}

/* ---------- 比較用的數字（不需要人工逐字對照也能先看個大概） ---------- */
const han = s => (String(s || '').match(/[一-鿿]/g) || []).join('');
function bigrams(s) { const m = new Map(); for (let i = 0; i + 1 < s.length; i++) { const k = s.slice(i, i + 2); m.set(k, (m.get(k) || 0) + 1); } return m; }
/** a 的「相鄰兩個字」有多少比例也出現在 b（0～1）；只看中文字，不管標點 */
export function containment(a, b) {
  const A = bigrams(han(a)), B = bigrams(han(b)); let hit = 0, all = 0;
  for (const [k, n] of A) { all += n; hit += Math.min(n, B.get(k) || 0); }
  return all ? round(hit / all) : 0;
}
/** 文字裏出現了幾種、共幾次詞彙表裏的詞 */
export function glossaryHits(text, words) {
  let kinds = 0, n = 0;
  for (const w of words || []) { if (!w || w.length < 2) continue; const c = String(text || '').split(w).length - 1; if (c) { kinds++; n += c; } }
  return { kinds, n };
}
const tidy = t => normalizeChinese(String(t || ''), { wording: false }).trim();
/**
 * 一份文字有多少字、主要是什麼語言（只數字元的種類，不看內容，所以可以放進摘要）。
 * total：中文字一個算一個、英文等拉丁字母的詞與數字一個詞算一個、其他文字（日文假名、韓文…）一個字元算一個；標點與空白不算。
 * lang：none 沒有文字｜zh 中文為主｜latin 英文等拉丁字母為主｜other 其他文字為主｜mixed 夾雜（都不到七成）
 */
export function textStats(text) {
  const t = String(text || ''), zh = han(t).length, rest = t.replace(/[一-鿿]/g, ' ');
  const words = rest.match(/[A-Za-z0-9']+/g) || [];
  const latin = words.filter(w => /[A-Za-z]/.test(w)).length;
  const other = (rest.replace(/[A-Za-z0-9']+/g, ' ').match(/\p{L}/gu) || []).length;
  const letters = zh + latin + other;
  const lang = !letters ? 'none' : zh >= letters * 0.7 ? 'zh' : latin >= letters * 0.7 ? 'latin' : other >= letters * 0.7 ? 'other' : 'mixed';
  return { total: zh + words.length + other, lang };
}
const splitWords = s => String(s || '').split(/[\n,，、;；]+/).map(x => x.trim()).filter(Boolean);
/**
 * 這次實驗用的詞彙表，順序和前台送出流程時一樣：管理者共用詞彙 → 這個檔上次做逐字稿時帶的（個人、綱要裏的詞）→ 內建職事詞 → 語料庫常用詞。
 * 後兩種是後端自己帶的：排程自動跑、或這個檔從來沒做過逐字稿時，前兩種都是空的，以前就變成「帶關鍵詞」其實帶了 0 個。
 * from：實際送給 gpt-transcribe 的那幾個（前 KEYWORDS_SENT 個）各是哪裏來的，只有數量。
 */
export function labGlossary(sharedVocab, refGlossary) {
  const shared = cleanKeywords(filterAsrGlossary(splitWords(sharedVocab)), GLOSSARY_MAX);
  const ref = cleanKeywords(filterAsrGlossary(refGlossary || []), GLOSSARY_MAX);
  const words = cleanKeywords(filterAsrGlossary([...shared, ...ref, ...MINISTRY_TERMS, ...CORPUS_TERMS, ...STAT_TERMS]), GLOSSARY_MAX);
  const S = new Set(shared), R = new Set(ref), from = { shared: 0, pipeline: 0, builtIn: 0 };
  for (const w of words.slice(0, KEYWORDS_SENT)) from[S.has(w) ? 'shared' : R.has(w) ? 'pipeline' : 'builtIn']++;
  return { words, from };
}
/** OpenAI 回報聽到的語言（只留短短的語言代碼，不會夾帶內容） */
const langCodes = list => (Array.isArray(list) ? list : []).map(x => String(x == null ? '' : x)).filter(x => /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(x)).slice(0, 5);

/* ---------- 選檔：指定的，或管理者自己最近一個切得動、夠長的錄音 ---------- */
async function refPipeline(env, fileId) {
  await ensurePipelines(env);
  const { results } = await env.DB.prepare("SELECT id, spec FROM pipelines WHERE json_extract(spec, '$.orig.fileId') = ? ORDER BY created_at DESC LIMIT 5").bind(fileId).all();
  for (const pl of results || []) {
    let spec; try { spec = JSON.parse(pl.spec); } catch { continue; }
    const { results: rows } = await env.DB.prepare('SELECT i, data FROM pipeline_chunks WHERE pid = ? ORDER BY i').bind(pl.id).all();
    const chunks = [];
    for (const r of rows || []) {
      let d = {}; try { d = JSON.parse(r.data || '{}'); } catch { /* 略過 */ }
      const text = d.correct || d.clean || d.raw || '';
      const ch = (spec.chunks || []).find(x => x.i === r.i);
      if (ch && text) chunks.push({ start: ch.start, dur: ch.dur, text: typeof text === 'string' ? text : String(text.text || '') });
    }
    if (chunks.length) return { id: pl.id, spec, chunks };
  }
  return null;
}
export async function candidates(env) {
  const { results } = await env.DB.prepare(`SELECT f.id, f.meeting_id, f.name, f.mime, f.size, f.r2_key, f.created_at, m.title, m.owner_id
    FROM meeting_files f JOIN meetings m ON m.id = f.meeting_id JOIN users u ON u.id = m.owner_id
    WHERE f.kind = 'audio' AND u.role = 'admin' ORDER BY f.created_at DESC LIMIT 12`).all();
  return results || [];
}
async function pick(env, spec, win = WINDOW_SEC) {
  const list = await candidates(env);
  const wanted = spec.fileId ? list.filter(f => f.id === spec.fileId) : list;
  if (!wanted.length) throw new Error(spec.fileId ? '找不到這個錄音（只能用管理者自己聚會裏的錄音）' : '管理者的聚會裏還沒有雲端錄音：請先用管理者帳號上傳一段錄音');
  const why = [], minSec = Math.min(MIN_SEC, win);
  for (const f of wanted) {
    const info = await probeAudio(r2Source(env, f.r2_key, Number(f.size) || 0));
    if (!info.sliceable) { why.push(`${f.name}：${info.why}`); continue; }
    if (info.duration < minSec) { why.push(`${f.name}：只有 ${Math.round(info.duration)} 秒`); continue; }
    const ref = await refPipeline(env, f.id);
    const dur = Math.min(win, info.duration);
    // 起點：指定的；否則挑已有逐字稿的中段（好對照）；都沒有就從三分之一處
    let start = Number(spec.start);
    if (!(start >= 0)) {
      const mid = ref && ref.chunks.length ? ref.chunks[Math.floor(ref.chunks.length / 2)] : null;
      start = mid ? mid.start : Math.floor(info.duration / 3);
    }
    start = Math.max(0, Math.min(start, info.duration - dur));
    return { file: f, info, ref, start, dur };
  }
  throw new Error('沒有能直接切段的錄音（' + why.slice(0, 3).join('；') + '）');
}
async function r2Bytes(env, key) {
  const obj = await env.FILES.get(key);
  if (!obj) throw new Error('R2 裏沒有這個測試物件了');
  return new Uint8Array(await obj.arrayBuffer());
}
/** spec.r2Key：不挑檔，直接用 R2 的測試物件（整個物件就是這一段）；記帳算在第一位管理者 */
async function pickR2(env, spec, via) {
  const r = labR2Key(spec.r2Key);
  if (!env.FILES) throw new Error('後端還沒有設定檔案儲存空間（FILES）');
  const head = typeof env.FILES.head === 'function' ? await env.FILES.head(r.key) : await env.FILES.get(r.key, { range: { offset: 0, length: 1 } });
  if (!head) throw new Error('R2 裏沒有這個測試物件：' + r.key);
  const size = Number(head.size) || 0, max = via === 'whole' ? SCRIBE_WHOLE_MAX : STT_MAX_BYTES;
  if (!size) throw new Error('這個測試物件是空的');
  if (size > max) throw new Error(`這個測試物件太大（${Math.round(size / 1048576)}MB）`);
  const admin = await env.DB.prepare("SELECT id FROM users WHERE role = 'admin' AND status = 'approved' ORDER BY created_at LIMIT 1").first();
  if (!admin) throw new Error('還沒有管理者帳號（記帳要算在管理者名下）');
  // 長度：讀得出檔頭（m4a、mp3、wav）就用；WebM、Ogg 讀不出來記 0（計費秒數由辨識結果決定）
  const info = await probeAudio(r2Source(env, r.key, size));
  const duration = Number.isFinite(info.duration) && info.duration > 0 ? info.duration : 0;
  return { file: { id: '', name: r.key.slice(LAB_R2_PREFIX.length), title: '', r2_key: r.key, size, mime: r.mime, ext: r.ext, owner_id: admin.id },
    info: { ...info, kind: info.sliceable ? info.kind : r.ext, duration }, ref: null, start: 0, dur: duration, r2: true };
}

/* ---------- B：把這一小段以 video/mp4 交給 Gemini Files，再用 video_metadata 只聽其中一分鐘 ---------- */
async function geminiGenerate(key, model, body) {
  const r = await fetch(`${GEMINI}/v1beta/models/${encodeURIComponent(model)}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body) });
  const raw = await r.text(); let d = {}; try { d = JSON.parse(raw); } catch { /* 不是 JSON */ }
  if (!r.ok) return { ok: false, status: r.status, error: String((d.error && d.error.message) || raw).slice(0, 300) };
  const c = (d.candidates || [])[0] || {};
  const u = d.usageMetadata || {};
  return { ok: true, status: 200, text: ((c.content && c.content.parts) || []).filter(p => !p.thought && p.text).map(p => p.text).join(''), finish: c.finishReason || '',
    promptTokens: u.promptTokenCount || 0, outTokens: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0), details: u.promptTokensDetails || null };
}
async function videoClipTest(key, model, piece, type) {
  const H = { 'x-goog-api-key': key };
  const out = { uploadedAs: 'video/mp4', clip: clipRange(piece.dur) };
  const s = await fetch(`${GEMINI}/upload/v1beta/files`, { method: 'POST',
    headers: { ...H, 'X-Goog-Upload-Protocol': 'resumable', 'X-Goog-Upload-Command': 'start', 'X-Goog-Upload-Header-Content-Length': String(piece.bytes.length), 'X-Goog-Upload-Header-Content-Type': 'video/mp4', 'content-type': 'application/json' },
    body: JSON.stringify({ file: { display_name: 'lab-clip-test.mp4' } }) });
  const url = s.ok && s.headers.get('x-goog-upload-url');
  if (!url) return { ...out, ok: false, stage: 'upload-start', status: s.status, error: (await s.text().catch(() => '')).slice(0, 300) };
  const up = await fetch(url, { method: 'POST', headers: { 'X-Goog-Upload-Command': 'upload, finalize', 'X-Goog-Upload-Offset': '0', 'content-length': String(piece.bytes.length) }, body: piece.bytes });
  const meta = (await up.json().catch(() => ({}))).file;
  if (!up.ok || !meta || !meta.name) return { ...out, ok: false, stage: 'upload', status: up.status };
  let f = meta;
  try {
    for (let k = 0; k < 24 && f.state && f.state !== 'ACTIVE' && f.state !== 'FAILED'; k++) { await new Promise(r => setTimeout(r, 2500)); f = await (await fetch(`${GEMINI}/v1beta/${meta.name}`, { headers: H })).json(); }
    out.state = f.state || ''; out.reportedMime = f.mimeType || '';
    if (f.state !== 'ACTIVE') return { ...out, ok: false, stage: 'processing', error: 'Gemini 沒有把這個檔處理成可用的影片（狀態 ' + (f.state || '不明') + '）' };
    const part = extra => ({ file_data: { mime_type: 'video/mp4', file_uri: f.uri }, ...extra });
    const cfg = { temperature: 0.1, maxOutputTokens: 4096 };
    const fmt = n => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
    // 有剪輯：只聽其中一分鐘
    out.clipped = await geminiGenerate(key, model, { contents: [{ parts: [part({ video_metadata: { start_offset: out.clip[0] + 's', end_offset: out.clip[1] + 's' } }), { text: P.llmTranscribe(fmt(out.clip[0]), fmt(out.clip[1]), type, '') }] }], generationConfig: cfg });
    // 對照：同一個檔不剪輯，只問一句話，看整段要算多少輸入 token
    out.full = await geminiGenerate(key, model, { contents: [{ parts: [part({}), { text: '這段錄音大約有幾分鐘？只回答數字。' }] }], generationConfig: { temperature: 0, maxOutputTokens: 64 } });
    out.ok = !!(out.clipped.ok && out.full.ok);
    // 剪輯有效＝被接受，而且輸入 token 明顯少於整段（剪的範圍只有整段的五分之一到四分之一，應該不到一半）
    out.clipWorks = !!(out.clipped.ok && out.full.ok && out.full.promptTokens > 0 && out.clipped.promptTokens < out.full.promptTokens * 0.5);
    return out;
  } finally { try { await fetch(`${GEMINI}/v1beta/${meta.name}`, { method: 'DELETE', headers: H }); } catch { /* 48 小時後會自動過期 */ } }
}

/* ---------- 一步一步做（Durable Object 的 alarm；每步做完就存，斷了可以接著做） ---------- */
function summarize(res) {
  const p = res.pick || {}, A = k => { const x = res[k]; if (!x) return null; return x.ok ? { ok: true, ms: x.ms, chars: x.chars, ...(x.total != null ? { totalChars: x.total, lang: x.lang } : {}), ...(x.languages && x.languages.length ? { apiLanguages: langCodes(x.languages) } : {}), glossary: x.glossary, simToExisting: x.simToRef, ...(x.keywordsUsed != null ? { keywordsUsed: x.keywordsUsed } : {}), ...(x.promptTokens ? { promptTokens: x.promptTokens } : {}) } : { ok: false, error: x.error }; };
  const b = res.b || null;
  const strip = x => (x ? { ok: x.ok, status: x.status, ...(x.ok ? { promptTokens: x.promptTokens, chars: (x.text || '').length } : { error: x.error }) } : null);
  return {
    file: p.ok ? { kind: p.kind, minutes: round(p.total / 60, 1), sizeMB: round(p.size / 1048576, 1), startSec: p.start, durSec: round(p.dur, 1), pieceMB: round(p.bytes / 1048576, 2), hasExistingTranscript: !!p.hasRef, keywords: p.keywords, ...(p.keywordsFrom ? { keywordsFrom: p.keywordsFrom } : {}) } : { ok: false, error: p.error },
    A: { withKeywords: A('a1'), noKeywords: A('a2'), geminiInline: A('a3'), ...(res.a1 && res.a2 && res.a1.ok && res.a2.ok ? { withVsWithout: res.a1.simToA2 } : {}) },
    B: b ? (b.skipped ? { skipped: b.skipped } : { ok: !!b.ok, stage: b.stage, state: b.state, reportedMime: b.reportedMime, clipWorks: !!b.clipWorks, clipped: strip(b.clipped), full: strip(b.full), ...(b.error ? { error: b.error } : {}), ...(b.clipInA1 != null ? { clipTextFoundInA: b.clipInA1 } : {}) }) : null,
  };
}
/* ---------- C：新引擎（stt 模式）的數字 ---------- */
/** 一次辨識的文字與字數：text 只留前 400 字；simplified＝簡轉繁會改到的字數（0 就是沒有簡體字） */
function sttStats(text) {
  const t = String(text || ''), zh = han(t).length, simplified = s2tChanged(t);
  return { text: t.slice(0, 400), chars: t.replace(/\s+/g, '').length, han: zh, simplified, simplifiedRatio: zh ? round(simplified / zh) : 0 };
}
function summarizeStt(res) {
  const p = res.pick || {};
  const S = k => { const x = res[k]; if (!x) return null; const o = { ok: !!x.ok, ...(x.forced ? { forced: true } : {}), ...(x.provider ? { provider: x.provider } : {}), ...(x.status ? { status: x.status } : {}) };
    return x.ok ? { ...o, ms: x.ms, chars: x.chars, han: x.han, simplified: x.simplified, simplifiedRatio: x.simplifiedRatio, keytermsUsed: x.keytermsUsed, ...(x.rawSimplified != null ? { rawSimplified: x.rawSimplified } : {}),
      ...(x.flag ? { flagged: 1 } : {}), ...(x.parts ? { parts: x.parts.map(q => ({ han: q.han, simplified: q.simplified, rawSimplified: q.rawSimplified })) } : {}) } : o; };
  return {
    mode: 'stt', ...(p.via ? { via: p.via } : {}),
    file: p.ok ? { kind: p.kind, minutes: round(p.total / 60, 1), startSec: p.start, durSec: round(p.dur, 1), pieceMB: round(p.bytes / 1048576, 2), keyterms: p.keyterms, ...(p.r2Key ? { r2: 1 } : {}) } : { ok: false },
    s1: S('s1'), s2: S('s2'), ...(res.fallback !== undefined ? { fellBack: res.fallback === 'cfwhisper' ? 1 : 0 } : {}),
  };
}

export async function runLab(env, id, deps) {
  await ensureLab(env);
  const run = await env.DB.prepare('SELECT * FROM lab_runs WHERE id = ?').bind(id).first();
  if (!run || run.status === 'done' || run.status === 'error') return {};
  const spec = JSON.parse(run.spec || '{}'), res = JSON.parse(run.result || '{}');
  const stt = spec.mode === 'stt', via = stt && LAB_VIA.includes(spec.via) ? spec.via : '';
  const steps = !stt ? STEPS : via ? VIA_STEPS : STT_STEPS, win = stt ? sttSec(spec.sec) : WINDOW_SEC;
  const save = (status = 'running') => env.DB.prepare('UPDATE lab_runs SET status = ?, result = ?, summary = ?, updated_at = ? WHERE id = ?').bind(status, JSON.stringify(res), JSON.stringify(stt ? summarizeStt(res) : summarize(res)), now(), id).run();
  const step = steps.find(s => !res[s]);
  if (!step) { await save('done'); return {}; }
  const c = await deps.getConfig(env);
  let P0;
  // 第一步選好之後，後面每一步都用同一個檔、同一個起點（中途有人上傳新錄音也不會換）
  try { P0 = stt && spec.r2Key ? await pickR2(env, spec, via) : await pick(env, res.pick && res.pick.ok ? { fileId: res.pick.fileId, start: res.pick.reqStart } : spec, win); }
  catch (e) { res.pick = { ok: false, error: String(e && e.message || e) }; await save('error'); return {}; }
  const { file, info, ref, start, dur } = P0;
  const type = spec.meeting || (ref && ref.spec.type === 'meeting') ? 'meeting' : 'message';
  const { words: glossary, from: keywordsFrom } = labGlossary(c.sharedVocab, ref && ref.spec.cfg && ref.spec.cfg.glossary);
  const refText = ref ? ref.chunks.filter(x => x.start < start + dur && start < x.start + x.dur).map(x => x.text).join('\n') : '';
  const rec = (provider, model, inTok, outTok) => deps.record(env, { id: file.owner_id }, { ref: `lab:${id}:${step}:${rid(3)}`, provider, model, kind: 'lab', inTok, outTok }).catch(() => {});
  // stt 模式：keyterms／提示詞和正式流程一樣由 sttJobSpec 組（個人詞彙＝這個檔上次流程帶的）
  const sttBody = prov => sttJobSpec({ type, cfg: { glossary: (ref && ref.spec.cfg && ref.spec.cfg.glossary) || [] } }, {}, prov, c).body;
  try {
    // r2Key：整個測試物件就是這一段（whole 模式另外串流送出，這裏不讀）
    const piece = !P0.r2 ? await sliceAudio(r2Source(env, file.r2_key, Number(file.size) || 0), info, start, dur)
      : { bytes: via === 'whole' ? null : await r2Bytes(env, file.r2_key), mime: file.mime, ext: file.ext, start: 0, dur };
    const pieceBytes = piece.bytes ? piece.bytes.length : Number(file.size) || 0;
    if (step === 'pick') {
      res.pick = { ok: true, fileId: file.id, name: file.name, title: file.title, kind: info.kind, total: info.duration, size: Number(file.size) || 0, reqStart: start, start: round(piece.start, 2), dur: round(piece.dur, 2), bytes: pieceBytes, ext: piece.ext,
        hasRef: !!refText, refText, type, ...(stt ? { sec: win, keyterms: sttBody('scribe').keyterms.length } : { keywords: Math.min(glossary.length, KEYWORDS_SENT), keywordsFrom }),
        ...(P0.r2 ? { r2Key: file.r2_key, mime: file.mime } : {}), ...(via ? { via } : {}) };
    } else if (step === 's1' && via === 'endpoint') {
      // 和瀏覽器一樣的 multipart，直接交給 POST /stt/transcribe 的處理函式（記帳也是它記，kind=transcribe）
      const fd = new FormData();
      fd.append('file', new Blob([piece.bytes], { type: piece.mime }), 'lab.' + piece.ext);
      fd.append('name', 'lab.' + piece.ext);
      fd.append('meeting', type === 'meeting' ? '1' : '0');
      if (piece.dur > 0) fd.append('sec', String(Math.round(piece.dur)));   // 讀不出長度（WebM、Ogg）就不說，由辨識結果決定計費秒數
      fd.append('terms', JSON.stringify((ref && ref.spec.cfg && ref.spec.cfg.glossary) || []));
      // forceFail：和 Worker 設 STT_FORCE_FAIL=scribe 同樣效果（Scribe 當成失敗，走端點自己的 Cloudflare 備援）
      const forced = spec.forceFail === 'scribe';
      const ep = forced ? Object.create(env, { STT_FORCE_FAIL: { value: [env.STT_FORCE_FAIL, 'scribe'].filter(Boolean).join(',') } }) : env;
      let seen = {};
      const r = await handleSttTranscribe(ep, new Request('https://lab.invalid/stt/transcribe', { method: 'POST', body: fd }), { id: file.owner_id },
        { getKey: deps.getKey, getConfig: deps.getConfig, record: deps.record, inspect: o => { seen = o; } });
      const d = await r.json().catch(() => ({}));
      const base = { engine: 'endpoint', via, ...(forced ? { forced: true } : {}) };
      if (!r.ok) res.s1 = { ...base, ok: false, status: r.status, error: String((d.error && d.error.message) || 'HTTP ' + r.status).slice(0, 300), retry: !!(d.error && d.error.retry) };
      else {
        res.s1 = { ...base, ok: true, provider: d.provider, model: d.model, ...(d.flag ? { flag: d.flag } : {}), ...sttStats(d.text), rawSimplified: seen.rawSimplified, credits: seen.credits || null,
          ms: d.ms, audioSec: d.audioSec, billedSec: seen.sec, keytermsUsed: d.keyterms || 0 };
        if (d.provider === 'cfwhisper') res.fallback = 'cfwhisper';
      }
    } else if (step === 's1' && via === 'whole') {
      // 整檔路線（runSegJob 同一個 wholeScribe）：整個物件串流送 Scribe，依時間分到各段；forceFail 就直接回失敗，不送
      if (spec.forceFail === 'scribe' || forcedFail(env, 'scribe')) res.s1 = { engine: 'scribe', via, ok: false, forced: true, error: 'Scribe 測試：強制失敗（forceFail）', keytermsUsed: 0 };
      else {
        const key = await deps.getKey(env, 'elevenlabs');
        const obj = key && await env.FILES.get(file.r2_key);
        if (!key) res.s1 = { engine: 'scribe', via, ok: false, error: '還沒有設定 ElevenLabs 金鑰（Worker secret ELEVENLABS_API_KEY）' };
        else if (!obj) res.s1 = { engine: 'scribe', via, ok: false, error: 'R2 裏沒有這個測試物件了' };
        else {
          const ranges = spec.ranges || LAB_RANGES, b = sttBody('scribe');
          const w = await wholeScribe(env, obj, { key, size: Number(file.size) || 0, mime: file.mime, ext: file.ext, ranges, keyterms: b.keyterms, meeting: !!b.meeting, dur: piece.dur },
            { record: deps.record, user: { id: file.owner_id }, ref: `lab:${id}:s1:${rid(3)}` });
          const parts = w.parts.map(p => { const r = ranges.find(x => x.i === p.i) || {}, st = sttStats(p.text);
            return { i: p.i, start: r.start, dur: r.dur, text: st.text.slice(0, 200), chars: st.chars, han: st.han, simplified: st.simplified, rawSimplified: p.rawSimplified }; });
          const sum = k => parts.reduce((n, p) => n + (p[k] || 0), 0), all = sttStats(w.parts.map(p => p.text).join('\n'));
          res.s1 = { engine: 'scribe', via, ok: true, provider: 'scribe', model: SCRIBE_MODEL, ms: w.out.ms, audioSec: round(w.total, 2), keytermsUsed: w.out.keytermsUsed, credits: w.out.credits || null,
            chars: all.chars, han: all.han, simplified: sum('simplified'), simplifiedRatio: all.simplifiedRatio, rawSimplified: sum('rawSimplified'), parts };
        }
      }
    } else if (step === 's1') {
      // 只呼叫 ElevenLabs；forceFail='scribe'（或 env.STT_FORCE_FAIL）就不送，直接當成失敗
      const b = sttBody('scribe');
      if (spec.forceFail === 'scribe' || forcedFail(env, 'scribe')) res.s1 = { engine: 'scribe', ok: false, forced: true, error: 'Scribe 測試：強制失敗（forceFail）', keytermsUsed: 0 };
      else {
        const key = await deps.getKey(env, 'elevenlabs');   // ＝ Worker secret ELEVENLABS_API_KEY
        if (!key) res.s1 = { engine: 'scribe', ok: false, error: '還沒有設定 ElevenLabs 金鑰（Worker secret ELEVENLABS_API_KEY）' };
        else {
          const o = await scribeTranscribe(key, { bytes: piece.bytes, mime: piece.mime, ext: piece.ext, keyterms: b.keyterms, languageCode: 'zh', diarize: true, meeting: !!b.meeting });
          await rec('elevenlabs', SCRIBE_MODEL, Math.round(piece.dur || o.audioSec || 0), 0);
          res.s1 = { engine: 'scribe', model: SCRIBE_MODEL, ok: true, ...sttStats(o.text), rawSimplified: o.rawSimplified, ms: o.ms, credits: o.credits || null, keytermsUsed: o.keytermsUsed };
        }
      }
    } else if (step === 's2') {
      // Scribe 失敗：用正式流程同一套判斷（segChain 的順序、試過的跳過、沒準備好的跳過）記下會換成哪一家；不論結果，這一步只跑 Cloudflare Whisper
      if (res.s1 && !res.s1.ok) {
        res.fallback = null;
        for (const prov of segChain({ engine: 'scribe' }, type, c)) if (prov !== 'scribe' && await engineReady(env, deps, prov)) { res.fallback = prov; break; }
      }
      const b = sttBody('cfwhisper');
      const o = await cfWhisperTranscribe(env, { bytes: piece.bytes, prompt: b.prompt, meeting: !!b.meeting });
      await rec('cloudflare', CF_WHISPER_MODEL, Math.round(piece.dur || o.audioSec || 0), 0);
      res.s2 = { engine: 'cfwhisper', model: CF_WHISPER_MODEL, ok: true, ...sttStats(o.text), rawSimplified: o.rawSimplified, ms: o.ms, credits: null, keytermsUsed: 0, promptChars: b.prompt.length };
    } else if (step === 'a1' || step === 'a2') {
      const key = await deps.getKey(env, 'openai');
      if (!key) res[step] = { ok: false, error: '還沒有設定 OpenAI 金鑰' };
      else {
        const model = c.segOpenaiModel || OPENAI_SEG_MODEL;
        const o = await openaiTranscribe(key, { bytes: piece.bytes, mime: piece.mime, ext: piece.ext, model, prompt: segPrompt(type, ''), keywords: step === 'a1' ? glossary.slice(0, KEYWORDS_SENT) : [], languages: ['zh-tw'] });
        await rec('openai', model, Math.round(piece.dur), 0);
        const text = tidy(o.text);
        res[step] = { ok: true, model, ms: o.ms, text, chars: han(text).length, ...textStats(text), glossary: glossaryHits(text, glossary), keywordsUsed: o.keywordsUsed, languages: o.languages, simToRef: refText ? containment(text, refText) : null };
        if (step === 'a2' && res.a1 && res.a1.ok) res.a1.simToA2 = containment(res.a1.text, text);
      }
    } else if (step === 'a3') {
      const key = await deps.getKey(env, 'gemini');
      if (!key) res.a3 = { ok: false, error: '還沒有設定 Gemini 金鑰' };
      else {
        const tpl = (ref && ref.spec.orig && ref.spec.orig.llm) || { kind: 'generate', model: c.models.analyze,
          body: buildBody([{ file: { uri: '__ORIG_URI__', mime: '__ORIG_MIME__' } }, { text: P.llmTranscribe('__FROM__', '__TO__', type, glossary.slice(0, 300).join('、')) }], { temperature: 0.1, thinking: 'low', maxTokens: 8192 }) };
        const o = await geminiInline(key, { bytes: piece.bytes, mime: piece.mime, model: tpl.model, tpl, dur: piece.dur });
        const u = o.usage || {};
        await rec('gemini', tpl.model, u.promptTokenCount || 0, (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0));
        const text = tidy(o.text);
        res.a3 = { ok: true, model: tpl.model, ms: o.ms, text, chars: han(text).length, ...textStats(text), glossary: glossaryHits(text, glossary), promptTokens: u.promptTokenCount || 0, simToRef: refText ? containment(text, refText) : null };
      }
    } else if (step === 'b') {
      const key = await deps.getKey(env, 'gemini');
      if (!key) res.b = { ok: false, error: '還沒有設定 Gemini 金鑰' };
      else if (info.kind !== 'mp4') res.b = { ok: false, skipped: `這個錄音是 ${info.kind}，不是 m4a／mp4，這個實驗不適用` };
      else {
        const model = c.models.analyze;
        res.b = await videoClipTest(key, model, piece, type);
        for (const k of ['clipped', 'full']) if (res.b[k] && res.b[k].ok) await rec('gemini', model, res.b[k].promptTokens, res.b[k].outTokens);
        if (res.b.clipped && res.b.clipped.ok) { res.b.clipped.text = tidy(res.b.clipped.text); if (res.a1 && res.a1.ok) res.b.clipInA1 = containment(res.b.clipped.text, res.a1.text); }
      }
    }
  } catch (e) {
    // 可以重試的錯（限速、伺服器忙）最多再試 2 次；其他就記下來往下做
    const tries = (res._tries = res._tries || {}); tries[step] = (tries[step] || 0) + 1;
    if (e && e.retry && tries[step] <= 2) { await save(); return { retryIn: 20000 }; }
    res[step] = { ...({ s1: { engine: via === 'endpoint' ? 'endpoint' : 'scribe', ...(via ? { via } : {}) }, s2: { engine: 'cfwhisper' } })[step], ok: false, error: String(e && e.message || e).slice(0, 300) };
    if (step === 'pick') { await save('error'); return {}; }
  }
  const done = steps.every(s => res[s]);
  await save(done ? 'done' : 'running');
  return done ? {} : { retryIn: 300 };
}

/* ---------- 路由與排程 ---------- */
export async function startLab(env, spec = {}) {
  await ensureLab(env);
  // r2Key／via 不合格就拒絕（丟錯，status 400）；這兩個只給 stt 模式用
  if (spec.mode !== 'stt' && ((spec.r2Key != null && spec.r2Key !== '') || (spec.via != null && spec.via !== ''))) throw bad('r2Key／via 只能用在 mode=stt');
  const extra = spec.mode === 'stt' ? sttExtra(spec) : {};
  const busy = await env.DB.prepare("SELECT id FROM lab_runs WHERE status IN ('queued', 'running') AND updated_at > ?").bind(now() - 20 * 60e3).first();
  if (busy) return busy.id;
  const id = 'x' + rid(12), t = now();
  const clean = { ...(spec.fileId && /^[0-9a-f]{8,64}$/i.test(String(spec.fileId)) ? { fileId: String(spec.fileId) } : {}), ...(Number(spec.start) >= 0 && spec.start !== '' && spec.start != null ? { start: Number(spec.start) } : {}),
    ...(spec.mode === 'stt' ? { mode: 'stt', sec: sttSec(spec.sec), ...(spec.forceFail === 'scribe' ? { forceFail: 'scribe' } : {}), ...extra } : {}) };
  await env.DB.prepare('INSERT INTO lab_runs (id, status, spec, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').bind(id, 'queued', JSON.stringify(clean), t, t).run();
  await kick(env, id);
  return id;
}
const viewRun = (r, full) => ({ id: r.id, status: r.status, createdAt: r.created_at, updatedAt: r.updated_at, summary: r.summary ? JSON.parse(r.summary) : null, ...(full ? { result: JSON.parse(r.result || '{}') } : {}) });
/** /admin/lab：GET 看最近的結果與可選的錄音；POST 開始一次 */
export async function handleAdminLab(env, req, body) {
  await ensureLab(env);
  if (req.method === 'POST') {
    const id = await startLab(env, body || {});
    return { id };
  }
  const { results } = await env.DB.prepare('SELECT * FROM lab_runs ORDER BY created_at DESC LIMIT 3').all();
  // 還在跑但太久沒動（Durable Object 沒被叫醒）就再叫一次
  for (const r of results || []) if ((r.status === 'queued' || r.status === 'running') && now() - r.updated_at > 90e3) { try { await kick(env, r.id); } catch { /* 下次再叫 */ } }
  const files = (await candidates(env)).map(f => ({ id: f.id, name: f.name, title: f.title, size: f.size, createdAt: f.created_at }));
  return { runs: (results || []).map((r, i) => viewRun(r, i === 0)), files };
}
/** 排程：settings 裏有 lab:queue 就開始一次（給沒有管理者登入的部署機器用）；卡住的再叫醒 */
export async function sweepLab(env) {
  const q = await getSetting(env, 'lab:queue');
  if (q != null) {
    await setSetting(env, 'lab:queue', null);
    let spec = {}; try { const o = JSON.parse(q); if (o && typeof o === 'object') spec = o; } catch { /* 不是 JSON 就用預設 */ }
    try { await startLab(env, spec); }
    catch (e) {
      // 被拒絕（例如 r2Key 不在 lab-test/ 底下）：留一筆 error，部署的人查 lab_runs 就看得到原因
      if (!(e && e.status === 400)) throw e;
      const id = 'x' + rid(12), t = now(), msg = String(e.message).slice(0, 200);
      await env.DB.prepare("INSERT INTO lab_runs (id, status, spec, result, summary, created_at, updated_at) VALUES (?, 'error', '{}', ?, ?, ?, ?)")
        .bind(id, JSON.stringify({ pick: { ok: false, error: msg } }), JSON.stringify({ rejected: msg }), t, t).run();
    }
    return;
  }
  await ensureLab(env);
  const { results } = await env.DB.prepare("SELECT id FROM lab_runs WHERE status IN ('queued', 'running') AND updated_at < ? AND created_at > ?").bind(now() - 3 * 60e3, now() - 2 * 3600e3).all();
  for (const r of results || []) { try { await kick(env, r.id); } catch { /* 下次再叫 */ } }
}
