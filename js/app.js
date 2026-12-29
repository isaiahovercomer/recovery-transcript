// 主恢復文字服事工作臺 — 啟動核心（首頁與路由）
import { bindProject } from './publish-context.js';
import { homeFold, revokeCollabUrls, publicSectionSignedOut } from './collab-home.js';
import { fmtTime } from './time-format.js';
import { MATERIAL_MAX_CHARS } from './material-logic.js';
import { runtime } from './runtime-state.js';
import { ensureTextOnlyAudio } from './text-only-audio.js';
import { setAutosaveErrorHandler, flushAllDrafts, detachAllDrafts } from './autosave.js';
import { toast, modal, h, confirmBox, todayLocal, progress, busyStart, busyEnd, popMenu, errorSetsOfflineBanner, setNetBanner } from './ui.js';
import { projects, blobs, DELETED_KEY, isDeletedId, settings, onProjectSave, syncQueue } from './store.js';
import { currentUser, api, session, loadMe, lineFriendship, googleButton, lineLogin, onAuthChange, lineResumeKind, resumeLineLogin, cachedUser } from './auth.js';
import { resumeStep, stepsOf, stepDone } from './steps.js';
import { hasSharedFlag, takeSharedFiles } from './share-target.js';
import { onlyMedia, nextFileInputId, pickerAccept, isAndroid, AUDIO_FILE_ACCEPT } from './media-accept.js';
import { trace } from './trace.js';
import { rememberLoginReturn, takeLoginReturn } from './login-return.js';
import { icon } from './icons.js';
import { bindDropZone, installDocumentDropGuard } from './drop-zone.js';
import { installButton, setupInstall } from './install.js';
import { estimateStorage, storageUsageText } from './storage-space.js';
import { createUploadSessions } from './upload-session.js';
import { VERSION } from './version.js';
import { isTransientNetError } from './net-resume.js';
import { isNetworkError } from './friendly-error.js';
import { setupUpdateBanner } from './update-banner.js';
import { loadFeature, featureLoadError } from './feature-loader.js';
async function viewSettings(...args) {
  const hash = location.hash;
  let m;
  try { m = await loadFeature('settings'); }
  catch (e) { featureLoadError(e); return; }
  if (location.hash !== hash) return;
  return m.viewSettings(...args);
}
async function viewHelp(...args) {
  const hash = location.hash;
  let m;
  try { m = await loadFeature('help'); }
  catch (e) { featureLoadError(e); return; }
  if (location.hash !== hash) return;
  return m.viewHelp(...args);
}
async function viewReview(...args) {
  const hash = location.hash;
  let m;
  try { m = await loadFeature('review'); }
  catch (e) { featureLoadError(e); return; }
  if (location.hash !== hash) return;
  return m.viewReview(...args);
}
async function viewToolsHub(...args) {
  const hash = location.hash;
  let m;
  try { m = await loadFeature('tools'); }
  catch (e) { featureLoadError(e); return; }
  if (location.hash !== hash) return;
  return m.viewToolsHub(...args);
}
async function viewMissingProject(...args) {
  const hash = location.hash;
  let m;
  try { m = await loadFeature('project'); }
  catch (e) { featureLoadError(e); return; }
  if (location.hash !== hash) return;
  return m.viewMissingProject(...args);
}
async function viewProject(...args) {
  const hash = location.hash;
  let m;
  try { m = await loadFeature('project'); }
  catch (e) { featureLoadError(e); return; }
  if (location.hash !== hash) return;
  return m.viewProject(...args);
}
async function recordInto(...args) {
  const hash = location.hash;
  let m;
  try { m = await loadFeature('audio'); }
  catch (e) { featureLoadError(e); return; }
  return m.recordInto(...args);
}
async function finishRecording(...args) {
  const hash = location.hash;
  let m;
  try { m = await loadFeature('audio'); }
  catch (e) { featureLoadError(e); return; }
  return m.finishRecording(...args);
}
async function deleteProject(...args) {
  const hash = location.hash;
  let m;
  try { m = await loadFeature('project'); }
  catch (e) { featureLoadError(e); return; }
  return m.deleteProject(...args);
}
async function resumeCurrentCloud(...args) {
  const hash = location.hash;
  let m;
  try { m = await loadFeature('audio'); }
  catch (e) { featureLoadError(e); return; }
  return m.resumeCurrentCloud(...args);
}
async function runQueuedItem(...args) {
  const hash = location.hash;
  let m;
  try { m = await loadFeature('background'); }
  catch (e) { throw e; }
  return m.runQueuedItem(...args);
}
async function autoTranscribe(...args) {
  const hash = location.hash;
  let m;
  try { m = await loadFeature('audio'); }
  catch (e) { featureLoadError(e); return; }
  return m.autoTranscribe(...args);
}

