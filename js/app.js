// 主恢復信息逐字稿與會議記錄生成器 — 主程式（畫面與流程）
import { icon } from './icons.js';
import { h, toast, todayLocal, modal, confirmBox, promptBox, progress, progressDock, fmtElapsed, busyStart, busyEnd, isBusy, withBusy, liveStatus, busyOn, busyOff, isBtnBusy, fmtBytes, fileToBase64, clearTextBtn, textFieldTools, setNetBanner, clearStaleOfflineBanner, errorSetsOfflineBanner, autosizeTextarea, popMenu } from './ui.js';
import { settings, projects, blobs, onProjectSave, syncQueue, DELETED_KEY, isDeletedId } from './store.js';
import { generateJSON, uploadFile, buildBody, parseJSONLoose, currentTextProvider, currentTextProviderInfo } from './gemini.js';
import { submitJob, getJob, retryJob, deleteJob, jobText, waitText, pipelineApi } from './jobs.js';
import { P } from './prompts.js';
import { outlineToMarkup, mergeOutlineParts, blocksToHtml, paintBlocks, parseTranscript, minutesBlocks, HL } from './doc.js';
import { keepOutlineEssentials } from './outline-parse.js';
import { exportBar } from './export.js';
import { bindProject, publishBlocks } from './publish.js';
import { shareBar } from './share-bar.js';
import { processBox } from './process-box.js';
import { viewPublicList, viewPublicRead } from './public.js';
import { materialBox, MATERIAL_MAX_CHARS } from './material-intake.js';
import { urlField, importUrlInto, piecesFromOutline, createProjectsFromPieces, shareOf } from './source.js';
import { withHelpHeadingIds, helpTocHtml } from './help-toc.js';
import { clearLocalCaches, MODEL_CACHE } from './local-cache.js';
import { splitMessages } from './split.js';
import { STAGES, STAGE_FN, latestText, latestStage, fullText, prepareAudio, applyCorrections, findQuote,
  rebuildQuoteStage, translateChunk, translateUnit, makeMinutes, applySpeakers, submitAllRaw, adoptSharedOriginal, cloudSourceOf, startOrigPipeline, MIN_AUTO_SEC, ffTail, probeDurationFfmpeg, pendingRaw, getRawJob, retryRawJob, errText, completeness, clearRawChunk, backupRawEngine,
  canServerPipeline, startServerPipeline, pullServerPipeline, stopServerPipeline, quoteBookName, stageNote, audioDuration, attachOriginalAudio } from './audio.js';
import { outlineBlocks, buildMerged, transcriptBlocks, candidates, analyze, sig } from './merge.js';
import { mergeHitSummary } from './merge-hits.js';
import { mergeHighlighter, stepperInit, stepStop } from './merge-highlight.js';
import { stepsOf, stepDone, stepUnlocked, resumeStep } from './steps.js';
import { createUploadSessions } from './upload-session.js';
import { stageDoneCount, hasStageText } from './stages-core.js';
import { hasTranslation, translationText, translationDirLabel, resolvedMergeSource, mergeSourceText, mergeSourceDuplicates, repairTranslationRepeats, repairTranslationWording,
  mergeSourceLabel, setMergeSource, overridesForMerge,
  markTranslationStale, translationIsStale, beginFreshTranslation, commitTranslationSource, applyPastedTranslation, sanitizeTranslationYou, plainSecondPersonYou, reflowOverSplitParas } from './merge-source.js';
import { hasSavedMerge, savedMergeMatches, savedAlignment, persistMergeResult } from './merge-persist.js';
import { blocksToMarkup, applyEditedMarkup, persistEditedDoc, editedDocMatches, hasEditedDoc, resolveDocBlocks, transferHighlights, stripHighlights, analysisText, applyAnalysisToEdited, UNSAVED_EDIT_TITLE, UNSAVED_EDIT_BODY } from './doc-edit.js';
import { inspectTranslation, beginUnitTranslation, writeTranslationUnit, applyRealign, applyEditToPartial, translationResumeHint, countFilled, nextTranslateRetryMs, isFatalTranslateError, shouldStopTranslateRetry, translateRetryStatus, waitTranslateGap, TRANSLATE_UNIT_GAP_MS, translateRetryDecision, translateUnitLimit, translateGlossary } from './translate-units.js';
import { diffHtml, fmtTime, normalizeChinese, loadOpenCC } from './text.js';
import { setupInstall, installButton } from './install.js';
// 0.41.5：工具、範本頁、範例聚會改成用到才載（首頁用不到，打包後不放進開頁要下載的程式）
import { docxText } from './docx-read.js';
import { cleanManualNotes, readManualNotesFile, MANUAL_NOTES_MAX } from './manual-notes.js';
import { pdfPageCount } from './pdftext.js';
/** PDF 幾頁以上改成分頁辨識（每頁一個背景工作，同時進行，完成一頁存一頁） */
const PAGE_SPLIT = 3;
import { addPhoto, removePhoto, movePhoto, photoBlocks } from './photos.js';
import { templatePicker, applyTemplate, templateFor, templateHint } from './template-ui.js';
import { interpLearnCard } from './translate-learn-ui.js';   // 0.47.0：從口譯錄音學習
import { speakerEditor } from './speaker-ui.js';   // 0.34.0：發言者名單對應（每段 spk 對應到名字）
import { learnCard, examplesForGeneration } from './template-learn.js';   // 0.33.0：讓範本學習（定稿範例、比對初稿學規則）
import { pickExamples } from './template-examples.js';
import { preloadFromMeeting, PRELOAD_KEY } from './template-builder-logic.js';
import { quoteEngine, revertBadQuoteChunks, finishRemoteUnit, prepTranslateSrc } from './audio.js';
import { buildRemoteRequest, newRemoteDone, remoteState, remoteStatusText, remoteFinalText, pickRemoteToAdopt, REMOTE_POLL_MS } from './translate-remote.js';
import { textSig } from './merge-source.js';
import { splitTranslateUnits } from './translate-units.js';
import { planTranslate, estTokens } from './ai-limits.js';
import { quoteAutoLine, restoreAllAuto, needsAutoQuote } from './quote-auto.js';
import { autoCheckAll } from './quote-auto-run.js';
import { searchQuoteSites, applyCandidate, slimCandidates, sourceLine, searchAllQuotes, bulkDefaultChoice } from './quote-sites.js';
import { startRecording, recording, unfinished, discardRecording, assemble, supported as recSupported, isIOS } from './recorder.js';
import { dfnClearCheckpoints } from './dfn.js';
import { exportBasename, withExt, extractMessageNo } from './filenames.js';
import { stoppedByGeminiQuota, geminiQuotaHelp } from './model-fallback.js';
import { finiteDuration, deleteWebRecording, audioComesFromRecording } from './rec-file.js';
import { pipelineEtaSec, etaText } from './eta-progress.js';
import { withNetResume, createResumeCtl, createXfer, xferMarkDone, xferClear, xferIsActive, xferHint, waitForNetwork, isTransientNetError, cancelledError } from './net-resume.js';
import { session, loadMe, cachedUser, lineResumeKind, currentUser, onAuthChange, googleButton, lineLogin, resumeLineLogin, lineFriendship, logout, unlink, api } from './auth.js';
import { homeFold, accessMenuItem, publicSection, projectCollabCard, viewCollab, localForServerMeeting, pullMeta, pushMeta, ensureMeeting, deleteBackend, revokeCollabUrls, uploadMeetingFile, applyShareMode, hydrateLinkedProject, projectCloudBar, refreshMountedCloudBars, maybePromptCloudSync, enqueueLocalMedia, startBackgroundWorkSync } from './collab.js';

import { chooseAudioRoute, cloudStatusText, cloudPercent, cloudPending, cloudReady, needsResume, onUploadState, isUploading, stopOriginalUpload, adoptUploadState } from './orig-upload.js';
import { startCloudUpload, getOriginalFile, abandonCloudUpload } from './orig-upload-net.js';
import { setLiveHost, bootLive, liveEnabled, liveSinkFor, liveChunksOf, liveSession, liveText, liveBusy, whenLiveIdle, startFileLive, dropLive, relinkLive, onLiveChange, liveQueue } from './live-seg.js';
import { trace, readTrace, clearTrace } from './trace.js';
import { VERSION } from './version.js';
import { friendlyErrorMessage, friendlyWithReason, isNetworkError } from './friendly-error.js';
import { setupUpdateBanner, forceUpdate } from './update-banner.js';
import { bindDropZone, installDocumentDropGuard, yieldPaint } from './drop-zone.js';
import { AUDIO_FILE_ACCEPT, nextFileInputId, pickerAccept, onlyMedia, isAndroid } from './media-accept.js';
import { hasSharedFlag, takeSharedFiles } from './share-target.js';
import { estimateStorage, storageUsageText } from './storage-space.js';
import { bindAutosave, flushAllDrafts, detachAllDrafts, setAutosaveErrorHandler } from './autosave.js';
import { readAudioQuality, writeAudioQuality, audioQualityHint, audioQualitySwitchLabel,
  translationAdvance, quoteEntryLabel, quoteEntryView, analysisRerunIsPrimary, shouldConfirmDiscardEdited,
  matchPointInPreviewItems, alignChip, analyzeLead, lineNotifyText, minutesGenView, REGEN_CONFIRM } from './flow-ui.js';
import { rememberLoginReturn, takeLoginReturn } from './login-return.js';
import { planOutlineDistribution, applyOutlinePlan, summarizeApplyResult, restoreMissingOwnerMeetings, messageLabel, autoMeetingName } from './outline-split.js';
import { configureWorkSync, scheduleWorkPush, flushWorkPushes, syncWorkOnOpen, pushProjectWork, applyWorkToProject, decideWorkSync, shouldHoldWorkPush, tryMergeRemote, isWorkDirty, ensureTextOnlyAudio, isBlankNeverSynced, canSyncWork } from './collab-work.js';
import { markAudioSynced, markPhotoSynced, setCloudSyncError } from './cloud-sync.js';
import { sourceMarksOf } from './collab-hydrate.js';
import { markOrigAudioSynced } from './cloud-sync.js';
import { localAudioStatsText, compressReassureText, runShareAudioUploads, uploadSuccessText } from './audio-share.js';
import { FILE_X, photoUploadLabel } from './file-card.js';
import { enqueueSync, startOfflineSyncListeners, flushSyncQueue, getMemoryQueue, pendingCategoryCount, configureOfflineSync, aiWaitText } from './offline-sync.js';
import { hasDownstreamWork, PREPARE_WIPE_TITLE, PREPARE_WIPE_BODY, PREPARE_WIPE_OK } from './prepare-guard.js';
export { VERSION };

/** 差異對照庫改為第一次要比對時才載入（v0.30.1 起不再預載）；載入失敗時 diffHtml 會退回只顯示新稿。 */
let _diffLibP = null;
function ensureDiffLib() {
  if (globalThis.diff_match_patch) return Promise.resolve();
  if (_diffLibP) return _diffLibP;
  const src = 'vendor/diff-match-patch.js';
  _diffLibP = new Promise((res, rej) => {
    if (typeof document === 'undefined') { _diffLibP = null; rej(new Error('載入失敗：' + src)); return; }
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      if (globalThis.diff_match_patch) return res();
      existing.addEventListener('load', () => res(), { once: true });
      existing.addEventListener('error', () => { _diffLibP = null; rej(new Error('載入失敗：' + src)); }, { once: true });
      return;
    }
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => res();
    s.onerror = () => { _diffLibP = null; rej(new Error('載入失敗：' + src)); };
    document.head.appendChild(s);
  });
  return _diffLibP;
}

const main = () => document.getElementById('main');
let current = null; // 目前開啟的專案（含 _wholeFile 等執行期資料）
bindProject(() => current);
setAutosaveErrorHandler(e => toast('自動存檔失敗：' + ((e && e.message) || '請再試一次，或先匯出備份'), 'err'));

/* ================= 路由 ================= */
let lastHash = location.hash || '#/';
let activeEditor = null;

async function resolveUnsavedEdit() {
  if (!activeEditor || !activeEditor.isEditing()) return true;
  const r = await modal(UNSAVED_EDIT_TITLE, h('p', null, UNSAVED_EDIT_BODY),
    [['取消', 'stay'], ['放棄修改', 'discard'], ['儲存並繼續', 'save', 'primary']]);
  if (r === 'save') return (await activeEditor.save()) !== false; // 0.34.1：存不進去就留在原畫面
  if (r === 'discard') { activeEditor.cancel(); return true; }
  return false;
}

async function route() {
  const flushed = await flushAllDrafts();
  try { await flushWorkPushes(); } catch { /* 離線略過 */ }
  const intended = location.hash || '#/';
  // 0.34.1：剛打的字存不進這台裝置（例如空間不足）時，先問再離開；以前照樣換頁，文字框和自動存檔都被拆掉
  if (!flushed && intended !== lastHash) {
    history.replaceState(null, '', lastHash);
    if (!await confirmBox('剛才的修改沒有存進這台裝置', '存檔失敗（可能是裝置空間不足）。現在離開這一頁，沒存進去的字會不見。建議先按「取消」留在這裏，把內容複製起來或先匯出，再試一次。', '仍要離開', { danger: true })) return;
    if (activeEditor && activeEditor.isEditing() && !await resolveUnsavedEdit()) return; // 還有編輯框沒存的也先問
    lastHash = intended; location.hash = intended; return;
  }
  if (activeEditor && activeEditor.isEditing() && intended !== lastHash) {
    history.replaceState(null, '', lastHash);
    const ok = await resolveUnsavedEdit();
    if (!ok) return;
    if ((location.hash || '#/') !== intended) { lastHash = intended; location.hash = intended; return; }
  }
  lastHash = intended;
  // 要換畫面了：上一個畫面的文字框已經在最前面存好，這裏把它們的自動存檔解除。
  // 以前沒有解除，離開的畫面留下的文字框每次換畫面都會把自己的舊內容再寫回聚會資料——
  // 這中間資料若被更新過（後端載回較新的逐字稿、重做某一段），就會被悄悄蓋回舊的。
  detachAllDrafts();
  revokeCollabUrls();
  const [, a, b, c, d] = (location.hash || '#/').split('/');
  window.scrollTo(0, 0);
  const navKey = a === 'read' ? 'pages' : (a || '');
  document.querySelectorAll('.nav a').forEach(x => x.classList.toggle('on', x.getAttribute('href') === '#/' + navKey));
  document.body.classList.toggle('reader', a === 'read');
  try {
    // 首頁、說明、設定、公開清單不用簡繁轉換，直接畫；其餘畫面（聚會各步驟、工具、協作）先確定 OpenCC 已載入
    // （首頁畫完後背景就在載，平常這裏不用等；載不到也照樣進去，只是不轉換）
    if (a && !['pages', 'read', 'settings', 'help'].includes(a)) await loadOpenCC();
    if (a === 'pages') return await viewPublicList(main());
    if (a === 'read' && b) return await viewPublicRead(main(), decodeURIComponent(b));
    if (a === 'settings') return viewSettings();
    if (a === 'help') return viewHelp();
    if (a === 'review') return await viewReview();
    if (a === 'tools') return viewToolsHub(b);
    if (a === 'templates') {
      current = null; const el = main();
      const { viewTemplates } = await import('./templates-page.js');
      if ((location.hash || '#/') !== intended) return; // 載入中已換到別的畫面
      return await viewTemplates(el, b);
    }
    if (a === 'c' && b) return await viewCollab(decodeURIComponent(b), main());
    if (a === 'p' && b) {
      if (!current || current.id !== b) current = await projects.get(b);
      let missWhy = '';
      if (!current && d && /^[\w-]{1,64}$/.test(d)) {
        // 0.30.27：完成通知的連結後面帶着後端的聚會代號。這個瀏覽器裏沒有那個本機代號（換了瀏覽器、換手機、清過資料）：
        // 用後端代號找同一場；還沒有就建立並連上去，逐字稿在打開時從後端載回來
        try { current = await localForServerMeeting(d); }
        catch (e) { current = null; missWhy = e && e.status === 401 ? 'login' : (e && (e.status === 403 || e.status === 404)) ? 'denied' : 'net'; }
        if (current) { const hash = `#/p/${current.id}/${c || ''}`; history.replaceState(null, '', hash); lastHash = hash; }
      }
      if (!current && !d && !missWhy) {
        // 0.38.1：連結只有本機代號（沒有後端代號）：已登入時用後端「我的聚會」的 localId 找同一場，找到就補回並打開
        const u0 = currentUser();
        if (u0 && u0.status === 'approved') {
          try {
            const mine = await api('/meetings');
            const m = ((mine && mine.meetings) || []).find(x => x && x.localId === b);
            if (m) current = await localForServerMeeting(m.id);
          } catch { /* 連不上就照舊顯示找不到 */ }
          if (current) { const hash = `#/p/${current.id}/${c || ''}`; history.replaceState(null, '', hash); lastHash = hash; }
        }
      }
      if (!current) return viewMissingProject(b, c, d, missWhy);   // 不再悄悄跳回首頁：說清楚為什麼找不到、要去哪裏開
      return await viewProject(c || resumeStep(current, stepCtx(current)));
    }
    return await viewHome();
  } finally {
    startBackgroundWorkSync({
      toastConflict: msg => toast(msg),
      toastInfo: msg => toast(msg),
      refreshHome: async report => {
        const hash = location.hash || '#/';
        if (hash !== '#/' && hash !== '#' && hash !== '') return;
        // 新裝置：剛補回來的聚會文字載回來了，「我的聚會」的卡片（做到第幾步）要重畫才會對
        if (report && report.pulled) { await viewHome(); return; }
        const root = main();
        const next = await publicSection();
        const oldSec = root.querySelector('[data-public-collab]');
        if (oldSec && next) oldSec.replaceWith(next);
      },
    });
  }
}
addEventListener('hashchange', route);
// 0.36.0：別的分頁刪了聚會：正在看的那場關掉回到清單；在清單就重畫（以前留著舊畫面，再存檔會把它存回來）
addEventListener('storage', e => {
  if (!e.key || !e.key.startsWith(DELETED_KEY)) return;
  // 0.37.1：只有正在看那場聚會時才跳回清單；在工具、範本、設定等其他頁面不打斷，只清掉記住的那場
  if (current && isDeletedId(current.id) && !(location.hash || '').startsWith('#/p/' + current.id)) current = null;
  if (current && isDeletedId(current.id)) {
    const name = current.name;
    detachAllDrafts(); current = null;
    toast(`「${name || '這場聚會'}」已在別的分頁或視窗刪除`);
    if ((location.hash || '#/') !== '#/') location.hash = '#/'; else route();
  } else if ((location.hash || '#/') === '#/' || location.hash === '') route();
});
const save = () => current && projects.save(current);

/**
 * 這個瀏覽器裏沒有這場聚會。最常見的情形：LINE 完成通知的連結被 LINE 內建瀏覽器打開，
 * 而聚會資料存在當初操作的 Safari／Chrome／主畫面 App 裏（各自分開）。原本會直接跳回空的首頁，讓人以為逐字稿不見了。
 */
function viewMissingProject(id, tab, mid = '', why = '') {
  const el = main(); el.replaceChildren();
  const step = /^(audio|transcript|outline|merge|analyze|minutes)$/.test(tab || '') ? tab : 'transcript';
  const hash = `#/p/${encodeURIComponent(id)}/${step}` + (mid ? '/' + encodeURIComponent(mid) : '');
  const here = location.origin + location.pathname;
  const inLine = /\bLine\//i.test(navigator.userAgent || '');
  const u = currentUser();
  // 0.39.0：有後端代號時複製 #/c/<後端代號>（換瀏覽器登入同一帳號也打得開），不是只有這台裝置才有意義的 #/p/
  const link = h('input.inp', { readOnly: true, value: mid ? here + '#/c/' + encodeURIComponent(mid) : here + hash, hidden: true, onfocus: ev => ev.target.select() });
  const copyBtn = h('button.btn', { type: 'button', onclick: async ev => {
    const b = ev.currentTarget;
    try { await navigator.clipboard.writeText(link.value); b.textContent = '已複製連結'; }
    catch { link.hidden = false; link.focus(); toast('請長按下面的網址複製'); }
  } }, '複製這場的連結');
  // 連結帶着後端的聚會代號（0.30.27 起的完成通知）：逐字稿已經寫進後端，登入同一個帳號，這個瀏覽器也打得開
  if (mid && (!u || why === 'login')) {
    el.append(h('div.card', null,
      h('h1.pagetitle', null, '登入後就能打開這場聚會'),
      h('p', null, '這場聚會的逐字稿已經存在後端。這個瀏覽器還沒有登入；用當初的那個帳號登入，就會直接打開這一場。'),
      loginButtons(),
      h('div.row.wrap', null, copyBtn, h('a.btn', { href: '#/' }, '回到我的聚會')),
      link));
    return;
  }
  if (mid && u && u.status !== 'approved') {
    el.append(h('div.card', null, h('h1.pagetitle', null, '還打不開這場聚會'), accountNotice(),
      h('div.row.wrap', null, h('a.btn', { href: '#/' }, '回到我的聚會'))));
    return;
  }
  if (mid && why === 'denied') {
    el.append(h('div.card', null,
      h('h1.pagetitle', null, '用目前的帳號打不開這場聚會'),
      h('p', null, `目前登入的是「${u.name}」。這場聚會可能是用另一個帳號建立的（例如另一個 Google 或 LINE 帳號），或是已經刪除了。`),
      h('p.hint', null, '如果是用另一個帳號建立的，請到「設定」登出，再用那個帳號登入後重新點這個連結。'),
      h('div.row.wrap', null, h('a.btn.primary', { href: '#/settings' }, '到設定'), copyBtn, h('a.btn', { href: '#/' }, '回到我的聚會')),
      link));
    return;
  }
  if (mid && why === 'net') {
    el.append(h('div.card', null,
      h('h1.pagetitle', null, '暫時連不上後端'),
      h('p', null, '這場聚會的逐字稿存在後端，現在連不上所以還打不開。請確認網路後再試一次。'),
      h('div.row.wrap', null, h('button.btn.primary', { type: 'button', onclick: () => route() }, '再試一次'), copyBtn, h('a.btn', { href: '#/' }, '回到我的聚會')),
      link));
    return;
  }
  el.append(h('div.card', null,
    h('h1.pagetitle', null, '這個瀏覽器裏找不到這場聚會'),
    h('p', null, '逐字稿沒有不見。LINE 內建的瀏覽器、Safari／Chrome、主畫面上的 App，各有各的資料；這個連結記的是「當初那個瀏覽器」裏的代號，從另一個地方打開就對不上。'),
    h('p', null, u
      ? '這個瀏覽器已經登入：聚會的綱要與逐字稿備份在後端，請回到「我的聚會」找這一場（剛登入的話，補回來要幾秒鐘）。還沒上傳的錄音只在原來那個瀏覽器裏。'
      : inLine
        ? '你現在是在 LINE 裏面打開的。請按「用手機的瀏覽器開啟」回到原本的瀏覽器；或是在這裏登入同一個帳號，備份在後端的綱要與逐字稿會出現在「我的聚會」。'
        : '請回到當初用的那個瀏覽器（或主畫面上的 App）打開；或是在這裏登入同一個帳號，備份在後端的綱要與逐字稿會出現在「我的聚會」。'),
    u ? null : loginButtons(),
    h('div.row.wrap', null,
      inLine ? h('a.btn.primary', { href: here + '?openExternalBrowser=1' + hash }, '用手機的瀏覽器開啟') : null,
      copyBtn,
      h('a.btn' + (u ? '.primary' : ''), { href: '#/' }, '回到我的聚會')),
    link));
}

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

