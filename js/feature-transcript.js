// 0.51.0：第 2 步逐字稿，切換到這一步才載入。
import { stepCard, needStep, helpBox, set_sharePublisher, withPhotos, refreshStepbar, cloudRunLabel, quoteEntryRow, refreshStageCounts, autoQuoteBusy, autoQuoteFailAt } from './feature-project.js';
import { fmtTime, diffHtml } from './text.js';
import { h, toast, confirmBox, isBusy, modal, withBusy, progress, busyOn, busyStart, busyEnd, textFieldTools, fmtElapsed, autosizeTextarea, liveStatus } from './ui.js';
import { blobs, projects, settings } from './store.js';
import { deleteWebRecording } from './rec-file.js';
import { api, currentUser, session } from './auth.js';
import { route, stepCtx, current, save, canRun, ensureDiffLib } from './app.js';
import { errText, STAGES, fullText, adoptSharedOriginal, pendingRaw, cloudSourceOf, canServerPipeline, completeness, backupRawEngine, clearRawChunk, getRawJob, retryRawJob, startServerPipeline, startOrigPipeline, pullServerPipeline, stopServerPipeline, submitAllRaw, stageNote, latestText, STAGE_FN, applyCorrections, quoteBookName, quoteEngine, rebuildQuoteStage, revertBadQuoteChunks, findQuote } from './audio.js';
import { liveText, onLiveChange } from './live-seg.js';
import { publishBlocks } from './publish.js';
import { parseTranscript } from './doc.js';
import { exportBasename } from './filenames.js';
import { exportBar } from './export-lazy.js';
import { trace } from './trace.js';
import { stageDoneCount, hasStageText } from './stages-core.js';
import { xferIsActive, xferClear, xferHint, createResumeCtl, createXfer, withNetResume, xferMarkDone, cancelledError, waitForNetwork } from './net-resume.js';
import { stoppedByGeminiQuota, geminiQuotaHelp } from './model-fallback.js';
import { processBox } from './process-box.js';
import { canRestart, hasPrevTranscript, clearTranscript, restoreTranscript } from './transcript-restart.js';
import { cloudReady } from './orig-upload.js';
import { icon } from './icons.js';
import { jobText } from './jobs.js';
import { enqueueSync, aiWaitText } from './offline-sync.js';
import { etaText, pipelineEtaSec } from './eta-progress.js';
import { lineNotifyText, quoteEntryLabel } from './flow-ui.js';
import { getOriginalFile } from './orig-upload-net.js';
import { markTranslationStale } from './merge-source.js';
import { bindAutosave } from './autosave.js';
import { speakerEditor } from './speaker-ui.js';
import { searchAllQuotes, searchQuoteSites, bulkDefaultChoice, applyCandidate, sourceLine, slimCandidates } from './quote-sites.js';
import { restoreAllAuto, needsAutoQuote, quoteAutoLine } from './quote-auto.js';
import { autoCheckAll } from './quote-auto-run.js';
import { runningPipes, cloudCard, cooldownLine, cloudStatusLine, cloudStatusPct } from './feature-audio.js';

