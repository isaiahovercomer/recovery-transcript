// 0.51.0：按需載入的功能模組（project）
import { main, loginButtons, accountNotice, route, current, stepCtx, moreMenu, save, syncPickLock, activeEditor, set_activeEditor, set_current } from './app.js';
import { currentUser, api } from './auth.js';
import { h, toast, withBusy, confirmBox, modal, promptBox, isBtnBusy } from './ui.js';
import { pullMeta, hydrateLinkedProject, projectCloudBar, accessMenuItem, ensureOwnLink, maybePromptCloudSync, projectCollabCard, uploadMeetingFile, pushMeta, deleteBackend } from './collab.js';
import { canSyncWork, isBlankNeverSynced, applyWorkToProject, ensureTextOnlyAudio, syncWorkOnOpen, pushProjectWork, scheduleWorkPush } from './collab-work.js';
import { projects, blobs } from './store.js';
import { repairTranslationRepeats, repairTranslationWording, mergeSourceText, hasTranslation, resolvedMergeSource, translationDirLabel, setMergeSource, mergeSourceLabel } from './merge-source.js';
import { photoBlocks, removePhoto, movePhoto, addPhoto } from './photos.js';
import { stepsOf, stepUnlocked, stepDone } from './steps.js';
import { trace } from './trace.js';
import { shareBar } from './share-bar.js';
import { blocksToMarkup, applyEditedMarkup } from './doc-edit.js';
import { friendlyErrorMessage, isNetworkError } from './friendly-error.js';
import { stageDoneCount, hasStageText } from './stages-core.js';
import { quoteEntryView } from './flow-ui.js';
import { quoteAutoLine } from './quote-auto.js';
import { icon } from './icons.js';
import { FILE_X, photoUploadLabel } from './file-card.js';
import { markPhotoSynced } from './cloud-sync.js';
import { enqueueSync } from './offline-sync.js';
import { isTransientNetError } from './net-resume.js';
import { bindDropZone } from './drop-zone.js';
import { dropLive } from './live-seg.js';
import { fullText } from './audio.js';
import { hasSavedMerge } from './merge-persist.js';
import { loadFeature, featureLoadError } from './feature-loader.js';
async function tabAudio(...args) {
  const hash = location.hash;
  let m;
  try { m = await loadFeature('audio'); }
  catch (e) { featureLoadError(e); return; }
  return m.tabAudio(...args);
}
async function tabOutline(...args) {
  const hash = location.hash;
  let m;
  try { m = await loadFeature('outline'); }
  catch (e) { featureLoadError(e); return; }
  return m.tabOutline(...args);
}
async function tabMerge(...args) {
  const hash = location.hash;
  let m;
  try { m = await loadFeature('merge'); }
  catch (e) { featureLoadError(e); return; }
  return m.tabMerge(...args);
}
async function tabAnalyze(...args) {
  const hash = location.hash;
  let m;
  try { m = await loadFeature('analysis'); }
  catch (e) { featureLoadError(e); return; }
  return m.tabAnalyze(...args);
}
async function tabMinutes(...args) {
  const hash = location.hash;
  let m;
  try { m = await loadFeature('minutes'); }
  catch (e) { featureLoadError(e); return; }
  return m.tabMinutes(...args);
}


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
    if (slot) slot.replaceChildren(shareBar(p, { publish: canPub ? () => (sharePublisher ? sharePublisher() : toast('這一步還沒有內容可以發佈', 'err')) : null, openSettings: jumpToCollabSettings, access: accessMenuItem(p), ensureOwn: b => ensureOwnLink(p, b) }));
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
    if (on) set_activeEditor(api);
    else if (activeEditor === api) set_activeEditor(null);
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
  if (current && current.id === p.id) set_current(null);
  if (viewing) location.hash = '#/';
  else { toast('已刪除「' + p.name + '」'); route(); }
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

const sw = (c, t) => h('span.sw', null, h('i', { style: { background: c } }), t);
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
export function set_sharePublisher(value) { return (sharePublisher = value); }
export { autoQuoteBusy, autoQuoteFailAt, cloudRunLabel, collabSection, deleteProject, detectTransDir, docEditor, helpBox, mergeSrcPicker, mergeText, needStep, noOutlineCard, photoSection, pubStatusLabel, quoteEntryRow, refreshStageCounts, refreshStepbar, sharePublisher, stepCard, sw, viewMissingProject, viewProject, withPhotos };