/* ================= 首頁 ================= */
/** 首頁：還沒登入時選的錄音檔，先記在這裏（同一個分頁、不重新整理時有效） */
let homeHeldFile = null;
// 0.46.9：從 Android「分享」選單分享進來的錄音檔：放到首頁的「剛選的錄音檔還在」卡片，按一下就開始
if (hasSharedFlag()) {
  takeSharedFiles().then(fs => {
    try { history.replaceState(null, '', location.pathname + location.hash); } catch { /* 網址清不掉也不影響 */ }
    const f = onlyMedia(fs).ok[0];
    if (f) { homeHeldFile = f; if (!location.hash || location.hash === '#/') route(); else location.hash = '#/'; toast(`已收到分享的「${f.name}」，按「用剛選的錄音檔開始」就會開始處理。`); }
    else if (fs.length) toast('分享來的不是錄音或影片檔，沒有處理。', 'err');
  });
}
let homeSeq = 0;
async function viewHome() {
  const seq = ++homeSeq;   // 0.39.0：登入後補回「我的聚會」會再畫一次首頁；兩次畫面重疊時只留最新的一次，不再整頁重複
  const list = (await projects.list()).filter(p => !p.sample); // 範例只從上方按鈕打開，不列在「我的聚會」
  const s = settings.get();
  const el = main(); el.replaceChildren();
  // 最上面：開始一場新的整理（名稱、日期、類型、錄音檔）
  const name = h('input.inp', { placeholder: '例：2026 感恩節特會 第一篇' });
  const date = h('input.inp', { type: 'date', value: todayLocal() });
  const type = h('select.inp', null, h('option', { value: 'message' }, '聚會信息（一位講者）'), h('option', { value: 'meeting' }, '交通會議（多人發言）'));
  // 0.31.0：選「交通會議」後可選會議記錄範本，預設「通用交通會議」（和以前一樣）
  let homeTpl = null;
  const tplHint = h('small.hint.tpl-hint', null, templateHint(null));
  const tplField = h('label.fld.tpl-field', { hidden: true }, h('span', null, '會議記錄範本'),
    templatePicker({ onChange: t => { homeTpl = t; tplHint.textContent = templateHint(t); } }), tplHint);
  // 0.41.5：「類型」是整張表單最先要選的事（信息 or 交通會議，後面的選項都跟著變）：放在最上面，做成兩個大選項；原本的下拉選單留著（藏起來）給其他程式讀值
  const TYPE_OPTS = [['message', '聚會信息', '一位講者'], ['meeting', '交通會議', '多人發言']];
  const typeSeg = h('div.type-seg', { role: 'radiogroup', 'aria-label': '聚會類型' }, TYPE_OPTS.map(([v, t, s]) =>
    h('button.type-opt', { type: 'button', role: 'radio', 'data-type': v, onclick: () => { type.value = v; type.dispatchEvent(new Event('change')); } }, h('b', null, t), h('small', null, s))));
  const syncType = () => {
    tplField.hidden = type.value !== 'meeting';
    for (const b of typeSeg.children) { const on = b.dataset.type === type.value; b.setAttribute('aria-checked', String(on)); b.classList.toggle('on', on); }
  };
  type.addEventListener('change', syncType);
  syncType();
  const withTpl = p => (p.type === 'meeting' && homeTpl ? applyTemplate(p, homeTpl) : p);
  const homeFileId = nextFileInputId('home-audio');
  const file = h('input.file-inv', { type: 'file', accept: pickerAccept(), id: homeFileId, onchange: () => {
    const { ok, skipped } = onlyMedia(file.files);
    const f = ok[0];
    file.value = '';
    if (!f && skipped.length) { toast(`「${skipped[0].name}」不是錄音或影片檔，沒有處理。`, 'err'); return; }
    if (f) { trace(`首頁選檔：${f.name} ${f.size}B`); start(f); }
  } });
  async function start(f) {
    // 0.30.36：還沒登入或還沒核准時，先把檔案記在首頁（不放進 __pendingAudio，免得之後打開別的聚會第 1 步時被誤帶進去）
    if (!await requireApprovedUser()) {
      if (f) { homeHeldFile = f; toast(`已記住「${f.name}」。登入並經管理者核准後回到首頁，按「用剛選的錄音檔開始」即可。`); if (!location.hash || location.hash === '#/') route(); }
      return;
    }
    if (f && homeHeldFile === f) homeHeldFile = null;
    const p = withTpl(await projects.create({ name: name.value.trim() || (f ? f.name.replace(/\.[^.]+$/, '') : '未命名聚會'), date: date.value, type: type.value }));
    await projects.save(p);
    if (f) window.__pendingAudio = f;
    homeStartOpen = false;
    location.hash = `#/p/${p.id}/audio`;
  }
  // 直接在網頁錄音：先建立聚會，錄完再處理；誰可以看見請到第 1 步或最後匯出時再設定
  async function startRec() {
    if (recording()) { toast('已經在錄音中，按畫面下方的「結束並處理」'); return; }
    if (!await requireApprovedUser()) return;
    const hm = new Date().toTimeString().slice(0, 5);
    const p = withTpl(await projects.create({ name: name.value.trim() || `錄音 ${date.value} ${hm}`, date: date.value, type: type.value }));
    await projects.save(p);
    if (await recordInto(p)) { homeStartOpen = false; location.hash = `#/p/${p.id}/audio`; }
    else {
      if (p.serverId && p.serverMine !== false) { try { await deleteBackend(p.serverId); } catch { /* 錄音沒開始，後端聚會一併清掉；失敗時管理者仍可刪 */ } }
      await projects.remove(p.id);
    }
  }
  let startCard = null;
  const openStart = homeStartOpen;
  const left = unfinished();
  // 0.40.1：「公開協作」要問後端（跨洋、要等一下）：先畫出整個首頁，這一區先放「載入中」，回來再換掉。以前整個首頁空白等它。
  const sharedP = publicSection();
  const needNet = isApprovedUser();
  const shared = needNet
    ? homeFold('collab', '公開協作', { 'data-public-collab': '1' }, h('p.hint', { role: 'status' }, '載入中…'))
    : await sharedP;
  if (needNet) sharedP.then(sec => { if (seq === homeSeq && shared.isConnected) shared.replaceWith(sec); }).catch(() => {});
  if (seq !== homeSeq || !el.isConnected) return;
  el.append(
    ...[accountNotice()].filter(Boolean),
    homeHeldFile ? h('section.card.notice.held-file', null,
      h('b', null, `剛才選的錄音檔「${homeHeldFile.name}」還在。`),
      isApprovedUser() ? ' 已可以開始處理。' : ' 登入並經管理者核准後，就能用這個檔開始。',
      h('div.row.wrap', null,
        isApprovedUser() ? h('button.btn.primary', { type: 'button', onclick: () => start(homeHeldFile) }, '用剛選的錄音檔開始') : h('a.btn.primary', { href: '#/settings', onclick: () => rememberLoginReturn('#/') }, '前往登入'),
        h('button.btn', { type: 'button', onclick: () => { homeHeldFile = null; route(); } }, '不用了'))) : null,
    left ? h('section.card.notice', null, h('b', null, `上次的錄音「${left.name}」沒有正常結束（約 ${fmtTime(left.acc)}）。`), ' 錄到的部分都還在這台裝置上。',
      h('div.row.wrap', null,
        h('button.btn.primary', { type: 'button', onclick: async e => { e.target.disabled = true; try { await dropLive(left.pid, '上次的錄音沒有正常結束'); await finishRecording(await assemble(left, t => toast(t)), left); } catch (err) { toast('整理失敗：' + err.message, 'err'); e.target.disabled = false; } } }, '整理這段錄音'),
        h('button.btn', { type: 'button', onclick: async () => { if (await confirmBox('捨棄錄音？', '這段錄音會從這台裝置刪除，無法復原。', '捨棄')) { await dropLive(left.pid); await discardRecording(left); route(); } } }, '捨棄'))) : null,
    // 0.49.0：已經有聚會的人，一打開先看到自己的聚會；要新增才展開下面這張卡
    list.length ? myMeetings(list, () => startCard, openStart) : null,
    (() => {
    startCard = h('section.card.startcard.drop-host', { 'data-drop': 'home-audio', hidden: !!list.length && !openStart },
      h('div.startlogo', { 'aria-hidden': 'true' }),
      h(list.length ? 'h2.pagetitle.m0' : 'h1.pagetitle.m0', null, '開始整理一場聚會'),
      h('div.fld', null, typeSeg, h('div', { hidden: true }, type)),
      h('div.startgrid', null,
        h('label.fld', null, h('span', null, '名稱'), name),
        h('label.fld', null, h('span', null, '日期'), date),
        tplField),
      h('div.row.wrap', null,
        h('label.btn.primary.big', { htmlFor: homeFileId, 'data-pick': 'home-audio' }, file, icon('headphones'), '選擇錄音檔'),
        recSupported() ? h('button.btn.big.recbtn', { type: 'button', onclick: startRec }, icon('microphone'), '直接錄音') : null),
      isAndroid() ? h('p.hint.android-pick', null, '手機選錄音檔：跳出的視窗按最右邊的「更多」，再選「檔案」或「下載」。如果「更多」裏沒有檔案，請先把本網站「安裝到手機主畫面」，之後在錄音程式或檔案管理員裏長按錄音檔，按「分享」→「逐字稿生成器」，就會送到這裏。') : null,
      h('details.other-ways', null,
        h('summary', null, '更多選項'),
        homeAudioQualityHint(),
        processBox(),
        urlField({ placeholder: 'YouTube、PDF、文字檔或網頁網址', onSubmit: async url => {
          if (!await requireApprovedUser()) return;
          const box = h('div');
          el.querySelector('.startcard').append(box);
          const pr = progress(box);
          await busyStart();
          try {
            const r = await importUrlInto({
              url, prefer: 'auto', share: { mode: 'private' }, name: name.value.trim(), date: date.value, type: type.value,
              prepare: withTpl, // 0.34.1：從網址開始也套用首頁選好的會議範本
              onProgress: (v, t) => pr.set(v, t),
            });
            if (r.cancelled) { pr.remove(); return; }
            if (r.many) { route(); return; }
            if (r.opened) location.hash = `#/p/${r.opened.id}/${r.target === 'transcript' ? 'transcript' : 'outline'}`;
          } catch (e) { pr.fail(e.message); }
          finally { busyEnd(); }
        } }),
        h('div.xsub', null, h('b', null, '先放綱目、提案或議程，之後再補錄音')),
        materialBox({
          note: '貼上文字、上傳 PDF／Word／照片或貼網址，會先建立聚會再補錄音。「聚會信息」的資料放進第 3 步綱要；「交通會議」的資料當作預定議程。上面選好的類型、名稱、日期會一起帶入。',
          onAdd: async (text) => {
            if (!await requireApprovedUser()) throw new Error('請先登入並經管理者核准');
            const p = withTpl(await projects.create({ name: name.value.trim() || '未命名聚會', date: date.value, type: type.value }));
            attachMaterial(p, text);
            await projects.save(p);
            location.hash = p.type === 'meeting' ? `#/p/${p.id}/audio` : `#/p/${p.id}/outline`;
          } }),
        h('div.row.wrap', null, h('button.btn', { type: 'button', onclick: () => start(null) }, '先建立空的聚會'))));
    bindDropZone(startCard, { accept: AUDIO_ACCEPT, onFiles: (fs, ev, sk) => {
      if (fs && fs[0]) { trace(`首頁拖放：${fs[0].name} ${fs[0].size}B`); start(fs[0]); return; }
      if (sk && sk.length) { trace('略過不支援的檔案：' + sk.map(x => x.name).join('、')); toast(`「${sk[0].name}」不是錄音或影片檔，沒有上傳。`, 'err'); }
    } });
    return startCard;
    })(),
    list.length ? null : sampleBar(),
    shared,
    h('details.howto', null, h('summary', null, '整個流程怎麼走？'),
      h('section.flow', null,
        flowCard('1', '錄音', '選錄音檔或直接錄音。原始錄音直接上傳，由後端自動轉成逐字稿，可以離開畫面；現場較吵雜可勾「雲端加強辨識」。'),
        flowCard('2', '逐字稿', '逐字辨識→去贅字→用字與恢復本經文校正→分段；可核對宣讀的書報、翻譯。翻譯會逐段存檔，中斷可自動續翻或從斷點繼續；也可複製全文到其他模型再貼回。'),
        flowCard('3', '綱要', '上傳綱要 PDF 或照片，辨識後照特會綱目格式排版。'),
        flowCard('4', '合併', '先確認要用原稿或翻譯稿，再按「開始對齊」。翻譯完成後可按前進按鈕：沒有綱要會先到第 3 步，有綱要則帶入第 4 步合併。綱要黑、經文暗紅、逐字稿深藍。'),
        flowCard('5', '標註與匯出', '透明螢光底色標出重點，匯出 Word／PDF／TXT。')),
      list.length ? sampleBar() : null,
      h('p.hint', null, '交通會議只有 錄音 → 逐字稿 → 歸納總結 三步。做逐字稿不必先降噪；想另外要一份乾淨的音檔、或只想把綱要加上經文，可用上方「工具」裏的「錄音降噪」（選用）「生成綱目附經文」。')),
    // 最下面：安裝到手機主畫面（已安裝就不顯示）
    (() => { const b = installButton(); return b ? h('div.installbar', null, b, h('small.hint', null, '安裝後像 App 一樣從主畫面打開，離線也能看已完成的稿件。iPhone 從主畫面打開時，切到其他 App 會停錄；現場錄音請直接用 Safari 打開本網站。')) : null; })());
  if (list.length && startCard) el.querySelector('.mine-new').append(startCard);   // 新增卡就在標題下面展開，不用捲過整份清單
}
let homeStartOpen = false;   // 新增卡展開了沒：背景同步重畫首頁時照原樣，不會填到一半突然收起來
let homeShowAll = false;     // 「看全部」按過之後，同一個分頁內記住
const HOME_RECENT = 6;
/** 首頁最上面：我的聚會（最近幾場）＋「＋ 新的聚會」 */
function myMeetings(list, getCard, open) {
  const add = h('button.btn.primary.new-meeting', { type: 'button', 'aria-expanded': String(!!open), onclick: () => {
    const card = getCard(); if (!card) return;
    card.hidden = !card.hidden; homeStartOpen = !card.hidden;
    add.setAttribute('aria-expanded', String(!card.hidden)); add.textContent = card.hidden ? '＋ 新的聚會' : '收起';
    if (!card.hidden) card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } }, open ? '收起' : '＋ 新的聚會');
  const grid = h('div.plist');
  const more = h('button.btn.show-all', { type: 'button', onclick: () => { homeShowAll = !homeShowAll; paint(); } });
  const paint = () => {
    const all = homeShowAll || list.length <= HOME_RECENT;
    grid.replaceChildren(...(all ? list : list.slice(0, HOME_RECENT)).map(projectCard));
    more.hidden = list.length <= HOME_RECENT;
    more.textContent = homeShowAll ? '只看最近的' : `看全部 ${list.length} 場`;
  };
  paint();
  return h('section.mine', { 'data-mine': '' },
    h('div.mine-head', null, h('h1.pagetitle.m0', null, '我的聚會'), add),
    h('div.mine-new'),
    grid,
    h('div.mine-foot', null, more, storageHintEl()));
}
function sampleBar() {
  const go = (kind, step) => async () => { const { openSample } = await import('./samples.js'); location.hash = `#/p/${await openSample(kind)}/${step}`; };
  return h('div.samplebar', null, h('span.muted', null, '先看範例（不必登入，每一步的結果與匯出都能看）：'),
    h('button.btn', { type: 'button', onclick: go('message', 'merge') }, icon('book'), '聚會信息範例'),
    h('button.btn', { type: 'button', onclick: go('meeting', 'minutes') }, icon('notes'), '交通會議範例'));
}
function homeAudioQualityHint() {
  const line = h('p.hint.audio-q-hint');
  const paint = () => {
    const q = readAudioQuality(typeof localStorage !== 'undefined' ? localStorage : null);
    const sw = h('button.link', { type: 'button', onclick: ev => {
      ev.preventDefault();
      writeAudioQuality(q === 'hq' ? 'fast' : 'hq', typeof localStorage !== 'undefined' ? localStorage : null);
      paint();
    } }, audioQualitySwitchLabel(q));
    line.replaceChildren(audioQualityHint(q), '　', sw);
  };
  paint();
  return line;
}
const AUDIO_ACCEPT = AUDIO_FILE_ACCEPT;
const flowCard = (n, t, d) => h('div.fcard', null, h('div.fnum', null, n), h('h3', null, t), h('p', null, d));
function storageHintEl() {
  const el = h('p.hint.storage-hint', null, '');
  estimateStorage().then(est => {
    const t = storageUsageText(est);
    if (t) el.textContent = t;
    else el.remove();
  }).catch(() => el.remove());
  return el;
}
function projectCard(p) {
  const steps = stepsOf(p);
  const nextId = resumeStep(p, stepCtx(p));
  const next = steps.find(st => st[0] === nextId) || steps.find(st => !stepDone(p, st[0])) || steps[steps.length - 1];
  const del = h('button.btn.sm.quiet.pc-del', {
    type: 'button', title: '刪除這場聚會',
    onclick: ev => { ev.preventDefault(); ev.stopPropagation(); deleteProject(p); },
  }, '刪除');
  return h('div.pcard-wrap', null,
    h('a.pcard', { href: `#/p/${p.id}/${next[0]}` },
      h('div.pc-top', null, h('b', null, p.name), h('span.muted', null, `${p.date}・${p.type === 'meeting' ? '交通會議' : '聚會信息'}`)),
      h('div.chips', null,
        p.webPublished ? h('span.chip.ok', null, '公開網頁') : p.collab ? h('span.chip.ok', null, '公開協作') : null,
        steps.every(([id]) => stepDone(p, id)) ? h('span.chip.ok', null, '✓ 已完成')
          : steps.map(([id, t], k) => h('span.chip' + (stepDone(p, id) ? '.ok' : ''), null, (stepDone(p, id) ? '✓ ' : (k + 1) + ' ') + t))),
      // 0.36.1：全部做完就不再寫「接著做」
      h('div.pc-next', null, steps.every(([id]) => stepDone(p, id)) ? `打開${next[1]} ›` : `接著做：${next[1]} ›`)),
    del);
}

const moreMenu = items => popMenu('⋯', items.map(it => h('button' + (it.danger ? '.danger' : ''), { type: 'button', onclick: () => it.onclick() }, it.label)), { cls: '.right', aria: '更多' });

/* ================= 專案頁：一步步引導 ================= */
async function viewProject(tab) {
  const p = current;
  const canCloud = !p.sample && p.serverId && (typeof navigator === 'undefined' || navigator.onLine !== false);
  if (canCloud) {
    try { await pullMeta(p); } catch { /* 中繼資料稍後再試，先畫出場次 */ }
    // 這台剛把這場補回來、本機一個字都沒有：先把後端的文字放進來再畫，才不會先看到「請先完成上一步」
    if (p._work && canSyncWork(p) && isBlankNeverSynced(p)) { try { applyWorkToProject(p, p._work); await projects.save(p); } catch { /* 下面的同步會再試 */ } }
  }
  // 這台沒有錄音、但逐字稿已經載回來：補一筆「只有文字」的錄音資料，第 2 步以後才進得去
  if (!p.sample && ensureTextOnlyAudio(p)) { try { await projects.save(p); } catch { /* 存不了下次再補 */ } }
  // 0.48.7：0.48.6 以前的錯誤會讓譯文後半整段重複（後端翻好的各段被接進來兩次）：打開聚會時自動修掉，只留一次
  if (!p.sample) {
    const cut = repairTranslationRepeats(p);
    if (cut) { try { await projects.save(p); } catch { /* 存不了下次再修 */ } toast(`已自動移除譯文裏重複出現的 ${cut} 字（先前的系統問題造成，內容沒有減少）。請到第 4 步按一次「重新對齊」。`); }
  }
  if (!p.sample && repairTranslationWording(p)) {
    try { await projects.save(p); } catch { /* 存不了下次再修 */ }
    toast('已依固定用語改正譯文（例如「主桌聚會」改為「擘餅聚會」）。請到第 4 步按一次「重新對齊」再匯出。');
  }
  photoCache = p.sample ? [] : await photoBlocks(p).catch(() => []);
  const el = main(); el.replaceChildren();

  if (canCloud) {
    const pid = p.id;
    Promise.resolve().then(async () => {
      let needPaint = false;
      try {
        const r = await hydrateLinkedProject(p);
        if (r && r.message) toast(r.message);
        if (r && r.photos) needPaint = true;
      } catch (e) { toast('錄音或照片還沒載入完成：' + e.message, 'err'); }
      try {
        const w = await syncWorkOnOpen(p, p._work, {
          // 打開時補上傳也比對版本（mode: auto）：剛好有另一份較新的存進去就不硬蓋，交給稍後的自動上傳把兩邊合起來
          pushWork: async proj => {
            try { return await pushProjectWork(proj, { api, saveProject: x => projects.save(x), mode: 'auto' }); }
            catch (e) { if (e && e.status === 409) { scheduleWorkPush(proj); return null; } throw e; }
          },
          saveProject: x => projects.save(x),
          onConflict: () => toast('伺服器上有較新的綱要或逐字稿，已保留你在這台裝置尚未同步的修改。'),
        });
        if (w.action === 'pull') { toast('已載入伺服器上的綱要與逐字稿'); needPaint = true; }
        // 兩邊各改了不同的地方（例如這台改綱要、後端剛把逐字稿寫進來）：已經合在一起，後端那邊的新內容要重畫才看得到
        if (w.action === 'merge' && w.fromRemote && w.fromRemote.length) { toast('已把後端較新的內容和這台裝置的修改合在一起'); needPaint = true; }
        if (w.action === 'push') toast('已把這台裝置上的綱要與逐字稿補上傳到伺服器');
      } catch (e) { toast('綱要或逐字稿同步失敗：' + e.message, 'err'); }
      if (needPaint && current && current.id === pid && !p._mediaHydratePainted) {
        p._mediaHydratePainted = true;
        if (typeof route === 'function') route();
      }
    }).catch(() => {});
  }
  const steps = stepsOf(p);
  if (tab === 'outline' && p.type === 'meeting') tab = 'audio';
  const sctx = stepCtx(p);
  if (!p.sample && !stepUnlocked(p, tab, sctx)) {
    const fallback = [...steps].reverse().find(st => stepUnlocked(p, st[0], sctx)) || steps[0];
    // 0.46.6：記下被擋回去時的狀態（有沒有錄音資料、雲端上傳狀態、版本），之後查「明明上傳完卻被送回上一步」用
    try { trace(`步驟被擋：要進 ${tab} → 改 ${fallback[0]}；audio=${p.audio ? (p.audio.textOnly ? '只有文字' : '有') : '沒有'}；cloud=${p.audio && p.audio.cloud ? p.audio.cloud.state : '-'}；recording=${p.recording ? '有' : '沒有'}；serverId=${p.serverId ? '有' : '沒有'}；rev=${p.localRev || 0}；chunks=${p.audio ? (p.audio.chunks || []).length : 0}；stages=${Object.keys(p.stages || {}).join(',') || '無'}`); } catch { /* 記錄失敗不擋畫面 */ }
    toast('請先完成上一步，再進入這一步');
    tab = fallback[0];
  }
  const k = Math.max(0, steps.findIndex(st => st[0] === tab));
  tab = steps[k][0];
  const prev = steps[k - 1], next = steps[k + 1];
  // 0.50.0：錄音已在上傳／後端已在處理時，「下一步：逐字稿」也顯示成主要按鈕（可以直接進去看進度）
  const nextReady = !!(next && (stepDone(p, tab) || (next[0] === 'transcript' && !p.sample && stepUnlocked(p, 'transcript', sctx))));
  const goStep = (id, label) => ev => {
    if (p.sample || stepUnlocked(p, id, stepCtx(p))) return;
    ev.preventDefault();
    toast('請先完成上一步，再進入「' + label + '」');
  };
  el.append(
    h('div.phead', null,
      h('a.back', { href: '#/' }, '‹ 我的聚會'),
      h('div.phead-line', null, h('h1.ptitle', null, p.name),
        moreMenu([
          { label: '改名', onclick: renameProject },
          { label: '刪除', danger: true, onclick: () => deleteProject(current) },
        ])),
      h('div.pmeta', null, `${p.date}・${p.type === 'meeting' ? '交通會議' : '聚會信息'}`),
      !p.sample ? projectCloudBar(p) : null,
      !p.sample ? h('div', { id: 'share-slot' }) : null),
    p.sample ? h('p.hint.sample-note', null, '這是範例，每一步都可以點開看、試匯出。') : null,
    h('ol.stepbar', null, steps.map(([id, t], n) => {
      const unlocked = p.sample || stepUnlocked(p, id, sctx);
      return h('li' + (n === k ? '.on' : '') + (stepDone(p, id) ? '.done' : '') + (unlocked ? '' : '.locked'), null,
        h('a', { href: `#/p/${p.id}/${id}`, onclick: goStep(id, t) }, h('span.num', null, stepDone(p, id) && n !== k ? '✓' : n + 1), h('span.lbl', null, t)));
    })),
    h('div.tabbody'),
    h('div.stepnav', null,
      prev ? h('a.btn', { href: `#/p/${p.id}/${prev[0]}` }, '‹ 上一步：' + prev[1]) : h('span'),
      next ? h('a.btn' + (nextReady ? '.primary' : ''), { href: `#/p/${p.id}/${next[0]}`, onclick: goStep(next[0], next[1]) }, '下一步：' + next[1] + ' ›') : h('a.btn.primary', { href: '#/' }, '完成，回到我的聚會')));
  if (!p.sample && p.lastStep !== tab) { p.lastStep = tab; save(); }
  syncPickLock(p.id);
  const body = el.querySelector('.tabbody');
  sharePublisher = null;
  await ({ audio: b => tabAudio(b, 'audio'), transcript: b => tabAudio(b, 'transcript'), outline: tabOutline, merge: tabMerge, analyze: tabAnalyze, minutes: tabMinutes }[tab])(body);
  if (!p.sample && (tab === 'merge' || tab === 'analyze' || tab === 'minutes')) body.append(attachNote(p));
  // 0.39.0：每一步最上面的「分享」狀態列（目前怎麼分享、複製分享連結、發佈）；歸納總結與最後一步另有「發佈為網頁」
  if (!p.sample) {
    const slot = el.querySelector('#share-slot');
    const canPub = ['transcript', 'merge', 'analyze', 'minutes'].includes(tab);
    if (slot) slot.replaceChildren(shareBar(p, { publish: canPub ? () => (sharePublisher ? sharePublisher() : toast('這一步還沒有內容可以發佈', 'err')) : null, openSettings: jumpToCollabSettings, access: accessMenuItem(p) }));
  }
  if (!p.sample && p.collab && p.serverId) {
    setTimeout(() => { maybePromptCloudSync(p).catch(e => console.warn('同步提醒失敗', e)); }, 0);
  }
}


/** 第 4／5 步合併預覽的「編輯／儲存／取消」 */
function docEditor({ preview, getBlocks, onSave, emptyMsg }) {
  const bar = h('div.row.wrap.doc-edit-bar');
  let editing = false, ta = null;
  const api = {
    el: bar,
    cancel: () => cancel(),
    save: ev => save(ev && ev.currentTarget),
    isEditing: () => editing,
  };
  const render = () => {
    if (!editing) bar.replaceChildren(h('button.btn', { type: 'button', onclick: start }, '編輯'));
    else bar.replaceChildren(
      h('span.muted.doc-edit-state', null, '編輯中'),
      h('button.btn.primary', { type: 'button', onclick: ev => save(ev.currentTarget) }, '儲存'),
      h('button.btn', { type: 'button', onclick: () => cancel() }, '取消'),
    );
  };
  function setLock(on) {
    document.body.classList.toggle('doc-editing', !!on);
    if (on) activeEditor = api;
    else if (activeEditor === api) activeEditor = null;
  }
  function start() {
    const blocks = getBlocks() || [];
    if (!blocks.length) return toast(emptyMsg || '目前沒有可編輯的內容。', 'err');
    if (editing) cancel();
    editing = true;
    ta = h('textarea.doc.paper.narrow.doc-edit', { value: blocksToMarkup(blocks) });
    preview.hidden = true;
    preview.after(ta);
    try { ta.focus(); } catch {}
    setLock(true);
    render();
  }
  async function save(btn) {
    if (!ta) return;
    const blocks = applyEditedMarkup(getBlocks() || [], ta.value);
    if (!blocks.length) { toast('沒有可儲存的內容。', 'err'); return false; }
    // 0.34.1：存檔失敗時留在編輯畫面（以前照樣關掉編輯框、顯示「已儲存」，改的內容就不見了）
    let ok = false;
    try {
      await withBusy(btn || bar.querySelector('.primary'), '正在儲存…', async () => { await onSave(blocks); ok = true; }, { rethrow: true });
    } catch (e) {
      toast('儲存失敗，修改還在編輯框裏，請再按一次「儲存」：' + friendlyErrorMessage(e), 'err');
      return false;
    }
    if (!ok) return false;
    cancel();
    toast('已儲存修改');
    return true;
  }
  function cancel() {
    editing = false;
    if (ta) { ta.remove(); ta = null; }
    preview.hidden = false;
    setLock(false);
    render();
  }
  render();
  return api;
}

/** 對齊存檔後即時更新步驟列與「下一步」，不必整頁重載 */
function refreshStepbar(p, tab) {
  const steps = stepsOf(p);
  const k = steps.findIndex(st => st[0] === tab);
  document.querySelectorAll('ol.stepbar li').forEach((li, n) => {
    const st = steps[n];
    if (!st) return;
    const unlocked = p.sample || stepUnlocked(p, st[0], stepCtx(p));
    li.classList.toggle('done', stepDone(p, st[0]));
    li.classList.toggle('locked', !unlocked);
    const num = li.querySelector('.num');
    if (num) num.textContent = stepDone(p, st[0]) && n !== k ? '✓' : String(n + 1);
  });
  const next = steps[k + 1];
  if (!next) return;
  const a = document.querySelector(`.stepnav a[href="#/p/${p.id}/${next[0]}"]`);
  if (!a) return;
  a.classList.toggle('primary', stepDone(p, tab));
}
/** 0.37.1：雲端流程按鈕的字；有些段落還沒辨識時不寫「去贅字 → 校正 → 分段」（按下去也會先補辨識） */
function cloudRunLabel(allDone, rawCount, n, rawOnly = false) {
  if (allDone) return '✓ 已完成（再按一次會補做沒做完的部分）';
  if (!rawCount) return '開始轉逐字稿';
  if (rawOnly && rawCount >= n) return '接著整理（去贅字 → 校正 → 分段）';
  return rawCount >= n ? '繼續做完（去贅字 → 校正 → 分段）' : '繼續做完（先補辨識還沒做的段落）';
}
/** 0.36.0：改了某段逐字稿後，逐字稿頁裏各步驟的「n/總數」與勾勾跟着更新 */
function refreshStageCounts(p) {
  const n = (p && p.audio && p.audio.chunks || []).length;
  document.querySelectorAll('.step-count[data-st]').forEach(el => {
    const c = stageDoneCount(p, el.dataset.st, n);
    el.textContent = `${c}/${n}`;
    const li = el.closest('li.step'); if (li) li.classList.toggle('done', n > 0 && c === n);
  });
  // 0.36.1：清空或補回某段後，「✓ 已完成」那顆按鈕的字也跟着變（以前要重開頁面）
  const allDone = n > 0 && stageDoneCount(p, 'para', n) === n;
  const rawCount = ((p && p.stages && p.stages.raw) || []).filter(hasStageText).length;
  document.querySelectorAll('button[data-runall]').forEach(b => {
    const kind = b.dataset.runall; if (!kind || b.disabled) return;
    b.textContent = kind === 'cloud'
      ? cloudRunLabel(allDone, rawCount, n, !!p.transcribeOnly && !allDone && rawCount >= n)
      : (allDone ? '✓ 已完成（再按一次會補做沒完成的段落）' : rawCount === n ? '▶ 繼續往下做（去贅字 → 校正 → 分段）' : rawCount ? '▶ 繼續轉成逐字稿' : '▶ 開始轉成逐字稿');
    b.classList.toggle('primary', !allDone); b.classList.toggle('big', !allDone);
  });
  // 0.37.0：「完整度檢查」也跟着更新
  document.querySelectorAll('.complete-slot').forEach(el => { try { el._refresh && el._refresh(); } catch { /* 畫面已換頁 */ } });
}
const autoQuoteBusy = new Set();
const autoQuoteFailAt = new Map();
function quoteEntryRow(p, openQuotes) {
  const view = quoteEntryView(p.quotes || []);
  if (view.kind === 'hint') return h('p.hint.quote-zero', null, view.text);
  const line = quoteAutoLine(p.quotes || []);
  return h('div.quote-entry-box', null,
    h('div.row.wrap', null,
      h('button.btn.quote-entry', { type: 'button', onclick: openQuotes }, view.label),
      h('span.muted', null, view.hint)),
    line ? h('p.hint.quote-auto', null, '自動核對：' + line + '。逐字稿的口述原文都有保留，可以逐處還原。') : null,
    h('div.hint.quote-auto-live', { role: 'status' }));
}
/** 第 1 步的「黑板與圖表照片」：有照片就展開，沒有就收起來 */
function photoSection(p) {
  const n = (p.photos || []).length;
  return h('details.fold' + (n ? '' : ''), { open: n > 0 },
    h('summary', null, icon('camera'), `黑板與圖表照片${n ? `（${n} 張）` : ''}`, h('span.muted', null, '　拍下的照片會附在匯出的最後')),
    photoCard(p));
}
/** 第 1 步的「誰可以看見、一起配搭」：預設收起來 */
function collabSection(p) {
  const mode = p.webPublished ? '已發佈' : p.webIntent ? '已選擇發佈（尚未發佈）' : p.collab ? '公開協作' : '只給自己（私密）';
  // 若本機仍缺錄音或照片，先展開讓使用者看到伺服器上分享的檔案（自動載入失敗時的後路）
  const forced = !!window.__openCollabOnce; window.__openCollabOnce = false;   // 0.39.0：分享狀態列的「分享設定」從別的步驟帶過來
  const open = forced || !!(p.serverId && p.collab && (!p.audio || !((p.photos || []).length)));
  if (forced) setTimeout(() => { const b = document.getElementById('collab-settings'); if (b) try { b.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch {} }, 60);
  return h('details.fold', { id: 'collab-settings', open },
    h('summary', null, icon('users'), '誰可以看見、一起配搭', h('span.muted', null, `　目前：${mode}`)),
    projectCollabCard(p));
}
/** 匯出步驟：一行說明有幾張附圖，照片在第 1 步管理 */
function attachNote(p) {
  const n = (p.photos || []).length;
  return h('p.hint', null, icon('attachment'), `附圖：${n ? `${n} 張黑板與圖表照片會附在匯出的 Word、PDF 最後` : '沒有黑板與圖表照片'}（在第 1 步「`, h('a', { href: `#/p/${p.id}/audio` }, '錄音'), '」拍照或選照片）');
}
/* ---------- 黑板與圖表照片：匯出時附在最後的「附圖」 ---------- */
let photoCache = [];
/** 匯出逐字稿、合併稿、重點標註、歸納總結時，把照片接在最後 */
const withPhotos = blocks => (blocks && blocks.length && photoCache.length ? [...blocks, ...photoCache] : blocks);
let photoUrls = [];
function photoCard(p) {
  const cam = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, onchange: () => { const fs = [...cam.files]; cam.value = ''; add(fs); } });
  const pick = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: () => { const fs = [...pick.files]; pick.value = ''; add(fs); } });
  const grid = h('div.photogrid'); const status = h('div.hint');
  const shared = p.serverId && p.collab;
  const refreshCache = async () => { photoCache = await photoBlocks(p).catch(() => []); };
  async function render() {
    photoUrls.forEach(u => URL.revokeObjectURL(u)); photoUrls = [];
    const list = p.photos || [];
    const figs = [];
    for (const [i, ph] of list.entries()) {
      const b = await blobs.get(ph.key); if (!b) continue;
      const u = URL.createObjectURL(b); photoUrls.push(u);
      let tm;
      const cap = h('input.inp', { value: ph.caption || '', placeholder: '說明（例：黑板—神聖三一的分賜）', oninput: () => {
        ph.caption = cap.value.trim(); clearTimeout(tm); tm = setTimeout(async () => { await save(); await refreshCache(); }, 500); } });
      figs.push(h('figure.has-x', null,
        h('button.file-x', { type: 'button', title: '刪除這張照片', 'aria-label': '刪除這張照片', onclick: async ev => {
          ev.preventDefault(); ev.stopPropagation();
          if (!await confirmBox('刪除照片？', '這張照片會從這場聚會移除，匯出時也不再附上。雲端上已分享的檔案請到上面清單按 ✕ 刪除。', '刪除')) return;
          await removePhoto(p, ph.id); await save(); await refreshCache(); render();
        } }, FILE_X),
        h('img', { src: u, alt: ph.caption || ph.name, onclick: () => modal(`圖 ${i + 1}　${ph.caption || ph.name}`, h('img', { src: u, style: 'max-width:100%' })) }),
        h('span.muted', null, `圖 ${i + 1}`), cap,
        h('div.row', null,
          h('button.btn.sm', { type: 'button', disabled: i === 0, 'aria-label': '往前', onclick: async () => { movePhoto(p, ph.id, -1); await save(); await refreshCache(); render(); } }, '◀'),
          h('button.btn.sm', { type: 'button', disabled: i === list.length - 1, 'aria-label': '往後', onclick: async () => { movePhoto(p, ph.id, 1); await save(); await refreshCache(); render(); } }, '▶'))));
    }
    grid.replaceChildren(...figs);
  }
  async function add(files) {
    if (!files.length) return;
    let n = 0;
    for (const f of files) {
      status.textContent = `處理照片 ${++n}/${files.length}…`;
      let ent;
      try { ent = await addPhoto(p, f); }
      catch (e) { toast(e.message, 'err'); continue; }
      if (shared) { // 分享縮小後的版本（約 300KB），不傳幾 MB 的原圖
        const b = await blobs.get(ent.key);
        const sharePhoto = () => uploadMeetingFile(p.serverId, b ? new File([b], ent.name + '.jpg', { type: 'image/jpeg' }) : f, 'photo').then(out => { if (out && ent) { markPhotoSynced(ent, out); save(); } });
        if (typeof navigator !== 'undefined' && navigator.onLine === false) enqueueSync({ type: 'photo', projectId: p.id, entityKey: ent.id });
        else sharePhoto().catch(e => {
          if (isTransientNetError(e) || isNetworkError(e)) enqueueSync({ type: 'photo', projectId: p.id, entityKey: ent.id });
          else toast('分享照片失敗：' + e.message, 'err');
        });
      }
    }
    status.textContent = '';
    await save(); await refreshCache(); render();
    toast(shared ? '已加入附圖，並分享給一起配搭的人' : '已加入附圖');
  }
  render();
  const card = h('section.card.drop-host', { 'data-drop': 'photos' },
    h('h2.sec.m0', null, '黑板與圖表照片'),
    h('p.photo-note', null, icon('attachment'), '這裏的照片會以「圖片」的方式，附在逐字稿與會議記錄（合併稿、重點標註、歸納總結）匯出的 Word、PDF 最後的「附圖」，依順序編成圖 1、圖 2…；每張可寫說明。純文字（TXT）只會列出圖名。也可把照片拖到這裏。'),
    h('div.row.wrap', null,
      h('button.btn.sm.primary', { type: 'button', onclick: () => cam.click() }, icon('camera'), '拍黑板／圖表'), cam,
      h('button.btn.sm', { type: 'button', onclick: () => pick.click() }, icon('camera'), photoUploadLabel((p.photos || []).length)), pick),
    shared ? h('p.hint', null, '這場聚會是公開協作：照片也會分享給一起配搭的人。') : null,
    status, grid);
  bindDropZone(card, { accept: 'image/*,.jpg,.jpeg,.png,.webp,.heic,.heif,.gif', onFiles: fs => add(fs) });
  return card;
}

let sharePublisher = null;   // 目前這一步「發佈為網頁」要發佈的內容（歸納總結／標註匯出），給最上面的分享狀態列用
function pubStatusLabel(p) {
  return p && p.webPublished ? '目前：已發佈' : '目前：還沒發佈';
}

/** 選檔、錄音或使用 AI 前先確認已登入且核准（「先看範例」不必登入） */
function isApprovedUser() {
  const u = currentUser();
  return !!(u && u.status === 'approved' && !(u.quota && u.quota.paused));
}
async function requireApprovedUser() {
  const u = currentUser();
  if (!u) {
    if (session.get()) return true; // 有登入但暫時連不上後端：讓後端回覆實際原因
    if (await confirmBox('需要先登入', '選擇錄音檔或開始錄音前，請先用 Google 或 LINE 登入；第一次登入要等管理者核准。先看範例不必登入。', '前往登入')) {
      rememberLoginReturn(location.hash || '#/'); // 登入完成後回到這裏（0.30.36）
      location.hash = '#/settings';
    }
    return false;
  }
  if (u.status !== 'approved') { await modal(u.status === 'disabled' ? '帳號已停用' : '等待核准', u.status === 'disabled' ? '你的帳號已被停用，請聯絡管理者。' : '已收到你的申請，管理者核准後就能使用。'); return false; }
  if (u.quota && u.quota.paused) { await modal('本月額度已用完', '本月的總額度已用完，請聯絡管理者。'); return false; }
  return true;
}
/** 要用 AI 處理前先確認：不是範例、已登入且核准、額度還有 */
async function canRun({ ai = true } = {}) {
  if (current && current.sample) {
    await modal('這是範例', '範例的每一步都已經做好，可以直接看結果、匯出。要處理自己的錄音，請回首頁按「選擇錄音檔」。');
    return false;
  }
  if (!ai) return true;
  return requireApprovedUser();
}
/** 依逐字稿中文／英文字母比例判斷翻譯方向：中文為主預設中翻英，英文為主預設英翻中 */
function detectTransDir(text) {
  const s = String(text || '');
  const han = (s.match(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g) || []).length;
  const latin = (s.match(/[A-Za-z]/g) || []).length;
  return latin > han ? 'en2zh' : 'zh2en';
}

