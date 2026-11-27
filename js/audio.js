// 錄音處理：本機壓縮切段（ffmpeg.wasm）→ 上傳 → 逐字 → 去贅字 → 語料校正 → 分段 → 書報核對 → 翻譯
import { settings, projects, blobs } from './store.js';
import { fetchBlobWithProgress } from './ui.js';
import { uploadFile, fileAlive, generate, generateJSON, transcribe, transcribeBody, buildBody } from './gemini.js';
import { submitJob, getJob, retryJob, deleteJob, jobText } from './jobs.js';
import { P } from './prompts.js';
import { CORPUS_TERMS } from './vocab.js';
import { analyzeAudio, detectSilences, chooseCuts, dedupeHead } from './dsp.js';
import { dfnRun, dfnSupported } from './dfn.js';
import { normalizeChinese, ministryWording, getVerses, formatRefZh, formatRefEn, parseRefs, findHymn,
  splitSentences, insertedWords, MINISTRY_TERMS, t2s, fmtTime, bookFromAny } from './text.js';

export const STAGES = [
  { id: 'raw', name: '逐字辨識', desc: '語音轉文字（原樣保留）' },
  { id: 'clean', name: '去贅字', desc: '只刪口語贅字與重複，不改原句' },
  { id: 'correct', name: '用字與語料校正', desc: '繁體、職事用字、恢復本經文、詩歌、專有名詞' },
  { id: 'para', name: '分段', desc: '只加段落，不動任何字（程式核對）' },
  { id: 'quote', name: '書報引用核對', desc: '找出宣讀的書報，換成已出版原文' },
];
export const latestStage = (p, i) => {
  for (const s of ['quote', 'para', 'correct', 'clean', 'raw']) if (p.stages[s] && p.stages[s][i] != null) return s;
  return null;
};
export const latestText = (p, i) => { const s = latestStage(p, i); return s ? p.stages[s][i] : ''; };
export function fullText(p, stage) {
  const n = p.audio ? p.audio.chunks.length : 0; const out = [];
  for (let i = 0; i < n; i++) {
    const t = stage ? (p.stages[stage] || [])[i] : latestText(p, i);
    if (t) out.push(t.trim());
  }
  return applySpeakers(p, out.join('\n\n'));
}
export function applySpeakers(p, text) {
  const map = p.speakers || {};
  return text.replace(/^@([^：:\n]{1,20})[：:]/gm, (m, k) => `@${map[k] || k}：`);
}

/* ---------- 讀取長度（不需解碼整個檔案） ---------- */
export function audioDuration(file) {
  return new Promise(res => {
    const a = document.createElement('audio'); a.preload = 'metadata';
    const url = URL.createObjectURL(file);
    let fin = false;
    const end = d => { if (fin) return; fin = true; clearTimeout(t); a.removeAttribute('src'); try { a.load(); } catch {} URL.revokeObjectURL(url); res(isFinite(d) && d > 0 ? d : 0); };
    const t = setTimeout(() => end(0), 10000);
    a.onloadedmetadata = () => {
      if (isFinite(a.duration) && a.duration > 0) return end(a.duration);
      // 網頁錄的 webm 檔頭沒寫長度（Infinity）：跳到最後面，瀏覽器就會算出真正長度
      a.ondurationchange = () => { if (isFinite(a.duration) && a.duration > 0) end(a.duration); };
      a.ontimeupdate = () => { if (isFinite(a.duration) && a.duration > 0) end(a.duration); };
      try { a.currentTime = 1e101; } catch { end(0); }
    };
    a.onerror = () => end(0);
    a.src = url;
  });
}

/* ---------- ffmpeg.wasm：轉單聲道 16kHz Opus（2 小時約 20～30MB）並切段 ---------- */
let _ff = null;
const ffLog = []; // 最後幾行 ffmpeg 訊息：轉檔失敗時顯示原因
export const ffTail = (n = 4) => ffLog.slice(-n).join(' ／ ').slice(0, 300);
/** 把各種錯誤（含 ffmpeg 檔案系統錯誤，沒有 message）變成看得懂的一句話 */
export function errText(e) {
  if (!e) return '原因不明';
  if (e.message) return e.message;
  if (e.errno != null) return `找不到轉出的檔案（代碼 ${e.errno}）${ffTail() ? '：' + ffTail() : ''}`;
  try { return typeof e === 'string' ? e : JSON.stringify(e).slice(0, 200); } catch { return String(e); }
}
export async function ffmpeg(onLog) {
  if (_ff) return _ff;
  const { FFmpeg } = await import('../vendor/ffmpeg/index.js');
  const { toBlobURL } = await import('../vendor/ffmpeg-util/index.js');
  const ff = new FFmpeg();
  ff.on('log', ({ message }) => { if (message && !/^\s*(size=|frame=)/.test(message)) { ffLog.push(message.trim()); if (ffLog.length > 30) ffLog.shift(); } });
  const base = 'https://unpkg.com/@ffmpeg/core@0.12.10/dist/esm';
  onLog && onLog('第一次使用：下載音訊處理元件（約 32MB，之後會快取）…');
  // 大的 wasm 自己下載，右下角顯示進度圈（已快取時很快，不會出現）
  const wasm = await fetchBlobWithProgress('下載音訊處理元件（第一次使用，之後會快取）', async () => {
    const r = await fetch(`${base}/ffmpeg-core.wasm`); if (!r.ok) throw new Error('下載音訊處理元件失敗（HTTP ' + r.status + '）'); return r;
  }, 32232419);
  await ff.load({
    coreURL: await toBlobURL(`${base}/ffmpeg-core.js`, 'text/javascript'),
    wasmURL: URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' })),
  });
  _ff = ff; return ff;
}

