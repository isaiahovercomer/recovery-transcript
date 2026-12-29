// 0.56.0：同場多錄音的流程（選檔 → 讀聲音 → 對齊 → 合併 → 等使用者按開始）。全程在這台裝置上做，不連後端、不呼叫 AI。
// 狀態存在 p.multi（只留在這台裝置，不同步、不公開）；大檔存在 blobs：`${pid}:mm:src|pcm:${錄音代號}`、`${pid}:mm:out`。
import { projects, blobs } from './store.js';
import { ffmpeg, ffTail, resetFfmpeg, audioDuration } from './audio.js';
import { LIMITS, REASONS, shiftSegs, rebase, coverageNotes } from './multi-merge.js';
import { createWakeLock } from './wake-lock.js';
import { trace } from './trace.js';

export const multiOpen = p => !!(p && p.multi && p.multi.open);
const K = (p, kind, id = '') => `${p.id}:mm:${kind}${id ? ':' + id : ''}`;
const mem = new Map();      // 存不進這台裝置時，先放記憶體（關掉頁面就沒有）
const put = async (k, b) => { try { await blobs.put(k, b); mem.delete(k); return true; } catch (e) { console.warn('存不下', k, e); mem.set(k, b); return false; } };
export const getBlob = async k => { try { const b = await blobs.get(k); if (b) return b; } catch { /* 用記憶體的 */ } return mem.get(k) || null; };
const del = async k => { mem.delete(k); try { await blobs.remove(k); } catch { /* 略過 */ } };
export const sourceBlob = (p, s) => getBlob(K(p, 'src', s.id));
export const outBlob = p => getBlob(K(p, 'out'));
/** 整支轉好的聲音包成 WAV：任何格式都能播、能跳到準確的時間 */
export async function sourceWav(p, s) {
  const pcm = await getBlob(K(p, 'pcm', s.id)); if (!pcm) return sourceBlob(p, s);
  return wavOf(pcm, p.multi.sr);
}
export function wavOf(pcm, sr) {
  const n = pcm.size != null ? pcm.size : pcm.byteLength, v = new DataView(new ArrayBuffer(44)), t = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  t(0, 'RIFF'); v.setUint32(4, 36 + n, true); t(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); t(36, 'data'); v.setUint32(40, n, true);
  return new Blob([v.buffer, pcm], { type: 'audio/wav' });
}
export async function dropMulti(p, { keepSources = false } = {}) {
  const m = p.multi; if (!m) return;
  for (const s of m.sources) { await del(K(p, 'pcm', s.id)); if (!keepSources) await del(K(p, 'src', s.id)); }
  await del(K(p, 'out'));
}

/* ---------- 純邏輯（可單元測試） ---------- */
/** 只看會影響聲音的東西：排序不算，所以上移下移不會讓合併結果失效 */
export const outKey = m => JSON.stringify([m.mode || 'best', m.refId, [...m.sources].sort((a, b) => (a.id < b.id ? -1 : 1)).map(s => [s.id, (s.segs || []).map(g => [g.off, g.rate, g.s0, g.s1].map(x => +x.toFixed(5)))])]);
export const outReady = m => !!(m && m.out && m.sources.length > 1 && m.sources.every(s => !s.err && s.ok) && m.out.key === outKey(m) && !m.sources.some(s => s.draft));
export const usable = m => m.sources.filter(s => !s.err);
export function limitError(m) {
  if (m.sources.length > LIMITS.files) return `一次最多合併 ${LIMITS.files} 個錄音檔，請移除多餘的檔案。`;
  if (m.sources.reduce((a, s) => a + s.size, 0) > LIMITS.totalBytes) return '這些錄音加起來超過 2GB，請移除部分檔案。';
  return '';
}
/** 同大小、頭中尾各 1MB 都一樣＝同一個檔 */
export async function fingerprint(f) {
  const M = 1 << 20, at = [0, Math.max(0, (f.size >> 1) - M / 2), Math.max(0, f.size - M)], out = [f.size];
  for (const a of at) { const h = new Uint8Array(await crypto.subtle.digest('SHA-256', await f.slice(a, a + M).arrayBuffer())); out.push([...h.slice(0, 8)].map(x => x.toString(16).padStart(2, '0')).join('')); }
  return out.join('-');
}
export const newMulti = () => ({ v: 1, open: true, rev: 0, mode: 'best', refId: '', refManual: false, sr: 0, sources: [], out: null });
const lowEnd = () => typeof navigator !== 'undefined' && (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '') || (navigator.deviceMemory || 8) < 4);

