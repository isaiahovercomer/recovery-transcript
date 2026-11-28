// 分享錄音時記錄原檔／壓縮後大小與時長，上傳後核對伺服器回傳，避免被誤以為檔案截斷或遺失。
import { fmtTime } from './text.js';
import { sha256HexStream } from './sha256-stream.js';

export const OPUS_SHARE_BITRATE = 20_000;
export const HASH_MAX = 600 * 1024 * 1024; // 分批在 Worker 計算，不卡畫面；原檔直傳最大 512MB
export const ORIG_KEY_SUFFIX = ':orig';

function bytes(n) {
  n = Number(n) || 0;
  if (n < 1024) return n + ' B';
  if (n < 1048576) return (n / 1024).toFixed(0) + ' KB';
  if (n < 1073741824) return (n / 1048576).toFixed(1) + ' MB';
  return (n / 1073741824).toFixed(2) + ' GB';
}

export function origBlobKey(projectId) {
  return String(projectId || '') + ORIG_KEY_SUFFIX;
}

export function compressionRatio(origSize, procSize) {
  const o = Number(origSize), p = Number(procSize);
  if (!(o > 0) || !(p >= 0)) return null;
  return p / o;
}

export function compressionLabel(origSize, procSize) {
  const r = compressionRatio(origSize, procSize);
  if (r == null) return '';
  const pct = Math.max(1, Math.round(r * 100));
  return `由 ${bytes(origSize)} 壓縮，約 ${pct}%`;
}

/** 卡片上的大小與時長；有原檔大小時標明壓縮比例，避免只看到較小的壓縮檔。 */
export function fileSizeDurationText({ size, origSize, duration, compressed } = {}) {
  const parts = [];
  if (duration > 0) parts.push('長 ' + fmtTime(duration));
  parts.push(bytes(size || 0));
  if (compressed && origSize > 0 && origSize > (size || 0)) parts.push('（' + compressionLabel(origSize, size) + '）');
  return parts.join('・');
}

/** 本機處理後顯示：原檔大小／壓縮後大小／時長。 */
export function localAudioStatsText(audio) {
  if (!audio) return '';
  const orig = Number(audio.origSize || audio.size || 0);
  const proc = Number(audio.procSize || 0);
  const dur = Number(audio.duration || 0);
  const bits = [];
  if (proc > 0 && orig > proc) {
    bits.push('原檔 ' + bytes(orig));
    bits.push('壓縮後 ' + bytes(proc) + '（約 ' + Math.max(1, Math.round(proc / orig * 100)) + '%）');
  } else if (orig > 0) {
    bits.push(bytes(orig));
  }
  if (dur > 0) bits.push(fmtTime(dur));
  if (audio.chunks && audio.chunks.length) bits.push(audio.chunks.length + ' 段');
  return bits.join('・');
}

export function compressReassureText(audio) {
  if (!audio) return '';
  const orig = Number(audio.origSize || audio.size || 0);
  const proc = Number(audio.procSize || 0);
  const dur = Number(audio.duration || 0);
  if (!(proc > 0 && orig > proc && dur > 0)) return '';
  return `壓縮後會上傳 ${bytes(proc)}（原檔 ${bytes(orig)}），時長 ${fmtTime(dur)}，與原檔相同；不是檔案被截斷。`;
}

export function expectedOpusBytes(durationSec, bitrate = OPUS_SHARE_BITRATE) {
  const d = Number(durationSec), b = Number(bitrate);
  if (!(d > 0) || !(b > 0)) return 0;
  return Math.round(d * b / 8);
}

export function isPlausibleOpusSize(size, durationSec, bitrate = OPUS_SHARE_BITRATE) {
  const exp = expectedOpusBytes(durationSec, bitrate);
  const n = Number(size);
  if (!(exp > 0) || !(n > 0)) return false;
  return n >= exp * 0.7 && n <= exp * 1.3;
}

export function uploadQuery({ duration, origSize } = {}) {
  const q = [];
  const d = Number(duration);
  if (d > 0 && d < 86400) q.push('duration=' + (Math.round(d * 10) / 10));
  const o = Number(origSize);
  if (Number.isFinite(o) && o > 0) q.push('origSize=' + Math.round(o));
  return q.length ? '?' + q.join('&') : '';
}

