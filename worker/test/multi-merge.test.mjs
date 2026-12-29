// 0.56.0 同場多錄音合併：對齊、選軌、輸出（用合成語音，知道真正的位置）
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as M from '../../js/multi-merge.js';

let seed = 1; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const SR = 8000;
function speech(sec, s) {
  seed = s; const x = new Float32Array(sec * SR); let i = 0;
  while (i < x.length) {
    if (rnd() < 0.12) i += Math.floor(rnd() * 1.2 * SR);
    const L = Math.floor((0.08 + rnd() * 0.22) * SR), f = 110 + rnd() * 120, f1 = 300 + rnd() * 600, f2 = 900 + rnd() * 1700, a = 0.1 + rnd() * 0.3;
    for (let j = 0; j < L && i + j < x.length; j++) { const t = j / SR; x[i + j] = a * Math.sin(Math.PI * j / L) * (Math.sin(6.2832 * f * t) * 0.4 + Math.sin(6.2832 * f1 * t) * 0.6 + Math.sin(6.2832 * f2 * t) * 0.4 + (rnd() - 0.5) * 0.4); }
    i += L + Math.floor(rnd() * 0.06 * SR);
  }
  return x;
}
/** 從房間的聲音 x 錄一段：from～to 秒、時鐘快 ppm、音量 gain */
function rec(x, { from = 0, to = 1e9, ppm = 0, gain = 1, noise = 0.004, s = 9 } = {}) {
  seed = s; const k = 1 / (1 + ppm * 1e-6), n = Math.floor((Math.min(to, x.length / SR) - from) * SR / k), o = new Int16Array(n);
  for (let i = 0; i < n; i++) { const p = from * SR + i * k, j = Math.floor(p), f = p - j; o[i] = Math.max(-1, Math.min(1, ((x[j] || 0) * (1 - f) + (x[j + 1] || 0) * f) * gain + (rnd() - 0.5) * 2 * noise)) * 32767; }
  return o;
}
const track = (id, pcm) => { const a = M.analyzer(SR); for (let i = 0; i < pcm.length; i += 100000) a.push(pcm.subarray(i, i + 100000)); return { id, pcm, ...a.end() }; };
const join = (...a) => { const o = new Int16Array(a.reduce((n, x) => n + x.length, 0)); let k = 0; for (const x of a) { o.set(x, k); k += x.length; } return o; };
const render = (plan, tk) => M.renderBlock(plan, tk, SR, 0, M.outSamples(plan, SR), tk.map(t => (a, b) => { const o = new Int16Array(b - a), s = Math.max(0, a), e = Math.min(t.pcm.length, b); if (e > s) o.set(t.pcm.subarray(s, e), s - a); return o; }));
const room = speech(600, 3);
const by = (r, id) => r.tracks.find(t => t.id === id);

