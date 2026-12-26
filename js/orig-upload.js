import { runtime as __runtime } from './runtime-state.js';
// 原檔直傳：錄音不再先在手機上壓縮，直接把原始檔分片續傳到雲端（R2），
// 之後由後端取用原檔做逐字稿。手機切到別的 App、斷線、重新整理都只是暫停，回來從最後一個完成的片段接著傳。
// 本檔只放與畫面無關的邏輯（可單元測試）；網路與儲存由呼叫端注入。
import { isTransientNetError } from './net-resume.js';
import { verifyUploadReceipt, receiptMismatchMessage } from './audio-share.js';

export const ORIG_MAX = 512 * 1024 * 1024; // 與後端單檔上限相同
const PART_DEFAULT = 8 * 1024 * 1024;
const MAX_STALL_FAILS = 6; // 連續這麼多次完全沒有進展才停下來等人按「繼續」
const NO_GEMINI = /\.(wma|amr|3gp|3gpp|ra|rm)$/i;

/** 這個檔要走原檔直傳，還是（高品質降噪／檔案太大／AI 不支援的格式）改在本機處理。 */
export function chooseAudioRoute({ file, hq = false, max = ORIG_MAX } = {}) {
  if (!file) return { mode: 'none' };
  if (hq) return { mode: 'local', reason: '' };
  if (!(file.size > 0)) return { mode: 'none', reason: '檔案是空的' };
  if (file.size > max) return { mode: 'local', reason: `這個檔案超過 ${Math.round(max / 1048576)}MB，無法直接上傳原檔，改在這台裝置壓縮（處理時請留在畫面）。` };
  if (NO_GEMINI.test(file.name || '')) return { mode: 'local', reason: '這個格式 AI 無法直接辨識，改在這台裝置轉檔壓縮（處理時請留在畫面）。' };
  return { mode: 'original', reason: '' };
}

export function newCloud(file, { name } = {}) {
  return {
    state: 'uploading', meetingId: '', uploadId: '', fileId: '', partSize: PART_DEFAULT,
    size: file.size, name: name || file.name || '錄音', mime: file.type || '',
    sent: 0, sha256: '', error: '', startedAt: Date.now(), updatedAt: Date.now(),
  };
}

export const cloudReady = p => !!(p && p.audio && p.audio.cloud && p.audio.cloud.state === 'done' && p.audio.cloud.fileId);
export const cloudPending = p => !!(p && p.audio && p.audio.cloud && p.audio.cloud.state !== 'done');
export const cloudPercent = c => (c && c.size > 0 ? Math.max(0, Math.min(100, Math.floor((c.sent || 0) / c.size * 100))) : 0);

export function cloudStatusText(c) {
  if (!c) return '';
  const pct = cloudPercent(c);
  switch (c.state) {
    case 'done': return '原檔已存在雲端，大小已核對';
    case 'verifying': return '已傳完，正在核對雲端的檔案…';
    case 'waiting': return `網路中斷，已傳 ${pct}%（恢復後自動續傳）`;
    case 'paused': return `已暫停在 ${pct}%。按「繼續上傳」會從這裏接著傳`;
    case 'cancelled': return '已取消上傳。本機原檔仍保留：按「重新上傳」從頭再傳，或換一個錄音檔。';
    case 'error': return c.error ? c.error : `上傳中斷在 ${pct}%，按「繼續上傳」再試`;
    default: return `正在上傳原檔… ${pct}%`;
  }
}

/** 逐段續傳要補哪幾片：伺服器已收到、且大小對的就跳過 */
export function missingParts(size, partSize, have = []) {
  const total = Math.max(1, Math.ceil(size / partSize));
  const got = new Map((have || []).map(x => [Number(x.partNumber), Number(x.size)]));
  const out = [];
  for (let n = 1; n <= total; n++) {
    const want = n < total ? partSize : size - partSize * (total - 1);
    if (got.get(n) !== want) out.push(n);
  }
  return { total, missing: out };
}

function fail(msg, extra) { return Object.assign(new Error(msg), { fatal: true }, extra); }
const aborted = signal => !!(signal && signal.aborted);
const cancelledErr = () => Object.assign(new Error('已暫停上傳'), { cancelled: true, stopped: true, name: 'AbortError' });
const REASSURE = '本機原檔仍保留。';

