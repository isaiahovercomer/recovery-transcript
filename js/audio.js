// 錄音處理：本機壓縮切段（ffmpeg.wasm）→ 上傳 → 逐字 → 去贅字 → 語料校正 → 分段 → 書報核對 → 翻譯
import { withManualNotes, manualNotesSection } from './manual-notes.js';
import { pieceInfo, MIN_AUTO_SEC } from './piece.js';
import { applySegmentSpeakers } from './speaker-map.js';
import { buildQuoteChunk, quoteChunkIntact, mergeServerQuotes } from './quote-auto.js';
import { settings, projects, blobs } from './store.js';
import { fetchBlobWithProgress } from './ui.js';
import { uploadFile, fileAlive, generate, generateJSON, transcribe, transcribeBody, buildBody, isSkipped, markSkipped, notifyQuotaSwitch, notifyNoBackup, currentTextProvider, currentTextProviderInfo, waitCountdown } from './gemini.js';
import { isQuotaError } from './ai-chain.js';
import { segSecFor, estimateTokens, bodyChars } from './gemini-tier.js';
import { pickRawEngine, isDirectEngine, isScribeEngine, DIRECT_ZH, directChain, geminiFallbackOk, geminiAudioOn, backupEngineFor, meetingFlagFor, chunkSecOf } from './raw-engine.js';
import { submitJob, getJob, retryJob, deleteJob, jobText, jobWaitSec, waitText, pipelineApi } from './jobs.js';
import { P } from './prompts.js';
import { templateFor } from './template-prompt.js';
import { CORPUS_TERMS, STAT_TERMS } from './vocab.js';
import { analyzeAudio, detectSilences, chooseCuts, chunkBounds, dedupeHead, DEFAULT_CHUNK_MIN } from './dsp.js';
import { filterAsrGlossary, detectTranscriptAnomaly, sanitizeTranscript, auditRawChunks } from './transcript-guard.js';
import { dfnRun, dfnSupported } from './dfn.js';
import { trimGlossary, glossaryLang } from './glossary-trim.js';
import { coreClean, coreCorrect, corePara, applyCorrections, setStage, finishRaw, hasStageText } from './stages-core.js';
import { normalizeChinese, ministryWording, getVerses, formatRefZh, formatRefEn, parseRefs, findHymn,
  splitSentences, insertedWords, MINISTRY_TERMS, t2s, fmtTime, bookFromAny, cleanupVerseArtifacts, loadOpenCC } from './text.js';
import { finiteDuration, isWebm, readWebmDuration } from './rec-file.js';
import { rememberOriginalAudio } from './audio-share.js';
import { api } from './auth.js';
import { readProcessOptions, processFlags } from './flow-ui.js';
import { uploadRateText, sharedOriginalOf, newCloud, cloudReady, cloudPercent, wholeChunks, geminiProgressText } from './orig-upload.js';
import { sourceMarksOf, applySourceMarks } from './collab-hydrate.js';
import { withNetResume, resumeChunkLoop, createXfer, xferMarkDone, xferSetWaiting, xferClear, isTransientNetError } from './net-resume.js';
import { loadCorpusTerms, writeTranslationUnit, splitInHalf, shouldSplitTranslate, translateModelName, translateGlossary, splitTranslateUnits, translateUnitLimit, waitTranslateGap } from './translate-units.js';
import { planTranslate, estTokens } from './ai-limits.js';
import { translateRawPiece as engineRawPiece } from './translate-engine.js';
import { plainSecondPersonYou } from './merge-source.js';
import { finishTranslationText, prepTranslateSrc } from './translate-finish.js';
import { slotBase, takeServerSlot } from './work-sig.js';
import { isRequestTooLarge, friendlyErrorMessage, friendlyWithReason, textTimeoutMs, textMaxTimeoutMs } from './friendly-error.js';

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
    if (t) out.push(applySegmentSpeakers(p, i, t).trim());
  }
  // 0.34.1：每段已經各自換好（沒有這段的對應時，applySegmentSpeakers 會退回全域對應）；不再整篇再套一次全域對應，
  // 否則某段明確清空的名字又會被換回舊名字
  return out.join('\n\n');
}
export function applySpeakers(p, text) {
  const map = p.speakers || {};
  return text.replace(/^@([^：:\n]{1,20})[：:]/gm, (m, k) => `@${map[k] || k}：`);
}

/* ---------- 讀取長度（不需解碼整個檔案） ---------- */
export async function audioDuration(file) {
  if (file && isWebm(file)) {
    try {
      const n = Math.min(file.size || 0, 1 << 18);
      const head = file.slice ? file.slice(0, n || 0) : file;
      const d = readWebmDuration(new Uint8Array(await head.arrayBuffer()));
      if (d) return d;
    } catch {}
  }
  return new Promise(res => {
    const a = document.createElement('audio'); a.preload = 'metadata';
    const url = URL.createObjectURL(file);
    let fin = false;
    const end = d => { if (fin) return; fin = true; clearTimeout(t); a.removeAttribute('src'); try { a.load(); } catch {} URL.revokeObjectURL(url); res(finiteDuration(d)); };
    const t = setTimeout(() => end(0), 10000);
    a.onloadedmetadata = () => {
      if (finiteDuration(a.duration)) return end(a.duration);
      // 網頁錄的 webm 檔頭沒寫長度（Infinity）：跳到最後面，瀏覽器就會算出真正長度
      a.ondurationchange = () => { if (finiteDuration(a.duration)) end(a.duration); };
      a.ontimeupdate = () => { if (finiteDuration(a.duration)) end(a.duration); };
      try { a.currentTime = 1e101; } catch { end(0); }
    };
    a.onerror = () => end(0);
    a.src = url;
  });
}

/** 瀏覽器讀不到長度時的備援：用 ffmpeg 讀檔頭（不轉檔、不解碼整個檔案），失敗回傳 0 */
export async function probeDurationFfmpeg(file) {
  try {
    const ff = await ffmpeg();
    try { await ff.createDir('/probe'); } catch {}
    await ff.mount('WORKERFS', { files: [file] }, '/probe');
    ffLog.length = 0;
    try { await ff.exec(['-hide_banner', '-i', `/probe/${file.name}`], 60000); } catch {}
    const m = ffLog.join('\n').match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    try { await ff.unmount('/probe'); } catch {}
    return m ? finiteDuration(+m[1] * 3600 + +m[2] * 60 + +m[3]) : 0;
  } catch { return 0; }
}

/* ---------- ffmpeg.wasm：轉單聲道 16kHz Opus（2 小時約 20～30MB）並切段 ---------- */
let _ff = null;
const ffLog = []; // 最後幾行 ffmpeg 訊息：轉檔失敗時顯示原因
export const ffTail = (n = 4) => ffLog.slice(-n).join(' ／ ').slice(0, 300);
/** 停掉正在跑的轉檔（ffmpeg.wasm 不能中途喊停，只能關掉重開；元件已在快取，重開很快） */
export function resetFfmpeg() { const f = _ff; _ff = null; if (f) try { f.terminate(); } catch { /* 已經停了 */ } }
/** 把各種錯誤（含 ffmpeg 檔案系統錯誤，沒有 message）變成看得懂的一句話 */
export function errText(e) {
  if (!e) return '原因不明';
  if (!e.message && e.errno != null) return friendlyErrorMessage('找不到轉出的檔案，請再試一次。');
  return friendlyWithReason(e);
}
const FF_BASE = 'https://unpkg.com/@ffmpeg/core@0.12.10/dist/esm';
let _ffWarm = null;
/**
 * 先把音訊處理元件（約 32MB）抓進瀏覽器快取，但不啟動它（不佔記憶體）。
 * 網頁錄音一開始就在背景抓：原本是按「結束並處理」的那一刻才開始下載，人在會場、網路不好時就卡在那裏。
 * 讀到的內容直接丟掉，快取由 Service Worker／瀏覽器負責；失敗不影響錄音，結束時照舊會再試。
 */