/** 加入檔案：回傳 { dup:[檔名], kept }。原檔複製一份留在這台裝置，不改動使用者的檔案 */
export async function addFiles(p, files) {
  const m = p.multi, dup = []; let kept = true;
  for (const f of files) {
    const fp = f.size ? await fingerprint(f) : '';
    if (fp && m.sources.some(s => s.fp === fp)) { dup.push(f.name); continue; }
    const s = { id: Math.random().toString(36).slice(2, 8), name: f.name, size: f.size, mime: f.type || '', dur: 0, fp, err: '', ok: false, segs: null };
    if (!f.size) s.err = '這個檔案是空的（0 位元組），請移除或換一個檔案。';
    else if (f.size > LIMITS.fileBytes) s.err = '這個檔案超過 1GB，請移除或換一個檔案。';
    else if (!await put(K(p, 'src', s.id), f)) { s.unsaved = true; kept = false; }
    m.sources.push(s);
  }
  m.rev++;
  return { dup, kept };
}

/* ---------- 執行 ---------- */
let worker = null, wOwner = '', seq = 0, onStep = null, onPcm = null; const wait = new Map(), loaded = new Set();
function getWorker(pid) {
  if (worker && wOwner === pid) return worker;
  killWorker(); wOwner = pid;
  worker = new Worker(new URL('./mm-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data: d }) => { if (d.type === 'step') { if (onStep) onStep(d); return; } if (d.type === 'pcm') { if (onPcm) onPcm(d); return; } const w = wait.get(d.id); if (!w) return; wait.delete(d.id); if (d.ok) w.res(d.r); else w.rej(new Error(d.error)); };
  worker.onerror = e => { const er = new Error(/memory/i.test(e.message || '') ? 'memory' : (e.message || '背景運算停止了')); for (const w of wait.values()) w.rej(er); wait.clear(); killWorker(); };
  return worker;
}
export function killWorker() { if (worker) worker.terminate(); worker = null; wOwner = ''; loaded.clear(); for (const w of wait.values()) w.rej(Object.assign(new Error('已取消'), { name: 'AbortError' })); wait.clear(); }
const ask = (pid, type, a) => new Promise((res, rej) => { const w = getWorker(pid), id = ++seq; wait.set(id, { res, rej }); w.postMessage({ id, type, a }); });

const jobs = new Map();     // pid → { rev, cancelled }
export const isRunning = pid => jobs.has(pid);
export function cancelRun(pid) { const j = jobs.get(pid); if (j) { j.cancelled = true; if (j.decoding) resetFfmpeg(); killWorker(); } }
const abort = () => Object.assign(new Error('已取消'), { name: 'AbortError' });

/** 一支錄音 → 單聲道 PCM（分成 5 分鐘一小塊寫出，不會一次佔滿記憶體） */
async function decode(p, s, job, step) {
  const file = await sourceBlob(p, s);
  if (!file) throw Object.assign(new Error('這台裝置上找不到這個檔，請重新加入。'), { row: true });
  const ext = (s.name.match(/\.[a-z0-9]{1,5}$/i) || ['.bin'])[0], ff = await ffmpeg(t => step(0, t));
  job.decoding = true;
  const est = await audioDuration(file).catch(() => 0) || 0, onP = ({ time }) => { if (time > 0) step(est ? Math.min(0.99, time / 1e6 / est) : 0.5); };
  ff.on('progress', onP);
  try {
    for (const d of ['/mm', '/mmo']) { try { await ff.createDir(d); } catch { /* 已經有 */ } }
    await ff.mount('WORKERFS', { blobs: [{ name: 'in' + ext, data: file }] }, '/mm');
    let code;
    try { code = await ff.exec(['-i', '/mm/in' + ext, '-map', '0:a:0', '-vn', '-af', 'aresample=async=1000:first_pts=0', '-ac', '1', '-ar', String(p.multi.sr), '-c:a', 'pcm_s16le', '-f', 'segment', '-segment_format', 's16le', '-segment_time', '300', '/mmo/%05d.raw']); }
    finally { try { await ff.unmount('/mm'); } catch { /* 略過 */ } }
    if (job.cancelled) throw abort();
    const names = (await ff.listDir('/mmo')).filter(x => !x.isDir).map(x => x.name).sort(), parts = [];
    for (const n of names) { const d = await ff.readFile('/mmo/' + n); parts.push(new Blob([d.buffer])); await ff.deleteFile('/mmo/' + n); }
    const pcm = new Blob(parts);
    if (code !== 0 && pcm.size < p.multi.sr * 2) throw Object.assign(new Error(`「${s.name}」無法讀取聲音，請移除或換一個檔案。`), { row: true, detail: ffTail() });
    if (!pcm.size) throw Object.assign(new Error(`「${s.name}」裏面沒有聲音，請移除或換一個檔案。`), { row: true });
    return pcm;
  } finally { job.decoding = false; try { ff.off('progress', onP); } catch { /* 略過 */ } }
}
async function encode(p, pcm, sr, dur, job, step) {
  const ff = await ffmpeg(), onP = ({ time }) => { if (time > 0) step(Math.min(0.99, time / 1e6 / dur)); };
  job.decoding = true; ff.on('progress', onP);
  try {
    try { await ff.createDir('/mm'); } catch { /* 已經有 */ }
    await ff.mount('WORKERFS', { blobs: [{ name: 'm.raw', data: pcm }] }, '/mm');
    let code; try { code = await ff.exec(['-f', 's16le', '-ar', String(sr), '-ac', '1', '-i', '/mm/m.raw', '-c:a', 'aac', '-b:a', sr > 16000 ? '64k' : '48k', '-movflags', '+faststart', '-y', '/mm.m4a']); }
    finally { try { await ff.unmount('/mm'); } catch { /* 略過 */ } }
    if (job.cancelled) throw abort();
    if (code !== 0) throw new Error('合併後的錄音存檔沒有成功' + (ffTail() ? '：' + ffTail() : ''));
    const d = await ff.readFile('/mm.m4a'); await ff.deleteFile('/mm.m4a');
    return new Blob([d.buffer], { type: 'audio/mp4' });
  } finally { job.decoding = false; try { ff.off('progress', onP); } catch { /* 略過 */ } }
}
async function ensureLoaded(p, list, job) {
  getWorker(p.id);
  for (const s of list) {
    if (loaded.has(s.id)) continue;
    const blob = await getBlob(K(p, 'pcm', s.id)); if (!blob) { s.dur = 0; continue; }
    const r = await ask(p.id, 'analyze', { id: s.id, blob, sr: p.multi.sr });
    if (job && job.cancelled) throw abort();
    loaded.add(s.id); s.dur = r.dur; s.claps = r.claps; s.quiet = r.quiet;
  }
}

/**
 * 從目前的清單算到可以試聽為止；清單在途中變了就重來，只留最新的結果。
 * ui：{ progress(文字, 0～1 或 null), draw() }。回傳 'ready'｜'attention'｜'cancelled'｜'failed'
 */
export async function runMulti(p, ui) {
  const m = p.multi;
  if (jobs.has(p.id)) { jobs.get(p.id).again = true; return 'busy'; }
  const job = { rev: m.rev }; jobs.set(p.id, job);
  const save = () => projects.save(p), check = () => { if (job.cancelled) throw abort(); }, wake = createWakeLock(); wake.request().catch(() => {});
  m.failed = ''; const t0 = Date.now(); let res = 'failed';
  try {
    if (!m.sr) m.sr = lowEnd() ? 16000 : 24000;
    ui.draw();
    for (;;) {
      job.rev = m.rev; job.again = false; const changed = () => job.rev !== m.rev;
      // ① 讀聲音
      for (const [i, s] of [...m.sources].entries()) {
        if (s.err || (s.dur && await getBlob(K(p, 'pcm', s.id)))) continue;
        const label = `檢查錄音 ${i + 1}／${m.sources.length}`; ui.progress(label, 0);
        try {
          const pcm = await decode(p, s, job, (v, t) => ui.progress(t || label, v)); check();
          if (!m.sources.includes(s)) continue;
          await put(K(p, 'pcm', s.id), pcm); s.dur = pcm.size / 2 / m.sr; loaded.delete(s.id);
          if (s.dur > LIMITS.seconds) s.err = '這支錄音超過 4 小時，請移除或換一個檔案。';
        } catch (e) { if (e.name === 'AbortError' || job.cancelled) throw abort(); if (/memory|out of bounds|RangeError/i.test(String(e.message || e)) && !e.row) throw new Error('memory'); s.err = e.row ? e.message : `「${s.name}」無法讀取聲音，請移除或換一個檔案。`; trace('多錄音：讀不到聲音 ' + String(e.detail || e.message || e).slice(0, 120)); resetFfmpeg(); }
        await save(); ui.draw();
      }
      if (changed()) continue;
      if (limitError(m) || m.sources.some(s => s.err) || m.sources.length < 2) { res = 'attention'; break; }
      // ② 對齊
      const list = usable(m); ui.progress('對齊錄音', null); await ensureLoaded(p, list, job); check(); if (changed()) continue;
      const need = list.some(s => !s.segs && !s.manual) || !m.sources.some(s => s.id === m.refId);
      if (need) {
        const want = m.refManual && list.some(s => s.id === m.refId) ? m.refId : '', fixed = {};
        for (const s of list) { s.ok = false; s.reason = ''; if (s.quiet || s.dur < LIMITS.minSec) { fixed[s.id] = 1; s.reason = 'short'; } }
        for (const s of list) if (s.manual && m.sources.some(q => q.id === m.refId)) { fixed[s.id] = 1; s.ok = true; }
        onStep = d => { if (d.what === 'align') ui.progress(`對齊錄音 ${d.i + 1}／${d.n}`, d.i / d.n); };
        const ids = list.filter(s => s.reason !== 'short' || s.manual).map(s => s.id);
        if (ids.filter(i => !fixed[i]).length) {
          const r = await ask(p.id, 'align', { ids, refId: want || (Object.keys(fixed).some(i => m.sources.find(s => s.id === i && s.manual)) ? m.refId : ''), fixed }); check(); if (changed()) continue;
          m.refId = r.refId;
          for (const t of r.tracks) { const s = m.sources.find(q => q.id === t.id); if (!s) continue; Object.assign(s, { ok: !!t.ok, segs: t.segs || null, auto: t.segs || null, reason: t.ok ? '' : t.reason, pause: !!t.pause }); }
        }
        m.out = null; await save(); ui.draw();
      }
      if (!list.every(s => s.ok)) { res = 'attention'; break; }
      if (list.some(s => s.draft)) { res = 'attention'; break; }
      // ③ 合併
      if (!outReady(m)) {
        const key = outKey(m), n = ++seq, parts = []; job.merge = n;
        onPcm = d => { if (d.job === n) parts.push(new Blob([d.buf])); }; onStep = d => { if (d.what === 'merge') ui.progress('產生合併錄音', d.i / d.n * 0.7); };
        ui.progress('產生合併錄音', 0);
        const info = await ask(p.id, 'merge', { tracks: list.map(s => ({ id: s.id, segs: s.segs })), refIdx: Math.max(0, list.findIndex(s => s.id === m.refId)), mode: m.mode, sr: m.sr, job: n });
        check(); if (changed()) continue;
        if (info.dur > LIMITS.seconds) { m.failed = '合併後超過 4 小時，請移除部分錄音。'; res = 'attention'; break; }
        const file = await encode(p, new Blob(parts), m.sr, info.dur, job, v => ui.progress('產生合併錄音', 0.7 + v * 0.28)); check(); if (changed()) continue;
        ui.progress('檢查合併結果', 0.99);
        const real = await audioDuration(file).catch(() => 0);
        if (!real || Math.abs(real - info.dur) > 0.5) throw new Error('合併後的錄音長度不對，請按「重新合併」再試一次。');
        const saved = await put(K(p, 'out'), file);
        let bad = [...new Set(info.checks.filter(c => Math.abs(c.ms) > 30).map(c => c.id))];
        if (bad.includes(m.refId)) { const hand = list.filter(s => s.manual).map(s => s.id); bad = bad.filter(i => i !== m.refId).concat(hand.length ? hand : list.map(s => s.id).filter(i => i !== m.refId)); }   // 基準不會錯位，錯的是別支
        for (const s of m.sources) { s.warn = bad.includes(s.id); s.notes = s.segs ? coverageNotes(s.segs, info) : []; }
        m.out = { key, dur: info.dur, start: info.start, size: file.size, gaps: info.gaps, switches: info.switches.slice(0, 400), share: Object.fromEntries(list.map((s, i) => [s.id, info.share[i]])), saved, sec: Math.round((Date.now() - t0) / 1000) }; m.gapsOk = false;
        trace(`多錄音合併：${list.length} 支、${Math.round(info.dur)} 秒、處理 ${m.out.sec} 秒、切換 ${info.switches.length} 次`);
        await save();
      }
      if (changed()) continue;
      res = 'ready'; break;
    }
  } catch (e) {
    if (e.name === 'AbortError' || job.cancelled) res = 'cancelled';
    else { console.error(e); trace('多錄音合併失敗：' + String(e.message || e).slice(0, 160)); resetFfmpeg(); killWorker(); m.failed = /memory|allocation|out of bounds/i.test(String(e.message || e)) ? '這台裝置無法處理這些錄音，請用電腦開啟，或移除部分錄音後再試。' : String(e.message || e); }
  } finally {
    jobs.delete(p.id); onStep = onPcm = null; wake.release().catch(() => {});
    try { await save(); } catch { /* 略過 */ }
  }
  m.last = res; ui.draw();
  return res;
}

/* ---------- 手動調整 ---------- */
export async function useAsRef(p, id) {
  const m = p.multi, r = rebase(m.sources.filter(s => s.segs), id);
  m.refId = id; m.refManual = true; m.rev++;
  if (r) for (const t of r) Object.assign(m.sources.find(s => s.id === t.id), { segs: t.segs });
  else for (const s of m.sources) if (!s.manual) s.segs = null;
}
/** 還沒套用的微調：draft＝要延後幾秒（負數＝提早） */
export const applyDraft = s => { if (s.draft) { s.segs = shiftSegs(s.segs || s.auto, s.draft); s.manual = true; s.ok = true; s.reason = ''; } s.draft = 0; };
export function resetAuto(m, s) { s.draft = 0; s.manual = false; s.segs = null; m.rev++; }
/** 兩支錄音的同一聲拍手：算出偏移，再用整場的聲音修準 */
export async function alignByClap(p, s, refT, srcT) {
  const m = p.multi, ref = m.sources.find(x => x.id === m.refId);
  await ensureLoaded(p, [ref, s]);
  const r = await ask(p.id, 'fix', { refId: ref.id, id: s.id, off: srcT - refT });
  Object.assign(s, { segs: r.segs, manual: true, ok: true, reason: '', draft: 0 }); m.rev++;
  return r.refined;
}
/** 試聽對齊：基準和這一支一起播 20 秒 */
export async function trialClip(p, s, at) {
  const m = p.multi, ref = m.sources.find(x => x.id === m.refId), segs = shiftSegs(s.segs || [{ off: 0, rate: 0, s0: 0, s1: s.dur }], s.draft || 0);
  await ensureLoaded(p, [ref, s]);
  const r = await ask(p.id, 'clip', { tracks: [{ id: ref.id, segs: ref.segs || [{ off: 0, rate: 0, s0: 0, s1: ref.dur }] }, { id: s.id, segs }], at, sec: 20, sr: m.sr });
  return wavOf(new Blob([r.buf]), m.sr);
}
export { REASONS };