const running = new Map();
const listeners = new Map();
export function onUploadState(projectId, fn) {
  const set = listeners.get(projectId) || new Set();
  set.add(fn); listeners.set(projectId, set);
  return () => { set.delete(fn); };
}
function emit(p) {
  const set = listeners.get(p.id);
  if (!set) return;
  for (const fn of [...set]) { try { fn(p.audio && p.audio.cloud, p); } catch { /* 畫面已離開 */ } }
}
export const isUploading = id => running.has(id);
export function stopOriginalUpload(id) { const r = running.get(id); if (r) r.abort(); }
/** 停止並等它真的結束（換掉錄音、移除錄音之前用，避免舊的上傳回頭改到新的資料） */
export async function stopAndWait(id) {
  const r = running.get(id);
  if (!r) return;
  r.abort();
  try { await r.promise; } catch { /* 已暫停 */ }
}

/**
 * 跑一次完整的原檔上傳（含斷線等待與自動續傳）。同一場聚會同時只會有一個在跑。
 * d: { api, putPart(path, blob, {onProgress, signal}), getFile(), hash(file, onProgress), ensureMeeting(p),
 *      save(p), waitOnline(signal, tries), onDone(p, remote), signal }
 */
export function runOriginalUpload(p, d) {
  const hit = running.get(p.id);
  if (hit) return hit.promise;
  const ctl = new AbortController();
  if (d.signal) {
    if (d.signal.aborted) ctl.abort(); else d.signal.addEventListener('abort', () => ctl.abort(), { once: true });
  }
  const promise = (async () => {
    try { return await drive(p, { ...d, signal: ctl.signal }); }
    finally { running.delete(p.id); emit(p); }
  })();
  running.set(p.id, { promise, abort: () => ctl.abort() });
  return promise;
}

async function setState(p, d, state, error = '') {
  const c = p.audio.cloud;
  c.state = state; c.error = error; c.updatedAt = Date.now();
  emit(p);
  if (state !== 'uploading') { try { await d.save(p); } catch { /* 稍後再存 */ } }
}

async function drive(p, d) {
  const c = p.audio.cloud;
  const ref = { hashP: null };
  let fails = 0, best = c.sent || 0;
  for (;;) {
    if (aborted(d.signal)) { await setState(p, d, 'paused'); throw cancelledErr(); }
    try {
      return await pass(p, d, ref);
    } catch (e) {
      if (aborted(d.signal) || (e && (e.cancelled || e.name === 'AbortError'))) { await setState(p, d, 'paused'); throw cancelledErr(); }
      if (e && e.restart) { c.uploadId = ''; c.sent = 0; best = 0; continue; }
      const transient = !(e && e.fatal) && isTransientNetError(e, {});
      if (!transient) {
        await setState(p, d, 'error', (e && e.message) || '上傳失敗');
        throw e;
      }
      if ((c.sent || 0) > best) { best = c.sent; fails = 0; }
      fails += 1;
      if (fails > MAX_STALL_FAILS) {
        await setState(p, d, 'error', `連續 ${MAX_STALL_FAILS} 次連不上，已停在 ${cloudPercent(c)}%。${REASSURE}按「繼續上傳」再試。`);
        throw e;
      }
      await setState(p, d, 'waiting', (e && e.message) || '連線不穩');
      try { await d.waitOnline(d.signal, fails); }
      catch { await setState(p, d, 'paused'); throw cancelledErr(); }
    }
  }
}

