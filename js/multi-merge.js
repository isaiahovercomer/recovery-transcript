// 0.56.0：同場多錄音對齊與合併的純計算（不碰 DOM、不連網、不呼叫 AI；瀏覽器 Worker 與單元測試共用）。
// 時間換算（全程式統一）：src_time = off + (1 + rate) × ref_time。基準的第 0 秒＝這支的第 off 秒，所以
// off > 0：這支比基準早開始；off < 0：比基準晚開始（需求文件 R60 的文字說明寫反了，以公式 start = -off/(1+rate) 為準）。
// 每支錄音可以有好幾段（中途暫停過）：segs = [{ off, rate, s0, s1 }]，s0～s1 是「這支錄音自己的時間」範圍。

export const LIMITS = { files: 5, fileBytes: 1024 * 1024 * 1024, totalBytes: 2 * 1024 * 1024 * 1024, seconds: 4 * 3600, minSec: 5 };
export const TH = {
  envHz: 100, coarseSec: 120, coarseMax: 14, coarseMin: 7, coarseNcc: 0.22, coarseRatio: 0.8,
  fineSec: 20, fineLag: 0.4, fineNcc: 0.15, resid: 0.03, maxPpm: 1000, minOverlap: 10, jump: 0.5,
  frame: 0.02, floorPct: 0.15, smooth: 21, dwell: 50, ratio: 1.6, fade: 0.04, gainDb: 12, peak: 0.99, clip: 0.99,
};
export const LOW_HZ = 8000;

/* ---------- FFT ---------- */
const plans = new Map();
function plan(n) {
  let p = plans.get(n); if (p) return p;
  const cos = new Float32Array(n / 2), sin = new Float32Array(n / 2), rev = new Uint32Array(n);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = Math.sin(2 * Math.PI * i / n); }
  const bits = Math.log2(n);
  for (let i = 0; i < n; i++) rev[i] = (rev[i >> 1] >> 1) | ((i & 1) << (bits - 1));
  p = { cos, sin, rev }; if (plans.size > 4) plans.clear(); plans.set(n, p); return p;
}
export function fft(re, im, inv = false) {
  const n = re.length, { cos, sin, rev } = plan(n);
  for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1, step = n / size;
    for (let i = 0; i < n; i += size) for (let j = i, k = 0; j < i + half; j++, k += step) {
      const c = cos[k], s = inv ? sin[k] : -sin[k], a = re[j + half], b = im[j + half];
      const tr = a * c - b * s, ti = a * s + b * c;
      re[j + half] = re[j] - tr; im[j + half] = im[j] - ti; re[j] += tr; im[j] += ti;
    }
  }
  if (inv) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}
const pow2 = n => { let k = 1; while (k < n) k <<= 1; return k; };

/* ---------- 濾波與包絡 ---------- */
function biquad(f, high, hz) {
  const w = 2 * Math.PI * f / hz, c = Math.cos(w), a = Math.sin(w) / Math.SQRT2, a0 = 1 + a, b1 = high ? -(1 + c) : 1 - c, b0 = Math.abs(b1) / 2;
  return [b0 / a0, b1 / a0, b0 / a0, -2 * c / a0, (1 - a) / a0];
}
function biquadRun(x, [b0, b1, b2, a1, a2], z) {
  let [x1, x2, y1, y2] = z;
  for (let i = 0; i < x.length; i++) { const v = x[i]; let y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; if (y < 1e-15 && y > -1e-15) y = 0; x2 = x1; x1 = v; y2 = y1; y1 = y; x[i] = y; }
  z[0] = x1; z[1] = x2; z[2] = y1; z[3] = y2;
}
/** 30ms 窗、10ms 一點的音量包絡，取對數再扣掉前後 2 秒的平均：每支手機音量、底噪不同也比得起來 */
export function envelope(x, hz = LOW_HZ) {
  const hop = hz / TH.envHz, win = Math.round(hz * 0.03), n = Math.max(0, Math.floor((x.length - win) / hop) + 1), e = new Float32Array(n);
  let sum = 0, a = 0, b = 0, max = 0;
  for (let i = 0; i < n; i++) { const s = i * hop; while (b < s + win) { sum += x[b] * x[b]; b++; } while (a < s) { sum -= x[a] * x[a]; a++; } e[i] = Math.sqrt(Math.max(0, sum) / win); if (e[i] > max) max = e[i]; }
  const eps = Math.max(1e-6, max * 0.003);
  for (let i = 0; i < n; i++) e[i] = Math.log(e[i] + eps);
  const half = 200, pre = new Float64Array(n + 1); for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + e[i];
  const out = new Float32Array(n); for (let i = 0; i < n; i++) { const l = Math.max(0, i - half), r = Math.min(n, i + half + 1); out[i] = e[i] - (pre[r] - pre[l]) / (r - l); }
  return out;
}