/** 每一步最上面的主要操作區 */
const stepCard = (title, lead, ...kids) => h('section.card.stepcard', null, h('header.stepcard-head', null, h('h2.steptitle', null, title), lead ? h('p.lead.sm', null, lead) : null), h('div.stepcard-body', null, ...kids));
/** 每一步最下面的說明（收合） */
const helpBox = (title, ...kids) => h('details.card.helpbox', null, h('summary', null, h('b', null, title)), ...kids);
const needStep = (msg, id) => h('div.notice', null, msg, ' ', h('a', { href: `#/p/${current.id}/${id}` }, '前往 →'));
async function renameProject() {
  const n = await promptBox('改名', '名稱', current.name);
  if (!n) return;
  current.name = n;
  await save();
  if (current.serverId) { try { await pushMeta(current); } catch (e) { toast('名稱已存在這台裝置，但公開協作更新失敗：' + e.message, 'err'); } }
  route();
}
async function deleteProject(p) {
  p = p || current;
  if (!p || p.sample) return;
  const remote = p.serverId && p.serverMine !== false;
  const msg = remote
    ? h('p', null, '確定刪除「', p.name, '」？這台裝置上的逐字稿會刪除，後端的錄音、照片與聚會資料也會一併刪除。')
    : h('p', null, '確定刪除「', p.name, '」？綱要、逐字稿與存在這台裝置的音訊片段都會刪除。');
  if (!await modal('刪除聚會', msg, [['取消', false], ['刪除', true, 'danger']])) return;
  if (remote) { try { await deleteBackend(p.serverId); } catch (e) { toast('後端刪除失敗：' + e.message, 'err'); return; } }
  try { await dropLive(p.id, '（使用者）刪除聚會'); } catch { /* 略過 */ }
  try { await projects.remove(p.id); }
  catch (e) { toast(e.message || '刪除失敗', 'err'); return; }
  // 0.37.1：在首頁刪掉「剛才開過的那場」時，以前只清 current、網址本來就是 #/ 不會觸發重畫：卡片留着也沒有提示
  const viewing = current && current.id === p.id && (location.hash || '').startsWith('#/p/' + p.id);
  if (current && current.id === p.id) current = null;
  if (viewing) location.hash = '#/';
  else { toast('已刪除「' + p.name + '」'); route(); }
}


/** 多篇綱要確認清單：本場放入、既有填入、新開、略過。確定後確實寫入 IndexedDB。 */
async function confirmAndDistributeOutline(host, pieces) {
  if (!pieces || pieces.length < 2) return false;
  const list = await projects.list();
  let selectedN = null;
  if (host && !extractMessageNo(host.name)) {
    const sel = h('select.inp', null,
      h('option', { value: '' }, '請選擇這場是第幾篇'),
      planOutlineDistribution({ current: host, pieces, list }).options.map(n => h('option', { value: n }, messageLabel(n))));
    const ok = await modal('這場聚會還沒標篇數', h('div', null,
      h('p', null, '這份綱要有 ' + pieces.length + ' 篇。請先選「這場是第幾篇」，本場只會放入對應的那一篇，其他篇再分配到既有或新開的聚會。'),
      h('label.fld', null, h('span', null, '這場是第幾篇'), sel)),
      [['取消', null], ['下一步', 'ok', 'primary']]);
    if (ok !== 'ok') return 'cancel';
    selectedN = +sel.value || null;
    if (!selectedN) { toast('請先選擇這場是第幾篇', 'err'); return 'cancel'; }
  }
  const plan = planOutlineDistribution({ current: host, pieces, list, selectedN });
  const keepAll = h('input', { type: 'checkbox' });
  const rowBox = h('div.split-plan-list');
  const paintRows = () => {
    const off = keepAll.checked;
    rowBox.replaceChildren(...plan.rows.map(row => {
      const locked = off || row.action === 'skip';
      const cb = h('input', { type: 'checkbox', checked: !off && row.checked, disabled: locked, onchange: ev => { row.checked = ev.target.checked; } });
      const head = row.action === 'current' ? '本場放入：' + row.label
        : row.action === 'fill' ? '放入既有：' + row.projectName
        : row.action === 'create' ? '新開：' + row.projectName
        : '略過（已有綱要）：' + row.projectName;
      return h('label.split-plan-row' + (row.action === 'skip' ? '.muted' : ''), null,
        cb, h('span', null, head, h('small.hint', null, row.note + (row.title && row.title !== row.label ? '　' + String(row.title).slice(0, 40) : ''))));
    }));
  };
  keepAll.addEventListener('change', paintRows);
  paintRows();
  const ok = await modal('這份綱要有多篇信息', h('div', null,
    h('p', null, `偵測到 ${pieces.length} 篇。請確認要怎麼分配（可個別取消勾選）。公開或私密設定會沿用目前這場。`),
    rowBox,
    h('label.tog', null, keepAll, ' 不要分篇，全部留在這場')),
    [['取消', null], ['確定', 'ok', 'primary']]);
  if (ok !== 'ok') return 'cancel';
  if (keepAll.checked) return false;
  const result = await applyOutlinePlan(plan, {
    current: host,
    list,
    createProject: d => projects.create(d),
    saveProject: p => projects.save(p),
    applyShare: host ? (p => applyShareMode(p, shareOf(host))) : null,
  });
  toast(summarizeApplyResult(result));
  return 'done';
}

/* ---------- ① 綱要 ---------- */
/** 0.35.0：沒有綱要也能做第 5 步——「不使用綱要，直接標註逐字稿」 */
function noOutlineCard(p) {
  if (p.sample || p.type === 'meeting' || (p.outline && String(p.outline.text || '').trim())) return null;
  if (!stepDone(p, 'transcript')) return null;
  const go = async () => { p.noOutline = true; await save(); location.hash = `#/p/${p.id}/analyze`; };
  if (p.noOutline) {
    return h('div.card.no-outline', null, h('p', null, '這場設定為「不使用綱要」：標註會直接做在逐字稿上。之後要用綱要，在這裏上傳或貼上即可，會回到對齊流程。'),
      h('div.row.wrap', null, h('button.btn.primary', { type: 'button', id: 'no-outline-go', onclick: go }, '前往第 5 步：標註逐字稿'),
        h('button.btn', { type: 'button', onclick: async () => { p.noOutline = false; await save(); route(); } }, '改回要用綱要')));
  }
  return h('div.card.no-outline', null, h('p', null, '沒有綱要也可以：直接在逐字稿上標註重點，再匯出或發佈。'),
    h('button.btn', { type: 'button', id: 'no-outline-go', onclick: go }, '不使用綱要，直接標註逐字稿'));
}

function tabOutline(body) {
  const p = current;
  const skip = noOutlineCard(p);
  if (skip) body.append(skip);
  outlineEditor(body, p, {
    save,
    share: p.serverId && p.collab ? async f => {
        try {
          if (typeof navigator !== 'undefined' && navigator.onLine === false) throw Object.assign(new Error('網路已中斷'), { network: true });
          return await uploadMeetingFile(p.serverId, f, 'photo');
        } catch (e) {
          if (isTransientNetError(e) || isNetworkError(e)) {
            const key = `queue-photo:${p.id}:${f.name || '照片'}`;
            await blobs.put(key, f);
            await enqueueSync({ type: 'photo', projectId: p.id, entityKey: key, payload: { blobKey: key, name: f.name || '照片' } });
            return;
          }
          throw e;
        }
      } : null,
  });
}

/** 聚會資料（0.44.0）：還沒有錄音時先放進來的綱目／提案文字。聚會信息 → 綱要；交通會議 → 預定議程（已有的內容後面接上） */
export function attachMaterial(p, text) {
  const t = String(text || '').trim();
  if (!t) return p;
  if (p.type === 'meeting') {
    p.meeting = p.meeting || {};
    p.meeting.agenda = [p.meeting.agenda, t].filter(Boolean).join('\n\n').slice(0, MATERIAL_MAX_CHARS);
  } else {
    p.outline = p.outline || { text: '', lang: 'zh', withVerses: false };
    p.outline.text = [p.outline.text, t].filter(Boolean).join('\n\n');
  }
  return p;
}

const OUTLINE_IMG = /^image\//;
const isDocx = f => /\.docx$/i.test(f.name) || f.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const isTxt = f => /\.(txt|md)$/i.test(f.name) || f.type === 'text/plain';
const isPdf = f => /\.pdf$/i.test(f.name) || f.type === 'application/pdf';

/**
 * 綱要編輯器：上傳／貼上（可編輯文字）→ 勾選生成綱目附經文與排版預覽 → 匯出綱要。
 * 聚會的第 3 步與「工具 → 生成綱目附經文」共用。host.outline = {text, lang, withVerses}
 * share(f)：公開協作的聚會，上傳的照片同時分享給配搭的人。standalone：工具頁（不建立聚會、不載網址）。
 */
function outlineEditor(body, host, { save: doSave, share = null, standalone = false, title = '上傳綱要' }) {
  host.outline = host.outline || { text: '', lang: 'zh', withVerses: false };
  const o = host.outline;
  // 只收文件類型：Android 才會直接打開「檔案」選擇器（收任何類型時會先跳出相機、相簿）
  const pickFiles = h('input', { type: 'file', accept: '.pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain', multiple: true, hidden: true, onchange: () => { const fs = [...pickFiles.files]; pickFiles.value = ''; addFiles(fs); } });
  const pickPhotos = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: () => { const fs = [...pickPhotos.files]; pickPhotos.value = ''; addFiles(fs); } });
  const drop = h('div.drop', { 'data-drop': 'outline' },
    h('b', null, '上傳綱要'), h('span', null, '把 PDF、Word、文字檔或照片拖到這裏，或按「選檔案」「拍照／相簿」。可一次選多個（依檔名順序）'),
    h('div.row.wrap.center', null,
      h('button.btn.primary', { type: 'button', onclick: () => pickFiles.click() }, icon('file'), '選檔案'),
      h('button.btn', { type: 'button', onclick: () => pickPhotos.click() }, icon('camera'), '拍照／相簿')),
    pickFiles, pickPhotos);
  bindDropZone(drop, { onFiles: fs => addFiles(fs) });
  const url = standalone ? null : urlField({ placeholder: '綱要 PDF、文字檔或公開網頁', onSubmit: loadOutlineUrl, hint: '可貼綱要 PDF、文字檔或公開網頁。由後端抓取公開網址，不接受內網或本機位址。' });
  const ta = h('textarea.editor', { spellcheck: false, value: o.text, placeholder: '辨識完成後會出現在這裏，也可以直接貼上綱要文字。\n\n格式：\n# 文件標題\n總題：…\n第一篇\n## 篇題\n讀經：…\n壹　…\n　一　…\n　　1　…\n　　　a　…' });
  const clearOutline = textFieldTools({
    getValue: () => ta.value,
    setValue: async v => { ta.value = v; o.text = v; await doSave(); await refresh(); syncOutlineStep(); },
    focus: () => ta.focus(),
    confirmTitle: '清空綱要文字？',
    confirmBody: '會清掉「可編輯文字」裏的綱要。上傳的檔案還在，可重新辨識或自行貼上。',
  });
  ta.addEventListener('input', () => { if (clearOutline.sync) clearOutline.sync(); });
  const preview = h('div.doc.paper');
  const withV = h('input', { type: 'checkbox', checked: !!o.withVerses });
  let t, cachedOutline = [];
  const upd = async () => { cachedOutline = await outlineBlocks(ta.value, { withVerses: withV.checked }); };
  const corpusWarn = h('div.notice.warn', { hidden: true }, '恢復本經文語料暫時連不上，所以經文沒有附上。請確認網路後，把「生成綱目附經文」取消再勾一次（或稍後再開這一頁）。');
  // 0.46.5：辨識或貼上綱要後，聚會還沒取名就自動取「特會訓練名稱 第N篇」
  const autoName = async () => {
    if (standalone || !host || host.sample) return;
    const nm = autoMeetingName(host, { outlineText: ta.value });
    if (!nm) return;
    host.name = nm; await doSave();
    const hd = document.querySelector('h1.ptitle'); if (hd) hd.textContent = nm;
    if (host.serverId) { try { await pushMeta(host); } catch { /* 公開協作更新失敗不擋 */ } }
  };
  const refresh = async () => { await autoName(); await upd(); corpusWarn.hidden = !(withV.checked && cachedOutline.corpusFailed); await paintBlocks(preview, cachedOutline, '<p class="hint">（預覽）</p>'); };
  const syncOutlineStep = () => { if (!standalone) refreshStepbar(host, 'outline'); };
  const commitOutline = async () => { o.text = ta.value; await doSave(); await refresh(); syncOutlineStep(); };
  ta.addEventListener('input', () => { clearTimeout(t); t = setTimeout(commitOutline, 400); });
  ta.addEventListener('paste', () => { clearTimeout(t); t = setTimeout(async () => {
    { const clean = keepOutlineEssentials(ta.value); if (clean !== ta.value) ta.value = clean; }   // 0.46.9：貼上帶有 Markdown 記號的文字時一併清掉
    if (!standalone) {
      const pieces = splitMessages(ta.value);
      if (pieces && pieces.length > 1) {
        const r = await confirmAndDistributeOutline(host, pieces);
        if (r === 'done') { ta.value = o.text || ''; await refresh(); syncOutlineStep(); return; }
      }
    }
    await commitOutline();
  }, 80); });
  withV.addEventListener('change', () => { o.withVerses = withV.checked; doSave(); refresh(); });
  const prog = h('div');
  const name = () => exportBasename(host, withV.checked ? 'outlineVerses' : 'outline');
  body.append(
    stepCard(title, '綱要的 PDF、Word、文字檔或照片（可一次選多個）' + (standalone ? '' : '，或貼上網址') + '。也可直接把綱要貼到下方「可編輯文字」。辨識或貼上後，「排版預覽」會即時照特會綱目排版。', drop, url, prog,
      share ? h('p.hint', null, '這場聚會是公開協作：上傳的照片會同時分享給一起配搭的人。') : null),
    h('div.col.outline-text', null, h('div.colhead', null, h('b', null, '可編輯文字'), clearOutline), ta),
    h('div.row.wrap', null, h('label.tog', null, withV, ' 生成綱目附經文')),
    h('p.hint', null, '勾選後，綱目每一點（和讀經）引用的經節，會自動查恢復本，逐節列在該點下面（一節一行；一個出處超過 40 節寫「從畧」）。'),
    corpusWarn,
    h('div.col.outline-preview', null, h('div.colhead', null, h('b', null, '排版預覽')), preview),
    exportBar(() => cachedOutline, name, { label: '匯出綱要', publish: true }),
    helpBox('說明：綱要的格式與注意事項',
      h('ul.tl', null,
        h('li', null, 'PDF、照片用 AI 辨識（模型：', settings.get().models.ocr, '），請對照原稿檢查；看不清楚的字會標成〔?〕。Word、文字檔直接讀取文字，不用 AI。'),
        h('li', null, 'Word 檔若用「自動編號」（壹、一、1 是 Word 自己產生的），編號讀不到；請另存成 PDF 再上傳，或在「可編輯文字」補上編號。'),
        h('li', null, '也可以不上傳，直接把綱要文字貼到「可編輯文字」。'),
        h('li', null, '匯入文字（上傳檔案、貼上）時會自動整理：去掉 Markdown 記號（** > --- 等），只留訓練名稱、主題、篇序與篇題、讀經、綱目點和已附好的經文，夾在中間不相干的文字（前言、說明、備註等）整行刪掉。讀經之前除了標題（訓練名稱、總題、篇序、篇題）以外的文字、tag、多餘標題也會自動刪掉。整份找不到綱目點時不刪。'),
        h('li', null, '每行開頭：「# 」文件標題、「總題：」、「第一篇」、「## 」篇題、「讀經：」；綱目點以 壹／一／1／a／i 開頭（英文 I. A. 1. a.）。'),
        h('li', null, '經節出處（如 弗三16～19，或「腓立比書一章二十一節上半」「羅馬書八章一至二節」）會自動認出來。勾「生成綱目附經文」，經文取自恢復本，依「綱目附經文」格式：一節一行「弗3:16　經文」，一個出處 40 節以內逐節列出，超過 40 節寫「從畧。」。'))));
  refresh();

  async function addFiles(files) {
    if (!files.length) return;
    if (o.job) { toast('上一次的辨識還在後端進行中，請等它完成或按「取消」', 'err'); return; }
    files.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant', { numeric: true }));
    const bad = files.filter(f => !(isPdf(f) || isDocx(f) || isTxt(f) || OUTLINE_IMG.test(f.type) || /\.(jpe?g|png|webp|heic|heif|gif)$/i.test(f.name)));
    if (bad.length) { toast('不支援的檔案：' + bad.map(f => f.name).join('、') + '（可用 PDF、Word .docx、文字檔、照片；舊版 .doc 請另存成 .docx 或 PDF）', 'err'); files = files.filter(f => !bad.includes(f)); }
    if (!files.length) return;
    const local = files.filter(f => isDocx(f) || isTxt(f));
    const ai = files.filter(f => !local.includes(f));
    if (ai.length && !await canRun()) return;
    const pr = progress(prog); await busyStart();
    let md = '', warn = '';
    try {
      for (const f of local) {
        pr.set(0.05, `正在讀取 ${f.name}…`);
        if (isTxt(f)) md += (md ? '\n\n' : '') + (await f.text()).trim();
        else { const r = await docxText(f); md += (md ? '\n\n' : '') + r.text; if (r.numbered > 3) warn = '（這份 Word 用了自動編號，壹、一、1 等編號可能讀不到，請檢查）'; }
      }
      if (local.length) { await loadOpenCC(); md = normalizeChinese(md, { wording: false }); }
      if (!ai.length) { pr.remove(); await finishOutline(md, o.lang || 'zh', '已讀取，請檢查一次' + warn); return; }
      // 1. 先把檔案上傳（存在 Gemini 48 小時）；大份 PDF 記下頁數，分頁辨識
      const units = [];
      for (const [k, f] of ai.entries()) {
        const file = await uploadFile(f, { name: f.name, mime: f.type || (isPdf(f) ? 'application/pdf' : 'image/jpeg'),
          onProgress: (v, note) => pr.set((k + v) / ai.length * 0.85, note || `正在上傳綱要 ${k + 1}/${ai.length}：${f.name}（${Math.round(v * 100)}%）`) });
        let n = 1;
        if (isPdf(f)) { try { n = await pdfPageCount(f); } catch { n = 1; } }
        const tag = ai.length > 1 ? f.name + ' ' : '';
        if (n >= PAGE_SPLIT && n <= 80) for (let pg = 1; pg <= n; pg++) units.push({ file, label: `${tag}第 ${pg} 頁`, what: `這份 PDF 的第 ${pg} 頁（共 ${n} 頁）` });
        else units.push({ file, label: tag ? f.name : (n > 1 ? `全部 ${n} 頁` : f.name), what: '' });
      }
      // 2. 交給後端在背景辨識（斷線、關掉頁面都不影響）；分頁時每頁一個工作，同時辨識，完成一頁就存在後端
      const model = settings.get().models.ocr;
      const label = (host.name || '綱要') + '：' + ai.map(f => f.name).join('、').slice(0, 100);
      const multi = units.length > 1;
      const pages = [];
      for (const [k, u] of units.entries()) {
        pr.set(0.85 + 0.15 * k / units.length, multi ? `正在交給後端辨識：${u.label}（${k + 1}/${units.length}）` : '正在交給後端辨識…');
        const ask = multi ? P.ocrPage(u.what || `這一份（第 ${k + 1} 份，共 ${units.length} 份；前後份是同一份綱要依序拍的）`) : '請辨識這份綱要。';
        const body = buildBody([{ file: u.file }, { text: ask }], { system: P.ocr, model, thinking: multi ? 'low' : 'medium', json: true });
        const { id } = await submitJob({ kind: 'ocr', model, body, label: label + (multi ? '：' + u.label : '') });
        pages.push({ id, label: u.label, result: null });
      }
      o.job = { pages, at: Date.now(), names: ai.map(f => f.name), local: md, warn };
      await doSave();
      pr.remove();
      if (share) {
        const imgs = ai.filter(f => !isPdf(f));
        for (const f of imgs) {
          try { await share(f); }
          catch (e) {
            if (isTransientNetError(e) || isNetworkError(e)) {
              const key = `queue-photo:${host.id}:${f.name}`;
              await blobs.put(key, f);
              await enqueueSync({ type: 'photo', projectId: host.id, entityKey: key, payload: { blobKey: key, name: f.name } });
            } else toast('分享照片失敗：' + e.message, 'err');
          }
        }
        if (imgs.length) toast('照片已分享給一起配搭的人');
      }
    } catch (e) { pr.fail(e.message); return; }
    finally { busyEnd(); }
    followJob();
  }

  /* ---- 背景辨識的狀態：可離開頁面，回來自動接著顯示；分頁辨識時，完成一頁就先存起來 ---- */
  let following = false;
  async function followJob() {
    if (following || !o.job) return;
    following = true;
    const job = o.job;
    if (!job.pages) { job.pages = [{ id: job.id, label: job.names.join('、'), result: null }]; delete job.id; await doSave(); } // 舊版：一份一個工作
    const P_ = job.pages, multi = P_.length > 1;
    const msg = h('div.jobmsg'); const bar = h('div.jobbar', null, h('i')); const list = h('ul.tl.joblist'); const det = h('div.hint');
    const btns = h('div.row.wrap');
    const box = h('div.jobbox', null, h('b', null, multi ? `綱要分頁辨識（共 ${P_.length} 頁，在後端同時進行）` : '綱要辨識（在後端進行）'), msg, multi ? bar : null, list, det, btns);
    prog.replaceChildren(box);
    let stop = false, wait = 3000;
    const st = new Map(); // id → 最後一次查到的狀態
    const isBad = j => j && (j.status === 'error' || j.status === 'stalled');
    const left = () => P_.filter(x => x.result == null);
    const paint = note => {
      const done = P_.length - left().length;
      const bad = left().filter(x => isBad(st.get(x.id)));
      if (note) msg.textContent = note;
      else if (!multi) { const j = st.get(P_[0].id); msg.textContent = j ? (P_[0].err || jobText(j)) : '查詢中…'; }
      else msg.textContent = `已完成 ${done}/${P_.length} 頁` + (bad.length ? `，${bad.length} 頁失敗（按「重新辨識失敗的頁」）` : done < P_.length ? '，其餘辨識中…' : '');
      msg.className = 'jobmsg' + (bad.length ? (bad.some(x => st.get(x.id).status === 'error') ? ' err' : ' warn') : '');
      bar.firstChild.style.width = Math.round(done / P_.length * 100) + '%';
      list.replaceChildren(...(multi ? left() : []).slice(0, 12).map(x => { const j = st.get(x.id); return h('li' + (isBad(j) ? '.err' : ''), null, h('b', null, x.label + '：'), x.err || (j ? jobText(j) : '查詢中…')); }),
        ...(multi && left().length > 12 ? [h('li', null, `…還有 ${left().length - 12} 頁`)] : []));
      det.textContent = `檔案：${job.names.join('、')}　交辦時間：${new Date(job.at).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' })}　已上傳到後端，可以離開這頁或關掉螢幕，回來會自動接著顯示結果。` +
        (multi ? '每辨識完一頁就先存起來，失敗只要重做那一頁。' : '');
      btns.replaceChildren(
        h('button.btn.sm', { type: 'button', onclick: () => { wait = 3000; tick(true); } }, icon('refresh'), '重新檢查狀態'),
        h('button.btn.sm' + (bad.length ? '.primary' : ''), { type: 'button', onclick: async () => {
          const todo = bad.length ? bad : left();
          if (!bad.length && !await confirmBox('重新辨識？', multi ? `還沒完成的 ${todo.length} 頁會從頭再辨識（已完成的頁保留，檔案不用重傳）。` : '後端會從頭再辨識一次（已上傳的檔案不用重傳）。', '重新辨識')) return;
          try { for (const x of todo) { st.set(x.id, await retryJob(x.id)); x.err = ''; } await doSave(); paint(); wait = 3000; tick(); }
          catch (e) { toast(e.message, 'err'); }
        } }, bad.length && multi ? `↻ 重新辨識失敗的頁（${bad.length}）` : '↻ 重新辨識'),
        h('button.btn.sm', { type: 'button', onclick: async () => {
          if (!await confirmBox('取消這次辨識？', '後端的工作會刪除' + (multi ? '（已完成的頁也不保留）' : '') + '；要辨識請重新上傳。', '取消辨識')) return;
          stop = true; P_.forEach(x => deleteJob(x.id)); o.job = null; await doSave(); prog.replaceChildren(); following = false;
        } }, '✕ 取消'));
    };
    let timer = null;
    async function tick(manual) {
      clearTimeout(timer);
      if (stop) return;
      if (!box.isConnected) { following = false; return; } // 離開頁面就停；回來會重新開始
      let netErr = null;
      await Promise.all(left().map(async x => {
        try {
          const j = await getJob(x.id); st.set(x.id, j);
          if (j.status === 'done') {
            try { parseJSONLoose(j.result); x.result = j.result; x.err = ''; deleteJob(x.id); }
            catch (e) { x.err = '辨識結果無法解析，請按「重新辨識」。'; st.set(x.id, { ...j, status: 'error' }); }
          }
        } catch (e) {
          if (e.status === 404) { x.err = '找不到這頁的辨識工作（可能已超過 7 天被清除），請取消後重新上傳。'; st.set(x.id, { status: 'error' }); }
          else netErr = e;
        }
      }));
      if (P_.some(x => x.result != null)) await doSave(); // 完成的頁先存在這台裝置
      if (!left().length) { stop = true; following = false; await onDone(); return; }
      if (netErr) { paint((netErr.network ? '連線不穩，' : netErr.message + '，') + `${Math.round(wait / 1000)} 秒後再查一次…（後端仍在辨識）`); wait = Math.min(30000, wait * 1.6); }
      else { paint(); wait = left().some(x => { const j = st.get(x.id); return j && (j.status === 'running' || j.status === 'queued'); }) ? 3000 : 15000; }
      if (manual) toast('已更新狀態');
      timer = setTimeout(tick, wait);
    }
    paint('查詢中…'); tick();
    async function onDone() {
      const data = mergeOutlineParts(P_.map(x => { try { return parseJSONLoose(x.result); } catch { return null; } }));
      let got = outlineToMarkup(data);
      if (data.lang !== 'en') { await loadOpenCC(); got = normalizeChinese(got, { wording: false }); }
      const lang = data.lang || 'zh';
      o.job = null; await doSave(); prog.replaceChildren();
      await finishOutline((job.local ? job.local + '\n\n' : '') + got, lang, '辨識完成，請檢查一次' + (job.warn || ''), data);
    }
  }
  async function finishOutline(md, lang, doneText, data) {
    md = keepOutlineEssentials(md);   // 0.46.9：去掉 Markdown 記號，只留訓練名稱、主題、篇題、讀經、綱目點、經文，中間不相干的文字刪掉
    if (!standalone) {
      const pieces = (data && piecesFromOutline(data)) || splitMessages(md);
      if (pieces && pieces.length > 1) {
        const r = await confirmAndDistributeOutline(host, pieces);
        if (r === 'cancel') return;
        if (r === 'done') {
          ta.value = o.text || '';
          await refresh();
          syncOutlineStep();
          const pr = progress(prog); pr.done(doneText || '已依各篇分配完成');
          return;
        }
      }
    }
    if (o.text.trim() && !await confirmBox('取代現有綱要？', '已經有綱要文字。要用這次的結果取代嗎？（取消＝接在後面）', '取代')) md = o.text.trim() + '\n\n' + md;
    o.text = md; o.lang = lang; await doSave();
    ta.value = md; await refresh();
    syncOutlineStep();
    const pr = progress(prog); pr.done(doneText);
  }
  if (o.job) setTimeout(followJob, 0); // 上次的辨識還沒拿到結果：自動接著查

  async function loadOutlineUrl(link) {
    const pr = progress(prog);
    await busyStart();
    try {
      const r = await importUrlInto({ url: link, prefer: 'outline', current: host, onProgress: (v, x) => pr.set(v, x), onDistributeOutline: pieces => confirmAndDistributeOutline(host, pieces) });
      if (r.cancelled) { pr.remove(); return; }
      if (r.distributed) {
        ta.value = host.outline.text || '';
        await refresh();
        syncOutlineStep();
        pr.done('已依各篇分配完成');
        return;
      }
      if (r.many) { location.hash = '#/'; return; }
      ta.value = host.outline.text;
      await refresh();
      syncOutlineStep();
      pr.done('已載入');
    } catch (e) { pr.fail(e.message); }
    finally { busyEnd(); }
  }
}

/* ---------- 工具：錄音降噪、生成綱目附經文 ---------- */
const TOOL_OUTLINE = 'rt-tool-outline';
function viewToolsHub(sub) {
  current = null;
  const el = main();
  const tabs = h('div.tool-hub', { 'aria-label': '工具' },
    h('a.tool-hub-card' + (sub !== 'outline' ? '.on' : ''), { href: '#/tools' }, icon('headphones'), h('span', null, h('b', null, '錄音降噪'), h('small', null, '在裝置上處理錄音與壓縮檔案')), h('span.tool-action', null, '開啟工具 ›')),
    h('a.tool-hub-card' + (sub === 'outline' ? '.on' : ''), { href: '#/tools/outline' }, icon('book'), h('span', null, h('b', null, '生成綱目附經文'), h('small', null, '為綱目查找並列出引用經節')), h('span.tool-action', null, '開啟工具 ›')));
  const box = h('div');
  el.replaceChildren(tabs, box);
  if (sub !== 'outline') {
    import('./tools.js').then(({ viewTools }) => { if (box.isConnected) viewTools(box); })
      .catch(() => { if (box.isConnected) box.replaceChildren(h('p.muted', null, '工具載入失敗，請確認網路後重新整理。')); });
    return;
  }
  let st; try { st = JSON.parse(localStorage.getItem(TOOL_OUTLINE)) || {}; } catch { st = {}; }
  // 0.30.36：名稱留空就是空的（以前預設「綱要」會跑進檔名，變成「綱要 第一篇信息綱目附經文」）；檔名改用綱要裏的總題
  const host = { name: st.name && st.name !== '綱要' ? st.name : '', outline: st.outline || { text: '', lang: 'zh', withVerses: true } };
  const keep = () => { try { localStorage.setItem(TOOL_OUTLINE, JSON.stringify({ name: host.name, outline: host.outline })); } catch {} };
  const nm = h('input.inp', { value: host.name, placeholder: '檔名（例：2026 秋季長老同工訓練 第一篇；留空就用綱要的總題）', oninput: () => { host.name = nm.value.trim(); keep(); } });
  box.append(
    h('h1.pagetitle', null, '生成綱目附經文'),
    h('p.hint', null, '只有綱目、還沒附經文的綱要：上傳或貼上，就會把每一點引用的經節查恢復本，逐節列在該點下面，可匯出 Word、PDF。不用建立聚會；內容存在這台裝置。'),
    h('label.fld', null, h('span', null, '名稱'), nm),
    h('div.row.wrap', null, h('button.btn.sm', { type: 'button', onclick: async () => {
      if (!host.outline.text.trim() || await confirmBox('清除綱要？', '清掉目前的綱要文字，重新開始。', '清除')) { host.outline.text = ''; host.name = ''; keep(); route(); }
    } }, '清除，重新開始')));
  outlineEditor(box, host, { save: keep, standalone: true, title: '上傳綱要' });
}