async function pass(p, d, ref) {
  const a = p.audio, c = a.cloud;
  const file = await d.getFile(p);
  if (!file) throw fail('原檔已不在這台裝置，無法接續上傳。請重新選擇同一個錄音檔。');
  if (file.size !== c.size) throw fail('這台裝置上的檔案大小與上次不同，請重新選擇錄音檔。');
  if (!p.serverId) {
    await setState(p, d, 'uploading');
    await d.ensureMeeting(p);
    await d.save(p);
  }
  const mid = p.serverId;
  c.meetingId = mid;
  const base = '/meetings/' + encodeURIComponent(mid);
  if (!ref.hashP) {
    ref.hashP = Promise.resolve().then(() => d.hash(file, null)).catch(() => '');
  }
  await setState(p, d, 'uploading');

  // 先問後端：這次上傳收到哪些片段（或已經合併成檔案：例如合併成功但回應沒收到）
  let have = [], remote = null;
  const resetUpload = () => { c.uploadId = ''; c.sent = 0; have = []; };
  if (c.uploadId) {
    try {
      const info = await d.api(`${base}/uploads/${encodeURIComponent(c.uploadId)}`);
      if (info.size && Number(info.size) !== file.size) resetUpload();
      else { have = info.parts || []; c.partSize = info.partSize || c.partSize || PART_DEFAULT; }
    } catch (e) {
      if (!(e && e.status === 404)) throw e;
      const m = await d.api(base);
      remote = ((m && m.files) || []).find(f => f.id === c.uploadId && f.kind === 'audio') || null;
      if (!remote) resetUpload();
    }
  }
  if (!remote) {
    if (!c.uploadId) {
      const st = await d.api(`${base}/uploads`, { method: 'POST', body: { kind: 'audio', name: c.name, mime: c.mime || 'audio/mpeg', size: file.size } });
      c.uploadId = st.uploadId; c.partSize = st.partSize || PART_DEFAULT; c.sent = 0;
      await d.save(p);
    }
    const { missing } = missingParts(file.size, c.partSize, have);
    c.sent = file.size - missing.reduce((n, k) => n + partBytes(file.size, c.partSize, k), 0);
    emit(p);
    await sendParts(p, d, file, base, missing);
    remote = await complete(p, d, file, base, ref);
  }
  return finish(p, d, file, base, remote, ref);
}

export function partBytes(size, partSize, n) {
  const total = Math.max(1, Math.ceil(size / partSize));
  return n < total ? partSize : size - partSize * (total - 1);
}

export const PART_CONCURRENCY = 4;   // 0.50.0：同時傳 4 片（以前一次一片）；手機網路的單一連線常跑不滿頻寬
const PART_RETRIES = 3;               // 單一片段的暫時性錯誤先在這裏重試（指數退避），還是不行才交給外層等網路
const SAVE_EVERY_MS = 2000;

/** 指數退避＋抖動：第 k 次重試前要等多久（毫秒） */
export function partBackoff(k, rnd = Math.random) { return Math.min(8000, 600 * Math.pow(2, k)) * (0.75 + rnd() * 0.5); }

async function sendParts(p, d, file, base, missing) {
  const c = p.audio.cloud;
  if (!missing.length) return;
  const conc = Math.max(1, Math.min(Number(d.concurrency) || PART_CONCURRENCY, missing.length));
  const retries = Math.max(1, Number(d.partRetries) || PART_RETRIES);
  const queue = [...missing];
  const inflight = new Map();          // 片段編號 → 這一片目前已送出的位元組
  let doneBytes = c.sent || 0;         // 已確認收到的位元組
  let firstErr = null, lastSave = Date.now();
  // 任何一片失敗就停掉其他片（外層會等網路後再從伺服器的清單接續）
  const ctl = new AbortController();
  const onOuter = () => ctl.abort();
  if (d.signal) { if (d.signal.aborted) ctl.abort(); else d.signal.addEventListener('abort', onOuter, { once: true }); }
  const report = () => {
    let fly = 0; for (const v of inflight.values()) fly += v;
    c.sent = Math.min(file.size, doneBytes + fly);
    emit(p);
  };
  const sleep = ms => new Promise(res => { const t = setTimeout(res, ms); ctl.signal.addEventListener('abort', () => { clearTimeout(t); res(); }, { once: true }); });
  const putOne = async n => {
    const from = (n - 1) * c.partSize;
    const to = Math.min(file.size, from + c.partSize);
    for (let k = 0; ; k++) {
      if (ctl.signal.aborted) throw cancelledErr();
      inflight.set(n, 0);
      try {
        await d.putPart(`${base}/uploads/${encodeURIComponent(c.uploadId)}?part=${n}`, file.slice(from, to), {
          signal: ctl.signal,
          onProgress: sent => { inflight.set(n, Math.min(sent, to - from)); report(); },
        });
        inflight.delete(n);
        doneBytes += to - from;
        report();
        return;
      } catch (e) {
        inflight.delete(n); report();
        if (ctl.signal.aborted || (e && (e.cancelled || e.name === 'AbortError'))) throw e;
        if (e && e.status === 404) throw Object.assign(new Error('上傳工作已失效，重新開始'), { restart: true });
        const transient = !(e && e.fatal) && (isTransientNetError(e, {}) || (e && e.status === 503));
        if (!transient || k >= retries - 1) throw e;
        await sleep(d.backoff ? d.backoff(k) : partBackoff(k));
      }
    }
  };
  const worker = async () => {
    while (queue.length && !firstErr) {
      const n = queue.shift();
      try { await putOne(n); }
      catch (e) { if (!firstErr) { firstErr = e; ctl.abort(); } return; }
      if (Date.now() - lastSave > SAVE_EVERY_MS) { lastSave = Date.now(); try { await d.save(p); } catch { /* 稍後再存 */ } }
    }
  };
  try {
    await Promise.all(Array.from({ length: conc }, worker));
  } finally {
    if (d.signal) d.signal.removeEventListener('abort', onOuter);
  }
  if (aborted(d.signal)) throw cancelledErr();
  if (firstErr) throw firstErr;
  c.sent = Math.min(file.size, doneBytes);
  emit(p);
  await d.save(p);
}