/**
 * 邊讀邊分析一支錄音（Int16 單聲道，取樣率是 8000 的整數倍）：音框統計＋降到 8k 並濾出 300～3000Hz。
 * 濾波只往前跑一次：每支都用同一組，時間差互相抵銷；結果存成 Int16，2 小時約 115MB。
 */
export function analyzer(sr) {
  const D = Math.round(sr / LOW_HZ), T = D > 1 ? 24 * D + 1 : 1, taps = new Float32Array(T), st = frameStats(sr); let g = 0;
  for (let i = 0; i < T; i++) { const k = i - (T - 1) / 2, c = 0.92 / D; taps[i] = (k === 0 ? c : Math.sin(Math.PI * c * k) / (Math.PI * k)) * (T > 1 ? 0.54 - 0.46 * Math.cos(2 * Math.PI * i / (T - 1)) : 1); g += taps[i]; }
  for (let i = 0; i < T; i++) taps[i] /= g;
  let tail = new Float32Array(T - 1), phase = 0, total = 0; const low = [], q = [[300, true], [3000, false]].map(([f, h]) => ({ c: biquad(f, h, LOW_HZ), z: [0, 0, 0, 0] }));
  const head = new Float32Array(300 * LOW_HZ); let hn = 0;
  return {
    push(x) {
      st.push(x); total += x.length;
      const b = new Float32Array(tail.length + x.length); b.set(tail); b.set(x, tail.length);
      const n = Math.max(0, Math.ceil((x.length - phase) / D)), o = new Float32Array(n);
      for (let i = 0, p = phase; i < n; i++, p += D) { let v = 0; for (let j = 0; j < T; j++) v += taps[j] * b[p + j]; o[i] = v; }
      phase = phase + n * D - x.length; tail = b.slice(b.length - (T - 1));
      if (hn < head.length) { const k = Math.min(n, head.length - hn); head.set(o.subarray(0, k), hn); hn += k; }
      for (const { c, z } of q) biquadRun(o, c, z);
      const r = new Int16Array(n); for (let i = 0; i < n; i++) { const v = o[i] * 4; r[i] = v > 32767 ? 32767 : v < -32767 ? -32767 : v; } low.push(r);
    },
    end() {
      const x = new Int16Array(low.reduce((a, r) => a + r.length, 0)); let k = 0; for (const r of low) { x.set(r, k); k += r.length; } low.length = 0;
      const stats = st.end(); let loud = 0; for (const v of stats.rms) if (v > 0.0015) loud++;
      return { x, env: envelope(x), claps: clapCandidates(head.subarray(0, hn)), stats, dur: total / sr, quiet: loud * TH.frame < 3 };
    },
  };
}