export function warmFfmpegCache() {
  if (_ff) return Promise.resolve(true);
  if (_ffWarm) return _ffWarm;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.resolve(false);
  const drain = async u => {
    const r = await fetch(u);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    if (r.body && typeof r.body.getReader === 'function') { const rd = r.body.getReader(); for (;;) { const { done } = await rd.read(); if (done) break; } }
    else await r.arrayBuffer();
  };
  _ffWarm = Promise.all([drain(`${FF_BASE}/ffmpeg-core.wasm`), drain(`${FF_BASE}/ffmpeg-core.js`)]).then(() => true).catch(() => { _ffWarm = null; return false; });
  return _ffWarm;
}
export async function ffmpeg(onLog) {
  if (_ff) return _ff;
  const { FFmpeg } = await import('../vendor/ffmpeg/index.js');
  const { toBlobURL } = await import('../vendor/ffmpeg-util/index.js');
  const ff = new FFmpeg();
  ff.on('log', ({ message }) => { if (message && !/^\s*(size=|frame=)/.test(message)) { ffLog.push(message.trim()); if (ffLog.length > 30) ffLog.shift(); } });
  const base = FF_BASE;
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
 * 每段幾秒：使用者設的「每段長度」，但交給 Gemini 聽的段落（原檔整檔模式、Gemini 引擎、需要分辨發言者的交通會議）
 * 依後台的 Gemini 方案縮短（Tier 1 每分鐘只有 10000 輸入 token：每段最長 3.5 分鐘）。OpenAI／Grok 直接送的段落不受影響；
 * 0.43.0：Scribe 不套 Gemini 方案，但每段最長 15 分鐘（raw-engine.js 的 chunkSecOf）。
 */
const chunkSecFor = (p, s, forGemini) => chunkSecOf(p, s, forGemini, { tierSec: segSecFor, defMin: DEFAULT_CHUNK_MIN });
/** 還沒開始辨識的原檔專案：段落比目前方案的上限長，就依上限重切（已有逐字稿或已交辦的不動） */
export function retileForTier(p) {
  const a = p.audio; if (!a || a.mode !== 'whole' || !(a.duration > 0)) return false;
  const sec = chunkSecFor(p, settings.get(), true);
  if (!a.chunks.some(c => c.dur > sec + 1)) return false;
  if ((p.stages.raw || []).some(hasStageText) || Object.keys(p.jobs || {}).length || p.pipeline) return false;
  a.chunks = wholeChunks(a.duration, sec);
  return true;
}

/**
 * 準備音檔：壓縮＋切段，存進 IndexedDB（重新整理也能接續）
 * compress=false 時不切檔，改用「整檔＋時間區段」交給 Gemini 聽寫
 */
/** 降噪接續用：同一個檔才接續（網頁錄音每次取出 lastModified 會變，改用錄音的存放位置） */
export const dfnKey = f => [f._recKey || f.lastModified || 0, f.name, f.size].join('|');
export async function prepareAudio(p, file, { compress = true, enhance = true, onProgress = () => {}, signal } = {}) {
  const keepUploadOriginal = !!(p.audio && p.audio.uploadOriginal);
  const fromFile = sourceMarksOf(file);
  const keepSource = fromFile.serverFileId ? fromFile : sourceMarksOf(p.audio);
  const s = settings.get();
  const check = () => { if (signal && signal.aborted) { const e = new Error('已取消處理'); e.name = 'AbortError'; throw e; } };
  check();
  let duration = finiteDuration(await audioDuration(file)) || finiteDuration(file._duration);
  const chunkSec = chunkSecFor(p, s, !compress);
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
        check();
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
        if (code !== 0) throw new Error(`本機轉檔失敗（代碼 ${code}）${ffTail() ? '：' + ffTail() : ''}`);
      }
    } finally { try { await ff.unmount('/in'); } catch {} }
    // 原檔讀不到長度：壓好的 Opus 檔一定讀得到，用它的長度切段（不然整段會變成一段、長度變負的）
    if (!duration) {
      try { const pd = await ff.readFile('/proc.ogg'); duration = finiteDuration(await audioDuration(new Blob([pd.buffer], { type: 'audio/ogg' }))); } catch {}
    }
    if (!duration) duration = finiteDuration(file._duration);
    if (!duration) throw new Error('讀不到錄音的實際長度，請再按一次「處理這段錄音」。');
    // 3. 找語句之間的停頓，切在停頓中間
    phase = [0.8, 0.95, '找語句停頓處'];
    const sil = await detectSilences(ff, '/proc.ogg');
    ff.off('progress', onP);
    const { cuts, bounds } = chunkBounds(duration, chunkSec, sil);
    const chunks = [];
    for (let i = 0; i < bounds.length; i++) {
      check();
      const b = bounds[i];
      onProgress(0.95 + 0.05 * i / bounds.length, `切段 ${i + 1}/${bounds.length}`);
      await ff.exec(['-ss', b.start.toFixed(2), ...(i < bounds.length - 1 ? ['-to', b.end.toFixed(2)] : []), '-i', '/proc.ogg', '-c', 'copy', '-y', '/seg.ogg']);
      const data = await ff.readFile('/seg.ogg'); await ff.deleteFile('/seg.ogg');
      const key = `${p.id}:seg${i}`;
      await blobs.put(key, new Blob([data.buffer], { type: 'audio/ogg' }));
      p.blobKeys.push(key);
      chunks.push({ i, start: b.start, dur: (b.end || duration) - b.start, overlap: b.overlap, blobKey: key, file: null });
    }
    // 壓縮後的整檔也留一份：公開協作分享錄音時預設傳這個（2 小時約 18～20MB），不傳幾百 MB 的原檔；本機原檔會先留下，上傳確認後才釋放
    let procKey = null;
    try { const all = await ff.readFile('/proc.ogg'); procKey = `${p.id}:proc`; await blobs.put(procKey, new Blob([all.buffer], { type: 'audio/ogg' })); p.blobKeys.push(procKey); } catch { procKey = null; }
    try { await ff.deleteFile('/proc.ogg'); } catch {}
    p.audio = { name: file.name, size: file.size, duration, mode: 'chunks', chunks, note, procKey,
      cutInfo: cuts.map(c => c.overlap ? `${fmtTime(c.at)} 硬切（前後重疊 3 秒）` : `${fmtTime(c.at)} 停頓 ${c.pause.toFixed(1)} 秒處`) };
    p.audio.uploadOriginal = keepUploadOriginal;
    applySourceMarks(p.audio, keepSource);
    await rememberOriginalAudio(p, file, blobs);
  } else {
    // 不壓縮：整檔上傳一次，之後依時間區段聽寫（僅適用 Gemini 聽寫引擎）
    if (!duration) throw new Error('讀不到錄音的實際長度，請再按一次「處理這段錄音」。');
    p.audio = { name: file.name, size: file.size, duration, mode: 'whole', whole: null, chunks: wholeChunks(duration, chunkSec) };
    p._wholeFile = file; // 這次開啟期間也可直接取用
    p.audio.uploadOriginal = keepUploadOriginal;
    applySourceMarks(p.audio, keepSource);
    await rememberOriginalAudio(p, file, blobs);
  }
  onProgress(1, `完成：共 ${p.audio.chunks.length} 段`);
  await projects.save(p);
  return p;
}

/**
 * 原檔直傳的錄音：原檔已在雲端（R2），由後端交給 Gemini Files（不經過這台裝置，也不用留在畫面）。
 * 這裏只負責要求並輪詢進度；Gemini 檔案 48 小時會過期，過期或快過期就請後端重新交一次。
 */
/** 把「已分享到雲端」的舊錄音改成雲端原檔：之後逐字稿由後端直接取用，不再從這台裝置上傳。有變動回傳 true。 */
export function adoptSharedOriginal(p) {
  const sh = sharedOriginalOf(p);
  if (!sh) return false;
  const a = p.audio;
  const chunkSec = chunkSecFor(p, settings.get(), true);
  const cloud = newCloud({ size: a.size || sh.size, name: a.name, type: '' }, { name: a.name });
  Object.assign(cloud, { state: 'done', meetingId: p.serverId, uploadId: sh.fileId, fileId: sh.fileId, sent: a.size || sh.size, serverSize: sh.size || a.size || 0, sha256: sh.sha256 || '' });
  a.mode = 'whole'; a.whole = null; a.cloud = cloud; a.chunks = wholeChunks(a.duration, chunkSec);
  a.cutInfo = []; a.note = a.note || ''; a.adoptedShared = true;
  return true;
}