async function complete(p, d, file, base, ref) {
  const c = p.audio.cloud;
  const sha256 = await ref.hashP;
  if (aborted(d.signal)) throw cancelledErr();
  const body = {};
  if (p.audio.duration > 0) body.duration = p.audio.duration;
  if (sha256) { body.sha256 = sha256; c.sha256 = sha256; }
  return d.api(`${base}/uploads/${encodeURIComponent(c.uploadId)}/complete`, { method: 'POST', body });
}

async function finish(p, d, file, base, remote, ref) {
  const c = p.audio.cloud;
  c.sent = file.size;
  c.fileId = remote.id;
  await setState(p, d, 'verifying');
  const localHash = (await ref.hashP) || c.sha256 || '';
  const check = verifyUploadReceipt({ localSize: file.size, localHash, remote });
  if (!check.ok) {
    const msg = receiptMismatchMessage(check);
    // 雲端的檔案不對：清掉重傳（本機原檔仍在）
    try { await d.api(`${base}/files/${encodeURIComponent(c.fileId)}`, { method: 'DELETE' }); } catch { /* 留給使用者手動刪 */ }
    c.uploadId = ''; c.fileId = ''; c.sent = 0;
    throw fail(msg);
  }
  // 後端再從儲存空間讀一次算雜湊（盡力核對；暫時連不上不當成失敗）
  try {
    const v = await d.api(`${base}/files/${encodeURIComponent(c.fileId)}/verify`, { method: 'POST' });
    if (v && v.ok === false) {
      try { await d.api(`${base}/files/${encodeURIComponent(c.fileId)}`, { method: 'DELETE' }); } catch { /* 同上 */ }
      c.uploadId = ''; c.fileId = ''; c.sent = 0;
      throw fail('雲端檔案的內容核對不符，已清除；' + REASSURE + '請按「繼續上傳」重傳。');
    }
    if (v && v.sha256) c.sha256 = c.sha256 || v.sha256;
  } catch (e) {
    if (e && e.fatal) throw e;
    if (e && e.status === 404) throw fail('雲端找不到剛上傳的檔案，請按「繼續上傳」重傳。', {});
    /* 其他：核對服務暫時不可用，大小已核對，照常完成 */
  }
  if (typeof d.onDone === 'function') await d.onDone(p, remote);
  c.serverSize = Number(remote.size) || file.size;
  await setState(p, d, 'done');
  return remote;
}

/** 純邏輯：這個專案是否需要在畫面回來／上線時自動接續上傳 */
export function needsResume(p) {
  const c = p && p.audio && p.audio.cloud;
  if (!c || c.state === 'done' || c.state === 'cancelled') return false;   // 使用者自己取消的不自動接續
  if (c.state === 'error') return /連續|網路|連線/.test(c.error || '');
  return true;
}