/**
 * 準備音檔：壓縮＋切段，存進 IndexedDB（重新整理也能接續）
 * compress=false 時不切檔，改用「整檔＋時間區段」交給 Gemini 聽寫
 */
/** 降噪接續用：同一個檔才接續（網頁錄音每次取出 lastModified 會變，改用錄音的存放位置） */
export const dfnKey = f => [f._recKey || f.lastModified || 0, f.name, f.size].join('|');
export async function prepareAudio(p, file, { compress = true, enhance = true, onProgress = () => {} } = {}) {
  const s = settings.get();
  let duration = (await audioDuration(file)) || file._duration || 0; // 網頁錄的 webm 讀不到長度，用錄音時間
  const chunkSec = Math.max(5, s.chunkMin) * 60;
  p.stages = {}; p.corrections = []; p.quotes = []; p.translation = null; p.analysis = null;
  for (const k of p.blobKeys || []) await blobs.remove(k);
  p.blobKeys = [];
  if (compress) {
    const ff = await ffmpeg(t => onProgress(0, t));
    let phase = [0, 0.8, '本機處理中'];
    // 讀不到總長時：不顯示「/ 00:01」這種錯的總長，只顯示處理到第幾分，進度條慢慢往前
    const onP = ({ time }) => {
      if (!(time > 0)) return;
      const sec = time / 1e6;
      const v = duration ? Math.min(1, sec / duration) : 1 - Math.exp(-sec / 2400);
      onProgress(phase[0] + (phase[1] - phase[0]) * v, duration ? `${phase[2]}… ${fmtTime(sec)} / ${fmtTime(duration)}` : `${phase[2]}… 已處理到 ${fmtTime(sec)}（這個檔讀不到總長，處理完才知道）`);
    };
    ff.on('progress', onP);
    try { await ff.createDir('/in'); } catch {}
    await ff.mount('WORKERFS', { files: [file] }, '/in');
    let note = '';
    try {
      // 1. 擷取約 60 秒判斷降噪與人聲加強的強度
      let filters = [], an = null;
      if (enhance) {
        phase = [0.01, 0.03, '分析錄音品質（擷取約 60 秒）']; onProgress(0.01, '分析錄音品質（擷取約 60 秒）…');
        an = await analyzeAudio(ff, `/in/${file.name}`, duration);
        filters = an.filters; note = an.text; onProgress(0.03, an.text);
      }
      // 2. 降噪＋人聲加強＋壓成語音格式（單聲道 16kHz Opus）
      const OUT = ['-ac', '1', '-ar', '16000', '-c:a', 'libopus', '-b:a', '20k', '-application', 'voip'];
      let viaDfn = false;
      if (an && an.dfn && dfnSupported() && duration) {
        // 有背景噪音：DeepFilterNet3（品質比 RNNoise 好很多）；失敗就退回 RNNoise
        ff.off('progress', onP);
        try {
          await dfnRun(ff, `/in/${file.name}`, '/proc.ogg', { seconds: duration, pre: an.pre, post: an.post, atten: an.dfn, outArgs: OUT,
            resume: dfnKey(file),
            onLog: t => onProgress(0.03, t), onProgress: (v, t) => onProgress(0.03 + 0.77 * v, t) });
          viaDfn = true; note += '（AI 降噪：DeepFilterNet3）';
        } catch (e) { console.warn('DeepFilterNet3 失敗，改用 RNNoise', e); note += '（這台裝置跑不動新版 AI 降噪，改用 RNNoise）'; }
        ff.on('progress', onP);
      } else if (an && an.dfn) note += '（這個瀏覽器不支援新版 AI 降噪，改用 RNNoise）';
      if (!viaDfn) {
        phase = [0.03, 0.8, enhance ? '降噪與壓縮中' : '壓縮中'];
        ffLog.length = 0;
        const code = await ff.exec(['-i', `/in/${file.name}`, '-vn', ...(filters.length ? ['-af', filters.join(',')] : []), ...OUT, '-y', '/proc.ogg']);
        if (code !== 0) throw new Error(`手機轉檔失敗（代碼 ${code}）${ffTail() ? '：' + ffTail() : ''}`);
      }
    } finally { try { await ff.unmount('/in'); } catch {} }
    // 原檔讀不到長度：壓好的 Opus 檔一定讀得到，用它的長度切段（不然整段會變成一段、長度變負的）
    if (!duration) {
      try { const pd = await ff.readFile('/proc.ogg'); duration = await audioDuration(new Blob([pd.buffer], { type: 'audio/ogg' })); } catch {}
    }
    // 3. 找語句之間的停頓，切在停頓中間
    phase = [0.8, 0.95, '找語句停頓處'];
    const sil = await detectSilences(ff, '/proc.ogg');
    ff.off('progress', onP);
    const cuts = chooseCuts(sil, duration, chunkSec);
    const bounds = []; let st = 0, ov = 0;
    for (const c of cuts) { bounds.push({ start: Math.max(0, st - ov), end: c.at, overlap: ov }); st = c.at; ov = c.overlap; }
    bounds.push({ start: Math.max(0, st - ov), end: duration || 0, overlap: ov });
    const chunks = [];
    for (let i = 0; i < bounds.length; i++) {
      const b = bounds[i];
      onProgress(0.95 + 0.05 * i / bounds.length, `切段 ${i + 1}/${bounds.length}`);
      await ff.exec(['-ss', b.start.toFixed(2), ...(i < bounds.length - 1 ? ['-to', b.end.toFixed(2)] : []), '-i', '/proc.ogg', '-c', 'copy', '-y', '/seg.ogg']);
      const data = await ff.readFile('/seg.ogg'); await ff.deleteFile('/seg.ogg');
      const key = `${p.id}:seg${i}`;
      await blobs.put(key, new Blob([data.buffer], { type: 'audio/ogg' }));
      p.blobKeys.push(key);
      chunks.push({ i, start: b.start, dur: (b.end || duration) - b.start, overlap: b.overlap, blobKey: key, file: null });
    }
    // 壓縮後的整檔也留一份：公開協作分享錄音時傳這個（2 小時約 20MB），不傳幾百 MB 的原檔
    let procKey = null;
    try { const all = await ff.readFile('/proc.ogg'); procKey = `${p.id}:proc`; await blobs.put(procKey, new Blob([all.buffer], { type: 'audio/ogg' })); p.blobKeys.push(procKey); } catch { procKey = null; }
    try { await ff.deleteFile('/proc.ogg'); } catch {}
    p.audio = { name: file.name, size: file.size, duration, mode: 'chunks', chunks, note, procKey,
      cutInfo: cuts.map(c => c.overlap ? `${fmtTime(c.at)} 硬切（前後重疊 3 秒）` : `${fmtTime(c.at)} 停頓 ${c.pause.toFixed(1)} 秒處`) };
  } else {
    // 不壓縮：整檔上傳一次，之後依時間區段聽寫（僅適用 Gemini 聽寫引擎）
    const n = Math.max(1, Math.ceil((duration || chunkSec) / chunkSec));
    p.audio = { name: file.name, size: file.size, duration, mode: 'whole', whole: null,
      chunks: Array.from({ length: n }, (_, i) => ({ i, start: i * chunkSec, dur: Math.min(chunkSec, (duration || n * chunkSec) - i * chunkSec) })) };
    p._wholeFile = file; // 只在這次開啟期間有效
  }
  onProgress(1, `完成：共 ${p.audio.chunks.length} 段`);
  await projects.save(p);
  return p;
}

