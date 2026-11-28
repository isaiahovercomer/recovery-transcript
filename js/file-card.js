import { forgetCachedMedia } from './collab-hydrate.js';
// 公開協作檔案卡片：刪除權限、上傳入口文案。叉叉用 ✕，不用十字架或加號。

/** 卡片右上角刪除叉叉（X 形，不是十字架或加號） */
export const FILE_X = '✕';

/**
 * 與後端 canEditContent 一致：已核准且（公開協作的任何人，或場次建立者／管理者）可刪。
 * 這比「僅上傳者、建立者、管理者」更寬，公開協作場次裏已核准的配搭者都可以刪任何檔。
 */
export function canDeleteSharedFile(user, meeting) {
  if (!user || user.status !== 'approved' || !meeting) return false;
  if (user.role === 'admin') return true;
  if (meeting.ownerId && meeting.ownerId === user.id) return true;
  if (meeting.mine) return true;
  return !!meeting.public;
}

export function canUploadSharedFiles(user, meeting) {
  return canDeleteSharedFile(user, meeting);
}

export function audioUploadLabel(count) {
  return Number(count) > 0 ? '再上傳一段錄音' : '上傳錄音';
}

export function photoUploadLabel(count) {
  return Number(count) > 0 ? '再上傳一張照片' : '上傳照片';
}

export function reuploadLabel(kind) {
  return kind === 'photo' ? '重新上傳照片' : '重新上傳錄音';
}

export function shareFilesIntro() {
  return '這裏可以上傳多段錄音和多張照片，已有檔案時仍可再傳。也可把檔案拖到這裏。若要換檔，先按右上角 ✕ 刪除，再選新檔。';
}

export function unsyncLocalAfterRemoteDelete(p, file) {
  if (!p || !file) return false;
  let changed = false;
  const a = p.audio;
  if (a && a.serverFileId && a.serverFileId === file.id) {
    a.serverFileId = '';
    a.shareConfirmed = false;
    a.cloudSyncToken = '';
    changed = true;
  }
  if (a && a.cloud && a.cloud.fileId === file.id) { // 原檔直傳的錄音：雲端的檔案被刪了，本機原檔還在，可以按「繼續上傳」重傳
    Object.assign(a.cloud, { state: 'paused', fileId: '', uploadId: '', sent: 0, error: '' });
    a.whole = null;
    changed = true;
  }
  if (a && a.origServerFileId && a.origServerFileId === file.id) {
    a.origServerFileId = '';
    a.origShareConfirmed = false;
    changed = true;
  }
  for (const ph of p.photos || []) {
    if (ph.serverFileId === file.id) {
      ph.serverFileId = '';
      ph.cloudSyncToken = '';
      changed = true;
    }
  }
  if (forgetCachedMedia(p, file.id)) changed = true;
  return changed;
}