/** 把後端的 Gemini 檔案狀態轉成進度文字 */
export function geminiProgressText(st) {
  if (!st) return '';
  if (st.status === 'done') return '原檔已備妥，可以開始辨識';
  if (st.status === 'error') return st.error || 'AI 備檔失敗';
  const pct = st.size > 0 ? Math.floor((st.sent || 0) / st.size * 100) : 0;
  return `雲端正在把原檔交給 AI… ${pct}%（不用留在畫面）`;
}

/** 依時間切成辨識區段（與原本整檔模式相同） */
export function wholeChunks(duration, chunkSec) {
  const n = Math.max(1, Math.ceil((duration || chunkSec) / chunkSec));
  return Array.from({ length: n }, (_, i) => ({ i, start: i * chunkSec, dur: Math.min(chunkSec, (duration || n * chunkSec) - i * chunkSec) }));
}

const ADOPT_KEYS = ['cloud', 'whole', 'serverFileId', 'serverSize', 'serverSha256', 'cloudSyncToken', 'shareConfirmed', 'origShareConfirmed', 'origServerFileId', 'origName'];
/** 另一份（正在上傳的）專案物件的雲端狀態，同步到畫面上這一份，避免之後存檔時蓋掉較新的進度 */
export function adoptUploadState(dst, src) {
  if (!dst || !src || dst === src || !dst.audio || !src.audio || !src.audio.cloud) return false;
  if (dst.audio.cloud && dst.audio.cloud.size !== src.audio.cloud.size) return false;
  for (const k of ADOPT_KEYS) {
    if (src.audio[k] === undefined) continue;
    dst.audio[k] = k === 'cloud' ? { ...src.audio.cloud } : src.audio[k];
  }
  return true;
}

/**
 * 舊流程留下來的錄音（整檔或壓縮分段）若已經分享到雲端，就直接拿雲端那份給後端做逐字稿，
 * 不再從這台裝置把錄音一段一段傳去辨識。已經有逐字稿結果的不動，避免改掉現有稿件。
 * 回傳 { fileId, size, sha256, compressed } 或 null。
 */
export function sharedOriginalOf(p) {
  const a = p && p.audio;
  if (!a || a.cloud || !p.serverId || !p.collab) return null;
  if (!(a.duration > 0)) return null;
  if (p.stages && Object.values(p.stages).some(list => Array.isArray(list) && list.some(x => x != null))) return null;
  if (p.jobs && Object.keys(p.jobs).length) return null;
  if (a.origServerFileId && a.origShareConfirmed) return { fileId: a.origServerFileId, size: a.size || 0, sha256: '', compressed: false };
  if (a.serverFileId && a.shareConfirmed) return { fileId: a.serverFileId, size: a.mode === 'whole' ? (a.serverSize || a.size || 0) : (a.serverSize || 0), sha256: a.serverSha256 || '', compressed: a.mode !== 'whole' };
  return null;
}

/** 上傳速度與剩餘時間：「2.1 MB/s・剩約 1 分 20 秒」。剛開始（資料太少）時不顯示，避免亂跳。 */
export function uploadRateText(loaded, total, t0, now = Date.now()) {
  const sec = (now - t0) / 1000;
  if (!(loaded > 0) || !(total > 0) || sec < 3) return '';
  const speed = loaded / sec;
  const left = Math.max(0, (total - loaded) / speed);
  const mb = speed / 1048576;
  const sp = mb >= 1 ? `${mb.toFixed(1)} MB/s` : `${Math.round(speed / 1024)} KB/s`;
  const eta = left < 60 ? `${Math.ceil(left)} 秒` : left < 3600 ? `${Math.floor(left / 60)} 分${Math.round(left % 60) ? ' ' + Math.round(left % 60) + ' 秒' : ''}` : `${Math.floor(left / 3600)} 小時 ${Math.round(left % 3600 / 60)} 分`;
  return `　${sp}・剩約 ${eta}`;
}

__runtime.orig = { isUploading, cloudReady };
