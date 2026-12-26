import { runtime as __runtime } from './runtime-state.js';
// 網頁直接錄音：錄麥克風原音（不套瀏覽器的通話降噪，免得把小聲的話和詩歌吃掉），
// 每 5 秒存進 IndexedDB（當掉、被關掉也留得住）；錄完封裝成一個檔，直接上傳原始錄音去辨識（主流程不降噪）。
// 切到別的 App 時盡量繼續錄；被系統中斷就記下缺口，回到畫面時自動接續。
import { h, toast, modal, spinner } from './ui.js';
import { blobs } from './store.js';
import { ffmpeg, audioDuration, warmFfmpegCache } from './audio.js';
import { fmtTime } from './text.js';
import { finiteDuration, isWebm, patchWebmDuration, readWebmDuration, joinSlices } from './rec-file.js';
import { exportBasename, withExt } from './filenames.js';
import { createWakeLock } from './wake-lock.js';
import { createRotator } from './rec-rotate.js';

const META = 'rt-rec';
const SLICE = 5000;
let st = null; // 錄音中的狀態
const wake = createWakeLock();
const shouldHoldWake = () => !!(st && !st.stopping && !st.paused && !st.broken);
const syncWake = () => shouldHoldWake() ? wake.request() : wake.release();
const onWakeVis = () => { if (st) wake.onVisibilityChange(document.visibilityState, shouldHoldWake()); };
const listeners = new Set();

const loadMeta = () => { try { return JSON.parse(localStorage.getItem(META)); } catch { return null; } };
const saveMeta = m => { try { m ? localStorage.setItem(META, JSON.stringify(m)) : localStorage.removeItem(META); } catch {} };
const chunkKey = (pid, pi, k) => `rec:${pid}:${pi}:${k}`;
const notify = () => listeners.forEach(f => { try { f(); } catch {} });

export const onRecChange = f => { listeners.add(f); return () => listeners.delete(f); };
export const recording = () => (st ? { pid: st.m.pid, name: st.m.name } : null);
export const supported = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
/** 上次沒正常結束的錄音（當掉、被關掉）；這個頁面正在錄的不算 */
export const unfinished = () => { const m = loadMeta(); return m && !st && m.parts.some(p => p.n > 0) ? m : null; };
export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => navigator.standalone || matchMedia('(display-mode: standalone)').matches;

function pickMime() {
  for (const m of ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm'])
    if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) return m;
  return '';
}
const extOf = m => (m || '').includes('mp4') ? 'm4a' : (m || '').includes('ogg') ? 'ogg' : 'webm';
const elapsed = () => (st ? st.acc + (st.paused || !st.t0 ? 0 : (Date.now() - st.t0) / 1000) : 0);

/**
 * 開始錄音；onStop(file, meta) 在錄完、接好檔案後呼叫。
 * live（選用，邊錄邊傳）：{ segSec, overlap, onSegment(seg), onFail(why), stop(duration), cancel(), text() }。
 * 有給的話，在主錄音之外另外開「輪替的小段錄音」（rec-rotate.js）；它出任何狀況都只會停用邊錄邊傳，主錄音照常。
 */
export async function startRecording({ pid, name, type, date, onStop, live = null }) {
  if (st) { toast('已經在錄音中'); return false; }
  if (!supported()) { await modal('這個瀏覽器不能錄音', '請改用 Chrome（Android、電腦）或 Safari（iPhone）開本網站。'); return false; }
  st = { m: { pid, name, type, date, parts: [], acc: 0, gaps: [], startedAt: Date.now() }, acc: 0, t0: 0, paused: false, onStop, chain: Promise.resolve(), live, rot: null };
  if (live) st.rot = makeRotator(live);
  // 瀏覽器正在跳出「允許使用麥克風」的詢問時，畫面上要有說明（不然像沒按到）
  const askT = setTimeout(() => toast('正在開啟麥克風…若瀏覽器跳出詢問，請按「允許」'), 900);
  try { await openPart(); clearTimeout(askT); }
  catch (e) {
    clearTimeout(askT);
    try { live && live.cancel && live.cancel(); } catch { /* 略過 */ }
    st = null;
    await modal('無法使用麥克風', e && e.name === 'NotAllowedError'
      ? '麥克風權限被拒絕。請在瀏覽器網址列左邊的「網站設定」把麥克風改成允許，再按一次錄音。'
      : '開啟麥克風失敗：' + (e && e.message || e));
    return false;
  }
  addEventListener('beforeunload', warnUnload);
  document.addEventListener('visibilitychange', onVisible);
  document.addEventListener('visibilitychange', onWakeVis);
  showBar(); notify();
  syncWake();
  // 錄音開始約 8 秒後，在背景先把「結束時要用的音訊處理元件」抓進快取，結束時就不必在會場等下載
  setTimeout(() => { if (st && !st.stopping) warmFfmpegCache(); }, 8000);
  return true;
}