/* ---------- 正規化互相關 ---------- */
/** 事先算好長的那一條，之後每個短段都可以重複用 */
export function prepareLong(y, segLen) {
  const N = pow2(y.length + segLen), re = new Float32Array(N), im = new Float32Array(N); re.set(y);
  fft(re, im);
  const e = new Float64Array(y.length + 1); for (let i = 0; i < y.length; i++) e[i + 1] = e[i] + y[i] * y[i];
  return { N, re, im, e, len: y.length };
}
/** 短段 x 在 L 的每個位置的相關係數；允許頭尾各凸出去一半。回傳最高分、位置（可為負）、別處第二高 */
export function searchLong(L, x, { guard = 2 * TH.envHz } = {}) {
  const { N, e, len } = L, m = x.length, re = new Float32Array(N), im = new Float32Array(N); re.set(x);
  let ex = 0; for (let i = 0; i < m; i++) ex += x[i] * x[i];
  if (!(ex > 1e-9) || !len) return null;
  fft(re, im);
  for (let i = 0; i < N; i++) { const a = re[i], b = -im[i]; re[i] = a * L.re[i] - b * L.im[i]; im[i] = a * L.im[i] + b * L.re[i]; }
  fft(re, im, true);
  const half = m >> 1, prefix = new Float64Array(m + 1); for (let i = 0; i < m; i++) prefix[i + 1] = prefix[i] + x[i] * x[i];
  const val = k => { const l = Math.max(0, k), r = Math.min(len, k + m); if (r - l < half) return -1; const ey = e[r] - e[l], exx = prefix[r - k] - prefix[l - k]; return ey > 1e-9 && exx > 1e-9 ? re[k < 0 ? k + N : k] / Math.sqrt(ey * exx) * Math.sqrt((r - l) / m) : -1; };
  let best = -2, at = 0; for (let k = -half; k < len - half; k++) { const v = val(k); if (v > best) { best = v; at = k; } }
  let second = 0; for (let k = -half; k < len - half; k++) if (Math.abs(k - at) > guard) { const v = val(k); if (v > second) second = v; }
  return { ncc: best, at, second };
}
/** 兩個等長的波形窗：b 相對 a 晚多少取樣點（±maxLag 內）。同時算 NCC 與 GCC-PHAT */
export function fineLag(a, b, maxLag) {
  const m = a.length, N = pow2(m * 2), ar = new Float32Array(N), ai = new Float32Array(N), br = new Float32Array(N), bi = new Float32Array(N);
  let ea = 0, eb = 0; for (let i = 0; i < m; i++) { ar[i] = a[i]; br[i] = b[i]; ea += a[i] * a[i]; eb += b[i] * b[i]; }
  if (!(ea > 1e-9) || !(eb > 1e-9)) return null;
  fft(ar, ai); fft(br, bi);
  const cr = new Float32Array(N), ci = new Float32Array(N), pr = new Float32Array(N), pi = new Float32Array(N);
  let mean = 0; for (let i = 0; i < N; i++) { cr[i] = ar[i] * br[i] + ai[i] * bi[i]; ci[i] = ar[i] * bi[i] - ai[i] * br[i]; mean += Math.hypot(cr[i], ci[i]); }
  mean = mean / N * 0.01 + 1e-12;
  for (let i = 0; i < N; i++) { const g = Math.hypot(cr[i], ci[i]) + mean; pr[i] = cr[i] / g; pi[i] = ci[i] / g; }
  fft(cr, ci, true); fft(pr, pi, true);
  const pick = r => { let v = -Infinity, k = 0; for (let l = -maxLag; l <= maxLag; l++) { const q = r[l < 0 ? l + N : l]; if (q > v) { v = q; k = l; } }
    const y = l => r[l < 0 ? l + N : l], d = y(k - 1) - 2 * v + y(k + 1); return { v, k, x: k + (d < 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (y(k - 1) - y(k + 1)) / d)) : 0) }; };
  const c = pick(cr), g = pick(pr), ncc = c.v / Math.sqrt(ea * eb);
  if (Math.abs(c.k) >= maxLag - 1) return { lag: c.x, ncc: 0 };         // 落在搜尋邊界：不可信
  return { lag: Math.abs(c.x - g.x) < 40 ? (c.x + g.x) / 2 : c.x, ncc };   // 40 點＝5ms
}

/* ---------- 直線擬合 ---------- */
const median = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0; };
/** pts=[{t, off}]：off = off0 + rate·t。先用 Theil–Sen 抓趨勢，依「和直線的差」去掉離群的，再最小平方。少於 3 點：固定偏移 */
export function fitLine(pts) {
  if (!pts.length) return null;
  const solve = q => { const n = q.length, mt = q.reduce((a, p) => a + p.t, 0) / n, mo = q.reduce((a, p) => a + p.off, 0) / n; let sxy = 0, sxx = 0; for (const p of q) { sxy += (p.t - mt) * (p.off - mo); sxx += (p.t - mt) ** 2; } const rate = sxx > 0 ? sxy / sxx : 0; return { off: mo - rate * mt, rate }; };
  const span = Math.max(...pts.map(p => p.t)) - Math.min(...pts.map(p => p.t));
  if (pts.length < 3 || span < 120) { const off = median(pts.map(p => p.off)); const used = pts.filter(p => Math.abs(p.off - off) <= TH.resid); return { off, rate: 0, used: used.length, resid: median(pts.map(p => Math.abs(p.off - off))) }; }
  const sl = []; for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) if (Math.abs(pts[j].t - pts[i].t) > 1) sl.push((pts[j].off - pts[i].off) / (pts[j].t - pts[i].t));
  const r0 = median(sl), o0 = median(pts.map(p => p.off - r0 * p.t));
  const used = pts.filter(p => Math.abs(p.off - o0 - r0 * p.t) <= TH.resid);
  const f = used.length >= 3 ? solve(used) : { off: o0, rate: r0 };
  return { ...f, used: used.length, resid: median(pts.map(p => Math.abs(p.off - f.off - f.rate * p.t))) };
}