/** PDF 幾頁以上改成分頁辨識（每頁一個背景工作，同時進行，完成一頁存一頁） */
const PAGE_SPLIT = 3;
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
  const { UNSAVED_EDIT_TITLE, UNSAVED_EDIT_BODY } = await import('./doc-edit.js');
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
    // 0.51.0：開任何畫面都不預載 OpenCC；實際要簡轉繁時才下載字典。
    if (a === 'pages' || (a === 'read' && b)) {
      const m = await import('./public.js');
      if ((location.hash || '#/') !== intended) return;
      return a === 'pages' ? await m.viewPublicList(main()) : await m.viewPublicRead(main(), decodeURIComponent(b));
    }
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
  let homeTpl = null, homeTplModule = null;
  const tplHint = h('small.hint.tpl-hint', null, '通用格式：照會議實際順序分 壹、一、1.、a. 各層，附待辦事項總表、重要日程、下次會議、數字摘要。');
  const tplPicker = h('span.tpl-picker-slot');
  const tplField = h('label.fld.tpl-field', { hidden: true }, h('span', null, '會議記錄範本'), tplPicker, tplHint);
  let tplLoading = false;
  const loadTemplates = () => {
    if (tplLoading) return;
    tplLoading = true;
    import('./template-ui.js').then(m => {
      homeTplModule = m;
      tplPicker.replaceWith(m.templatePicker({ onChange: t => { homeTpl = t; tplHint.textContent = m.templateHint(t); } }));
    }).catch(() => { tplLoading = false; toast('會議範本載入失敗，請確認網路後再選一次。', 'err'); });
  };
  // 0.41.5：「類型」是整張表單最先要選的事（信息 or 交通會議，後面的選項都跟著變）：放在最上面，做成兩個大選項；原本的下拉選單留著（藏起來）給其他程式讀值
  const TYPE_OPTS = [['message', '聚會信息', '一位講者'], ['meeting', '交通會議', '多人發言']];
  const typeSeg = h('div.type-seg', { role: 'radiogroup', 'aria-label': '聚會類型' }, TYPE_OPTS.map(([v, t, s]) =>
    h('button.type-opt', { type: 'button', role: 'radio', 'data-type': v, onclick: () => { type.value = v; type.dispatchEvent(new Event('change')); } }, h('b', null, t), h('small', null, s))));
  const syncType = () => {
    tplField.hidden = type.value !== 'meeting';
    if (type.value === 'meeting') loadTemplates();
    for (const b of typeSeg.children) { const on = b.dataset.type === type.value; b.setAttribute('aria-checked', String(on)); b.classList.toggle('on', on); }
  };
  type.addEventListener('change', syncType);
  syncType();
  const withTpl = p => (p.type === 'meeting' && homeTpl && homeTplModule ? homeTplModule.applyTemplate(p, homeTpl) : p);
  const homeFileId = nextFileInputId('home-audio');
  const file = h('input.file-inv', { type: 'file', accept: pickerAccept(), multiple: true, id: homeFileId, onchange: () => {
    const { ok, skipped } = onlyMedia(file.files);
    const f = ok[0];
    file.value = '';
    if (!f && skipped.length) { toast(`「${skipped[0].name}」不是錄音或影片檔，沒有處理。`, 'err'); return; }
    if (ok.length > 1) { trace(`首頁選檔：${ok.length} 支同場錄音`); startMany(ok, skipped); return; }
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
  // 0.56.0：一次選好幾個檔＝同一場會議的多支錄音：只建立一場聚會，到第 1 步對齊、合併、試聽，按了才轉逐字稿
  async function startMany(files, skipped = []) {
    if (skipped.length) toast(`「${skipped[0].name}」不是錄音或影片檔，沒有加入。`, 'err');
    if (!await requireApprovedUser()) return;
    const p = withTpl(await projects.create({ name: name.value.trim() || files[0].name.replace(/\.[^.]+$/, ''), date: date.value, type: type.value }));
    p.multi = (await import('./multi-audio.js')).newMulti();
    await projects.save(p);
    window.__pendingMulti = { pid: p.id, files };
    homeStartOpen = false;
    location.hash = `#/p/${p.id}/audio`;
  }
  // 直接在網頁錄音：先建立聚會，錄完再處理；誰可以看見請到第 1 步或最後匯出時再設定
  async function startRec() {
    if (runtime.recorder && runtime.recorder.recording()) { toast('已經在錄音中，按畫面下方的「結束並處理」'); return; }
    if (!await requireApprovedUser()) return;
    const hm = new Date().toTimeString().slice(0, 5);
    const p = withTpl(await projects.create({ name: name.value.trim() || `錄音 ${date.value} ${hm}`, date: date.value, type: type.value }));
    await projects.save(p);
    if (await recordInto(p)) { homeStartOpen = false; location.hash = `#/p/${p.id}/audio`; }
    else {
      if (p.serverId && p.serverMine !== false) { try { const { deleteBackend } = await import('./collab.js'); await deleteBackend(p.serverId); } catch { /* 錄音沒開始，後端聚會一併清掉；失敗時管理者仍可刪 */ } }
      await projects.remove(p.id);
    }
  }
  let startCard = null;
  const openStart = homeStartOpen;
  const left = homeUnfinished();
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
        h('button.btn.primary', { type: 'button', onclick: async e => { e.target.disabled = true; try { const [live, rec] = await Promise.all([import('./live-seg.js'), import('./recorder.js')]); await live.dropLive(left.pid, '上次的錄音沒有正常結束'); await finishRecording(await rec.assemble(left, t => toast(t)), left); } catch (err) { toast('整理失敗：' + err.message, 'err'); e.target.disabled = false; } } }, '整理這段錄音'),
        h('button.btn', { type: 'button', onclick: async () => { if (await confirmBox('捨棄錄音？', '這段錄音會從這台裝置刪除，無法復原。', '捨棄')) { const [live, rec] = await Promise.all([import('./live-seg.js'), import('./recorder.js')]); await live.dropLive(left.pid); await rec.discardRecording(left); route(); } } }, '捨棄'))) : null,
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
        (navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder) ? h('button.btn.big.recbtn', { type: 'button', onclick: startRec }, icon('microphone'), '直接錄音') : null),
      h('p.hint', null, '可一次選多個檔案，合併同一場會議的錄音。'),
      isAndroid() ? h('p.hint.android-pick', null, '手機選錄音檔：跳出的視窗按最右邊的「更多」，再選「檔案」或「下載」。如果「更多」裏沒有檔案，請先把本網站「安裝到手機主畫面」，之後在錄音程式或檔案管理員裏長按錄音檔，按「分享」→「主恢復文字」，就會送到這裏。') : null,
      (() => {
        const box = h('div.other-ways-body');
        const details = h('details.other-ways', null, h('summary', null, '更多選項'), box,
          h('div.row.wrap', null, h('button.btn', { type: 'button', onclick: () => start(null) }, '先建立空的聚會')));
        let loading = false;
        details.addEventListener('toggle', async () => {
          if (!details.open || loading) return;
          loading = true;
          box.replaceChildren(h('p.hint', { role: 'status' }, '正在載入其他整理方式…'));
          try {
            const [flow, proc, source, material] = await Promise.all([
              import('./flow-ui.js'), import('./process-box.js'), import('./source.js'), import('./material-intake.js')]);
            const { processBox } = proc, { urlField } = source, { materialBox } = material;
            box.replaceChildren(
        homeAudioQualityHint(flow),
        processBox(),
        urlField({ placeholder: 'YouTube、PDF、文字檔或網頁網址', onSubmit: async url => {
          if (!await requireApprovedUser()) return;
          const box = h('div');
          el.querySelector('.startcard').append(box);
          const pr = progress(box);
          await busyStart();
          try {
            const { importUrlInto } = await import('./source.js');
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
          } }));
          } catch {
            loading = false;
            box.replaceChildren(h('p.notice.warn', { role: 'alert' }, '載入失敗，請收起後再打開一次。'));
          }
        });
        return details;
      })());
    bindDropZone(startCard, { accept: AUDIO_ACCEPT, onFiles: (fs, ev, sk) => {
      if (fs && fs.length > 1) { startMany([...fs], sk || []); return; }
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
function homeAudioQualityHint({ readAudioQuality, writeAudioQuality, audioQualitySwitchLabel, audioQualityHint }) {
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

/* ---------- 原檔直傳：進度卡、續傳 ---------- */
// 0.50.0：一場聚會一個「上傳工作」——一選好檔案（還沒送出任何請求）就出現在畫面下方的浮動進度條，裏面有「取消上傳」；
// 同一場聚會同時只會有一個上傳在準備或進行（重複點選不會開出第二個）
const uploads = createUploadSessions();
/** 第 2 步放行要用到的即時狀態（只有畫面端知道） */
function stepCtx(p) {
  if (!p) return {};
  const live = runtime.live, orig = runtime.orig;
  return { picking: uploads.active(p.id), uploading: !!(orig && orig.isUploading(p.id)), liveBusy: !!(live && live.liveBusy(p.id)), liveChunks: !!(live && (live.liveChunksOf(p.id, 'rec') || live.liveChunksOf(p.id, 'file'))) };
}
/** 選檔／拖放的入口在上傳期間鎖住（換檔要先按「取消上傳」） */
function syncPickLock(pid) {
  const on = !!(pid && uploads.active(pid));
  document.body.classList.toggle('upload-locked', on);
  document.querySelectorAll('[data-pick="step-audio"] input[type=file], input[data-upload-pick]').forEach(x => { x.disabled = on; });
}
if (typeof document !== 'undefined') {
  const resume = () => { if (current && current.audio && current.audio.cloud) loadFeature('audio').then(m => m.resumeCurrentCloud()).catch(featureLoadError); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') resume(); });
  addEventListener('online', resume);
  addEventListener('pageshow', resume);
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

/* ================= 按需背景同步 ================= */
let syncPromise = null, firstScreenDone = false, pendingBackground = null;
export function ensureSync() {
  if (runtime.sync) return Promise.resolve(runtime.sync);
  if (!syncPromise) {
    syncPromise = import('./feature-sync.js').then(m => m).catch(e => { syncPromise = null; throw e; });
  }
  return syncPromise;
}
const syncWarn = e => console.warn('[sync] 背景同步載入失敗', e);
function flushWorkPushes() { return runtime.sync ? runtime.sync.flushWorkPushes() : (syncPromise ? syncPromise.then(m => m.flushWorkPushes()) : Promise.resolve()); }
function refreshMountedCloudBars(p) { if (runtime.sync) runtime.sync.refreshMountedCloudBars(p); }
async function viewCollab(id, el) { const [m] = await Promise.all([import('./collab.js'), ensureSync()]); return m.viewCollab(id, el); }
async function localForServerMeeting(id) { const [m] = await Promise.all([import('./collab.js'), ensureSync()]); return m.localForServerMeeting(id); }
async function publicSection() {
  const u = currentUser();
  if (!u || u.status !== 'approved') return publicSectionSignedOut(u);
  if (!firstScreenDone) await afterFirstScreen;
  const m = await import('./collab.js');
  return m.publicSection();
}
function homeUnfinished() {
  if (runtime.recorder) return runtime.recorder.unfinished();
  try { const m = JSON.parse(localStorage.getItem('rt-rec')); return m && m.parts.some(p => p.n > 0) ? m : null; } catch { return null; }
}
let markFirstScreen;
const afterFirstScreen = new Promise(r => { markFirstScreen = r; });
function firstScreenRendered() {
  if (firstScreenDone) return;
  const done = () => {
    if (firstScreenDone) return;
    firstScreenDone = true;
    markFirstScreen();
    const opts = pendingBackground; pendingBackground = null;
    if (opts) startBackgroundWorkSync(opts);
    checkPendingBackground().catch(syncWarn);
  };
  // 讓瀏覽器先畫出第一個畫面；背景分頁沒有 requestAnimationFrame 時也會繼續
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(done, 0));
  setTimeout(done, 100);
}
async function checkPendingBackground() {
  if (runtime.sync) return;
  const u = currentUser();
  if (u && u.status === 'approved') { await ensureSync(); return; }
  const [q, keys] = await Promise.all([syncQueue.list().catch(() => []), blobs.keys().catch(() => [])]);
  if (q.length || keys.some(k => String(k).startsWith('segq:'))) await ensureSync();
}
function startBackgroundWorkSync(opts) {
  if (!firstScreenDone) { pendingBackground = opts; return; }
  if (runtime.sync) { runtime.sync.startBackgroundWorkSync(opts); return; }
  (async () => {
    const u = currentUser();
    if (u && u.status === 'approved') {
      const m = await ensureSync();
      return m.startBackgroundWorkSync(opts);
    }
    // 未登入時只修補純文字聚會；沒有需要修補的資料就不下載同步模組
    const list = await projects.list();
    for (const p of list) if (!p.audio && ensureTextOnlyAudio(p)) await projects.save(p);
  })().catch(syncWarn);
}
onProjectSave(p => {
  if (runtime.sync) { runtime.sync.scheduleWorkPush(p); return; }
  if (p && p.serverId && !p.sample && !p.serverGone && (p.collab || p.serverMine !== false))
    ensureSync().then(m => m.scheduleWorkPush(p)).catch(syncWarn);
});
addEventListener('online', () => {
  if (runtime.sync) return;
  setNetBanner('syncing', { count: 0 });
  checkPendingBackground().catch(syncWarn);
});
addEventListener('offline', () => { if (!runtime.sync) setNetBanner('offline'); });
if (typeof navigator !== 'undefined' && navigator.onLine === false) setNetBanner('offline');
// 測試用的小段長度參數：即使還沒載入邊錄邊傳，也要在開頁時記住
try {
  const v = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('liveseg') : null;
  if (v !== null) {
    const n = Number(v);
    if (n >= 6 && n <= 300) localStorage.setItem('rt.liveSegSec', String(n));
    else localStorage.removeItem('rt.liveSegSec');
  }
} catch { /* 不支援就算了 */ }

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
  const { restoreMissingOwnerMeetings } = await import('./outline-split.js');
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
  // 第一個畫面畫完才檢查背景同步；OpenCC 只在實際轉換時載入
  try { await route(); } finally { firstScreenRendered(); }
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
export function set_activeEditor(value) { return (activeEditor = value); }
export function set_current(value) { return (current = value); }
export { AUDIO_ACCEPT, PAGE_SPLIT, PROVIDER_NAME, accountNotice, activeEditor, canRun, current, ensureDiffLib, isApprovedUser, loginButtons, main, moreMenu, promptLineFriend, requireApprovedUser, route, save, stepCtx, storageHintEl, syncPickLock, uploads };

export { runQueuedItem, autoTranscribe };