/** 邊錄邊傳用的輪替錄音：和主錄音同一個麥克風串流、同一條時間軸；第 2 次以後重開時改用複製的音軌（有些瀏覽器同一條音軌不能開兩個錄音機） */
function makeRotator(live) {
  return createRotator({
    clock: elapsed, segSec: live.segSec, overlap: live.overlap,
    makeRecorder: (stream, attempt) => {
      const mime = pickMime();
      let src = stream;
      if (attempt > 1) { const tr = stream.getAudioTracks()[0].clone(); src = new MediaStream([tr]); (st.clones = st.clones || []).push(tr); }
      return new MediaRecorder(src, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 64000 });
    },
    onSegment: seg => { try { live.onSegment && live.onSegment(seg); } catch (e) { console.warn('小段交接失敗', e); } },
    onFail: why => { console.warn('錄音輪替停用：' + why); if (st) st.rot = null; try { live.onFail && live.onFail(why); } catch { /* 略過 */ } if (st) { st.live = null; if (!st.stopping) renderBar(); } },
  });
}
async function openPart() {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
  const mime = pickMime();
  const rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 64000 });
  const pi = st.m.parts.length;
  const part = { mime: rec.mimeType || mime, n: 0 };
  st.m.parts.push(part);
  rec.ondataavailable = e => {
    if (!e.data || !e.data.size) return;
    const k = part.n++;
    const m = st ? st.m : null;
    if (st && st.rot) st.rot.tick();   // 資料事件也當時鐘用：分頁在背景時計時器會被放慢，錄音資料還是照來
    if (st) st.chain = st.chain.then(() => blobs.put(chunkKey(m.pid, pi, k), e.data)).then(() => { if (m) { m.acc = elapsed() || m.acc; saveMeta(m); } })
      .catch(err => { console.error(err); toast('錄音存檔失敗：' + err.message, 'err'); });
  };
  st.stopped = new Promise(res => { rec.onstop = res; });
  const track = stream.getAudioTracks()[0];
  track.onended = () => interrupted();
  track.onmute = () => { if (st) { st.muted = true; renderBar(); } };
  track.onunmute = () => { if (st) { st.muted = false; renderBar(); } };
  Object.assign(st, { stream, rec, track, broken: false, muted: false });
  rec.start(SLICE);
  st.t0 = Date.now(); st.paused = false;
  saveMeta(st.m);
  meter(stream);
  if (st.rot) { try { st.rot.attach(stream); } catch (e) { console.warn('錄音輪替沒有啟動', e); } }
}

/** 系統把麥克風收走（例如 iPhone 主畫面 App 切到背景） */
function interrupted() {
  if (!st || st.stopping || st.broken) return;
  st.acc = elapsed(); st.t0 = 0; st.broken = true;
  st.m.gaps.push(Math.round(st.acc)); st.m.acc = st.acc; saveMeta(st.m);
  if (st.rot) { try { st.rot.detach(); } catch { /* 略過 */ } }
  try { if (st.rec.state !== 'inactive') st.rec.stop(); } catch {}
  closeMeter();
  renderBar();
  if (document.visibilityState === 'visible') resume();
}
function onVisible() { if (st && st.broken && document.visibilityState === 'visible') resume(); }
async function resume() {
  if (!st || !st.broken || st.resuming) return;
  st.resuming = true;
  try {
    await st.stopped; await st.chain;
    await openPart();
    toast(`錄音曾被系統中斷，已在 ${fmtTime(st.acc)} 接續（中間那段沒錄到）`);
  } catch (e) {
    console.error(e); st.needTap = true; // 有些瀏覽器要使用者按一下才能再開麥克風
  } finally { if (st) { st.resuming = false; renderBar(); } }
}