/* ---------- 原檔直傳：進度卡、續傳 ---------- */
// 0.50.0：一場聚會一個「上傳工作」——一選好檔案（還沒送出任何請求）就出現在畫面下方的浮動進度條，裏面有「取消上傳」；
// 同一場聚會同時只會有一個上傳在準備或進行（重複點選不會開出第二個）
const uploads = createUploadSessions();
/** 0.50.0：每場聚會的「翻譯（選用）」是打開還是摺起（重畫畫面時照舊） */
const transOpen = new Map();
/** 第 2 步放行要用到的即時狀態（只有畫面端知道） */
function stepCtx(p) {
  if (!p) return {};
  return { picking: uploads.active(p.id), uploading: isUploading(p.id), liveBusy: liveBusy(p.id), liveChunks: !!(liveChunksOf(p.id, 'rec') || liveChunksOf(p.id, 'file')) };
}
/** 選檔／拖放的入口在上傳期間鎖住（換檔要先按「取消上傳」） */
function syncPickLock(pid) {
  const on = !!(pid && uploads.active(pid));
  document.body.classList.toggle('upload-locked', on);
  document.querySelectorAll('[data-pick="step-audio"] input[type=file], input[data-upload-pick]').forEach(x => { x.disabled = on; });
}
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
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') resumeCurrentCloud(); });
  addEventListener('online', resumeCurrentCloud);
  addEventListener('pageshow', resumeCurrentCloud);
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
  const skippedFiles = (fs, ev, skipped) => {
    if (fs && fs[0]) return false;
    if (skipped && skipped.length) { trace('略過不支援的檔案：' + skipped.map(x => x.name).join('、')); toast(`「${skipped[0].name}」不是錄音或影片檔，沒有上傳。支援 mp3、m4a、wav、aac、ogg、flac、mp4、webm…`, 'err'); }
    return true;
  };
  const audioPickId = nextFileInputId('step-audio');
  const input = h('input.file-inv', { type: 'file', accept: pickerAccept(), id: audioPickId, 'data-upload-pick': '1', disabled: uploads.active(p.id), onchange: () => { const { ok, skipped } = onlyMedia(input.files); input.value = ''; if (!ok[0] && skipped.length) { toast(`「${skipped[0].name}」不是錄音或影片檔，沒有處理。`, 'err'); return; } pickSafe(ok[0], '選檔'); } });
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
            bindDropZone(zone, { accept: AUDIO_ACCEPT, onFiles: (fs, ev, sk) => { if (!skippedFiles(fs, ev, sk)) pickSafe(fs[0], '拖放'); } });
            return zone; })()),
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
  // mode === 'transcript'
  if (!p.audio && p.recording) {
    // 有網頁錄音但還沒處理成功（例如手機壓縮失敗）：直接在這裏處理
    body.append(stepCard('有一段網頁錄音還沒處理', `「${p.recording.name}」（${fmtTime(p.recording.duration || 0)}）還在這台裝置上，但還沒處理完成，所以還不能轉逐字稿。按下面的按鈕處理；處理完會自動上傳、交給 AI 辨識。`,
      h('div.row.wrap', null,
        h('button.btn.primary.big', { type: 'button', onclick: async () => {
          const b = await blobs.get(p.recording.key); if (!b) return toast('原始錄音已不在這台裝置', 'err');
          const f = new File([b], p.recording.name, { type: b.type }); f._duration = p.recording.duration; f._recKey = p.recording.key;
          window.__pendingAudio = f; location.hash = `#/p/${p.id}/audio`;
        } }, '▶ 處理這段錄音'),
        h('button.btn.big', { type: 'button', onclick: async ev => {
          ev.currentTarget.disabled = true;
          try {
            const result = await deleteWebRecording(p, {
              blobs, saveProject: () => projects.save(p), api, user: currentUser(), files: p._files || [],
              confirm: async ({ title, body, ok }) => confirmBox(title, body, ok),
            });
            if (result.cancelled) return;
            if (!result.ok) { toast(result.reason || '沒有可刪的網頁錄音', 'err'); return; }
            toast('已刪除這段網頁錄音');
            route();
          } catch (e) { toast('刪除失敗：' + errText(e), 'err'); }
          finally { ev.currentTarget.disabled = false; }
        } }, '刪除'))));
    return;
  }
  if (!p.audio) {
    // 0.50.0：錄音還在準備或上傳、邊傳邊辨識、後端已在處理：留在第 2 步顯示即時進度，資料一到就自動重畫（不再擋回第 1 步）
    const ctx = stepCtx(p);
    if (ctx.picking || ctx.uploading || ctx.liveBusy) {
      const line = h('span', null, '錄音正在準備與上傳，完成後這裏會自動顯示逐字稿進度。');
      const paint = () => { const t = liveText(p.id); if (t) line.textContent = t; };
      body.append(h('div.notice.wait', null, h('span.spin', { 'aria-hidden': 'true' }), line,
        h('div.hint', null, '上傳進度在畫面下方的浮動條，也可以在那裏「取消上傳」。可以先去第 3 步放綱目。')));
      paint();
      const pid = p.id;
      const off = onLiveChange(x => { if (x === pid) paint(); });
      const t = setInterval(async () => {
        if (!body.isConnected) { clearInterval(t); off(); return; }
        const cur = current && current.id === pid ? current : null;
        const c2 = stepCtx(cur || p);
        if ((cur && cur.audio) || !(c2.picking || c2.uploading || c2.liveBusy)) { clearInterval(t); off(); route(); }
      }, 1000);
      return;
    }
    body.append(needStep('還沒有錄音。請先完成第 1 步。', 'audio'));
    return;
  }
  if (window.__autoTranscribe === p.id && p.audio.mode !== 'text') { window.__autoTranscribe = null; setTimeout(() => startAll(), 300); }
  body.append(stagesBox, viewer,
    helpBox('說明：每一步做甚麼、怎麼保護原句',
      h('ul.tl', null, STAGES.map(st => h('li', null, h('b', null, st.name), '：', st.desc)),
        h('li', null, '去贅字會顯示刪了甚麼；校正只列出「哪裏改成甚麼」、每條可取消；分段由程式核對一字不差。'),
        h('li', null, '處理到一半關掉也沒關係，再按一次會從沒做完的段落接續。上傳或送出轉錄途中若網路中斷（飛航模式、Wi-Fi 不穩、暫時的伺服器錯誤），會自動等待恢復後只補傳還沒完成的段，不必從頭再來。'))));
  renderStages();
  function transcriptExport() {
    sharePublisher = () => publishBlocks(withPhotos(parseTranscript(fullText(p))), exportBasename(p, 'transcript'));
    return exportBar(() => withPhotos(parseTranscript(fullText(p))), () => exportBasename(p, 'transcript'), { label: '匯出逐字稿' });
  }
  function renderStages() {
    stagesBox.replaceChildren();
    refreshStepbar(p, 'transcript'); // 0.37.1：逐字稿做完重畫時一併更新上方步驟列（以前第 3 步要重新整理才解鎖）
    if (!p.audio) return;
    if (p.audio.mode === 'text') {
      stagesBox.append(stepCard(p.audio.textOnly ? '逐字稿（從後端載回來）' : '逐字稿（來自網址）',
        p.audio.textOnly ? '這台裝置沒有這場的錄音，只載回了文字。可以直接閱讀、校對、匯出；要邊聽邊校對或重做某一段，請用當初上傳或錄音的那台裝置。'
          : '這份文字來自 YouTube 字幕、網頁或文字檔，沒有對應的錄音。可以直接校對、匯出，或發佈為免登入網頁。',
        p.audio.sourceUrl ? h('p.hint', null, '來源：', p.audio.sourceUrl) : null,
        transcriptExport()));
      switchViewer();
      return;
    }
    // 舊流程分享到雲端的錄音：直接用雲端那份，不再從這台裝置一段一段上傳去辨識
    if (adoptSharedOriginal(p)) { trace('步驟二：改用雲端原檔 ' + p.audio.cloud.fileId); save(); }
    const n = p.audio.chunks.length;
    const count = st => stageDoneCount(p, st, n);
    const rawCount = (p.stages.raw || []).filter(hasStageText).length;
    const allDone = count('para') === n && n > 0;
    const running = runningPipes.get(p.id);
    const onServer = !!p.pipeline;
    const runAllBtn = h('button.btn' + (allDone || running || onServer ? '' : '.primary.big'), { type: 'button', 'data-runall': running || onServer ? '' : 'local', disabled: !!running || onServer, onclick: () => startAll() },
      onServer ? '後端處理中…（看下面的進度，不用再按）' : running ? '處理中…（看下面的進度，不用再按）' : allDone ? '✓ 已完成（再按一次會補做沒完成的段落）' : rawCount === n ? '▶ 繼續往下做（去贅字 → 校正 → 分段）' : rawCount ? '▶ 繼續轉成逐字稿' : '▶ 開始轉成逐字稿');
    // 原檔已經在雲端：舊的「上次上傳在第幾段中斷」提示已經沒有意義，清掉
    if (p.audio.cloud && xferIsActive(p.xfer) && !running && !onServer) { xferClear(p); save(); }
    const canResumeXfer = xferIsActive(p.xfer) && !running && !onServer;
    const xferBox = canResumeXfer ? h('div.notice.warn', null, xferHint(p.xfer),
      h('div.row.wrap', { style: { marginTop: '8px' } },
        h('button.btn.sm.primary', { type: 'button', onclick: () => startAll() }, '繼續續傳'),
        h('button.btn.sm.quiet', { type: 'button', onclick: async () => { xferClear(p); await save(); renderStages(); toast('已取消續傳提示；已完成的段落都還在'); } }, '取消提示'))) : null;
    if (canResumeXfer && !stagesBox._xferArm) {
      stagesBox._xferArm = () => {
        stagesBox._xferArm = null;
        if (stagesBox.isConnected && !isBusy() && !runningPipes.has(p.id) && !p.pipeline && xferIsActive(p.xfer)) {
          toast('網路已恢復，繼續從中斷處續傳…');
          startAll();
        }
      };
      addEventListener('online', stagesBox._xferArm, { once: true });
    }
    const qn = (p.quotes || []).length;
    const pend = pendingRaw(p);
    const cloudSrc = cloudSourceOf(p);
    if (cloudSrc) {
      // 新流程：錄音在雲端，後端一條龍；畫面只有一個按鈕（需要時）與一行狀態
      const L = p.lastPipeline;
      const failedLast = !onServer && L && L.status === 'error' && Date.now() - L.at < 3 * 86400e3;
      const rawOnly = !!p.transcribeOnly && !allDone && rawCount >= n;
      const btnLabel = cloudRunLabel(allDone, rawCount, n, rawOnly);
      // 0.37.1：上次沒做完時，下面紅框裏已經有「再試一次」（和這顆一樣），不再重複放一顆大按鈕
      const cloudBtn = onServer || failedLast ? null : h('button.btn' + (allDone ? '' : '.primary.big'), { type: 'button', 'data-runall': 'cloud', onclick: ev => startCloud(null, { btn: ev.currentTarget }) }, btnLabel);
      stagesBox.append(stepCard('轉成逐字稿', `錄音在雲端（${fmtTime(p.audio.duration || 0)}），不用再上傳。${rawCount || L ? '' : '上傳完成後會自動開始；'}後端依序做：逐字辨識 → 去贅字 → 用字與恢復本經文校正 → 分段。可以隨時離開；整篇每一段都做好才會用 LINE 通知你「完成」。`,
        p.audio.cloud && p.audio.cloud.state !== 'done' ? cloudCard(p) : null,
        onServer ? null : completeSlot(),
        failedLast ? h('div.warnbox.danger', { role: 'alert' }, h('b', null, '上次沒有做完'), h('p', null, L.error || '原因不明'),
          L.failed && L.failed.length ? h('p', null, L.failed.map(f => `第 ${f.i + 1} 段：${f.error}`).join('；')) : null,
          stoppedByGeminiQuota(L) ? quotaHelpBox() : null,
          h('button.btn.sm' + (stoppedByGeminiQuota(L) && settings.get().openaiKey ? '' : '.primary'), { type: 'button', onclick: ev => startCloud(null, { btn: ev.currentTarget }) }, '再試一次')) : null,
        rawOnly && !onServer ? h('div.warnbox', { role: 'status', 'data-rawonly': '' }, h('b', null, '已轉寫完成（只轉寫）'),
          h('p', null, '逐字稿已經存好，可以直接看、匯出、做歸納總結；還沒有去贅字、校正、分段，也沒有核對書報。要整理再按下面的「接著整理」（會再用一次 AI）。')) : null,
        !onServer && !allDone && rawCount < n ? processBox() : null,
        cloudBtn ? h('div.card-actions', null, cloudBtn) : null, h('div.pp'),
        onServer ? serverBox() : (failedLast ? null : lastServerNote()),
        count('correct') ? quoteEntryRow(p, openQuotes) : null,
        count('raw') ? transcriptExport() : null));
      switchViewer();
      maybeAutoQuotes(allDone, onServer);
      return;
    }
    stagesBox.append(stepCard('轉成逐字稿', p.audio.cloud && !cloudReady(p)
      ? `原檔正在上傳到雲端（${fmtTime(p.audio.duration || 0)}，進度與「取消上傳」在畫面下方的浮動條）。傳完會自動開始轉逐字稿：逐字辨識 → 去贅字 → 用字與恢復本經文校正 → 分段，做完用 LINE 通知；可以先離開這頁。`
      : p.audio.cloud
      ? `錄音原檔在雲端（${fmtTime(p.audio.duration || 0)}），不必再上傳。按下去由後端直接取用原檔依序做：逐字辨識 → 去贅字 → 用字與恢復本經文校正 → 分段。交給後端後可以離開這頁、關掉螢幕；全部做完會用 LINE 通知你，回來打開就會自動取回。`
      : canServerPipeline(p)
      ? `共 ${n} 段錄音。按下去會把錄音上傳，交給後端依序做：逐字辨識 → 去贅字 → 用字與恢復本經文校正 → 分段。上傳完就可以離開這頁、關掉螢幕或用手機做別的事；全部做完會用 LINE 通知你，回來打開就會自動取回。`
      : `共 ${n} 段錄音。按下去會依序做：逐字辨識 → 去贅字 → 用字與恢復本經文校正 → 分段（語音辨識由這台裝置直接送出，處理時請留在這個畫面）。`,
      p.audio.cloud && p.audio.cloud.state !== 'done' ? cloudCard(p) : null,
      onServer ? null : completeSlot(),
      xferBox,
      h('div.card-actions', null, runAllBtn), h('div.pp', null, running ? running.pr.el : null),
      onServer ? serverBox() : lastServerNote(),
      pend.length ? pendingBox(pend) : null,
      h('ol.steps.compact', null, STAGES.filter(st => st.id !== 'quote').map(st => {
        const c = count(st.id);
        const ready = st.id === 'raw' || count(prevStage(st.id)) > 0;
        return h('li.step' + (c === n ? '.done' : ''), null,
          h('div.step-main', null, h('b', null, st.name)),
          h('span.step-count', { 'data-st': st.id }, `${c}/${n}`),
          c ? h('button.link', { type: 'button', disabled: !ready || onServer, onclick: () => runPipeline([st.id]) }, '重做') : null);
      })),
      count('correct') ? quoteEntryRow(p, openQuotes) : null,
      count('raw') ? transcriptExport() : null));
    switchViewer();
    maybeAutoQuotes(allDone, onServer);
  }
  function prevStage(id) { return { clean: 'raw', correct: 'clean', para: 'correct' }[id]; }

  /** 0.37.0：完整度檢查放在一個框裏，改了某段逐字稿後由 refreshStageCounts 重新算（以前要重開頁面才會變） */
  function completeSlot() {
    const slot = h('div.complete-slot');
    slot._refresh = () => { const b = completeBox(); slot.replaceChildren(...(b ? [b] : [])); };
    slot._refresh();
    return slot;
  }
  /** 完整度：切段有問題（讀不到總長，整段變一段）或某段字數太少，就說清楚怎麼辦 */
  function completeBox() {
    if (p.sample) return null; // 範例：示範用的文字，不做完整度檢查（0.30.36）
    const { bad, thin, anomalies, empty } = completeness(p);
    const n = p.audio.chunks.length;
    const back = h('button.btn.sm.primary', { type: 'button', onclick: () => { location.hash = `#/p/${p.id}/audio`; } }, '回第 1 步重新處理錄音');
    async function rerunAnomalies(idxs) {
      const useBackup = h('input', { type: 'checkbox' });
      const body = h('div', null,
        h('p', null, `將重跑第 ${idxs.map(i => i + 1).join('、')} 段的語音辨識。其他段不會重做。`),
        h('label.tog', null, useBackup, ` 改用備援轉錄模型（${{ llm: 'Gemini 聽寫', transcribe: 'Gemini 專用辨識', cfwhisper: 'Cloudflare Whisper' }[backupRawEngine(p)] || '備援'}）`),
        h('p.hint', null, '這場用的是在裝置上處理過的音檔（舊版可能降過噪）。若懷疑人聲被壓太小：請回第 1 步重新選原始錄音檔，現在預設直接上傳原檔辨識，不降噪。'));
      if (cloudSourceOf(p)) {
        // 雲端有原檔：只重做這幾段，後端直接取用雲端原檔的那一段時間，不必重新上傳
        if (!await modal('重做這幾段？', h('p', null, `將由後端重新聽寫第 ${idxs.map(i => i + 1).join('、')} 段（只聽那一段時間），再接著去贅字、校正、分段。其他段不會動。`), [['取消', false], ['開始重做', true, 'primary']])) return;
        return startCloud(idxs);
      }
      if (!await modal('重跑異常段？', body, [['取消', false], ['開始重跑', true, 'primary']])) return;
      for (const i of idxs) clearRawChunk(p, i);
      p._onlyChunks = idxs.slice();
      p._rawEngine = useBackup.checked ? backupRawEngine(p) : null;
      await save();
      try { await runPipeline(['raw']); }
      finally { delete p._onlyChunks; delete p._rawEngine; }
    }
    if (bad) return h('div.warnbox', null,
      h('b', null, '這段錄音沒有正確切段，逐字稿很可能不完整'),
      h('p', null, '處理錄音時讀不到總長度，整段錄音被當成一段（顯示 00:00–00:00），超過 AI 一次能聽的長度，只能聽寫一部分。'),
      h('p', null, '請回第 1 步按「重新處理錄音」（網頁錄的）或重新選檔。新版會先算出正確長度，切成約 8～10 分鐘一段，每段都完整辨識。'),
      back);
    if (empty && empty.length) return h('div.warnbox.danger', { role: 'alert' },
      h('b', null, `第 ${empty.map(i => i + 1).join('、')} 段沒有逐字稿（結果是空的）`),
      h('p', null, cloudSourceOf(p) ? '按下面的按鈕，後端會直接取用雲端原檔的那一段時間重新聽寫，再接著去贅字、校正、分段；其他段不會動。' : '請重跑這幾段。'),
      h('button.btn.sm.primary', { type: 'button', onclick: () => rerunAnomalies(empty) }, '重做這幾段'));
    if (anomalies && anomalies.length) {
      const idxs = anomalies.map(a => a.i);
      return h('div.warnbox.danger', { role: 'alert' },
        h('b', null, `第 ${idxs.map(i => i + 1).join('、')} 段偵測到嚴重重複迴圈或異常，建議重跑`),
        h('p', null, anomalies.map(a => `第 ${a.i + 1} 段：${a.summary}`).join('。') + '。'),
        h('p', null, cloudSourceOf(p) ? '這樣的結果不能當成正常逐字稿。按「重跑異常段」，後端會直接取用雲端原檔的那一段時間重新聽寫（不必重新上傳）；也可以先在下面聽一下那一段，若本來就是唱詩或安靜可不理會。' : '這樣的結果不能當成正常逐字稿。請重跑異常段；或回第 1 步重新處理錄音。'),
        h('div.row.wrap', null,
          h('button.btn.sm.primary', { type: 'button', onclick: () => rerunAnomalies(idxs) }, '重跑異常段'),
          idxs.length === 1 ? null : h('span.muted', null, '也可只重跑其中一段：到下面「檢視與校對」選該段後，仍可用這個按鈕一次重跑全部異常段。'),
          cloudSourceOf(p) ? null : back));
    }
    if (thin.length) return h('div.warnbox', null,
      h('b', null, `${thin.length} 段字數偏少，可能沒聽寫完整`),
      h('p', null, thin.map(x => `第 ${x.i + 1} 段每分鐘約 ${x.rate} 字`).join('、') + '（一般講話每分鐘約 150～250 字；中間有長時間唱詩、禱告或安靜也會偏少）。'),
      h('p', null, cloudSourceOf(p) ? '可以到下面「檢視與校對」邊聽邊看；要重新辨識，按下面的「重跑這些段」（後端直接取用雲端原檔，不必重新上傳）。' : '可以到下面「檢視與校對」邊聽邊看；要重新辨識，按「逐字辨識」右邊的「重做」，或按下面的「重跑這些段」。'),
      h('button.btn.sm', { type: 'button', onclick: () => rerunAnomalies(thin.map(x => x.i)) }, '重跑這些段'));
    const done = p.audio.chunks.filter(c => ['para', 'correct', 'clean', 'raw'].some(st => hasStageText((p.stages[st] || [])[c.i]))).length;
    if (done === n && n > 0) return h('p.hint.okline', null, `✓ 完整度檢查：${n} 段都有逐字稿，字數正常。`);
    return null;
  }

  /** 後端辨識中的段落：狀態、重新檢查、重新辨識 */
  function pendingBox(pend) {
    const list = h('ul.tl'); const at = h('span.muted');
    const box = h('div.jobbox', null,
      h('b', null, `${pend.length} 段錄音在後端辨識中`),
      h('div.hint', null, '已上傳，後端會繼續辨識；可以離開這頁或關掉螢幕。回來按上面的「繼續轉成逐字稿」就會取回結果並接著做。'),
      list,
      h('div.row.wrap', null,
        h('button.btn.sm.primary', { type: 'button', disabled: runningPipes.has(p.id), onclick: () => runPipeline(['raw', 'clean', 'correct', 'para']) }, '▶ 取回結果並接著做'),
        h('button.btn.sm', { type: 'button', onclick: ev => withBusy(ev.currentTarget, '正在檢查狀態…', () => check(true), { err: '檢查狀態失敗：' }) }, icon('refresh'), '重新檢查狀態'), at));
    async function check(manual) {
      const rows = []; let gone = 0;
      for (const r of pend.sort((a, b) => a.i - b.i)) {
        let t, bad = false;
        try { const j = await getRawJob(r.id); t = jobText(j); bad = j.status === 'error' || j.status === 'stalled'; if (j.status === 'done') t = '辨識完成，按「取回結果並接著做」'; }
        catch (e) {
          if (e.status === 404) {
            // 後端已沒有這個工作（結果已經取回，或重複交辦後被清掉）：拿掉這筆，不再顯示
            if (p.jobs && p.jobs[r.key] && p.jobs[r.key].id === r.id) { delete p.jobs[r.key]; await save(); }
            gone++; continue;
          }
          t = e.network ? '連線不穩，查不到狀態（後端仍在辨識）' : e.message;
        }
        rows.push(h('li', null, h('b', null, `第 ${r.i + 1} 段：`), t, bad ? h('button.link', { type: 'button', onclick: ev => withBusy(ev.currentTarget, '正在重新交給後端…', async () => {
          await retryRawJob(r.id); toast(`第 ${r.i + 1} 段已重新交給後端辨識`); await check();
        }, { err: '重新辨識失敗：' }) }, '　↻ 重新辨識') : null));
      }
      if (gone && !rows.length) { if (!runningPipes.has(p.id)) renderStages(); return; }
      list.replaceChildren(...rows);
      at.textContent = '更新於 ' + new Date().toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      if (manual) toast('已更新狀態');
    }
    check();
    return box;
  }

  /* ---- 後端自動處理：上傳完交給後端，離開頁面也繼續；這頁開著時每幾秒取回進度與結果 ---- */
  async function startAll() {
    if (p.audio && p.audio.cloud && !cloudReady(p)) { toast('原檔還在上傳到雲端，上傳完成後才能開始辨識；可以先去做別的事，回來再按。', 'err'); return; }
    if (p.pipeline) { toast('後端已經在處理了，請看下面的進度'); return; }
    if (runningPipes.has(p.id)) { toast('已經在處理了，請看下面的進度'); return; }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      await enqueueSync({ type: 'ai', projectId: p.id, payload: { action: 'startAll' } });
      toast(aiWaitText());
      return;
    }
    if (cloudSourceOf(p)) return startCloud();
    if (!canServerPipeline(p)) return runPipeline(ALL);
    if (!await canRun()) return;
    const box = stagesBox.querySelector('.pp'); box.replaceChildren();
    const ctl = createResumeCtl();
    const pr = progress(box, { onCancel: () => ctl.cancel('已停止') });
    const hooks = {
      onWait: msg => { pr.set(null, msg); pr.showResume({ onRetry: () => ctl.retryNow(), onCancel: () => ctl.cancel() }); },
      onResume: msg => { pr.hideResume(); pr.set(null, msg); toast(msg); },
    };
    runningPipes.set(p.id, { pr, stop: () => ctl.cancel('已停止') });
    const btn = stagesBox.querySelector('.btn.big'); if (btn) busyOn(btn, '正在上傳錄音…（上傳完就可以離開）');
    await busyStart();
    let ok = false;
    try {
      const r = await startServerPipeline(p, { onProgress: (v, t) => pr.set(v, t + '（上傳完就可以離開這頁）'), ctl, signal: ctl.signal, ...hooks });
      ok = true;
      if (r) toast('已交給後端處理：可以離開這頁或關掉螢幕，做完會用 LINE 通知你');
      else toast('每一段都已經完成了');
    } catch (e) {
      console.error(e);
      if (e.status === 404 && !p.pipeline) {
        // 後端還是舊版（沒有自動處理）：改用原來的方式在這台裝置上接著做
        runningPipes.delete(p.id); busyEnd(); ok = false;
        pr.remove(); renderStages();
        return runPipeline(ALL);
      }
      if (e.cancelled || e.stopped) pr.fail('已取消自動續傳。已上傳的段落會保留，可再按「繼續轉成逐字稿」接續。');
      else pr.fail((e.network || e.timeout || e.transient || navigator.onLine === false ? '網路中斷：' : '交給後端失敗：') + e.message + '（已上傳的段落會保留，可再按一次接續）');
    } finally {
      if (!runningPipes.has(p.id) && !ok && !pr.el.isConnected) return; // 已改用原來的方式
      runningPipes.delete(p.id); busyEnd();
      if (stagesBox.isConnected) { const failed = !ok; renderStages(); if (failed) { const pp = stagesBox.querySelector('.pp'); pp?.append(pr.el, h('div.row.wrap', { style: { marginTop: '8px' } }, h('button.btn.sm.primary', { type: 'button', onclick: () => startAll() }, '再試一次'))); } }
      if (ok) poll();
    }
  }
  /** Gemini 額度用完而停下：說明＋改用其他辨識模型接著做（0.30.31；已做好的段落不重做） */
  function quotaHelpBox() {
    const help = geminiQuotaHelp({ type: p.type, hasOpenai: !!settings.get().openaiKey });
    return h('div.quota-help', null,
      h('b', null, help.title),
      ...help.lines.map(t => h('p', null, t)),
      ...help.choices.map(c => h('div', null,
        h('button.btn.sm.primary', { type: 'button', onclick: ev => startCloud(null, { engine: c.engine, btn: ev.currentTarget }) }, c.label),
        h('p.hint', null, c.note))));
  }
  /** 新流程：錄音已在雲端，只送一次範本給後端（不上傳錄音）；only＝只重做這幾段；engine＝這次改用的辨識模型（'openai'） */
  // 0.37.1：連按兩下「再試一次」「改用 OpenAI 接著做」不會送出兩次；轉圈圈顯示在按下的那顆按鈕上
  let cloudStarting = false;
  async function startCloud(only = null, { engine = '', btn: clicked = null } = {}) {
    if (p.pipeline) { toast('後端已經在處理了，請看下面的進度'); return; }
    if (cloudStarting) return;
    cloudStarting = true;
    try { await startCloudOnce(only, engine, clicked); } finally { cloudStarting = false; }
  }
  async function startCloudOnce(only, engine, clicked) {
    if (!await canRun()) return;
    const btn = (clicked && clicked.isConnected && clicked) || stagesBox.querySelector('.btn.big');
    try {
      const r = btn ? await withBusy(btn, '正在交給後端…', () => startOrigPipeline(p, { only, engine }), { rethrow: true }) : await startOrigPipeline(p, { only, engine });
      trace('交給後端處理（雲端原檔）' + (only ? '：重做第 ' + only.map(i => i + 1).join('、') + ' 段' : '') + (engine === 'openai' ? '：改用 OpenAI 辨識' : ''));
      if (r) toast(engine === 'openai' ? '已改用 OpenAI 交給後端接著做：已做好的段落不會重做，做完會用 LINE 通知你' : '已交給後端：可以離開這頁或關掉螢幕，做完會用 LINE 通知你');
      else toast('每一段都已經完成了');
    } catch (e) {
      console.error(e);
      trace('交給後端失敗：' + errText(e));
      p.lastPipeline = { status: 'error', error: '交給後端失敗：' + errText(e), at: Date.now() };
      await save();
      toast('交給後端失敗：' + errText(e), 'err');
    }
    if (stagesBox.isConnected) renderStages();
    if (p.pipeline) poll();
  }
  async function poll() {
    clearTimeout(pollT);
    if (!stagesBox.isConnected || !p.pipeline) return;
    try {
      const v = await pullServerPipeline(p);
      if (v) v._rx = Date.now();
      lastView = v;
      if (v && v.status !== 'running') {
        if (v.status === 'done') toast(v.error ? `後端處理完成（${v.error}）` : p.transcribeOnly ? '逐字辨識完成（只轉寫）：還沒有整理，要整理請按「接著整理」' : '後端處理完成：逐字稿都做好了');
        else if (v.status === 'error') toast('後端處理停止：' + (v.error || ''), 'err');
        const keptN = new Set((v.keptSlots || []).map(k => k.split(':')[0])).size;
        if (keptN) toast(`有 ${keptN} 段你在處理期間自己改過，已保留你的修改，沒有換成後端的結果。`);
        renderStages(); return;
      }
      // 正在編輯逐字稿時不要整個重畫（會蓋掉還沒存的修改），只更新進度
      const editing = viewer.contains(document.activeElement);
      if (v && v.changed && !editing) renderStages();
      else { const sb = stagesBox.querySelector('.srvbox'); if (sb) sb.replaceWith(serverBox()); }
    } catch (e) {
      const sb = stagesBox.querySelector('.srvbox .srvmsg'); if (sb) sb.textContent = (e.network ? '連線不穩，稍後再查（後端仍在處理）' : e.message);
    }
    if (p.pipeline) pollT = setTimeout(poll, document.visibilityState === 'visible' ? 6000 : 30000);
  }
  function serverBox() {
    if (cloudSourceOf(p)) return cloudPipeBox();
    const v = lastView && lastView.chunks ? lastView : null;
    const n = v ? v.chunks.length : (p.pipeline.n || p.audio.chunks.length);
    const done = v ? v.chunks.filter(c => c.stage === 'done').length : 0;
    const frac = v && n ? v.chunks.reduce((a, c) => a + (STAGE_W[c.stage] ?? 0), 0) / n : 0;
    const bar = h('div.prog', null, h('div.prog-fill', { style: { width: Math.round(frac * 100) + '%' } }),
      h('div.prog-txt', null, v ? `後端處理中：${done}/${n} 段完成（${Math.round(frac * 100)}%）${etaText(pipelineEtaSec(v)) ? '・' + etaText(pipelineEtaSec(v)) : ''}${cooldownLine(v) ? '・' + cooldownLine(v) : ''}` : '後端處理中…正在查詢進度'));
    return h('div.jobbox.srvbox', null,
      h('b', null, '已交給後端處理'),
      h('div.hint', null, '可以離開這頁、關掉螢幕或用手機做別的事，不會中斷。全部做完會用 LINE 通知你（用 LINE 登入、並加入官方帳號好友才收得到）；回來打開這頁就會自動取回結果。'),
      bar,
      v ? h('ul.tl', null, v.chunks.map(c => h('li', null, h('b', null, `第 ${c.i + 1} 段：`),
        STAGE_ZH[c.stage] || c.stage,
        c.stage === 'raw' && c.mode === 'llm' ? '（改用聽寫）' : '',
        c.error ? h('span.muted', null, `　${c.stage === 'error' ? '' : '暫時失敗，稍後自動重試：'}${c.error}`) : null))) : null,
      h('div.srvmsg.muted'),
      h('div.row.wrap', null,
        h('button.btn.sm', { type: 'button', onclick: ev => withBusy(ev.currentTarget, '正在更新…', async () => { await poll(); }, { ok: '已更新狀態', err: '更新失敗：' }) }, icon('refresh'), '重新整理'),
        h('button.btn.sm', { type: 'button', onclick: ev => withBusy(ev.currentTarget, '正在停止…', async () => {
          if (!await confirmBox('停止後端處理？', '已經做好的段落會保留；沒做完的停下來，之後可以再按「繼續」。', '停止')) return;
          await stopServerPipeline(p); toast('已停止'); await poll();
        }, { err: '停止失敗：' }) }, '✕ 停止')));
  }
  /** 新流程的狀態：只有一行「階段 X/4・名稱 百分比・已用時間」，有錯誤就寫出真正的原因 */
  function cloudPipeBox() {
    const v = lastView && lastView.chunks ? lastView : null;
    const line = h('div.prog-txt', null, cloudStatusLine(v, p));
    if (cooldownLine(v)) { const tk = setInterval(() => { if (!line.isConnected) return clearInterval(tk); line.textContent = cloudStatusLine(v, p); }, 1000); }   // 冷卻倒數每秒更新
    const errs = v ? v.chunks.filter(c => c.error) : [];
    const span = c => { const ch = (v.segments || p.audio.chunks || []).find(x => x.i === c.i) || {}; return `${fmtTime(ch.start || 0)}–${fmtTime((ch.start || 0) + (ch.dur || 0))}`; };
    return h('div.jobbox.srvbox', null,
      h('b', null, p.pipeline && p.pipeline.redo ? `正在重做第 ${p.pipeline.redo.map(i => i + 1).join('、')} 段` : '後端處理中'),
      h('div.prog', null, h('div.prog-fill', { style: { width: cloudStatusPct(v) + '%' } }), line),
      h('div.hint', null, '可以離開這頁、關掉螢幕或做別的事，不會中斷；全部做完會用 LINE 通知你（用 LINE 登入並加官方帳號好友才收得到），回來打開就會取回結果。'),
      errs.length ? h('ul.tl', null, errs.map(c => h('li', null, h('b', null, span(c) + '：'), c.stage === 'error' ? c.error : `暫時出錯，稍後自動重試（${c.error}）`))) : null,
      v && v.error && v.status === 'running' ? h('div.muted', null, v.error) : null,
      h('div.srvmsg.muted'),
      h('div.row.wrap', null,
        h('button.btn.sm', { type: 'button', onclick: ev => withBusy(ev.currentTarget, '正在更新…', async () => { await poll(); }, { ok: '已更新狀態', err: '更新失敗：' }) }, '重新整理狀態'),
        h('button.btn.sm', { type: 'button', onclick: ev => withBusy(ev.currentTarget, '正在停止…', async () => {
          if (!await confirmBox('停止後端處理？', '已經做好的部分會保留；之後可以再按「開始轉逐字稿」接著做。', '停止')) return;
          await stopServerPipeline(p); toast('已停止'); await poll();
        }, { err: '停止失敗：' }) }, '停止')));
  }
  function lastServerNote() {
    const L = p.lastPipeline; if (!L || Date.now() - L.at > 3 * 86400e3) return null;
    const nt = L.notify;
    return h('div.hint', null,
      L.status === 'done' ? '上次由後端處理完成。' : L.status === 'stopped' ? '上次後端處理已停止。' : `上次後端處理停止：${L.error || ''}`,
      L.failed && L.failed.length ? ` 失敗的段落：${L.failed.map(f => `第 ${f.i + 1} 段（${f.error}）`).join('；')}，可以按「繼續」重做。` : '',
      nt ? ` ${lineNotifyText(nt)}` : '');
  }
  if (p.pipeline) setTimeout(poll, 200);

  async function runPipeline(list) {
    if (p.pipeline) { toast('後端正在處理這場，請看下面的進度'); return; }
    if (runningPipes.has(p.id)) { toast('已經在處理了，請看下面的進度'); return; }
    if (!await canRun()) return;
    // 按「✕」或「取消」：不再等下去（後端已在辨識的段落會繼續，之後按「繼續」取回）
    const ctl = createResumeCtl();
    const box = stagesBox.querySelector('.pp'); box.replaceChildren();
    const pr = progress(box, { onCancel: () => ctl.cancel('已停止') });
    const hooks = {
      onWait: msg => { pr.set(null, msg); pr.showResume({ onRetry: () => ctl.retryNow(), onCancel: () => ctl.cancel() }); },
      onResume: msg => { pr.hideResume(); pr.set(null, msg); toast(msg); },
    };
    runningPipes.set(p.id, { pr, stop: () => ctl.cancel('已停止') });
    const btn = stagesBox.querySelector('.btn.big'); if (btn) busyOn(btn, '正在處理…（看下面的進度，不用再按）');
    await busyStart();
    const n = p.audio.chunks.length;
    // 只顯示「目前這一階段」的百分比；整體進度用「階段 X/Y」文字表示（不再有第二個百分比）
    const upPhase = list.includes('raw') ? 1 : 0, phases = list.length + upPhase;
    const phaseTag = (si, name) => `階段 ${si + 1 + upPhase}/${phases}・${name}`;
    try {
      p.xfer = createXfer({ kind: 'stage', total: n, done: [...Array(n).keys()].filter(i => list.every(st => p.stages[st] && hasStageText(p.stages[st][i]))) });
      await save();
      if (list.includes('raw')) {
        // 先把要辨識的段落全部上傳、交給後端（各段同時辨識；之後斷線也不影響）
        const sent = await submitAllRaw(p, { all: list.length === 1, only: p._onlyChunks, onProgress: (v, t) => pr.set(v, `階段 1/${phases}・上傳錄音：${t || ''}`), ctl, signal: ctl.signal, ...hooks });
        if (sent) toast(`已把 ${sent} 段交給後端辨識，可以離開這頁；回來按「繼續」取回結果`);
      }
      for (const st of list) {
        const name = STAGES.find(x => x.id === st).name;
        const si = list.indexOf(st);
        for (let i = 0; i < n; i++) {
          if (p._onlyChunks && !p._onlyChunks.includes(i)) continue;
          if (list.length > 1 && p.stages[st] && hasStageText(p.stages[st][i])) continue; // 一鍵跑：已完成的段落略過（可接續）；0.37.1：清空成空白的段落要重做，和上面「已完成 X 段」的算法一致
          const note = () => `${phaseTag(si, name)}：${stageNote(p, st, i, n)}`;
          const useEta = st === 'clean' || st === 'correct' || st === 'para';
          if (useEta) {
            pr.startEta({
              stageIndex: 0, stageTotal: 1, index: i + 1, total: n,
              chars: (latestText(p, i) || '').length, kind: st, textFn: note,
            });
          } else pr.set(i / n, note());
          try {
            await withNetResume(
              () => STAGE_FN[st](p, i, { onProgress: (v, t) => {
                if (useEta) { if (t) pr.set(null, `${phaseTag(si, name)}：${t}`); }
                else pr.set((i + v) / n, t ? `${phaseTag(si, name)}：${t}` : note());
              } }),
              { ctl, signal: ctl.signal, action: '處理', done: i, total: n, current: i + 1, ...hooks },
            );
          } finally { pr.stopEta(); }
          pr.set((i + 1) / n, note());
          xferMarkDone(p.xfer, i);
          await save();
        }
      }
      xferClear(p);
      await save();
      pr.done('完成'); toast('處理完成');
    } catch (e) {
      console.error(e); await save();
      if (e.stopped || e.cancelled) {
        pr.fail('已停止。已完成的部分都已保存；已交給後端的段落會繼續辨識，之後按「繼續轉成逐字稿」取回。');
      } else pr.fail(e.message + '（已完成的部分都已保存，可再按一次接續）');
    }
    finally {
      runningPipes.delete(p.id); busyEnd();
      const failed = pr.el.classList.contains('fail');
      if (stagesBox.isConnected) { renderStages(); if (failed) { const pp = stagesBox.querySelector('.pp'); pp?.append(pr.el, h('div.row.wrap', { style: { marginTop: '8px' } }, h('button.btn.sm.primary', { type: 'button', onclick: () => startAll() }, '再試一次'))); } }
      // 中途離開又回來（畫面換了一份）：重新整理這一頁，顯示最新結果
      else if (location.hash.startsWith(`#/p/${p.id}/transcript`)) window.dispatchEvent(new HashChangeEvent('hashchange'));
    }
  }

  /* ---- 檢視與校對 ---- */
  async function switchViewer(mutate) {
    const run = async () => {
      if (viewerDraft) {
        const prev = viewerDraft;
        viewerDraft = null;
        try { await prev.flush(); } catch { /* 失敗已提示，仍切換畫面以免卡住 */ }
        prev.detach();
      }
      if (mutate) mutate();
      if (vDiff) await ensureDiffLib();
      paintViewer();
    };
    viewerSwitch = viewerSwitch.then(run, run);
    return viewerSwitch;
  }
  function paintViewer() {
    viewer.replaceChildren();
    const n = p.audio.chunks.length;
    const avail = [...STAGES.filter(st => st.id !== 'quote' || (p.stages.quote || []).some(x => x != null)).filter(st => (p.stages[st.id] || []).some(x => x != null)).map(st => [st.id, st.name])];
    if (!avail.length) return;
    if (!vStage || !avail.find(a => a[0] === vStage)) vStage = avail[avail.length - 1][0];
    const stageSel = h('select.inp.sm', { onchange: () => switchViewer(() => { vStage = stageSel.value; }) }, avail.map(([id, nm]) => h('option', { value: id, selected: id === vStage }, nm)));
    const chunkSel = h('select.inp.sm.chunk-sel', { onchange: () => switchViewer(() => { vChunk = +chunkSel.value; }) },
      p.audio.chunks.map(c => h('option', { value: c.i, selected: c.i === vChunk }, p.audio.textOnly ? `第 ${c.i + 1} 段` : `第 ${c.i + 1} 段（${fmtTime(c.start)}–${fmtTime(c.start + c.dur)}）`)));
    const diffT = h('input', { type: 'checkbox', checked: vDiff, onchange: () => switchViewer(() => { vDiff = diffT.checked; }) });
    const stage = vStage;
    const chunkIndex = vChunk;
    const text = (p.stages[stage] || [])[chunkIndex] ?? '';
    const prevMap = { clean: 'raw', correct: 'clean', para: 'correct', quote: 'para' };
    const prevText = prevMap[stage] && (p.stages[prevMap[stage]] || [])[chunkIndex];
    const c = p.audio.chunks[chunkIndex];
    const player = h('div.player-lazy');
    const playBtn = h('button.btn.sm', { type: 'button' }, '▶ 播放錄音');
    const mountPlayer = () => {
      // 0.36.1：先顯示「正在載入錄音…」；找不到檔案或下載失敗時說明原因並可再試（以前只剩一個不能播的播放器）
      const el = h('audio.player', { controls: true, preload: 'metadata', autoplay: true });
      const note = h('p.hint', { role: 'status' }, '正在載入錄音…');
      player.replaceChildren(el, note);
      const ok = (src, seek) => { if (!el.isConnected) { URL.revokeObjectURL(src); return; } /* 0.37.1：載入期間已換段或離開：不在背景自動播放 */ el.src = src; if (seek) el.addEventListener('loadedmetadata', () => { el.currentTime = c.start; }, { once: true }); note.remove(); };
      const fail = msg => { const again = h('button.btn.sm', { type: 'button', onclick: ev => { ev.preventDefault(); mountPlayer(); } }, '再試一次'); player.replaceChildren(h('p.hint.err', { role: 'alert' }, msg), again); };
      el.addEventListener('error', () => { if (el.src) fail('這段錄音無法播放（檔案可能已損壞或格式不支援）。'); }, { once: true });
      if (c.blobKey) blobs.get(c.blobKey).then(b => (b ? ok(URL.createObjectURL(b), false) : fail('這台裝置上找不到這段錄音（可能已清除瀏覽器資料）。'))).catch(() => fail('讀取這段錄音失敗。'));
      else if (p._wholeFile) ok(URL.createObjectURL(p._wholeFile), true);
      else if (p.audio.cloud || p.audio.origKey) getOriginalFile(p).then(f => (f ? ok(URL.createObjectURL(f), true) : fail('雲端的原檔還沒準備好或已不在，請稍後再試。'))).catch(() => fail('下載雲端錄音失敗，請確認網路後再試。'));
      else fail('這場聚會沒有可以播放的錄音。');
    };
    playBtn.onclick = ev => { ev.preventDefault(); mountPlayer(); };
    player.append(playBtn);
    const ta = h('textarea.editor.tall', { value: text, spellcheck: false });
    let taDraft = null;
    const clearTa = textFieldTools({
      getValue: () => ta.value,
      setValue: async v => { ta.value = v; p.stages[stage] = p.stages[stage] || []; p.stages[stage][chunkIndex] = v; markTranslationStale(p); await save(); taDraft && taDraft.markSaved(); refreshStepbar(p, 'transcript'); refreshStageCounts(p); },
      focus: () => ta.focus(),
      copyLabel: '複製本段',
      copiedLabel: '已複製本段',
      confirmTitle: '清空這段逐字稿？',
      confirmBody: '只會清空目前這一段、目前這個步驟的文字。清空後可自行貼上，或重做這一步。',
    });
    viewerDraft = taDraft = bindAutosave(ta, {
      write: v => { p.stages[stage] = p.stages[stage] || []; p.stages[stage][chunkIndex] = v; markTranslationStale(p); },
      save, delay: 700,
      onSaved: () => { clearTa && clearTa.sync(); refreshStepbar(p, 'transcript'); refreshStageCounts(p); },
    });
    ta.addEventListener('input', () => clearTa && clearTa.sync());
    const flag = p.flags && p.flags[vStage + vChunk];
    const copyAll = h('button.btn.sm.quiet.field-tool', { type: 'button', title: '複製整份逐字稿' }, '複製全文');
    copyAll.onclick = async () => {
      const all = fullText(p);
      if (!all.trim()) return toast('還沒有可以複製的逐字稿');
      try {
        await navigator.clipboard.writeText(all);
        copyAll.textContent = '已複製全文';
        setTimeout(() => { if (copyAll.isConnected) copyAll.textContent = '複製全文'; }, 1600);
      } catch { toast('無法自動複製，請長按文字框自行複製', 'err'); }
    };
    const card = h('div.card', null,
      h('div.viewer-head', null,
        h('h2.sec.m0', null, '檢視與校對'),
        h('div.viewer-chunk-row', null, h('span.viewer-chunk-lab', null, '第幾段'), chunkSel),
        h('div.row.wrap.viewer-tools', null, stageSel, prevText ? h('label.tog', null, diffT, ' 顯示和上一步的差異') : null, copyAll, vDiff && prevText ? null : clearTa)),
      p.sample || p.audio.mode === 'text' ? h('p.hint', null, p.audio.textOnly ? '這台裝置沒有這場的錄音，所以不能播放。' : p.audio.mode === 'text' ? '這份逐字稿來自網址，沒有錄音可播放。' : '（範例沒有聲音；自己的聚會在這裏可以邊聽錄音邊校對）') : player,
      flag ? h('div.notice.warn', null, flag) : null,
      vDiff && prevText ? h('div.diff', { html: diffHtml(prevText, text) }) : ta,
      vStage === 'correct' ? correctionsList() : null,
      p.type === 'meeting' ? speakersEditor() : null);
    viewer.append(card, transCard());
  }
  // 0.50.0（Bug C）：翻譯卡片一頁只建一次。以前每次重畫檢視區（自動核對書報、輪詢逐字稿進度…）都重建一張新的：
  // 新卡片是摺起來的、還把正在跑的後端翻譯連結拿掉，舊卡片的進度迴圈看到自己不在畫面上就默默結束——看起來就是「按了開始翻譯，跑一下就自己關掉，沒有任何訊息」
  let transCardEl = null;
  function transCard() {
    if (!transCardEl) transCardEl = translateCard();
    else if (transCardEl._sync) transCardEl._sync();
    return transCardEl;
  }

  function correctionsList() {
    const c = p.corrections && p.corrections[vChunk];
    if (!c || !Array.isArray(c.edits) || !c.edits.length) return h('p.hint', null, '這一段沒有校正建議。');
    return h('details.corr', { open: true }, h('summary', null, `校正建議 ${c.edits.length} 條（取消勾選＝不採用）`),
      h('ul', null, c.edits.map(e => h('li' + (e.type === 'verse' ? '.verse' : ''), null,
        h('label', null, h('input', { type: 'checkbox', checked: e.on, onchange: async ev => { e.on = ev.target.checked; applyCorrections(p, vChunk); await save(); switchViewer(); } }),
          h('del', null, e.from.length > 60 ? e.from.slice(0, 60) + '…' : e.from), ' → ', h('ins', null, e.to.replace(/[\uE010\uE011]/g, '').replace(/\n/g, ' ').replace(/\[([^\[\]\n]{1,40})\]/g, '$1').trim().slice(0, 80)),
          h('span.muted', null, '　' + e.why))))));
  }
  function speakersEditor() {
    const ids = [...new Set((fullText({ ...p, speakers: {} }).match(/^@([^：:\n]{1,20})[：:]/gm) || []).map(x => x.slice(1, -1)))];
    if (!ids.length) return null;
    const legacy = h('details.corr', null, h('summary', null, '全部段落一起改（舊方式）'),
      h('div.spk', null, ids.map(id => {
        const inp = h('input.inp.sm', { value: (p.speakers || {})[id] || '', placeholder: '例：王弟兄' });
        bindAutosave(inp, { write: v => { p.speakers = { ...(p.speakers || {}), [id]: v.trim() }; }, save, delay: 700 });
        return h('label.fld.inline', null, h('span', null, id), inp);
      })));
    return speakerEditor(p, { save, refresh: switchViewer, legacy });
  }

  /* ---- 書報引用核對 ---- */
  async function openQuotes() {
    const qs = p.quotes || [];
    if (!qs.length) return modal('書報引用核對', '還沒有偵測到宣讀書報的地方。請先完成「用字與語料校正」（那一步會順便找出宣讀的經文與書報）。');
    const wrap = h('div.qlist');
    const paintQuoteEntry = () => {
      const btn = stagesBox.querySelector('.quote-entry');
      if (btn) btn.textContent = quoteEntryLabel(p.quotes || []);
    };
    const draw = () => {
      const go = () => { wrap.replaceChildren(...qs.map((q, k) => quoteCard(q, k, draw))); paintQuoteEntry(); };
      if (qs.some(q => (q.result && q.result.text) || (q.chosen && q.chosen.text))) ensureDiffLib().then(go, go);
      else go();
    };
    draw();
    // 一鍵查全部：逐一查各網站（不同時打，避免限流），查完列出對照清單，每處選「採用原文／保留口述」，按一次套用
    const bulk = h('div.qbulk');
    const bulkStart = () => {
      const ctl = new AbortController();
      const line = h('div.prog-txt', null, '準備中…'); const fill = h('div.prog-fill', { style: { width: '0%' } });
      const t0 = Date.now();
      bulk.replaceChildren(h('div.prog', null, fill, line),
        h('button.btn.sm', { type: 'button', onclick: () => { ctl.abort(); line.textContent = '正在停止…'; } }, '停止'));
      searchAllQuotes(qs, {
        signal: ctl.signal,
        search: q => searchQuoteSites(q, { wording: settings.get().wording !== false }),
        onProgress: (k, n, q) => {
          fill.style.width = Math.round(k / n * 100) + '%';
          line.textContent = q ? `正在查第 ${k + 1}/${n} 處：${quoteBookName(q)}・已 ${fmtElapsed((Date.now() - t0) / 1000)}` : `查完 ${n} 處・用了 ${fmtElapsed((Date.now() - t0) / 1000)}`;
        },
      }).then(async () => { await save(); draw(); bulkReview(); })
        .catch(e => { bulk.replaceChildren(h('div.warnbox.danger', null, '一鍵查全部失敗：' + errText(e))); });
    };
    const bulkReview = () => {
      const choice = new Map(qs.map(q => [q, bulkDefaultChoice(q)]));
      const rows = qs.map((q, k) => {
        const best = (q.siteCandidates || [])[0];
        const name = 'qb' + k;
        const radios = best ? [['adopt', '採用原文'], ['keep', '保留口述']].map(([v, t]) => h('label.chk', null,
          h('input', { type: 'radio', name, value: v, checked: choice.get(q) === v, onchange: () => choice.set(q, v) }), ' ' + t)) : [];
        return h('div.qbrow', null,
          h('div', null, h('b', null, `${k + 1}. ${q.title || '（未說書名）'}`)),
          h('div.muted', null, '口述：', q.spoken.slice(0, 120) + (q.spoken.length > 120 ? '…' : '')),
          best ? h('div', null, '原文：', h('span.muted', null, `${best.sourceName || best.source}　${[best.book, best.chapter].filter(Boolean).join('　')}　`),
            h('span.chip' + ((best.score || 0) >= 0.6 ? '.ok' : ''), null, `吻合 ${Math.round((best.score || 0) * 100)}%`), h('div.qcand-text', null, best.text.slice(0, 200) + (best.text.length > 200 ? '…' : '')))
            : h('div.muted', null, '沒有結果：', q.bulkError || '各網站都沒有找到', '（保留口述）'),
          h('div.row.wrap', null, ...radios));
      });
      const setAll = v => { qs.forEach((q, k) => { if (!(q.siteCandidates || []).length) return; choice.set(q, v); const r = bulk.querySelector(`input[name="qb${k}"][value="${v}"]`); if (r) r.checked = true; }); };
      bulk.replaceChildren(
        h('div.xlabel', null, '對照清單：每一處選「採用原文」或「保留口述」，再按「套用勾選」'),
        h('div.row.wrap', null,
          h('button.btn.sm', { type: 'button', onclick: () => setAll('adopt') }, '全部採用'),
          h('button.btn.sm', { type: 'button', onclick: () => setAll('keep') }, '全部保留')),
        ...rows,
        h('div.row.wrap', null,
          h('button.btn.primary', { type: 'button', onclick: async () => {
            let ad = 0, kp = 0;
            for (const q of qs) {
              const best = (q.siteCandidates || [])[0];
              if (best && choice.get(q) === 'adopt') { applyCandidate(q, best); ad++; } else { q.status = 'rejected'; kp++; }
            }
            await save(); draw();
            bulk.replaceChildren(h('p.hint.okline', null, `✓ 已套用：採用原文 ${ad} 處、保留口述 ${kp} 處。關閉這個視窗後逐字稿會更新。`));
            toast(`已套用：採用原文 ${ad} 處、保留口述 ${kp} 處`);
          } }, '套用勾選')));
    };
    const autoN = qs.filter(q => q.auto && q.auto.decision === 'adopt' && q.status === 'accepted').length;
    if (autoN) {
      bulk.append(h('div.row.wrap', null,
        h('span.chip.ok', null, `已自動採用 ${autoN} 處`),
        h('button.btn.sm', { type: 'button', onclick: async ev => {
          if (!await confirmBox('還原所有自動採用？', `會把自動採用的 ${autoN} 處都改回講者口述的原文（口述一直有保留）。之後仍可以逐處再採用。`, '全部還原')) return;
          const k = restoreAllAuto(qs); await save(); draw(); toast(`已還原 ${k} 處成口述`); ev.target.disabled = true;
        } }, '↩ 還原所有自動採用')));
    }
    bulk.append(h('button.btn.primary', { type: 'button', onclick: bulkStart }, `一鍵查全部（${qs.length} 處）`),
      h('span.muted', null, '　逐一到各網站找原文（中文或英文依每一處講的語言決定），查完列出對照清單讓你一次選擇。'));
    const engineHint = quoteEngine() === 'claude'
      ? 'Claude，只搜指定網站；Claude 額度不足時會自動改用 Gemini 的 Google 搜尋並跳出提醒，那時不再限於指定網站'
      : 'Gemini 的 Google 搜尋，無法限定網站';
    await modal(`書報引用核對（${qs.length} 處）`, h('div.qdlg', null, bulk,
      h('p.hint', null, '找到後請對照，按「採用」才會放進逐字稿；找不到可自己貼原文。'),
      h('details.qhelp', null,
        h('summary', null, '查詢方式說明'),
        h('p.hint', null, `按「查各網站原文」，後端會到屬靈書報、職事書報真理檢索（中文，簡體會自動轉成繁體並套用職事用字）與 ministrybooks.org、bibleread.online（英文）找相符的原文，列成候選，按「採用這段」就把繁體原文放進逐字稿。也可以用 AI 上網查（目前用 ${engineHint}）。書名用《》、內文『』斜體。`)),
      wrap));
    { const bad = rebuildQuoteStage(p); if (bad.length) { revertBadQuoteChunks(p, bad); rebuildQuoteStage(p); } }
    await save(); renderStages();
  }
  /** 後端沒有幫忙核對的（舊逐字稿、只重做部分段落、後端沒做成）：逐字稿每一段都有文字後，在這個畫面補查（一次一處；失敗 10 分鐘內不再自動重試） */
  function maybeAutoQuotes(allDone, onServer) {
    if (!allDone || onServer || settings.get().autoQuotes === false) return;
    if (!(p.quotes || []).some(needsAutoQuote) || !session.get()) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (autoQuoteBusy.has(p.id) || Date.now() - (autoQuoteFailAt.get(p.id) || 0) < 600000) return;
    autoQuoteBusy.add(p.id);
    const live = () => stagesBox.querySelector('.quote-auto-live');
    (async () => {
      try {
        const out = await autoCheckAll(p.quotes, {
          search: q => searchQuoteSites(q, { wording: settings.get().wording !== false }),
          paraOf: q => { const t = (p.stages.para || [])[q.chunk]; return t == null ? null : String(t); },
          onProgress: (k, m, q) => { const el = live(); if (el) el.textContent = q ? `自動核對宣讀的書報：正在查第 ${k + 1}/${m} 處（${quoteBookName(q)}）…` : ''; },
        });
        if ((p.quotes || []).some(q => q.status === 'accepted')) { const bad = rebuildQuoteStage(p); if (bad.length) { revertBadQuoteChunks(p, bad); rebuildQuoteStage(p); } }
        if (out.failed) autoQuoteFailAt.set(p.id, Date.now());
        await save();
        trace('自動核對書報：' + quoteAutoLine(p.quotes || []));
        if (out.checked) toast('已自動核對書報：' + quoteAutoLine(p.quotes || []));
      } catch (e) { autoQuoteFailAt.set(p.id, Date.now()); trace('自動核對書報沒做成：' + errText(e)); }
      finally { autoQuoteBusy.delete(p.id); if (stagesBox.isConnected) renderStages(); }
    })();
  }
  function quoteCard(q, k, redraw) {
    const r = q.result || {};
    const statusHost = h('div.qstat');
    const own = h('textarea.editor.short', { value: q.useText || r.text || '', placeholder: '已出版原文（可自行貼上或修改）', rows: 3 });
    autosizeTextarea(own);
    const qtext = `${q.title || ''} ${q.spoken || ''}`.trim().slice(0, 40);
    const lr = qtext
      ? `https://logos-rhema.com/index/ss?sel=6&type=99&single=1&scopes=all&keywords=${encodeURIComponent(qtext)}`
      : 'https://logos-rhema.com/';
    const links = h('div.qlinks', null, '手動開網站：',
      h('a', { href: `https://www.google.com/search?q=${encodeURIComponent((q.title || '') + ' ' + (q.spoken || '').slice(0, 30))}`, target: '_blank', rel: 'noopener' }, 'Google'), '・',
      h('a', { href: 'https://www.lsmchinese.org/', target: '_blank', rel: 'noopener' }, 'lsmchinese.org'), '・',
      h('a', { href: 'https://bibleread.online/', target: '_blank', rel: 'noopener' }, 'bibleread.online'), '・',
      h('a', { href: 'https://bibletool.online/', target: '_blank', rel: 'noopener' }, 'bibletool.online'), '・',
      h('a', { href: lr, target: '_blank', rel: 'noopener' }, 'logos-rhema.com'));
    const candHost = h('div.qcands');
    const drawCands = () => {
      const list = q.siteCandidates || [], srcs = q.siteSources || [];
      candHost.replaceChildren(
        ...(list.length ? [h('div.qcand-title', null, `各網站找到的原文（${list.length} 段，吻合度高的在前）`)] : []),
        ...list.map(c => h('div.qcand' + (q.status === 'accepted' && q.useText === c.text.replace(/^[…\s]+|[…\s]+$/g, '') ? '.on' : ''), null,
          h('div.qcand-head', null, h('b', null, c.sourceName || c.source), h('span.chip' + ((c.score || 0) >= 0.5 ? '.ok' : ''), null, `吻合 ${Math.round((c.score || 0) * 100)}%`), c.partial ? h('span.chip.warn', null, '片段') : null),
          h('div.muted.qcand-ref', null, [c.book, c.chapter].filter(Boolean).join('　')),
          h('div.qcand-text', null, c.text),
          h('div.row', null,
            h('button.btn.sm.primary', { type: 'button', onclick: async () => { applyCandidate(q, c); await save(); toast('已採用，會放進逐字稿'); redraw(); } }, '採用這段'),
            c.url ? h('a', { href: c.url, target: '_blank', rel: 'noopener' }, '看原網頁') : null))),
        ...(srcs.length ? [h('div.muted.qsrc', null, srcs.map(sourceLine).join('；'))] : []));
    };
    const siteSearch = async ev => {
      const st = liveStatus(statusHost, `正在到各網站找${quoteBookName(q)}的原文…`, { hint: '通常 5～15 秒' });
      const ok = await withBusy(ev.currentTarget, '正在查各網站…', async () => {
        const res = await searchQuoteSites(q, { wording: settings.get().wording !== false });
        q.siteCandidates = slimCandidates(res.candidates);
        q.siteSources = res.sources;
        await save();
        st.remove();
        drawCands();
        if (!res.candidates.length) toast('各網站都沒有找到相符的段落，可以改用 AI 上網查或手動開網站', 'err');
      }, { err: '查各網站原文失敗：' });
      if (ok === undefined && statusHost.querySelector('.livestat.fail')) return;
    };
    drawCands();
    return h('div.qcard.' + q.status, null,
      h('div.row', null, h('b', null, `${k + 1}. ${q.title || '（未說書名）'}`), h('span.chip' + (q.status === 'accepted' ? '.ok' : q.status === 'notfound' ? '.warn' : q.status === 'found' ? '.ok' : ''), null, (q.auto && q.status === 'todo') ? '維持口述' : ({ todo: '未查', found: '已查到', notfound: '未找到', accepted: '已採用', rejected: '已保留口述' }[q.status] || '未查')),
        q.auto ? h('span.chip' + (q.auto.decision === 'adopt' && q.status === 'accepted' ? '.ok' : q.auto.decision === 'gray' ? '.warn' : ''), { title: q.auto.reason || '' },
          q.auto.decision === 'adopt' ? (q.status === 'accepted' ? `自動採用・吻合 ${Math.round((q.auto.fit || 0) * 100)}%` : '原為自動採用，已還原') : q.auto.decision === 'gray' ? `待確認・吻合 ${Math.round((q.auto.fit || 0) * 100)}%` : '自動核對：維持口述') : null),
      q.auto && q.auto.reason ? h('div.muted', null, '自動核對：', q.auto.reason) : null,
      h('div.muted', null, '講者念的：', q.spoken.slice(0, 160) + (q.spoken.length > 160 ? '…' : '')),
      r.engine ? h('div.muted', null, '搜尋：', r.engine === 'claude' ? 'Claude（只搜指定網站）' : 'Gemini（Google 搜尋）', r.offsite ? h('b', { style: { color: 'var(--danger)' } }, '　來源不在指定網站，請特別核對') : '') : null,
      r.found ? h('div.muted', null, '找到：', r.title || '', r.where ? `（${r.where}）` : '', r.url ? h('a', { href: r.url, target: '_blank', rel: 'noopener' }, ' 來源') : '', r.confidence != null ? `　可信度 ${Math.round(r.confidence * 100)}%` : '') : null,
      r.text ? h('div.diff.small', { html: diffHtml(q.spoken, r.text) }) : null,
      own, candHost, links,
      statusHost,
      h('div.row', null,
        h('button.btn.sm.primary', { type: 'button', onclick: siteSearch }, (q.siteCandidates && q.siteCandidates.length) ? '重查各網站原文' : '查各網站原文'),
        h('button.btn.sm' + (q.status === 'notfound' ? '.q-miss' : (q.status === 'found' || r.text || r.found) ? '.q-found' : ''), { type: 'button', onclick: async ev => {
          const st = liveStatus(statusHost, `正在上網查${quoteBookName(q)}原文…`, { hint: '通常要 20～60 秒' });
          const ok = await withBusy(ev.currentTarget, (q.status === 'found' || q.status === 'notfound' || r.text) ? '正在重新查…' : '正在上網查原文…', async () => {
            await findQuote(q, { onStatus: (msg, hint) => st.set(msg, hint) });
            await save();
            st.remove();
          }, { err: '查原文失敗：' });
          if (ok === undefined && statusHost.querySelector('.livestat.fail')) return; // 失敗已顯示，先不要重畫以免訊息消失
          redraw();
        } }, q.status === 'notfound' ? '未找到 · 重查' : (q.status === 'found' || r.text || r.found) ? '已查到 · 重查' : '上網查原文'),
        h('button.btn.sm' + (q.status === 'accepted' ? '.q-accepted' : '.primary'), { type: 'button', onclick: async () => { if (!own.value.trim()) return toast('請先填入原文', 'err'); q.useText = own.value.trim(); q.status = 'accepted'; await save(); toast('已採用，會放進逐字稿'); redraw(); } }, q.status === 'accepted' ? '已採用' : '採用'),
        h('button.btn.sm' + (q.status === 'rejected' ? '.q-kept' : ''), { type: 'button', onclick: async () => { q.status = 'rejected'; await save(); toast('已保留口述'); redraw(); } }, q.status === 'rejected' ? '已保留口述' : (q.auto && q.auto.decision === 'adopt' && q.status === 'accepted') ? '還原成口述' : '保留口述')));
  }


  async function waitUntilForeground(ctl) {
    const signal = ctl && ctl.signal;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      await new Promise((res, rej) => {
        const done = () => {
          document.removeEventListener('visibilitychange', onVis);
          window.removeEventListener('online', onVis);
          if (signal) signal.removeEventListener('abort', onAbort);
        };
        const onVis = () => { if (document.visibilityState === 'visible') { done(); res(); } };
        const onAbort = () => { done(); rej((signal && signal.reason) || cancelledError()); };
        if (signal && signal.aborted) return onAbort();
        document.addEventListener('visibilitychange', onVis);
        window.addEventListener('online', onVis);
        if (signal) signal.addEventListener('abort', onAbort, { once: true });
      });
    }
    return waitForNetwork({ signal, ctl, backoff: 800, settle: 400 });
  }

  /* ---- 翻譯 ---- */
  function translateCard() {
    const tr0 = p.translation;
    // 已經有（沒翻完的）譯文時，方向以那份譯文的為準，避免選單跟譯文方向不同而被當成「要整份重來」
    const hasStored = !!(tr0 && tr0.chunks && tr0.chunks.some(c => c && String(c).trim()));
    const dirVal = (hasStored && tr0.dir) || p.transDirManual || (tr0 && tr0.dir) || detectTransDir(fullText(p));
    const dir = h('select.inp.sm', { title: p.transDirManual ? '已依你的選擇' : '已依逐字稿自動判斷，可再改' },
      h('option', { value: 'zh2en', selected: dirVal === 'zh2en' }, '中文 → 英文'),
      h('option', { value: 'en2zh', selected: dirVal === 'en2zh' }, '英文 → 中文'));
    dir.addEventListener('change', async () => { p.transDirManual = dir.value; await save(); syncChrome(); });
    const out = h('textarea.editor.tall.trans-edit', {
      spellcheck: false,
      value: translationText(p),
      placeholder: '翻譯結果會出現在這裏，也可以直接修改。若站內模型暫時無法使用，可按「複製」把原文譯文拿到其他模型翻譯，再按「貼上」回來。',
    });
    const getText = () => (out.value || translationText(p) || '').trim() ? (out.value || translationText(p)) : '';
    const applyManual = async (text, { replace = false } = {}) => {
      // 還沒翻完時，textarea 的修改不可以把整份壓成「貼上的完整譯文」（那會讓程式以為翻完了、也不再提供「接著翻完」）
      const tr = p.translation;
      // 0.48.7：內容和目前的譯文一樣＝沒有修改（後端把譯文寫進來、畫面更新後切到別的分頁也會走到這裏）：甚麼都不做。
      // 以前這時會把整份譯文存成「貼上的一段」，之後回到這一頁又把後端的第 2 段以後接進來一次，譯文後半就重複了。
      if (!replace && String(text || '').trim() === translationText(p).trim()) return;
      const unitShaped = !!(tr && !tr.pasted && Array.isArray(tr.chunks) && tr.chunks.some(c => c && String(c).trim()));
      const partial = !replace && String(text || '').trim() && unitShaped && transInfo().mode === 'resume';
      if (partial) {
        if (applyEditToPartial(p, text, c => reflowOverSplitParas(plainSecondPersonYou(c)), translationText(p))) { await save(); syncChrome(); return; }
        out.value = translationText(p);
        toast('還沒翻完時，這個修改橫跨了好幾段或對不上位置，已還原。請先按「接著翻完」，翻完再修改；在同一段裏改字、增減段落都可以。', 'err');
        syncChrome();
        return;
      }
      // 已翻完、仍是一段一段的譯文：修改落在同一段裏就只改那一段（保留分段，之後還能重新翻譯）；跨了好幾段才存成整份
      if (!replace && String(text || '').trim() && unitShaped && tr.chunks.length > 1
        && applyEditToPartial(p, text, c => reflowOverSplitParas(plainSecondPersonYou(c)), translationText(p))) { await save(); syncChrome(); return; }
      applyPastedTranslation(p, text, dir.value, fullText(p));
      out.value = translationText(p);
      await save();
      syncChrome();
    };
    const goTranslationAdvance = async ev => {
      if (!translationText(p).trim()) return toast('請先完成翻譯，或把譯文貼到下面的文字框', 'err');
      const btn = ev.currentTarget;
      if (isBtnBusy(btn)) return;
      const act = translationAdvance(p);
      await withBusy(btn, '正在切換…', async () => {
        if (out) out.value = plainSecondPersonYou(out.value || '');
        sanitizeTranslationYou(p);
        setMergeSource(p, 'translation');
        await save();
        toast(act.toast);
        window.__mergeAutostart = act.autostart ? p.id : null;
        location.hash = `#/p/${p.id}/${act.step}`;
      });
    };
    const makeJump = () => h('button.btn.sm.merge-jump', { type: 'button', onclick: goTranslationAdvance }, '');
    const jumpBottom = makeJump();
    const jumpHint = h('p.hint.merge-jump-hint', null, '');
    const syncJump = () => {
      const has = !!translationText(p).trim();
      const hide = p.type === 'meeting';
      const act = translationAdvance(p);
      jumpHint.textContent = act.step === 'outline'
        ? '這場還沒有綱要。會先存成用譯文合併，並前往第 3 步貼綱要。'
        : '第 4 步會用這份譯文和綱要對齊，而不是原稿。也可在合併頁改回原稿。';
      for (const b of [jumpBottom]) {
        b.textContent = act.label;
        b.disabled = !has;
        b.hidden = hide;
      }
      jumpHint.hidden = hide;
      jumpBottom.classList.toggle('merge-jump-bottom', true);
    };
    const staleBox = h('div.notice.warn.trans-stale');
    const transBtn = h('button.btn.sm.primary', { type: 'button' }, '開始翻譯');
    const freshBtn = h('button.btn.sm', { type: 'button', hidden: true }, '重新翻譯');
    const tools = textFieldTools({
      getValue: () => out.value,
      setValue: async v => {
        const filled = p.translation && p.translation.chunks ? countFilled(p.translation.chunks) : 0;
        if (String(v || '').trim() && filled && transInfo().mode === 'resume' && !await confirmBox('用貼上的內容取代？', `目前有 ${filled} 段已翻好、還沒翻完。貼上會把它們換成你貼的內容（視為已翻完），原本的譯文會被取代。`, '取代')) return;
        await applyManual(v, { replace: true });
      },
      focus: () => out.focus(),
      copyLabel: '複製全文',
      copiedLabel: '已複製全文',
      confirmTitle: '清空翻譯結果？',
      confirmBody: '會清掉目前這份譯文（包含自行貼上的內容）。之後可按「開始翻譯」，或再從別處貼上。',
    });
    const transInfo = () => inspectTranslation(p, fullText(p), dir.value);
    const syncChrome = () => {
      const has = !!translationText(p).trim();
      const stale = translationIsStale(p, fullText(p));
      const info = transInfo();
      const filled = p.translation && p.translation.chunks ? countFilled(p.translation.chunks) : 0;
      freshBtn.hidden = !(has && p.translation && !p.translation.pasted && info.mode === 'resume') || isBtnBusy(transBtn);   // 0.49.0：主按鈕是「接著翻完」時才需要另一顆「重新翻譯」；其餘情形主按鈕本身就是
      staleBox.classList.remove('warn', 'info', 'err');
      if (info.mode === 'resume') {
        const left = info.total - info.done;
        if (!isBtnBusy(transBtn)) transBtn.textContent = `接著翻完（剩 ${left} 段）`;
        transBtn.classList.add('primary', 'trans-resume');
        staleBox.hidden = false;
        staleBox.classList.add('notice', 'warn', 'trans-stale');
        staleBox.textContent = translationResumeHint(info) + (stale && p.translation && p.translation.sourceSig ? '（原稿在翻譯之後有改過；沒改到的段落仍然保留。）' : '');
      } else if (stale && has) {
        if (!isBtnBusy(transBtn)) transBtn.textContent = '重新翻譯';
        transBtn.classList.add('primary');
        transBtn.classList.remove('trans-resume');
        staleBox.hidden = false;
        staleBox.classList.add('notice', 'warn', 'trans-stale');
        staleBox.textContent = `原文已更新，這份譯文可能是舊的。按「重新翻譯」會先確認，再清掉目前 ${filled || 1} 段譯文、依目前的逐字稿重新翻。`;
      } else {
        if (!isBtnBusy(transBtn)) { transBtn.textContent = has ? '重新翻譯' : '開始翻譯'; transBtn.classList.toggle('primary', !has); }
        transBtn.classList.remove('trans-resume');
        staleBox.hidden = true;
        staleBox.textContent = '';
        staleBox.classList.add('notice', 'warn', 'trans-stale');
      }
      if (tools.sync) tools.sync();
      syncJump();
    };
    let transDraft = null;
    const draw = () => {
      out.value = translationText(p);
      if (transDraft) transDraft.markSaved();   // 0.48.7：程式自己更新的內容不算「使用者改過」
      syncChrome();
    };
    out.addEventListener('input', () => { if (tools.sync) tools.sync(); syncJump(); });
    transDraft = bindAutosave(out, { write: () => {}, save: () => applyManual(out.value), delay: 700 });
    const isCancelErr = e => !!(e && (e.cancelled || e.stopped || e.name === 'AbortError' || /已取消|已停止|已暫停/.test(e.message || '')));
    const pauseBtn = h('button.btn.sm', { type: 'button', hidden: true }, '暫停');
    /* ---- 交給後端翻譯：離開網頁、關螢幕都會繼續；回來自動取回，已翻好的段落不重送、不重翻 ---- */
    const remoteOn = () => settings.get().remoteTranslate !== false && !!session.get();
    const sleepMs = ms => new Promise(r => setTimeout(r, ms));
    const clearRemote = async () => { if (p.translation && p.translation.remote) { delete p.translation.remote; await save(); } };
    const remoteFollow = async ({ id, units, n, src, btn }) => {
      card.querySelectorAll(':scope > .prog-wrap, :scope > .prog').forEach(el => el.remove());
      let paused = false;
      const stopRemote = () => { paused = true; pipelineApi.stop(id).catch(() => {}); };
      const pr = progress(card, { text: '後端翻譯中…', onCancel: stopRemote });
      pauseBtn.hidden = false; pauseBtn.onclick = stopRemote;
      const have = () => new Set(units.map((_, i) => i).filter(i => String(((p.translation && p.translation.chunks) || [])[i] || '').trim()));
      const doneNow = () => countFilled(p.translation && p.translation.chunks, n);
      await withBusy(btn, '後端翻譯中…', async () => {
        let view = null, bad = 0;
        try {
          while (true) {
            if (!card.isConnected) { if (!location.hash.startsWith(`#/p/${p.id}/`)) toast('已離開翻譯頁面：後端仍在翻譯，回到第 2 步會自動接上進度。'); return; }   // 離開了這一頁：後端會繼續，回來會自動接上（不清掉連結）
            try { view = await pipelineApi.get(id); bad = 0; }
            catch (e) {
              if (e.status === 404) { await clearRemote(); pr.fail(`後端那份翻譯已經不在了（超過 7 天或被清除）。已暫存 ${doneNow()}/${n} 段，按「接著翻完」會從沒翻的段落接著做。`); return; }
              if (e.status === 401) { pr.fail('登入已過期，請重新登入後按「接著翻完」（後端還在翻，已翻好的會保留）。'); return; }
              bad++; pr.set(doneNow() / n, `連線不穩，後端仍在翻譯，稍後自動再取回（已完成 ${doneNow()}/${n} 段）…`);
              await sleepMs(Math.min(30000, 3000 * bad)); continue;
            }
            // 0.48.7：這場的譯文已經換成別的樣子（整份一段、或段數不同）＝不是這條流程的那一份：停止取回，不寫任何一段
            const trNow = p.translation;
            if (trNow && ((trNow.pasted && trNow.status === 'done') || (trNow.total != null && trNow.total !== n && countFilled(trNow.chunks, trNow.total) > 0))) {
              await clearRemote(); pr.done('這場已經有完整的譯文，不再取回後端的分段結果。'); return;
            }
            const fresh = newRemoteDone(view, have());
            for (const c of fresh) {
              // 後端已經收尾好（經文換成恢復本）就直接用；舊的流程或後端當時讀不到語料才在這裏收尾
              const text = c.fin ? plainSecondPersonYou(c.fin) : await finishRemoteUnit(units[c.i], c.out, dir.value);
              if (text && text.trim()) { p.translation = p.translation || { dir: dir.value, chunks: [] }; writeTranslationUnit(p, c.i, text, { total: n }); }
            }
            if (fresh.length) { commitTranslationSource(p, src); await save(); draw(); }
            pr.set(doneNow() / n, remoteStatusText(view, n, doneNow()));
            if (remoteState(view).finished) break;
            await sleepMs(REMOTE_POLL_MS);
          }
          const done = doneNow();
          await clearRemote();
          if (view.status === 'done' && done >= n) {
            commitTranslationSource(p, src);
            if (p.translation) p.translation.status = 'done';
            await save(); draw();
            pr.done(remoteFinalText(view, n, done));
            toast('翻譯完成，可用前進按鈕繼續');
          } else {
            pr.fail(remoteFinalText(view, n, done));
            if (done) toast(`翻譯暫停：已暫存 ${done}/${n} 段，可從中斷處繼續`);
          }
          pipelineApi.stop(id).catch(() => {});   // 結果已取回，刪掉後端那份
        } finally { pr.stopEta(); pauseBtn.hidden = true; pauseBtn.onclick = null; syncChrome(); }
      }, { err: '翻譯失敗：', lock: card });
      syncChrome();   // 按鈕文字在忙碌時不動，結束後依最新進度更新（接著翻完／重新翻譯）
    };
    /** 交辦給後端；成功回傳 true（之後由 remoteFollow 取回）。後端不能用就回傳 false，由前台自己翻 */
    const remoteStart = async ({ btn, units, n, src }) => {
      const cleaned = units.map(prepTranslateSrc);
      const haveIdx = units.map((_, i) => i).filter(i => String(((p.translation && p.translation.chunks) || [])[i] || '').trim());
      if (haveIdx.length >= n) return false;
      const s0 = settings.get();
      let r;
      try {
        // meetingId：這場聚會已經連到後端、而且文字是由這台同步的，後端翻完就直接把譯文寫進這場聚會（換瀏覽器或裝置也看得到）
        r = await pipelineApi.start(buildRemoteRequest({ name: p.name, type: p.type, localId: p.id, dir: dir.value, units: cleaned, haveIdx, models: s0.models, wording: s0.wording !== false, outline: (p.outline && p.outline.text) || '', meetingId: canSyncWork(p) ? p.serverId : '',
          meta: { sourceHash: textSig(src), unitSigs: units.map(u => textSig(u)), maxChars: (p.translation && p.translation.maxChars) || 0 } }));
      } catch (e) {
        if (e && e.status === 401) return false;
        toast('後端翻譯暫時用不了，改在這個頁面翻譯（離開頁面就會中斷）');
        return false;
      }
      p.translation = p.translation || { dir: dir.value, chunks: [] };
      p.translation.remote = { id: r.id, dir: dir.value, n, at: Date.now() };
      await save();
      await remoteFollow({ id: r.id, units: cleaned, n, src, btn });
      return true;
    };
    const go = async (ev, { forceFresh = false } = {}) => {
      const btn = (ev && ev.currentTarget) || transBtn;
      if (isBtnBusy(transBtn) || isBtnBusy(freshBtn)) return;
      if (!await canRun()) return;
      const src = fullText(p).trim();
      if (!src) return toast('還沒有可以翻譯的逐字稿', 'err');
      let info = transInfo();
      // 已經有譯文時，只要不是「接著翻」就是清空重來：一律先確認、說清楚會清掉幾段（不會默默清掉）
      if (!forceFresh && info.mode !== 'resume') {
        const have = p.translation && p.translation.chunks ? countFilled(p.translation.chunks) : 0;
        if (have && !await confirmBox('重新翻譯？', `目前已有 ${have} 段譯文，重新翻譯會全部清掉、從第 1 段重來（會再花一次額度）。確定要重新翻譯嗎？`, '清掉重翻')) return;
      }
      if (info.mode === 'resume' && info.realign) { applyRealign(p, info); await save(); info = transInfo(); }   // 切法與已翻段落對不上時，先把已完成的段落認領到現在的切法，再只補缺的
      if (forceFresh || info.mode !== 'resume') {
        // 每個翻譯單位的大小依「現在會先用的那一家模型」的限制算（輸出上限、輸出速度、每分鐘額度），不再固定 24,000 字
        const cur = currentTextProviderInfo();
        const sys = P.translate(dir.value, translateGlossary(dir.value), (p && p.outline && p.outline.text) || '');
        const plan = planTranslate(cur.prov, cur.model, dir.value, { sysTokens: estTokens(sys), capChars: translateUnitLimit(src), tier: settings.get().geminiTier });
        if (p.translation && p.translation.remote && p.translation.remote.id) pipelineApi.stop(p.translation.remote.id).catch(() => {});   // 重新翻譯：後端舊的那份不要再跑
        info = beginUnitTranslation(p, dir.value, src, { maxChars: plan.maxChars });
        out.value = '';
        await save();
        draw();
      }
      const units = info.units;
      const n = units.length;
      if (!n) return toast('還沒有可以翻譯的逐字稿', 'err');
      card.open = true; transOpen.set(p.id, true);
      // 能交給後端就交給後端翻（離開網頁也會繼續）；後端不能用（舊版後端、沒登入、連不上）才在這個頁面翻
      // 後端那份還在跑（例如別的分頁／裝置按過、或剛才網頁斷線）：直接接上它，不另外再開一條重複花額度
      const rmOld = info.mode === 'resume' && p.translation && p.translation.remote;
      if (rmOld && rmOld.id && remoteOn() && !forceFresh) {
        let alive = false;
        try { const v = await pipelineApi.get(rmOld.id); alive = !!(v && v.status === 'running'); } catch { alive = false; }
        if (alive) { await remoteFollow({ id: rmOld.id, units: units.map(prepTranslateSrc), n, src, btn }); return; }
        await clearRemote();
      }
      if (remoteOn() && await remoteStart({ btn, units, n, src })) return;
      card.querySelectorAll(':scope > .prog-wrap, :scope > .prog').forEach(el => el.remove());
      const ctlNet = createResumeCtl();
      let paused = false;
      const pr = progress(card, {
        text: info.start > 0 ? `準備從第 ${info.start + 1}/${n} 段繼續翻譯…` : '準備翻譯…',
        onCancel: () => { paused = true; ctlNet.cancel('已暫停'); },
      });
      pauseBtn.hidden = false;
      pauseBtn.onclick = () => { paused = true; ctlNet.cancel('已暫停'); };
      let wake = null;
      let wakeOnVis = null;
      const acquireWake = async () => {
        try {
          if (typeof navigator !== 'undefined' && navigator.wakeLock && typeof navigator.wakeLock.request === 'function') {
            wake = await navigator.wakeLock.request('screen');
          }
        } catch { wake = null; }
      };
      const releaseWake = () => {
        try { if (wake && typeof wake.release === 'function') wake.release(); } catch {}
        wake = null;
        if (wakeOnVis && typeof document !== 'undefined') document.removeEventListener('visibilitychange', wakeOnVis);
        wakeOnVis = null;
      };
      await withBusy(btn, '正在翻譯…', async ctl => {
        await busyStart();
        await acquireWake();
        if (typeof document !== 'undefined') {
          wakeOnVis = () => { if (document.visibilityState === 'visible') acquireWake(); };
          document.addEventListener('visibilitychange', wakeOnVis);
        }
        try {
          for (let i = info.start; i < n; i++) {
            if (p.translation && p.translation.chunks && String(p.translation.chunks[i] || '').trim()) continue;
            let who = currentTextProvider();
            let waitNote = '';
            const label = () => waitNote || `正在用 ${who} 翻譯第 ${i + 1}/${n} 段…`;
            const runOne = async () => {
              ctl.label(`正在翻譯第 ${i + 1}/${n} 段…`);
              pr.hideResume();
              pr.startEta({ index: i + 1, total: n, chars: (units[i] || '').length, kind: 'translate', textFn: label });
              const preview = current => {
                const parts = [];
                for (let j = 0; j <= i; j++) {
                  const t = j === i ? current : (p.translation && p.translation.chunks && p.translation.chunks[j]);
                  if (t && String(t).trim()) parts.push(String(t).trim());
                }
                out.value = parts.join('\n\n');
                if (tools.sync) tools.sync();
              };
              const piece = await translateUnit(p, units[i], dir.value, i, {
                total: n,
                signal: ctlNet.signal,
                onProvider: w => { who = w || who; waitNote = ''; ctl.label(`正在用 ${who} 翻譯第 ${i + 1}/${n} 段…`); },
                onWait: w => { waitNote = w && w.sec > 0 ? `第 ${i + 1}/${n} 段：${who} ${w.reason === 'rate' ? '每分鐘上限，等額度重置' : '暫時中斷（逾時、忙碌或截斷）'}，${w.sec} 秒後自動續翻…` : ''; },
                onText: t => { waitNote = ''; preview(t); },
              });
              pr.stopEta();
              if (!piece || !String(piece).trim()) throw new Error('翻譯結果是空白的，請再試一次');
              pr.set((i + 1) / n, label());
              commitTranslationSource(p, src);
              await save();
              draw();
            };
            let attempts = 0;
            while (true) {
              try {
                await runOne();
                if (i + 1 < n) {
                  pr.set((i + 1) / n, `第 ${i + 1}/${n} 段已完成，2 秒後繼續下一段…`);
                  try { await waitTranslateGap(TRANSLATE_UNIT_GAP_MS, ctlNet.signal); }
                  catch (w) {
                    if (paused || ctlNet.signal.aborted || isCancelErr(w)) {
                      const done = countFilled(p.translation && p.translation.chunks, n);
                      pr.fail(done ? `已暫停。已暫存 ${done}/${n} 段，可從第 ${Math.min(done + 1, n)} 段繼續。` : '已暫停翻譯');
                      return;
                    }
                    throw w;
                  }
                }
                break;
              } catch (e) {
                pr.stopEta();
                commitTranslationSource(p, src);
                await save();
                draw();
                const done = countFilled(p.translation && p.translation.chunks, n);
                const stopped = paused || ctlNet.signal.aborted || isCancelErr(e);
                const stopMsg = done ? `已暫停。已暫存 ${done}/${n} 段，可從第 ${Math.min(done + 1, n)} 段繼續。` : '已暫停翻譯';
                if (stopped) { pr.fail(stopMsg); return; }
                if (isFatalTranslateError(e)) {
                  const hint = done ? ` 已暫存 ${done}/${n} 段，可從第 ${Math.min(done + 1, n)} 段繼續，不會重翻已完成段落。` : '';
                  pr.fail((e.message || '翻譯失敗') + hint);
                  if (done) toast(`翻譯中斷，已暫存 ${done}/${n} 段，可從中斷處繼續`);
                  return;
                }
                attempts += 1;
                const dec = translateRetryDecision(e, attempts - 1);   // 429 等重置時間、暫時性錯誤指數退避、真的無法完成才停
                if (dec.stop || isFatalTranslateError(e)) {
                  const why = `${dec.reason ? dec.reason + '：' : ''}${friendlyWithReason(e)}`;
                  const hint = done ? `已暫存 ${done}/${n} 段，可從第 ${Math.min(done + 1, n)} 段按「接著翻完」。` : '請稍後再按「繼續翻譯」，或聯絡管理者檢查模型設定。';
                  pr.fail(why + ' ' + hint);
                  if (done) toast(`翻譯暫停：${why} 已暫存 ${done}/${n} 段`);
                  return;
                }
                const ms = dec.waitMs;
                const sec = Math.max(1, Math.round(ms / 1000));
                pr.set(done / Math.max(n, 1), translateRetryStatus(i + 1, n, sec, e, { withReason: true }));
                pr.showResume({ onRetry: () => ctlNet.retryNow(), onCancel: () => { paused = true; ctlNet.cancel('已暫停'); } });
                try {
                  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
                    await waitUntilForeground(ctlNet);
                  } else {
                    await waitForNetwork({ signal: ctlNet.signal, ctl: ctlNet, backoff: ms, settle: 200, offlineCap: 10 * 60e3 });
                  }
                  await acquireWake();
                } catch (w) {
                  if (paused || ctlNet.signal.aborted || isCancelErr(w)) { pr.fail(stopMsg); return; }
                }
              }
            }
          }
          commitTranslationSource(p, src);
          if (p.translation) p.translation.status = 'done';
          await save();
          draw();
          pr.done('翻譯完成（經文已換成另一語言的恢復本；書報引文請另行核對）');
          toast('翻譯完成，可用前進按鈕繼續');
        } catch (e) {
          const done = countFilled(p.translation && p.translation.chunks, n);
          if (paused || isCancelErr(e)) {
            pr.fail(done ? `已暫停。已暫存 ${done}/${n} 段，可從第 ${Math.min(done + 1, n)} 段繼續。` : '已暫停翻譯');
            return;
          }
          pr.fail(e.message || '翻譯失敗');
          if (done) toast(`翻譯中斷，已暫存 ${done}/${n} 段，可從中斷處繼續`);
          else throw e;
        } finally { pr.stopEta(); releaseWake(); pauseBtn.hidden = true; pauseBtn.onclick = null; busyEnd(); }
      }, { err: '翻譯失敗：', lock: card });
      syncChrome();
    };
    transBtn.onclick = ev => go(ev, { forceFresh: false });
    freshBtn.onclick = async ev => {
      const have = p.translation && p.translation.chunks ? countFilled(p.translation.chunks) : 0;
      if (!await confirmBox('重新翻譯？', `會清掉目前已翻好的 ${have || 1} 段譯文，從第 1 段全部重來（會再花一次額度）。${transInfo().mode === 'resume' ? '如果只是想把沒翻完的補完，請按「接著翻完」，已翻好的不會動。' : ''}`, '清掉重翻')) return;
      go(ev, { forceFresh: true });
    };
    const card = h('details.card.trans-card', { open: transOpen.get(p.id) != null ? transOpen.get(p.id) : (!!translationText(p) || translationIsStale(p, fullText(p)) || transInfo().mode === 'resume' || !!(p.translation && p.translation.remote && p.translation.remote.id)) },
      h('summary', null, h('b', null, '翻譯（選用）'), h('span.muted', null, '　依恢復本與職事用語，經文直接換成另一語言的恢復本')),
      staleBox,
      h('div.row.wrap.trans-toolbar', null, dir, transBtn, pauseBtn, popMenu('⋯', [tools.copyBtn, tools.pasteBtn, freshBtn, tools.clearBtn], { aria: '譯文的其他動作' })),
      out,
      interpLearnCard({ getDir: () => dir.value, getText: () => translationText(p), meetingId: () => p.id, holdKey: p.id }),
      h('div.merge-jump-foot', null, jumpBottom, jumpHint),
      exportBar(() => { const t = translationText(p); const b = t ? parseTranscript(t) : []; return b && b.length ? b : (t ? [{ k: 'p', runs: [{ t }] }] : []); }, () => exportBasename(p, 'translation'), { label: '匯出譯文', publish: true }));
    draw();
    card._sync = syncChrome;
    // 記住使用者打開／摺起的狀態；翻譯進行中不讓它被摺起（進度和錯誤訊息都在卡片裏）
    card.addEventListener('toggle', () => {
      if (!card.open && (isBtnBusy(transBtn) || isBtnBusy(freshBtn))) { card.open = true; toast('翻譯進行中，進度顯示在「翻譯（選用）」裏；要停下請按「暫停」。'); return; }
      transOpen.set(p.id, card.open);
    });
    // 回到這一頁時，後端若還在翻（或已翻完）就自動接上取回，不用再按
    const rm = p.translation && p.translation.remote;
    if (rm && rm.id && session.get()) setTimeout(async () => {
      if (!card.isConnected || isBtnBusy(transBtn)) return;
      const info = transInfo();
      // 0.50.0：剛開始翻、一段都還沒回來時 inspectTranslation 會說 fresh/units——那不是「對不上」，後端那份還在跑，要接上而不是丟掉
      const mismatch = info.mode === 'done' || (info.mode === 'fresh' && info.reason && info.reason !== 'units') || (rm.n && info.total && rm.n !== info.total);
      if (mismatch) { await clearRemote(); return; }
      card.open = true;
      remoteFollow({ id: rm.id, units: info.units.map(prepTranslateSrc), n: info.total, src: fullText(p).trim(), btn: transBtn });
    }, 400);
    // 本機沒有後端翻譯的紀錄（換裝置、清過資料、別的分頁開始的）：問後端這場聚會有沒有還在翻或剛翻完的，有就接上顯示進度、取回譯文，不重翻
    else if (session.get() && remoteOn() && !(p.sample) && fullText(p).trim()) setTimeout(async () => {
      if (!card.isConnected || isBtnBusy(transBtn)) return;
      try {
        const { pipelines } = await pipelineApi.list(p.id);
        const src = fullText(p).trim();
        const tr = p.translation;
        const have = tr ? countFilled(tr.chunks, tr.total || (tr.chunks || []).length) : 0;
        const hit = pickRemoteToAdopt(pipelines, { localSig: textSig(src), dir: dir.value, haveDone: have, total: tr && tr.total, pasted: !!(tr && tr.pasted) });
        if (!hit || !card.isConnected || isBtnBusy(transBtn)) return;
        const maxChars = hit.meta.maxChars || translateUnitLimit(src);
        const units = splitTranslateUnits(src, maxChars);
        if (units.length !== hit.meta.total) return;   // 切法對不上就不硬接（不會重翻，使用者仍可按「開始翻譯」）
        if (tr && countFilled(tr.chunks) && (tr.dir !== dir.value || (tr.sourceHash || tr.sourceSig) !== textSig(src))) return;   // 本機已有別份譯文：不覆蓋
        if (!tr || tr.dir !== dir.value || (tr.sourceHash || tr.sourceSig) !== textSig(src)) {
          p.translation = { dir: dir.value, chunks: [], stale: false, sourceSig: textSig(src), sourceHash: textSig(src), unitSigs: units.map(u => textSig(u)), total: units.length, maxChars, status: 'partial' };
        }
        p.translation.remote = { id: hit.id, dir: dir.value, n: units.length, at: Date.now() };
        await save();
        remoteFollow({ id: hit.id, units: units.map(prepTranslateSrc), n: units.length, src, btn: transBtn });
      } catch { /* 後端暫時問不到：不影響使用，之後再開就會接上 */ }
    }, 600);
    return card;
  }
}

