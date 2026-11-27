// 自動判斷降噪強度、找語句空白處切段、合併重疊文字
import { norm, containment } from './text.js';

export const DEFAULT_CHUNK_MIN = 9;
export const HARD_CUT_OVERLAP_SEC = 3;

let modelReady = false;
export async function ensureModel(ff) {
  if (modelReady) return;
  const buf = new Uint8Array(await (await fetch('vendor/rnnoise/sh.rnnn')).arrayBuffer());
  try { await ff.createDir('/models'); } catch {}
  await ff.writeFile('/models/sh.rnnn', buf);
  modelReady = true;
}

async function readPcm(ff, input, start, len) {
  await ff.exec(['-ss', String(start), '-t', String(len), '-i', input, '-vn', '-ac', '1', '-ar', '16000', '-f', 'f32le', '-y', '/an.raw']);
  const d = await ff.readFile('/an.raw'); await ff.deleteFile('/an.raw');
  return new Float32Array(d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength));
}

/** 量測：每 20ms 的音量（dB）、低頻比例、破音 */
export function measure(x) {
  const F = 320, a = Math.exp(-2 * Math.PI * 120 / 16000);
  const db = [], lp = []; let y = 0, clip = 0;
  for (let i = 0; i + F <= x.length; i += F) {
    let e = 0, el = 0;
    for (let j = i; j < i + F; j++) { const s = x[j]; y = (1 - a) * s + a * y; e += s * s; el += y * y; if (s > 0.98 || s < -0.98) clip++; }
    db.push(10 * Math.log10(e / F + 1e-12)); lp.push(el / (e + 1e-12));
  }
  if (!db.length) return null;
  const sorted = [...db].sort((p, q) => p - q);
  const P = q => sorted[Math.floor(q * (sorted.length - 1))];
  const noise = P(0.1), speech = P(0.9), cut = P(0.3);
  let hs = 0, hn = 0; db.forEach((d, k) => { if (d <= cut) { hs += lp[k]; hn++; } });
  return { noise, speech, snr: speech - noise, hum: hn ? hs / hn : 0, clip: clip / x.length };
}

/**
 * 擷取約 60 秒（開頭附近 30 秒＋中段 30 秒）判斷要怎麼處理。
 * 回傳 {filters:[], text:'給人看的判斷說明', stats}
 */
export async function analyzeAudio(ff, input, duration) {
  await ensureModel(ff);
  const wins = duration > 600 ? [[30, 30], [Math.floor(duration / 2), 30]] : [[duration > 90 ? 20 : 0, Math.min(60, duration || 60)]];
  const parts = [];
  for (const [s, l] of wins) parts.push(await readPcm(ff, input, s, l));
  const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
  const st = measure(all);
  if (!st) return { filters: [], text: '無法分析（檔案太短）', stats: null };
  const plan = planAudioEnhance(st);
  return { ...plan, stats: st };
}

/**
 * 依音量與訊噪比決定降噪強度與正規化。純函數，可單測。
 * 人聲絕對音量偏低（如 -26 dB）時：先溫和提高音量，並避免用最強制噪把人聲當噪音吃掉。
 */
export function planAudioEnhance(st) {
  if (!st) return { filters: [], pre: [], den: [], post: [], dfn: 0, gainDb: 0, text: '無法分析（檔案太短）', notes: [] };
  const pre = [], den = [], post = [], notes = [];
  if (st.hum > 0.6 && st.noise > -65) { pre.push('highpass=f=110'); notes.push('有低頻嗡嗡聲，濾掉 110Hz 以下'); }
  else pre.push('highpass=f=75');
  const speech = Number(st.speech);
  const quiet = speech < -32, soft = speech < -24;
  let lvl, dfn = 0;
  if (st.snr >= 32) { lvl = '很乾淨，只做輕微降噪'; den.push('afftdn=nr=6:nf=-50'); }
  else if (st.snr >= 22) { lvl = '有一些背景聲，AI 降噪（輕）'; dfn = 18; den.push('arnndn=m=/models/sh.rnnn:mix=0.7'); }
  else if (st.snr >= 14) { lvl = '背景噪音明顯，AI 降噪（中）'; dfn = 30; den.push('arnndn=m=/models/sh.rnnn'); }
  else {
    lvl = '很吵，AI 降噪（強）';
    dfn = 100;
    den.push('arnndn=m=/models/sh.rnnn', 'afftdn=nr=10:nf=-40');
  }
  // 小聲錄音：不要用最強制噪（否則人聲接近靜音，ASR 容易進入重複幻覺）
  if (quiet) {
    dfn = Math.min(dfn, 18);
    if (den.length && st.snr < 14) den.splice(0, den.length, 'arnndn=m=/models/sh.rnnn:mix=0.7');
  } else if (soft) dfn = Math.min(dfn, 30);
  let gainDb = 0;
  if (Number.isFinite(speech) && speech < -20) {
    gainDb = Math.min(20, -16 - speech);
    pre.push(`volume=${Math.pow(10, gainDb / 20).toFixed(4)}`);
    notes.push(`人聲偏小（約 ${Math.round(speech)} dB），先提高 ${Math.round(gainDb)} dB 再辨識`);
  }
  post.push('equalizer=f=250:t=q:w=1.2:g=-2', 'equalizer=f=3000:t=q:w=1:g=3', 'lowpass=f=7600');
  post.push(`dynaudnorm=f=200:g=11:p=0.9:m=${quiet ? 16 : soft ? 12 : 8}`);
  if (gainDb > 0) post.push('alimiter=limit=0.95');
  const filters = [...pre, ...den, ...post];
  if (st.clip > 0.001) notes.push('有破音（錄音時音量太大），這部分無法完全修復');
  const text = `判斷：${lvl}${notes.length ? '；' + notes.join('；') : ''}。（訊噪比約 ${Math.round(st.snr)} dB）`;
  return { filters, pre, den, post, dfn, gainDb, text, notes };
}