export function renderTranscript(__tr) {
  const { p, body, stagesBox, viewer, ALL, STAGE_W, STAGE_ZH } = __tr;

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
    set_sharePublisher(() => publishBlocks(withPhotos(parseTranscript(fullText(p))), exportBasename(p, 'transcript')));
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
        count('raw') ? transcriptExport() : null,
        restartRow()));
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
      count('raw') ? transcriptExport() : null,
      restartRow()));
    switchViewer();
    maybeAutoQuotes(allDone, onServer);
  }
  function prevStage(id) { return { clean: 'raw', correct: 'clean', para: 'correct' }[id]; }

  /** 0.53.0：清除逐字稿重新辨識／換回上一份（次要動作，放在卡片最下面） */
  function restartRow() {
    if (runningPipes.has(p.id)) return null;
    const again = canRestart(p), prev = hasPrevTranscript(p);
    if (!again && !prev) return null;
    const when = prev ? new Date(p.prevTranscript.at) : null;
    return h('div.restart-row', { 'data-restart': '' },
      again ? h('button.btn.sm.quiet', { type: 'button', onclick: ev => restartAll(ev.currentTarget) }, icon('refresh'), '清除逐字稿，重新辨識') : null,
      prev ? h('button.btn.sm.quiet', { type: 'button', onclick: async () => {
        if (hasStageTextAny() && !await confirmBox('換回上一份逐字稿？', '目前這一份會留着，之後還可以再換過來。', '換回')) return;
        restoreTranscript(p); await save(); renderStages(); toast('已換回上一份逐字稿');
      } }, `換回上一份（${when.getMonth() + 1}/${when.getDate()} ${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}）`) : null);
  }
  const hasStageTextAny = () => Object.values(p.stages || {}).some(a => (a || []).some(hasStageText));
  let restarting = false;
  async function restartAll(btn) {
    if (restarting || !canRestart(p) || runningPipes.has(p.id)) return;
    const cloud = !!cloudSourceOf(p);
    if (cloud && typeof navigator !== 'undefined' && navigator.onLine === false) { toast('現在沒有網路，連上網路後再按。', 'err'); return; }
    restarting = true;
    try {
      const tr = p.translation && (p.translation.chunks || []).some(x => String(x || '').trim());
      const body = h('div', null,
        h('p', null, '會清掉目前的逐字稿，連同你手動改過的字、書報核對' + (p.analysis ? '、重點標註' : '') + '，再從錄音重新做一次。'),
        h('p', null, '錄音、綱要不動。' + (tr || p.merge && p.merge.result ? '譯文與合併結果先留着，但對的是舊稿，新稿做好後要再翻譯、再對齊。' : '')),
        h('p', null, '目前這一份會留在這台裝置，不滿意可以按「換回上一份」。'),
        h('p.hint', null, `整段錄音（${fmtTime(p.audio.duration || 0)}）會重新計費一次。`),
        processBox());
      if (!await confirmBox('清除逐字稿，重新辨識？', body, '清除並重新辨識')) return;
      if (!await canRun()) return;
      if (!canRestart(p)) { renderStages(); return; }   // 確認框開着的時候，另一邊已經開始處理了
      const before = p.prevTranscript;
      clearTranscript(p);
      if (!cloud) { await save(); renderStages(); await startAll(); return; }
      // 雲端錄音：後端接下工作才存檔；沒接成就原樣放回，什麼都不會少
      try {
        await withBusy(btn, '正在交給後端…', () => startOrigPipeline(p), { rethrow: true });
        trace('清除逐字稿，重新辨識（雲端原檔）');
        toast('已開始重新辨識：可以離開這頁，做完會用 LINE 通知你');
      } catch (e) {
        console.error(e); trace('重新辨識沒有開始：' + errText(e));
        restoreTranscript(p); if (before) p.prevTranscript = before; else delete p.prevTranscript;
        await save();
        toast('沒有開始重新辨識，原來的逐字稿還在：' + errText(e), 'err');
      }
      if (stagesBox.isConnected) renderStages();
      if (p.pipeline) poll();
    } finally { restarting = false; }
  }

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
    clearTimeout(__tr.pollT);
    if (!stagesBox.isConnected || !p.pipeline) return;
    try {
      const v = await pullServerPipeline(p);
      if (v) v._rx = Date.now();
      __tr.lastView = v;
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
    if (p.pipeline) __tr.pollT = setTimeout(poll, document.visibilityState === 'visible' ? 6000 : 30000);
  }
  function serverBox() {
    if (cloudSourceOf(p)) return cloudPipeBox();
    const v = __tr.lastView && __tr.lastView.chunks ? __tr.lastView : null;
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
    const v = __tr.lastView && __tr.lastView.chunks ? __tr.lastView : null;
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
      if (__tr.viewerDraft) {
        const prev = __tr.viewerDraft;
        __tr.viewerDraft = null;
        try { await prev.flush(); } catch { /* 失敗已提示，仍切換畫面以免卡住 */ }
        prev.detach();
      }
      if (mutate) mutate();
      if (__tr.vDiff) await ensureDiffLib();
      paintViewer();
    };
    __tr.viewerSwitch = __tr.viewerSwitch.then(run, run);
    return __tr.viewerSwitch;
  }
  function paintViewer() {
    viewer.replaceChildren();
    const n = p.audio.chunks.length;
    const avail = [...STAGES.filter(st => st.id !== 'quote' || (p.stages.quote || []).some(x => x != null)).filter(st => (p.stages[st.id] || []).some(x => x != null)).map(st => [st.id, st.name])];
    if (!avail.length) return;
    if (!__tr.vStage || !avail.find(a => a[0] === __tr.vStage)) __tr.vStage = avail[avail.length - 1][0];
    const stageSel = h('select.inp.sm', { 'aria-label': '看哪一步的文字', onchange: () => switchViewer(() => { __tr.vStage = stageSel.value; }) }, avail.map(([id, nm]) => h('option', { value: id, selected: id === __tr.vStage }, nm)));
    const chunkSel = h('select.inp.sm.chunk-sel', { 'aria-label': '第幾段', onchange: () => switchViewer(() => { __tr.vChunk = +chunkSel.value; }) },
      p.audio.chunks.map(c => h('option', { value: c.i, selected: c.i === __tr.vChunk }, p.audio.textOnly ? `第 ${c.i + 1} 段` : `第 ${c.i + 1} 段（${fmtTime(c.start)}–${fmtTime(c.start + c.dur)}）`)));
    const diffT = h('input', { type: 'checkbox', checked: __tr.vDiff, onchange: () => switchViewer(() => { __tr.vDiff = diffT.checked; }) });
    const stage = __tr.vStage;
    const chunkIndex = __tr.vChunk;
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
    const ta = h('textarea.editor.tall', { 'aria-label': '這一段的逐字稿', value: text, spellcheck: false });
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
    __tr.viewerDraft = taDraft = bindAutosave(ta, {
      write: v => { p.stages[stage] = p.stages[stage] || []; p.stages[stage][chunkIndex] = v; markTranslationStale(p); },
      save, delay: 700,
      onSaved: () => { clearTa && clearTa.sync(); refreshStepbar(p, 'transcript'); refreshStageCounts(p); },
    });
    ta.addEventListener('input', () => clearTa && clearTa.sync());
    const flag = p.flags && p.flags[__tr.vStage + __tr.vChunk];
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
        h('div.row.wrap.viewer-tools', null, stageSel, prevText ? h('label.tog', null, diffT, ' 顯示和上一步的差異') : null, copyAll, __tr.vDiff && prevText ? null : clearTa)),
      p.sample || p.audio.mode === 'text' ? h('p.hint', null, p.audio.textOnly ? '這台裝置沒有這場的錄音，所以不能播放。' : p.audio.mode === 'text' ? '這份逐字稿來自網址，沒有錄音可播放。' : '（範例沒有聲音；自己的聚會在這裏可以邊聽錄音邊校對）') : player,
      flag ? h('div.notice.warn', null, flag) : null,
      __tr.vDiff && prevText ? h('div.diff', { html: diffHtml(prevText, text) }) : ta,
      __tr.vStage === 'correct' ? correctionsList() : null,
      p.type === 'meeting' ? speakersEditor() : null);
    viewer.append(...[card, boostHolder(), transCard()].filter(Boolean));
  }
  // 0.54.0：第二份錄音補強；用到才載入，一頁只建一次（比對進度、已選的檔案不會因重畫而不見）
  let boostEl = null;
  function boostHolder() {
    if (boostEl) { if (boostEl._draw) boostEl._draw(); return boostEl; }
    if (p.sample || !p.audio || p.audio.mode === 'text') return null;
    boostEl = h('div.boost-pending');
    import('./boost-ui.js').then(({ createBoostCard }) => {
      const el = createBoostCard({ p, save,
        flush: async () => { if (__tr.viewerDraft) await __tr.viewerDraft.flush(); },
        onText: async () => { refreshStageCounts(p); await switchViewer(); },
        onTranslation: () => { if (transCardEl && transCardEl._redraw) transCardEl._redraw(); } });
      const old = boostEl; boostEl = el; if (old.parentNode) old.replaceWith(el);
    }).catch(e => { console.error(e); boostEl = null; });
    return boostEl;
  }
  // 0.50.0（Bug C）：翻譯卡片一頁只建一次。以前每次重畫檢視區（自動核對書報、輪詢逐字稿進度…）都重建一張新的：
  // 新卡片是摺起來的、還把正在跑的後端翻譯連結拿掉，舊卡片的進度迴圈看到自己不在畫面上就默默結束——看起來就是「按了開始翻譯，跑一下就自己關掉，沒有任何訊息」
  let transCardEl = null;
  function transCard() {
    if (!transCardEl) {
      const holder = h('div.trans-card-pending', { role: 'status' }, '正在載入翻譯功能…');
      transCardEl = holder;
      import('./feature-translation.js').then(({ createTranslateCard }) => {
        const card = createTranslateCard({ p, waitUntilForeground });
        transCardEl = card;
        if (holder.parentNode) holder.replaceWith(card);
      }).catch(() => {
        holder.replaceChildren(h('button.btn.sm', { type: 'button', onclick: () => {
          const parent = holder.parentNode; transCardEl = null;
          const next = transCard(); if (parent) parent.replaceChild(next, holder);
        } }, '翻譯功能載入失敗，按這裏重試'));
      });
    } else if (transCardEl._sync) transCardEl._sync();
    return transCardEl;
  }

  function correctionsList() {
    const c = p.corrections && p.corrections[__tr.vChunk];
    if (!c || !Array.isArray(c.edits) || !c.edits.length) return h('p.hint', null, '這一段沒有校正建議。');
    return h('details.corr', { open: true }, h('summary', null, `校正建議 ${c.edits.length} 條（取消勾選＝不採用）`),
      h('ul', null, c.edits.map(e => h('li' + (e.type === 'verse' ? '.verse' : ''), null,
        h('label', null, h('input', { type: 'checkbox', checked: e.on, onchange: async ev => { e.on = ev.target.checked; applyCorrections(p, __tr.vChunk); await save(); switchViewer(); } }),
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
  

}
