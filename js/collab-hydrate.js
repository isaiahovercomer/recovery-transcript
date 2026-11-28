// 打開公開協作聚會時，把伺服器上「還沒在這台裝置的」照片載入本機（不覆蓋已有內容、不重複建立）。
// 錄音改為需要時才下載（例如「用這段錄音整理」），並以 serverFileId（加大小或雜湊）認得已下載的檔，避免每次打開都再抓。

export function filesByKind(meeting) {
  const files = (meeting && meeting.files) || [];
  return {
    audios: files.filter(f => f && f.kind === 'audio'),
    photos: files.filter(f => f && f.kind === 'photo'),
  };
}

export function findLinkedProject(list, meetingId) {
  return (list || []).find(p => p && p.serverId === meetingId && !p.sample) || null;
}

export function applyMeetingMeta(p, m) {
  if (!p || !m) return p;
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
  p._ownerName = m.ownerName || '';
  p._files = m.files || [];
  return p;
}

export function shareBlobKey(projectId, fileId) {
  return String(projectId || '') + ':share:' + String(fileId || '');
}

export function mediaCacheOf(p) {
  return (p && Array.isArray(p.mediaCache)) ? p.mediaCache : [];
}

function normName(name) {
  return String(name || '')
    .normalize('NFKC')
    .replace(/（壓縮）|\(壓縮\)/g, '')
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

function sameSize(a, b) {
  const x = Number(a), y = Number(b);
  return x > 0 && y > 0 && x === y;
}

function sameHash(a, b) {
  const x = String(a || '').trim().toLowerCase();
  const y = String(b || '').trim().toLowerCase();
  return !!(x && y && x === y);
}

export function sourceMarksOf(fileOrAudio) {
  if (!fileOrAudio) return { serverFileId: '', serverSize: 0, serverSha256: '' };
  return {
    serverFileId: fileOrAudio._serverFileId || fileOrAudio.serverFileId || '',
    serverSize: Number(fileOrAudio._serverSize || fileOrAudio.serverSize || 0) || 0,
    serverSha256: fileOrAudio._serverSha256 || fileOrAudio.serverSha256 || '',
  };
}

export function attachSourceMarks(file, serverFile) {
  if (!file || !serverFile) return file;
  file._serverFileId = serverFile.id || '';
  file._serverSize = Number(serverFile.size || 0) || 0;
  file._serverSha256 = serverFile.sha256 || '';
  return file;
}

export function applySourceMarks(audio, marks) {
  if (!audio || !marks) return audio;
  if (marks.serverFileId) audio.serverFileId = marks.serverFileId;
  if (marks.serverSize) audio.serverSize = marks.serverSize;
  if (marks.serverSha256) audio.serverSha256 = marks.serverSha256;
  return audio;
}

export function findCachedMedia(p, file) {
  if (!p || !file || !file.id) return null;
  const row = mediaCacheOf(p).find(x => x && x.id === file.id);
  if (!row) return null;
  if (file.sha256 && row.sha256 && !sameHash(file.sha256, row.sha256)) return null;
  if (file.size && row.size && !sameSize(file.size, row.size)) return null;
  return row;
}

function audioLooksSame(audio, file) {
  if (!audio || !file) return false;
  if (audio.serverFileId && audio.serverFileId === file.id) {
    if (file.sha256 && audio.serverSha256 && !sameHash(file.sha256, audio.serverSha256)) return false;
    if (file.size && audio.serverSize && !sameSize(file.size, audio.serverSize)) return false;
    return true;
  }
  if (file.sha256 && audio.serverSha256 && sameHash(file.sha256, audio.serverSha256)) return true;
  const localSize = Number(audio.serverSize || audio.procSize || 0);
  if (sameSize(localSize, file.size)) return true;
  if (file.duration > 0 && audio.duration > 0 && Math.abs(Math.round(file.duration) - Math.round(audio.duration)) <= 1) {
    const fn = normName(file.name), an = normName(audio.name || audio.origName);
    if (fn && an && fn === an) return true;
  }
  return false;
}

/** 本機已有這個伺服器檔（快取、已處理錄音的來源標記、或已對過的照片）就不需再下載。 */
export function isMediaCached(p, file) {
  if (!p || !file) return false;
  if (findCachedMedia(p, file)) return true;
  if ((file.kind || 'audio') === 'audio' && audioLooksSame(p.audio, file)) return true;
  if (file.kind === 'photo' && (p.photos || []).some(ph => ph && ph.serverFileId === file.id)) return true;
  return false;
}

export async function rememberCachedMedia(p, file, blob, blobStore, { blobKey, saveProject } = {}) {
  if (!p || !file || !file.id) return null;
  const key = blobKey || shareBlobKey(p.id, file.id);
  if (blob && blobStore && blobStore.put && !blobKey) await blobStore.put(key, blob);
  const size = Number((file && file.size) || (blob && blob.size) || 0) || 0;
  p.mediaCache = mediaCacheOf(p).filter(x => x && x.id !== file.id);
  p.mediaCache.push({
    id: file.id,
    kind: file.kind || 'audio',
    name: file.name || '',
    mime: file.mime || (blob && blob.type) || '',
    size,
    sha256: file.sha256 || '',
    blobKey: key,
    duration: file.duration || 0,
  });
  if (typeof saveProject === 'function') await saveProject(p);
  return key;
}

export function forgetCachedMedia(p, fileId) {
  if (!p || !fileId) return false;
  const before = mediaCacheOf(p).length;
  p.mediaCache = mediaCacheOf(p).filter(x => x && x.id !== fileId);
  return p.mediaCache.length !== before;
}

/** 舊資料沒寫 serverFileId 時，用大小／雜湊／時長與檔名對回伺服器檔，只補標記、不刪雲端。 */
export function backfillSharedMarks(p, meeting) {
  if (!p || !meeting) return false;
  let changed = false;
  const { audios, photos } = filesByKind(meeting);
  if (p.audio && !p.audio.serverFileId) {
    const hit = audios.find(f => audioLooksSame(p.audio, f) || (sameSize(p.audio.procSize, f.size) || sameSize(p.audio.size, f.size)));
    if (hit) {
      applySourceMarks(p.audio, { serverFileId: hit.id, serverSize: hit.size || 0, serverSha256: hit.sha256 || '' });
      changed = true;
    }
  }
  for (const ph of p.photos || []) {
    if (ph.serverFileId) continue;
    const hit = photos.find(f => sameSize(ph.size, f.size) && normName(ph.name) === normName(f.name));
    if (hit) { ph.serverFileId = hit.id; changed = true; }
  }
  return changed;
}

/** 合併本機重複副本（同一 serverFileId 只留一筆）。不刪雲端檔案，也不刪還在使用的 blob。 */
export function dedupeLocalMedia(p) {
  if (!p) return { photos: 0, cache: 0 };
  const photos = [];
  const seenPh = new Set();
  let photosRemoved = 0;
  for (const ph of p.photos || []) {
    if (ph && ph.serverFileId) {
      if (seenPh.has(ph.serverFileId)) { photosRemoved++; continue; }
      seenPh.add(ph.serverFileId);
    }
    photos.push(ph);
  }
  p.photos = photos;
  const cache = [];
  const seenC = new Set();
  let cacheRemoved = 0;
  for (const row of mediaCacheOf(p)) {
    if (!row || !row.id) continue;
    if (seenC.has(row.id)) { cacheRemoved++; continue; }
    seenC.add(row.id);
    cache.push(row);
  }
  p.mediaCache = cache;
  return { photos: photosRemoved, cache: cacheRemoved };
}

/**
 * 依本機現況決定要載入哪些伺服器檔案。
 * 已用 serverFileId（加大小或雜湊）認得的錄音／照片不重複下載；錄音預設不在打開時急著抓（audiosNeeded 僅供需要時下載）。
 */
export function planCollabHydrate(p, meeting, { pendingAudio = false } = {}) {
  if (p && meeting) backfillSharedMarks(p, meeting);
  const { audios, photos } = filesByKind(meeting);
  const photosToImport = photos.filter(f => f.id && !isMediaCached(p, f));
  const audiosNeeded = audios.filter(f => f.id && !isMediaCached(p, f));
  // 不再打開就下載錄音：即使本機還沒處理過，也只標記「尚未快取」，留給「用這段錄音整理」或播放時再抓。
  const audioToImport = null;
  return {
    audioToImport,
    audiosNeeded,
    photosToImport,
    audioCount: audios.length,
    photoCount: photos.length,
    skippedAudio: audios.length - audiosNeeded.length,
    skippedPhotos: photos.length - photosToImport.length,
    hasOutlineOnServer: !!(meeting && meeting.outline && String(meeting.outline.text || meeting.outline).trim()),
    pendingAudio: !!pendingAudio,
  };
}

export function summarizeHydrate(result, plan) {
  const bits = [];
  if (result && result.photos) bits.push(`照片 ${result.photos} 張`);
  if (result && (result.audioPending || result.audio)) bits.push('錄音 1 段');
  if (!bits.length) return '';
  return '已從伺服器載入' + bits.join('與');
}

/**
 * 寫入尚未快取的照片並標記 serverFileId。錄音不在這裏下載，避免每次打開都抓一整段。
 * 注入 downloadFile / addPhoto / saveProject，方便單元測試。
 */
export async function applyCollabHydrate(p, plan, { downloadFile, addPhoto, saveProject } = {}) {
  const result = { photos: 0, audioPending: false, saved: false, deduped: false };
  if (!p || !plan) return result;
  const dedupe = dedupeLocalMedia(p);
  if (dedupe.photos || dedupe.cache) result.deduped = true;
  for (const f of plan.photosToImport || []) {
    if (isMediaCached(p, f)) continue;
    if (!downloadFile || !addPhoto) break;
    const blob = await downloadFile(f);
    const file = typeof File === 'function'
      ? new File([blob], f.name || '照片', { type: f.mime || (blob && blob.type) || 'image/jpeg' })
      : { name: f.name || '照片', type: f.mime || 'image/jpeg', blob };
    const ent = await addPhoto(p, file);
    if (ent) {
      ent.serverFileId = f.id;
      if (f.size) ent.size = f.size;
    }
    result.photos++;
  }
  if ((result.photos || result.deduped) && saveProject) {
    await saveProject(p);
    result.saved = true;
  }
  return result;
}

export async function linkOrCreateLocal(list, meeting, { createProject, saveProject, today }) {
  let local = findLinkedProject(list, meeting.id);
  let created = false;
  if (!local) {
    local = await createProject({
      name: meeting.title || '未命名聚會',
      date: meeting.date || today || '',
      type: meeting.type || 'message',
      note: meeting.note || '',
      content: meeting.content || '',
    });
    local.serverId = meeting.id;
    created = true;
  }
  applyMeetingMeta(local, meeting);
  backfillSharedMarks(local, meeting);
  dedupeLocalMedia(local);
  if (saveProject) await saveProject(local);
  return { local, created };
}