/* ---------- 時間換算 ---------- */
export const refOf = (seg, s) => (s - seg.off) / (1 + seg.rate);
export const srcOf = (seg, t) => seg.off + (1 + seg.rate) * t;
/** 這支在基準時間軸上的有效範圍 [{seg, from, to}] */
export const spans = segs => segs.map(seg => ({ seg, from: refOf(seg, seg.s0), to: refOf(seg, seg.s1) })).filter(x => x.to > x.from);
/** 把「相對 B 的對應」換成「相對 A 的對應」：src = m(b)，b = n(a) */
export const compose = (m, n) => ({ off: m.off + (1 + m.rate) * n.off, rate: (1 + m.rate) * (1 + n.rate) - 1 });
/** 換基準：原本各支對舊基準的對應 → 對新基準（新基準只有一段時才換算） */
export function rebase(tracks, id) {
  const r = tracks.find(t => t.id === id); if (!r || !r.segs || r.segs.length !== 1) return null;
  const q = r.segs[0], inv = { off: -q.off / (1 + q.rate), rate: 1 / (1 + q.rate) - 1 };
  return tracks.map(t => ({ ...t, segs: t.id === id ? [{ off: 0, rate: 0, s0: q.s0, s1: q.s1 }] : (t.segs || []).map(s => ({ ...s, ...compose(s, inv) })) }));
}
/** 手動微調：延後 sec 秒＝整支往右移 */
export const shiftSegs = (segs, sec) => segs.map(s => ({ ...s, off: s.off - sec * (1 + s.rate) }));

/* ---------- 拍手 ---------- */
/** 前 5 分鐘裏又短又突出的聲音（秒），最多 6 個 */
export function clapCandidates(x, hz = LOW_HZ) {
  const w = Math.round(hz * 0.005), n = Math.min(Math.floor(x.length / w), Math.floor(300 / 0.005)), e = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let j = i * w; j < (i + 1) * w; j++) s += x[j] * x[j]; e[i] = Math.sqrt(s / w); }
  const out = [];
  for (let i = 30; i < n - 30; i++) {
    if (e[i] < e[i - 1] || e[i] < e[i + 1]) continue;
    let before = 0, after = 0; for (let j = 3; j < 25; j++) before = Math.max(before, e[i - j]); for (let j = 16; j < 30; j++) after = Math.max(after, e[i + j]);
    if (e[i] > 6 * (before + 1e-5) && e[i] > 3 * (after + 1e-5)) out.push({ t: i * 0.005, v: e[i] });
  }
  return out.sort((a, b) => b.v - a.v).slice(0, 6).sort((a, b) => a.t - b.t).map(c => c.t);
}

/* ---------- 對齊 ---------- */
const slice = (x, at, m) => { const o = new Float32Array(m), s = Math.max(0, at), e = Math.min(x.length, at + m); if (e > s) o.set(x.subarray(s, e), s - at); return o; };
/** 在「這支的 s 秒」附近量細偏移：回傳 {t: 基準時間, off, ncc} 或 null */
export function measure(ref, src, s, off, { sec = TH.fineSec, lag = TH.fineLag } = {}) {
  const m = Math.round(sec * LOW_HZ), a = Math.round(s * LOW_HZ), b = Math.round((s - off) * LOW_HZ);
  if (a < 0 || b < 0 || a + m > src.x.length || b + m > ref.x.length) return null;
  const r = fineLag(slice(ref.x, b, m), slice(src.x, a, m), Math.round(lag * LOW_HZ));
  if (!r) return null;
  const o = (a - b + r.lag) / LOW_HZ, mid = s + sec / 2;
  return { t: mid - o, off: o, ncc: r.ncc };
}
/** 一組穩定的粗偏移 → 細擬合。anchors=[{s, off}]（s＝這支的時間） */
function refine(ref, src, anchors, s0, s1) {
  const sec = Math.min(TH.fineSec, Math.max(3, (s1 - s0) / 3)), pts = [];
  const at = [...anchors].sort((a, b) => a.s - b.s), near = s => at.reduce((p, q) => (Math.abs(q.s - s) < Math.abs(p.s - s) ? q : p)).off;
  let lo = Infinity, hi = -Infinity; for (const a of at) { lo = Math.min(lo, a.s, a.off); hi = Math.max(hi, a.s); }
  // 重疊範圍平均取 13 個窗
  const from = Math.max(s0, near(s0)), to = Math.min(s1, near(s1) + ref.x.length / LOW_HZ) - sec;
  const n = Math.max(1, Math.min(13, Math.floor((to - from) / sec) + 1));
  for (let i = 0; i < n; i++) { const s = n === 1 ? from : from + (to - from) * i / (n - 1), r = measure(ref, src, s, near(s), { sec }); if (r) pts.push(r); }
  const good = pts.filter(p => p.ncc >= TH.fineNcc), f = fitLine(good);
  return f ? { ...f, good: good.length, tried: pts.length, overlap: Math.max(0, to + sec - from), ncc: median(good.map(p => p.ncc)) } : null;
}
/** 使用者指定的偏移（拍手或微調）：附近 ±0.4 秒若量得到一致的結果就修準並補上漂移，量不到就用固定偏移 */
export function fixAt(ref, src, off) {
  const dur = src.x.length / LOW_HZ, f = refine(ref, src, [{ s: 0, off }], 0, dur), ok = f && f.used >= 2 && f.used >= f.tried * 0.5 && f.resid <= TH.resid && Math.abs(f.rate) <= TH.maxPpm / 1e6;
  return { refined: !!ok, segs: [{ off: ok ? f.off : off, rate: ok ? f.rate : 0, s0: 0, s1: dur }] };
}
/** 兩段偏移之間：用 4 秒小窗二分找出這支錄音在哪一秒換到後一個偏移 */
function boundary(ref, src, g1, g2, lo, hi) {
  const score = (s, off) => { const r = measure(ref, src, s, off, { sec: 4, lag: 0.15 }); return r ? r.ncc : 0; };
  while (hi - lo > 2.5) { const m = (lo + hi) / 2; if (score(m - 2, g1) >= score(m - 2, g2)) lo = m; else hi = m; }
  return (lo + hi) / 2;
}
/**
 * 一支對基準。a = { x: 濾過的 8k 波形, env, claps, L? }；回傳
 * { ok, segs, reason?, pause?, refPause?, resid, ncc }；reason：overlap／nomatch／unsure／drift
 */