export async function ensureCloudGemini(p, onProgress, signal) {
  const a = p.audio, c = a.cloud;
  if (a.whole && a.whole.expires && Date.parse(a.whole.expires) - Date.now() > 2 * 3600e3 && await fileAlive(a.whole.name)) return a.whole;
  if (!cloudReady(p)) {
    if (c && c.state === 'error') throw new Error(c.error || '原檔還沒上傳成功，請先按「繼續上傳」');
    throw new Error(`原檔還在上傳到雲端（${cloudPercent(c)}%）。上傳完成後才能開始辨識，可以先去做別的事。`);
  }
  const base = `/meetings/${encodeURIComponent(p.serverId)}/files/${encodeURIComponent(c.fileId)}/gemini`;
  let st = await api(base, { method: 'POST' });
  const t0 = Date.now();
  for (;;) {
    if (signal && signal.aborted) { const e = new Error('已取消'); e.name = 'AbortError'; throw e; }
    if (st.status === 'done' && st.file && st.file.uri) {
      a.whole = { uri: st.file.uri, name: st.file.name, mime: st.file.mime, expires: st.file.expires };
      await projects.save(p);
      return a.whole;
    }
    if (st.status === 'error') throw new Error(st.error || 'AI 備檔失敗，請稍後再按一次');
    if (Date.now() - t0 > 3 * 3600e3) throw new Error('雲端備檔逾時，請稍後再按一次');
    onProgress && onProgress(st.size > 0 ? Math.min(0.9, (st.sent || 0) / st.size * 0.9) : 0, geminiProgressText(st));
    await sleep(3000);
    try {
      st = await api(base);
      if ((st.status === 'queued' || st.status === 'running') && st.updatedAt && Date.now() - st.updatedAt > 4 * 60e3) st = await api(base, { method: 'POST' });
      if (st.status === 'none') st = await api(base, { method: 'POST' });
    } catch (e) { if (!isTransientNetError(e)) throw e; await sleep(4000); }
  }
}

/**
 * 原檔直傳：不壓縮、不切檔。把原始檔存在這台裝置（斷線、重新整理後可續傳），錄音資料立刻就緒；
 * 實際上傳由 orig-upload 負責。辨識時用「整檔＋時間區段」（Gemini 聽寫）。
 */
export async function attachOriginalAudio(p, file, { duration, linked = null, live = null } = {}) {
  const s = settings.get();
  const dur = finiteDuration(duration) || finiteDuration(file._duration) || 0;
  if (!dur) throw new Error('讀不到錄音的實際長度，請再按一次「處理這段錄音」。');
  const chunkSec = chunkSecFor(p, s, true);
  const keepSource = sourceMarksOf(file).serverFileId ? sourceMarksOf(file) : sourceMarksOf(p.audio);
  // live：這段錄音已經邊錄邊傳、用小段交給後端了——時間區段沿用那些小段，已經取回的逐字稿不清掉
  const keepWork = Array.isArray(live) && live.length > 0;
  if (!keepWork) { p.stages = {}; p.corrections = []; p.quotes = []; p.translation = null; p.analysis = null; }
  for (const k of p.blobKeys || []) await blobs.remove(k);
  p.blobKeys = [];
  p.audio = { name: file.name, size: file.size, duration: dur, mode: 'whole', whole: null, chunks: keepWork ? live.map(c => ({ i: c.i, start: c.start, dur: c.dur, overlap: c.overlap || 0 })) : wholeChunks(dur, chunkSec), cloud: newCloud(file) };
  if (linked && linked.fileId && p.serverId) { // 從雲端共享區拿來的錄音：雲端已經有這個檔，不必再傳
    Object.assign(p.audio.cloud, { state: 'done', meetingId: p.serverId, uploadId: linked.fileId, fileId: linked.fileId, sent: file.size, serverSize: linked.size || file.size, sha256: linked.sha256 || '' });
  }
  p._wholeFile = file;
  applySourceMarks(p.audio, keepSource);
  // 0.50.0：先把「已附加錄音」存起來，再慢慢把大檔寫進這台裝置；以前大檔寫完才存，中間重新讀取這場聚會會以為還沒有錄音
  try { await projects.save(p); } catch { /* 下面寫完原檔還會再存一次 */ }
  let kept = true;
  try { await rememberOriginalAudio(p, file, blobs); }
  catch { kept = false; p.audio.origKey = ''; } // 本機空間不足：這次還是能傳，但重新整理後無法接續
  if (p.audio.cloud.state === 'done') { p.audio.shareConfirmed = true; p.audio.origShareConfirmed = true; p.audio.serverFileId = linked.fileId; p.audio.cloudSyncToken = [p.audio.name || '', p.audio.size || 0, Math.round(p.audio.duration || 0)].join('|'); }
  await projects.save(p);
  return { kept };
}

/** 原檔整檔模式但雲端原檔還不能用（engine 為 scribe、Gemini 音訊沒開）：說清楚怎麼辦 */
export function wholeNeedsCloudMsg(a) {
  const c = a && a.cloud;
  if (c && c.state === 'error') return `原檔還沒上傳到雲端（${c.error || '上傳失敗'}）。請先按「繼續上傳」，上傳完成後後端會用 ElevenLabs Scribe 辨識；或回第 1 步改成在這台裝置切段處理。`;
  if (c && c.state !== 'done') return `原檔還在上傳到雲端（${cloudPercent(c)}%）。上傳完成後後端會自動用 ElevenLabs Scribe 辨識，可以先去做別的事。`;
  return '這場是「整個原檔」模式，但找不到雲端上的原檔：請回第 1 步重新上傳錄音（上傳到雲端後由後端用 ElevenLabs Scribe 辨識），或請管理者在後台開啟「Gemini 音訊」改用 Gemini 聽整檔。';
}
async function ensureUploaded(p, i, onProgress, signal) {
  const a = p.audio;
  if (a.mode === 'whole') {
    // 0.43.0：engine 為 scribe 而 Gemini 音訊沒開：整個原檔不交給 Gemini 聽（很貴）。原檔上傳到雲端完成後由後端一條龍辨識（Scribe），不會走到這裏
    const s = settings.get();
    if (s.engine === 'scribe' && !geminiAudioOn(s)) throw new Error(wholeNeedsCloudMsg(a));
    if (a.cloud) return ensureCloudGemini(p, onProgress, signal);
    if (a.whole && await fileAlive(a.whole.name)) return a.whole;
    if (!p._wholeFile && p.recording) { // 網頁錄音：原始錄音存在這台裝置，可以再拿出來
      const b = await blobs.get(p.recording.key);
      if (b) p._wholeFile = new File([b], p.recording.name, { type: b.type });
    }
    if (!p._wholeFile) throw new Error('原始音檔已不在記憶體中：請重新選擇同一個音檔。');
    // Gemini 對 webm 用 video/webm 比較穩
    const mime = /webm/.test(p._wholeFile.type || a.name) ? 'video/webm' : (p._wholeFile.type || undefined);
    const t0 = Date.now(), tot = p._wholeFile.size;
    a.whole = await uploadFile(p._wholeFile, { name: a.name, mime, signal, onProgress: (v, note) => onProgress && onProgress(v * 0.9, note || `正在上傳原檔到伺服器${uploadRateText(v * tot, tot, t0)}`) });
    return a.whole;
  }
  const c = a.chunks[i];
  if (c.file && await fileAlive(c.file.name)) return c.file;
  const blob = await blobs.get(c.blobKey);
  if (!blob) throw new Error(`第 ${i + 1} 段音訊不見了，請重新處理音檔。`);
  const t0c = Date.now();
  c.file = await uploadFile(blob, { mime: 'audio/ogg', name: `${a.name}-${i + 1}`, signal, onProgress: (v, note) => onProgress && onProgress(v * 0.9, note || `正在上傳錄音到伺服器${uploadRateText(v * blob.size, blob.size, t0c)}`) });
  return c.file;
}

function resumeHooks(p, { signal, onWait, onResume, ctl } = {}) {
  return {
    ctl, signal,
    onWait: (msg, info) => {
      if (p.xfer) xferSetWaiting(p.xfer, msg, info && (Number.isFinite(info.done) ? info.done + 1 : undefined));
      projects.save(p).catch(() => {});
      onWait && onWait(msg, info);
    },
    onResume: (msg, info) => {
      if (p.xfer) { p.xfer.waiting = false; p.xfer.message = msg; p.xfer.updatedAt = Date.now(); }
      projects.save(p).catch(() => {});
      onResume && onResume(msg, info);
    },
  };
}

/** Whisper 的提示：用繁體寫一句開頭＋常用詞，讓輸出偏向繁體與職事用語（只看最後約 224 tokens） */
function groqPrompt(p) {
  const words = asrGlossary(p, 30).join('、');
  return ('繁體中文。召會聚會逐字稿。專有名詞：' + words + '。').slice(0, 300);
}

