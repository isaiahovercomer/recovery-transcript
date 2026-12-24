// 後端聚會、錄音與照片；公開協作。0.30.25 起沒有勾公開協作的（私密）聚會，綱要與逐字稿也會備份到後端（js/collab-work.js）。
import { h, toast, modal, fmtBytes, todayLocal, progressDock, readBlob, withBusy, liveStatus, loadingEl, spinner } from './ui.js';
import { rememberLoginReturn } from './login-return.js';
import { projects, blobs } from './store.js';
import { addPhoto } from './photos.js';
import { audioDuration } from './audio.js';
import { fmtTime } from './text.js';
import { bindDropZone, fileMatches, yieldPaint } from './drop-zone.js';
import { AUDIO_FILE_ACCEPT, nextFileInputId, pickerAccept, onlyMedia } from './media-accept.js';
import { api, apiRaw, currentUser, API, authHeader } from './auth.js';
import { isOwnerOrAdmin } from './publish-access.js';
import { linkOrCreateLocal, planCollabHydrate, applyCollabHydrate, summarizeHydrate, attachSourceMarks, findCachedMedia, isMediaCached, rememberCachedMedia, forgetCachedMedia, shareBlobKey } from './collab-hydrate.js';
import { pushProjectWork, autoSyncAuthReason, kickAutoSyncLinkedWork, linkLocalMeetingsForBackup, shouldHoldWorkPush, isWorkDirty, applyWorkToProject, ensureTextOnlyAudio } from './collab-work.js';
import {
  unsyncedItems, listLocalShareables, formatItemList, cloudStatus,
  shouldPromptCloudSync, publishConfirmText, privateConfirmText, privateConfirmLabel, privateDoneText,
  skipCloudPrompt, setCloudPromptOpen, setCloudSyncError,
  reminderText, conflictText, syncToCloud, syncResultText,
  hasLocalAudio, localWorkUploadIssue,
} from './cloud-sync.js';
import { hasLocalWork } from './collab-work.js';
import { stepsOf, stepDone, firstOpenStep, projectFromWorkSteps } from './steps.js';
import { isTransientNetError } from './net-resume.js';
import { enqueueSync, getMemoryQueue, pendingCategoryCount, flushSyncQueue } from './offline-sync.js';
import { uploadQuery, verifyUploadReceipt, receiptMismatchMessage, maybeSha256 } from './audio-share.js';
import { fileSizeDurationText } from './audio-share.js';
import { FILE_X, canDeleteSharedFile, canUploadSharedFiles, audioUploadLabel, photoUploadLabel, reuploadLabel, shareFilesIntro, unsyncLocalAfterRemoteDelete } from './file-card.js';


const PART = 8 * 1024 * 1024;
const SINGLE = 24 * 1024 * 1024;
const PHOTO_MAX = 20 * 1024 * 1024;
const AUDIO_MAX = 512 * 1024 * 1024;
const AUDIO_ACCEPT = AUDIO_FILE_ACCEPT;
const PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.gif,.heic,.heif';
const urls = [];
const blobUrl = blob => { const u = URL.createObjectURL(blob); urls.push(u); return u; };
export function revokeCollabUrls() { while (urls.length) URL.revokeObjectURL(urls.pop()); }

export function fmtStamp(t) {
  if (!t) return '';
  try { return new Date(t).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false }); }
  catch { return ''; }
}
const kindLabel = k => k === 'photo' ? '照片' : '錄音';

export function shareField(initial = { mode: 'private', alsoCollab: false }, { onChange } = {}) {
  let mode = initial.mode || 'private';
  const group = 'share-' + Math.random().toString(36).slice(2, 7);
  const also = h('input', { type: 'checkbox', checked: !!initial.alsoCollab });
  const alsoRow = h('label.tog', { hidden: mode !== 'web' }, also, ' 同時開放公開協作（已登入成員可編輯、上傳；免登入訪客只讀閱讀頁，看不到錄音）');
  const opts = [
    ['private', '只給自己參看（私密）', '不對外公開，只有你看得到。不會出現在免登入的公開列表。'],
    ['collab', '公開協作（需登入）', '已登入且已核准的成員可以一起編輯、上傳錄音與照片。訪客免登入看不到。'],
    ['web', '發佈為網頁（免登入可閱覽）', '整理好的內容會出現在「公開信息與記錄」。任何人不用登入就能閱讀。內容準備好後，在匯出區按「發佈為網頁」。'],
  ];
  const labels = opts.map(([id, title, hint]) => {
    const input = h('input', { type: 'radio', name: group, value: id, checked: id === mode });
    return h('label' + (id === mode ? '.on' : ''), null, input, h('span', null, h('b', null, title), h('small.hint', null, hint)));
  });
  labels.forEach(label => {
    label.querySelector('input').addEventListener('change', () => {
      mode = label.querySelector('input').value;
      alsoRow.hidden = mode !== 'web';
      labels.forEach(el => el.classList.toggle('on', el.querySelector('input').checked));
      if (onChange) onChange();
    });
  });
  also.addEventListener('change', () => { if (onChange) onChange(); });
  const box = h('fieldset.choice', null, h('legend', null, '誰可以看見'), ...labels, alsoRow);
  return {
    box,
    get() { return { mode, alsoCollab: mode === 'web' && also.checked }; },
    /** 套用被取消或失敗時，把選項放回原本的分享方式 */
    set(v) {
      mode = v.mode || 'private'; also.checked = !!v.alsoCollab; alsoRow.hidden = mode !== 'web';
      labels.forEach(el => { const i = el.querySelector('input'); i.checked = i.value === mode; el.classList.toggle('on', i.checked); });
    },
    lock(on) { box.disabled = !!on; },
  };
}

export async function requireCollabUser() {
  const u = currentUser();
  if (!u) {
    if (await modal('需要先登入', '公開協作要先用 Google 或 LINE 登入，並等管理者核准。', [['取消', false], ['前往登入', true, 'primary']])) location.hash = '#/settings';
    return false;
  }
  if (u.status !== 'approved') {
    await modal(u.status === 'disabled' ? '帳號已停用' : '等待核准', u.status === 'disabled' ? '你的帳號已被停用，請聯絡管理者。' : '已收到你的申請，管理者核准後才能使用公開協作。');
    return false;
  }
  return true;
}

