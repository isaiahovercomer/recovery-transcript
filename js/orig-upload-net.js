// 原檔直傳的瀏覽器端接線：XHR 分片上傳（含停滯偵測）、取回本機原檔、雜湊、完成後標記雲端檔案。
import { api, authHeader, API } from './auth.js';
import { blobs, projects } from './store.js';
import { maybeSha256 } from './audio-share.js';
import { waitForNetwork, cancelledError } from './net-resume.js';
import { markAudioSynced, markOrigAudioSynced } from './cloud-sync.js';
import { applySourceMarks } from './collab-hydrate.js';
import { runOriginalUpload, isUploading, stopAndWait } from './orig-upload.js';
import { createWakeLock } from './wake-lock.js';

const STALL_MS = 45000; // 這麼久沒有任何上傳進度就視為卡住，中止後由外層重試
const BACK_MS = 6000;   // 畫面回到前景時，若超過這麼久沒進度，立刻中止重試（手機切回來後連線常已失效）

/** 傳一個片段。進度停滯、網路錯誤皆以暫時性錯誤丟出，由外層等待後續傳。 */
export function xhrPutPart(path, blob, { onProgress, signal, stallMs = STALL_MS } = {}) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(cancelledError('已暫停上傳'));
    const x = new XMLHttpRequest();
    let last = Date.now(), watch = 0, settled = false;
    const cleanup = () => {
      clearInterval(watch);
      if (signal) signal.removeEventListener('abort', onAbort);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVis);
    };
    const end = fn => v => { if (settled) return; settled = true; cleanup(); fn(v); };
    const ok = end(resolve), bad = end(reject);
    const onAbort = () => { try { x.abort(); } catch { /* 已結束 */ } bad(cancelledError('已暫停上傳')); };
    const onVis = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible' && Date.now() - last > BACK_MS) {
        try { x.abort(); } catch { /* 已結束 */ }
        bad(Object.assign(new Error('回到畫面，重新連線續傳'), { network: true, timeout: true }));
      }
    };
    x.open('PUT', API + path);
    for (const [k, v] of Object.entries({ ...authHeader(), 'content-type': 'application/octet-stream' })) x.setRequestHeader(k, v);
    x.upload.onprogress = e => { last = Date.now(); onProgress && onProgress(e.loaded); };
    x.onload = () => {
      let d = {}; try { d = JSON.parse(x.responseText || '{}'); } catch { /* 非 JSON */ }
      if (x.status >= 200 && x.status < 300) return ok(d);
      const e = new Error((d.error && d.error.message) || 'HTTP ' + x.status); e.status = x.status; bad(e);
    };
    x.onerror = () => bad(Object.assign(new Error('網路連線中斷'), { network: true }));
    x.ontimeout = () => bad(Object.assign(new Error('連線逾時'), { network: true, timeout: true }));
    x.onabort = () => bad(Object.assign(new Error('連線中斷'), { network: true }));
    watch = setInterval(() => {
      if (Date.now() - last > stallMs) { try { x.abort(); } catch { /* 已結束 */ } bad(Object.assign(new Error('上傳停滯，重新連線續傳'), { network: true, timeout: true })); }
    }, 5000);
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVis);
    x.send(blob);
  });
}

/** 取回本機的原始檔：這次開啟期間的檔案、這台裝置存的原檔，或網頁錄音的原始錄音 */
export async function getOriginalFile(p) {
  const a = p && p.audio;
  if (!a) return null;
  const want = a.cloud && a.cloud.size;
  const wrap = (b, name) => (b instanceof File ? b : new File([b], name || a.origName || a.name || '錄音', { type: b.type || a.origMime || (a.cloud && a.cloud.mime) || '' }));
  if (p._wholeFile && (!want || p._wholeFile.size === want)) return p._wholeFile;
  const keys = [a.origKey, p.recording && p.recording.key].filter(Boolean);
  for (const k of keys) {
    let b = null;
    try { b = await blobs.get(k); } catch { b = null; }
    if (b && (!want || b.size === want)) { const f = wrap(b); p._wholeFile = f; return f; }
  }
  return null;
}

/** 開始或接續上傳；回傳 Promise（上傳完成才結束）。畫面由 onUploadState 取得進度。 */
export function startCloudUpload(p, { ensureMeeting, signal } = {}) {
  const fresh = !isUploading(p.id);
  // 上傳期間盡量不讓螢幕自動鎖定（回到前景時再申請）；切到別的 App 時瀏覽器會自行釋放
  const wake = fresh ? createWakeLock() : null;
  const onVis = () => { if (wake) wake.onVisibilityChange(document.visibilityState, true).catch(() => {}); };
  if (wake && typeof document !== 'undefined') { wake.request().catch(() => {}); document.addEventListener('visibilitychange', onVis); }
  const run = runOriginalUpload(p, {
    api,
    signal,
    putPart: xhrPutPart,
    getFile: getOriginalFile,
    hash: (file, onP) => maybeSha256(file, onP),
    ensureMeeting: async pj => { await ensureMeeting(pj, { public: !!pj.collab }); },
    save: pj => projects.save(pj),
    waitOnline: (sig, tries) => waitForNetwork({ signal: sig, backoff: Math.min(30000, 2000 * Math.pow(1.6, Math.max(0, tries - 1))), settle: 800 }),
    onDone: async (pj, remote) => {
      markAudioSynced(pj, remote);
      markOrigAudioSynced(pj, remote);
      applySourceMarks(pj.audio, { serverFileId: remote.id, serverSize: Number(remote.size) || 0, serverSha256: remote.sha256 || '' });
      pj.audio.origName = remote.name || pj.audio.origName;
    },
  });
  if (wake) {
    const stop = () => { try { document.removeEventListener('visibilitychange', onVis); } catch { /* 無畫面環境 */ } wake.release().catch(() => {}); };
    run.then(stop, stop);
  }
  return run;
}

/** 換掉或移除錄音：停止上傳，並盡量把還沒合併的雲端上傳工作中止（已完成的檔案不動） */
export async function abandonCloudUpload(p) {
  await stopAndWait(p.id);
  const c = p && p.audio && p.audio.cloud;
  if (c && c.uploadId && !c.fileId && c.meetingId) {
    try { await api('/meetings/' + encodeURIComponent(c.meetingId) + '/uploads/' + encodeURIComponent(c.uploadId), { method: 'DELETE' }); } catch { /* 之後由後端清理 */ }
  }
}