export function alignPair(ref, src) {
  const H = TH.envHz, dur = src.x.length / LOW_HZ, len = Math.min(TH.coarseSec, Math.max(TH.minOverlap, Math.min(dur, ref.x.length / LOW_HZ) / 3)), m = Math.round(len * H);
  if (dur < TH.minSec || ref.x.length / LOW_HZ < TH.minSec) return { ok: false, reason: 'overlap' };
  if (!ref.L || ref.Lm !== m) { ref.L = prepareLong(ref.env, m); ref.Lm = m; }
  const n = Math.max(1, Math.min(TH.coarseMax, Math.max(TH.coarseMin, Math.ceil(dur / 600)), Math.floor(dur / (len / 2)))), votes = [];
  for (let i = 0; i < n; i++) {
    const s = n === 1 ? 0 : (dur - len) * i / (n - 1), r = searchLong(ref.L, slice(src.env, Math.round(s * H), Math.min(m, src.env.length)));
    if (r && r.ncc >= TH.coarseNcc && r.second <= TH.coarseRatio * r.ncc) votes.push({ s, mid: s + len / 2, off: s - r.at / H, ncc: r.ncc });
  }
  // 相鄰的票差不多＝同一段；差超過半秒＝中途停過
  const groups = [];
  for (const v of votes) { const g = groups[groups.length - 1]; if (g && Math.abs(g[g.length - 1].off - v.off) <= TH.jump) g.push(v); else groups.push([v]); }
  // 單獨一票、前後兩票彼此一致：那一票是誤判
  for (let i = groups.length - 2; i > 0; i--) if (groups[i].length === 1 && Math.abs(groups[i - 1].at(-1).off - groups[i + 1][0].off) <= TH.jump * 2) { groups[i - 1].push(...groups[i + 1]); groups.splice(i, 2); }
  let gs = groups.length > 1 ? groups.filter(g => g.length >= 2) : groups;
  if (!gs.length) {   // 粗對齊沒有一致的結果：試試拍手（只當候選，仍要用別處的聲音驗證）
    let best = null;
    for (const a of src.claps || []) for (const b of ref.claps || []) { const off = a - b, f = refine(ref, src, [{ s: 0, off }], 0, dur); if (f && f.good >= 2 && f.good >= f.tried * 0.5 && f.resid <= TH.resid && (!best || f.good > best.f.good)) best = { off, f }; }
    if (!best) return { ok: false, reason: votes.length ? 'unsure' : 'nomatch' };
    gs = [[{ s: 0, mid: 0, off: best.off, ncc: best.f.ncc }]];
  }
  const cuts = [0];
  for (let i = 1; i < gs.length; i++) cuts.push(boundary(ref, src, gs[i - 1].at(-1).off, gs[i][0].off, gs[i - 1].at(-1).mid, gs[i][0].mid));
  cuts.push(dur);
  const segs = [], fits = [];
  for (let i = 0; i < gs.length; i++) {
    const f = refine(ref, src, gs[i], cuts[i], cuts[i + 1]);
    if (!f || !f.good) return { ok: false, reason: 'unsure' };
    fits.push(f); segs.push({ off: f.off, rate: f.rate, s0: cuts[i], s1: cuts[i + 1] });
  }
  const f0 = fits.reduce((a, b) => (b.overlap > a.overlap ? b : a)), refPause = gs.some((g, i) => i && g[0].off > gs[i - 1].at(-1).off);
  const base = { segs, pause: gs.length > 1, refPause, resid: f0.resid, ncc: f0.ncc, windows: f0.good };
  if (fits.some(f => f.overlap < TH.minOverlap)) return { ...base, ok: false, reason: 'overlap' };
  if (fits.some(f => Math.abs(f.rate) > TH.maxPpm / 1e6)) return { ...base, ok: false, reason: 'drift' };
  if (fits.some(f => f.resid > TH.resid || (f.overlap >= 600 && f.used < 3) || f.used < Math.min(2, f.tried))) return { ...base, ok: false, reason: 'unsure' };
  return { ...base, ok: true };
}
/** 全部對齊。list=[{id, x, env, claps}]；refId 指定基準（不給＝最長的）。回傳 { refId, tracks:[{id, ok, segs, reason…}] } */
export function alignAll(list, { refId = '', onStep = () => {} } = {}) {
  const longest = [...list].sort((a, b) => b.x.length - a.x.length)[0];
  const tryRef = id => {
    const ref = list.find(t => t.id === id) || longest, res = new Map([[ref.id, { id: ref.id, ok: true, segs: [{ off: 0, rate: 0, s0: 0, s1: ref.x.length / LOW_HZ }] }]]);
    const others = list.filter(t => t !== ref);
    others.forEach((t, i) => { onStep(i, others.length); res.set(t.id, { id: t.id, ...alignPair(ref, t) }); });
    // 和基準對不上的，透過已經對好的另一支間接對
    for (const t of others) if (!res.get(t.id).ok) for (const via of others) {
      const v = res.get(via.id); if (via === t || !v.ok || v.via || v.segs.length !== 1) continue;
      const r = alignPair(via, t); if (!r.ok) continue;
      res.set(t.id, { id: t.id, ...r, segs: r.segs.map(s => ({ ...s, ...compose(s, v.segs[0]) })), via: via.id }); break;
    }
    return { refId: ref.id, tracks: list.map(t => res.get(t.id)) };
  };
  let out = tryRef(refId || longest.id);
  if (!refId && out.tracks.some(t => t.refPause)) {   // 停過的是基準自己：換一支沒停過的當基準，暫停期間的聲音才不會不見
    for (const t of [...list].sort((a, b) => b.x.length - a.x.length)) if (t.id !== out.refId) { const o = tryRef(t.id); if (!o.tracks.some(q => q.refPause)) { out = o; break; } }
  }
  for (const t of out.tracks) if (t.refPause) { t.ok = false; t.reason = 'refpause'; }
  for (const t of list) { t.L = null; }
  return out;
}