export function togglePause() {
  if (!st || st.broken) return;
  if (st.paused) { st.rec.resume(); st.t0 = Date.now(); st.paused = false; if (st.rot) st.rot.resume(); }
  else { st.acc = elapsed(); st.t0 = 0; st.paused = true; st.rec.pause(); if (st.rot) st.rot.pause(); }
  syncWake();
  renderBar();
}

/** 結束錄音 → 接成一個檔 → onStop */
export async function stopRecording() {
  if (!st || st.stopping) return;
  st.stopping = true;
  syncWake();
  const dur = elapsed();
  renderBar('整理錄音中…');
  // 邊錄邊傳：先把最後一小段收好、交給上傳佇列（之後的整檔封裝再久，也不擋它傳出去）
  if (st.rot) { try { await st.rot.stop(); } catch { /* 略過 */ } try { st.live && st.live.stop && await st.live.stop(finiteDuration(dur)); } catch { /* 略過 */ } }
  try { if (st.rec && st.rec.state !== 'inactive') st.rec.stop(); } catch {}
  await st.stopped; await st.chain;
  const s = st;
  s.m.acc = finiteDuration(dur) || finiteDuration(s.m.acc);
  saveMeta(s.m);
  // 先關麥克風與計時，整理進度列還留著，等封裝完成再收掉
  try { s.stream && s.stream.getTracks().forEach(t => t.stop()); } catch {}
  closeMeter();
  clearInterval(s.tick);
  try {
    const file = await assemble(s.m, msg => renderBar(msg || '整理錄音中…'));
    cleanup();
    s.onStop && await s.onStop(file, s.m);
  } catch (e) {
    cleanup();
    console.error(e);
    await modal('錄音整理失敗', '錄音還留在這台裝置上，回首頁可以再試一次。\n' + e.message);
  }
}

/** 放棄這段錄音（錄音中或上次沒結束的都可以） */
export async function discardRecording(m = st ? st.m : loadMeta()) {
  if (st) { st.stopping = true; if (st.rot) { try { st.rot.cancel(); } catch { /* 略過 */ } } try { st.live && st.live.cancel && st.live.cancel(); } catch { /* 略過 */ } try { if (st.rec.state !== 'inactive') st.rec.stop(); } catch {} await st.stopped; await st.chain; cleanup(); }
  if (m) for (let pi = 0; pi < m.parts.length; pi++) for (let k = 0; k < m.parts[pi].n; k++) await blobs.remove(chunkKey(m.pid, pi, k));
  saveMeta(null); notify();
}

function cleanup() {
  if (!st) return;
  try { st.stream.getTracks().forEach(t => t.stop()); } catch {}
  try { (st.clones || []).forEach(t => t.stop()); } catch {}
  closeMeter();
  clearInterval(st.tick);
  removeEventListener('beforeunload', warnUnload);
  document.removeEventListener('visibilitychange', onVisible);
  document.removeEventListener('visibilitychange', onWakeVis);
  wake.release();
  if (st.bar) st.bar.remove();
  st = null; notify();
}
function warnUnload(e) { e.preventDefault(); e.returnValue = ''; }

