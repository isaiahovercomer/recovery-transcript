import { runtime as __runtime } from './runtime-state.js';
// 邊錄邊傳的瀏覽器端接線：把「小段上傳佇列」（seg-queue.js）接上 IndexedDB、後端 API、網路狀態，
// 並提供兩個來源：網頁錄音的輪替小段（recorder.js 交過來），以及把已有的錄音檔在這台裝置上無損切成小段（audio-slice.js）。
// 管理後台沒有開放時（settings.live 為 false），這裏的東西完全不會啟動，錄音與上傳都照舊。
import { blobs, projects, settings } from './store.js';
import { API, authHeader, currentUser } from './auth.js';
import { ensureMeeting } from './collab.js';
import { slotBase } from './work-sig.js';
import { origTemplate, pipelineCfg, onPipelineEnd } from './audio.js';
import { createSegQueue, segQueueText, SEG_MIN_AUTO_SEC } from './seg-queue.js';
import { ROT_SEC, ROT_OVERLAP } from './rec-rotate.js';
import { segSecFor } from './gemini-tier.js';
import { probeAudio, sliceAudio, blobSource } from './audio-slice.js';
import { getOriginalFile } from './orig-upload-net.js';
import { isBrowserOnline } from './net-resume.js';
import { estimateStorage, formatStorageBytes } from './storage-space.js';

const PUT_TIMEOUT = 150000;   // 一小段約 2.4MB：兩分半還傳不完就當成卡住，中止後自動再試
const host = { getProject: null, onFailed: null, trace: () => {} };
const listeners = new Set();
const slicing = new Map();    // pid → AbortController（正在這台裝置上切段的檔案）
const USER_DROP = '（使用者）';

/** app.js 啟動時告訴這裏：畫面上正開著的聚會物件怎麼拿（要改同一份，免得之後存檔互相蓋掉）、失敗時怎麼接回整檔流程 */
export function setLiveHost(h) { Object.assign(host, h || {}); }
export const onLiveChange = fn => { listeners.add(fn); return () => listeners.delete(fn); };
/** 管理後台有開、而且已登入，才用邊錄邊傳 */
export const liveEnabled = () => !!(settings.get().live && currentUser());
/** 每一小段幾秒：5 分鐘；Gemini 方案是 Tier 1 時 3.5 分鐘（一段 5 分鐘會超過每分鐘的 token 上限，備援送不出去）。實機測試可在網址加 ?liveseg=30 調短（見下）。 */
export function liveSegSec() {
  let t = 0; try { t = Number(localStorage.getItem('rt.liveSegSec')) || 0; } catch { t = 0; }
  if (t >= 6 && t <= ROT_SEC) return t;
  return segSecFor(settings.get().geminiTier, ROT_SEC);
}

// 實機測試用：網址加 ?liveseg=30 把每一小段調成 30 秒（6～300），?liveseg=0 還原；記在這台裝置上
try {
  const v = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('liveseg') : null;
  if (v != null) { const n = Number(v); if (n >= 6 && n <= ROT_SEC) localStorage.setItem('rt.liveSegSec', String(n)); else localStorage.removeItem('rt.liveSegSec'); }
} catch { /* 不支援就算了 */ }

async function projectOf(pid) {
  const cur = host.getProject ? host.getProject(pid) : null;
  return cur || await projects.get(pid);
}
async function req(path, { method = 'GET', json, body, headers = {}, timeout = 60000 } = {}) {
  const ac = typeof AbortController === 'function' ? new AbortController() : null;
  const t = ac ? setTimeout(() => ac.abort(), timeout) : 0;
  let r;
  try {
    r = await fetch(API + path, { method, headers: { ...authHeader(), ...(json ? { 'content-type': 'application/json' } : {}), ...headers }, body: json ? JSON.stringify(json) : body, ...(ac ? { signal: ac.signal } : {}) });
  } catch (e) { throw Object.assign(new Error(ac && ac.signal.aborted ? '連線逾時' : '網路連線中斷'), { network: true }); }
  finally { clearTimeout(t); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    const er = d.error && typeof d.error === 'object' ? d.error : {};
    throw Object.assign(new Error(er.message || 'HTTP ' + r.status), { status: r.status, code: er.code, data: er });
  }
  return d;
}
const sha256 = async blob => {
  if (!(globalThis.crypto && crypto.subtle)) return '';
  const d = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
};
const segPath = (s, x, extra = '') => `/pipelines/${s.pipelineId}/segments/${x.i}?start=${x.start}&dur=${x.dur}&overlap=${x.overlap || 0}${extra}`;

