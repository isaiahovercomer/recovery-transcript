// 0.51.0：按需載入的功能模組（background）
import { projects, blobs } from './store.js';
import { applyShareMode, pushMeta, uploadMeetingFile, pullMeta, ensureMeeting } from './collab.js';
import { api } from './auth.js';
import { runShareAudioUploads } from './audio-share.js';
import { markAudioSynced, markOrigAudioSynced, markPhotoSynced } from './cloud-sync.js';
import { shouldHoldWorkPush, decideWorkSync, tryMergeRemote, isWorkDirty, pushProjectWork, applyWorkToProject } from './collab-work.js';
import { isTransientNetError } from './net-resume.js';
import { current, uploads } from './app.js';
import { needsResume } from './orig-upload.js';
import { startCloudUpload } from './orig-upload-net.js';
import { startServerPipeline } from './audio.js';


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
export { runQueuedItem };