/** 把 MediaRecorder／多段錄音封裝成可完整播放、可跳轉、帶正確長度的單檔。 */
async function remuxComplete(blob, duration, onLog) {
  const known = finiteDuration(duration);
  const inExt = extOf(blob.type) || (isWebm(blob) ? 'webm' : 'dat');
  const fallback = async () => {
    if (isWebm(blob) && known) {
      try {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const patched = patchWebmDuration(bytes, known);
        if (patched) {
          return { blob: new Blob([patched], { type: blob.type || 'audio/webm' }), type: blob.type || 'audio/webm', ext: 'webm', duration: known };
        }
      } catch {}
    }
    return { blob, type: blob.type, ext: inExt, duration: known };
  };
  try {
    onLog('正在把錄音封裝成可完整播放的單檔…');
    const ff = await ffmpeg(onLog);
    const inName = `/rin.${inExt}`;
    await ff.writeFile(inName, new Uint8Array(await blob.arrayBuffer()));
    const tryOut = async (args, outName, type, ext) => {
      const code = await ff.exec(['-i', inName, ...args, '-y', outName]);
      if (code !== 0) return null;
      const d = await ff.readFile(outName);
      try { await ff.deleteFile(outName); } catch {}
      return { blob: new Blob([d.buffer], { type }), type, ext };
    };
    // 優先把 Opus/WebM 改裝進 Ogg（保留原音、帶長度、可跳轉）；不行再重編碼
    let out = null;
    if (inExt === 'webm' || inExt === 'ogg') out = await tryOut(['-c', 'copy'], '/rout.ogg', 'audio/ogg', 'ogg');
    if (!out && inExt === 'm4a') out = await tryOut(['-c', 'copy', '-movflags', '+faststart'], '/rout.m4a', 'audio/mp4', 'm4a');
    if (!out) out = await tryOut(['-ac', '1', '-c:a', 'libopus', '-b:a', '64k'], '/rout.ogg', 'audio/ogg', 'ogg');
    try { await ff.deleteFile(inName); } catch {}
    if (!out) throw new Error('封裝失敗');
    let dur = finiteDuration(await audioDuration(out.blob)) || known;
    if (!dur && isWebm(out.blob) && known) {
      const bytes = new Uint8Array(await out.blob.arrayBuffer());
      const patched = patchWebmDuration(bytes, known);
      if (patched) {
        out = { blob: new Blob([patched], { type: out.type }), type: out.type, ext: out.ext };
        dur = known;
      }
    }
    return { ...out, duration: dur || known };
  } catch (e) {
    console.warn('錄音封裝改走長度修補', e);
    onLog('完整封裝暫時沒成功，改寫入長度資訊…');
    return fallback();
  }
}

/** 把存好的小塊接成一個檔；中途被中斷過（多段）就用 ffmpeg 接起來。封裝後另存一份可完整下載的單檔。 */
export async function assemble(m, onLog = () => {}) {
  const parts = [];
  for (let pi = 0; pi < m.parts.length; pi++) {
    const typ = (m.parts[pi].mime || 'audio/webm').split(';')[0];
    const bl = [];
    for (let k = 0; k < m.parts[pi].n; k++) { const b = await blobs.get(chunkKey(m.pid, pi, k)); if (b) bl.push(b); }
    const joined = joinSlices(bl, typ);
    if (joined) parts.push({ blob: joined, ext: extOf(m.parts[pi].mime) });
  }
  if (!parts.length) throw new Error('沒有錄到聲音');
  let blob, ext;
  if (parts.length === 1) ({ blob, ext } = parts[0]);
  else {
    onLog('把中斷前後的錄音接起來…');
    const ff = await ffmpeg(onLog); const names = [];
    for (let i = 0; i < parts.length; i++) {
      const n = `/rp${i}.${parts[i].ext}`;
      await ff.writeFile(n, new Uint8Array(await parts[i].blob.arrayBuffer())); names.push(n);
    }
    await ff.exec([...names.flatMap(n => ['-i', n]), '-filter_complex', names.map((_, i) => `[${i}:a]`).join('') + `concat=n=${names.length}:v=0:a=1[a]`,
      '-map', '[a]', '-ac', '1', '-c:a', 'libopus', '-b:a', '48k', '-y', '/rjoin.ogg']);
    const d = await ff.readFile('/rjoin.ogg');
    for (const n of [...names, '/rjoin.ogg']) { try { await ff.deleteFile(n); } catch {} }
    blob = new Blob([d.buffer], { type: 'audio/ogg' }); ext = 'ogg';
  }
  const packed = await remuxComplete(blob, m.acc, onLog);
  blob = packed.blob; ext = packed.ext || ext;
  const duration = finiteDuration(packed.duration) || finiteDuration(m.acc);
  const key = `rec:${m.pid}:raw`;
  await blobs.put(key, blob);
  for (let pi = 0; pi < m.parts.length; pi++) for (let k = 0; k < m.parts[pi].n; k++) await blobs.remove(chunkKey(m.pid, pi, k));
  saveMeta(null); notify();
  const file = new File([blob], withExt(exportBasename(m, 'recording'), ext), { type: packed.type || blob.type });
  file._duration = duration; file._recKey = key;
  return file;
}