export function verifyUploadReceipt({ localSize, localHash = '', remote } = {}) {
  if (!remote || remote.size == null || remote.size === '') {
    return { ok: false, reason: 'missing', localSize, remoteSize: null };
  }
  if (Number(remote.size) !== Number(localSize)) {
    return { ok: false, reason: 'size', localSize: Number(localSize), remoteSize: Number(remote.size) };
  }
  const rh = String(remote.sha256 || '').trim().toLowerCase();
  const lh = String(localHash || '').trim().toLowerCase();
  if (lh && rh && rh !== lh) {
    return { ok: false, reason: 'hash', localHash: lh, remoteHash: rh };
  }
  return { ok: true, reason: lh && rh ? 'size-hash' : 'size' };
}

export function receiptMismatchMessage(check, { retrying = false } = {}) {
  if (!check || check.ok) return '';
  if (retrying) return '上傳後的檔案與本機不符，正在重新上傳…';
  if (check.reason === 'hash') return '伺服器上的檔案內容與本機不符，本機原檔仍保留，請再試一次。';
  if (check.reason === 'size') {
    return `伺服器上的檔案大小（${bytes(check.remoteSize)}）與本機（${bytes(check.localSize)}）不符，本機原檔仍保留，請再試一次。`;
  }
  return '伺服器沒有回傳檔案大小，本機原檔仍保留，請再試一次。';
}

export async function sha256Hex(data, opts = {}) {
  return sha256HexStream(data, opts);
}

const WORKER_MIN = 256 * 1024;

function sha256InWorker(file, onProgress) {
  return new Promise((res, rej) => {
    const w = new Worker(new URL('./sha256-worker.js', import.meta.url), { type: 'module' });
    const id = Math.random().toString(36).slice(2);
    const t = setTimeout(() => { try { w.terminate(); } catch {} rej(new Error('核對檔案逾時')); }, 5 * 60 * 1000);
    const finish = fn => ev => { clearTimeout(t); try { w.terminate(); } catch {} fn(ev); };
    w.onmessage = ev => {
      const m = ev && ev.data || {};
      if (m.id !== id) return;
      if (m.type === 'progress' && onProgress) onProgress(m.done, m.total);
      else if (m.type === 'done') finish(() => res(m.hex))();
      else if (m.type === 'error') finish(() => rej(new Error(m.message || '核對檔案失敗')))();
    };
    w.onerror = finish(e => rej(e && e.message ? e : new Error('核對檔案失敗')));
    w.postMessage({ id, file });
  });
}

export async function maybeSha256(file, onProgress) {
  if (!file || !(file.size > 0) || file.size > HASH_MAX) return '';
  const progress = typeof onProgress === 'function' ? (done, total) => onProgress(done, total) : undefined;
  const isBlob = typeof Blob !== 'undefined' && file instanceof Blob;
  if (isBlob && file.size > WORKER_MIN && typeof Worker === 'function') {
    try { return await sha256InWorker(file, progress); } catch { /* 改在本執行緒分段計算 */ }
  }
  return sha256Hex(file, { onProgress: progress });
}

export function shouldKeepOriginal(p) {
  const a = p && p.audio;
  if (!a || !a.origKey) return false;
  if (p.recording && a.origKey === p.recording.key) return true;
  if (!a.shareConfirmed) return true;
  if (a.uploadOriginal && !a.origShareConfirmed) return true;
  return false;
}

export async function releaseOrigIfConfirmed(p, blobStore) {
  const a = p && p.audio;
  if (!a || !a.origKey) return false;
  if (p.recording && a.origKey === p.recording.key) return false;
  if (shouldKeepOriginal(p)) return false;
  if (blobStore && blobStore.remove) {
    try { await blobStore.remove(a.origKey); } catch { /* 本機空間不足時略過 */ }
  }
  a.origKey = '';
  return true;
}

export async function rememberOriginalAudio(p, file, blobStore) {
  if (!p || !p.audio || !file) return p;
  const recKey = file._recKey || (p.recording && p.recording.key) || '';
  let origKey = recKey;
  if (!origKey) {
    origKey = origBlobKey(p.id);
    if (blobStore && blobStore.put) await blobStore.put(origKey, file);
  }
  p.audio.origKey = origKey;
  p.audio.origSize = file.size;
  p.audio.origName = file.name || p.audio.name || '錄音';
  p.audio.origMime = file.type || p.audio.origMime || '';
  p.audio.shareConfirmed = false;
  p.audio.origShareConfirmed = false;
  if (p.audio.procKey && blobStore && blobStore.get) {
    try {
      const b = await blobStore.get(p.audio.procKey);
      p.audio.procSize = b && b.size ? b.size : (p.audio.procSize || 0);
    } catch { /* 稍後再讀 */ }
  } else if (!p.audio.procKey) {
    p.audio.procSize = 0;
  }
  return p;
}