/* ---------- 音框統計（一次掃過一支就好） ---------- */
/** 20ms 一框：RMS、峰值、是否削波 */
export function frameStats(sampleRate) {
  const w = Math.round(sampleRate * TH.frame); let rms = new Float32Array(4096), peak = new Float32Array(4096), clip = new Uint8Array(4096), n = 0, k = 0, s = 0, p = 0, c = 0;
  const grow = () => { const g = a => { const b = new a.constructor(a.length * 2); b.set(a); return b; }; rms = g(rms); peak = g(peak); clip = g(clip); };
  const close = m => { if (n >= rms.length) grow(); rms[n] = Math.sqrt(s / m); peak[n] = p; clip[n] = c > m * 0.01 ? 1 : 0; n++; k = s = p = c = 0; };
  return { push(x) { for (let i = 0; i < x.length; i++) { const v = x[i] / 32768, a = v < 0 ? -v : v; s += v * v; if (a > p) p = a; if (a >= TH.clip) c++; if (++k === w) close(w); } },
    end() { if (k > w / 2) close(k); return { rms: rms.slice(0, n), peak: peak.slice(0, n), clip: clip.slice(0, n) }; } };
}
const pct = (arr, q) => { if (!arr.length) return 0; const a = Float32Array.from(arr).sort(); return a[Math.min(a.length - 1, Math.floor(a.length * q))]; };

/* ---------- 選軌 ---------- */
/**
 * tracks=[{ id, segs, stats }]；回傳 { start, dur, runs:[{f0, f1, k}]（k＝第幾支，-1＝都沒有）, gains, scale, gaps, share, switches }
 * mode 'mix'：只算有效範圍、增益，不選軌。
 */