const net = {
  /** 建立後端流程（沒有雲端聚會就先建立；私密的聚會也只有本人讀得到） */
  async start(s) {
    const p = await projectOf(s.pid);
    if (!p) throw Object.assign(new Error('找不到這場聚會'), { fatal: true });
    if (!p.serverId) await ensureMeeting(p, { public: !!p.collab });
    const r = await req('/pipelines', { method: 'POST', json: { label: p.name, name: p.name, type: p.type, localId: p.id, cfg: pipelineCfg(p),
      live: { meetingId: p.serverId, sid: s.sid, source: s.source, llm: origTemplate(p, { enhance: !!(p.audio && p.audio.enhance) }) } } });
    // 接到這場聚會上：第 2 步會照原本的方式自動取回後端做好的段落
    p.pipeline = { id: r.id, at: Date.now(), n: r.n || 0, orig: true, live: true, guard: 1, base: slotBase(p, (p.audio && p.audio.chunks || []).map(c => c.i)), got: {} };   // guard：之後使用者自己改過的那一格，取回時不蓋
    p.lastPipeline = null;
    if (pipelineCfg(p).transcribeOnly) p.transcribeOnly = true; else delete p.transcribeOnly;   // 0.39.0：「只轉寫」的邊錄邊傳
    await projects.save(p);
    host.trace('邊錄邊傳：後端流程已建立');
    return r;
  },
  put: (s, x, blob, sha) => req(segPath(s, x, sha ? '&sha=' + sha : ''), { method: 'PUT', body: blob, headers: { 'content-type': (x.mime || blob.type || 'audio/mp4').split(';')[0] }, timeout: PUT_TIMEOUT }),
  missing: (s, x) => req(segPath(s, x, '&missing=1'), { method: 'PUT' }),
  finish: s => req(`/pipelines/${s.pipelineId}/finish`, { method: 'POST', json: { n: s.segs.length, duration: s.duration } }),
  /** 作廢：第一次是「停止」，第二次才真的刪掉（連同雲端上的小段） */
  async drop(s) {
    for (let k = 0; k < 2; k++) { try { await req('/pipelines/' + s.pipelineId, { method: 'DELETE' }); } catch (e) { if (e && e.status === 404) return; throw e; } }
  },
};

async function changed(pid, s, ev) {
  for (const fn of [...listeners]) { try { fn(pid, s, ev); } catch { /* 畫面已離開 */ } }
  if (ev === 'failed' || ev === 'aborted') {
    const c = slicing.get(pid); if (c) c.abort();
    // 這條後端流程不算數了：從聚會上拿掉，交回原本的整檔流程（整個原檔傳完後照常自動辨識）
    try {
      const p = await projectOf(pid);
      if (p && p.pipeline && p.pipeline.live && (!s.pipelineId || p.pipeline.id === s.pipelineId)) { delete p.pipeline; await projects.save(p); }
      if (ev === 'failed') host.trace('邊錄邊傳沒有成功，改回整檔流程：' + (s.error || ''));
      if (p && host.onFailed && !String(s.error || '').startsWith(USER_DROP)) await host.onFailed(p, s, ev);   // 使用者自己捨棄或換掉錄音的，不必接回整檔流程
    } catch { /* 交回失敗不影響錄音 */ }
  }
}

export const liveQueue = createSegQueue({ store: blobs, net, sha256, isOnline: isBrowserOnline, onChange: (pid, s, ev) => { changed(pid, s, ev); } });
export const liveSession = pid => liveQueue.get(pid);
export const liveText = pid => segQueueText(liveQueue.get(pid), { online: isBrowserOnline() });
/** 還有沒傳完的小段（或還沒通知後端收尾） */
export function liveBusy(pid) { const s = liveQueue.get(pid); return !!(s && (s.state === 'open' || s.state === 'closing')); }
/** 等這場的小段都傳完（或失敗、作廢）才繼續：整個原檔排在小段後面傳，不和它們搶頻寬 */
export function whenLiveIdle(pid, { maxMs = 6 * 3600e3 } = {}) {
  return new Promise(res => {
    if (!liveBusy(pid)) return res();
    const off = onLiveChange(p => { if (p === pid && !liveBusy(pid)) { off(); clearTimeout(t); res(); } });
    const t = setTimeout(() => { off(); res(); }, maxMs);
  });
}

