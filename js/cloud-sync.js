// 公開協作：列出尚未上雲的錄音／照片／工作稿，並一次同步到雲端（私密聚會不上傳）。
import {
  hasLocalWork, isWorkDirty, canSyncWork, decideWorkSync, applyWorkToProject, shouldHoldWorkPush, mergeRemoteWork,
} from './collab-work.js';
import { offlineStatusText } from './offline-sync.js';
import { runShareAudioUploads } from './audio-share.js';

const skippedPrompts = new Set();
const cloudErrors = new Map();
let promptOpen = false;

export function skipCloudPrompt(id) {
  if (id) skippedPrompts.add(id);
}
export function wasCloudPromptSkipped(id) {
  return skippedPrompts.has(id);
}
export function resetCloudPromptSkip(id) {
  if (id) skippedPrompts.delete(id);
  else skippedPrompts.clear();
}
export function isCloudPromptOpen() {
  return promptOpen;
}
export function setCloudPromptOpen(v) {
  promptOpen = !!v;
}
export function setCloudSyncError(id, msg) {
  if (!id) return;
  if (msg) cloudErrors.set(id, String(msg));
  else cloudErrors.delete(id);
}
export function getCloudSyncError(id) {
  return cloudErrors.get(id) || '';
}

export function hasLocalAudio(p) {
  const a = p && p.audio;
  if (!a) return false;
  return !!(a.name || a.duration || a.procKey || a.mode || (a.chunks && a.chunks.length) || (p.recording && p.recording.key));
}

export function workPartLabels(p) {
  const parts = [];
  if (p && p.outline && String(p.outline.text || '').trim()) parts.push('綱要');
  const stages = p && p.stages;
  let hasStages = false;
  if (stages && typeof stages === 'object') {
    for (const k of Object.keys(stages)) {
      const arr = stages[k];
      if (Array.isArray(arr) && arr.some(x => String(x || '').trim())) { hasStages = true; break; }
    }
  }
  if (!hasStages && hasLocalWork(p) && !(p.outline && String(p.outline.text || '').trim())) {
    // 合併結果、會議記錄等也算工作稿，對外仍稱逐字稿／工作稿
    parts.push('逐字稿');
  } else if (hasStages) parts.push('逐字稿');
  return parts;
}