function applyMeeting(p, m) {
  p.name = m.title || p.name;
  if (m.date) p.date = m.date;
  if (m.type) p.type = m.type;
  p.note = m.note || '';
  p.content = m.content || '';
  p.collab = !!m.public;
  p.webPublished = !!m.webPublished;
  p.webKind = m.webKind || '';
  if (p.webPublished) p.webIntent = true;
  p.serverMine = !!m.mine;
  if (p.serverGone) delete p.serverGone;   // 拿得到這場聚會＝後端那一份還在
  p._ownerName = m.ownerName || '';
  p._files = m.files || [];
  if (m.work) p._work = m.work;
}
export async function pullMeta(p) {
  if (!p || !p.serverId || p.sample) return p;
  const u = currentUser();
  if (!u || u.status !== 'approved') return p;
  try {
    const m = await api('/meetings/' + encodeURIComponent(p.serverId));
    applyMeeting(p, m);
    await projects.save(p);
  } catch (e) {
    if (e.status === 403 || e.status === 404) p.collab = false;
    // 後端那一份已經不在了（多半是在別的裝置刪掉）：記下來，之後不再同步、也不自動重建
    if (e.status === 404 && !p.serverGone) { p.serverGone = true; try { await projects.save(p); } catch { /* 存不了就下次再記 */ } }
  }
  return p;
}
export async function pushMeta(p) {
  if (!p || !p.serverId) return null;
  const body = { title: p.name, note: p.note || '', content: p.content || '', date: p.date || '', type: p.type || 'message' };
  try {
    const m = await api('/meetings/' + encodeURIComponent(p.serverId), { method: 'POST', body });
    applyMeeting(p, m);
    await projects.save(p);
    return m;
  } catch (e) {
    if (isTransientNetError(e)) {
      await enqueueSync({ type: 'meta', projectId: p.id, payload: body });
      return null;
    }
    throw e;
  }
}
export async function syncPublic(p, on) {
  const body = {
    title: p.name || '未命名聚會', note: p.note || '', content: p.content || '',
    date: p.date || '', type: p.type || 'message', localId: p.id, public: !!on,
  };
  let m;
  try {
    if (!p.serverId) {
      if (!on) { p.collab = false; await projects.save(p); return null; }
      m = await api('/meetings', { method: 'POST', body });
      p.serverId = m.id;
    } else {
      m = await api('/meetings/' + encodeURIComponent(p.serverId), { method: 'POST', body });
    }
  } catch (e) {
    if (isTransientNetError(e)) {
      p.collab = !!on;
      await projects.save(p);
      await enqueueSync({ type: 'share', projectId: p.id, payload: { mode: on ? 'collab' : 'private' } });
      return null;
    }
    throw e;
  }
  applyMeeting(p, m);
  await projects.save(p);
  return m;
}
export async function ensureMeeting(p, { public: isPublic = false } = {}) {
  const body = {
    title: p.name || '未命名聚會', note: p.note || '', content: p.content || '',
    date: p.date || '', type: p.type || 'message', localId: p.id,
  };
  // serverGone：後端那一份已被刪除。使用者又在這場聚會上繼續做（例如上傳錄音）時，當成還沒建立過，重新建一列
  const sid = p.serverGone ? null : p.serverId;
  if (!sid || p.serverMine !== false) body.public = !!isPublic;
  const m = sid
    ? await api('/meetings/' + encodeURIComponent(sid), { method: 'POST', body })
    : await api('/meetings', { method: 'POST', body });
  p.serverId = m.id;
  applyMeeting(p, m);
  await projects.save(p);
  return m;
}
export async function unpublishPage(p) {
  if (!p || !p.serverId) { if (p) { p.webPublished = false; await projects.save(p); } return; }
  await api('/meetings/' + encodeURIComponent(p.serverId) + '/page', { method: 'DELETE' });
  p.webPublished = false;
  await projects.save(p);
}
/** mode: private | collab | web。web 可另開 alsoCollab。 */
// 0.38.0：fromQueue＝離線時排進佇列、恢復連線後重送。以前離線改回私密時本機先把 collab 改成 false，
// 重送時看到 collab 已經是 false 就跳過，雲端一直維持公開；網頁也在下架失敗時被本機標成「沒發佈」。
// 現在：重送一律再送一次私密；網頁只有後端真的下架後才把 webPublished 改成 false；連不上時回 'queued'（真值），由呼叫端說明。
const queueApprovedUser = () => { const u = currentUser(); return !!(u && u.status === 'approved'); };
export async function applyShareMode(p, { mode = 'private', alsoCollab = false, fromQueue = false } = {}) {
  if (mode === 'private') {
    if (p.serverId || p.collab || p.webPublished) {
      if (fromQueue ? !queueApprovedUser() : !await requireCollabUser()) return false;
    }
    const queuePrivate = async () => {
      if (fromQueue) throw new Error('目前連不上伺服器，稍後會再試'); // 佇列重送中：交給佇列照常重試，不另排一筆
      p.collab = false; p.webIntent = false;
      await projects.save(p);
      await enqueueSync({ type: 'share', projectId: p.id, payload: { mode: 'private' } });
      return 'queued';
    };
    if (p.serverId && isOwnerOrAdmin(p, currentUser()) && (p.collab || fromQueue)) {
      const m = await syncPublic(p, false);
      if (m === null && p.serverId) return queuePrivate(); // syncPublic 已排進佇列；webPublished 保持原樣
    }
    if (p.serverId && p.webPublished) {
      try { await unpublishPage(p); }
      catch (e) { if (isTransientNetError(e)) return queuePrivate(); throw e; }
    }
    p.collab = false;
    p.webPublished = false;
    p.webIntent = false;
    await projects.save(p);
    return true;
  }
  if (fromQueue ? !queueApprovedUser() : !await requireCollabUser()) return false;
  if (mode === 'collab') {
    await syncPublic(p, true);
    if (p.webPublished) await unpublishPage(p);
    p.webIntent = false;
    await projects.save(p);
    return true;
  }
  await ensureMeeting(p, { public: !!alsoCollab });
  p.webIntent = true;
  await projects.save(p);
  return true;
}
export async function deleteBackend(id) {
  await api('/meetings/' + encodeURIComponent(id), { method: 'DELETE' });
}

/** 下載後端存的錄音／照片；給 file 時右下角顯示進度圈（照片縮圖自動載入時不顯示） */
async function fileBlob(meetingId, fileId, file = null) {
  const path = '/meetings/' + encodeURIComponent(meetingId) + '/files/' + encodeURIComponent(fileId);
  if (!file) return (await apiRaw(path)).blob();
  const d = progressDock(`下載${kindLabel(file.kind)}：${file.name || kindLabel(file.kind)}`, file.size || 0);
  try {
    const b = await readBlob(await apiRaw(path), (l, t) => d.set(l, t), file.size || 0);
    d.done('下載完成'); return b;
  } catch (e) { d.fail('下載失敗：' + e.message); throw e; }
}
/** 上傳一塊並回報已送出的位元組（fetch 看不到上傳進度，改用 XMLHttpRequest） */
function xhrSend(path, { method, headers = {}, body, onProgress }) {
  return new Promise((res, rej) => {
    const x = new XMLHttpRequest();
    x.open(method, API + path);
    for (const [k, v] of Object.entries({ ...authHeader(), ...headers })) x.setRequestHeader(k, v);
    x.upload.onprogress = e => onProgress && onProgress(e.loaded);
    x.onload = () => {
      let d = {}; try { d = JSON.parse(x.responseText || '{}'); } catch {}
      if (x.status >= 200 && x.status < 300) return res(d);
      const e = new Error((d.error && d.error.message) || 'HTTP ' + x.status); e.status = x.status; rej(e);
    };
    x.onerror = () => rej(Object.assign(new Error('網路連線中斷，上傳失敗'), { network: true }));
    x.send(body);
  });
}
async function xhrSendRetry(path, opts, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    try { return await xhrSend(path, opts); }
    catch (e) {
      last = e;
      const retryable = e && (e.network || !e.status || e.status >= 500);
      if (!retryable || i === tries - 1) throw e;
      await new Promise(r => setTimeout(r, 400 * (i + 1)));
    }
  }
  throw last;
}