export function planMerge(tracks, refIdx = 0, { mode = 'best' } = {}) {
  const F = TH.frame, sp = tracks.map(t => spans(t.segs)), all = sp.flat();
  const start = Math.min(...all.map(s => s.from)), end = Math.max(...all.map(s => s.to)), n = Math.max(1, Math.ceil((end - start) / F));
  const level = tracks.map(t => { const a = []; for (const r of t.stats.rms) if (r > 1e-4) a.push(r); return { floor: Math.max(1e-5, pct(a, TH.floorPct)), loud: pct(a, 0.9) }; });
  const target = median(level.filter(l => l.loud > 0).map(l => l.loud)), lim = 10 ** (TH.gainDb / 20);
  const gains = level.map(l => (l.loud > 0 ? Math.max(1 / lim, Math.min(lim, target / l.loud)) : 1));
  const T = tracks.length, valid = tracks.map(() => new Uint8Array(n)), score = tracks.map(() => new Float32Array(n)); let peak = 0;
  tracks.forEach((t, k) => {
    const raw = new Float32Array(n), { rms, clip, peak: pk } = t.stats;
    for (const { seg, from, to } of sp[k]) {
      const a = Math.max(0, Math.ceil((from - start) / F - 1e-6)), b = Math.min(n, Math.ceil((to - start) / F - 1e-6));
      for (let i = a; i < b; i++) { const j = Math.floor(srcOf(seg, start + (i + 0.5) * F) / F); if (j < 0 || j >= rms.length) continue; valid[k][i] = 1; raw[i] = clip[j] ? 0 : rms[j] / level[k].floor; const q = pk[j] * gains[k]; if (q > peak) peak = q; }
    }
    const h = TH.smooth >> 1; let s = 0; for (let i = 0; i < Math.min(n, h); i++) s += raw[i];
    for (let i = 0; i < n; i++) { if (i + h < n) s += raw[i + h]; if (i - h - 1 >= 0) s -= raw[i - h - 1]; score[k][i] = valid[k][i] ? Math.max(1e-6, s / TH.smooth) : 0; }
  });
  const best = i => { let b = -1, v = 0; for (let k = 0; k < T; k++) if (valid[k][i] && score[k][i] > v) { v = score[k][i]; b = k; } if (b >= 0 && v < 1.3 && valid[refIdx] && valid[refIdx][i]) b = refIdx; return b; };
  const runs = []; let cur = -2, since = 0; const gaps = [];
  for (let i = 0; i < n; i++) {
    let want = cur;
    if (cur < 0 || !valid[cur][i]) want = best(i);
    else if (i - since >= TH.dwell) { const b = best(i); if (b >= 0 && b !== cur && score[b][i] >= TH.ratio * score[cur][i]) want = b; }
    if (want !== cur) { runs.push({ f0: i, f1: i, k: want }); cur = want; since = i; }
    runs[runs.length - 1].f1 = i + 1;
  }
  const use = new Float64Array(T); for (const r of runs) { if (r.k >= 0) use[r.k] += r.f1 - r.f0; else if ((r.f1 - r.f0) * F >= 0.5) gaps.push({ from: r.f0 * F, to: r.f1 * F }); }
  return { mode, start, dur: end - start, frames: n, runs, gains, scale: peak > TH.peak ? TH.peak / peak : 1, gaps, share: [...use].map(u => u / n), switches: runs.filter((r, i) => i && r.k >= 0 && runs[i - 1].k >= 0).map(r => r.f0 * F) };
}

/* ---------- 輸出 ---------- */
/** 三次內插取一段（比線性少損失高音）。read(a,b) 同步給出 Int16 的 [a,b)（超出範圍要補 0） */
function resampleInto(out, w, seg, start, sr, i0, i1, read, gain) {
  const step = 1 + seg.rate, p0 = srcOf(seg, start + i0 / sr) * sr, a = Math.floor(p0) - 1, b = Math.ceil(p0 + step * (i1 - i0)) + 3, x = read(a, b);
  for (let i = i0; i < i1; i++) {
    const g = w ? w[i - i0] : 1; if (!g) continue;
    const p = p0 + step * (i - i0) - a, j = p | 0, f = p - j, y0 = x[j - 1] || 0, y1 = x[j] || 0, y2 = x[j + 1] || 0, y3 = x[j + 2] || 0;
    const c1 = (y2 - y0) / 2, c2 = y0 - 2.5 * y1 + 2 * y2 - y3 / 2, c3 = (y3 - y0) / 2 + 1.5 * (y1 - y2);
    out[i - i0] += (((c3 * f + c2) * f + c1) * f + y1) * gain * g;
  }
}
/**
 * 算出輸出的 [i0,i1) 取樣點（Int16）。readers[k](a,b) 給第 k 支的原始取樣。
 * 只有「當時有效」的錄音會用到；至少一支有效時權重總和是 1。
 */