/** 啟動：把上次沒傳完的接著傳；網路恢復、回到畫面時立刻再試 */
let booted = false;
export function bootLive() {
  if (booted) return; booted = true;
  const kick = () => { liveQueue.kick().catch(() => {}); };
  addEventListener('online', kick);
  addEventListener('pageshow', kick);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') kick(); });
  liveQueue.load().then(async () => {
    // 上次切到一半的檔案：原檔還在這台裝置就接著切，不在了就作廢（整檔流程會接手）
    for (const s of liveQueue.all()) if (s.source === 'file' && s.state === 'open') resumeFileLive(s).catch(() => {});
    kick();
  }).catch(() => {});
}

/** 盡量請瀏覽器不要自動清掉這個網站的資料（錄音暫存在這裏）；回傳目前剩餘空間的說明 */
export async function guardStorage() {
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch { /* 不支援就算了 */ }
  try { const e = await estimateStorage(); if (e && e.quota > 0) return { free: Math.max(0, e.quota - (e.usage || 0)), text: formatStorageBytes(Math.max(0, e.quota - (e.usage || 0))) }; } catch { /* 略過 */ }
  return null;
}

/* ---------- 來源一：網頁錄音（輪替小段） ---------- */
/** 給 recorder.js 的接收端。回傳 null 表示這次不用邊錄邊傳。 */
export async function liveSinkFor(p) {
  if (!liveEnabled()) return null;
  try {
    await liveQueue.open(p.id, { source: 'rec' });
    guardStorage();
    // 小段一個接一個存進裝置；按結束時要等最後一小段確實存好、排進佇列，才通知「結束」（不然最後一段會被當成來不及而漏掉）
    let chain = Promise.resolve();
    return {
      segSec: liveSegSec(), overlap: ROT_OVERLAP,
      onSegment: seg => { chain = chain.then(() => liveQueue.add(p.id, seg)).catch(() => {}); },
      onFail: why => { host.trace('錄音輪替停用：' + why); liveQueue.abort(p.id, why).catch(() => {}); },
      stop: async duration => { await chain; return liveQueue.close(p.id, { duration }).catch(() => {}); },
      cancel: () => liveQueue.abort(p.id, USER_DROP + '捨棄錄音').catch(() => {}),
      text: () => liveText(p.id),
    };
  } catch { return null; }
}
/** 這場聚會的網頁錄音有邊錄邊傳、而且沒有失敗：回傳各小段的時間（整個原檔附上去時沿用，不重切、不清掉已經取回的逐字稿） */
export function liveChunksOf(pid, source = 'rec') {
  const s = liveQueue.get(pid);
  if (!s || s.source !== source || !s.segs.length || !['open', 'closing', 'done'].includes(s.state)) return null;
  return s.segs.map(x => ({ i: x.i, start: x.start, dur: x.dur, overlap: x.overlap || 0 }));
}

/* ---------- 來源二：已有的錄音檔，在這台裝置上無損切成小段 ---------- */
const TAIL_SEC = 30;        // 最後剩不到 30 秒就併進前一段
const MAX_AHEAD = 3;        // 最多先切好 3 段等著傳（不要把整個檔再複製一份到裝置上）
function planFile(D, L) {
  const out = [];
  for (let t = 0; t < D - 0.5;) {
    let dur = Math.min(L, D - t);
    if (D - (t + dur) < TAIL_SEC) dur = D - t;
    out.push({ i: out.length, start: t, dur });
    t += dur;
  }
  return out;
}
async function sliceLoop(p, file, info, plan, from, ctl) {
  const src = blobSource(file);
  for (const c of plan) {
    if (c.i < from) continue;
    // 前面還有幾段沒傳完就先等（沒有網路時也是停在這裏，恢復後繼續）
    while (!ctl.signal.aborted) {
      const s = liveQueue.get(p.id);
      if (!s || s.state !== 'open') return false;
      if (s.segs.filter(x => x.st === 'local').length < MAX_AHEAD) break;
      await new Promise(res => { const off = onLiveChange(pid => { if (pid === p.id) { off(); clearTimeout(t); res(); } }); const t = setTimeout(() => { off(); res(); }, 5000); });
    }
    if (ctl.signal.aborted) return false;
    const lead = c.i > 0 ? ROT_OVERLAP : 0;
    const piece = await sliceAudio(src, info, Math.max(0, c.start - lead), c.dur + lead);
    const ov = c.i > 0 ? Math.max(0, Math.min(10, c.start - piece.start)) : 0;
    const blob = new Blob([piece.bytes], { type: piece.mime });
    const ok = await liveQueue.add(p.id, { i: c.i, blob, mime: piece.mime, start: Math.round((piece.start + ov) * 1000) / 1000, dur: Math.round((piece.dur - ov) * 1000) / 1000, overlap: Math.round(ov * 1000) / 1000 });
    if (!ok) return false;
  }
  return true;
}
/**
 * 把已有的錄音檔（m4a／mp3／wav）在這台裝置上無損切成小段、邊切邊傳。切不了的格式回傳 { ok: false, why }，由呼叫端照舊走整檔流程。
 * 不等它切完就回傳（切段與上傳在背景進行）。
 */