/** duration：錄音總長（秒），清單上顯示；沒給就從檔案讀。opts.origSize 供卡片顯示壓縮前大小。 */
export async function uploadMeetingFile(meetingId, file, kind, onProgress, duration = 0, opts = {}) {
  const max = kind === 'photo' ? PHOTO_MAX : AUDIO_MAX;
  if (file.size > max) throw new Error(kind === 'photo' ? '照片超過 20MB' : '錄音超過 512MB');
  if (!file.size) throw new Error('檔案是空的');
  const status = t => onProgress && onProgress(t);
  const label = kindLabel(kind);
  const origSize = Number((opts && opts.origSize) || file._origSize || 0) || 0;
  const retriesLeft = opts.retries == null ? 1 : opts.retries;
  // 大檔立刻顯示進度，避免核對雜湊時畫面像當掉；小檔仍稍等，免得閃一下。
  const d = progressDock(`上傳${label}：${file.name || label}`, file.size, { verb: '已上傳', delay: file.size > 1e6 ? 0 : 350 });
  const show = sent => { d.set(sent, file.size); status(`正在上傳${label}… ${Math.floor(sent / file.size * 100)}%`); };
  try {
    let out;
    status('正在準備上傳…');
    d.text('正在準備上傳…');
    await yieldPaint();
    if (kind === 'audio' && !(duration > 0)) {
      status('正在讀取錄音長度…');
      d.text('正在讀取錄音長度…');
      duration = file._duration || await audioDuration(file).catch(() => 0);
    }
    const qs = kind === 'audio' ? uploadQuery({ duration, origSize }) : '';
    status('正在核對檔案…');
    d.text('正在核對檔案…');
    const localHash = (opts && opts.hashHex) || await maybeSha256(file, (done, total) => {
      const pct = total ? Math.floor(done / total * 100) : 0;
      d.text(`正在核對檔案… ${pct}%`);
      status(`正在核對檔案… ${pct}%`);
    });
    d.restart();
    if (file.size <= SINGLE) {
      show(0);
      const headers = {
        'content-type': file.type || 'application/octet-stream',
        'x-file-name': encodeURIComponent(file.name || label),
        'x-file-kind': kind,
      };
      // 0.37.1：原檔大小只放在網址參數（uploadQuery）；自訂標頭 x-orig-size 不在後端 CORS 允許清單裏，跨網域預檢會擋掉上傳
      out = await xhrSendRetry('/meetings/' + encodeURIComponent(meetingId) + '/files' + qs, {
        method: 'POST', headers, body: file, onProgress: show,
      });
    } else {
      const start = await api('/meetings/' + encodeURIComponent(meetingId) + '/uploads', {
        method: 'POST', body: { kind, name: file.name, mime: file.type || 'application/octet-stream', size: file.size },
      });
      const partSize = start.partSize || PART;
      try {
        let n = 1;
        for (let i = 0; i < file.size; i += partSize, n++) {
          show(i);
          await xhrSendRetry('/meetings/' + encodeURIComponent(meetingId) + '/uploads/' + encodeURIComponent(start.uploadId) + '?part=' + n, {
            method: 'PUT', body: file.slice(i, i + partSize), headers: { 'content-type': 'application/octet-stream' },
            onProgress: sent => show(i + sent),
          });
        }
        const body = {};
        if (kind === 'audio' && duration > 0) body.duration = duration;
        if (kind === 'audio' && origSize > 0) body.origSize = origSize;
        if (localHash) body.sha256 = localHash;
        out = await api('/meetings/' + encodeURIComponent(meetingId) + '/uploads/' + encodeURIComponent(start.uploadId) + '/complete', { method: 'POST', body });
      } catch (e) {
        try { await api('/meetings/' + encodeURIComponent(meetingId) + '/uploads/' + encodeURIComponent(start.uploadId), { method: 'DELETE' }); } catch { /* 中止失敗不遮住原本的錯誤 */ }
        throw e;
      }
    }
    const check = verifyUploadReceipt({ localSize: file.size, localHash, remote: out });
    if (!check.ok) {
      if (retriesLeft > 0) {
        d.fail(receiptMismatchMessage(check, { retrying: true }));
        status(receiptMismatchMessage(check, { retrying: true }));
        return uploadMeetingFile(meetingId, file, kind, onProgress, duration, { ...opts, origSize, hashHex: localHash, retries: retriesLeft - 1 });
      }
      const msg = receiptMismatchMessage(check);
      d.fail(msg);
      throw new Error(msg);
    }
    d.done(kind === 'audio' && duration > 0 ? `上傳完成（${fileSizeDurationText({ size: out.size, origSize, duration, compressed: origSize > out.size })}）` : '上傳完成');
    return out;
  } catch (e) { d.fail('上傳失敗：' + e.message); throw e; }
}

function uploaderLine(f) {
  const stats = fileSizeDurationText({
    size: f.size || 0,
    origSize: f.origSize || 0,
    duration: f.duration || 0,
    compressed: /（壓縮）|\(壓縮\)/.test(f.name || '') || !!(f.origSize && f.size && f.origSize > f.size),
  });
  return `上傳者 ${f.uploaderName || '使用者'}・${fmtStamp(f.createdAt)}・${stats}`;
}
async function projectForMeeting(meetingId) {
  return (await projects.list()).find(p => p.serverId === meetingId && !p.sample) || null;
}
async function downloadSaved(meetingId, file) {
  const p = await projectForMeeting(meetingId);
  const blob = p ? await getSharedFileBlob(p, meetingId, file, { progress: true }) : await fileBlob(meetingId, file.id, file);
  const a = h('a', { href: blobUrl(blob), download: file.name || kindLabel(file.kind) });
  document.body.append(a); a.click();
  setTimeout(() => a.remove(), 1500);
}
async function enlarge(meetingId, file, ctl = null) {
  const p = await projectForMeeting(meetingId);
  const blob = p ? await getSharedFileBlob(p, meetingId, file, { progress: false }) : await fileBlob(meetingId, file.id, file);
  ctl && ctl.release(); // 下載好了、視窗要打開，按鈕先還原
  const url = blobUrl(blob);
  await modal(file.name || '照片', h('div', null,
    h('img.lightbox-img', { src: url, alt: file.name || '照片' }),
    h('p.muted', null, uploaderLine(file)),
    h('div.row.wrap', null, h('a.btn.sm', { href: url, download: file.name || '照片' }, '下載'))));
}

export async function importSharedAudio(meeting, file) {
  if (!await requireCollabUser()) return;
  let local = (await projects.list()).find(p => p.serverId === meeting.id && !p.sample);
  if (!local) {
    local = await projects.create({
      name: meeting.title || '未命名聚會', date: meeting.date || todayLocal(), type: meeting.type || 'message',
      note: meeting.note || '', content: meeting.content || '',
    });
    local.serverId = meeting.id;
    local.collab = !!meeting.public;
    local.serverMine = !!meeting.mine;
    await projects.save(local);
  }
  const blob = await getSharedFileBlob(local, meeting.id, file, { progress: true });
  const f = new File([blob], file.name || '錄音', { type: file.mime || blob.type || 'application/octet-stream' });
  attachSourceMarks(f, file);
  window.__pendingAudio = f;
  window.__pendingAudioNote = `公開協作錄音，上傳者 ${file.uploaderName || '使用者'}，${fmtStamp(file.createdAt)}`;
  window.__pendingGoNext = true;
  const to = `#/p/${local.id}/audio`;
  if (location.hash === to) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = to;
}

function fileXBtn(label, onClick) {
  return h('button.file-x', { type: 'button', title: label, 'aria-label': label, onclick: ev => { ev.preventDefault(); ev.stopPropagation(); onClick(ev.currentTarget); } }, FILE_X);
}