export function renderBlock(plan, tracks, sr, i0, i1, readers) {
  const n = i1 - i0, F = Math.round(sr * TH.frame), fade = Math.round(sr * TH.fade), W = tracks.map(() => null), wt = k => W[k] || (W[k] = new Float32Array(n));
  const sp = tracks.map(t => spans(t.segs).map(s => ({ seg: s.seg, a: Math.ceil((s.from - plan.start) * sr - 1e-6), b: Math.floor((s.to - plan.start) * sr + 1e-6) })));
  if (plan.mode === 'mix') tracks.forEach((_, k) => { for (const s of sp[k]) { const w = wt(k); for (let i = Math.max(i0, s.a); i < Math.min(i1, s.b); i++) w[i - i0] = 1; } });
  else {
    for (let r = 0; r < plan.runs.length; r++) {
      const { f0, f1, k } = plan.runs[r]; if (k < 0) continue;
      const a = f0 * F, b = f1 * F, before = r > 0 && plan.runs[r - 1].k >= 0, after = r < plan.runs.length - 1 && plan.runs[r + 1].k >= 0;
      const x0 = Math.max(i0, a - (before ? fade : 0)), x1 = Math.min(i1, b + (after ? fade : r === plan.runs.length - 1 ? F : 0)); if (x1 <= x0) continue;
      const w = wt(k);
      for (let i = x0; i < x1; i++) {
        let g = 1;
        if (before && i < a + fade) g = Math.sin(Math.PI / 2 * Math.max(0, i - (a - fade)) / (2 * fade));
        if (after && i >= b - fade) g = Math.min(g, Math.cos(Math.PI / 2 * Math.min(1, (i - (b - fade)) / (2 * fade))));
        w[i - i0] = Math.max(w[i - i0], g);
      }
    }
    // 沒有錄到的地方權重歸零
    tracks.forEach((_, k) => { const w = W[k]; if (!w) return; const ok = new Uint8Array(n); for (const s of sp[k]) ok.fill(1, Math.max(0, Math.min(n, s.a - i0)), Math.max(0, Math.min(n, s.b - i0))); for (let i = 0; i < n; i++) if (!ok[i]) w[i] = 0; });
  }
  const sum = new Float32Array(n); for (const w of W) if (w) for (let i = 0; i < n; i++) sum[i] += w[i];
  for (const w of W) if (w) for (let i = 0; i < n; i++) if (sum[i] > 0) w[i] /= sum[i];
  const out = new Float32Array(n);
  tracks.forEach((_, k) => { const w = W[k]; if (!w) return; for (const s of sp[k]) { const a = Math.max(i0, s.a), b = Math.min(i1, s.b); if (b > a && w.subarray(a - i0, b - i0).some(v => v > 0)) resampleInto(out.subarray(a - i0, b - i0), w.subarray(a - i0, b - i0), s.seg, plan.start, sr, a, b, readers[k], plan.gains[k] * plan.scale); } });
  const pcm = new Int16Array(n), top = Math.floor(32767 * TH.peak); for (let i = 0; i < n; i++) { const v = Math.round(out[i]); pcm[i] = v > top ? top : v < -top ? -top : v; }
  return pcm;
}
export const outSamples = (plan, sr) => Math.round(plan.dur * sr);

/* ---------- 給畫面用的說明 ---------- */
const hms = s => { const t = Math.max(0, Math.round(s)), p = n => String(n).padStart(2, '0'); return `${p(Math.floor(t / 3600))}:${p(Math.floor(t / 60) % 60)}:${p(t % 60)}`; };
/** 這支什麼時候才開始、提早結束、中間停過（以合併後的時間說明） */
export function coverageNotes(segs, plan) {
  const s = spans(segs), out = []; if (!s.length) return out;
  const a = s[0].from - plan.start, b = s[s.length - 1].to - plan.start;
  if (a > 5) out.push(`這支錄音從 ${hms(a)} 才開始，之前使用其他錄音`);
  for (let i = 1; i < s.length; i++) out.push(`這支錄音在 ${hms(s[i - 1].to - plan.start)}～${hms(s[i].from - plan.start)} 停過，這段使用其他錄音`);
  if (plan.dur - b > 5) out.push(`這支錄音在 ${hms(b)} 結束，之後使用其他錄音`);
  return out;
}
export const REASONS = {
  nomatch: '和其他錄音的內容對不上，可能不是同一場會議，或是前後接續錄的',
  unsure: '對齊的位置不夠確定',
  overlap: '和其他錄音重疊不到 10 秒',
  drift: '時間快慢差太多，可能被調過播放速度',
  refpause: '中途可能停過，自動分段沒有成功',
  short: '太短或幾乎沒有聲音，不能自動對齊',
};