/**
 * 辨識與校正用的詞彙，依優先順序：個人自訂 → 管理者共用 → 這場綱要裏出現的詞 → 內建職事詞 → 語料庫常用詞
 * n：取前幾個（各辨識引擎能接受的數量不同）
 */
const splitWords = s => (s || '').split(/[\n,，、;；]+/).map(x => x.trim()).filter(x => x && x.length <= 30);
function glossaryList(p, n = 400) {
  const s = settings.get();
  const builtIn = [...MINISTRY_TERMS, ...CORPUS_TERMS, ...STAT_TERMS];
  const outline = p && p.outline && p.outline.text ? p.outline.text : '';
  const inOutline = outline ? builtIn.filter(t => t.length >= 2 && outline.includes(t)) : [];
  const out = [], seen = new Set();
  for (const t of [...splitWords(s.vocabExtra), ...splitWords(s.sharedVocab), ...inOutline, ...builtIn]) {
    if (!seen.has(t)) { seen.add(t); out.push(t); if (out.length >= n) break; }
  }
  return trimGlossary(out, { maxItems: n, lang: glossaryLang(p) });
}
/** 給語音辨識用的詞彙：去掉「阿們」等短語，避免誘發重複幻覺 */
export function asrGlossary(p, n = 400) {
  return filterAsrGlossary(glossaryList(p, Math.max(n * 2, n + 20))).slice(0, n);
}