function fileLists(m, { onChange, upload = true, onAttach = null, project = null, reuploadKind = '' } = {}) {
  const audios = (m.files || []).filter(f => f.kind === 'audio');
  const photos = (m.files || []).filter(f => f.kind === 'photo');
  const user = currentUser();
  const canUpload = upload && canUploadSharedFiles(user, m);
  const canDelete = canDeleteSharedFile(user, m);
  const status = h('div');
  const shareAudioId = nextFileInputId('share-audio');
  const sharePhotoId = nextFileInputId('share-photo');
  const audioInput = h('input.file-inv', { type: 'file', accept: pickerAccept(), multiple: true, id: shareAudioId });
  const photoInput = h('input.file-inv', { type: 'file', accept: PHOTO_ACCEPT, multiple: true, id: sharePhotoId });
  const upBtns = [];
  async function send(list, kind) {
    if (!list.length) return;
    upBtns.forEach(b => { b.style.pointerEvents = 'none'; }); audioInput.disabled = true; photoInput.disabled = true;
    const st = liveStatus(status, `正在準備上傳${kindLabel(kind)}…`, { hint: '上傳中請不要關掉這一頁' });
    await yieldPaint();
    try {
      let k = 0;
      for (const file of list) {
        k++;
        await uploadMeetingFile(m.id, file, kind, t => st.set((list.length > 1 ? `（${k}/${list.length}）` : '') + t));
      }
      st.remove();
      toast(`已上傳 ${list.length} 個${kindLabel(kind)}`);
      onChange && onChange({ reuploadKind: '' });
    } catch (e) { st.remove(); toast('上傳失敗：' + e.message, 'err'); }
    finally { upBtns.forEach(b => { b.style.pointerEvents = ''; }); audioInput.disabled = false; photoInput.disabled = false; }
  }
  audioInput.onchange = () => { const { ok, skipped } = onlyMedia(audioInput.files); audioInput.value = ''; if (skipped.length) toast(`「${skipped[0].name}」不是錄音或影片檔，沒有上傳。`, 'err'); send(ok, 'audio'); };
  photoInput.onchange = () => { const fs = [...photoInput.files]; photoInput.value = ''; send(fs, 'photo'); };
  const remove = async (f, btn) => {
    const ok = await modal('刪除' + kindLabel(f.kind), h('p', null, '確定刪除「', f.name || kindLabel(f.kind), '」？刪除後可以立刻重新上傳。'), [['取消', false], ['刪除', true, 'danger']]);
    if (!ok) return;
    const go = async () => {
      if (project) {
        if (unsyncLocalAfterRemoteDelete(project, f)) await projects.save(project);
      }
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      if (offline) {
        await enqueueSync({ type: 'filedel', projectId: (project && project.id) || '', entityKey: f.id, payload: { meetingId: m.id, fileId: f.id, kind: f.kind, name: f.name || '' } });
        return 'queued';
      }
      try {
        await api('/meetings/' + encodeURIComponent(m.id) + '/files/' + encodeURIComponent(f.id), { method: 'DELETE' });
        return 'ok';
      } catch (e) {
        if (isTransientNetError(e)) {
          await enqueueSync({ type: 'filedel', projectId: (project && project.id) || '', entityKey: f.id, payload: { meetingId: m.id, fileId: f.id, kind: f.kind, name: f.name || '' } });
          return 'queued';
        }
        throw e;
      }
    };
    const done = await withBusy(btn, '正在刪除…', go, { err: '刪除失敗：', ok: `已刪除${kindLabel(f.kind)}` });
    if (done) {
      if (project && project._files) project._files = (project._files || []).filter(x => x.id !== f.id);
      m.files = (m.files || []).filter(x => x.id !== f.id);
      onChange && onChange({ reuploadKind: f.kind });
    }
  };
  const gallery = h('div.gallery');
  photos.forEach(f => {
    const fig = h('figure' + (canDelete ? '.has-x' : ''), null,
      canDelete ? fileXBtn('刪除這張照片', btn => remove(f, btn)) : null,
      h('button.thumbbtn', { type: 'button', onclick: () => enlarge(m.id, f).catch(e => toast('無法開啟照片：' + e.message, 'err')) }, spinner('sm'), ' 載入預覽…'),
      h('figcaption', null, h('b', null, f.name || '照片'), h('span.muted', null, uploaderLine(f))),
      h('div.row.wrap', null,
        onAttach ? h('button.btn.sm.primary', { type: 'button', onclick: e => withBusy(e.currentTarget, '正在加入附圖…', () => onAttach(f), { err: '加入附圖失敗：' }) }, '加入附圖') : null,
        h('button.btn.sm', { type: 'button', onclick: e => withBusy(e.currentTarget, '正在下載…', () => downloadSaved(m.id, f), { err: '下載失敗：', ok: '已開始下載' }) }, '下載')));
    gallery.append(fig);
    const loadThumb = project ? getSharedFileBlob(project, m.id, f, { progress: false }) : fileBlob(m.id, f.id);
    loadThumb.then(blob => {
      const img = h('img', { src: blobUrl(blob), alt: f.name || '照片' });
      const btn = fig.querySelector('.thumbbtn');
      btn.replaceChildren(img);
    }).catch(() => { const btn = fig.querySelector('.thumbbtn'); if (btn) btn.textContent = '無法預覽，請下載'; });
  });
  const addAudioBtn = () => { const b = h('label.btn.sm.primary', { htmlFor: shareAudioId, 'data-pick': 'share-audio' }, audioUploadLabel(audios.length)); upBtns.push(b); return b; };
  const addPhotoBtn = () => { const b = h('label.btn.sm', { htmlFor: sharePhotoId, 'data-pick': 'share-photo' }, photoUploadLabel(photos.length)); upBtns.push(b); return b; };
  const reupload = reuploadKind ? h('div.reupload-slot', null,
    h('span', null, '已刪除，可以立刻' + reuploadLabel(reuploadKind) + '。'),
    (() => { const id = reuploadKind === 'photo' ? sharePhotoId : shareAudioId; const b = h('label.btn.sm.primary', { htmlFor: id, 'data-pick': 'share-reupload' }, reuploadLabel(reuploadKind)); upBtns.push(b); return b; })()) : null;
  const SHARE_ACCEPT = AUDIO_ACCEPT + ',' + PHOTO_ACCEPT;
  const root = h('div' + (canUpload ? '.drop-host' : ''), canUpload ? { 'data-drop': 'share' } : null,
    canUpload ? h('p.hint.share-files-intro', null, shareFilesIntro()) : null,
    canUpload ? h('div.row.wrap', null, addAudioBtn(), audioInput, addPhotoBtn(), photoInput) : null,
    status,
    reupload,
    h('h3.sec', null, '一起配搭的人分享的錄音'),
    audios.length ? h('div.filelist', null, audios.map(f => h('div.filerow' + (canDelete ? '.has-x' : ''), null,
      canDelete ? fileXBtn('刪除這段錄音', btn => remove(f, btn)) : null,
      h('div', null, h('b', null, f.name || '錄音'), h('div.muted', null, uploaderLine(f))),
      h('div.row.wrap', null,
        h('button.btn.sm.primary', { type: 'button', onclick: e => withBusy(e.currentTarget, '正在下載錄音…', () => importSharedAudio(m, f), { err: '無法取用這段錄音：' }) }, '用這段錄音整理'),
        h('button.btn.sm', { type: 'button', onclick: e => withBusy(e.currentTarget, '正在下載…', () => downloadSaved(m.id, f), { err: '下載失敗：', ok: '已開始下載' }) }, '下載'))))) : h('p.hint', null, canUpload ? '還沒有錄音。按上面的按鈕上傳，或在下面第 1 步錄好、選好後會自動分享到這裏。' : '還沒有錄音。'),
    h('h3.sec', null, '一起配搭的人分享的照片'),
    photos.length ? gallery : h('p.hint', null, canUpload ? '還沒有照片。按上面的按鈕上傳，或在下面「黑板與圖表照片」加入的照片會自動分享到這裏。按「加入附圖」可把別人分享的照片附到你的記錄裏。' : '還沒有照片。'));
  if (canUpload) {
    bindDropZone(root, {
      accept: SHARE_ACCEPT,
      onFiles: (files, ev, skipped) => {
        const photos = files.filter(f => fileMatches(f, PHOTO_ACCEPT));
        const audios = files.filter(f => !fileMatches(f, PHOTO_ACCEPT) && fileMatches(f, AUDIO_ACCEPT));
        const other = (skipped || []).concat(files.filter(f => !photos.includes(f) && !audios.includes(f)));
        if (other.length && !photos.length && !audios.length) toast('不支援的檔案：' + other.map(f => f.name).join('、') + '（請拖放錄音、影片或照片）', 'err');
        if (audios.length) send(audios, 'audio');
        if (photos.length) send(photos, 'photo');
      },
    });
  }
  return root;
}