async function ensureUploaded(p, i, onProgress) {
  const a = p.audio;
  if (a.mode === 'whole') {
    if (a.whole && await fileAlive(a.whole.name)) return a.whole;
    if (!p._wholeFile && p.recording) { // 網頁錄音：原始錄音存在這台裝置，可以再拿出來
      const b = await blobs.get(p.recording.key);
      if (b) p._wholeFile = new File([b], p.recording.name, { type: b.type });
    }
    if (!p._wholeFile) throw new Error('原始音檔已不在記憶體中：請重新選擇同一個音檔。');
    // Gemini 對 webm 用 video/webm 比較穩
    const mime = /webm/.test(p._wholeFile.type || a.name) ? 'video/webm' : (p._wholeFile.type || undefined);
    a.whole = await uploadFile(p._wholeFile, { name: a.name, mime, onProgress: (v, note) => onProgress && onProgress(v * 0.9, note || `上傳原檔 ${Math.round(v * 100)}%`) });
    return a.whole;
  }
  const c = a.chunks[i];
  if (c.file && await fileAlive(c.file.name)) return c.file;
  const blob = await blobs.get(c.blobKey);
  if (!blob) throw new Error(`第 ${i + 1} 段音訊不見了，請重新處理音檔。`);
  c.file = await uploadFile(blob, { mime: 'audio/ogg', name: `${a.name}-${i + 1}`, onProgress: (v, note) => onProgress && onProgress(v * 0.9, note || `上傳 ${Math.round(v * 100)}%`) });
  return c.file;
}