/* ---------- ① 逐字辨識（交給後端背景做：上傳後斷線、關掉頁面都不影響） ---------- */
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fatal = e => e && (e.status === 401 || e.status === 402 || e.status === 403 || /金鑰|額度/.test(e.message || ''));
/** 這一段要用哪種方式辨識：scribe／groq／openai／xai（這台裝置直接送）、transcribe（專用語音轉文字）、llm（Gemini 聽寫）；見 raw-engine.js */
export const rawEngine = p => pickRawEngine(p, settings.get());
/** 不能分辨發言者的引擎：交通會議這一段改用 Gemini 專用辨識的提示（Scribe 能分辨發言者，不會有） */
const meetingFlag = (p, s) => meetingFlagFor(p, s, rawEngine(p));
export const backupRawEngine = p => backupEngineFor(p, settings.get());
function llmJob(p, i, file) {
  const s = settings.get(); const c = p.audio.chunks[i];
  const from = p.audio.mode === 'whole' ? fmtTime(c.start) : '00:00';
  const to = p.audio.mode === 'whole' ? fmtTime(c.start + c.dur) : fmtTime(c.dur);
  const body = buildBody([{ file }, { text: P.llmTranscribe(from, to, p.type, asrGlossary(p, 300).join('、')) }], { temperature: 0.1, thinking: 'low', maxTokens: 8192 });
  return { kind: 'generate', model: s.models.analyze, body, est: estimateTokens({ audioSec: c.dur, chars: bodyChars(body) }) };   // est：預估輸入 token，後端依它錯開送出
}
function txJob(p, file, dur) {
  const s = settings.get(); const meeting = p.type === 'meeting';
  const body = transcribeBody(file, { diarize: meeting, smart: false, vocab: meeting ? [] : asrGlossary(p, 500).map(t2s) });
  return { kind: 'transcribe', model: s.models.transcribe, body, est: estimateTokens({ audioSec: dur || 0, chars: bodyChars(body) }) };
}
/** 交給後端（已交過就沿用）；p.jobs[key] 記住工作，關掉頁面回來可接續 */
async function jobFor(p, key, make) {
  p.jobs = p.jobs || {};
  if (!p.jobs[key]) {
    const { kind, model, body, est } = await make();
    const { id } = await submitJob({ kind, model, body, est, label: `${p.name}：${key}` });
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
    // 在等 Google 冷卻（或排隊領號）：不用一直問後端，在這裏每秒倒數，最多數 15 秒就再問一次狀態；時間到後端會自動送出，不用手動重按
    const ws = jobWaitSec(j);
    if (ws > 0) {
      const idx = Number((key.match(/\d+/) || [])[0]); const n = p.audio ? p.audio.chunks.length : 0;
      const t0 = Date.now(), span = Math.min(ws, 15);
      while ((Date.now() - t0) / 1000 < span) {
        onProgress && onProgress(0.5, waitText(j, Math.max(0, ws - (Date.now() - t0) / 1000), Number.isFinite(idx) ? idx : -1, n));
        await sleep(1000);
      }
      continue;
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
export async function submitAllRaw(p, { all = false, only, onProgress, signal, onWait, onResume, ctl } = {}) {
  await loadOpenCC();   // 這裏面會做簡繁轉換
  if (retileForTier(p)) await projects.save(p);   // Tier 1：段落比上限長就先重切短
  const n = p.audio.chunks.length; let sent = 0;
  const eng = rawEngine(p);
  if (isDirectEngine(eng)) return 0;
  const allow = only && only.length ? new Set(only) : null;
  const todo = [...Array(n).keys()].filter(i => (!allow || allow.has(i)) && (all || !hasStageText(p.stages.raw && p.stages.raw[i])));
  const already = i => !!(p.jobs && (p.jobs['raw' + i] || p.jobs['raw' + i + 'L']));
  const pending = todo.filter(i => !already(i));
  if (!pending.length) return 0;
  p.xfer = createXfer({ kind: 'submit', total: todo.length, done: todo.filter(already) });
  await projects.save(p);
  const hooks = resumeHooks(p, { signal, onWait, onResume, ctl });
  await resumeChunkLoop({
    items: pending,
    isDone: i => already(i),
    runOne: async i => {
      const key = 'raw' + i + (eng === 'llm' ? 'L' : '');
      const k = todo.indexOf(i);
      // 整檔（原檔）只傳一次：進度就是這一次上傳的進度；分段才用「第幾段」
      const whole = p.audio.mode === 'whole';
      const rep = (v, t) => onProgress && onProgress(whole ? v : (k + v) / todo.length, whole ? t : `第 ${i + 1}/${n} 段：${t}`);
      rep(0, '準備上傳錄音…');
      await jobFor(p, key, async () => {
        const file = await ensureUploaded(p, i, (v, t) => rep(v, t || ''), hooks.signal);
        rep(0.95, whole ? '錄音已上傳，正在交給後端辨識…' : '錄音已上傳，正在交給後端辨識…');
        return eng === 'llm' ? llmJob(p, i, file) : txJob(p, file, p.audio.chunks[i].dur);
      });
      sent++;
    },
    persist: async i => { xferMarkDone(p.xfer, i); await projects.save(p); },
    onProgress, action: '送出', ...hooks,
  });
  xferClear(p);
  await projects.save(p);
  return sent;
}

export async function stageRaw(p, i, { onProgress } = {}) {
  await loadOpenCC();   // 這裏面會做簡繁轉換
  const s = settings.get();
  let text;
  let eng = rawEngine(p);
  p.flags = p.flags || {}; p.flags['raw' + i] = '';
  // Scribe、Groq、OpenAI、Grok：直接送本機切好的段落，很快，不必交給後端整個做完。
  //   scribe（0.43.0 預設）：經後端 /stt/transcribe（Scribe → Cloudflare Whisper，後端自己換）；管理者打開 legacyDirectFallback 才再試 OpenAI → Grok，打開 geminiAudio 才最後交給 Gemini
  //   舊引擎（手動選用）：失敗（額度、太忙、錯誤）依序換下一家：OpenAI → Grok → Gemini
  if (isDirectEngine(eng)) {
    const meeting = p.type === 'meeting';
    const chain = directChain(eng, s, meeting);
    const blob = await blobs.get(p.audio.chunks[i].blobKey);
    if (!blob) throw new Error(`第 ${i + 1} 段音訊不見了，請重新處理音檔。`);
    const name = `${p.audio.name}-${i + 1}.ogg`;
    const tried = [];
    for (const prov of chain) {
      try {
        let flag = '';
        if (isScribeEngine(prov)) {
          const { scribeTranscribe } = await import('./stt.js');
          const r = await scribeTranscribe(blob, { name, terms: asrGlossary(p, 100), meeting, durSec: p.audio.chunks[i].dur, ...(prov === 'cfwhisper' ? { prefer: 'cfwhisper' } : {}) });
          text = r.text;
          flag = [prov === 'cfwhisper' ? '這一段改用 Cloudflare Whisper 辨識' : '', r.flag].filter(Boolean).join('；');   // 後端改用 Cloudflare、Scribe 額度不足、不能分辨發言者
        } else if (prov === 'openai') {
          const { openaiTranscribe } = await import('./openai.js');
          text = await openaiTranscribe(blob, { name, prompt: groqPrompt(p), durSec: p.audio.chunks[i].dur });
        } else if (prov === 'xai') {
          const { xaiTranscribe } = await import('./xai.js');
          text = await xaiTranscribe(blob, { name, terms: asrGlossary(p, 100), diarize: meeting });
        } else {
          const { groqTranscribe } = await import('./groq.js');
          text = await groqTranscribe(blob, { name, prompt: groqPrompt(p) });
        }
        if (!text) throw new Error(`${DIRECT_ZH[prov]} 沒有回傳文字`);
        const note = [tried.length ? `這一段改用 ${DIRECT_ZH[prov]} 辨識（${tried.join('；')}）` : '', flag].filter(Boolean).join('；');
        if (note) p.flags['raw' + i] = note;
        break;
      } catch (e) {
        text = null;
        tried.push(`${DIRECT_ZH[prov]} 失敗：${String(e.message || e).slice(0, isScribeEngine(prov) ? 160 : 60)}`);
        if (e.name === 'AbortError') throw e;
        if (isScribeEngine(prov) && (e.status === 401 || e.status === 402 || e.status === 403)) throw e;   // 登入、核准、全體月上限：換別家也一樣
      }
    }
    if (text == null) {
      // 沒有 Gemini 可接手（scribe：Gemini 音訊沒開；舊引擎：沒有 Gemini 金鑰）：這一段標成失敗，把原因說清楚，之後可以重做
      if (!geminiFallbackOk(eng, s)) {
        if (!isScribeEngine(eng)) throw new Error(tried.join('；'));
        p.flags['raw' + i] = `這一段辨識失敗，可以按「重做」再試（${tried.join('；')}）`;
        throw new Error(`第 ${i + 1} 段語音辨識失敗：${tried.join('；')}`);
      }
      eng = 'llm';
      p.flags['raw' + i] = `這一段改用 ${s.models.analyze} 聽寫（${tried.join('；')}）`;
    }
  } else { const mf = meetingFlag(p, s); if (mf) p.flags['raw' + i] = mf; }
  if (text == null && eng === 'transcribe') {
    const meeting = p.type === 'meeting';
    try {
      const r = JSON.parse(await runJob(p, 'raw' + i, async () => txJob(p, await ensureUploaded(p, i, onProgress), p.audio.chunks[i].dur), onProgress));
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
  finishRaw(p, i, text);
}

/**
 * 逐字稿完整度檢查：每分鐘字數（中文算字、英文算詞）。一般講道每分鐘約 150～250；
 * 太少表示可能沒聽寫完整。回傳 { bad: 切段有問題, thin: [{ i, rate }] }
 */
export function completeness(p) {
  // 範例的錄音只有文字、長度是示範用的：不做字數與異常檢查，免得第一次來看的人以為結果壞了（0.30.36）
  const a = p.audio; if (!a || a.mode === 'text' || p.sample) return { bad: false, thin: [], anomalies: [], empty: [], ok: true };
  const bad = !(a.duration > 0) || a.chunks.some(c => !(c.dur > 0));
  const { thin, anomalies, ok: auditOk } = auditRawChunks(a.chunks, p.stages.raw || []);
  // 畫面上顯示的是最新一步的結果：最新一步是空的（或每一步都沒有），這一段就是沒有逐字稿
  const empty = a.chunks.map(c => c.i).filter(i => {
    for (const st of ['para', 'correct', 'clean', 'raw']) { const v = (p.stages[st] || [])[i]; if (v != null) return !hasStageText(v); }
    return false;
  });
  return { bad, thin, anomalies, empty, ok: !bad && auditOk && !empty.length };
}

/** 清掉指定段的辨識結果與後端工作，以便重跑（後面的去贅字、校正、分段也一併作廢） */
export function clearRawChunk(p, i) {
  setStage(p, 'raw', i, undefined);
  p.flags = p.flags || {};
  p.flags['raw' + i] = '';
  delete p.flags['rawAlert' + i];
  if (p.jobs) {
    delete p.jobs['raw' + i];
    delete p.jobs['raw' + i + 'L'];
  }
}

/* ---------- 後端自動處理（逐字稿一條龍）：上傳完就交給後端，手機離開頁面也不影響 ---------- */
/** 這場能不能交給後端整個做完（Groq 是手機直接送，不能） */
/** 這場錄音在雲端的那一份（直傳的原檔，或公開協作分享的整檔）；有的話逐字稿一律由後端取用，不再從這台裝置上傳 */
export function cloudSourceOf(p) {
  const a = p && p.audio;
  if (!a || a.mode === 'text') return null;
  if (a.cloud && a.cloud.state === 'done' && a.cloud.fileId && (a.cloud.meetingId || p.serverId)) return { meetingId: a.cloud.meetingId || p.serverId, fileId: a.cloud.fileId };
  if (!p.serverId) return null;
  if (!p.collab) return null;
  if (a.origServerFileId && a.origShareConfirmed) return { meetingId: p.serverId, fileId: a.origServerFileId };
  if (a.serverFileId && a.shareConfirmed) return { meetingId: p.serverId, fileId: a.serverFileId };
  return null;
}
/** 雲端加強辨識（勾選「現場吵雜」時）：不改音檔，只請 AI 專心聽講者、忽略背景、聽不清楚就標出來，並多想一下 */
export const NOISY_HINT = '這段錄音背景可能很吵（冷氣、回音、麥克風雜音、會眾的聲音、詩歌或音樂）。請專心聽講台上講話的那一位，忽略背景聲音；真的聽不清楚的地方寫「（聽不清）」，不要猜測、不要編造、不要重複上一句。';
/** 交給後端的聽寫範本：檔案網址與起訖時間由後端填（每一段都只聽那一段） */
export function origTemplate(p, { enhance = false } = {}) {
  const s = settings.get();
  let text = P.llmTranscribe('__FROM__', '__TO__', p.type, asrGlossary(p, 300).join('、'));
  if (enhance) text += '\n' + NOISY_HINT;
  return { kind: 'generate', model: s.models.analyze,
    body: buildBody([{ file: { uri: '__ORIG_URI__', mime: '__ORIG_MIME__' } }, { text }], { temperature: 0.1, thinking: enhance ? 'medium' : 'low', maxTokens: 8192 }) };
}
export { pieceInfo, MIN_AUTO_SEC };
/**
 * 新流程：雲端原檔一條龍。只送一次「範本」給後端，不上傳錄音；後端自己讀實際長度、切時間區段、交給 AI、做完用 LINE 通知。
 * only：只重做這幾段（例如逐字稿是空的那一段）；其他還沒做完的段落若已有逐字稿，帶過去從去贅字接著做。
 * engine：'openai'＝這一次的逐字辨識改用 OpenAI（gpt-transcribe），Gemini 額度用完時由使用者選（0.30.31）。
 */
export async function startOrigPipeline(p, { only = null, auto = false, engine = '' } = {}) {
  const src = cloudSourceOf(p);
  if (!src) throw new Error('找不到雲端原檔，請先在第 1 步上傳錄音');
  const a = p.audio;
  const fresh = !STAGE_LIST.some(st => (p.stages[st] || []).some(hasStageText));
  let chunks = null;
  if (!fresh) {
    const redo = only && only.length ? new Set(only) : null;
    chunks = a.chunks.filter(c => redo ? redo.has(c.i) : !hasStageText((p.stages.para || [])[c.i])).map(c => {
      const raw = (p.stages.raw || [])[c.i];
      return { i: c.i, start: c.start, dur: c.dur, overlap: c.overlap || 0, ...(hasStageText(raw) && !(redo && redo.has(c.i)) ? { raw } : {}) };
    });
    if (!chunks.length) return null;
  }
  const enhance = !!a.enhance;
  // 0.39.0：整理程度。每一段都已有逐字辨識（例如「只轉寫」之後按「接著整理」、或前一次整理到一半）：一律接著做完整流程，
  // 不再沿用「只轉寫」的預設；從頭開始才讀這台裝置的預設（首頁、第 1 步、第 2 步的「整理程度」）
  const dev = readProcessOptions(typeof localStorage !== 'undefined' ? localStorage : null);
  const allRaw = !fresh && (chunks || []).length > 0 && chunks.every(c => c.raw);
  const proc = allRaw ? { ...dev, mode: 'full' } : dev;
  const base = slotBase(p, (chunks || a.chunks).map(c => c.i));   // 0.30.28：交辦當下各段的樣子，取回時用來分辨「使用者後來有沒有改過」
  const r = await pipelineApi.start({ label: p.name, name: p.name, type: p.type, localId: p.id, cfg: pipelineCfg(p, proc),
    orig: { ...src, duration: a.duration, enhance, segSec: chunkSecFor(p, settings.get(), true), llm: origTemplate(p, { enhance }), ...(chunks ? { chunks, piece: pieceInfo(p) } : {}), ...(auto ? { auto: true } : {}), ...(engine === 'openai' ? { engine: 'openai' } : {}) } });
  if (fresh && Array.isArray(r.chunks) && r.chunks.length) {
    // 時間區段以後端讀到的實際長度為準
    a.chunks = r.chunks.map(c => ({ i: c.i, start: c.start, dur: c.dur, overlap: c.overlap || 0 }));
    if (r.duration > 0) a.duration = r.duration;
    a.mode = 'whole';
  }
  for (const c of (chunks || a.chunks)) { if (p.flags) { delete p.flags['rawAlert' + c.i]; } }
  p.pipeline = { id: r.id, at: Date.now(), n: (chunks || r.chunks || a.chunks).length, orig: true, redo: only && only.length ? only.slice() : null, guard: 1, base, got: {}, ...(proc.mode === 'transcribe' ? { transcribeOnly: true } : {}) };
  // 0.39.0：這場是不是「只轉寫」：步驟進度（steps.js）據此把第 2 步看成已完成；之後按「接著整理」開了完整流程就清掉
  if (proc.mode === 'transcribe') p.transcribeOnly = true; else delete p.transcribeOnly;
  p.lastPipeline = null;
  xferClear(p);
  await projects.save(p);
  return p.pipeline;
}
const STAGE_LIST = ['raw', 'clean', 'correct', 'para'];
export function canServerPipeline(p) {
  return !!(p.audio && p.audio.mode !== 'text' && p.audio.chunks.length && !isDirectEngine(rawEngine(p)));
}
/**
 * 上傳各段錄音（已上傳且還在的就沿用），交給後端依序做 辨識 → 去贅字 → 校正 → 分段。
 * 已經有逐字辨識的段落直接從去贅字接著做；已經分段完成的段落不再送。
 */
export async function startServerPipeline(p, { onProgress, signal, onWait, onResume, ctl } = {}) {
  await loadOpenCC();   // 這裏面會做簡繁轉換
  const s = settings.get();
  const eng = rawEngine(p);
  const n = p.audio.chunks.length;
  const todo = p.audio.chunks.filter(c => !hasStageText((p.stages.para || [])[c.i]));
  if (!todo.length) return null;
  const chunks = [];
  const pushed = new Set();
  p.xfer = createXfer({ kind: 'upload', total: todo.length, done: todo.filter(c => hasStageText((p.stages.raw || [])[c.i])).map(c => c.i) });
  await projects.save(p);
  const hooks = resumeHooks(p, { signal, onWait, onResume, ctl });
  await resumeChunkLoop({
    items: todo,
    isDone: c => pushed.has(c.i),
    runOne: async (c, cur) => {
      const i = c.i;
      const raw = (p.stages.raw || [])[i];
      const base = { i, start: c.start, dur: c.dur, overlap: c.overlap || 0 };
      if (hasStageText(raw)) { chunks.push({ ...base, raw }); pushed.add(i); return; }
      const k = todo.findIndex(x => x.i === i);
      onProgress && onProgress((k < 0 ? cur - 1 : k) / todo.length, `第 ${i + 1}/${n} 段：準備上傳錄音…`);
      const file = await ensureUploaded(p, i, (v, t) => onProgress && onProgress(((k < 0 ? cur - 1 : k) + v) / todo.length, `第 ${i + 1}/${n} 段：${t || ''}`), hooks.signal);
      const llm = llmJob(p, i, file);
      chunks.push({ ...base, llm, ...(eng === 'transcribe' ? { tx: txJob(p, file, c.dur) } : {}),
        rawFlag: meetingFlag(p, s) });
      pushed.add(i);
    },
    persist: async c => { xferMarkDone(p.xfer, c.i); await projects.save(p); },
    onProgress, action: '上傳', ...hooks,
  });
  onProgress && onProgress(1, '錄音都上傳好了，正在把處理工作交給後端…');
  await withNetResume(async () => {
    const { id } = await pipelineApi.start({ label: p.name, name: p.name, type: p.type, localId: p.id, ...(p.serverId && !p.serverGone ? { meetingId: p.serverId } : {}), cfg: pipelineCfg(p), chunks });
    const only = !!pipelineCfgOnly(p);
    p.pipeline = { id, at: Date.now(), n: todo.length, guard: 1, base: slotBase(p, todo.map(c => c.i)), got: {}, ...(only ? { transcribeOnly: true } : {}) };
    if (only) p.transcribeOnly = true; else delete p.transcribeOnly;
    xferClear(p);
    await projects.save(p);
  }, { action: '送出', done: todo.length, total: todo.length, ...hooks });
  return p.pipeline;
}
/** 取回後端的進度與結果，合併進這場聚會。回傳後端的狀態（做完會自動清掉後端那份） */
export async function pullServerPipeline(p) {
  if (!p.pipeline) return null;
  let v;
  try { v = await pipelineApi.get(p.pipeline.id); }
  catch (e) {
    if (e.status === 404) { const gone = p.pipeline.id; delete p.pipeline; await projects.save(p); pipelineEnded(p, gone); return { status: 'gone' }; }
    throw e;
  }
  let changed = false, quotesChanged = false;
  // 邊錄邊傳：段落是一段一段加進來的，時間區段以後端收到的為準
  if (v.live && Array.isArray(v.segments) && p.audio && p.audio.mode !== 'text') {
    const next = v.segments.map(c => ({ i: c.i, start: c.start, dur: c.dur, overlap: c.overlap || 0 }));
    const key = l => JSON.stringify((l || []).map(c => [c.i, c.start, c.dur, c.overlap || 0]));
    if (next.length >= (p.audio.chunks || []).length && key(next) !== key(p.audio.chunks) && !(next.length === 0)) { p.audio.chunks = next; p.audio.mode = 'whole'; changed = true; }
    if (p.pipeline.n !== v.n) { p.pipeline.n = v.n; }
  }
  const kept = new Set(p.pipeline.kept || []);
  for (const c of v.chunks) {
    const d = c.data || {}; const i = c.i;
    for (const st of ['raw', 'clean', 'correct', 'para']) {
      if (d[st] == null) continue;
      // 0.30.28：交辦之後使用者自己改過的那一格不蓋（以前每次取回都會把它換回後端的結果）
      const r = takeServerSlot(p, p.pipeline, st, i, d[st]);
      if (r === 'set') changed = true;
      else if (r === 'kept') kept.add(i + ':' + st);
    }
    if (d.correction) { p.corrections = p.corrections || []; p.corrections[i] = d.correction; }
    if (d.quotes) {
      // 這台裝置上手動核對過的書報不會被後端的覆蓋；後端自動核對的結果（q.auto）照收
      const before = JSON.stringify((p.quotes || []).filter(q => q.chunk === i));
      p.quotes = mergeServerQuotes(p.quotes, i, d.quotes);
      if (JSON.stringify(p.quotes.filter(q => q.chunk === i)) !== before) quotesChanged = true;
    }
    if (d.flags) { p.flags = { ...(p.flags || {}), ...d.flags }; }
  }
  if (quotesChanged && (p.quotes || []).some(q => q.status === 'accepted')) {
    const bad = rebuildQuoteStage(p);
    if (bad.length) { revertBadQuoteChunks(p, bad); rebuildQuoteStage(p); }
    changed = true;
  }
  if (kept.size !== (p.pipeline.kept || []).length) { p.pipeline.kept = [...kept]; changed = true; }
  const finished = v.status !== 'running';
  if (finished) {
    p.lastPipeline = { status: v.status, error: v.error, notify: v.notify, at: Date.now(),
      ...(kept.size ? { kept: [...new Set([...kept].map(k => +k.split(':')[0]))].sort((x, y) => x - y) } : {}),
      failed: v.chunks.filter(c => c.stage === 'error').map(c => ({ i: c.i, error: c.error })), ...(v.quoteAuto ? { quote: v.quoteAuto } : {}) };
    delete p.pipeline;
    pipelineApi.stop(v.id).catch(() => {}); // 結果已取回，刪掉後端那份
    pipelineEnded(p, v.id);
  }
  if (changed || finished) await projects.save(p);
  return { ...v, changed, keptSlots: [...kept] };
}
export const stopServerPipeline = async p => { if (p.pipeline) await pipelineApi.stop(p.pipeline.id); };
/** 後端流程結束（結果已取回、或已經不在）時通知有興趣的模組（邊錄邊傳的佇列用來收掉自己的紀錄） */
const pipelineEndHooks = [];
export function onPipelineEnd(fn) { if (typeof fn === 'function') pipelineEndHooks.push(fn); }
function pipelineEnded(p, id) { for (const fn of pipelineEndHooks) { try { fn(p, id); } catch { /* 不影響取回結果 */ } } }

/** 目前在後端辨識中的段落 */
export function pendingRaw(p) {
  return Object.entries(p.jobs || {}).filter(([k]) => /^raw\d+L?$/.test(k)).map(([k, v]) => ({ key: k, i: +k.match(/\d+/)[0], ...v }));
}
export { getJob as getRawJob, retryJob as retryRawJob };

/* ---------- ② 去贅字（便宜模型） ---------- */
/* ---------- ③ 用字與語料校正（AI 只提出替換清單，程式套用） ---------- */
/* ---------- ④ 分段（模型只回答「哪幾句開新段」，文字由程式保留） ---------- */
export const frontAI = { generate, generateJSON };
function frontAIFor(onProgress) {
  if (!onProgress) return frontAI;
  const onProvider = () => { try { onProgress(0.3, ''); } catch {} };
  return {
    generate: (parts, opts = {}) => generate(parts, { onProvider, ...opts }),
    generateJSON: (parts, opts = {}) => generateJSON(parts, { onProvider, ...opts }),
  };
}
/** 給共用核心的設定（後端處理時由前台一起送過去） */
/** 0.39.0：開後端流程用的設定 = coreCfg + 整理程度（只轉寫／不去贅字／核對書報）。proc 沒給就讀這台裝置的預設。 */
export function pipelineCfg(p, proc = null) {
  const s = settings.get();
  const o = proc || readProcessOptions(typeof localStorage !== 'undefined' ? localStorage : null);
  return { ...coreCfg(p), ...processFlags(o, s.autoQuotes !== false) };
}
const pipelineCfgOnly = p => readProcessOptions(typeof localStorage !== 'undefined' ? localStorage : null).mode === 'transcribe';
export function coreCfg(p) { const s = settings.get(); return { models: { light: s.models.light, analyze: s.models.analyze }, wording: !!s.wording, glossary: glossaryList(p, 500), autoQuotes: s.autoQuotes !== false }; }
export const stageClean = (p, i, { onProgress } = {}) => coreClean(p, i, { ai: frontAIFor(onProgress), cfg: coreCfg(p) });
export const stageCorrect = (p, i, { onProgress } = {}) => coreCorrect(p, i, { ai: frontAIFor(onProgress), cfg: coreCfg(p) });
export const stagePara = (p, i, { onProgress } = {}) => corePara(p, i, { ai: frontAIFor(onProgress), cfg: coreCfg(p) });
export { applyCorrections, setStage, finishRaw };

/* ---------- ⑤ 書報引用核對（上網找已出版原文；由使用者決定採用） ---------- */
export const quoteDomains = () => {
  const have = settings.get().quoteDomains.split(/[\s,，、]+/).map(x => x.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '')).filter(Boolean);
  if (!have.some(d => d.toLowerCase() === 'logos-rhema.com')) have.push('logos-rhema.com');
  return have;
};
const quoteEngineCfg = () => { const s = settings.get(); return s.quoteEngine === 'auto' ? (s.anthropicKey ? 'claude' : 'gemini') : s.quoteEngine; };
// 實際會用哪一家：設定是 Claude，但這次已因額度不足換掉 Claude 又有 Gemini 金鑰時，就是 Gemini（Groq 不能上網搜尋，查原文不會用）
export const quoteEngine = () => { const e = quoteEngineCfg(); return e === 'claude' && isSkipped('claude') && settings.get().apiKey ? 'gemini' : e; };
/** 書名（給畫面上的動向說明用）：有書名用《》，沒有就說「這段書報引文」 */
export const quoteBookName = q => (q && q.title ? `《${String(q.title).replace(/^《|》$/g, '')}》` : '這段書報引文');
const QUOTE_NAME = { claude: 'Claude', gemini: 'Gemini' };
/**
 * 上網查一處書報原文。onStatus(文字, 小字)：每個階段都回報現在在做什麼——
 * 「正在用 Claude 上網查《書名》原文」→（額度不足時）「改用 Gemini 的 Google 搜尋」→「正在整理查到的結果」
 */
export async function findQuote(q, { onStatus } = {}) {
  const domains = quoteDomains();
  const prompt = P.findQuote(q, domains);
  let engine = quoteEngine(), switched = engine !== quoteEngineCfg() ? 'skip' : '', switchedReason = '額度不足';
  let text, sources;
  const book = quoteBookName(q);
  const say = (t, hint = '') => { try { onStatus && onStatus(t, hint); } catch { /* 畫面更新失敗不影響查詢 */ } };
  const hintOf = e => e === 'claude'
    ? `只在指定網站（${domains.length ? domains.slice(0, 2).join('、') + (domains.length > 2 ? ' 等' : '') : '指定網站'}）搜尋並讀整頁，通常要 20～60 秒`
    : '用 Google 搜尋，無法限定網站，通常要 20～60 秒';
  say(`正在用 ${QUOTE_NAME[engine] || 'Gemini'} 上網查${book}原文…`, hintOf(engine));
  if (engine === 'claude') {
    try {
      const { claudeSearch } = await import('./claude.js');
      ({ text, sources } = await claudeSearch(prompt, { domains }));
    } catch (e) {
      const quota = e.quota || isQuotaError('claude', e.status, e.message);
      const timedOut = !quota && !!(e && (e.timeout || e.status === 524 || e.status === 504 || e.status === 529));
      if (!quota && !timedOut) throw e;
      switchedReason = quota ? '額度不足' : '回應逾時或伺服器忙碌';
      // Claude 額度不足或逾時：有 Gemini 金鑰就自動改用 Gemini 的 Google 搜尋（Groq 不能上網搜尋，不考慮）
      if (!settings.get().apiKey) { const m = `Claude ${switchedReason}，查原文也沒有其他可以改用的 AI：Gemini 沒有設定金鑰，Groq 不能上網搜尋（請聯絡管理者加值或設定 Gemini 金鑰）。`; notifyNoBackup(m); throw new Error(m); }
      markSkipped('claude'); engine = 'gemini'; switched = e.message;
      say(`Claude ${switchedReason}，改用 Gemini 的 Google 搜尋查${book}原文…`, hintOf('gemini'));
    }
  }
  if (engine === 'gemini') {
    try {
      ({ text, sources } = await generate([{ text: prompt }], { model: settings.get().models.analyze, search: true, thinking: 'medium' }));
    } catch (e) {
      if (!(e.quota || isQuotaError('gemini', e.status, e.message))) throw e;
      const m = switched ? 'Claude 與 Gemini 的額度都不足，查原文沒有其他可以改用的 AI（Groq 不能上網搜尋）。請聯絡管理者加值。'
        : 'Gemini 額度不足，查原文只能用 Gemini 的 Google 搜尋，沒有其他可以改用的 AI（Groq 不能上網搜尋）。請聯絡管理者加值。';
      notifyNoBackup(m); throw new Error(m);
    }
    if (switched) notifyQuotaSwitch('claude', 'gemini', switched === 'skip' ? '這次開啟網頁期間 Claude 已自動切換' : switched, {
      toLabel: 'Gemini 的 Google 搜尋', key: 'quote:claude>gemini', reason: switchedReason,
      note: '<p>這次查原文改用的是 <b>Gemini 的 Google 搜尋</b>，不再限於指定網站，請特別核對來源。</p>' });
  }
  say(`正在整理 ${QUOTE_NAME[engine]} 查到的結果…`);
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
/**
 * 重建「書報核對」版本：從分段稿出發，只把被採用（手動或自動）的那段口述換成出版原文。
 * 分段稿不動；每一段都做完整性檢查（拿掉換進去的原文和被換掉的口述後必須一字不差），沒通過的那一段不換。
 * 回傳沒通過檢查的段落編號。
 */
export function rebuildQuoteStage(p) {
  const n = p.audio ? p.audio.chunks.length : 0;
  p.stages.quote = [];
  const bad = [];
  for (let i = 0; i < n; i++) {
    const t = (p.stages.para || [])[i] ?? (p.stages.correct || [])[i];
    if (t == null) continue;
    const built = buildQuoteChunk(t, (p.quotes || []).filter(q => q.chunk === i), (q, text) => quoteBlock(q, text));
    if (!quoteChunkIntact(t, built)) { bad.push(i); p.stages.quote[i] = t.replace(/\n{3,}/g, '\n\n').trim(); continue; }
    p.stages.quote[i] = built.text;
  }
  return bad;
}
/** 完整性檢查沒通過的段落：自動採用的改回口述並說明（手動採用的不動，只是這段暫時不替換） */
export function revertBadQuoteChunks(p, bad) {
  for (const q of p.quotes || []) {
    if (bad.includes(q.chunk) && q.auto && q.auto.decision === 'adopt' && q.status === 'accepted') {
      q.status = 'rejected';
      q.auto = { ...q.auto, decision: 'gray', reason: '完整性檢查沒通過（換進去後會和逐字稿對不上），已維持口述' };
    }
  }
}
/* ---------- 翻譯（經文段落直接換成另一語言的恢復本） ---------- */
/**
 * 把「模型回的原始譯文」收尾成最後的譯文：經文段換成另一語言的恢復本、用字統一、書報引文加註記。
 * 前台自己翻、後端（Worker）翻完取回，都走這一支，所以兩邊的結果一樣。不寫入、不呼叫模型。
 */
export async function finishTranslation(src, rawText, dir) {
  await loadOpenCC();   // 這裏面會做簡繁轉換
  return finishTranslationText(src, rawText, dir, { wording: settings.get().wording });   // 本體在 js/translate-finish.js（後端也用同一支）
}
export { prepTranslateSrc };   // 送去翻之前的原文整理（本體在 js/translate-finish.js）
/** 後端翻好取回的一個單位：套上同樣的收尾（經文換恢復本、用字統一）；收尾出錯也不要丟掉譯文，退而用整理過的原始譯文 */
export async function finishRemoteUnit(unitSrc, rawText, dir) {
  const src = prepTranslateSrc(unitSrc);
  try { return await finishTranslation(src, String(rawText || '').trim(), dir); }
  catch (e) { return plainSecondPersonYou(cleanupVerseArtifacts(String(rawText || '').trim())); }
}
/** 呼叫一次模型翻一小段（引擎在 translate-engine.js：截斷／逾時切小重做、429 等重置、暫時性錯誤指數退避） */
const translateRawPiece = (src, ctx) => engineRawPiece(src, { ...ctx, timeoutFor: n => ({ timeoutMs: textTimeoutMs(n, 'translate'), maxTimeoutMs: textMaxTimeoutMs(n, 'translate') }) }, { generate, wait: waitCountdown });
export async function translateUnit(p, unitSrc, dir, index, opts = {}) {
  const { onProvider, signal, total, _skipWrite = false } = opts;
  const onStreamRaw = opts.onText || opts.onChunk;
  const onStream = onStreamRaw ? t => onStreamRaw(plainSecondPersonYou(t)) : null;
  const s = settings.get();
  const src = cleanupVerseArtifacts((unitSrc || '').trim());
  if (!src) throw new Error('這一段沒有可以翻譯的逐字稿');
  await loadCorpusTerms();   // 0.50.0：對照語料翻譯時才載入
  const system = P.translate(dir, translateGlossary(dir, src), (p && p.outline && p.outline.text) || '');
  const model = translateModelName(s.models) || s.models.analyze;
  // 依「現在會先用的那一家」的限制算每次請求最多幾個字，一個單位太大就切成幾次請求（逐次累積）
  const cur = currentTextProviderInfo();
  const plan = planTranslate(cur.prov, cur.model, dir, { sysTokens: estTokens(system), capChars: translateUnitLimit(src), tier: s.geminiTier });
  const pieces = src.length > plan.maxChars ? splitTranslateUnits(src, plan.maxChars) : [src];
  const raws = [];
  for (let k = 0; k < pieces.length; k++) {
    const hymnNotes = (await import('./hymn-ref.js').then(m => m.hymnNotesFor(pieces[k], dir)).catch(() => '')) + (await import('./translate-learn.js').then(m => m.rulesNotesFor(dir)).catch(() => ''));   // 0.46.9：這一小段提到的詩歌：附首數對照與歌詞原文
    const ctx = { dir, system: system + hymnNotes, model, signal, onProvider, onWait: opts.onWait, index, total,
      onStream: onStream ? t => onStream([...raws, t].filter(Boolean).join('\n\n')) : null };
    raws.push(await translateRawPiece(pieces[k], ctx, 0));
    if (k + 1 < pieces.length) await waitTranslateGap(plan.gapMs, signal);
  }
  const rawText = raws.join('\n\n').trim();
  if (!rawText) throw new Error('AI 沒有回傳譯文，請再試一次');
  const out = await finishTranslation(src, rawText, dir);
  if (!_skipWrite) {
    p.translation = p.translation || { dir, chunks: [] };
    p.translation.dir = dir;
    writeTranslationUnit(p, index, out, { total });
  }
  return out;
}
/** 依錄音切段翻譯（舊入口）；長稿請改用單位切段 translateUnit */
export async function translateChunk(p, i, dir, opts = {}) {
  return translateUnit(p, latestText(p, i), dir, i, opts);
}

/* ---------- 會議記錄 ---------- */
const WEEK = '日一二三四五六';
export function meetingInfo(p) {
  const m = p.meeting || {};
  const d = p.date ? new Date(p.date + 'T12:00:00') : null;
  const date = d && !isNaN(d) ? `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}（${WEEK[d.getDay()]}）` : '（從逐字稿判斷）';
  return { date, title: `${date.startsWith('（') ? '' : date}${m.name || p.name || '事奉交通'}紀要`, time: m.time, place: m.place, chair: m.chair, recorder: m.recorder, attend: m.attend, absent: m.absent, agenda: (m.agenda || '').trim() };
}
export async function makeMinutes(p, { onProvider, onText, examples, apply = true } = {}) {
  await loadOpenCC();   // 這裏面會做簡繁轉換
  const src = fullText(p).trim();
  if (!src) throw new Error('還沒有可以整理的逐字稿');
  const { text } = await generate([{ text: src }], { system: withManualNotes(P.minutes(meetingInfo(p), templateFor(p), examples), p.meeting && p.meeting.manualNotes), model: settings.get().models.analyze, thinking: 'medium', onProvider, onText, stream: true, maxTokens: 32000 });
  const out = normalizeChinese((text || '').trim(), { wording: settings.get().wording }).trim();
  if (!out) throw new Error('AI 沒有回傳歸納總結，請再試一次');
  // apply=false：只回傳結果，由呼叫端決定要不要蓋掉（0.34.1：整理期間使用者改過記錄時先問）
  p.minutesManualUsed = !!manualNotesSection(p.meeting && p.meeting.manualNotes);   // 0.37.0：這次有沒有參考人工記錄
  if (apply) { p.minutes = out; p.minutesDraft = out; }
  return out;
}

export const STAGE_VERB = { raw: '逐字辨識', clean: '去贅字', correct: '校正', para: '分段' };
/** 進度列上寫清楚：現在做哪一步、交給哪一家、第幾段（例：正在交給 Gemini 校正第 2/5 段） */
export function stageNote(p, st, i, n) {
  const seg = `第 ${i + 1}/${n} 段`;
  if (st === 'raw') return `正在用 ${DIRECT_ZH[rawEngine(p)] || 'Gemini'} 逐字辨識${seg}`;
  return `正在交給 ${currentTextProvider()} ${STAGE_VERB[st] || st}${seg}`;
}
export const STAGE_FN = { raw: stageRaw, clean: stageClean, correct: stageCorrect, para: stagePara };
