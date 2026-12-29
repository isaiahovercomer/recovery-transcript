// 0.56.0：同場多錄音的背景運算（分析、對齊、選軌、合併），畫面不會卡住。只做一般音訊計算，不連網、不呼叫 AI。
import { analyzer, alignAll, alignPair, planMerge, renderBlock, outSamples, fixAt, measure, spans, srcOf, TH } from './multi-merge.js';

const T = new Map();   // id → { blob, sr, x, env, claps, stats }
let stop = 0;
const post = (m, tr) => self.postMessage(m, tr || []);
const pcmOf = async (t, a, b) => {   // 原始取樣 [a,b)，超出範圍補 0
  const n = t.blob.size >> 1, s = Math.max(0, Math.min(n, a)), e = Math.max(s, Math.min(n, b)), out = new Int16Array(b - a);
  if (e > s) out.set(new Int16Array(await t.blob.slice(s * 2, e * 2).arrayBuffer()), s - a);
  return out;
};
async function analyze({ id, blob, sr }) {
  const an = analyzer(sr), step = sr * 30, n = blob.size >> 1;
  for (let i = 0; i < n; i += step) an.push(new Int16Array(await blob.slice(i * 2, Math.min(n, i + step) * 2).arrayBuffer()));
  const r = an.end(); T.set(id, { id, blob, sr, ...r });
  return { dur: r.dur, claps: r.claps, quiet: r.quiet };
}
/** 算 [i0,i1) 這一塊：先把每支會用到的範圍讀進來，再同步計算 */
async function block(plan, tracks, sr, i0, i1) {
  const parts = await Promise.all(tracks.map(async (t, k) => {
    const got = [];
    if (plan.mode !== 'mix') { const F = TH.frame, a = i0 / sr - 0.1, b = i1 / sr + 0.1; if (!plan.runs.some(r => r.k === k && r.f1 * F > a && r.f0 * F < b)) return got; }
    for (const { seg, from, to } of spans(t.segs)) {
      const a = Math.max(from, plan.start + i0 / sr), b = Math.min(to, plan.start + i1 / sr); if (b <= a) continue;
      const s = Math.floor(srcOf(seg, a) * sr) - 8, e = Math.ceil(srcOf(seg, b) * sr) + 8; got.push({ s, e, x: await pcmOf(T.get(t.id), s, e) });
    }
    return got;
  }));
  const readers = parts.map(list => (a, b) => { const g = list.find(q => a >= q.s && b <= q.e) || list.find(q => b > q.s && a < q.e), out = new Int16Array(b - a); if (g) { const s = Math.max(a, g.s), e = Math.min(b, g.e); if (e > s) out.set(g.x.subarray(s - g.s, e - g.s), s - a); } return out; });
  return renderBlock(plan, tracks, sr, i0, i1, readers);
}
const lowOf = pcm => sr => { const an = analyzer(sr); an.push(pcm); return an.end(); };
/** 合併後在前、中、後各取一點，和每支原錄音比剩餘的時間差（毫秒） */
async function verify(plan, tracks, sr) {
  const out = [];
  for (const t of tracks) for (const f of [0.08, 0.5, 0.92]) {
    const list = spans(t.segs), tot = list.reduce((a, s) => a + s.to - s.from, 0); let left = tot * f, hit = null;
    for (const s of list) { if (left <= s.to - s.from) { hit = { ...s, at: s.from + left }; break; } left -= s.to - s.from; }
    if (!hit || hit.at + 14 > hit.to || hit.at - 1 < hit.from) continue;
    const i0 = Math.round((hit.at - plan.start) * sr), pcm = await block(plan, tracks, sr, i0, i0 + sr * 12), m = lowOf(pcm)(sr);
    if (m.quiet) continue;
    const s = srcOf(hit.seg, hit.at + 1), src = T.get(t.id), r = measure({ x: m.x }, src, s, s - 1, { sec: 10, lag: 0.2 });
    if (r && r.ncc >= 0.2) out.push({ id: t.id, at: hit.at - plan.start, ms: (r.off - (s - 1)) * 1000 });
  }
  return out;
}
const full = tracks => tracks.map(t => ({ ...t, stats: T.get(t.id).stats }));
const H = {
  analyze,
  drop({ id }) { T.delete(id); },
  align({ ids, refId, fixed }) {   // fixed：手動調過的，照用不重算
    const auto = ids.filter(i => !fixed[i]), list = auto.map(i => T.get(i));
    const r = alignAll(list, { refId, onStep: (i, n) => post({ type: 'step', what: 'align', i, n }) });
    return r;
  },
  /** 換了基準之後，某一支直接對新基準 */
  pair({ refId, id }) { const { ok, segs, reason, pause, resid } = alignPair(T.get(refId), T.get(id)); return { ok, segs, reason, pause, resid }; },
  fix({ refId, id, off }) { return fixAt(T.get(refId), T.get(id), off); },
  async merge({ tracks, refIdx, mode, sr, job }) {
    const tk = full(tracks), plan = planMerge(tk, refIdx, { mode }), n = outSamples(plan, sr), step = sr * 30;
    for (let i = 0; i < n; i += step) {
      if (stop >= job) return { cancelled: true };
      const pcm = await block(plan, tk, sr, i, Math.min(n, i + step)); post({ type: 'pcm', job, buf: pcm.buffer }, [pcm.buffer]);
      post({ type: 'step', what: 'merge', i: Math.min(n, i + step), n });
    }
    const checks = await verify(plan, tk, sr); const { runs, frames, ...info } = plan;
    return { ...info, checks };
  },
  /** 調整對齊時的試聽：兩支一起播，沒有回音就是對齊了 */
  async clip({ tracks, at, sec, sr }) { const tk = full(tracks), plan = planMerge(tk, 0, { mode: 'mix' }), i0 = Math.max(0, Math.round((at - plan.start) * sr)); const pcm = await block(plan, tk, sr, i0, Math.min(outSamples(plan, sr), i0 + sec * sr)); return { buf: pcm.buffer }; },
};
self.onmessage = async ({ data: m }) => {
  if (m.type === 'stop') { stop = m.job; return; }
  try { post({ id: m.id, ok: true, r: await H[m.type](m.a) }); } catch (e) { post({ id: m.id, ok: false, error: String((e && e.message) || e) }); }
};