test('三支不同時間開始、時鐘快慢不同：前中後誤差都在 5 毫秒內，最長的當基準', () => {
  const r = M.alignAll([track('A', rec(room, { from: 40, to: 560, ppm: 25, gain: 0.3, s: 2 })), track('B', rec(room, { from: 0, to: 300, ppm: -20, gain: 0.6, s: 3 })), track('C', rec(room, { from: 12.3, s: 1 }))]);
  assert.equal(r.refId, 'C');
  for (const [id, from, ppm, ts] of [['A', 40, 25, [40, 250, 520]], ['B', 0, -20, [5, 150, 280]]]) {
    const t = by(r, id); assert.ok(t.ok, id + t.reason);
    for (const at of ts) { const want = (at + 12.3 - from) * (1 + ppm * 1e-6); assert.ok(Math.abs(M.srcOf(t.segs[0], at) - want) < 0.005, `${id} ${at}`); }
  }
  // 正負號：比基準晚開始 → 在基準時間軸上的起點是正的
  assert.ok(M.spans(by(r, 'A').segs)[0].from > 27 && M.spans(by(r, 'B').segs)[0].from < -12);
});
test('中途停過 50 秒的錄音分成兩段；不同會議、全靜音不硬接', () => {
  const R = track('R', rec(room, { s: 7, gain: 0.5 }));
  const P = track('P', join(rec(room, { to: 270, s: 5 }), rec(room, { from: 320, s: 6 })));
  const p = by(M.alignAll([R, P]), 'P'); assert.ok(p.ok && p.pause); assert.equal(p.segs.length, 2);
  assert.ok(Math.abs(p.segs[0].off) < 0.01 && Math.abs(p.segs[1].off + 50) < 0.01);
  const x = by(M.alignAll([R, track('X', rec(speech(200, 77)))]), 'X'); assert.equal(x.ok, false); assert.ok(M.REASONS[x.reason]);
  assert.equal(by(M.alignAll([R, track('Z', new Int16Array(SR * 60))]), 'Z').ok, false);
});
test('合併：長度涵蓋全部、提早停止不留空、沒人錄到的地方才算空白', () => {
  const tk = [track('A', rec(room, { from: 0, to: 60, s: 1 })), track('B', rec(room, { from: 20, to: 120, s: 2, gain: 0.5 }))].map((t, i) => ({ ...t, segs: [{ off: i ? -20 : 0, rate: 0, s0: 0, s1: t.pcm.length / SR }] }));
  const plan = M.planMerge(tk, 1), out = render(plan, tk);
  assert.ok(Math.abs(plan.dur - 120) < 0.01); assert.equal(plan.gaps.length, 0);
  assert.equal(out.length, M.outSamples(plan, SR));
  // 每 2 秒都有聲音，而且沒有爆音
  for (let i = 0; i + SR * 2 <= out.length; i += SR * 2) { let e = 0; for (let j = i; j < i + SR * 2; j++) e += out[j] ** 2; assert.ok(Math.sqrt(e / SR / 2) > 200, `第 ${i / SR} 秒沒有聲音`); }
  assert.ok(out.every(v => Math.abs(v) < 32767));
  assert.equal(M.coverageNotes(tk[0].segs, plan).length, 1);
  const far = [tk[0], { ...tk[1], segs: [{ off: -70, rate: 0, s0: 0, s1: 100 }] }], g = M.planMerge(far, 0).gaps;
  assert.equal(g.length, 1); assert.ok(Math.abs(g[0].from - 60) < 0.05 && Math.abs(g[0].to - 70) < 0.05);
});
test('每一段用比較清楚的那一支；切換不頻繁', () => {
  const near = (a, b) => { const o = Float32Array.from(room.subarray(0, 120 * SR)); for (let i = 0; i < o.length; i++) o[i] *= i / SR >= a && i / SR < b ? 1 : 0.12; return o; };
  const tk = [track('A', rec(near(0, 60), { s: 1, noise: 0.02 })), track('B', rec(near(60, 120), { s: 2, noise: 0.02 }))].map(t => ({ ...t, segs: [{ off: 0, rate: 0, s0: 0, s1: 120 }] }));
  const plan = M.planMerge(tk, 0), at = t => plan.runs.find(r => r.f0 * M.TH.frame <= t && r.f1 * M.TH.frame > t).k;
  assert.equal(at(30), 0); assert.equal(at(90), 1); assert.ok(plan.switches.length <= 4, String(plan.switches.length));
});
test('輸出和排列順序無關；手動移動的方向正確', () => {
  const a = track('A', rec(room, { from: 0, to: 60, s: 1 })), b = track('B', rec(room, { from: 5, to: 60, s: 2 }));
  const A = { ...a, segs: [{ off: 0, rate: 0, s0: 0, s1: 60 }] }, B = { ...b, segs: [{ off: -5, rate: 0, s0: 0, s1: 55 }] };
  assert.deepEqual(render(M.planMerge([A, B], 0), [A, B]), render(M.planMerge([B, A], 1), [B, A]));
  assert.ok(Math.abs(M.spans(M.shiftSegs(B.segs, 0.1))[0].from - 5.1) < 1e-9);
});
test('合併流程不呼叫 AI 或語音辨識，也不把內容寫進診斷紀錄', () => {
  for (const f of ['multi-merge', 'multi-audio', 'mm-worker', 'multi-ui']) {
    const s = readFileSync(new URL(`../../js/${f}.js`, import.meta.url), 'utf8');
    assert.doesNotMatch(s, /from '\.\/(api|claude|gemini|stt|jobs|cloud)[\w-]*\.js'|fetch\(/, f);
    for (const l of s.match(/trace\([^\n]*/g) || []) assert.doesNotMatch(l, /\.name|transcript/, l);
  }
});