function mergeText(p) {
  return mergeSourceText(p, fullText(p));
}
function mergeSrcPicker(p, { onChange, compact } = {}) {
  if (!hasTranslation(p)) return null;
  const orig = fullText(p);
  const cur = resolvedMergeSource(p, orig);
  const auto = !p.mergeSourceManual;
  const transLbl = translationDirLabel(p) ? `翻譯稿（${translationDirLabel(p)}）` : '翻譯稿';
  const btn = (src, label) => h('button' + (cur === src ? '.on' : ''), { type: 'button', onclick: async ev => {
    const b = ev.currentTarget;
    if (isBtnBusy(b) || resolvedMergeSource(p, orig) === src && p.mergeSourceManual === src) return;
    if (hasSavedMerge(p) || p.analysis) {
      const ok = await confirmBox('切換合併來源？', '切換原稿或翻譯稿後需要重新對齊。第 5 步已有的標註位置可能錯開，建議對齊後再檢查或重新分析。已存的對齊結果在重新對齊前仍會保留。', '切換並重新對齊');
      if (!ok) return;
    }
    await withBusy(b, '正在切換…', async () => {
      setMergeSource(p, src);
      await save();
      toast(src === 'translation' ? '已切換為翻譯稿，請重新對齊' : '已切換為原稿，請重新對齊');
      if (onChange) await onChange();
    });
  } }, label);
  const hint = auto
    ? (cur === 'translation'
      ? '已自動選用翻譯稿（可隨時改回原稿，這場聚會會記住你的選擇）。'
      : '已自動選用原稿（綱要與原稿語言一致；可改用翻譯稿）。')
    : '已依你的選擇。';
  return h('div.merge-src', null,
    compact ? null : h('p.src-now', null, '目前合併採用：', h('b', null, mergeSourceLabel(p, orig))),
    h('div.seg.merge-src-seg', { role: 'group', 'aria-label': '合併來源' }, btn('original', '原稿'), btn('translation', transLbl)),
    h('p.hint', null, hint));
}