export function projectCollabCard(p) {
  const ownerToggle = isOwnerOrAdmin(p, currentUser());
  const mode = p.webPublished || p.webIntent ? 'web' : p.collab ? 'collab' : 'private';
  const currentShare = () => ({ mode: p.webPublished || p.webIntent ? 'web' : p.collab ? 'collab' : 'private', alsoCollab: !!((p.webPublished || p.webIntent) && p.collab) });
  let applying = false;
  const shareMsg = h('p.hint', { hidden: true });
  const share = ownerToggle ? shareField({ mode, alsoCollab: !!(mode === 'web' && p.collab) }, { onChange: () => applyNow() }) : null;
  const note = h('textarea.inp', { rows: 2, value: p.note || '', placeholder: '給一起配搭的人看的備註' });
  const content = h('textarea.inp', { rows: 4, value: p.content || '', placeholder: '共同筆記。已核准的使用者都可以改。' });
  const files = h('div');
  const saveText = async () => {
    p.note = note.value.trim();
    p.content = content.value.trim();
    await projects.save(p);
    if (p.serverId) { await pushMeta(p); toast('已儲存'); }
    else toast('已存在這台裝置');
  };
  // 選了分享方式就直接套用（需要確認的會先問）；取消或失敗就把選項放回原本的
  const applyNow = async () => {
    if (applying) return;
    const before = currentShare(), next = share.get();
    if (before.mode === next.mode && before.alsoCollab === next.alsoCollab) return;
    applying = true; share.lock(true);
    shareMsg.hidden = false; shareMsg.textContent = '正在套用分享方式…';
    try { if (!await apply(null)) share.set(before); }
    finally { applying = false; share.lock(false); shareMsg.hidden = true; }
  };
  const apply = async btn => {
    const next = share.get();
    if (next.mode === 'private' && (p.collab || p.webPublished)) {
      const ok = await modal('改為只給自己參看', privateConfirmText(p), [['返回', false], [privateConfirmLabel(p), true, 'primary']]);
      if (!ok) return false;
    } else if ((next.mode === 'collab' || (next.mode === 'web' && next.alsoCollab)) && !p.collab) {
      if (!await requireCollabUser()) return false;
      const ok = await modal('改為公開協作並同步到雲端？', publishConfirmText(p), [['返回', false], ['改為公開並同步', true, 'primary']]);
      if (!ok) return false;
    } else if (next.mode === 'collab' && p.webPublished) {
      const ok = await modal('改為公開協作', '免登入的公開閱讀頁會下架。已登入且已核准的成員仍可一起編輯。', [['返回', false], ['改為公開協作', true, 'primary']]);
      if (!ok) return false;
    }
    try {
      const hadWeb = !!p.webPublished;
      const ok = btn ? await withBusy(btn, '正在套用分享方式…', () => applyShareMode(p, next), { rethrow: true }) : await applyShareMode(p, next);
      if (!ok) return false;
      if (p.collab && p.serverId) await runCloudSyncFromUi(p, { btn });
      else {
        toast(next.mode === 'private' ? privateDoneText(ok, hadWeb) : '已更新分享方式');
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      }
      return true;
    } catch (e) { toast('套用分享方式失敗：' + e.message, 'err'); return false; }
  };
  let reuploadKind = '';
  const reloadFiles = (info) => {
    if (info && 'reuploadKind' in info) reuploadKind = info.reuploadKind || '';
    if (p.serverId) fill(p.serverId);
  };
  function fill(id) {
    files.replaceChildren(loadingEl('正在載入錄音與照片…'));
    api('/meetings/' + encodeURIComponent(id)).then(m => {
      const pendingDel = new Set(getMemoryQueue().filter(x => x.type === 'filedel' && x.payload && x.payload.meetingId === id).map(x => x.entityKey));
      m.files = (m.files || []).filter(f => !pendingDel.has(f.id));
      p._files = m.files;
      files.replaceChildren(fileLists(m, { onChange: reloadFiles, upload: true, project: p, reuploadKind, onAttach: async f => {

        const blob = await getSharedFileBlob(p, m.id, f, { progress: false });
        await addPhoto(p, new File([blob], f.name || '照片', { type: blob.type || 'image/jpeg' }));
        await projects.save(p); toast('已加入下方的「黑板與圖表照片」，匯出時會附上');
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      } }));
    }).catch(e => files.replaceChildren(h('p.hint', null, e.message)));
  }
  if (p.serverId && currentUser() && currentUser().status === 'approved') fill(p.serverId);
  const link = p.webPublished && p.serverId ? ('page.html?id=' + encodeURIComponent(p.serverId)) : '';
  return h('section.card', null,
    h('h2.sec.m0', null, '誰可以看見'),
    ownerToggle ? share.box : h('p', null, h('span.chip.ok', null, '公開協作'), ' 這場聚會由 ', p._ownerName || '建立者', ' 開放，你可以直接一起編輯。'),
    shareMsg,
    p.collab && p.serverId ? cloudCardSyncRow(p) : null,
    link ? h('p', null, h('a', { href: link, target: '_blank', rel: 'noopener' }, '開啟公開閱讀頁'), '　', h('button.btn.sm', { type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(new URL(link, location.href).href); toast('已複製分享連結'); } catch { toast('無法複製，請手動複製開啟後的網址', 'err'); } } }, '複製分享連結')) : (p.webIntent ? h('p.hint', null, '已選擇發佈。內容整理好後，按最上面「分享」列或下面匯出區的「發佈為網頁」，就會出現在公開列表。') : null),
    h('div.row.wrap', null,
      p.collab && p.serverId && needsSyncNow(p) ? uploadNowBtn(p) : null,
      link && ownerToggle ? h('button.btn.sm', { type: 'button', onclick: async e => {
        const btn = e.currentTarget;
        const ok = await modal('取消發佈', '下架後，免登入的訪客看不到這頁。若公開協作仍開啟，已登入的成員還是可以一起編輯。', [['返回', false], ['下架', true, 'primary']]);
        if (!ok) return;
        const done = await withBusy(btn, '正在下架…', async () => { await unpublishPage(p); p.webIntent = false; await projects.save(p); return true; }, { err: '下架失敗：', ok: '已下架公開網頁' });
        if (done) window.dispatchEvent(new HashChangeEvent('hashchange'));
      } }, '取消發佈') : null),
    h('label.fld', null, h('span', null, '備註'), note),
    h('label.fld', null, h('span', null, '共同筆記'), content),
    h('div.row.wrap', null, h('button.btn.sm', { type: 'button', onclick: e => withBusy(e.currentTarget, '正在儲存…', saveText, { err: '儲存失敗：' }) }, p.serverId ? '儲存備註與筆記' : '儲存備註')),
    p.serverId ? files : null);
}

function publicMeetingIssueLine(issue) {
  if (!issue) return '';
  if (issue.key === 'conflict') return '本機與雲端有衝突，打開後選擇用本機覆蓋或用雲端取代 ›';
  if (issue.key === 'offline') return '目前離線，工作稿尚未上傳。恢復連線後會自動再傳 ›';
  return '自動上傳失敗：' + issue.text + '。可打開後按「立即上傳本機變更」重試 ›';
}