/** Whisper 的提示：用繁體寫一句開頭＋常用詞，讓輸出偏向繁體與職事用語（只看最後約 224 tokens） */
function groqPrompt(p) {
  const words = glossaryList(p, 40).join('、');
  return ('以下是召會聚會的繁體中文逐字稿，內容提到：' + words + '。').slice(0, 300);
}

/**
 * 辨識與校正用的詞彙，依優先順序：個人自訂 → 管理者共用 → 這場綱要裏出現的詞 → 內建職事詞 → 語料庫常用詞
 * n：取前幾個（各辨識引擎能接受的數量不同）
 */
const splitWords = s => (s || '').split(/[\n,，、;；]+/).map(x => x.trim()).filter(x => x && x.length <= 30);
function glossaryList(p, n = 400) {
  const s = settings.get();
  const builtIn = [...MINISTRY_TERMS, ...CORPUS_TERMS];
  const outline = p && p.outline && p.outline.text ? p.outline.text : '';
  const inOutline = outline ? builtIn.filter(t => t.length >= 2 && outline.includes(t)) : [];
  const out = [], seen = new Set();
  for (const t of [...splitWords(s.vocabExtra), ...splitWords(s.sharedVocab), ...inOutline, ...builtIn]) {
    if (!seen.has(t)) { seen.add(t); out.push(t); if (out.length >= n) break; }
  }
  return out;
}

/* ---------- ① 逐字辨識（交給後端背景做：上傳後斷線、關掉頁面都不影響） ---------- */
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fatal = e => e && (e.status === 401 || e.status === 402 || e.status === 403 || /金鑰|額度/.test(e.message || ''));
/** 這一段要用哪種方式辨識：groq（本機直接送）、transcribe（專用語音轉文字）、llm（Gemini 聽寫） */
function rawEngine(p) {
  const s = settings.get();
  if (s.engine === 'llm' || p.audio.mode === 'whole') return 'llm';
  if (s.engine === 'groq' && p.type !== 'meeting') return 'groq';
  return 'transcribe';
}
function llmJob(p, i, file) {
  const s = settings.get(); const c = p.audio.chunks[i];
  const from = p.audio.mode === 'whole' ? fmtTime(c.start) : '00:00';
  const to = p.audio.mode === 'whole' ? fmtTime(c.start + c.dur) : fmtTime(c.dur);
  return { kind: 'generate', model: s.models.analyze,
    body: buildBody([{ file }, { text: P.llmTranscribe(from, to, p.type, glossaryList(p, 300).join('、')) }], { temperature: 0.1, thinking: 'low' }) };
}
function txJob(p, file) {
  const s = settings.get(); const meeting = p.type === 'meeting';
  return { kind: 'transcribe', model: s.models.transcribe, body: transcribeBody(file, { diarize: meeting, smart: false, vocab: meeting ? [] : glossaryList(p, 500).map(t2s) }) };
}
/** 交給後端（已交過就沿用）；p.jobs[key] 記住工作，關掉頁面回來可接續 */
async function jobFor(p, key, make) {
  p.jobs = p.jobs || {};
  if (!p.jobs[key]) {
    const { kind, model, body } = await make();
    const { id } = await submitJob({ kind, model, body, label: `${p.name}：${key}` });
    p.jobs[key] = { id, kind, at: Date.now() };
    await projects.save(p);
  }
  return p.jobs[key];
}
/** 等後端做完；網路不穩就慢慢再查（後端照樣在做） */
async function waitJob(p, key, onProgress) {
  const rec = p.jobs[key]; let wait = 4000, kicked = false;
  for (;;) {
    let j;
    try { j = await getJob(rec.id); }
    catch (e) {
      if (e.status === 404) { delete p.jobs[key]; await projects.save(p); throw Object.assign(new Error('後端找不到這段的辨識工作'), { lost: true }); }
      if (fatal(e)) throw e;
      onProgress && onProgress(0.5, `連線不穩，${Math.round(wait / 1000)} 秒後再查…（後端仍在辨識）`);
      await sleep(wait); wait = Math.min(30000, wait * 1.6); continue;
    }
    wait = 4000;
    if (j.status === 'done') { delete p.jobs[key]; await projects.save(p); deleteJob(rec.id); return j.result; }
    if (j.status === 'error') { delete p.jobs[key]; await projects.save(p); deleteJob(rec.id); throw Object.assign(new Error(j.error || '辨識失敗'), { jobFailed: true }); }
    if (j.status === 'stalled') {
      if (kicked) { delete p.jobs[key]; await projects.save(p); deleteJob(rec.id); throw Object.assign(new Error('後端辨識卡住了'), { jobFailed: true }); }
      kicked = true; await retryJob(rec.id).catch(() => {});
    }
    onProgress && onProgress(0.5, jobText(j));
    await sleep(4000);
  }
}
/** 交辦並等結果；工作不見了就重交一次 */
async function runJob(p, key, make, onProgress) {
  for (let k = 0; ; k++) {
    await jobFor(p, key, make);
    try { return await waitJob(p, key, onProgress); }
    catch (e) { if (!e.lost || k) throw e; }
  }
}