export async function startFileLive(p, file, duration) {
  if (!liveEnabled() || slicing.has(p.id)) return { ok: false, why: '' };
  let info;
  try { info = await probeAudio(blobSource(file)); } catch (e) { return { ok: false, why: String(e && e.message || e) }; }
  if (!info || !info.sliceable) return { ok: false, why: (info && info.why) || '這個格式不能在裝置上切段' };
  const D = info.duration > 0 ? info.duration : duration;
  if (!(D >= SEG_MIN_AUTO_SEC)) return { ok: false, why: '錄音太短' };
  const plan = planFile(D, liveSegSec());
  await liveQueue.open(p.id, { source: 'file' });
  runSlice(p, file, info, plan, 0, D);
  return { ok: true, n: plan.length, duration: D };
}
function runSlice(p, file, info, plan, from, D) {
  const ctl = new AbortController();
  slicing.set(p.id, ctl);
  sliceLoop(p, file, info, plan, from, ctl).then(async done => {
    if (done) await liveQueue.close(p.id, { duration: D });
  }).catch(async e => {
    host.trace('裝置上切段失敗：' + (e && e.message || e));
    await liveQueue.abort(p.id, '切段失敗：' + (e && e.message || e)).catch(() => {});
  }).finally(() => { if (slicing.get(p.id) === ctl) slicing.delete(p.id); });
}
async function resumeFileLive(s) {
  const p = await projectOf(s.pid);
  const file = p ? await getOriginalFile(p) : null;
  if (!p || !file || slicing.has(s.pid)) { if (!slicing.has(s.pid)) await liveQueue.abort(s.pid, '原檔已不在這台裝置'); return; }
  const info = await probeAudio(blobSource(file));
  if (!info.sliceable) { await liveQueue.abort(s.pid, info.why); return; }
  const D = info.duration > 0 ? info.duration : (p.audio && p.audio.duration) || 0;
  runSlice(p, file, info, planFile(D, liveSegSec()), s.segs.length, D);
}
/** 聚會物件上沒有記到後端流程（另一份物件存檔時蓋掉了）：從佇列的紀錄補回來，第 2 步才取得回結果 */
export function relinkLive(p) {
  const s = p ? liveQueue.get(p.id) : null;
  if (!s || !s.pipelineId || p.pipeline || !['open', 'closing', 'done'].includes(s.state)) return false;
  p.pipeline = { id: s.pipelineId, at: s.createdAt, n: s.segs.length, orig: true, live: true };
  return true;
}
// 後端流程結束、結果取回（或已經不在了）：這場的佇列紀錄收掉
onPipelineEnd((p, id) => { const s = p ? liveQueue.get(p.id) : null; if (s && s.pipelineId === id && s.state !== 'open' && s.state !== 'closing') liveQueue.clear(p.id).catch(() => {}); });
/** 換掉錄音、刪除聚會：這場的小段與後端流程都作廢 */
export async function dropLive(pid, why = USER_DROP + '換了錄音') {
  const c = slicing.get(pid); if (c) c.abort();
  const s = liveQueue.get(pid);
  if (!s) return;
  if (s.state === 'done' || s.state === 'failed') await liveQueue.clear(pid);
  else await liveQueue.abort(pid, why);
}
export { planFile as _planFile };

__runtime.live = { liveBusy, liveChunksOf, dropLive };