/** 要上傳到公開協作的錄音工作：預設只傳壓縮檔，勾選才再傳原檔。 */
export function shareAudioJobs(p) {
  const a = p && p.audio;
  const jobs = [];
  if (!a) return jobs;
  if (a.procKey) {
    jobs.push({
      role: 'compressed',
      key: a.procKey,
      name: String(a.name || '錄音').replace(/\.[^.]+$/, '') + '（壓縮）.ogg',
      mime: 'audio/ogg',
      duration: a.duration || 0,
      origSize: a.origSize || a.size || 0,
    });
    if (a.uploadOriginal && a.origKey && !a.origShareConfirmed) {
      jobs.push({
        role: 'original',
        key: a.origKey,
        name: a.origName || a.name || '錄音',
        mime: a.origMime || '',
        duration: a.duration || 0,
        origSize: 0,
      });
    }
    return jobs;
  }
  const key = a.origKey || (p.recording && p.recording.key) || '';
  if (key || p._wholeFile) {
    jobs.push({
      role: 'original',
      key: key || '',
      viaWhole: !key && !!p._wholeFile,
      name: a.origName || a.name || '錄音',
      mime: a.origMime || '',
      duration: a.duration || 0,
      origSize: 0,
    });
  }
  return jobs;
}

export async function fileFromShareJob(p, job, { blobs, FileCtor, wholeFile } = {}) {
  const MakeFile = FileCtor || (typeof File !== 'undefined' ? File : null);
  if (!job) return null;
  if (job.viaWhole && (wholeFile || (p && p._wholeFile))) {
    const f = wholeFile || p._wholeFile;
    return MakeFile ? new MakeFile([f], job.name || f.name, { type: job.mime || f.type || '' }) : f;
  }
  if (!job.key || !blobs || !blobs.get || !MakeFile) return null;
  const blob = await blobs.get(job.key);
  if (!blob) return null;
  const file = new MakeFile([blob], job.name || '錄音', { type: job.mime || blob.type || 'application/octet-stream' });
  if (job.duration > 0) file._duration = job.duration;
  return file;
}

export async function runShareAudioUploads(p, deps = {}) {
  const {
    uploadMeetingFile, blobs, FileCtor, saveProject, onProgress,
    markCompressed, markOriginal,
  } = deps;
  if (p && p.audio && p.audio.cloud) return []; // 原檔直傳的錄音由 orig-upload 負責，這裏不重複上傳
  const jobs = shareAudioJobs(p);
  if (!jobs.length) throw new Error('錄音檔已不在這台裝置，請重新選擇或錄製');
  if (!p.serverId) throw Object.assign(new Error('連線不穩，連不上後端'), { network: true });
  const uploaded = [];
  for (const job of jobs) {
    const file = await fileFromShareJob(p, job, { blobs, FileCtor, wholeFile: p._wholeFile });
    if (!file) throw new Error('錄音檔已不在這台裝置，請重新選擇或錄製');
    const out = await uploadMeetingFile(p.serverId, file, 'audio', onProgress, job.duration || 0, {
      origSize: job.origSize || 0,
    });
    if (!out) throw new Error('上傳沒有回傳結果');
    if (job.role === 'compressed') {
      p.audio.shareConfirmed = true;
      if (typeof markCompressed === 'function') markCompressed(p, out);
    } else {
      p.audio.origShareConfirmed = true;
      p.audio.origServerFileId = out.id;
      if (typeof markOriginal === 'function') markOriginal(p, out);
    }
    uploaded.push({ job, out });
  }
  await releaseOrigIfConfirmed(p, blobs);
  if (typeof saveProject === 'function') await saveProject(p);
  return uploaded;
}

export function uploadSuccessText(uploaded) {
  if (!uploaded || !uploaded.length) return '錄音已分享給一起配搭的人';
  const bits = uploaded.map(({ job, out }) => {
    const size = out && out.size != null ? out.size : 0;
    const dur = out && out.duration > 0 ? out.duration : (job.duration || 0);
    if (job.role === 'compressed') {
      const orig = job.origSize || 0;
      const ratio = orig > size && size > 0 ? `，${compressionLabel(orig, size)}` : '';
      return `壓縮檔 ${bytes(size)}${dur > 0 ? '、長 ' + fmtTime(dur) : ''}${ratio}`;
    }
    return `原始檔 ${bytes(size)}`;
  });
  return '已分享給一起配搭的人：' + bits.join('；') + '。伺服器大小與本機相符。';
}