/* ---------- ③ 合併 ---------- */
async function tabMerge(body) {
  const p = current; const s = settings.get();
  if (!p.audio || !fullText(p)) return body.append(needStep('還沒有逐字稿。請先完成第 2 步。', 'transcript'));
  if (!p.outline.text.trim()) {
    body.append(needStep('還沒有綱要。請先完成第 3 步。', 'outline'));
    const skip = noOutlineCard(p);
    if (skip) body.append(skip);
    const picker = mergeSrcPicker(p, { onChange: () => { location.hash = `#/p/${p.id}/merge`; window.dispatchEvent(new HashChangeEvent('hashchange')); } });
    if (picker) body.append(h('div.card', null, h('h2.sec', null, '合併來源'), picker));
    return;
  }
  const th = h('input', { type: 'range', min: 50, max: 90, step: 5, value: s.matchThreshold });
  const thv = h('b', null, s.matchThreshold + '%');
  th.oninput = () => thv.textContent = th.value + '%';
  th.onchange = () => { settings.set({ matchThreshold: +th.value }); };
  const report = h('div.report'); const preview = h('div.doc.paper.narrow');
  const previewPane = h('div.split-pane', null, preview);
  const editNotice = h('div.split-slot');
  const editBar = docEditor({
    preview,
    getBlocks: () => (last && last.blocks) || [],
    emptyMsg: '目前沒有可編輯的內容，請先完成對齊。',
    onSave: async blocks => {
      persistEditedDoc(p, orig(), blocks);
      if (last) last.blocks = blocks;
      await paintBlocks(preview, blocks);
      await save();
      updateEditNotice();
    },
  });
  const updateEditNotice = () => {
    if (editedDocMatches(p, orig())) editNotice.replaceChildren(h('div.notice', null, '目前顯示並匯出的是你儲存過的修改。切頁或重整後仍會保留；TXT、Word、PDF、列印與發佈都會用這份內容。'));
    else if (hasEditedDoc(p)) editNotice.replaceChildren(h('div.notice.warn', null, '先前手動修改的合併稿因重新對齊或來源變更已不再套用。若要保留，請再按「編輯」並儲存。'));
    else editNotice.replaceChildren();
  };
  const srcHost = h('div.merge-src-host');
  // 0.48.6：自動去掉重複內容時一定要說，並能一鍵全部保留
  const dupHost = h('div');
  const paintDup = () => {
    const d = mergeSourceDuplicates(p, fullText(p));
    if (!d) return dupHost.replaceChildren();
    const keep = !!p.keepDuplicates;
    dupHost.replaceChildren(h('div.notice.warn', null,
      keep ? `逐字稿有約 ${d.chars} 字重複出現，目前依你的選擇全部保留。` : `逐字稿有約 ${d.chars} 字重複出現（可能是同一段放進來兩次），合併稿只留第一次；原來的逐字稿沒有改動。`, ' ',
      h('button.link', { type: 'button', onclick: async () => { p.keepDuplicates = !keep; await save(); paintDup(); setLeadIdle(); toast('已更改，請按「重新對齊」'); } }, keep ? '只留第一次' : '全部保留')));
  };
  const mergeProg = h('div');
  let last = null;
  const hl = mergeHighlighter(preview, () => last && last.units);
  const orig = () => fullText(p);
  const hasTrans = hasTranslation(p);
  const lead = h('p.lead.sm', null, '');
  const setLeadIdle = () => {
    if (savedMergeMatches(p, orig())) lead.textContent = `已還原先前的對齊（採用${mergeSourceLabel(p, orig())}）。可按下方「下一步：標註匯出」繼續，或按「重新對齊」。`;
    else if (hasSavedMerge(p)) lead.textContent = '綱要或合併來源已變更，先前的對齊結果已保留，請按「重新對齊」更新合併稿。';
    else if (hasTrans) lead.textContent = '請先確認要對齊的是原稿還是翻譯稿，再按「開始對齊」。切換來源後需重新對齊。';
    else lead.textContent = '按「開始對齊」把逐字稿放到念到的綱目點之下。對不準的點可按「改起點」。';
  };
  setLeadIdle();
  paintDup();
  const startBtn = h('button.btn.merge-start', { type: 'button' }, hasSavedMerge(p) ? '重新對齊' : '開始對齊');
  if (!hasSavedMerge(p)) startBtn.classList.add('primary');
  startBtn.onclick = async ev => {
    if (isBtnBusy(ev.currentTarget)) return;
    if (p.analysis) {
      const ok = await confirmBox('重新對齊？', '重新對齊會依目前綱要與合併來源再算一次。第 5 步已有的標註位置可能錯開，建議對齊後再檢查或重新分析。', '重新對齊');
      if (!ok) return;
    }
    await withBusy(startBtn, '正在對齊…', () => redraw({ force: true }));
  };
  body.append(
    stepCard('合併綱要與逐字稿', '',
      lead, srcHost, dupHost, h('div.card-actions', null, startBtn), mergeProg),
    h('div.split', null,
      h('div.col.narrowcol', null, h('div.colhead', null, h('b', null, '對齊結果')), h('div.split-slot'), report),
      h('div.col', null, h('div.colhead', null, h('b', null, '合併預覽'), editBar.el), editNotice, previewPane)),
    h('details.adv-tune', null,
      h('summary', null, '進階微調'),
      h('div.row.wrap', null, h('span', null, '比對門檻（越低越寬鬆）'), th, thv,
        h('button.btn.sm', { type: 'button', onclick: ev => startBtn.click() }, '依新門檻重新對齊')),
      h('div.row.wrap', null, h('span.legend', null, sw('#000', '綱要'), sw(s.colors.verse, '經文'), sw(s.colors.transcript, '逐字稿')))),
    h('div.merge-export', null,
      exportBar(() => withPhotos(last ? last.blocks : []), () => exportBasename(p, 'merged'), { narrow: true, label: '匯出合併稿（不標註）' })),
    helpBox('說明：怎麼對齊',
      h('ul.tl', null,
        h('li', null, '講者只要念到編號就直接對上，不看文字像不像：大點（壹貳叁肆、羅馬數字、第N大點、first main point）、中點（國字一二三、第N中點）、小點（1 2 3、第N小點、point one）、a b c 這一層（第一分點、第二小分點、分點三、lowercase a；a＝第一分點）。編號會依上下文歸給「目前這個大點」底下的點。講者先說「第一分點」再念經文、或沒說編號但接著念的經文就是那一點引的經節，a、b、c 也會插在那裏。'),
        h('li', null, '沒念編號時，比的是「內容詞大致相同」：同義改寫、翻譯用字不同都可以，不必逐字一樣；綱目上的經節出處（歌二8＝Song 2:8）對得上會加分。'),
        h('li', null, '順序一定由前往後。自動對齊不會再標成「未念到」：每一點都放在前後已定點之間；沒有高比例符合時，就放在這個範圍內最相近的段落開頭（不切斷段落）。信心較低會顯示較低百分比，請檢查。若確定沒有念到，按「改起點」選「這點沒有念到」。'),
        h('li', null, '「改起點」只列出上一個點起點之後、下一個點起點之前的句子（含你手動指定的起點）。滑過或選一個候選，右邊預覽會標出那一段；也可以按「往上一段」「往下一段」一段一段挑，再按「確定」。點左邊任一點，右邊會標出它目前對到的段落。'),
        h('li', null, '對齊後，把目前選用的原稿或翻譯稿，從那一句開始放到該點之下，直到念出下一點。'),
        h('li', null, '翻譯時若已上傳綱目，譯文會參照綱目的用字，講者念綱目的句子盡量與綱目一致，對齊也更準。'),
        h('li', null, '已做翻譯時，會依綱要與譯文的語言自動預設來源，也可隨時改回原稿；這場聚會會記住你的選擇。對齊結果會立刻暫存，重開或離開後回來會自動還原，不必重新對齊。'),
        h('li', null, '第一點之前的內容是前言，放在標題、讀經之後。'),
        h('li', null, '對得太少：調低門檻再重新對齊；對錯了：調高門檻，或在「對齊結果」按「改起點」手動指定；也可以設成「這點沒有念到」。'),
        h('li', null, '合併預覽可按「編輯」，直接在文字框裏改錯字、斷句或位置，再按「儲存」。修改會立刻暫存，之後匯出與發佈都用儲存後的內容。'))));
  const auto = window.__mergeAutostart === p.id;
  window.__mergeAutostart = null;
  const mountPicker = onChange => {
    const picker = mergeSrcPicker(p, { onChange });
    srcHost.replaceChildren(...(picker ? [picker] : []));
  };
  const afterSourceSwitch = async () => {
    startBtn.hidden = false;
    startBtn.textContent = '重新對齊';
    await redraw({ force: true });
  };
  mountPicker(afterSourceSwitch);

  async function paintResult(justAligned) {
    const text = orig();
    lead.textContent = `目前採用${mergeSourceLabel(p, text)}。${mergeHitSummary(last.alignment)}。` + (justAligned ? '已暫存對齊結果，重開聚會後會自動還原。' : '已還原先前的對齊結果。') + '在「對齊結果」看每一點對到哪一句，對不準的按「改起點」；確定後按下方「下一步：標註匯出」。';
    mountPicker(afterSourceSwitch);
    if (editBar.isEditing()) editBar.cancel();
    last.generated = last.blocks;
    last.blocks = resolveDocBlocks(p, text, last.generated);
    await paintBlocks(preview, last.blocks);
    updateEditNotice();
    report.replaceChildren(...last.alignment.map(a => {
      const pt = last.points[a.j];
      const ok = a.unit >= 0;
      // 點左邊一點：右邊捲過去，並把這一點目前對到的段落標上色塊（0.30.32）
      const pick = ev => {
        if (ev.target.closest('button')) return;
        for (const el of report.querySelectorAll('.al-cur')) el.classList.remove('al-cur');
        ev.currentTarget.classList.add('al-cur');
        hl.showPoint(a.j);
        scrollToMergePoint(preview, pt);
      };
      return h('div.al' + (ok ? '' : '.miss'), { onclick: pick, tabindex: '0', onkeydown: ev => { if (ev.target !== ev.currentTarget) return; if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); pick(ev); } } },
        h('span.al-lab', { style: { paddingLeft: (pt.level - 1) * 10 + 'px' } }, pt.label),
        h('span.al-txt', null, pt.text.slice(0, 26) + (pt.text.length > 26 ? '…' : '')),
        (() => { const c = alignChip(a); return h('span.chip' + (c.cls ? '.' + c.cls : ''), null, c.text); })(),
        h('button.link', { type: 'button', onclick: () => pickStart(a.j) }, '改起點'));
    }));
    startBtn.hidden = false;
    startBtn.textContent = '重新對齊';
    startBtn.classList.remove('primary');
  }

  async function restoreSaved() {
    if (!savedMergeMatches(p, orig())) return false;
    last = await buildMerged(p, mergeSourceText(p, orig()), { alignment: savedAlignment(p) });
    await paintResult(false);
    return true;
  }

  async function redraw({ force } = {}) {
    const text = orig();
    if (!force && savedMergeMatches(p, text)) {
      last = await buildMerged(p, mergeSourceText(p, text), { alignment: savedAlignment(p) });
      await paintResult(false);
      return;
    }
    mergeProg.replaceChildren();
    const pr = progress(mergeProg, { text: '正在對齊綱要與逐字稿…' });
    const src = mergeSourceText(p, text);
    pr.startEta({ index: 1, total: 1, chars: (src || '').length + ((p.outline && p.outline.text) || '').length, kind: 'merge', text: '正在對齊綱要與逐字稿…' });
    try {
      last = await buildMerged(p, src);
      persistMergeResult(p, text, last.alignment);
      await save();
      refreshStepbar(p, 'merge');
      pr.stopEta();
      const hitText = mergeHitSummary(last.alignment);
      pr.done(hitText);
      setTimeout(() => { if (pr.el && pr.el.isConnected) pr.remove(); }, 2200);
    } catch (e) {
      pr.fail(e.message || '對齊失敗');
      throw e;
    }
    await paintResult(true);
  }

  async function pickStart(j) {
    if (shouldConfirmDiscardEdited(p)) {
      const ok = await confirmBox('改起點會清掉手動修改', '你先前在合併預覽按「編輯」儲存的修改，在改起點並重新對齊後將不再套用。若要保留，請先複製下來。', '仍要改起點');
      if (!ok) return;
    }
    const cands = candidates(last.points[j], last.units, 8, { alignment: last.alignment, index: j });
    // 滑過、點選或用鍵盤選到一個候選：右邊合併預覽標出那一段（0.30.32）
    hl.showPoint(j);
    const preview1 = u => { if (!hl.showUnit(u)) hl.clearPick(); };
    const hover = u => ({ onmouseenter: () => preview1(u), onfocusin: () => preview1(u) });
    const radio = (value, extra) => h('input', { type: 'radio', name: 'c', value, ...(extra || {}) });
    const unitText = u => { const x = last.units[u]; return x ? String(x.t || '').slice(0, 60) : ''; };
    // 往上一段／往下一段：在前後點之間一段一段移動起點
    const st = stepperInit(last.alignment, j, last.units);
    const stepRadio = radio(String(st.cur));
    const stepPos = h('span.pick-step-pos');
    const stepTxt = h('div.pick-step-txt', { 'aria-live': 'polite' });
    const upBtn = h('button.btn.sm', { type: 'button' }, '往上一段');
    const downBtn = h('button.btn.sm', { type: 'button' }, '往下一段');
    const paintStep = (show = true) => {
      stepRadio.value = String(st.cur);
      const k = st.stops.indexOf(st.cur);
      stepPos.textContent = st.stops.length ? `範圍內第 ${k + 1} 段／共 ${st.stops.length} 段` : '範圍內沒有可選的段落';
      stepTxt.textContent = unitText(st.cur) || '（這裏沒有逐字稿）';
      upBtn.disabled = !st.stops.length || st.cur <= st.stops[0];
      downBtn.disabled = !st.stops.length || st.cur >= st.stops[st.stops.length - 1];
      if (show) preview1(st.cur);
    };
    const step = dir => { st.cur = stepStop(st.stops, st.cur, dir); stepRadio.checked = true; paintStep(); };
    upBtn.onclick = () => step(-1);
    downBtn.onclick = () => step(1);
    const stepper = h('div.pick-step', null,
      h('label.cand', { onfocusin: () => paintStep() }, stepRadio, ' 指定段落：', stepPos),
      stepTxt,
      h('div.row.wrap.pick-step-btns', null, upBtn, downBtn));
    stepper.addEventListener('mouseenter', () => preview1(st.cur));
    paintStep(false);
    // 0.36.1：打開時選好目前的設定（以前一律選「自動判斷」，直接按確定會把手動指定的起點清掉）
    const ov0 = overridesForMerge(p, orig());
    const had = Object.prototype.hasOwnProperty.call(ov0, j) ? String(ov0[j]) : 'auto';
    const sel = h('div.cands', null,
      h('label.cand', { onmouseenter: () => hl.clearPick() }, radio('auto', { checked: had === 'auto' }), ' 自動判斷'),
      h('label.cand', { onmouseenter: () => hl.clearPick() }, radio('-1', { checked: had === '-1' }), ' 這點沒有念到（不放逐字稿）'),
      stepper,
      cands.map(c => h('label.cand', hover(c.i), radio(c.i), ` ${Math.round(c.score * 100)}%　${c.t.slice(0, 60)}`)));
    if (had !== 'auto' && had !== '-1' && !sel.querySelector('input:checked')) {
      const c = [...sel.querySelectorAll('input[type=radio]')].find(x => x !== stepRadio && x.value === had);
      if (c) c.checked = true; else { st.cur = +had; stepRadio.checked = true; paintStep(false); }
    }
    sel.addEventListener('change', ev => {
      const v = ev.target && ev.target.value;
      if (ev.target === stepRadio) paintStep();
      else if (v != null && +v >= 0) preview1(+v);
      else hl.clearPick();
    });
    // 0.30.36：一打開就先標出目前的起點（手機沒有滑鼠移過，以前要先點一個選項才看得到色塊）
    const curUnit = last.alignment && last.alignment[j] ? last.alignment[j].unit : -1;
    if (curUnit >= 0) setTimeout(() => preview1(curUnit), 60);
    let r;
    try {
      r = await modal(`「${last.points[j].label}」從哪一句開始？`, sel, [['取消', null], ['確定', 'ok', 'primary']], { cls: 'pick-start' });
    } finally {
      hl.clearPick();
    }
    if (r !== 'ok') return;
    const v = sel.querySelector('input:checked').value;
    if (v === had) return;   // 沒改就不動
    const ov = overridesForMerge(p, orig());
    if (v === 'auto') delete ov[j]; else ov[j] = +v;
    await save(); toast('已更新起點');
    await redraw({ force: true });
  }

  const restored = await restoreSaved();
  if (!restored) {
    setLeadIdle();
    if (auto || !hasTrans) await redraw({ force: true });
  }
}