export function publicMeetingCard(m, locals = []) {
  const local = (locals || []).find(p => p && p.serverId === m.id);
  const cloudP = projectFromWorkSteps(m);
  const steps = stepsOf(cloudP);
  const nextId = firstOpenStep(cloudP);
  const next = steps.find(st => st[0] === nextId) || steps[steps.length - 1];
  const issue = localWorkUploadIssue(local);
  const photos = Number(m.photoCount) || 0;
  return h('a.pcard', { href: '#/c/' + encodeURIComponent(m.id) },
    h('div.pc-top', null, h('b', null, m.title || '未命名聚會'), h('span.muted', null, `${m.date || '未填日期'}・${m.type === 'meeting' ? '交通會議' : '聚會信息'}`)),
    h('div.chips', null,
      h('span.chip.ok', null, '公開協作'),
      m.mine ? h('span.chip', null, '我建立的') : h('span.chip', null, m.ownerName || '其他使用者'),
      steps.map(([id, t], k) => h('span.chip' + (stepDone(cloudP, id) ? '.ok' : ''), null, (stepDone(cloudP, id) ? '✓ ' : (k + 1) + ' ') + t)),
      photos ? h('span.chip', null, `照片 ${photos}`) : null,
      issue ? h('span.chip.warn', null, '本機有未上傳') : null),
    h('div.pc-next', null, issue
      ? publicMeetingIssueLine(issue)
      : ('接著做：' + next[1] + ' ›')));
}


/** 0.47.5：首頁的「我的聚會」「公開協作」預設收闔，點標題展開；展開狀態記在這個分頁裏（重畫首頁、背景更新清單時不會又收起來） */
const foldOpen = { mine: false, collab: false };
export function homeFold(key, title, attrs, ...kids) {
  const d = h('details.home-fold', { ...(attrs || {}), open: !!foldOpen[key] }, h('summary', null, h('h2.sec', null, title)), ...kids);
  d.addEventListener('toggle', () => { foldOpen[key] = d.open; });
  return d;
}

export async function publicSection() {
  const u = currentUser();
  const authReason = autoSyncAuthReason(u);
  if (!u || u.status !== 'approved') {
    return homeFold('collab', '公開協作', { 'data-public-collab': '1' }, h('p.hint', null, '登入並經管理者核准後，可以看見公開協作的聚會。這份清單與只存在這台裝置的私人聚會分開。' + (authReason ? ' ' + authReason : '')));
  }
  let meetings = [];
  try { meetings = (await api('/meetings/public')).meetings || []; }
  catch (e) { return homeFold('collab', '公開協作', { 'data-public-collab': '1' }, h('p.hint', null, '公開協作清單暫時讀不到：' + e.message)); }
  let locals = [];
  try { locals = await projects.list(); } catch { locals = []; }
  const cards = meetings.length
    ? h('div.plist', null, meetings.map(m => publicMeetingCard(m, locals)))
    : h('p.hint', null, '目前沒有公開協作的聚會。');
  return homeFold('collab', '公開協作', { 'data-public-collab': '1' },
    h('p.hint', null, '已開放公開協作的聚會，卡片顯示雲端上的步驟進度（錄音、逐字稿、綱要、合併、標註匯出），與「我的聚會」同一套。已連結的場次會在打開 App 或回到首頁時，以及本機存檔後，自動把較新的工作稿傳到雲端；「立即上傳本機變更」仍可手動補傳。只有離線、失敗或與雲端衝突時，卡片才會顯示「本機有未上傳」。'),
    cards);
}

function isOnHome() {
  const hash = (typeof location !== 'undefined' && (location.hash || '#/')) || '#/';
  return hash === '#/' || hash === '#' || hash === '';
}

/**
 * 已連結公開協作的場次：在背景把本機較新的工作稿補傳到雲端（含從未成功上傳的舊場）。
 * 只用呼叫端注入的 api（一般是使用者瀏覽器裡的登入態）。測試請注入 mock，不要打真實聚會。
 */
const PRIVATE_NOTICE_KEY = 'rt-private-backup-notice';
let bgSyncRunning = null;
export function startBackgroundWorkSync(opts = {}) {
  // 同一時間只跑一輪：換頁很快時不會同時替同一場聚會在後端建兩列
  if (bgSyncRunning) return bgSyncRunning;
  bgSyncRunning = runBackgroundWorkSync(opts).finally(() => { bgSyncRunning = null; });
  return bgSyncRunning;
}
async function runBackgroundWorkSync({ refreshHome, toastConflict, toastInfo } = {}) {
  const online = typeof navigator === 'undefined' || navigator.onLine !== false;
  const u = currentUser();
  // 0.30.25：從來沒連過後端的私密聚會（沒上傳過錄音的），有綱要或逐字稿就先在後端建一列，下面才傳得上去
  if (online && u && u.status === 'approved') {
    try { await linkLocalMeetingsForBackup({ projects: await projects.list(), ensure: p => ensureMeeting(p, { public: false }) }); }
    catch { /* 連不上就下一輪再說 */ }
  }
  try {
    for (const p of await projects.list()) { if (!p.audio && ensureTextOnlyAudio(p)) await projects.save(p); }
  } catch { /* 下一輪再補 */ }
  let privatePushed = 0;
  return kickAutoSyncLinkedWork({
    listProjects: () => projects.list(),
    getUser: currentUser,
    isOnline: () => typeof navigator === 'undefined' || navigator.onLine !== false,
    api,
    saveProject: p => projects.save(p),
    // 公開協作的清單＋我自己的聚會（含私密）：知道後端每一場的版本，沒變的就不必一場一場去問
    loadMeetingSteps: async () => {
      const [pub, mine] = await Promise.all([api('/meetings/public'), api('/meetings').catch(() => null)]);
      return [...((mine && mine.meetings) || []), ...((pub && pub.meetings) || [])];
    },
    onConflict: () => {},
    onItem: (item, p) => {
      if (!p) return;
      if (item.action === 'push' && !p.collab) privatePushed++;
      if (item.action === 'error' && item.status === 404 && !p.serverGone) { p.serverGone = true; projects.save(p).catch(() => {}); return; }   // 後端那一份已刪除
      if (item.action === 'error') setCloudSyncError(p.id, item.reason || '自動上傳失敗');
      else if (item.action === 'push' || item.action === 'same' || item.action === 'pull' || item.action === 'merge') setCloudSyncError(p.id, '');
    },
    onAuth: () => {},
  }).then(async report => {
    if (!report) return report;
    // 私密聚會第一次備份到後端：講一聲（每個瀏覽器只講一次，不用按任何鈕）
    if (privatePushed && toastInfo) {
      let told = false;
      try { told = localStorage.getItem(PRIVATE_NOTICE_KEY) === '1'; localStorage.setItem(PRIVATE_NOTICE_KEY, '1'); } catch { /* 不能存就每次都不講，免得一直跳 */ told = true; }
      if (!told) toastInfo(`私密聚會的綱要與逐字稿已備份到後端（${privatePushed} 場）。換手機或清除瀏覽器資料後，登入就能載回來。`);
    }
    if (toastConflict && report.conflicts) {
      const n = report.conflicts;
      toastConflict(n === 1
        ? '有一場聚會的工作稿與雲端有衝突，已保留本機。請打開後選擇用本機覆蓋或用雲端取代。'
        : `有 ${n} 場聚會的工作稿與雲端有衝突，已保留本機。請打開後選擇如何同步。`);
    }
    // 新裝置：剛補回來的聚會，文字在背景載回來了
    if (report.pulled && toastInfo) toastInfo(`已從後端載回 ${report.pulled} 場聚會的綱要與逐字稿。`);
    if (refreshHome && (report.pushed || report.pulled || report.conflicts || report.errors) && isOnHome()) {
      await refreshHome(report);
    }
    return report;
  }).catch(() => null);
}

