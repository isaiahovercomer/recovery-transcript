// 0.51.0：按需載入的功能模組（audio）
import { liveSinkFor, liveChunksOf, dropLive, liveText, onLiveChange, relinkLive, liveBusy, liveSession, liveQueue, liveEnabled, startFileLive, whenLiveIdle } from './live-seg.js';
import { trace } from './trace.js';
import { startRecording, isIOS, recording, supported as recSupported } from './recorder.js';
import { withExt, exportBasename } from './filenames.js';
import { finiteDuration, audioComesFromRecording, deleteWebRecording } from './rec-file.js';
import { current, route, uploads, syncPickLock, requireApprovedUser, isApprovedUser, save, canRun, attachMaterial, AUDIO_ACCEPT, stepCtx, ensureDiffLib } from './app.js';
import { projects, blobs, settings } from './store.js';
import { toast, todayLocal, h, modal, fmtBytes, progressDock, fmtElapsed, confirmBox, withBusy, progress, busyStart, busyEnd, isBusy, busyOn, textFieldTools, autosizeTextarea, liveStatus, isBtnBusy, popMenu, loadingEl } from './ui.js';
import { fmtTime, diffHtml } from './text.js';
import { abandonCloudUpload, startCloudUpload, getOriginalFile } from './orig-upload-net.js';
import { isUploading, onUploadState, cloudStatusText, stopOriginalUpload, needsResume, adoptUploadState, cloudPercent, chooseAudioRoute, cloudReady } from './orig-upload.js';
import { ensureMeeting, uploadMeetingFile } from './collab.js';
import { enqueueSync, aiWaitText } from './offline-sync.js';
import { cloudSourceOf, MIN_AUTO_SEC, startOrigPipeline, errText, audioDuration, probeDurationFfmpeg, prepareAudio, ffTail, attachOriginalAudio, STAGES, fullText, adoptSharedOriginal, pendingRaw, canServerPipeline, completeness, backupRawEngine, clearRawChunk, getRawJob, retryRawJob, startServerPipeline, pullServerPipeline, stopServerPipeline, submitAllRaw, stageNote, latestText, STAGE_FN, applyCorrections, quoteBookName, quoteEngine, rebuildQuoteStage, revertBadQuoteChunks, findQuote, finishRemoteUnit, prepTranslateSrc, translateUnit } from './audio.js';
import { hasStageText, stageDoneCount } from './stages-core.js';
import { waitText, jobText, pipelineApi } from './jobs.js';
import { etaText, pipelineEtaSec } from './eta-progress.js';
import { nextFileInputId, pickerAccept, onlyMedia } from './media-accept.js';
import { readAudioQuality, writeAudioQuality, lineNotifyText, quoteEntryLabel, translationAdvance } from './flow-ui.js';
import { processBox } from './process-box.js';
import { runShareAudioUploads, uploadSuccessText, localAudioStatsText, compressReassureText } from './audio-share.js';
import { markAudioSynced, markOrigAudioSynced } from './cloud-sync.js';
import { isTransientNetError, xferIsActive, xferClear, xferHint, createResumeCtl, createXfer, withNetResume, xferMarkDone, cancelledError, waitForNetwork } from './net-resume.js';
import { isNetworkError, friendlyWithReason } from './friendly-error.js';
import { FILE_X } from './file-card.js';
import { icon } from './icons.js';
import { api, currentUser, session } from './auth.js';
import { autoMeetingName } from './outline-split.js';
import { hasDownstreamWork, PREPARE_WIPE_TITLE, PREPARE_WIPE_BODY, PREPARE_WIPE_OK } from './prepare-guard.js';
import { yieldPaint, bindDropZone } from './drop-zone.js';
import { sourceMarksOf } from './collab-hydrate.js';
import { refreshStepbar, stepCard, photoSection, collabSection, helpBox, needStep, sharePublisher, set_sharePublisher, withPhotos, cloudRunLabel, quoteEntryRow, refreshStageCounts, autoQuoteBusy, autoQuoteFailAt, detectTransDir } from './feature-project.js';
import { materialBox } from './material-intake.js';
import { urlField, importUrlInto } from './source.js';
import { publishBlocks } from './publish.js';
import { parseTranscript } from './doc.js';
import { exportBar } from './export-lazy.js';
import { stoppedByGeminiQuota, geminiQuotaHelp } from './model-fallback.js';
import { markTranslationStale, translationText, reflowOverSplitParas, plainSecondPersonYou, applyPastedTranslation, sanitizeTranslationYou, setMergeSource, translationIsStale, commitTranslationSource, textSig } from './merge-source.js';
import { bindAutosave } from './autosave.js';
import { speakerEditor } from './speaker-ui.js';
import { searchAllQuotes, searchQuoteSites, bulkDefaultChoice, applyCandidate, sourceLine, slimCandidates } from './quote-sites.js';
import { restoreAllAuto, needsAutoQuote, quoteAutoLine } from './quote-auto.js';
import { autoCheckAll } from './quote-auto-run.js';
import { applyEditToPartial, countFilled, inspectTranslation, translationResumeHint, writeTranslationUnit, applyRealign, translateGlossary, translateUnitLimit, beginUnitTranslation, waitTranslateGap, TRANSLATE_UNIT_GAP_MS, isFatalTranslateError, translateRetryDecision, translateRetryStatus, splitTranslateUnits } from './translate-units.js';
import { newRemoteDone, remoteStatusText, remoteState, REMOTE_POLL_MS, remoteFinalText, buildRemoteRequest, pickRemoteToAdopt } from './translate-remote.js';
import { canSyncWork } from './collab-work.js';
import { currentTextProviderInfo, currentTextProvider } from './gemini.js';
import { P } from './prompts.js';
import { planTranslate, estTokens } from './ai-limits.js';
import { interpLearnCard } from './translate-learn-ui.js';


/* ================= 網頁錄音 ================= */
/** 開始錄到某場聚會；錄完直接上傳原始錄音去辨識（不降噪） */
async function recordInto(p) {
  // 邊錄邊傳（管理後台開放時）：主錄音照舊，另外每 5 分鐘交出一小段，錄好就傳、傳到就辨識
  let live = null;
  try { live = await liveSinkFor(p); } catch { live = null; }
  if (live) trace(`邊錄邊傳：每 ${live.segSec} 秒一小段`);
  return startRecording({ pid: p.id, name: p.name, type: p.type, date: p.date, onStop: (f, m) => finishRecording(f, m), live });
}
function namedRecordingFile(file, project, duration) {
  const ext = (file && file.name && file.name.split('.').pop()) || 'webm';
  const named = new File([file], withExt(exportBasename(project, 'recording'), ext), { type: file.type || 'audio/webm' });
  named._duration = finiteDuration(duration) || finiteDuration(file._duration);
  named._recKey = file._recKey;
  return named;
}
async function finishRecording(file, m) {
  const p = (current && current.id === m.pid) ? current : await projects.get(m.pid);
  if (!p) { toast('找不到這場聚會，錄音已存成新的聚會', 'err'); }
  const q = p || await projects.create({ name: m.name, date: m.date || todayLocal(), type: m.type || 'message' });
  const dur = finiteDuration(file._duration) || finiteDuration(m.acc);
  file = namedRecordingFile(file, q, dur);
  if (liveChunksOf(q.id, 'rec')) file._liveFresh = true;   // 這段錄音邊錄邊傳過：附上整個原檔時沿用小段的時間，不清掉已經做好的逐字稿、不重複辨識
  q.recording = { key: file._recKey, name: file.name, size: file.size, duration: dur, gaps: (m.gaps || []).filter(g => g < (dur || m.acc) - 2) }; // 最後一刻的「中斷」是關掉頁面，不算缺口
  await projects.save(q);
  if (current && current.id === q.id) current.recording = q.recording;
  await offerBackup(file, dur);
  window.__pendingAudio = file;
  const to = `#/p/${q.id}/audio`;
  if (location.hash === to) route(); else location.hash = to;
}
async function downloadRecording(p) {
  const r = p && p.recording;
  if (!r) { toast('這場還沒有網頁錄音', 'err'); return; }
  const b = await blobs.get(r.key);
  if (!b) { toast('原始錄音已不在這台裝置', 'err'); return; }
  const name = r.name || withExt(exportBasename(p, 'recording'), 'webm');
  const file = new File([b], name, { type: b.type || 'audio/webm' });
  if (isIOS() && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); toast('已打開分享，可把完整錄音存到檔案'); return; }
    catch (e) { if (e && e.name === 'AbortError') return; }
  }
  saveBlob(b, name);
  toast('已開始下載完整錄音：' + name);
}