const sw = (c, t) => h('span.sw', null, h('i', { style: { background: c } }), t);
function scrollToMergePoint(preview, point) {
  if (!preview || !point) return;
  const items = [...preview.querySelectorAll('.d-pt')].map(el => ({
    el,
    label: (el.querySelector('.lab') && el.querySelector('.lab').textContent) || '',
    text: el.textContent || '',
  }));
  const i = matchPointInPreviewItems(items, point);
  const el = i >= 0 ? items[i].el : null;
  if (!el) return;
  // 左右並排時預覽本身是捲動容器，不要連整頁一起捲
  if (preview.scrollHeight > preview.clientHeight + 1) {
    const rootRect = preview.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    preview.scrollTo({ top: preview.scrollTop + (elRect.top - rootRect.top) - 8, behavior: 'smooth' });
    return;
  }
  if (el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function jumpToCollabSettings() {
  let box = document.getElementById('collab-settings');
  if (!box) {
    // 0.39.0：這一步沒有「誰可以看見」區塊（只有第 1 步與紀要頁有）：帶到第 1 步並自動展開
    if (current && !current.sample) { window.__openCollabOnce = true; location.hash = `#/p/${current.id}/audio`; return; }
    toast('請往下到「誰可以看見、一起配搭」設定權限', 'err'); return;
  }
  box.open = true;
  try { box.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch { box.scrollIntoView(true); }
}


/* ---------- ④ 標註 ---------- */

async function tabAnalyze(body) {
  const p = current;
  if (!p.audio || !fullText(p)) return body.append(needStep('還沒有逐字稿。請先完成第 2 步。', 'transcript'));
  const mergeSrc = () => mergeText(p);
  const srcForAnalysis = () => analysisText(p, fullText(p), mergeSrc());
  const preview = h('div.doc.paper.narrow'); const prog = h('div');
  const editNotice = h('div');
  const staleBox = h('div');
  let blocks = [];
  const updateStale = () => {
    const stale = p.analysis && p.analysis.sig !== sig(srcForAnalysis());
    if (stale) staleBox.replaceChildren(h('div.notice.warn', null, '文件在分析後有修改過，標註位置可能錯開，建議重新分析。'));
    else staleBox.replaceChildren();
  };
  const editBar = docEditor({
    preview,
    getBlocks: () => blocks || [],
    emptyMsg: '目前沒有可編輯的內容。',
    onSave: async next => {
      persistEditedDoc(p, fullText(p), next);
      blocks = next;
      await paintBlocks(preview, next);
      await save();
      updateEditNotice();
      updateStale();
    },
  });
  const updateEditNotice = () => {
    if (editedDocMatches(p, fullText(p))) editNotice.replaceChildren(h('div.notice', null, '目前顯示並匯出的是你儲存過的修改。切頁或重整後仍會保留；TXT、Word、PDF、列印與發佈都會用這份內容。'));
    else if (hasEditedDoc(p)) editNotice.replaceChildren(h('div.notice.warn', null, '先前手動修改的合併稿因重新對齊或來源變更已不再套用。若要保留，請再按「編輯」並儲存。'));
    else editNotice.replaceChildren();
  };
  const draw = async () => {
    if (editBar.isEditing()) editBar.cancel();
    const orig = fullText(p);
    const corpus = srcForAnalysis();
    const alignOpt = savedMergeMatches(p, orig) ? { alignment: savedAlignment(p) } : {};
    if (editedDocMatches(p, orig)) {
      const tagged = transcriptBlocks(corpus, p);
      blocks = applyAnalysisToEdited(tagged, p.merge.edited.blocks, !!p.analysis);
    } else {
      blocks = p.outline.text.trim() ? (await buildMerged(p, mergeSrc(), alignOpt)).blocks : transcriptBlocks(mergeSrc(), p);
    }
    await paintBlocks(preview, blocks);
    updateEditNotice();
    updateStale();
    paintAnalyzeChrome();
  };
  const go = async ev => {
    if (!await canRun()) return;
    const pr = progress(prog, { text: '準備分析…' });
    await withBusy(ev.currentTarget, '正在分析標註…', async () => {
      await busyStart();
      try {
        await analyze(p, srcForAnalysis(), (v, t, meta) => {
          if (meta && meta.waiting) {
            pr.startEta({ index: meta.index, total: meta.total, chars: meta.chars, kind: 'analyze', text: t || '正在分析標註…' });
          } else pr.set(v, t || '正在分析標註…');
        });
        pr.stopEta();
        await save();
        pr.done(`完成：標註 ${Object.keys(p.analysis.tags).length} 句`);
        await draw();
        if (editedDocMatches(p, fullText(p))) {
          persistEditedDoc(p, fullText(p), blocks);
          await save();
        }
      } catch (e) { pr.fail(e.message); throw e; }
      finally { pr.stopEta(); busyEnd(); }
    }, { err: '分析失敗：' });
  };
  const analyzeActions = h('div.row.wrap.card-actions.analyze-actions');
  const exportHost = h('div.analyze-export');
  const paintAnalyzeChrome = () => {
    const stale = !!(p.analysis && p.analysis.sig !== sig(srcForAnalysis()));
    const primary = analysisRerunIsPrimary(p, stale);
    const goCls = 'button.btn' + (primary ? (p.analysis ? '.primary' : '.primary.big') : '');
    analyzeActions.replaceChildren(
      h(goCls, { type: 'button', onclick: go }, p.analysis ? '重新分析' : '開始分析'),
      p.analysis ? h('button.btn', { type: 'button', onclick: async () => {
        p.analysis = null;
        if (editedDocMatches(p, fullText(p))) persistEditedDoc(p, fullText(p), stripHighlights(p.merge.edited.blocks));
        await save();
        await draw();
      } }, '清除標註') : null);
    sharePublisher = () => publishBlocks(withPhotos(blocks), exportBasename(p, 'analysis'), { narrow: true });   // 0.39.0：最上面分享列的「發佈為網頁」
    exportHost.replaceChildren(
      exportBar(() => withPhotos(blocks), () => exportBasename(p, 'analysis'), { narrow: true, lead: !primary }));
  };
  body.append(
    stepCard('標註重點並匯出', analyzeLead(p) + (hasTranslation(p) ? `目前與第 4 步相同，使用${mergeSourceLabel(p, fullText(p))}。` : ''),
      hasTranslation(p) ? mergeSrcPicker(p, { onChange: () => { location.hash = `#/p/${p.id}/analyze`; window.dispatchEvent(new HashChangeEvent('hashchange')); } }) : null,
      h('div.legend.big', null, Object.values(HL).map(x => h('span.hl', { style: { background: x.css } }, x.name))),
      analyzeActions,
      staleBox,
      prog,
      exportHost),
    h('div.row.wrap.doc-edit-bar', null, h('b', null, '文件內容'), editBar.el),
    editNotice,
    preview,
    helpBox('說明', h('ul.tl', null,
      h('li', null, 'AI 只回傳「第幾句屬於哪一類」，不會改動任何文字。'),
      h('li', null, '有綱要時標註在合併稿上；沒有綱要時標註在逐字稿上。'),
      h('li', null, '可按「編輯」直接在文字框裏改錯字、斷句或位置，再按「儲存」。修改會立刻暫存，之後匯出與發佈都用儲存後的內容。'))),
    p.sample ? null : collabSection(p));
  paintAnalyzeChrome();
  draw();
}

/* ---------- ⑤ 歸納總結（會議模式） ---------- */
function tabMinutes(body) {
  const p = current;
  p.meeting = p.meeting || {};
  const ta = h('textarea.editor.tall', { value: p.minutes || '', placeholder: '按「產生歸納總結」後會出現在這裏，可以直接修改。' });
  const clearMin = textFieldTools({
    getValue: () => ta.value,
    // 0.37.1：清空／貼上後一併更新「這次有參考人工記錄」、讓範本學習的按鈕與上方步驟列（以前要重開頁面）
    setValue: async v => { ta.value = v; p.minutes = v; await save(); drawMin(); manualHint.hidden = !(String(v || '').trim() && p.minutesManualUsed); if (learnEl && learnEl.refresh) learnEl.refresh(); refreshStepbar(p, 'minutes'); },
    focus: () => ta.focus(),
    confirmTitle: '清空歸納總結？',
    confirmBody: '會清掉目前的歸納總結（包含你手動改過的地方）。之後可再按「產生歸納總結」。',
  });
  ta.addEventListener('input', () => { if (clearMin.sync) clearMin.sync(); });
  const preview = h('div.doc.paper.narrow');
  const minEditBtn = h('button.btn.sm', { type: 'button', id: 'min-edit-open', hidden: !String(p.minutes || '').trim(), onclick: () => {
    const box = minEditBtn.closest('#main') && document.querySelector('#main details.min-edit');
    if (!box) return;
    box.open = true; try { ta.focus({ preventScroll: true }); } catch {} box.scrollIntoView({ block: 'start', behavior: 'smooth' });
  } }, '核對並修改記錄');
  const drawMin = () => { minEditBtn.hidden = !ta.value.trim(); paintBlocks(preview, ta.value.trim() ? minutesBlocks(ta.value) : [], '<p class="hint">（產生後會在這裏照紀要格式排版）</p>'); };
  let tmr = 0;
  ta.addEventListener('input', () => { clearTimeout(tmr); tmr = setTimeout(drawMin, 400); });
  let learnEl = null;
  bindAutosave(ta, { write: v => { p.minutes = v; }, save: async () => { await save(); drawMin(); if (learnEl && learnEl.refresh) learnEl.refresh(); }, delay: 700 });
  const prog = h('div');
  const manualHint = h('p.hint.manual-used', { hidden: !(p.minutes && p.minutesManualUsed) }, '這次有參考人工記錄');
  const f = (key, label, ph, wide, rows = 2) => {
    const i = h(wide ? 'textarea.inp' : 'input.inp', { value: p.meeting[key] || '', placeholder: ph, rows: wide ? rows : undefined });
    bindAutosave(i, { write: v => { p.meeting[key] = v.trim(); }, save, delay: 700 });
    return h('label.fld' + (wide ? '.wide' : ''), null, h('span', null, label), i);
  };
  // 0.37.0：人工記錄——記錄弟兄自己記的筆記，可以貼上或上傳 .txt／.docx；產生歸納總結時一起參考，人名、決議等事實以它為準
  function manualNotesCard() {
    const ta = h('textarea.inp.manual-notes', { rows: 8, value: p.meeting.manualNotes || '', 'aria-label': '人工記錄',
      placeholder: '例：\n出席：王、李、陳弟兄（林弟兄請假）\n一、壯年班：12/20 開始報名，負責人張弟兄\n二、決議：感恩節特會由三大區輪流服事' });
    const info = h('small.hint.manual-count', { role: 'status' });
    const paint = () => { const n = cleanManualNotes(ta.value).length; info.textContent = n ? `共 ${n.toLocaleString()} 字${n > MANUAL_NOTES_MAX ? `，超過 ${MANUAL_NOTES_MAX.toLocaleString()} 字的部分不會送給 AI` : ''}` : '還沒有人工記錄'; };
    const write = async v => { ta.value = v; p.meeting.manualNotes = cleanManualNotes(v); await save(); paint(); };
    bindAutosave(ta, { write: v => { p.meeting.manualNotes = cleanManualNotes(v); }, save: async () => { await save(); paint(); }, delay: 700 });
    ta.addEventListener('input', paint);
    const file = h('input', { type: 'file', accept: '.txt,.docx,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document', hidden: true, onchange: async () => {
      const fl = file.files && file.files[0]; file.value = '';
      if (!fl) return;
      try {
        const text = await readManualNotesFile(fl, { docxText });
        if (!text) return toast('這個檔案沒有可讀的文字', 'err');
        if (cleanManualNotes(ta.value) && !await confirmBox('換成檔案的內容？', '目前的人工記錄會被這個檔案的內容取代。', '取代')) return;
        await write(text); toast(`已讀入「${fl.name}」`);
      } catch (e) { toast(e.message, 'err'); }
    } });
    const clear = h('button.btn.sm.danger', { type: 'button', onclick: async () => {
      if (!cleanManualNotes(ta.value)) return;
      if (!await confirmBox('清空人工記錄？', '會清掉這場會議的人工記錄。已產生的歸納總結不會變。', '清空', { danger: true })) return;
      await write(''); toast('已清空人工記錄');
    } }, '清空');
    paint();
    return stepCard('人工記錄（選填）', '有自己在會中記的筆記，可以貼在這裏或上傳 .txt、.docx。產生歸納總結時會和逐字稿一起參考；人名、職稱、數字、日期、決議與待辦，兩邊不一樣時以人工記錄為準。只存在這台裝置的這場會議裏。',
      ta, h('div.card-actions', null, h('button.btn.sm', { type: 'button', onclick: () => file.click() }, '上傳 .txt 或 .docx'), clear, info), file);
  }
  // 0.31.0：會議記錄範本（換範本只影響之後按「產生」的結果，已產生的紀要不會自動改）
  function tplRow() {
    const cur = templateFor(p);
    const hint = h('small.hint.tpl-hint', null, templateHint(cur));
    const pick = templatePicker({ value: (p.meeting && p.meeting.templateId) || '', onChange: async t => {
      applyTemplate(p, t);
      await save();
      toast(t ? `已套用「${t.name}」範本` : '已改回通用交通會議');
      route();
    } });
    // 0.32.0：用這場的歸納總結當樣本，帶到「會議範本」頁建立新範本
    const fromThis = h('button.btn.sm', { type: 'button', id: 'tpl-from-meeting', onclick: async () => {
      if (!String(p.minutes || '').trim()) return toast('這場還沒有歸納總結：請先按下面的「產生歸納總結」，或在會議範本頁貼上記錄', 'err');
      try { sessionStorage.setItem(PRELOAD_KEY, JSON.stringify(preloadFromMeeting(p, fullText))); } catch {}
      location.hash = '#/templates/new';
    } }, '用這場的記錄建立新範本');
    return h('div.tpl-row', null, h('label.fld.wide', null, h('span', null, '會議記錄範本'), pick), hint,
      h('div.row.wrap', null, fromThis, h('a.btn.sm', { href: '#/templates' }, '管理會議範本')));
  }
  const go = async ev => {
    if (!fullText(p)) return toast('還沒有逐字稿', 'err');
    if (!await canRun()) return;
    if (p.minutes && !await confirmBox(REGEN_CONFIRM.title, REGEN_CONFIRM.body, REGEN_CONFIRM.ok, { danger: true })) return;
    const pr = progress(prog, { text: '準備整理歸納總結…' });
    const genBtn = ev.currentTarget;
    await withBusy(genBtn, '正在整理歸納總結…', async ctl => {
      await busyStart();
      try {
        let who = currentTextProvider();
        const label = () => `正在用 ${who} 整理歸納總結（長的會議約 1～3 分鐘）…`;
        pr.startEta({ index: 1, total: 1, chars: fullText(p).length, kind: 'minutes', textFn: label });
        const tpl = templateFor(p);
        const ex = tpl ? await examplesForGeneration(p) : { list: [] };
        const examples = ex.marker || pickExamples(ex.list || [], fullText(p), { sections: tpl ? tpl.body.standingSections || [] : [] });
        p.minutesExamplesUsed = ex.marker ? Math.min(3, ex.count) : examples.length;
        p.minutesExamplesHidden = !!ex.marker;
        // 0.34.1：整理期間記錄先設成唯讀；萬一還是改過了（例如別的分頁），回來時先問，不直接蓋掉
        const before = ta.value;
        ta.readOnly = true;
        let out;
        try { out = await makeMinutes(p, { examples, apply: false, onProvider: w => { who = w || who; ctl.label(`正在用 ${who} 整理…`); } }); }
        finally { ta.readOnly = false; }
        pr.stopEta();
        const edited = (p.minutes || '') !== before || ta.value !== before;
        if (edited && !await confirmBox('要用新的初稿取代嗎？', 'AI 已經整理好新的歸納總結，但你在整理期間改過目前的記錄。取代的話，你剛才的修改會不見；保留的話，新的初稿不會放進來。', '用新的初稿取代')) {
          p.minutesDraft = out; await save(); pr.done('已保留你的修改（新的初稿沒有放進來）'); return;
        }
        p.minutes = out; p.minutesDraft = out;
        manualHint.hidden = !p.minutesManualUsed;
        ta.value = p.minutes; await save(); drawMin();
        pr.done('完成，請核對後再發佈');
        if (templateFor(p)) route();
      } catch (e) { pr.fail(e.message); throw e; }
      finally { pr.stopEta(); busyEnd(); }
    }, { err: '產生歸納總結失敗：' });
    // 0.36.1：產生完按鈕改成「重新產生歸納總結」（以前要重開頁面才會變）
    if (p.minutes && genBtn && genBtn.isConnected) { const gv = minutesGenView(true); genBtn.className = 'btn ' + gv.cls.split('.').filter(x => x !== 'btn').join(' '); genBtn.textContent = gv.label; }
  };
  const toBlocks = () => minutesBlocks(ta.value);
  sharePublisher = () => publishBlocks(withPhotos(toBlocks()), exportBasename(p, 'summary'), { pubStatus: pubStatusLabel(p) });   // 0.39.0：最上面分享列的「發佈為網頁」
  if (!fullText(p)) return body.append(needStep('還沒有逐字稿。請先完成第 2 步。', 'transcript'));
  const minEditBox = h('details.card.helpbox.min-edit', null, h('summary', null, h('b', null, '修改文字（改完會自動更新預覽與匯出）')),
    h('div.row.wrap', null, h('p.hint', null, '「## 」開頭是小標；行首全形空白代表層級；表格的欄用「｜」分開。'), clearMin), ta);
  body.append(
    stepCard('會議資料', '已知的先填，標頭會直接用；沒填的會從逐字稿判斷。日期用這場聚會的日期，會自動加上星期。貼上預定議程的話，會照議程的架構與標題填入紀要，沒交通到的點標「未交通」。',
      tplRow(),
      h('div.mtgrid', null,
        f('name', '會議名稱', '例：照顧者事奉交通'), f('time', '時間', '例：09:30～12:30'), f('place', '地點', '例：中調、信基大樓五樓'),
        f('chair', '主席', '可空白'), f('recorder', '記錄', '例：○○大區 ○○○'),
        f('attend', '出席', '可空白，會列出發言者', true), f('absent', '請假／休養', '例：○○○弟兄休養', true),
        f('agenda', '預定議程（選填，貼上純文字）', '例：\n壹 訓練中心\n貳 壯年班\n叁 感恩節特會豫備\n肆 2027國際華語特會豫備\n伍 其他', true, 8))),
    manualNotesCard(),
    stepCard('產生歸納總結', '用最簡要的文字整理所有該記錄的項目：照會議進行順序分 壹、一、1.、a. 各層；決定的事標【決議】、交辦的事標【待辦：負責人／期限】；長篇交通保留較完整的段落。最後附待辦事項總表、重要日程、下次會議、數字摘要。逐字稿本身不會被改動。',
      h('div.card-actions', null, h('button.' + minutesGenView(!!p.minutes).cls, { type: 'button', onclick: go }, minutesGenView(!!p.minutes).label)), prog,
      manualHint,
      p.minutesExamplesUsed ? h('p.hint', null, p.minutesExamplesHidden ? `這次參考範本裏最多 ${p.minutesExamplesUsed} 份過去的定稿範例（由範本擁有者提供，原文不公開）` : `這次參考 ${p.minutesExamplesUsed} 份過去的定稿範例`) : null,
      exportBar(() => withPhotos(toBlocks()), () => exportBasename(p, 'summary'), { lead: !!String(p.minutes || '').trim() })),
    templateFor(p) && String(p.minutes || '').trim() ? stepCard('讓範本學習', '定稿後按「存成範例」，之後用這個範本產生紀要時會參考最像的 1～3 份；也可以比對 AI 初稿和定稿，把你一貫的修改寫成範本規則（勾選才寫入，範本頁的版本紀錄可以退回）。', (learnEl = learnCard(p, { save, onTemplateChanged: route }))) : null,
    // 0.34.1：預覽標題旁直接放「核對並修改記錄」，不用找到最下面收起來的「修改文字」
    h('div.row.wrap.sechead', null, h('h3.sec', null, '排版預覽'), minEditBtn),
    preview,
    minEditBox,
    p.sample ? null : collabSection(p));
  drawMin();
}

/* ================= 登入狀態 ================= */
const PROVIDER_NAME = { google: 'Google', line: 'LINE' };
/** 首頁最上面：沒登入、待核准、停用、額度用完時的提示 */
function accountNotice() {
  const u = currentUser();
  if (!u) return h('div.notice.warn', null, '請先登入（Google 或 LINE），管理者核准後就能使用。', h('a', { href: '#/settings' }, '登入 →'));
  if (u.status === 'pending') return h('div.notice.warn', null, `${u.name}，已收到你的申請，等待管理者核准後就能使用。`, h('a', { href: '#/settings', onclick: e => { e.preventDefault(); loadMe(true).then(route); } }, '重新檢查'));
  if (u.status === 'disabled') return h('div.notice.warn', null, '你的帳號已被停用，請聯絡管理者。');
  if (u.quota && u.quota.paused) return h('div.notice.warn', null, '本月的總額度已用完，暫時不能處理新的錄音與綱要，請聯絡管理者。');
  return null;
}
/** 用 LINE 登入後：還不是官方帳號好友就提醒加好友（完成通知要是好友才推得到）。7 天內不重複問 */
async function promptLineFriend({ force = false } = {}) {
  const KEY = 'rt.lineFriendAsk';
  try { if (!force && Date.now() - (+localStorage.getItem(KEY) || 0) < 7 * 864e5) return; } catch { /* 略過 */ }
  const friend = await lineFriendship();
  if (friend === true) { if (force) toast('你已經是 LINE 官方帳號的好友，做完會收到通知'); return; }
  let oa = {};
  try { oa = await api('/line/oa'); } catch { /* 略過 */ }
  if (!oa.addUrl) { if (force) toast('管理者還沒設定 LINE 官方帳號，暫時無法加好友', 'err'); return; }
  try { localStorage.setItem(KEY, String(Date.now())); } catch { /* 略過 */ }
  await modal('加 LINE 官方帳號好友', h('div', null,
    h('p', null, `逐字稿在後端做完時，會用 LINE 官方帳號「${oa.name || oa.basicId}」通知你。${friend === false ? '你還沒有加它為好友，' : '要先加它為好友，'}加了才收得到。`),
    h('p', null, h('a.btn.primary', { href: oa.addUrl, target: '_blank', rel: 'noopener' }, '加入好友（' + oa.basicId + '）'))), [['之後再說', false]]);
}
function loginButtons({ link = false } = {}) {
  const gBox = h('div.gbtn');
  const done = me => { toast(link ? '已綁定' : `歡迎，${me.name}`); route(); };
  const fail = e => toast((link ? '綁定' : '登入') + '失敗：' + e.message, 'err');
  googleButton(gBox, { link, text: link ? 'continue_with' : 'signin_with', onDone: done, onError: fail })
    .catch(e => { if (!gBox.firstChild) gBox.append(h('p.hint', null, e.blocked ? 'Google 登入按鈕載入不了（可能被瀏覽器的追蹤保護或擋廣告外掛擋住）' : 'Google 登入按鈕載入失敗：' + e.message)); });   // 0.36.1：只是按鈕載入不了，不再跳「綁定／登入失敗」的紅色提示（使用者還沒按）
  const lineBtn = h('button.btn.line', { type: 'button', onclick: async () => { try { const me = await lineLogin({ link }); if (me) { done(me); setTimeout(() => promptLineFriend(), 1200); } } catch (e) { fail(e); } } }, link ? '綁定 LINE 帳號' : '用 LINE 登入');
  return h('div.loginrow', null, gBox, lineBtn);
}
function accountCard() {
  const u = currentUser();
  if (!u) return h('div.card', null, h('h2.sec.m0', null, '登入'),
    h('p.hint', null, '用 Google 或 LINE 登入。第一次登入後要等管理者核准；之後在任何裝置登入同一個帳號都能用，不必貼金鑰、也不必選模型。'),
    loginButtons());
  const st = { approved: h('span.chip.ok', null, '已核准'), pending: h('span.chip', null, '等待核准'), disabled: h('span.chip', null, '已停用') }[u.status];
  const linked = new Set(u.identities.map(i => i.provider));
  const missing = ['google', 'line'].filter(p => !linked.has(p));
  return h('div.card', null, h('h2.sec.m0', null, '我的帳號'),
    h('div.row.wrap', null, u.picture ? h('img.avatar', { src: u.picture, alt: '', referrerpolicy: 'no-referrer' }) : h('span.avatar.avatar-initial', { 'aria-hidden': 'true' }, (u.name || '用').slice(0, 1)), h('b', null, u.name), st, u.role === 'admin' ? h('span.chip.ok', null, '管理者') : null),
    h('ul.tl', null, u.identities.map(i => h('li', null, `${PROVIDER_NAME[i.provider] || i.provider}：${i.name || ''}${i.email ? '（' + i.email + '）' : ''}　`,
      u.identities.length > 1 ? h('button.link.danger', { type: 'button', onclick: async () => { if (await confirmBox('解除綁定？', `之後就不能用 ${PROVIDER_NAME[i.provider]} 登入這個帳號。`, '解除', { danger: true })) { try { await unlink(i.provider); route(); } catch (e) { toast(e.message, 'err'); } } } }, '解除綁定') : null))),
    missing.length ? h('div', null, h('p.hint', null, `把 ${missing.map(p => PROVIDER_NAME[p]).join('、')} 帳號也綁上來，之後用哪一個登入都是同一個人：`), loginButtons({ link: true })) : null,
    u.status === 'pending' ? h('p.hint', null, '已送出申請，管理者核准後就能使用。', h('button.link', { type: 'button', onclick: () => loadMe(true).then(route) }, '重新檢查')) : null,
    u.quota && u.status === 'approved' ? h('p.hint', null, `本月全體額度已用 ${u.quota.percent}%`) : null,
    linked.has('line') ? h('p.hint', null, '逐字稿做完會用 LINE 官方帳號通知你（要先加好友）。',
      h('button.link', { type: 'button', onclick: () => promptLineFriend({ force: true }) }, '加官方帳號好友')) : null,
    h('div.row.wrap', null,
      u.role === 'admin' ? h('a.btn.primary', { href: 'admin.html' }, '開啟管理後台') : null,
      h('button.btn.sm.danger', { type: 'button', onclick: async () => { await logout(); route(); } }, '登出')));
}

/* ================= 設定 ================= */
function viewSettings() {
  const s = settings.get(); const el = main(); el.replaceChildren();
  const fld = (label, input, hint) => h('label.fld', null, h('span', null, label), input, hint ? h('small.hint', null, hint) : null);
  const inp = (path, opts = {}) => {
    const get = () => path.split('.').reduce((o, k) => o[k], settings.get());
    const e = opts.options ? h('select.inp', null, opts.options.map(([v, t]) => h('option', { value: v, selected: String(get()) === String(v) }, t)))
      : h('input.inp', { type: opts.type || 'text', value: get(), placeholder: opts.ph || '' });
    e.addEventListener('change', () => {
      const v = opts.type === 'checkbox' ? e.checked : opts.type === 'number' ? +e.value : e.value.trim();
      const patch = {}; let o = patch; const ks = path.split('.');
      ks.slice(0, -1).forEach(k => { o[k] = {}; o = o[k]; }); o[ks[ks.length - 1]] = v;
      settings.set(patch); toast('已儲存');
    });
    if (opts.type === 'checkbox') e.checked = get();
    return e;
  };
  el.append(
    h('h1.pagetitle', null, '設定'),
    accountCard(),
    h('div.card', null, h('h2.sec.m0', null, '這台裝置的儲存空間'), storageHintEl(),
      h('p.hint', null, '聚會、錄音與照片會存在這台瀏覽器。空間不夠時，請先匯出重要稿件，再到「我的聚會」刪除舊場次。'),
      h('div.row.wrap', null, h('button.btn', { type: 'button', onclick: async ev => {
        const ok = await confirmBox('清理本機快取／暫存？', '會清掉降噪模型快取與尚未完成的錄音暫存，下次使用時會重新下載模型。已儲存的聚會與稿件不會刪除。', '清理');
        if (!ok) return;
        await withBusy(ev.currentTarget, '正在清理…', async () => {
          const r = await clearLocalCaches({
            cachesApi: typeof caches !== 'undefined' ? caches : null,
            listBlobKeys: () => blobs.keys(),
            removeBlob: k => blobs.remove(k),
            clearDfnCheckpoints: dfnClearCheckpoints,
            discardUnfinished: () => discardRecording(),
            recordingActive: () => !!recording(),
            modelCache: MODEL_CACHE,
          });
          if (r.skippedRecording) toast('已清理模型快取與降噪暫存；目前正在錄音，未完成錄音暫存先保留');
          else toast('已清理本機快取與暫存');
        });
      } }, '清理本機快取／暫存'))),
    h('div.card', null, h('h2.sec.m0', null, '錄音'),
      fld('每段長度（分鐘）', inp('chunkMin', { type: 'number' }), '建議 8～10 分鐘（較不容易出現長段幻覺）；會議模式也不建議超過 15 分鐘'),
      fld('我的自訂詞彙（人名、地名、書名，每行一個）', (() => { const t = h('textarea.inp', { rows: 3, value: s.vocabExtra }); t.onchange = () => { settings.set({ vocabExtra: t.value }); toast('已儲存'); }; return t; })(),
        '已內建約 980 個職事常用詞（取自歷年特會綱目、信息與晨興聖言），管理者也可以加共用詞彙；這裏只要補充你自己常遇到的特別詞。只存在這台裝置。')),
    h('div.card', null, h('h2.sec.m0', null, '用字與格式'),
      h('label.tog', null, inp('wording', { type: 'checkbox' }), ' 套用職事用字規則（裏、着、祂、甚麼、召會、喫、作、彀…）'),
      h('label.tog', null, inp('autoQuotes', { type: 'checkbox' }), ' 逐字稿每一段都做好後，自動核對宣讀的書報（吻合度高的直接採用出版原文，其餘維持口述；口述原文都保留，可還原）'),
      fld('書報引文的引號', inp('quoteMark', { options: [['『』', '『』（台灣雙引號）'], ['“”', '“ ”']] })),
      fld('書名', inp('bookMark', { options: [['《》', '加《》'], ['none', '不加（官方綱目寫法）']] })),
      fld('紙張', inp('paper', { options: [['A4', 'A4'], ['Letter', 'Letter（官方綱目）']] })),
      fld('內文中文字型（Word）', inp('fontBody'), '官方綱目用華康中明體；沒有安裝時 Word 會自動替代'),
      fld('標題字型（Word）', inp('fontTitle')),
      fld('逐字稿顏色', inp('colors.transcript', { type: 'color' })), fld('經文顏色', inp('colors.verse', { type: 'color' }))),
    diagCard(),
  );
  const grid = h('div.settings-grid');
  [...el.querySelectorAll(':scope > .card')].forEach(card => grid.append(card));
  el.append(grid);
}
/** 診斷：目前版本、離線外殼版本與最近的選檔／上傳紀錄；選檔沒反應時可回報這裏的內容，或一鍵強制更新 */
function diagCard() {
  const pre = h('div.hint.diagnostic-data', { role: 'status' }, '讀取中…');
  let diagnosticText = '';
  const refresh = async () => {
    let shell = '無';
    try { shell = (await caches.keys()).filter(k => k.startsWith('shell-')).join('、') || '無'; } catch { /* 略過 */ }
    let sw = '無';
    try { const r = await navigator.serviceWorker.getRegistration(); sw = r ? (r.active ? '已啟用' : '安裝中') + (r.waiting ? '（有新版等待）' : '') : '未註冊'; } catch { /* 略過 */ }
    const lines = readTrace();
    diagnosticText = `程式版本：${VERSION}\n離線外殼：${shell}\nService Worker：${sw}\n瀏覽器：${navigator.userAgent}\n\n最近操作紀錄：\n${lines.length ? lines.join('\n') : '（尚無）'}`;
    pre.replaceChildren(h('dl', null, ...[['程式版本', VERSION], ['離線外殼', shell], ['Service Worker', sw], ['瀏覽器', navigator.userAgent]].flatMap(([label, value]) => [h('dt', null, label), h('dd', null, value)])), h('div.diag-log', null, h('b', null, '最近操作紀錄'), h('div', null, lines.length ? lines.join('\n') : '（尚無）')));
  };
  refresh();
  return h('div.card', null, h('h2.sec.m0', null, '診斷'),
    h('p.hint', null, '選檔、拖放或上傳沒反應時，先按「強制更新到最新版」；仍有問題，把下面的內容貼給管理者。'),
    pre,
    h('div.row.wrap', null,
      h('button.btn.primary', { type: 'button', onclick: () => forceUpdate('manual') }, '強制更新到最新版'),
      h('button.btn', { type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(diagnosticText); toast('已複製'); } catch { toast('無法複製，請手動選取', 'err'); } } }, '複製內容'),
      h('button.btn.danger', { type: 'button', onclick: () => { clearTrace(); refresh(); } }, '清除紀錄')));
}

/* ================= 使用說明 ================= */
async function viewHelp() {
  const el = main(); el.replaceChildren(h('p.hint.loading', { role: 'status' }, h('i.spin.sm', { 'aria-hidden': 'true' }), h('span', null, '載入中…')));
  let HELP;
  try { ({ HELP } = await import('./help-content.js')); }
  catch { el.replaceChildren(h('p.notice.warn', null, '說明載入失敗，請確認網路後重新整理。')); return; }
  if (!/^#\/help/.test(location.hash)) return;   // 載入期間已換頁
  el.replaceChildren();
  const { html, sections } = withHelpHeadingIds(HELP);
  el.append(h('h1.pagetitle', null, '使用說明'), h('div.card.prose', { html: helpTocHtml(sections) + html }));
  el.querySelectorAll('.help-toc a[data-help-id]').forEach(a => {
    a.addEventListener('click', ev => {
      ev.preventDefault();
      const target = document.getElementById(a.getAttribute('data-help-id'));
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
}

/* ================= 啟動 ================= */
setupInstall();
document.getElementById('ver').textContent = 'v' + VERSION;
let restoredFor = '';
onAuthChange(me => {
  paintNavAccount();
  // 0.30.36：從「需要先登入」的地方來的，登入完成就回到原來那一頁（例如別人分享的公開協作連結）
  if (me) { const back = takeLoginReturn(); if (back && back !== location.hash) location.hash = back; }
  // 0.38.1：頁面裏登入／綁定（Google 按鈕、LINE 已登入免跳轉）、帳號合併或剛核准後，也從後端補回「我的聚會」。
  // 以前只在開頁時補一次：換瀏覽器後在頁面裏登入，要重新整理才看得到後端的聚會。
  const key = me && me.status === 'approved' ? me.id : '';
  if (key && key !== restoredFor) {
    restoredFor = key;
    restoreOwnerMeetingsIfNeeded().then(() => { const hh = location.hash || '#/'; if (hh === '#/' || hh === '#') route(); }).catch(() => { restoredFor = ''; });
  }
});
/** 0.47.9：「確認」頁——管理者與被指定的確認者在前台確認翻譯學習的差異（同後台的翻譯學習） */
async function viewReview() {
  current = null; const el = main();
  const u = currentUser();
  if (!u) { el.replaceChildren(h('div.notice.warn', null, '請先登入。', h('a', { href: '#/settings' }, '登入 →'))); return; }
  if (!u.canReview) { el.replaceChildren(h('div.notice.warn', null, '這個頁面只給管理者與被指定的確認者。需要的話請向管理者說。')); return; }
  const { lessonsPanel } = await import('./admin-lessons.js');
  el.replaceChildren(lessonsPanel());
}
function paintNavAccount() {
  const rv = document.getElementById('navReview');
  if (rv) rv.hidden = !(currentUser() && currentUser().canReview);
  const a = document.getElementById('navAccount');
  if (!a) return;
  const u = currentUser();
  a.replaceChildren();
  if (!u) { a.textContent = '登入'; return; }
  a.append(document.createTextNode('設定'));
  if (u.status !== 'approved') a.append(h('span.nav-badge', null, u.status === 'disabled' ? '已停用' : '待核准'));
}

configureWorkSync({
  api,
  saveProject: p => projects.save(p),
  enqueueWork: p => enqueueSync({ type: 'work', projectId: p.id }),
  getUser: currentUser,
  onConflict: () => {},
  onError: e => {
    if (e && e.project && e.project.id) setCloudSyncError(e.project.id, e.message || '');
    if (errorSetsOfflineBanner(e)) { setNetBanner('offline'); return; }
    toast('綱要或逐字稿尚未同步到伺服器：' + (e && e.message || e), 'err');
  },
});
onProjectSave(p => scheduleWorkPush(p));

async function runQueuedItem(item, project) {
  if (!project) project = await projects.get(item.projectId);
  if (!project && item.type !== 'meta') throw new Error('找不到聚會');
  if (item.type === 'share') {
    const mode = (item.payload && item.payload.mode) || 'collab';
    const ok = await applyShareMode(project, { mode, fromQueue: true }); // 0.38.0：重送時一定再送一次（不看本機已改過的 collab）
    if (ok === false) throw new Error('無法套用分享方式');
    return;
  }
  if (item.type === 'meta') {
    if (!project || !project.serverId) return;
    await pushMeta(project);
    return;
  }
  if (item.type === 'filedel') {
    const meetingId = (item.payload && item.payload.meetingId) || (project && project.serverId);
    const fileId = item.entityKey || (item.payload && item.payload.fileId);
    if (!meetingId || !fileId) return;
    try {
      await api('/meetings/' + encodeURIComponent(meetingId) + '/files/' + encodeURIComponent(fileId), { method: 'DELETE' });
    } catch (e) {
      if (e && e.status === 404) return;
      throw e;
    }
    return;
  }
  if (item.type === 'audio') {
    if (!project.serverId) throw Object.assign(new Error('連線不穩，連不上後端'), { network: true });
    await runShareAudioUploads(project, {
      uploadMeetingFile, blobs, FileCtor: File, saveProject: x => projects.save(x),
      markCompressed: markAudioSynced, markOriginal: markOrigAudioSynced,
    });
    return;
  }
  if (item.type === 'photo') {
    if (!project.serverId) throw Object.assign(new Error('連線不穩，連不上後端'), { network: true });
    const ph = (project.photos || []).find(x => x.id === item.entityKey);
    const blobKey = (item.payload && item.payload.blobKey) || (ph && ph.key);
    const blob = blobKey ? await blobs.get(blobKey) : null;
    if (!blob) { if (!ph) return; throw new Error('這張照片已不在這台裝置'); }
    const name = (item.payload && item.payload.name) || (ph && ph.name) || '照片';
    const out = await uploadMeetingFile(project.serverId, new File([blob], /\./.test(name) ? name : name + '.jpg', { type: blob.type || 'image/jpeg' }), 'photo');
    if (out && ph) { markPhotoSynced(ph, out); await projects.save(project); }
    return;
  }
  if (item.type === 'work') {
    if (!project.serverId) throw Object.assign(new Error('連線不穩，連不上後端'), { network: true });
    if (shouldHoldWorkPush(project)) return { hold: true };
    try { await pullMeta(project); } catch (e) { if (!isTransientNetError(e)) throw e; }
    const action = decideWorkSync(project, project._work);
    if (action === 'conflict') {
      // 兩邊改的不是同一個地方就合起來再傳；改到同一個地方才打住，等使用者選
      if (!tryMergeRemote(project, project._work).ok) return { hold: true };
      await projects.save(project);
      if (isWorkDirty(project)) await pushProjectWork(project, { api, saveProject: x => projects.save(x), mode: 'auto' });
      return;
    }
    if (action === 'push' || (action === 'none' && project.workHoldSig === '')) {
      project.workHoldSig = '';
      await pushProjectWork(project, { api, saveProject: x => projects.save(x) });
    } else if (action === 'pull' && project._work) {
      applyWorkToProject(project, project._work);
      await projects.save(project);
    }
    return;
  }
  if (item.type === 'origup') {
    const pj = current && current.id === project.id ? current : project;
    if (!pj.audio || !pj.audio.cloud || !needsResume(pj)) return;   // 傳完、使用者取消、無法自動接續的錯誤：不動
    if (uploads.get(pj.id) && uploads.get(pj.id).phase !== 'uploading') return;   // 還在準備或小段先傳：由那條流程接手
    try {
      await startCloudUpload(pj, { ensureMeeting });
    } catch (e) {
      if (e && (e.cancelled || e.name === 'AbortError')) return;
      throw e;
    }
    return;
  }
  if (item.type === 'ai') {
    if (!project.audio) return;
    await startServerPipeline(project, {});
  }
}

configureOfflineSync({
  store: syncQueue,
  isOnline: () => typeof navigator === 'undefined' || navigator.onLine !== false,
  isNetError: e => isTransientNetError(e) || isNetworkError(e),
  getProject: id => projects.get(id),
  run: runQueuedItem,
  onChange: (items, result) => {
    const online = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (!online) { setNetBanner('offline'); if (current) refreshMountedCloudBars(current); return; }
    // 瀏覽器仍在線時，不要因佇列回傳 offline 就一直顯示「離線中」
    if (result) clearStaleOfflineBanner();
  },
});
startOfflineSyncListeners();
addEventListener('online', () => {
  const n = pendingCategoryCount(getMemoryQueue(), current && current.id) || getMemoryQueue().length;
  setNetBanner('syncing', { count: n });
  if (current) refreshMountedCloudBars(current);
});
addEventListener('offline', () => {
  setNetBanner('offline');
  if (current) refreshMountedCloudBars(current);
});
if (typeof navigator !== 'undefined' && navigator.onLine === false) setNetBanner('offline');

// 0.38.1：同一時間只跑一次（開頁與登入通知可能同時叫），免得同一場補回兩份
let restoreRunning = null;
function restoreOwnerMeetingsIfNeeded() {
  if (!restoreRunning) restoreRunning = restoreOwnerMeetingsOnce().finally(() => { restoreRunning = null; });
  return restoreRunning;
}
async function restoreOwnerMeetingsOnce() {
  const u = currentUser();
  if (!u || u.status !== 'approved') return;
  const data = await api('/meetings');
  const remote = (data && data.meetings) || [];
  const r = await restoreMissingOwnerMeetings({
    local: await projects.list(),
    remote,
    createProject: d => projects.create(d),
    saveProject: p => projects.save(p),
  });
  if (r.added) toast(`已從後端補回 ${r.added} 場聚會。備份在後端的綱要與逐字稿會自動載回來（0.30.25 以前建立、還沒備份過的私密聚會，文字只在原來那台裝置上）。`);  return r.added || 0;
}
(async () => {
  // 0.40.1：開頁不再等網路。以前依序等 LINE 登入 → /me → /meetings 才畫第一個畫面（後端資料庫在美東，台灣每個請求要好幾趟跨洋，
  // 轉圈圈要好幾秒）。現在：有上次的登入資料就先用它畫（「我的聚會」本來就存在這台裝置），/me 與補回聚會在背景同時跑，有變才重畫。
  const homeNow = () => { const hh = location.hash || '#/'; return hh === '#/' || hh === '#' || hh === ''; };
  const sig = u => u ? [u.id, u.status, u.role].join('|') : '';
  // 深層連結（#/p/…、#/tools…）畫面前要先有 OpenCC：一開頁就開始下載，和其他啟動工作同時進行（首頁照舊畫完才載）
  { const seg = (location.hash || '#/').split('/')[1] || ''; if (seg && !['pages', 'read', 'settings', 'help'].includes(seg)) loadOpenCC(); }
  const kind = lineResumeKind();
  let lineBack = null;
  const afterLine = lb => { if (lb) setTimeout(() => promptLineFriend(), 1500); };
  if (kind === 'pending') {
    try { lineBack = await resumeLineLogin(); } catch (e) { toast('LINE 登入失敗：' + e.message, 'err'); }
    afterLine(lineBack);
  } else if (kind === 'auto') {
    // 在 LINE 裏打開、還沒登入：載 LIFF 程式與自動登入在背景做，畫面先出來
    resumeLineLogin().then(lb => { afterLine(lb); if (lb && homeNow()) route(); }).catch(e => toast('LINE 登入失敗：' + e.message, 'err'));
  }
  const meFail = e => { if (errorSetsOfflineBanner(e)) setNetBanner('offline');
    else toast((isNetworkError(e) || isTransientNetError(e) ? '暫時連不上伺服器：' : '連不上伺服器：') + (e.message || e), 'err'); };
  const cached = session.get() ? cachedUser() : null;
  let bg = null;
  if (cached) {
    const before = sig(cached);
    if (cached.status === 'approved') restoredFor = cached.id;   // 下面自己補回，登入通知那邊不要再補一次
    const mine = loadMe().catch(meFail).then(() => { paintNavAccount(); const now = sig(currentUser()); if (now !== before && homeNow()) route(); });
    const rest = cached.status === 'approved'
      ? restoreOwnerMeetingsIfNeeded().then(n => { if (n && homeNow()) route(); }).catch(() => { /* 離線或未核准就略過 */ })
      : Promise.resolve();
    bg = Promise.all([mine, rest]);
  } else {
    try { await loadMe(); } catch (e) { meFail(e); }
    paintNavAccount();
    try { await restoreOwnerMeetingsIfNeeded(); } catch { /* 離線或未核准就略過 */ }
  }
  paintNavAccount();
  // 邊錄邊傳：上次沒傳完的小段接著傳；失敗時交回整檔流程（整個原檔已在雲端就直接開始辨識）
  setLiveHost({ getProject: pid => (current && current.id === pid ? current : null), trace, onFailed: async pj => { if (cloudReady(pj)) await autoTranscribe(pj); } });
  bootLive();
  // 第一個畫面畫完才在背景載 OpenCC（約 500KB，以前擋在開頁最前面）；要用到它的畫面與動作各自會等它載好
  try { await route(); } finally { loadOpenCC(); }
  if (bg) await bg;
})();
setupUpdateBanner();
// 簡繁轉換庫沒載到（第一次用就離線）卻要轉換：不要悄悄放行，講一聲（一次）
addEventListener('rt:opencc-missing', () => toast('簡繁轉換元件沒有載到（可能離線），這次的文字沒有轉成繁體。連上網路後重做這一步即可。', 'err'));
// 沒接住的錯誤：留紀錄並提示，避免按了沒反應卻不知道為什麼
{
  let lastErr = 0;
  const report = (msg, benign) => {
    if (!msg || benign) return;
    trace('未處理的錯誤：' + msg);
    if (Date.now() - lastErr < 4000) return;
    lastErr = Date.now();
    toast('發生錯誤：' + String(msg).slice(0, 80) + '。若按了沒反應，請到「設定」最下方查看操作紀錄。', 'err');
  };
  addEventListener('unhandledrejection', ev => { const r = ev.reason || {}; report(r.message || String(r), r.name === 'AbortError' || r.cancelled || r.stopped || /ResizeObserver/.test(r.message || '')); });
  addEventListener('error', ev => report(ev.message, /ResizeObserver|Script error/.test(ev.message || '')));
}
installDocumentDropGuard();