/**
 * 把伺服器上的照片寫進本機、錄音交給既有處理流程。已有本機錄音／已載入的照片不覆蓋。
 * meeting 可省略，會用 p._files 或再讀一次詳情。
 */
/** 取本機已快取的分享檔；沒有才向伺服器下載並寫入快取（不進 blobKeys，以免第 1 步處理時被清掉）。 */
export async function getSharedFileBlob(p, meetingId, file, { progress = true } = {}) {
  if (p && file) {
    const hit = findCachedMedia(p, file);
    if (hit && hit.blobKey) {
      const b = await blobs.get(hit.blobKey);
      if (b && (!file.size || !hit.size || b.size === hit.size || b.size === file.size)) return b;
    }
    if (file.kind === 'audio' && p.audio && (p.audio.serverFileId === file.id)) {
      const key = p.audio.procKey || p.audio.origKey;
      if (key) {
        const b = await blobs.get(key);
        if (b) {
          await rememberCachedMedia(p, file, b, blobs, { blobKey: key, saveProject: x => projects.save(x) });
          return b;
        }
      }
    }
    if (file.kind === 'photo') {
      const ph = (p.photos || []).find(x => x && x.serverFileId === file.id && x.key);
      if (ph) {
        const b = await blobs.get(ph.key);
        if (b) {
          await rememberCachedMedia(p, file, b, blobs, { blobKey: ph.key, saveProject: x => projects.save(x) });
          return b;
        }
      }
    }
  }
  const blob = await fileBlob(meetingId, file.id, progress ? file : null);
  if (p && file) await rememberCachedMedia(p, file, blob, blobs, { saveProject: x => projects.save(x) });
  return blob;
}

/**
 * 把伺服器上尚未在這台裝置的照片寫進本機。錄音改為需要時才下載，已快取的不再抓。
 * meeting 可省略，會用 p._files 或再讀一次詳情。
 */
export async function hydrateLinkedProject(p, meeting = null, { pendingAudio = false } = {}) {
  if (!p || !p.serverId || p.sample) return { photos: 0, audioPending: false };
  let m = meeting;
  if (!m || !Array.isArray(m.files)) {
    if (Array.isArray(p._files)) {
      m = { id: p.serverId, title: p.name, date: p.date, type: p.type, public: p.collab, mine: p.serverMine, files: p._files };
    } else {
      m = await api('/meetings/' + encodeURIComponent(p.serverId));
      applyMeeting(p, m);
    }
  }
  const plan = planCollabHydrate(p, m, { pendingAudio: pendingAudio || !!(typeof window !== 'undefined' && window.__pendingAudio) });
  if (!plan.photosToImport.length) return { photos: 0, audioPending: false, plan };
  const result = await applyCollabHydrate(p, plan, {
    downloadFile: f => getSharedFileBlob(p, m.id, f, { progress: false }),
    addPhoto,
    saveProject: x => projects.save(x),
  });
  result.plan = plan;
  result.message = summarizeHydrate(result, plan);
  return result;
}

/**
 * 用後端的聚會代號，找到這個瀏覽器裏對應的那一場；沒有就建立一場連上去（文字在打開時會從後端載回來）。
 * 完成通知的連結帶着這個代號：換了瀏覽器、換手機、清過資料之後，同一個帳號登入就打得開。
 * 讀不到會丟錯（401＝還沒登入；403／404＝這個帳號看不到，或已經刪除）。
 */
export async function localForServerMeeting(id) {
  const list = await projects.list();
  const hit = list.find(p => p.serverId === id && !p.serverGone && !p.sample);
  if (hit) return hit;
  const m = await api('/meetings/' + encodeURIComponent(id));
  const { local } = await linkOrCreateLocal(list, m, {
    createProject: d => projects.create(d),
    saveProject: p => projects.save(p),
    today: todayLocal(),
  });
  return local;
}

/** 打開公開協作的聚會：連到這台裝置上已有的場次（第一次才新建），並載入伺服器上的錄音與照片。 */
export async function viewCollab(id, el) {
  el.replaceChildren(loadingEl('正在載入公開協作的聚會…'));
  let m;
  try { m = await api('/meetings/' + encodeURIComponent(id)); }
  catch (e) {
    // 0.30.36：別人分享的協作連結，沒登入時給「前往登入」，登入完成後回到這個連結（以前只寫「請先登入。」就卡住）
    const back = location.hash || ('#/c/' + encodeURIComponent(id));
    el.replaceChildren(h('a.back', { href: '#/' }, '‹ 我的聚會'), e.status === 401
      ? h('div.notice.warn', null, h('p.m0', null, '這是公開協作的聚會，要先用 Google 或 LINE 登入才能打開。登入完成後會自動回到這裏（第一次登入要等管理者核准）。'),
        h('div.row.wrap', null, h('a.btn.primary', { href: '#/settings', onclick: () => rememberLoginReturn(back) }, '前往登入')))
      : h('div.notice.warn', null, e.message));
    return;
  }
  const { local } = await linkOrCreateLocal(await projects.list(), m, {
    createProject: d => projects.create(d),
    saveProject: p => projects.save(p),
    today: todayLocal(),
  });
  // 先進入場次畫面，錄音／照片在背景載入或需要時再下載，不再用整頁空白擋住。
  location.replace(`#/p/${local.id}/audio`);
}

function isBrowserOnline() {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}
function cloudStatusOf(p) {
  const online = isBrowserOnline();
  const pendingCount = pendingCategoryCount(getMemoryQueue(), p && p.id);
  const st = cloudStatus(p, (p && p._files) || [], { online, pendingCount });
  return st;
}
function chipWarn(st) {
  return st.key === 'synced' ? '.ok' : (st.key === 'failed' || st.key === 'pending' || st.key === 'offline') ? '.warn' : '';
}
function cloudBarTags(...chips) {
  return h('div.cloudbar-tags', null, ...chips);
}
function cloudBarActions(...btns) {
  const kids = btns.filter(Boolean);
  return kids.length ? h('div.cloudbar-actions', null, ...kids) : null;
}

export async function enqueueLocalMedia(p) {
  if (!p) return;
  if (hasLocalAudio(p)) await enqueueSync({ type: 'audio', projectId: p.id });
  for (const ph of p.photos || []) await enqueueSync({ type: 'photo', projectId: p.id, entityKey: ph.id });
  if (hasLocalWork(p)) await enqueueSync({ type: 'work', projectId: p.id });
}

/** 這台裝置上有沒有還沒傳到雲端的內容（已同步時不顯示上傳按鈕） */
function needsSyncNow(p) { const k = cloudStatusOf(p).key; return k !== 'synced' && k !== 'syncing'; }
function uploadNowBtn(p) {
  return h('button.btn.sm.primary', { type: 'button', title: '把這台裝置上還沒傳到雲端的錄音、照片、綱要與逐字稿現在就上傳', onclick: e => runCloudSyncFromUi(p, { btn: e.currentTarget }) }, '立即上傳本機變更');
}
function cloudCardSyncRow(p) {
  const st = cloudStatusOf(p);
  const synced = st.key === 'synced';
  return h('div.cloudbar', null,
    cloudBarTags(h('span.chip' + chipWarn(st), null, '雲端：' + st.text)),
    h('p.hint', { style: { margin: '4px 0 0' } }, synced
      ? '這台裝置上的內容都已經傳到雲端；之後新增的錄音、照片與稿件會自動上傳。'
      : '這台裝置上還有內容沒傳到雲端，網路正常時會自動上傳；想現在就傳，按下方「立即上傳本機變更」。'));
}

/** 離線或恢復連線時更新畫面上的雲端列，避免仍顯示「有 N 項未同步」而頂端已寫「離線中」。 */
export function refreshMountedCloudBars(p) {
  if (!p || p.sample || typeof document === 'undefined') return;
  const el = document.querySelector('[data-cloudbar="1"]');
  if (!el) return;
  const next = projectCloudBar(p);
  if (next) el.replaceWith(next);
}