/** 找出整個檔案的安靜片段 [{start, end}] */
export async function detectSilences(ff, input, { noise = -40, minDur = 0.3 } = {}) {
  const out = []; let pending = null;
  const onLog = ({ message }) => {
    let m;
    if ((m = message.match(/silence_start:\s*(-?[\d.]+)/))) pending = Math.max(0, +m[1]);
    else if ((m = message.match(/silence_end:\s*([\d.]+)/)) && pending != null) { out.push({ start: pending, end: +m[1] }); pending = null; }
  };
  ff.on('log', onLog);
  try { await ff.exec(['-i', input, '-af', `silencedetect=n=${noise}dB:d=${minDur}`, '-f', 'null', '-']); }
  finally { ff.off('log', onLog); }
  return out;
}

/**
 * 每約 target 秒切一刀，切在附近最長的停頓中間（不切在講話中）；
 * 找不到停頓（一直在講）才硬切，並讓下一段往前重疊 3 秒，轉文字後再去掉重複。
 */
export function chooseCuts(silences, duration, target) {
  const cuts = [];
  let last = 0;
  while (duration - last > target * 1.25) {
    const T = last + target;
    const cand = silences.filter(s => { const mid = (s.start + s.end) / 2; return mid > T - 150 && mid < T + 60 && mid > last + 60; });
    if (cand.length) {
      // 停頓越長越好（超過 2 秒都算一樣好），但也不要離目標時間太遠
      const score = s => Math.min(s.end - s.start, 2) - Math.abs((s.start + s.end) / 2 - T) / 90;
      const best = cand.sort((a, b) => score(b) - score(a))[0];
      const at = (best.start + best.end) / 2;
      cuts.push({ at, overlap: 0, pause: best.end - best.start });
      last = at;
    } else {
      cuts.push({ at: T, overlap: 3, pause: 0 });
      last = T;
    }
  }
  return cuts;
}

/** 依切點組成各段起迄（硬切時下一段往前重疊 HARD_CUT_OVERLAP_SEC 秒） */
export function chunkBounds(duration, targetSec, silences = []) {
  const cuts = chooseCuts(silences, duration, targetSec);
  const bounds = [];
  let st = 0, ov = 0;
  for (const c of cuts) {
    bounds.push({ start: Math.max(0, st - ov), end: c.at, overlap: ov });
    st = c.at;
    ov = c.overlap || 0;
  }
  bounds.push({ start: Math.max(0, st - ov), end: duration || 0, overlap: ov });
  return { cuts, bounds };
}

/** 下一段開頭若重複了上一段結尾（重疊切段時），把重複的字去掉 */
export function dedupeHead(prev, cur) {
  if (!prev || !cur) return cur;
  const tail = norm(prev.slice(-200));
  const headRaw = cur.slice(0, 200);
  let best = 0;
  for (let k = Math.min(60, norm(headRaw).length); k >= 6; k--) {
    const h = norm(headRaw).slice(0, k), t = tail.slice(-k);
    if ((containment(h, t) + containment(t, h)) / 2 >= 0.9) { best = k; break; }
  }
  if (!best) return cur;
  // 把正規化後的 best 個字對回原文位置
  let count = 0, i = 0;
  while (i < cur.length && count < best) { if (norm(cur[i])) count++; i++; }
  while (i < cur.length && /[，。、；：？！\s]/.test(cur[i])) i++;
  return cur.slice(i);
}