/** 先把還沒辨識的段落全部上傳、交給後端（各段在後端同時辨識）；回傳交辦了幾段 */
export async function submitAllRaw(p, { all = false, onProgress } = {}) {
  const n = p.audio.chunks.length; let sent = 0;
  const eng = rawEngine(p);
  if (eng === 'groq') return 0;
  const todo = [...Array(n).keys()].filter(i => all || !(p.stages.raw && p.stages.raw[i] != null));
  for (const [k, i] of todo.entries()) {
    const key = 'raw' + i + (eng === 'llm' ? 'L' : '');
    if (p.jobs && (p.jobs['raw' + i] || p.jobs['raw' + i + 'L'])) continue;
    onProgress && onProgress(k / todo.length, `上傳並交給後端：第 ${i + 1}/${n} 段`);
    await jobFor(p, key, async () => {
      const file = await ensureUploaded(p, i, (v, t) => onProgress && onProgress((k + v) / todo.length, `上傳並交給後端：第 ${i + 1}/${n} 段 ${t || ''}`));
      return eng === 'llm' ? llmJob(p, i, file) : txJob(p, file);
    });
    sent++;
  }
  return sent;
}

export async function stageRaw(p, i, { onProgress } = {}) {
  const s = settings.get();
  let text;
  let eng = rawEngine(p);
  p.flags = p.flags || {}; p.flags['raw' + i] = '';
  // Groq（Whisper）：直接送本機切好的段落，很快，不必交給後端
  if (eng === 'groq') {
    try {
      const blob = await blobs.get(p.audio.chunks[i].blobKey);
      if (!blob) throw new Error(`第 ${i + 1} 段音訊不見了，請重新處理音檔。`);
      const { groqTranscribe } = await import('./groq.js');
      text = await groqTranscribe(blob, { name: `${p.audio.name}-${i + 1}.ogg`, prompt: groqPrompt(p) });
      if (!text) throw new Error('Groq 沒有回傳文字');
    } catch (e) {
      if (e.quota || e.status === 401 || e.status === 403 || !s.apiKey) throw e; // 額度、金鑰問題就停下來說清楚
      eng = 'llm';
      p.flags['raw' + i] = `這一段改用 ${s.models.analyze} 聽寫（Groq 辨識失敗：${e.message.slice(0, 80)}）`;
    }
  } else if (p.type === 'meeting' && s.engine === 'groq') p.flags['raw' + i] = 'Groq 不能分辨發言者，交通會議這一段改用 Gemini 專用辨識';
  if (text == null && eng === 'transcribe') {
    const meeting = p.type === 'meeting';
    try {
      const r = JSON.parse(await runJob(p, 'raw' + i, async () => txJob(p, await ensureUploaded(p, i, onProgress)), onProgress));
      if (meeting && r.segments && r.segments.length) text = r.segments.map(sg => `@${sg.speaker}：${sg.text}`).join('\n');
      else text = r.text;
      if (!text || !text.trim()) throw new Error('專用辨識沒有回傳文字');
    } catch (e) {
      if (fatal(e)) throw e; // 金鑰、額度問題就不要繞過
      // 專用辨識失敗（模型暫時不可用、格式不支援…）：這一段自動改用 Gemini 聽寫
      eng = 'llm'; text = null;
      const why = /token count exceeds|too (long|large)|exceeds the maximum/i.test(e.message || '') ? '這一段錄音太長，超過專用辨識一次能聽的長度' : e.message.slice(0, 80);
      p.flags['raw' + i] = `這一段改用 ${s.models.analyze} 聽寫（專用辨識失敗：${why}）；改用聽寫時，太長的段落可能沒聽寫完整`;
    }
  }
  if (text == null && eng === 'llm') {
    text = await runJob(p, 'raw' + i + 'L', async () => llmJob(p, i, await ensureUploaded(p, i, onProgress)), onProgress);
  }
  text = normalizeChinese(text, { wording: false }).replace(/^@(spk_?\d+|speaker_?\d+)[：:]/gim, (m, k) => `@${k.replace(/speaker_?/i, 'spk_')}：`);
  text = text.trim();
  const c = p.audio.chunks[i];
  if (c.overlap && i > 0 && p.stages.raw && p.stages.raw[i - 1]) text = dedupeHead(p.stages.raw[i - 1], text);
  setStage(p, 'raw', i, text);
}