export function projectCloudBar(p) {
  if (!p || p.sample) return null;
  const owner = isOwnerOrAdmin(p, currentUser());
  if (p.collab) {
    const st = cloudStatusOf(p);
    return h('div.cloudbar', { 'data-cloudbar': '1' },
      cloudBarTags(
        h('span.chip.ok', null, '公開協作'),
        h('span.chip' + chipWarn(st), { title: st.error || '' }, '雲端：' + st.text)),
      cloudBarActions(
        st.key !== 'synced' && st.key !== 'syncing' ? uploadNowBtn(p) : null,
        owner ? h('button.btn.sm', { type: 'button', onclick: e => makePrivateFromUi(p, e.currentTarget) }, '改回只給自己') : null));
  }
  if (p.webPublished) return null;
  // 私密聚會：文字也備份到後端（0.30.25）。兩台裝置改的不一樣時先保留這台的，讓使用者選要留哪一份
  const linked = !!p.serverId && p.serverMine !== false && !p.serverGone;
  const held = linked && !!(p.workHoldSig || shouldHoldWorkPush(p));
  const backup = p.serverGone ? h('span.chip.warn', { title: '這場聚會在後端的那一份已經刪除（多半是在別的裝置刪的）。這台裝置上的還在，不會再同步。' }, '後端那一份已刪除')
    : !linked || !hasLocalWork(p) ? null
    : held ? h('span.chip.warn', null, '和後端那一份不一樣')
      : isWorkDirty(p) ? h('span.chip', null, '文字備份中…') : h('span.chip.ok', null, '文字已備份到後端');
  return h('div.cloudbar', { 'data-cloudbar': '1' },
    cloudBarTags(h('span.chip', null, '只給自己（私密）'), backup),
    cloudBarActions(
      held ? h('button.btn.sm.primary', { type: 'button', onclick: e => resolveWorkConflictFromUi(p, e.currentTarget) }, '選擇要留哪一份') : null,
      h('label.cloud-publish', null,
        h('input', { type: 'checkbox', checked: false, onchange: ev => {
          const inp = ev.currentTarget;
          inp.checked = false;
          makePublicFromUi(p).then(ok => { if (ok) window.dispatchEvent(new HashChangeEvent('hashchange')); });
        } }),
        h('span', null, '公開協作（其他人也看得到）'))));
}

/** 私密聚會：這台裝置和後端各有一份不同的修改時，讓使用者選要留哪一份（公開協作走 runCloudSyncFromUi） */
export async function resolveWorkConflictFromUi(p, btn) {
  const c = await modal('綱要或逐字稿有兩份不同的修改', conflictText(),
    [['稍後', null], ['用雲端取代本機', 'remote'], ['用本機覆蓋雲端', 'local', 'primary']]);
  if (c !== 'local' && c !== 'remote') return null;
  try {
    await withBusy(btn, '處理中…', async () => {
      if (c === 'remote') {
        const data = await api('/meetings/' + encodeURIComponent(p.serverId) + '/work');
        if (!data || !data.work) throw new Error('後端沒有這場聚會的稿');
        applyWorkToProject(p, data.work);   // 裏面會記成已同步、清掉「先保留本機」的記號
        await projects.save(p);
      } else {
        p.workHoldSig = '';
        await pushProjectWork(p, { api, saveProject: x => projects.save(x) });   // 不帶 mode=auto：直接覆蓋後端
      }
    }, { rethrow: true });
    toast(c === 'remote' ? '已換成後端那一份' : '已用這台裝置的內容覆蓋後端');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    return c;
  } catch (e) { toast('沒有處理成功：' + e.message, 'err'); return null; }
}

export async function makePublicFromUi(p) {
  if (!await requireCollabUser()) return false;
  const summary = formatItemList(listLocalShareables(p));
  const body = h('div', null,
    h('p', null, '改為公開協作後，這場聚會會出現在已核准使用者看得到的列表，他們可以一起查看並編輯。'),
    h('p', null, summary
      ? '接著會把這台裝置上的「' + summary + '」上傳到雲端。'
      : '這台裝置目前還沒有錄音、照片、綱要或逐字稿要上傳；之後新增的內容會自動上傳。'),
    h('p', null, '尚未登入或未經管理者核准的人，請先登入後再試。'));
  const ok = await modal('改為公開協作並同步到雲端？', body, [['取消', false], ['改為公開並同步', true, 'primary']]);
  if (!ok) return false;
  const applied = await applyShareMode(p, { mode: 'collab' });
  if (!applied) return false;
  if (p.collab && p.serverId && isBrowserOnline()) await runCloudSyncFromUi(p);
  else {
    if (p.collab) await enqueueLocalMedia(p);
    toast(isBrowserOnline() ? '已改為公開協作' : '已改為公開協作，恢復連線後會同步到雲端');
  }
  return true;
}

export async function makePrivateFromUi(p, btn) {
  const ok = await modal('改為只給自己參看？', privateConfirmText(p), [['取消', false], [privateConfirmLabel(p), true, 'primary']]);
  if (!ok) return false;
  try {
    const hadWeb = !!p.webPublished;
    const done = await withBusy(btn, '正在改為只給自己…', () => applyShareMode(p, { mode: 'private' }), { rethrow: true });
    if (done === false) return false;
    toast(privateDoneText(done, hadWeb));
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    return true;
  } catch (e) {
    toast('改為只給自己失敗：' + e.message, 'err');
    return false;
  }
}

export async function runCloudSyncFromUi(p, { btn, forceWork } = {}) {
  if (!isBrowserOnline()) {
    await enqueueLocalMedia(p);
    toast('離線中，變更會先存在這台裝置，恢復連線後會自動同步');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    return { queued: true };
  }
  const go = async force => {
    const r = await syncToCloud(p, {
      pullMeta,
      uploadMeetingFile,
      blobs,
      saveProject: x => projects.save(x),
      pushWork: proj => pushProjectWork(proj, { api, saveProject: x => projects.save(x) }),
      FileCtor: typeof File !== 'undefined' ? File : undefined,
      forceWork: force,
    });
    if (r.work === 'conflict') {
      const c = await modal('綱要或逐字稿有兩份不同的修改', conflictText(),
        [['稍後', null], ['用雲端取代本機', 'remote'], ['用本機覆蓋雲端', 'local', 'primary']]);
      if (c === 'local' || c === 'remote') return go(c);
      toast('已保留你在這台裝置尚未同步的修改。可再按「立即上傳本機變更」選擇覆蓋或取代。');
      return r;
    }
    toast(syncResultText(r), r.errors && r.errors.length ? 'err' : undefined);
    return r;
  };
  try {
    const r = btn
      ? await withBusy(btn, '同步中…', () => go(forceWork), { rethrow: true })
      : await go(forceWork);
    skipCloudPrompt(p.id);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    return r;
  } catch (e) {
    setCloudSyncError(p.id, e.message);
    toast('同步到雲端失敗：' + e.message, 'err');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    return null;
  }
}

export async function maybePromptCloudSync(p) {
  if (!isBrowserOnline()) return;
  const items = unsyncedItems(p, p._files || []);
  if (!shouldPromptCloudSync(p, items)) return;
  setCloudPromptOpen(true);
  try {
    const r = await modal('尚未同步到雲端', reminderText(items), [['稍後', 'later'], ['同步', 'sync', 'primary']]);
    skipCloudPrompt(p.id);
    if (r === 'sync') await runCloudSyncFromUi(p);
  } finally {
    setCloudPromptOpen(false);
  }
}