export function normalizeCloudName(name) {
  return String(name || '')
    .normalize('NFKC')
    .replace(/（壓縮）|\(壓縮\)/g, '')
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

export function shareAudioName(name) {
  const base = String(name || '錄音').replace(/\.[^.]+$/, '');
  return base + '（壓縮）.ogg';
}

export function audioSyncToken(p) {
  const a = p && p.audio;
  if (!a) return '';
  return [a.name || '', a.size || 0, Math.round(a.duration || 0)].join('|');
}

export function photoSyncToken(ph) {
  if (!ph) return '';
  return [ph.name || '', ph.w || 0, ph.h || 0, ph.key || ''].join('|');
}

function filesOf(serverFiles, kind) {
  return (serverFiles || []).filter(f => !kind || f.kind === kind);
}

export function matchServerAudio(p, serverFiles) {
  const audios = filesOf(serverFiles, 'audio');
  const a = p && p.audio;
  if (!a || !audios.length) return null;
  if (a.serverFileId) {
    const byId = audios.find(f => f.id === a.serverFileId);
    if (byId && (!a.cloudSyncToken || a.cloudSyncToken === audioSyncToken(p))) return byId;
    // 本機已換成新錄音：即使還記着舊的伺服器編號，也視為未同步
    if (a.cloudSyncToken && a.cloudSyncToken !== audioSyncToken(p)) return null;
    if (byId) return byId;
  }
  const n = normalizeCloudName(a.name);
  if (!n) return null;
  const dur = Math.round(a.duration || 0);
  return audios.find(f => {
    if (normalizeCloudName(f.name) !== n) return false;
    if (dur && f.duration > 0 && Math.abs(Math.round(f.duration) - dur) > 1) return false;
    return true;
  }) || null;
}

export function matchServerPhoto(ph, serverFiles) {
  const photos = filesOf(serverFiles, 'photo');
  if (!ph || !photos.length) return null;
  if (ph.serverFileId) {
    const byId = photos.find(f => f.id === ph.serverFileId);
    if (byId && (!ph.cloudSyncToken || ph.cloudSyncToken === photoSyncToken(ph))) return byId;
    if (ph.cloudSyncToken && ph.cloudSyncToken !== photoSyncToken(ph)) return null;
    if (byId) return byId;
  }
  const n = normalizeCloudName(ph.name);
  if (!n) return null;
  return photos.find(f => normalizeCloudName(f.name) === n) || null;
}

export function isAudioSynced(p, serverFiles) {
  if (!matchServerAudio(p, serverFiles)) return false;
  const a = p && p.audio;
  if (a && a.uploadOriginal && !a.origShareConfirmed) {
    const files = (serverFiles || []).filter(f => f.kind === 'audio');
    if (a.origServerFileId && files.some(f => f.id === a.origServerFileId)) return true;
    return false;
  }
  return true;
}

export function isPhotoSynced(ph, serverFiles) {
  return !!matchServerPhoto(ph, serverFiles);
}

export function isWorkUnsynced(p) {
  if (!canSyncWork(p)) return false;
  if (p.workHoldSig || shouldHoldWorkPush(p)) return true;
  if (!hasLocalWork(p)) return false;
  if (isWorkDirty(p)) return true;
  if (!p.workRev) return true;
  return false;
}

/**
 * 公開協作卡「本機有未上傳」只在離線、失敗或衝突時出現。
 * 本機較新而即將／正在自動上傳時不顯示，避免已勾公開協作卻像沒同步。
 */
export function localWorkUploadIssue(p, { online } = {}) {
  if (!canSyncWork(p)) return null;
  if (p.workHoldSig || shouldHoldWorkPush(p)) {
    return { key: 'conflict', text: '本機與雲端的綱要或逐字稿有衝突' };
  }
  const err = getCloudSyncError(p && p.id);
  if (err) return { key: 'failed', text: err };
  const off = online === false || (online == null && typeof navigator !== 'undefined' && navigator.onLine === false);
  if (off && isWorkUnsynced(p)) return { key: 'offline', text: '目前離線，工作稿尚未上傳' };
  return null;
}

/** 狀態列的「項」以類別計：錄音、照片、綱要與逐字稿，照片不論幾張都算 1 項。 */
export function unsyncedCount(items) {
  if (!items || !items.length) return 0;
  let n = 0;
  if (items.some(i => i.kind === 'audio')) n++;
  if (items.some(i => i.kind === 'photo')) n++;
  if (items.some(i => i.kind === 'work')) n++;
  return n;
}

export function listLocalShareables(p) {
  const items = [];
  if (hasLocalAudio(p)) items.push({ kind: 'audio', label: '錄音', name: p.audio && p.audio.name });
  for (const ph of (p && p.photos) || []) {
    items.push({ kind: 'photo', id: ph.id, label: '照片', name: ph.name, photo: ph });
  }
  const parts = workPartLabels(p);
  if (parts.length || hasLocalWork(p)) {
    items.push({ kind: 'work', label: parts.join('與') || '綱要與逐字稿', parts: parts.length ? parts : ['綱要', '逐字稿'] });
  }
  return items;
}

export function unsyncedItems(p, serverFiles) {
  const items = [];
  if (hasLocalAudio(p) && !isAudioSynced(p, serverFiles)) {
    const src = describeAudioSource(p);
    items.push({
      kind: 'audio',
      label: '錄音',
      name: p.audio && p.audio.name,
      missing: !src.available,
    });
  }
  for (const ph of (p && p.photos) || []) {
    if (!isPhotoSynced(ph, serverFiles)) items.push({ kind: 'photo', id: ph.id, label: '照片', name: ph.name, photo: ph });
  }
  if (isWorkUnsynced(p)) {
    const parts = workPartLabels(p);
    items.push({ kind: 'work', label: parts.join('與') || '綱要與逐字稿', parts: parts.length ? parts : ['綱要', '逐字稿'] });
  }
  return items;
}

export function formatItemList(items) {
  if (!items || !items.length) return '';
  const audio = items.some(i => i.kind === 'audio');
  const photos = items.filter(i => i.kind === 'photo').length;
  const work = items.find(i => i.kind === 'work');
  const bits = [];
  if (audio) bits.push('錄音');
  if (photos === 1) bits.push('1 張照片');
  else if (photos > 1) bits.push(`${photos} 張照片`);
  if (work) {
    const parts = work.parts && work.parts.length ? work.parts : [work.label];
    if (parts.length === 2) bits.push(parts.join('與'));
    else bits.push(parts.join('、'));
  }
  return bits.join('、');
}

export function cloudStatus(p, serverFiles, { syncing = false, online, pendingCount } = {}) {
  if (syncing) return { key: 'syncing', text: '同步中', count: 0 };
  const items = unsyncedItems(p, serverFiles);
  const unsynced = unsyncedCount(items);
  const count = Math.max(unsynced, Number(pendingCount) || 0);
  if (online === false) return { key: 'offline', text: offlineStatusText(count), count, items };
  const err = getCloudSyncError(p && p.id);
  if (err) return { key: 'failed', text: '同步失敗', count, items, error: err };
  if (!count) return { key: 'synced', text: '已同步', count: 0 };
  return { key: 'pending', text: `有 ${count} 項未同步`, count, items };
}

export function shouldPromptCloudSync(p, items) {
  if (!p || p.sample || !p.collab || !p.serverId) return false;
  if (!items || !items.length) return false;
  if (wasCloudPromptSkipped(p.id)) return false;
  if (promptOpen) return false;
  return true;
}

export function publishConfirmText(p) {
  const summary = formatItemList(listLocalShareables(p));
  const upload = summary
    ? `接著會把這台裝置上的「${summary}」上傳到雲端。`
    : '這台裝置目前還沒有錄音、照片、綱要或逐字稿要上傳；之後新增的內容仍可按「同步到雲端」。';
  return [
    '改為公開協作後，這場聚會會出現在已核准使用者看得到的列表，他們可以一起查看並編輯。',
    upload,
    '尚未登入或未經管理者核准的人，請先登入後再試。',
  ].join('');
}

export function privateConfirmText() {
  return '改為只給自己參看後，其他人將看不到這場聚會；若有免登入的公開閱讀頁，也會一併下架。已上傳到雲端的錄音、照片、綱要與逐字稿仍會保留，供你和管理者使用，不會自動刪除。若要刪除雲端資料，需要另外確認。';
}

/** 改回私密時不可偷偷刪雲端資料。 */
export function shouldDeleteCloudOnPrivate() {
  return false;
}

export function describeAudioSource(p) {
  const a = p && p.audio;
  if (!hasLocalAudio(p)) return { available: false, reason: 'none' };
  const extra = a ? { origSize: a.origSize || a.size || 0, procSize: a.procSize || 0 } : {};
  if (a && a.procKey) {
    return { available: true, via: 'proc', key: a.procKey, name: shareAudioName(a.name), mime: 'audio/ogg', duration: a.duration || 0, ...extra };
  }
  if (p._wholeFile) {
    return { available: true, via: 'whole', name: (a && a.name) || '錄音', mime: p._wholeFile.type || '', duration: (a && a.duration) || 0, ...extra };
  }
  if (a && a.origKey) {
    return { available: true, via: 'orig', key: a.origKey, name: a.origName || a.name || '錄音', mime: a.origMime || '', duration: a.duration || 0, ...extra };
  }
  if (p.recording && p.recording.key) {
    return { available: true, via: 'recording', key: p.recording.key, name: p.recording.name || (a && a.name) || '錄音', mime: '', duration: (a && a.duration) || 0, ...extra };
  }
  return { available: false, reason: 'missing-blob' };
}

export function markAudioSynced(p, file) {
  if (!p || !p.audio || !file) return;
  p.audio.serverFileId = file.id;
  p.audio.cloudSyncToken = audioSyncToken(p);
  p.audio.shareConfirmed = true;
}

export function markOrigAudioSynced(p, file) {
  if (!p || !p.audio || !file) return;
  p.audio.origServerFileId = file.id;
  p.audio.origShareConfirmed = true;
}

export function markPhotoSynced(ph, file) {
  if (!ph || !file) return;
  ph.serverFileId = file.id;
  ph.cloudSyncToken = photoSyncToken(ph);
}

export function reminderText(items) {
  const list = formatItemList(items) || '內容';
  return `這場是公開協作，這台裝置上有${list}尚未同步，要現在同步到雲端嗎？`;
}

/** where＝哪幾處兩邊都改過（describeConflicts 的結果）；不知道就不列 */
export function conflictText(where = '') {
  return '這台裝置和後端各有修改，大部分已經可以自動合在一起；只有同一段兩邊都改過、而且改得不一樣的地方要你決定'
    + (where ? `：${where}。` : '。')
    + '已先保留這台裝置上的。不管選哪一邊，其他地方兩邊的修改都會留着。';
}

/**
 * 把本機尚未上傳的錄音、照片與工作稿推上雲端，並拉下伺服器較新的工作稿。
 * 衝突時不覆寫、不自動推，回傳 work: 'conflict'，由介面讓使用者選覆蓋或取代。
 */
export async function syncToCloud(p, deps = {}) {
  const {
    pullMeta, uploadMeetingFile, blobs, saveProject, pushWork,
    FileCtor, forceWork, onProgress,
  } = deps;
  if (!p || p.sample) throw new Error('範例不會同步到雲端');
  if (!p.collab || !p.serverId) throw new Error('這場還不是公開協作，無法同步到雲端');
  if (typeof pullMeta === 'function') await pullMeta(p);
  const files = p._files || [];
  const MakeFile = FileCtor || (typeof File !== 'undefined' ? File : null);
  const results = { uploaded: [], skipped: [], errors: [], work: 'none' };

  const photos = unsyncedItems(p, files).filter(i => i.kind === 'photo');
  for (const item of photos) {
    const ph = item.photo;
    try {
      const blob = blobs && ph && ph.key ? await blobs.get(ph.key) : null;
      if (!blob) {
        results.errors.push({ kind: 'photo', name: item.name, message: '這張照片已不在這台裝置' });
        continue;
      }
      if (!MakeFile) throw new Error('這個環境無法包裝檔案');
      const file = new MakeFile([blob], (ph.name || '照片') + '.jpg', { type: blob.type || 'image/jpeg' });
      const out = await uploadMeetingFile(p.serverId, file, 'photo', onProgress);
      markPhotoSynced(ph, out);
      if (out && !files.some(f => f.id === out.id)) files.push(out);
      results.uploaded.push(item);
    } catch (e) {
      results.errors.push({ kind: 'photo', name: item.name, message: e.message || String(e) });
    }
  }

  const audioPending = hasLocalAudio(p) && !isAudioSynced(p, files);
  if (audioPending) {
    try {
      const uploaded = await runShareAudioUploads(p, {
        uploadMeetingFile, blobs, FileCtor: MakeFile, saveProject,
        onProgress, markCompressed: markAudioSynced, markOriginal: markOrigAudioSynced,
      });
      for (const { out } of uploaded) {
        if (out && !files.some(f => f.id === out.id)) files.push(out);
      }
      results.uploaded.push({ kind: 'audio', label: '錄音', name: p.audio && p.audio.name });
    } catch (e) {
      results.errors.push({ kind: 'audio', name: p.audio && p.audio.name, message: e.message || String(e) });
    }
  }

  if (results.uploaded.length || results.errors.length) {
    if (typeof saveProject === 'function') await saveProject(p);
  }

  if (canSyncWork(p) && typeof pushWork === 'function') {
    const remote = p._work;
    // 0.30.26：選了要留哪一邊也不再整份換掉——逐段合併，只有同一段兩邊都改過的地方照選的那一邊
    if ((forceWork === 'remote' || forceWork === 'local') && remote) {
      mergeRemoteWork(p, remote, { prefer: forceWork });
      delete p.workConflicts;
      if (typeof saveProject === 'function') await saveProject(p);
      if (isWorkDirty(p)) { await pushWork(p); results.work = 'push'; }
      else results.work = 'pull';
    } else if (forceWork === 'local') {
      p.workHoldSig = '';
      await pushWork(p);
      results.work = 'push';
    } else {
      const action = decideWorkSync(p, remote);
      if (action === 'conflict') {
        // 兩邊都有修改：先逐段合併；同一段兩邊都改了才問使用者
        const m = mergeRemoteWork(p, remote);
        if (m.ok) {
          if (typeof saveProject === 'function') await saveProject(p);
          if (isWorkDirty(p)) { await pushWork(p); results.work = 'push'; }
          else results.work = 'pull';
        } else {
          p.workConflicts = m.conflicts.slice(0, 40);
          results.work = 'conflict';
        }
      } else if (action === 'push') {
        p.workHoldSig = '';
        await pushWork(p);
        results.work = 'push';
      } else if (action === 'pull' && remote) {
        applyWorkToProject(p, remote);
        if (typeof saveProject === 'function') await saveProject(p);
        results.work = 'pull';
      } else {
        results.work = action || 'none';
      }
    }
  }

  if (results.errors.length) {
    setCloudSyncError(p.id, results.errors.map(e => e.message).join('；'));
  } else if (results.work !== 'conflict') {
    setCloudSyncError(p.id, '');
  }
  p._files = files;
  return results;
}

export function syncResultText(results) {
  if (!results) return '已與雲端核對';
  const bits = [];
  if (results.uploaded && results.uploaded.length) {
    bits.push('已把' + formatItemList(results.uploaded) + '同步到雲端');
  }
  if (results.work === 'push') bits.push('已把綱要與逐字稿上傳到雲端');
  if (results.work === 'pull') bits.push('已載入伺服器上較新的綱要與逐字稿');
  if (results.work === 'conflict') bits.push('綱要或逐字稿與雲端有衝突，已保留本機');
  if (results.errors && results.errors.length) {
    bits.push(results.errors.length + ' 項沒傳上去：' + results.errors.map(e => e.message).join('；'));
  }
  if (!bits.length) return '已與雲端同步';
  return bits.join('。') + '。';
}
