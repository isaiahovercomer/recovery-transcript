// 打開公開協作聚會時，把伺服器上已有的錄音／照片載入本機（不覆蓋已有內容、不重複建立）。
// 綱要與逐字稿目前不會同步到後端，此模組也不會假裝把它們載下來。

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

/**
 * 依本機現況決定要載入哪些伺服器檔案。
 * 已有錄音不覆蓋；已用 serverFileId 對過的照片不重複加入。
 */
export function planCollabHydrate(p, meeting, { pendingAudio = false } = {}) {
  const { audios, photos } = filesByKind(meeting);
  const haveIds = new Set((p && p.photos || []).map(ph => ph && ph.serverFileId).filter(Boolean));
  const photosToImport = photos.filter(f => f.id && !haveIds.has(f.id));
  const audioToImport = (p && p.audio) || pendingAudio ? null : (audios[0] || null);
  return {
    audioToImport,
    photosToImport,
    audioCount: audios.length,
    photoCount: photos.length,
    skippedAudio: !!(audios.length && ((p && p.audio) || pendingAudio)),
    skippedPhotos: photos.length - photosToImport.length,
    hasOutlineOnServer: !!(meeting && meeting.outline && String(meeting.outline.text || meeting.outline).trim()),
  };
}

export function summarizeHydrate(result, plan) {
  const bits = [];
  if (result && result.photos) bits.push(`照片 ${result.photos} 張`);
  if (result && (result.audioPending || result.audio)) bits.push('錄音 1 段');
  if (!bits.length) return '';
  let s = '已從伺服器載入' + bits.join('與');
  if (plan && !plan.hasOutlineOnServer) s += '。綱要與逐字稿沒有存在伺服器，仍在原作者的裝置上';
  return s;
}

/**
 * 寫入照片並回傳結果。錄音只回傳待處理的檔案描述，由呼叫端下載後交給本機處理流程，避免覆蓋已有錄音。
 * 注入 downloadFile / addPhoto / saveProject，方便單元測試。
 */
export async function applyCollabHydrate(p, plan, { downloadFile, addPhoto, saveProject } = {}) {
  const result = { photos: 0, audioPending: false, saved: false };
  if (!p || !plan) return result;
  for (const f of plan.photosToImport || []) {
    if (!downloadFile || !addPhoto) break;
    const blob = await downloadFile(f);
    const file = typeof File === 'function'
      ? new File([blob], f.name || '照片', { type: f.mime || (blob && blob.type) || 'image/jpeg' })
      : { name: f.name || '照片', type: f.mime || 'image/jpeg', blob };
    const ent = await addPhoto(p, file);
    if (ent) ent.serverFileId = f.id;
    result.photos++;
  }
  if (result.photos && saveProject) {
    await saveProject(p);
    result.saved = true;
  }
  if (plan.audioToImport) result.audioPending = true;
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
  if (saveProject) await saveProject(local);
  return { local, created };
}
