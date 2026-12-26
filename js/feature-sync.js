// 0.51.0：登入、有待同步資料或開啟聚會時才載入的背景同步。
import { api, currentUser } from './auth.js';
import { projects, syncQueue } from './store.js';
import { configureWorkSync, scheduleWorkPush, flushWorkPushes } from './collab-work.js';
import { enqueueSync, configureOfflineSync, startOfflineSyncListeners, pendingCategoryCount, getMemoryQueue } from './offline-sync.js';
import { setCloudSyncError } from './cloud-sync.js';
import { isTransientNetError, errorSetsOfflineBanner } from './net-resume.js';
import { isNetworkError } from './friendly-error.js';
import { toast, setNetBanner, clearStaleOfflineBanner } from './ui.js';
import { refreshMountedCloudBars, startBackgroundWorkSync } from './collab.js';
import { setLiveHost, bootLive } from './live-seg.js';
import { cloudReady } from './orig-upload.js';
import { trace } from './trace.js';
import { current, runQueuedItem, autoTranscribe } from './app.js';
import { runtime } from './runtime-state.js';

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


setLiveHost({ getProject: pid => (current && current.id === pid ? current : null), trace, onFailed: async pj => { if (cloudReady(pj)) await autoTranscribe(pj); } });
bootLive();
const apiSync = { scheduleWorkPush, flushWorkPushes, startBackgroundWorkSync, refreshMountedCloudBars };
runtime.sync = apiSync;
export { scheduleWorkPush, flushWorkPushes, startBackgroundWorkSync, refreshMountedCloudBars };