/** 正在跑「轉成逐字稿」的聚會：同一場只跑一份（避免連按好幾次跑出好幾條一樣的進度） */
const runningPipes = new Map(); // p.id → { pr, stop }

/** 把檔案存到手機／電腦（下載） */
function saveBlob(b, name) {
  const a = h('a', { href: URL.createObjectURL(b), download: name }); document.body.append(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}
/** 錄完提醒下載備份：錄音只存在這台裝置的瀏覽器裏，清除瀏覽器資料就會不見 */
const BACKUP_KEY = 'rt-rec-backup';
async function offerBackup(file, sec) {
  let off = false; try { off = localStorage.getItem(BACKUP_KEY) === 'off'; } catch {}
  if (off) return;
  const never = h('input', { type: 'checkbox' });
  // 30 秒沒按就直接處理（錄完把手機收起來也不會卡住）
  const t = setTimeout(() => { const b = [...document.querySelectorAll('.modal-back')].pop(); const btn = b && b.querySelector('.modal-btns .btn'); if (btn) btn.click(); }, 30000);
  const c = await modal(`錄音完成（${fmtTime(sec || 0)}，${fmtBytes(file.size)}）`, h('div', null,
    h('p', null, '錄音目前只存在這台裝置的瀏覽器裏。建議先下載一份備份到手機：萬一清除瀏覽器資料、換手機或處理失敗，還有原始錄音。'),
    h('p.hint', null, '下載後接著自動處理，不用另外按；30 秒沒按會直接處理。下載的檔案在手機的「下載」資料夾。'),
    h('label.tog', null, never, ' 以後不再提醒（還是可以在第 1 步按「⬇ 下載完整錄音」）')),
  [['先不用', 'skip'], ['⬇ 下載備份', 'dl', 'primary']]);
  clearTimeout(t);
  if (never.checked) { try { localStorage.setItem(BACKUP_KEY, 'off'); } catch {} }
  if (c === 'dl') { saveBlob(file, file.name); toast('已開始下載完整錄音：' + file.name + '；接著處理錄音'); }
}
/** 0.50.0：每場聚會的「翻譯（選用）」是打開還是摺起（重畫畫面時照舊） */
export const transOpen = new Map();
/** 開始一次上傳工作並立刻（同步）畫出浮動進度條；這場已經有一個在跑就回傳 null */
function beginUpload(pid, name, size) {
  const s = uploads.begin(pid, { name, size });
  if (!s) return null;
  s.dock = progressDock('上傳原檔：' + (name || '錄音'), size, { verb: '已上傳', delay: 0, start: '準備上傳…', onCancel: () => cancelUpload(pid) });
  s.dock.pending('準備上傳…', '0%');
  syncPickLock(pid);
  return s;
}
function endUpload(s, how = '', text = '') {
  if (!s) return;
  s.end();
  if (s.dock && !s.dock.ended) { if (how === 'done') s.dock.done(text); else if (how === 'fail') s.dock.fail(text); else s.dock.close(text); }
  syncPickLock(s.pid);
}
/** 浮動進度條或第 1 步卡片上的「取消上傳」：停掉這次上傳的所有請求（含邊傳邊辨識的小段），清掉雲端未完成的分段 */
async function cancelUpload(pid) {
  const s = uploads.get(pid);
  if (s && s.dock) s.dock.pending('正在取消…');
  trace('使用者取消上傳');
  if (s) await uploads.cancel(pid);
  const pj = current && current.id === pid ? current : await projects.get(pid);
  try { await dropLive(pid, '（使用者）取消上傳'); } catch { /* 略過 */ }
  if (pj) {
    try { await abandonCloudUpload(pj); } catch { /* 之後由後端清理 */ }
    const c = pj.audio && pj.audio.cloud;
    if (c && c.state !== 'done') { Object.assign(c, { state: 'cancelled', uploadId: '', sent: 0, error: '', updatedAt: Date.now() }); try { await projects.save(pj); } catch { /* 略過 */ } }
  }
  if (s && s.dock) s.dock.close('已取消上傳', 1400);
  syncPickLock(pid);
  toast('已取消上傳。本機原檔仍保留：可以按「重新上傳」，或換一個錄音檔。');
  if (current && current.id === pid && /\/(audio|transcript)$/.test(location.hash)) route();
}
/** 小段邊傳邊辨識期間：浮動進度條顯示小段的狀態（整個原檔排在小段後面傳） */
function followLiveInDock(s) {
  const paint = () => { if (s.cancelled || s.phase !== 'live' || !s.dock) return; const t = liveText(s.pid); s.dock.pending(t || '正在把錄音切成小段，邊傳邊辨識…'); };
  const off = onLiveChange(pid => { if (pid !== s.pid) return; if (s.cancelled || s.phase !== 'live') { off(); return; } paint(); });
  paint();
}
/** 開始或接續把原檔傳到雲端。上傳在這頁之外繼續（換頁、切到別的 App 都只是暫停），回來會從中斷處接著傳。 */
function resumeCloud(pj, { manual = false, session = null } = {}) {
  const c = pj && pj.audio && pj.audio.cloud;
  if (!c || c.state === 'done') { if (session) endUpload(session); return; }
  if (isUploading(pj.id)) { if (session) endUpload(session, 'fail', '上一次上傳還在停止中，請稍後按「繼續上傳」'); return; }
  if (manual) { c.error = ''; c.state = 'uploading'; }
  trace(`開始上傳原檔 ${c.name} ${c.size}B 已傳 ${c.sent || 0}B`);
  // 浮動進度條（含「取消上傳」）：不管頁面捲到哪、切到哪個步驟都看得到
  const s = session || uploads.get(pj.id) || beginUpload(pj.id, c.name, c.size);
  if (!s || s.cancelled) return;
  s.setPhase('uploading');
  const dock = s.dock;
  dock.label('上傳原檔：' + (c.name || '錄音'));
  dock.restart();
  if (c.sent > 0) dock.set(c.sent, c.size); else dock.pending('連線中…', '0%');
  const off = onUploadState(pj.id, cl => {
    if (!cl || s.cancelled) { if (s.cancelled) off(); return; }
    if (cl.state === 'done') { off(); endUpload(s, 'done', '上傳完成，大小已核對'); }
    else if (cl.state === 'error' || cl.state === 'paused') { off(); endUpload(s, 'fail', cl.state === 'paused' ? '已暫停，可按「繼續上傳」' : (cl.error || '上傳中斷')); }
    else { dock.set(cl.sent || 0, cl.size); if (cl.state === 'waiting') dock.text(cloudStatusText(cl)); else if (cl.state === 'verifying') dock.text('已傳完，正在核對雲端的檔案…'); }
  });
  const ac = new AbortController();
  s.onCancel(() => { ac.abort(); stopOriginalUpload(pj.id); });
  startCloudUpload(pj, { ensureMeeting, signal: ac.signal }).then(() => {
    trace('原檔上傳完成並核對');
    toast('原檔已上傳到雲端，大小已核對');
    return autoTranscribe(pj);
  }).catch(e => {
    if (e && (e.cancelled || e.name === 'AbortError')) return;
    trace('原檔上傳停止：' + ((e && e.message) || e));
    console.warn('原檔上傳停止', e);
  });
  enqueueSync({ type: 'origup', projectId: pj.id }).catch(() => {});
}
/** 上傳完成就自動開始轉逐字稿（後端處理）；已經有逐字稿或後端已在處理就不動 */
async function autoTranscribe(pj) {
  if (pj && relinkLive(pj)) { try { await projects.save(pj); } catch { /* 略過 */ } }
  if (!pj || pj.pipeline || !cloudSourceOf(pj)) return;
  if (liveBusy(pj.id) || liveChunksOf(pj.id, 'rec') || liveChunksOf(pj.id, 'file')) return;   // 這段錄音已經用小段交給後端了，不要整檔再辨識一次
  if (['raw', 'clean', 'correct', 'para'].some(st => (pj.stages && pj.stages[st] || []).some(hasStageText))) return;
  const sec = Number(pj.audio && pj.audio.duration) || 0;
  if (sec > 0 && sec < MIN_AUTO_SEC) {
    trace(`錄音只有 ${Math.round(sec)} 秒，不自動辨識`);
    toast(`這段錄音只有 ${Math.max(1, Math.round(sec))} 秒，不會自動辨識（可能是誤錄）。要辨識請到第 2 步按「開始轉逐字稿」；誤錄的可以刪除。`, 'err');
    return;
  }
  try {
    if (!await requireApprovedUser()) return;
    const r = await startOrigPipeline(pj, { auto: true });
    if (!r) return;
    trace('已自動開始轉逐字稿');
    toast('已自動開始轉逐字稿（由後端處理）：可以離開，做完會用 LINE 通知你');
  } catch (e) {
    if (e && e.code === 'already_running' && e.data && e.data.id && !pj.pipeline) { // 後端其實已經在處理：接上那一條，不要當成失敗
      pj.pipeline = { id: e.data.id, at: Date.now(), n: (pj.audio && pj.audio.chunks || []).length, orig: true };
      try { await projects.save(pj); } catch { /* 略過 */ }
      trace('後端已在處理這段錄音，接上進度');
      if (current && current.id === pj.id && /\/(audio|transcript)$/.test(location.hash) && !window.__picking) route();
      return;
    }
    console.error(e);
    trace('自動轉逐字稿沒有開始：' + errText(e));
    pj.lastPipeline = { status: 'error', error: '自動轉逐字稿沒有開始：' + errText(e), at: Date.now() };
    try { await projects.save(pj); } catch { /* 略過 */ }
    toast('自動轉逐字稿沒有開始：' + errText(e) + '。可到第 2 步按「開始轉逐字稿」再試。', 'err');
  }
  if (current && current.id === pj.id && /\/(audio|transcript)$/.test(location.hash) && !window.__picking) route();
}
/** 畫面回到前景或恢復連線：目前這場若有沒傳完的原檔，自動接續 */
function resumeCurrentCloud() {
  const pj = current;
  if (!pj || !pj.audio || !pj.audio.cloud || !needsResume(pj)) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  resumeCloud(pj);
}
/** 原檔上傳狀態卡：進度條、暫停／繼續。自己訂閱上傳進度，畫面離開後自動停止更新。 */
const shareAudioState = new Map();
const CLOUD_STAGE_NAMES = ['逐字辨識', '去贅字', '用字與經文校正', '分段'];
const cloudStageNo = c => (c.stage === 'raw' || c.stage === 'rawwait') ? 0 : c.stage === 'clean' ? 1 : c.stage === 'correct' ? 2 : c.stage === 'para' ? 3 : 4;
/** 目前在哪一階段（0～3；4＝收尾）與這一階段的百分比 */
function cloudStageOf(v) {
  const ch = (v && v.chunks) || [];
  if (!ch.length) return { cur: 0, pct: 0, prep: true };
  const cur = Math.min(...ch.map(cloudStageNo));
  if (cur >= 4) return { cur: 4, pct: 100 };
  const prep = v.prep && v.prep.status !== 'done' && cur === 0 && ch.every(c => c.stage === 'raw');
  const pct = prep ? (v.prep.size > 0 ? Math.floor((v.prep.sent || 0) / v.prep.size * 100) : 0)
    : Math.floor(ch.filter(c => cloudStageNo(c) > cur).length / ch.length * 100);
  return { cur, pct, prep };
}
function cloudStatusPct(v) { const s = cloudStageOf(v); return s.cur >= 4 ? 100 : s.pct; }
/** 有段落在等 Google 冷卻（或排隊領號）時的倒數說明：「等待 Google 冷卻 42 秒後自動繼續（第 3/12 段）」；沒有就回空字串 */
function cooldownLine(v) {
  if (!v || !v.chunks) return '';
  const ws = v.chunks.filter(c => c.waitUntil > v.now);
  if (!ws.length) return '';
  const c = ws.reduce((a, b) => (b.waitUntil < a.waitUntil ? b : a));
  const rem = (c.waitUntil - v.now) / 1000 - (Date.now() - (v._rx || Date.now())) / 1000;
  if (rem <= 0) return '';
  return waitText(c, rem, c.i, v.chunks.length);
}
function cloudStatusLine(v, p) {
  if (!v) return '後端處理中…正在查詢進度';
  const s = cloudStageOf(v);
  const el = '・已 ' + fmtElapsed(Math.max(0, ((v.now || Date.now()) - (v.createdAt || (p.pipeline && p.pipeline.at) || Date.now())) / 1000));
  if (s.cur >= 4 && v.quoteAuto && v.status === 'running' && v.quoteAuto.pending > 0) return `逐字稿每一段都做好了・正在自動核對宣讀的書報 ${v.quoteAuto.checked}/${v.quoteAuto.total} 處${el}`;
  if (s.cur >= 4) return '全部做完，正在收尾' + el;
  const cd = cooldownLine(v);
  const eta = etaText(pipelineEtaSec(v));   // 照到目前為止的速度估「大約還要幾分鐘」；太早估不準時不顯示
  return `階段 ${s.cur + 1}/4・${CLOUD_STAGE_NAMES[s.cur]}${s.prep ? '（把雲端原檔交給 AI）' : ''} ${s.pct}%${el}${eta ? '・' + eta : ''}${cd ? '・' + cd : ''}`;
}
function cloudCard(p) {
  const box = h('div.cloudbox');
  const born = Date.now();
  let pr = null, shown = '';
  const render = () => {
    const c = p.audio && p.audio.cloud;
    box.replaceChildren(); pr = null; shown = c ? c.state : '';
    if (!c) return;
    if (c.state === 'done') {
      const st = p.pipeline ? '逐字稿：後端處理中' : (p.lastPipeline && p.lastPipeline.status === 'error') ? '逐字稿：上次沒有做完' : (p.stages && (p.stages.para || []).some(hasStageText)) ? '逐字稿：已完成' : '';
      if (st && /\/audio$/.test(location.hash)) box.append(h('div.cloudline', null, h('a.link', { href: `#/p/${p.id}/transcript` }, st + '，查看 ›')));
      box.append(h('div.cloudline', null, h('span.chip.ok', null, '已上傳✓'), ' ', h('span.muted', null, `原檔 ${fmtBytes(c.serverSize || c.size)} 已存到雲端，大小已核對。後端會直接用這個原檔做逐字稿。`)));
      return;
    }
    if (c.state === 'paused' || c.state === 'error' || c.state === 'cancelled') {
      box.append(h('div.notice.warn', null, cloudStatusText(c),
        h('div.row.wrap', { style: { marginTop: '8px' } },
          h('button.btn.sm.primary', { type: 'button', onclick: () => { resumeCloud(p, { manual: true }); render(); } }, c.state === 'cancelled' ? '重新上傳' : '繼續上傳'))));
      return;
    }
    // 0.46.9：進度只留畫面下方的浮動進度條；0.50.0：浮動條裏也有「取消上傳」，這裏保留一個
    pr = { set() {} };
    const live = liveBusy(p.id) && !isUploading(p.id);
    box.append(h('div.row.wrap.cloud-up', null,
      h('span.muted', null, live ? '正在把錄音切成小段，邊傳邊辨識；整個原檔排在後面上傳。進度顯示在畫面下方。' : '正在上傳原檔，進度顯示在畫面下方的浮動條。'),
      h('button.btn.sm', { type: 'button', onclick: ev => { ev.currentTarget.disabled = true; ev.currentTarget.textContent = '取消中…'; cancelUpload(p.id); } }, '取消上傳')));
    box.append(h('div.hint', null, '可以切換到別的網頁或 App；回到這裏會從中斷處接著傳。手機若在背景被系統暫停，回來後會自動續傳。'));
  };
  const off = onUploadState(p.id, (c, running) => {
    if (!box.isConnected && Date.now() - born > 3000) { off(); return; }
    if (running && running !== p) adoptUploadState(p, running);
    const cur = p.audio && p.audio.cloud;
    if (!cur) return;
    if (cur.state !== shown || !pr) render();
    else pr.set(cloudPercent(cur) / 100, cloudStatusText(cur));
  });
  render();
  return box;
}

/* ---------- ② 錄音逐字稿 ---------- */
function tabAudio(body, mode = 'audio') {
  const p = current; const s = settings.get();
  let vStage = null, vChunk = 0, vDiff = false;
  let viewerDraft = null;
  let viewerSwitch = Promise.resolve();
  // 選檔／拖放的入口：一收到檔案就先出聲、留紀錄；任何沒接住的錯誤都顯示出來，不會靜悄悄沒反應
  const pickSafe = async (f, via) => {
    if (!f) return;
    trace(`${via}：${f.name} ${f.size}B type=${f.type || '?'}`);
    toast(`已收到「${f.name}」（${fmtBytes(f.size)}），正在準備…`);
    try {
      if (current && current.sample) {
        await modal('這是範例', '範例的每一步都已經做好，可以直接看結果、匯出。要處理自己的錄音，請回首頁按「選擇錄音檔」。');
        return;
      }
      if (!isApprovedUser()) {
        window.__pendingAudio = f;
        const ok = await requireApprovedUser();
        if (!ok) {
          toast('已選好錄音檔。請先登入並等管理者核准，核准後再回到這裏或把檔案拖進來。');
          return;
        }
      }
      await pick(f);
    }
    catch (e) { console.error(e); trace('選檔失敗：' + ((e && e.message) || e)); toast('處理錄音失敗：' + errText(e), 'err'); }
    finally { window.__pendingGoNext = false; }
  };
  // 0.56.0：一次選好幾個檔：同一場會議的多支錄音，先在這台裝置上合併（js/multi-ui.js），不會自動轉寫
  const pickMany = async (files, skipped = []) => {
    if (skipped.length) toast(`「${skipped[0].name}」不是錄音或影片檔，沒有加入。`, 'err');
    if (p.sample) return modal('這是範例', '要處理自己的錄音，請回首頁按「選擇錄音檔」。');
    if (window.__picking || uploads.active(p.id) || p.pipeline) { toast('這場的錄音正在上傳或辨識，做完或取消後再合併。', 'err'); return; }
    if (!isApprovedUser() && !await requireApprovedUser()) return;
    if (p.multi && !await confirmBox('重新選這場的錄音？', '先前那一組原始錄音會從這台裝置的網站資料移除；目前的逐字稿和錄音先不會動。', '重新選')) return;
    const mod = await import('./multi-audio.js');
    if (p.multi) await mod.dropMulti(p);
    p.multi = mod.newMulti(); await save();
    window.__pendingMulti = { pid: p.id, files };
    route();
  };
  const skippedFiles = (fs, ev, skipped) => {
    if (fs && fs[0]) return false;
    if (skipped && skipped.length) { trace('略過不支援的檔案：' + skipped.map(x => x.name).join('、')); toast(`「${skipped[0].name}」不是錄音或影片檔，沒有上傳。支援 mp3、m4a、wav、aac、ogg、flac、mp4、webm…`, 'err'); }
    return true;
  };
  const audioPickId = nextFileInputId('step-audio');
  const input = h('input.file-inv', { type: 'file', accept: pickerAccept(), id: audioPickId, multiple: true, 'data-upload-pick': '1', disabled: uploads.active(p.id), onchange: () => { const { ok, skipped } = onlyMedia(input.files); input.value = ''; if (ok.length > 1) { pickMany(ok, skipped); return; } if (!ok[0] && skipped.length) { toast(`「${skipped[0].name}」不是錄音或影片檔，沒有處理。`, 'err'); return; } pickSafe(ok[0], '選檔'); } });
  const compress = { checked: true }; // 本機壓縮只剩「高品質降噪」與無法直傳時使用
  // 雲端加強辨識（選用）：錄音一律直接上傳原檔；現場吵雜時勾選，後端交給 AI 時會請它專心聽講者、忽略背景，並多想一下。不改音檔本身
  let quality = readAudioQuality(typeof localStorage !== 'undefined' ? localStorage : null);
  const enhance = h('input', { type: 'checkbox', checked: p.audio ? !!p.audio.enhance : quality === 'hq', onchange: async () => {
    quality = writeAudioQuality(enhance.checked ? 'hq' : 'fast', typeof localStorage !== 'undefined' ? localStorage : null);
    if (p.audio && p.audio.mode !== 'text') { p.audio.enhance = enhance.checked; await save(); }
  } });
  const ENHANCE_TIP = '勾選後，後端把錄音交給 AI 聽寫時，會特別請它專心聽講台上講話的人、忽略冷氣、回音、會眾和音樂聲，聽不清楚的地方標「（聽不清）」而不是亂猜，並讓它多想一下（會慢一點）。這不是把音檔本身降噪：錄音檔不會被改動，也不在你的裝置上處理。';
  const qBox = h('div.qbox', null,
    h('label.qopt.on', null, enhance,
      h('span', null,
        h('span.qopt-title', null, h('b', null, '雲端加強辨識（現場較吵雜時勾選）'),
          h('button.qhelp', { type: 'button', title: ENHANCE_TIP, 'aria-label': '說明', onclick: ev => { ev.preventDefault(); ev.stopPropagation(); toast(ENHANCE_TIP); } }, '?')),
        h('small.qtip', null, '選用・由後端 AI 處理，不在裝置上降噪'))),
    processBox());
  let uploadOriginal = !!(p.audio && p.audio.uploadOriginal); // 高品質降噪時是否另傳原檔（舊設定，保留）
  const prog = h('div'); const info = h('div.ainfo');
  // 本機處理後的錄音（壓縮檔）上傳到雲端：狀態會留在錄音卡上，成功或失敗都看得到
  const startShare = () => {
    shareAudioState.set(p.id, { state: 'uploading' });
    if (info.isConnected) showInfo();
    toast('正在把錄音上傳到雲端，分享給一起配搭的人…');
    const fin = (state, error = '') => { shareAudioState.set(p.id, { state, error }); if (info.isConnected) showInfo(); };
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { enqueueSync({ type: 'audio', projectId: p.id }); fin('queued'); return; }
    runShareAudioUploads(p, {
      uploadMeetingFile, blobs, FileCtor: File, saveProject: save,
      markCompressed: markAudioSynced, markOriginal: markOrigAudioSynced,
    }).then(uploaded => { trace('錄音已上傳雲端'); toast(uploadSuccessText(uploaded)); fin('done'); }).catch(e => {
      if (isTransientNetError(e) || isNetworkError(e)) { enqueueSync({ type: 'audio', projectId: p.id }); fin('queued'); }
      else { trace('分享錄音失敗：' + e.message); toast('分享錄音失敗：' + e.message, 'err'); fin('error', e.message); }
    });
  };
  /** 錄音卡上的雲端狀態列（本機處理路線；直傳原檔路線用 cloudCard） */
  const localCloudLine = () => {
    const a = p.audio; const st = shareAudioState.get(p.id) || {};
    const row = (chip, text, btn) => h('div.cloudline', { style: { marginTop: '6px' } }, chip, ' ', h('span.muted', null, text), btn ? h('div.row.wrap', { style: { marginTop: '6px' } }, btn) : null);
    if (!p.collab || !p.serverId) return row(h('span.chip', null, '錄音只在這台裝置'), '這場是私密聚會，在這台裝置上處理的錄音不會上傳（綱要與逐字稿會備份到後端）。要分享給一起配搭的人，請到下方「誰可以看見」選公開協作。');
    if (st.state === 'uploading') return row(h('span.chip', null, '上傳中…'), '正在把處理好的錄音傳到雲端，請不要關閉本頁。');
    if (a && a.shareConfirmed && st.state !== 'error') return row(h('span.chip.ok', null, '已上傳✓'), '處理後的錄音已存到雲端，一起配搭的人可以在檔案清單看到。');
    if (st.state === 'queued') return row(h('span.chip.warn', null, '等待網路'), '已排入上傳，恢復連線後會自動傳到雲端。');
    return row(h('span.chip.warn', null, st.state === 'error' ? '上傳失敗' : '尚未上傳'), st.state === 'error' ? st.error : '這段錄音還沒傳到雲端。',
      h('button.btn.sm.primary', { type: 'button', onclick: ev => { ev.preventDefault(); ev.stopPropagation(); startShare(); } }, '立即上傳'));
  };
  const lazyHistory = () => { const s = h('div'); import('./multi-ui.js').then(({ multiHistory }) => { const el = multiHistory(p, { onReopen: () => route() }); if (el) s.append(el); }).catch(() => {}); return s; };
  const showInfo = () => {
    info.replaceChildren();
    // 稍早畫出來的「網頁錄音」那一列：錄音併進下面這張卡片後就收起來（選檔後只重畫這張卡片，不會整頁重畫）
    for (const el of body.querySelectorAll('.recinfo')) el.style.display = audioComesFromRecording(p) ? 'none' : '';
    if (!p.audio) return;
    const a = p.audio;
    const stats = a.textOnly ? `逐字稿 ${a.chunks.length} 段` : a.cloud ? `${fmtBytes(a.size)}・${fmtTime(a.duration)}` : (localAudioStatsText(a) || `${fmtBytes(a.size)}・${fmtTime(a.duration)}・${a.chunks.length} 段`);
    const reassure = compressReassureText(a);
    // 這段錄音就是網頁錄的那一段：只顯示這一張卡片，下載／重新處理／刪除都放在這裏（原本同一段錄音會出現兩張卡片、兩個刪除）
    const fromRec = audioComesFromRecording(p);
    info.classList.add('ainfo');
    const noX = fromRec || !!a.textOnly;   // 只有文字（錄音不在這台）：沒有東西可以「從這台移除」
    info.classList.toggle('has-x', !noX);
    const clearLocal = async ev => {
      ev.preventDefault(); ev.stopPropagation();
      const hasWork = p.stages && Object.keys(p.stages).length;
      if (!await confirmBox('移除這台裝置上的錄音？', hasWork
        ? '這段錄音和目前的逐字稿會從這台裝置移除，你可以重新選檔。雲端上一起配搭的人分享的檔案不會一併刪除，若要刪請到上面清單按 ✕。'
        : '這段錄音會從這台裝置移除，你可以重新選檔。雲端上一起配搭的人分享的檔案不會一併刪除，若要刪請到上面清單按 ✕。', '移除')) return;
      await abandonCloudUpload(p);
      for (const k of p.blobKeys || []) { try { await blobs.remove(k); } catch {} }
      p.blobKeys = [];
      p.audio = null;
      p.audioRemovedAt = Date.now();   // 0.50.0：明確移除（存檔合併時不會把舊錄音補回來）
      p.stages = {};
      p.corrections = [];
      p.quotes = [];
      p.translation = null;
      p.analysis = null;
      await save();
      toast('已從這台裝置移除錄音，可以重新選檔');
      route();
    };
    info.append(
      noX ? null : h('button.file-x', { type: 'button', title: '移除這台裝置上的錄音', 'aria-label': '移除這台裝置上的錄音', onclick: clearLocal }, FILE_X),
      h('div', null, fromRec ? icon('microphone') : null, h('b', null, a.name), '　' + stats,
      a.textOnly ? h('span.chip', null, '文字已從後端載回') : a.mode === 'text' ? h('span.chip.ok', null, '來自網址') : a.cloud ? h('span.chip.ok', null, '原檔直傳') : a.mode === 'whole' ? h('span.chip', null, '未壓縮（整檔）') : h('span.chip.ok', null, '已處理並存在這台裝置')),
      a.textOnly ? h('div.muted', null, '逐字稿在第 2 步，可以直接閱讀、校對、匯出。這台裝置沒有這場的錄音：要邊聽邊校對或重做某一段，請用當初上傳或錄音的那台裝置；也可以在下面重新選同一個錄音檔（會重新辨識）。') : null,
      reassure ? h('div.muted', null, reassure) : null,
      a.note ? h('div.muted', null, icon('headphones'), a.note) : null,
      a.cutInfo && a.cutInfo.length ? h('div.muted', null, icon('notes'), '切點：', a.cutInfo.join('；')) : null,
      a.cloud ? cloudCard(p) : a.textOnly ? null : localCloudLine(),
      /_合併錄音\.m4a$/.test(a.name || '') || p.multi ? lazyHistory() : null,
      fromRec ? recActions(p.recording) : null);
  };
  // 網頁錄的原始錄音：可下載、可重新處理，也可刪除（含已上傳到公開協作的這一檔）
  async function removeWebRecording(ev) {
    const btn = ev && ev.currentTarget;
    if (btn) btn.disabled = true;
    try {
      const result = await deleteWebRecording(p, {
        blobs,
        saveProject: () => save(),
        api,
        user: currentUser(),
        files: p._files || [],
        stopUpload: abandonCloudUpload,
        confirm: async ({ title, body, ok }) => confirmBox(title, body, ok),
      });
      if (result.cancelled) return;
      if (!result.ok) { toast(result.reason || '沒有可刪的網頁錄音', 'err'); return; }
      try { await dropLive(p.id); } catch { /* 略過 */ }
      const failed = result.cloud && result.cloud.failed || [];
      const skipped = result.cloud && result.cloud.skipped || [];
      if (failed.length || skipped.length) toast('已從這台裝置刪除這段網頁錄音，但雲端那一檔沒有刪掉：' + (failed[0] && failed[0].message || '沒有權限或暫時連不上。可請管理者到檔案清單刪除。'), 'err');
      else toast('已刪除這段網頁錄音');
      route();
    } catch (e) {
      toast('刪除失敗：' + errText(e), 'err');
    } finally { if (btn) btn.disabled = false; }
  }
  const recGaps = r => (r.gaps && r.gaps.length ? h('span.muted', null, `（在 ${r.gaps.map(fmtTime).join('、')} 曾被系統中斷，中間沒錄到）`) : null);
  /** 網頁錄音的三個動作：下載、（重新）處理、刪除 */
  function recButtons(r) {
    return h('span.row.wrap', null,
      h('button.btn.sm', { type: 'button', onclick: ev => withBusy(ev.currentTarget, '正在準備完整錄音…', () => downloadRecording(p)) }, '⬇ 下載完整錄音'),
      h('button.btn.sm', { type: 'button', onclick: ev => withBusy(ev.currentTarget, '正在準備錄音…', async () => {
        const b = await blobs.get(r.key); if (!b) return toast('原始錄音已不在這台裝置', 'err');
        const f = new File([b], r.name, { type: b.type || 'audio/webm' }); f._duration = r.duration; f._recKey = r.key; await pick(f);
      }) }, p.audio ? '↻ 重新處理錄音' : '▶ 處理這段錄音'),
      h('button.btn.sm.danger', { type: 'button', title: '刪除這段網頁錄音', onclick: ev => removeWebRecording(ev) }, '刪除'));
  }
  /** 併進錄音卡片裏的那一列（同一段錄音不再另外顯示一張「網頁錄音」卡） */
  function recActions(r) { return h('div.recacts', null, recGaps(r), recButtons(r)); }
  const recInfo = () => {
    const r = p.recording; if (!r) return null;
    if (audioComesFromRecording(p)) return null;   // 已併進上面的錄音卡片
    return h('div.recinfo', null,
      h('span', null, '網頁錄音：', h('b', null, r.name), `　${fmtBytes(r.size)}・${fmtTime(r.duration)}`, recGaps(r)),
      recButtons(r));
  };
  /** 邊錄邊傳的狀態：幾段傳了、幾段還存在這台裝置等網路（自動更新；沒有邊錄邊傳就不顯示） */
  const liveInfo = () => {
    const box = h('div.recinfo.liveinfo', { hidden: true });
    const paint = () => {
      const s = liveSession(p.id);
      const t = s ? liveText(p.id) : '';
      box.hidden = !t;
      if (!t) return;
      const left = s.segs.filter(x => x.st === 'local').length;
      box.replaceChildren(h('span', null, '', t),
        left && (s.waiting || !navigator.onLine) ? h('button.btn.sm', { type: 'button', onclick: ev => withBusy(ev.currentTarget, '正在重試…', async () => { await liveQueue.kick(); paint(); }) }, '現在重試') : null);
    };
    const off = onLiveChange(pid => { if (pid !== p.id) return; if (!box.isConnected) { off(); return; } paint(); });
    const onNet = () => { if (!box.isConnected) { removeEventListener('online', onNet); removeEventListener('offline', onNet); return; } paint(); };
    addEventListener('online', onNet); addEventListener('offline', onNet);
    paint();
    return box;
  };
  if (relinkLive(p)) save();
  showInfo();
  if (p.audio && p.audio.cloud && needsResume(p) && !liveBusy(p.id)) setTimeout(resumeCurrentCloud, 150);
  async function pick(file) {
    if (!file) return;
    if (window.__picking || uploads.active(p.id)) { toast('這段錄音正在上傳或處理中，進度在畫面下方；要換檔請先按「取消上傳」。'); return; }
    // 0.50.0：還沒做任何事（讀長度、存檔、連線）之前，就同步畫出畫面下方的浮動進度條（含「取消上傳」），也同時鎖住選檔
    const sess = beginUpload(p.id, file.name, file.size);
    try { return await pickInner(file, sess); }
    finally { if (sess && sess.phase === 'preparing' && !sess.cancelled && uploads.get(p.id) === sess) endUpload(sess); }
  }
  async function pickInner(file, sess) {
    if (!await canRun()) return;
    if (sess.cancelled) return;
    sess.dock.pending('正在讀取錄音長度…', '0%');
    { const nm = autoMeetingName(p, { fileName: file.name }); if (nm) { p.name = nm; await save(); const hd = document.querySelector('h1.ptitle'); if (hd) hd.textContent = nm; } }   // 0.46.5：錄音檔名帶特會名稱、篇數就自動取名
    if (file._liveFresh) { /* 剛錄完、邊錄邊傳過：只是把整個原檔附上去，不會清掉逐字稿，不必問 */ }
    else if (hasDownstreamWork(p) && !await confirmBox(PREPARE_WIPE_TITLE, PREPARE_WIPE_BODY, PREPARE_WIPE_OK)) return;
    else if (p.audio && Object.keys(p.stages || {}).length && !await confirmBox('換一個音檔？', '換音檔會清除這場聚會目前的逐字稿結果。', '換')) return;
    await yieldPaint();
    let dur = finiteDuration(file._duration);
    try { dur = dur || finiteDuration(await audioDuration(file)); } catch {}
    // 預設直接傳原檔（手機切到別的 App 也不會中斷）；高品質降噪、檔案太大或格式不支援時才在本機處理
    const wantHq = false; // 本機降噪已移除：吵雜錄音改用「雲端加強辨識」
    // 從雲端共享區拿來的錄音（雲端已經有這個檔）：一律直接當成原檔、由後端處理，不在本機解碼或切段
    const sharedCloud = !!(sourceMarksOf(file).serverFileId && p.serverId);
    let route = chooseAudioRoute({ file, hq: wantHq });
    if (sharedCloud && !wantHq) route = { mode: 'original', reason: '' };
    if (route.mode === 'original' && !dur) {
      toast('瀏覽器讀不到錄音長度，改用另一種方式讀取（大檔要一點時間）…');
      dur = finiteDuration(await probeDurationFfmpeg(file));
    }
    if (route.mode === 'original' && !dur) route = { mode: 'local', reason: '讀不到這個錄音的長度，無法直接上傳原檔，改在這台裝置處理（處理時請留在畫面）。' };
    trace(`選檔路線：${route.mode}${route.reason ? '（' + route.reason.slice(0, 30) + '）' : ''}`);
    if (sess.cancelled) return;
    if (route.mode === 'none') { if (route.reason) toast(route.reason, 'err'); return; }
    if (route.mode === 'original') { window.__pendingCleaned = false; return pickOriginal(file, dur, sess); }
    endUpload(sess);   // 改在這台裝置處理：有自己的進度條，處理完才上傳
    if (route.reason) toast(route.reason);
    const ac = new AbortController();
    const isCancel = e => !!(e && (e.name === 'AbortError' || ac.signal.aborted || /已取消/.test(e.message || '')));
    info.replaceChildren(h('div.filemeta', null,
      h('b', null, file.name),
      h('div', null, `${fmtBytes(file.size)}${dur ? '・' + fmtTime(dur) : ''}`),
      h('div.fmt', null, '正在這台裝置處理（轉檔、壓縮、切段），請留在這個畫面；下方會顯示目前的步驟和進度。'),
      h('div.row', { style: { marginTop: '8px' } }, h('button.btn.sm', { type: 'button', onclick: () => { ac.abort(); toast('已取消處理'); } }, '取消'))));
    trace(`本機處理：${file.name} ${fmtBytes(file.size)}`);
    const dock = progressDock('處理錄音：' + file.name, 0, { delay: 0, verb: '已處理' });
    const pr0 = progress(prog, { onCancel: () => ac.abort() }); await busyStart(); window.__picking = true;
    // 進度同步顯示在下方進度列與畫面右下角的進度圈
    let toOriginal = '';
    const pr = {
      set: (v, t) => { pr0.set(v, t); dock.set(Math.round(v * 1000), 1000); dock.text(String(t || Math.round(v * 100) + '%').slice(0, 60)); },
      done: t => { pr0.done(t); dock.done('處理完成'); },
      fail: t => { pr0.fail(t); dock.fail('處理失敗'); },
      remove: () => { pr0.remove(); dock.done(toOriginal ? '改傳原檔' : '已取消'); },
    };
    try { prog.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch { /* 舊瀏覽器 */ }
    try {
      await abandonCloudUpload(p);
      await dropLive(p.id);
      window.__pendingCleaned = false;
      try {
        await prepareAudio(p, file, { compress: compress.checked, enhance: false, onProgress: (v, t) => pr.set(v, t), signal: ac.signal });
      } catch (e) {
        if (isCancel(e)) throw e;
        const why = errText(e) + (ffTail() ? '（' + ffTail().slice(0, 120) + '）' : '');
        trace('本機處理失敗：' + why);
        console.warn('本機降噪／壓縮失敗', e);
        // 本機處理失敗：能直接傳原檔就改傳原檔（由後端處理，不經本機），不再用舊的整檔分段流程
        if (dur && chooseAudioRoute({ file }).mode === 'original') throw Object.assign(new Error('改傳原檔'), { toOriginal: why });
        if (!compress.checked) throw e;
        toast('本機壓縮失敗，改成把整個錄音上傳給 AI 辨識。原因：' + why.slice(0, 100), 'err');
        await prepareAudio(p, file, { compress: false, enhance: false, onProgress: (v, t) => pr.set(v, t), signal: ac.signal });
        p.audio.note = '（本機壓縮失敗，改傳整個原檔給 AI 辨識。原因：' + why.slice(0, 160) + '）';
        await save();
      }
      if (ac.signal.aborted) throw Object.assign(new Error('已取消處理'), { name: 'AbortError' });
      const extra = window.__pendingAudioNote;
      window.__pendingAudioNote = '';
      if (extra && p.audio) { p.audio.note = [extra, p.audio.note].filter(Boolean).join(' '); await save(); }
      if (p.audio) { p.audio.uploadOriginal = uploadOriginal; await save(); }
      // 公開協作的聚會：預設分享壓縮檔（時長與原檔相同）；勾選才再傳原檔。從共享區拿來的不重複上傳。
      if (p.serverId && p.collab && !extra) startShare();
      const n = p.audio.chunks.length;
      pr.done(`音檔處理完成，已切成 ${n} 段`);
      showInfo();
      refreshStepbar(p, 'audio');
    } catch (e) {
      if (e && e.toOriginal) toOriginal = e.toOriginal;
      else if (isCancel(e)) { pr.remove(); showInfo(); }
      else { console.error(e); trace('處理失敗：' + errText(e)); pr.fail('處理失敗：' + errText(e) + '（可以按「處理這段錄音」再試一次）'); }
    } finally { busyEnd(); input.value = ''; window.__picking = false; }
    if (toOriginal) {
      pr.remove();
      toast('本機轉檔或壓縮沒有成功，改為直接上傳原檔（由後端處理）。原因：' + toOriginal.slice(0, 100), 'err');
      window.__pendingCleaned = false;
      await pickOriginal(file, dur);
    }
  }

  /** 原檔直傳：選好立刻顯示「已附加」與進度，原檔存在這台裝置，再分段上傳到雲端；斷線、換頁、重新整理都能接續 */
  async function pickOriginal(file, dur, sess = null) {
    if (window.__picking) return;
    if (!sess) {
      sess = beginUpload(p.id, file.name, file.size);
      if (!sess) { toast('這段錄音正在上傳，進度在畫面下方；要換檔請先按「取消上傳」。'); return; }
    }
    window.__picking = true;
    sess.dock.pending('正在存到這台裝置，準備上傳…', '0%');
    trace(`直傳原檔：${file.name} ${fmtBytes(file.size)} ${dur ? Math.round(dur) + 's' : '未知長度'}`);
    info.replaceChildren(h('div.filemeta', null,
      h('b', null, file.name),
      h('div', null, `${fmtBytes(file.size)}${dur ? '・' + fmtTime(dur) : ''}`),
      h('div.fmt', null, '已附加，正在存到這台裝置並準備上傳原檔…')));
    prog.replaceChildren();
    try { info.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch { /* 舊瀏覽器 */ }
    const pr = progress(prog, { text: '正在準備上傳原檔…' });
    pr.set(0.02, '正在準備上傳原檔…');
    try {
      await yieldPaint();
      await abandonCloudUpload(p);
      const marks = sourceMarksOf(file);
      const linked = marks.serverFileId && p.serverId ? { fileId: marks.serverFileId, size: marks.serverSize, sha256: marks.serverSha256 } : null;
      const liveRec = file._liveFresh && !linked ? liveChunksOf(p.id, 'rec') : null;
      if (!liveRec) await dropLive(p.id);   // 換了別的錄音：先前邊錄邊傳的那一條作廢
      if (sess.cancelled) return;
      const { kept } = await attachOriginalAudio(p, file, { duration: dur, linked, live: liveRec });
      relinkLive(p);
      if (sess.cancelled) { if (p.audio && p.audio.cloud && p.audio.cloud.state !== 'done') { p.audio.cloud.state = 'cancelled'; await save(); } return; }
      if (window.__pendingAudioNote) { p.audio.note = window.__pendingAudioNote; window.__pendingAudioNote = ''; await save(); }
      if (!kept) toast('這台裝置空間不足，沒辦法保存原檔來續傳；這次上傳完成前請不要關閉本頁', 'err');
      pr.remove();
      showInfo();
      refreshStepbar(p, 'audio');
      p.audio.enhance = !!enhance.checked; await save();
      // 已有的錄音檔（m4a／mp3／wav）：先在這台裝置上無損切成小段、邊切邊傳邊辨識；整個原檔排在小段後面傳（重做、播放用）
      let fileLive = null;
      if (!linked && !liveRec && liveEnabled()) { try { fileLive = await startFileLive(p, file, dur); } catch { fileLive = null; } }
      if (sess.cancelled) { if (fileLive && fileLive.ok) await dropLive(p.id, '（使用者）取消上傳'); return; }
      if (fileLive && fileLive.ok) {
        trace(`裝置上切段：${fileLive.n} 段`);
        toast(`已在這台裝置上切成 ${fileLive.n} 小段，邊傳邊辨識；整個原檔會排在後面上傳。`);
        const id = p.id;
        sess.setPhase('live');
        sess.dock.label('上傳錄音（小段先傳）：' + file.name);
        followLiveInDock(sess);
        whenLiveIdle(id).then(async () => {
          if (sess.cancelled) return;
          const pj = (current && current.id === id) ? current : await projects.get(id);
          if (pj && pj.audio && pj.audio.cloud && pj.audio.cloud.state !== 'done') resumeCloud(pj, { manual: true, session: sess });
          else endUpload(sess, 'done', '上傳完成');
        });
      } else if (!linked) resumeCloud(p, { manual: true, session: sess });
      else {
        endUpload(sess, 'done', '雲端已有這個檔');
        // 雲端已有這個檔：直接當成來源，後端取用雲端原檔做逐字稿，不需要再上傳或在本機處理
        window.__pendingGoNext = false;
        toast('已選定這段雲端錄音，自動開始轉逐字稿；不需要再上傳或在本機處理。');
        await autoTranscribe(p);
        location.hash = `#/p/${p.id}/transcript`;
      }
    } catch (e) {
      console.error(e);
      pr.fail('處理失敗：' + errText(e) + '（可以再選一次檔案）');
      endUpload(sess, 'fail', '處理失敗：' + errText(e));
    } finally { input.value = ''; window.__picking = false; syncPickLock(p.id); }
  }

  const stagesBox = h('div.stages'); const viewer = h('div');
  // 後端自動處理的狀態（renderStages 一開始就會用到，要先宣告）
  const ALL = ['raw', 'clean', 'correct', 'para'];
  let pollT = null, lastView = null;
  const STAGE_ZH = { raw: '逐字辨識中', rawwait: '辨識好了，整理中', clean: '去贅字中', correct: '校正中', para: '分段中', done: '✓ 完成', error: '✕ 失敗' };
  const STAGE_W = { raw: 0, rawwait: .2, clean: .25, correct: .5, para: .75, done: 1, error: 1 };
  if (mode === 'audio') {
    if (window.__pendingAudio) { const f = window.__pendingAudio; window.__pendingAudio = null; setTimeout(() => pickSafe(f, '從首頁帶入'), 50); }
    if (p.multi && p.multi.open && !p.sample) {
      const slot = h('div', null, prog, info), box = h('div', null, loadingEl('正在載入合併功能…')); info.replaceChildren(); body.append(box, slot);
      import('./multi-ui.js').then(({ createMultiCard }) => box.replaceChildren(createMultiCard({ p, onLeave: () => route(), onStart: async (f, n) => {
        trace(`多錄音：${n} 支合併後送出 ${f.size}B`);
        window.__pendingGoNext = false; await pick(f);
        return !!(p.audio && p.audio.size === f.size && p.audio.name === f.name);
      } }))).catch(e => { console.error(e); box.replaceChildren(h('p.hint', { role: 'alert' }, '合併功能沒有載入，請確認網路後重新整理。')); });
      return;
    }
    const rec = recording();
    const recHere = rec && rec.pid === p.id;
    const hasAudioNow = !!(p.audio || p.recording);
    const materialCard = () => {
      const isMtg = p.type === 'meeting';
      const have = isMtg ? String(p.meeting?.agenda || '').trim() : String(p.outline?.text || '').trim();
      return h('details.card.helpbox.material-card', { open: !hasAudioNow && !have },
        h('summary', null, h('b', null, isMtg ? '聚會資料（提案、議程）' : '聚會綱目'), have ? h('span.muted', null, `　已放 ${have.length.toLocaleString()} 字`) : null),
        h('p.hint', null, isMtg ? '可以先放會議提案或議程，錄音之後再補。資料會當作「預定議程」，產生歸納總結時照它的架構整理。' : '可以先放聚會綱目，錄音之後再補。放進去的是第 3 步「綱要」，可到那裏編輯。'),
        materialBox({ onAdd: async text => { attachMaterial(p, text); await projects.save(p); route(); } }),
        !isMtg && have ? h('a.btn.sm', { href: `#/p/${p.id}/outline` }, '前往綱要 →') : null);
    };
    if (!recHere && !p.sample) body.append(materialCard());
    body.append(
      recHere ? stepCard('錄音中', '畫面下方的錄音列會一直顯示。可以換頁、切到別的 App；按「結束並處理」後，照選好的處理方式處理。', liveInfo(), qBox)
      : stepCard('錄音', hasAudioNow ? '' : '直接在網頁錄音，或選擇已有的錄音檔。選一次就好：原始錄音直接上傳到雲端（一條進度），上傳中可以切換網頁或別的 App，斷線會自動續傳；上傳完成後會自動開始轉逐字稿（後端處理），做完用 LINE 通知你。現場很吵時可勾選「雲端加強辨識」。',
        // 已經有錄音時，先顯示「現在的狀態」（上傳進度、錄音檔、下一步），選檔與錄音按鈕排在後面：手機上不用往下捲兩個畫面才看得到進度
        recHere ? null : liveInfo(),
        ...(hasAudioNow ? [recInfo(), prog, info] : []),
        (hasAudioNow ? (...k) => h('details.other-ways.redo-audio', null, h('summary', null, '換錄音或改處理方式'), ...k) : (...k) => h('div', null, ...k))(
        qBox,
        h('div.recpick', null,
          recSupported() ? h('button.drop.big.recdrop', { type: 'button', disabled: !!rec, onclick: async () => {
            if (p.audio && Object.keys(p.stages).length && !await confirmBox('重新錄音？', '錄完會取代目前的錄音，並清除這場聚會目前的逐字稿結果。', '錄音')) return;
            if (await canRun() && await recordInto(p)) route();
          } }, h('b', null, icon('microphone'), '直接錄音'), h('span', null, rec ? '另一場聚會正在錄音' : '用這台裝置的麥克風錄；錄完照上面的處理方式')) : null,
          (() => { const zone = h('label.drop.big', { htmlFor: audioPickId, 'data-drop': 'audio', 'data-pick': 'step-audio' }, input, h('b', null, icon('headphones'), p.audio ? '換一個錄音檔' : '選擇錄音檔'), h('span', null, '把檔案拖到這裏，或按此選擇。mp3、m4a、wav、mp4…；2～3 小時、幾百 MB 都可以'));
            bindDropZone(zone, { accept: AUDIO_ACCEPT, onFiles: (fs, ev, sk) => { if (fs.length > 1) pickMany([...fs], sk || []); else if (!skippedFiles(fs, ev, sk)) pickSafe(fs[0], '拖放'); } });
            return zone; })()),
        h('p.hint', null, '可一次選多個檔案，合併同一場會議的錄音。'),
        p.serverId && p.collab ? h('p.hint', null, '這場聚會是公開協作：選好的錄音會直接上傳原檔到雲端，一起配搭的人可以在檔案清單看到，上傳完成會核對大小。') : null,
        urlField({ placeholder: 'YouTube 影片網址，或其他文字、PDF、網頁網址', onSubmit: async url => {
          if (!await canRun()) return;
          const pr = progress(prog); await busyStart();
          try {
            const r = await importUrlInto({ url, prefer: 'transcript', current: p, onProgress: (v, t) => pr.set(v, t) });
            if (r.cancelled) { pr.remove(); return; }
            if (r.many) { location.hash = '#/'; return; }
            pr.done('已載入');
            location.hash = `#/p/${(r.opened || p).id}/${r.target === 'outline' ? 'outline' : 'transcript'}`;
          } catch (e) { pr.fail(e.message); }
          finally { busyEnd(); }
        } }),
        ),
        ...(hasAudioNow ? [] : [recInfo(), prog, info])),
      // 黑板照片、分享設定只放在第 1 步（聚會進行中最常用），其他步驟不重複出現
      p.sample ? null : photoSection(p),
      p.sample ? null : collabSection(p),
      helpBox('進階設定與說明',
        h('ul.tl', null,
          h('li', null, '預設不在手機上壓縮：原始錄音先存在這台裝置，再分成 8MB 一段傳到雲端。每傳完一段都會記下，切到別的網頁、換 App、斷線或重新整理後，回到本站會自動從最後完成的那一段接著傳；上傳完成後雲端會再核對檔案大小與內容。iPhone／iPad 在完全背景時系統會暫停上傳，回到畫面就會續傳。'),
          h('li', null, '辨識用的是雲端上的原檔，由後端交給 AI 依時間區段聽寫，不用留在畫面。單檔上限 512MB；超過、或 AI 不支援的格式（wma、amr 等）會改在這台裝置轉檔壓縮。勾選「雲端加強辨識」時，不改動音檔，而是請 AI 專心聽講者、忽略背景聲音、聽不清楚就標「（聽不清）」，並多想一下（會慢一點）。'),
          h('li', null, '直接錄音：錄的是麥克風原音（不套手機通話的降噪，免得吃掉小聲的話和詩歌），每 5 秒存一次；錄完直接上傳原始錄音去辨識，不在裝置上降噪，原始錄音可以下載。手機放在講台附近、別放口袋，收音最好。'),
          h('li', null, 'Android 用 Chrome 錄音時可以切到別的 App。iPhone 請用 Safari 開本網站錄音；從主畫面圖示打開的版本，切到別的 App 時系統會停掉麥克風，回來會自動接續，但中間那段沒錄到。'),
          h('li', null, '降噪是選用工具，做逐字稿不需要：想另外要一份乾淨的音檔，到上方「工具」→「錄音降噪」。它用 DeepFilterNet3（開源）在這台裝置上跑、不上傳；第一次會下載約 17MB 模型，很舊的手機或瀏覽器不支援時自動改用 RNNoise，2 小時的錄音在手機上可能要十幾到幾十分鐘。'),
          h('li', null, '後端依實際長度把錄音分成最多 10 分鐘的時間區段交給 AI 聽寫（你不用管），某一段結果是空的或異常時，可以只重做那一段，不必重新上傳。'),
          h('li', null, '語音辨識用哪個模型由管理者設定；交通會議一律用能分辨發言者的模型。'))));
    return;
  }
  const __tr = {};
  Object.defineProperties(__tr, {
    p: { value: p, enumerable: true },
    body: { value: body, enumerable: true },
    stagesBox: { value: stagesBox, enumerable: true },
    viewer: { value: viewer, enumerable: true },
    ALL: { value: ALL, enumerable: true },
    pollT: { get: () => pollT, set: value => { pollT = value; }, enumerable: true },
    lastView: { get: () => lastView, set: value => { lastView = value; }, enumerable: true },
    STAGE_W: { value: STAGE_W, enumerable: true },
    STAGE_ZH: { value: STAGE_ZH, enumerable: true },
    viewerDraft: { get: () => viewerDraft, set: value => { viewerDraft = value; }, enumerable: true },
    vDiff: { get: () => vDiff, set: value => { vDiff = value; }, enumerable: true },
    viewerSwitch: { get: () => viewerSwitch, set: value => { viewerSwitch = value; }, enumerable: true },
    vStage: { get: () => vStage, set: value => { vStage = value; }, enumerable: true },
    vChunk: { get: () => vChunk, set: value => { vChunk = value; }, enumerable: true },
  });
  return import('./feature-transcript.js').then(m => m.renderTranscript(__tr));
}
export { autoTranscribe, finishRecording, recordInto, resumeCurrentCloud, tabAudio };

export { runningPipes, cloudCard, cooldownLine, cloudStatusLine, cloudStatusPct };