/**
 * 逐字稿完整度檢查：每分鐘字數（中文算字、英文算詞）。一般講道每分鐘約 150～250；
 * 太少表示可能沒聽寫完整。回傳 { bad: 切段有問題, thin: [{ i, rate }] }
 */
export function completeness(p) {
  const a = p.audio; if (!a || a.mode === 'text') return { bad: false, thin: [] };
  const bad = !(a.duration > 0) || a.chunks.some(c => !(c.dur > 0));
  const thin = [];
  for (const c of a.chunks) {
    const t = (p.stages.raw || [])[c.i]; if (t == null || !(c.dur >= 120)) continue;
    const units = (t.match(/[\u3400-\u9fff]/g) || []).length + (t.replace(/[\u3400-\u9fff]/g, ' ').match(/[A-Za-z0-9']+/g) || []).length;
    const rate = units / (c.dur / 60);
    if (rate < 60) thin.push({ i: c.i, rate: Math.round(rate) });
  }
  return { bad, thin };
}

/** 目前在後端辨識中的段落 */
export function pendingRaw(p) {
  return Object.entries(p.jobs || {}).filter(([k]) => /^raw\d+L?$/.test(k)).map(([k, v]) => ({ key: k, i: +k.match(/\d+/)[0], ...v }));
}
export { getJob as getRawJob, retryJob as retryRawJob };

/* ---------- ② 去贅字（便宜模型） ---------- */
export async function stageClean(p, i) {
  const src = p.stages.raw[i];
  const { text } = await generate([{ text: src }], { system: P.clean(p.type), model: settings.get().models.light, temperature: 0.1 });
  const added = insertedWords(src, text);
  setStage(p, 'clean', i, text.trim());
  p.flags = p.flags || {}; p.flags['clean' + i] = added.length > 8 ? `模型可能加了字：「${added.slice(0, 40)}」請檢查綠色部分` : '';
}

/* ---------- ③ 用字與語料校正（AI 只提出替換清單，程式套用） ---------- */
export async function stageCorrect(p, i) {
  const s = settings.get();
  let src = p.stages.clean ? p.stages.clean[i] : p.stages.raw[i];
  src = normalizeChinese(src, { wording: s.wording });
  // a. 偵測經文、詩歌、書報
  const { data: det } = await generateJSON([{ text: src }], { system: P.detect, model: s.models.analyze, thinking: 'low' });
  const verses = [];
  for (const v of (det.verses || []).slice(0, 40)) {
    const b = bookFromAny(v.osis); if (!b) continue;
    const ref = { osis: b.osis, ch: +v.ch || 1, from: +v.from || 1, to: +v.to || +v.from || 1 };
    const vs = await getVerses(ref); if (!vs.length) continue;
    verses.push({ ref, spoken: v.spoken || '', zh: vs.map(x => x.zh).join(''), en: vs.map(x => x.en).join(' ') });
  }
  const hymns = [];
  for (const hm of (det.hymns || []).slice(0, 6)) {
    const hy = await findHymn(hm.kind === 'ts' ? 'ts' : 'ch', hm.num); if (hy) hymns.push(hy);
  }
  let ctx = '';
  if (verses.length) ctx += '\n【恢復本經文】\n' + verses.map(v => `${formatRefZh(v.ref)}　${v.zh}`).join('\n');
  if (hymns.length) ctx += '\n【詩歌原文】\n' + hymns.map(hy => `${hy.zhTitle}\n` + hy.stanzas.map(st => st.zh.join('')).join('\n')).join('\n');
  ctx += '\n【職事常用詞】' + glossaryList(p, 500).join('、');
  // b. 取得更正清單
  const { data } = await generateJSON([{ text: src }], { system: P.correct(ctx), model: s.models.analyze, thinking: 'low' });
  const edits = (data.edits || []).filter(e => e.from && e.to != null && e.from !== e.to && src.includes(e.from))
    .map(e => ({ type: 'word', from: e.from, to: s.wording ? ministryWording(e.to).text : e.to, why: e.why || '', on: true }));
  // c. 宣讀的經文：整段換成恢復本原文，另成一段（暗紅色）
  for (const v of verses) {
    if (!v.spoken || v.spoken.length < 6 || !src.includes(v.spoken)) continue;
    edits.push({ type: 'verse', from: v.spoken, to: `\n\n~ ${v.zh}（${formatRefZh(v.ref)}）\n\n`, why: `宣讀 ${formatRefZh(v.ref)}，改用恢復本原文`, on: true, ref: v.ref });
  }
  p.corrections[i] = { base: src, edits };
  p.quotes = (p.quotes || []).filter(q => q.chunk !== i).concat((det.books || []).filter(b => b.spoken && b.spoken.length > 10)
    .map(b => ({ chunk: i, title: b.title || '', hint: b.hint || '', spoken: b.spoken, status: 'todo' })));
  applyCorrections(p, i);
}
export function applyCorrections(p, i) {
  const c = p.corrections[i]; if (!c) return;
  let t = c.base;
  // 長的先換（避免短字串先吃掉長字串的一部分）
  for (const e of [...c.edits].filter(e => e.on).sort((a, b) => b.from.length - a.from.length)) t = t.split(e.from).join(e.to);
  setStage(p, 'correct', i, t.replace(/\n{3,}/g, '\n\n').trim());
}

/* ---------- ④ 分段（模型只回答「哪幾句開新段」，文字由程式保留） ---------- */
export async function stagePara(p, i) {
  const src = p.stages.correct ? p.stages.correct[i] : (p.stages.clean || p.stages.raw)[i];
  const segs = src.split(/\n\s*\n/);
  const sents = []; const forced = new Set();
  segs.forEach(seg => {
    if (/^(~ |> |## )/.test(seg.trim())) { forced.add(sents.length); sents.push({ t: seg.trim(), block: true }); forced.add(sents.length); return; }
    forced.add(sents.length);
    const lines = p.type === 'meeting' ? seg.split('\n') : [seg.replace(/\n/g, '')];
    for (const ln of lines) {
      if (p.type === 'meeting' && /^@/.test(ln)) forced.add(sents.length);
      for (const s of splitSentences(ln)) sents.push({ t: s });
    }
  });
  const numbered = sents.map((s, k) => s.block ? `[${k + 1}]（經文或引文，略）` : `[${k + 1}] ${s.t}`).join('\n');
  const { data } = await generateJSON([{ text: numbered }], { system: P.paragraph(p.type), model: settings.get().models.light, thinking: 'low' });
  const starts = new Set([...(data.starts || []).map(n => n - 1), ...forced]);
  let out = '';
  sents.forEach((s, k) => { out += (k && starts.has(k) ? '\n\n' : '') + s.t; });
  // 核對：去掉空白後必須和原文一字不差
  const strip = x => x.replace(/\s+/g, '');
  if (strip(out) !== strip(src)) throw new Error('分段核對失敗：文字有變動，已放棄這次分段。');
  setStage(p, 'para', i, out.trim());
}

/* ---------- ⑤ 書報引用核對（上網找已出版原文；由使用者決定採用） ---------- */
export const quoteDomains = () => settings.get().quoteDomains.split(/[\s,，、]+/).map(x => x.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '')).filter(Boolean);
export const quoteEngine = () => { const s = settings.get(); return s.quoteEngine === 'auto' ? (s.anthropicKey ? 'claude' : 'gemini') : s.quoteEngine; };
export async function findQuote(q) {
  const domains = quoteDomains();
  const engine = quoteEngine();
  let text, sources;
  if (engine === 'claude') {
    const { claudeSearch } = await import('./claude.js');
    ({ text, sources } = await claudeSearch(P.findQuote(q, domains), { domains }));
  } else {
    ({ text, sources } = await generate([{ text: P.findQuote(q, domains) }], { model: settings.get().models.analyze, search: true, thinking: 'medium' }));
  }
  let d = {};
  try { d = JSON.parse(text.match(/\{[\s\S]*\}/)[0]); } catch { d = { found: false }; }
  // 來源不在指定網站：降低可信度並提醒
  const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
  const okHost = u => domains.some(dm => host(u) === dm || host(u).endsWith('.' + dm));
  if (d.url && !/vertexaisearch/.test(d.url) && !okHost(d.url)) { d.offsite = true; d.confidence = Math.min(d.confidence ?? 0.5, 0.4); }
  q.result = { ...d, engine, sources: (sources || []).filter(s => engine === 'claude' || okHost(s.uri) || domains.some(dm => (s.title || '').includes(dm))) };
  q.status = d.found && d.text ? 'found' : 'notfound';
  return q;
}
export function quoteBlock(q, text) {
  const s = settings.get();
  const [l, r] = s.quoteMark === '“”' ? ['“', '”'] : ['『', '』'];
  const title = (q.result && q.result.title) || q.title || '';
  const t = s.bookMark === '《》' && title ? `《${title.replace(/^《|》$/g, '')}》` : title;
  const where = q.result && q.result.where ? `（${q.result.where}）` : '';
  return `\n\n> ${t}${where}${l}${text}${r}\n\n`;
}
export function rebuildQuoteStage(p) {
  const n = p.audio ? p.audio.chunks.length : 0;
  p.stages.quote = [];
  for (let i = 0; i < n; i++) {
    let t = (p.stages.para || [])[i] ?? (p.stages.correct || [])[i];
    if (t == null) continue;
    for (const q of (p.quotes || []).filter(q => q.chunk === i && q.status === 'accepted')) {
      const key = findLoose(t, q.spoken);
      if (key) t = t.replace(key, quoteBlock(q, q.useText || q.result.text));
    }
    p.stages.quote[i] = t.replace(/\n{3,}/g, '\n\n').trim();
  }
}
// 分段後文字可能多了換行，這裏用「忽略空白」的方式找回原片段
function findLoose(text, frag) {
  if (text.includes(frag)) return frag;
  const pat = frag.replace(/\s+/g, '').split('').map(c => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*');
  const m = text.match(new RegExp(pat)); return m ? m[0] : null;
}

/* ---------- 翻譯（經文段落直接換成另一語言的恢復本） ---------- */
export async function translateChunk(p, i, dir) {
  const s = settings.get();
  const src = latestText(p, i);
  const gl = dir === 'zh2en'
    ? '神聖的經綸＝the divine economy；神聖的分賜＝the divine dispensing；召會＝the church；基督的身體＝the Body of Christ；那靈＝the Spirit；賜生命的靈＝the life-giving Spirit；調和的靈＝the mingled spirit；生機的救恩＝organic salvation；變化＝transformation；新耶路撒冷＝the New Jerusalem；神人＝God-man；職事＝the ministry；恢復本＝the Recovery Version；生命讀經＝Life-study'
    : 'the divine economy＝神聖的經綸；dispensing＝分賜；the church＝召會；the Body of Christ＝基督的身體；the Spirit＝那靈；the mingled spirit＝調和的靈；organic salvation＝生機的救恩；transformation＝變化；God-man＝神人；Life-study＝生命讀經';
  const { text } = await generate([{ text: src }], { system: P.translate(dir, gl), model: s.models.analyze, thinking: 'low' });
  // 經文段：用原文段的出處，換成另一語言恢復本
  const srcBlocks = src.split(/\n\s*\n/), outBlocks = text.trim().split(/\n\s*\n/);
  const srcVerses = srcBlocks.filter(b => b.startsWith('~ '));
  let vi = 0;
  for (let k = 0; k < outBlocks.length; k++) {
    if (!outBlocks[k].startsWith('~ ')) continue;
    const sv = srcVerses[vi++]; if (!sv) continue;
    const refs = parseRefs((sv.match(/（([^（）]+)）\s*$/) || [])[1] || '');
    if (!refs.length) continue;
    const parts = [];
    for (const r of refs) { const vs = await getVerses(r); parts.push(vs.map(v => dir === 'zh2en' ? v.en : v.zh).join(dir === 'zh2en' ? ' ' : '') + (dir === 'zh2en' ? ` (${formatRefEn(r)})` : `（${formatRefZh(r)}）`)); }
    outBlocks[k] = '~ ' + parts.join(dir === 'zh2en' ? ' ' : '');
  }
  let out = outBlocks.join('\n\n');
  if (dir === 'en2zh') out = normalizeChinese(out, { wording: s.wording });
  out = out.replace(/^> (.*)$/gm, (m, t) => `> ${t}${dir === 'zh2en' ? ' [published English text to be verified]' : '（已出版中文原文待核對）'}`);
  p.translation = p.translation || { dir, chunks: [] };
  p.translation.dir = dir; p.translation.chunks[i] = out;
}

/* ---------- 會議記錄 ---------- */
const WEEK = '日一二三四五六';
export function meetingInfo(p) {
  const m = p.meeting || {};
  const d = p.date ? new Date(p.date + 'T12:00:00') : null;
  const date = d && !isNaN(d) ? `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}（${WEEK[d.getDay()]}）` : '（從逐字稿判斷）';
  return { date, title: `${date.startsWith('（') ? '' : date}${m.name || p.name || '事奉交通'}記要`, time: m.time, place: m.place, chair: m.chair, recorder: m.recorder, attend: m.attend, absent: m.absent, agenda: (m.agenda || '').trim() };
}
export async function makeMinutes(p) {
  const { text } = await generate([{ text: fullText(p) }], { system: P.minutes(meetingInfo(p)), model: settings.get().models.analyze, thinking: 'medium' });
  p.minutes = normalizeChinese(text, { wording: settings.get().wording });
}

function setStage(p, st, i, text) {
  p.stages[st] = p.stages[st] || [];
  p.stages[st][i] = text;
  // 前面的階段重做時，後面的結果作廢
  const order = ['raw', 'clean', 'correct', 'para', 'quote'];
  for (const later of order.slice(order.indexOf(st) + 1)) if (p.stages[later]) p.stages[later][i] = undefined;
}

export const STAGE_FN = { raw: stageRaw, clean: stageClean, correct: stageCorrect, para: stagePara };