/* ---------- 音量表（AudioContext；背景時暫停也沒關係） ---------- */
function meter(stream) {
  closeMeter();
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const an = ctx.createAnalyser(); an.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(an);
    const mute = ctx.createGain(); mute.gain.value = 0; an.connect(mute); mute.connect(ctx.destination); // 接到輸出（靜音）Chrome 才會一直更新音量
    st.ctx = ctx; st.an = an; st.buf = new Uint8Array(an.fftSize);
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  } catch { /* 沒有音量表也照樣錄 */ }
}
function closeMeter() { if (st && st.ctx) { try { st.ctx.close(); } catch {} st.ctx = st.an = null; } }
function level() {
  if (!st || !st.an || st.paused || st.broken) return 0;
  st.an.getByteTimeDomainData(st.buf);
  let s = 0; for (const v of st.buf) { const x = (v - 128) / 128; s += x * x; }
  const db = 20 * Math.log10(Math.sqrt(s / st.buf.length) + 1e-6);
  return Math.max(0, Math.min(1, (db + 60) / 55));
}

/* ---------- 浮動錄音列：換頁也一直在畫面下方 ---------- */
function showBar() {
  st.bar = h('div.recbar', { role: 'status' });
  document.body.append(st.bar);
  renderBar();
  st.tick = setInterval(() => { if (st && !st.stopping) { updateBar(); if (st.rot) st.rot.tick(); } }, 250);
}
function renderBar(msg) {
  if (!st || !st.bar) return;
  const b = st.bar; b.replaceChildren();
  st.timeEl = h('b.rec-time', null, fmtTime(elapsed()));
  st.lvlEl = h('i');
  const state = msg ? msg : st.broken ? (st.needTap ? '錄音被系統中斷' : '接續錄音中…') : st.paused ? '已暫停' : st.muted ? '麥克風被系統暫停' : '錄音中';
  b.append(
    msg ? spinner('sm') : h('span.rec-dot' + (st.paused || st.broken ? '.off' : ''), { 'aria-hidden': 'true' }),
    h('span.rec-state', null, state), st.timeEl,
    h('span.rec-lvl', { 'aria-hidden': 'true' }, st.lvlEl),
    msg ? null : h('span.rec-btns', null,
      st.broken && st.needTap ? h('button.btn.sm', { type: 'button', onclick: () => { st.needTap = false; resume(); } }, '▶ 繼續錄音')
        : h('button.btn.sm', { type: 'button', disabled: st.broken, onclick: togglePause }, st.paused ? '▶ 繼續' : '⏸ 暫停'),
      h('button.btn.sm.primary', { type: 'button', onclick: stopRecording }, '■ 結束並處理')),
    msg ? null : h('small.rec-tip', null, isIOS() && standalone()
      ? 'iPhone 從主畫面打開時，切到別的 App 會停錄；要邊錄邊用手機，請改用 Safari 開本網站。'
      : '可以換頁或切到別的 App；錄音每 5 秒存在這台裝置，萬一被中斷會自動接續。'),
    msg || !st.live ? null : (st.liveEl = h('small.rec-tip.rec-live', null, liveLine())));
}
const liveLine = () => { try { return (st && st.live && st.live.text && st.live.text()) || ''; } catch { return ''; } };
function updateBar() {
  if (st.timeEl) st.timeEl.textContent = fmtTime(elapsed());
  if (st.liveEl) { const t = liveLine(); if (st.liveEl.textContent !== t) st.liveEl.textContent = t; }
  if (st.lvlEl) st.lvlEl.style.width = Math.round(level() * 100) + '%';
}

__runtime.recorder = { recording, unfinished, assemble, discardRecording };
