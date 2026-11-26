// DeepFilterNet3 AI 降噪（取代 RNNoise）：在這台裝置上跑，不上傳。
// 做法：每 60 秒切一片（前面多帶 1 秒讓模型先適應），用多個 worker 平行降噪，
// 每片先存成高音質 Opus，最後一次接起來、套人聲加強與音量拉平、壓成要的格式（接縫不會重設音量）。
const BASE = new URL('../vendor/deepfilternet3/', import.meta.url);
const SR = 48000, SLICE = 60, PRE = 1;
const DELAY = 1440; // 模型延遲：FFT 960 − hop 480 + 前瞻 2×480（實測對齊乾淨原音也是 1440）
// 偵測 WebAssembly SIMD（DeepFilterNet3 需要；Safari 16.4 以上、Chrome 91 以上）
const SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);

export function dfnSupported() {
  try { return typeof Worker !== 'undefined' && typeof WebAssembly === 'object' && WebAssembly.validate(SIMD_PROBE); } catch { return false; }
}

let assets = null;
async function loadAssets(onLog) {
  if (assets) return assets;
  onLog && onLog('第一次使用：下載 AI 降噪模型 DeepFilterNet3（約 11MB，之後會快取）…');
  const wasmUrl = new URL('df_bg.wasm', BASE);
  const compile = async () => {
    try { if (WebAssembly.compileStreaming) return await WebAssembly.compileStreaming(fetch(wasmUrl)); } catch {}
    const r = await fetch(wasmUrl); if (!r.ok) throw new Error('下載降噪模組失敗'); return WebAssembly.compile(await r.arrayBuffer());
  };
  const [module, model] = await Promise.all([compile(),
    fetch(new URL('dfn3-model.bin', BASE)).then(r => { if (!r.ok) throw new Error('下載降噪模型失敗'); return r.arrayBuffer(); })]);
  assets = { module, model };
  return assets;
}

/** 平行幾個 worker：看 CPU 核心數與記憶體（每個約 150～250MB） */
function workerCount(slices) {
  const cores = navigator.hardwareConcurrency || 2;
  const mem = navigator.deviceMemory; // Safari 沒有這個值
  let cap = !mem ? 2 : mem <= 2 ? 1 : mem <= 4 ? 2 : mem < 8 ? 3 : 4;
  return Math.max(1, Math.min(cap, cores - 1, slices));
}

function spawn(module, model, atten) {
  const w = new Worker(new URL('./dfn-worker.js', import.meta.url), { type: 'module' });
  const waits = new Map(); let seq = 0;
  const ready = new Promise((res, rej) => {
    w.onmessage = ({ data: m }) => {
      if (m.type === 'ready') return res();
      const p = waits.get(m.id); if (!p) { if (m.type === 'error') rej(new Error(m.error)); return; }
      waits.delete(m.id);
      m.type === 'done' ? p.res(m.out) : p.rej(new Error(m.error));
    };
    w.onerror = e => { rej(new Error(e.message || '降噪模組無法啟動')); for (const p of waits.values()) p.rej(new Error(e.message || '降噪中斷')); };
  });
  w.postMessage({ type: 'init', module, model: model.slice(0), atten });
  return {
    ready,
    run(pcm) { const id = ++seq; return new Promise((res, rej) => { waits.set(id, { res, rej }); w.postMessage({ type: 'run', id, pcm }, [pcm.buffer]); }); },
    end() { w.terminate(); },
  };
}

/**
 * 用 DeepFilterNet3 降噪一段音訊（ffmpeg 檔案系統裏的 input），結果寫到 outPath。
 * pre：降噪前的濾波（例如 highpass）；post：降噪後的人聲加強、音量拉平；outArgs：最後的編碼參數。
 * start/seconds：只處理一段（試聽）。atten：最多壓低幾 dB 噪音（100 = 不限制）。
 */
export async function dfnRun(ff, input, outPath, { start = 0, seconds, pre = [], post = [], atten = 100, outArgs, onProgress = () => {}, onLog } = {}) {
  const { module, model } = await loadAssets(onLog);
  const total = Math.max(0.5, seconds || 0);
  const N = Math.ceil(total / SLICE);
  const n = workerCount(N);
  const pool = Array.from({ length: n }, () => spawn(module, model, atten));
  // ffmpeg.wasm 一次只能跑一個指令：排隊
  let q = Promise.resolve();
  const ffq = fn => { const r = q.then(fn); q = r.catch(() => {}); return r; };
  const segs = []; let next = 0, done = 0; const t0 = Date.now();
  onProgress(0, `AI 降噪（DeepFilterNet3，${n} 核心並行）…`);
  try {
    await Promise.all(pool.map(p => p.ready));
    await Promise.all(pool.map(async w => {
      while (next < N) {
        const i = next++;
        const s = start + i * SLICE, len = Math.min(SLICE, start + total - s);
        const pr = Math.min(PRE, s);
        // 1. 解碼這一片（多帶前 1 秒＋後 0.1 秒）成 48kHz 單聲道
        const raw = await ffq(async () => {
          const f = `/dfi${i}.raw`;
          await ff.exec(['-ss', (s - pr).toFixed(3), '-t', (pr + len + 0.1).toFixed(3), '-i', input, '-vn',
            ...(pre.length ? ['-af', pre.join(',')] : []), '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-y', f]);
          const d = await ff.readFile(f); await ff.deleteFile(f); return d;
        });
        const got = raw.byteLength / 4, preS = Math.round(pr * SR);
        const keep = Math.max(0, Math.min(Math.round(len * SR), got - preS));
        const pcm = new Float32Array(got + DELAY + 480);
        pcm.set(new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + got * 4)));
        // 2. 降噪（worker），對齊模型延遲、去掉前 1 秒
        const out = await w.run(pcm);
        const y = out.slice(preS + DELAY, preS + DELAY + keep);
        // 3. 存成高音質 Opus 片段
        await ffq(async () => {
          const f = `/dfo${i}.raw`;
          await ff.writeFile(f, new Uint8Array(y.buffer));
          await ff.exec(['-f', 'f32le', '-ar', String(SR), '-ac', '1', '-i', f, '-c:a', 'libopus', '-b:a', '64k', '-y', `/dfs${i}.ogg`]);
          await ff.deleteFile(f);
        });
        segs[i] = `/dfs${i}.ogg`;
        done++;
        const el = (Date.now() - t0) / 1000, eta = el / done * (N - done);
        onProgress(0.92 * done / N, `AI 降噪 ${done}/${N} 片（${n} 核心並行）${N - done ? `，約剩 ${Math.ceil(eta / 60)} 分鐘` : ''}`);
      }
    }));
  } finally { pool.forEach(p => p.end()); }
  // 4. 接起來＋人聲加強＋音量拉平＋壓成要的格式
  onProgress(0.93, '加強人聲、壓縮中…');
  const list = segs.map(f => `file '${f}'`).join('\n');
  await ff.writeFile('/dflist.txt', new TextEncoder().encode(list));
  const code = await ff.exec(['-f', 'concat', '-safe', '0', '-i', '/dflist.txt', ...(post.length ? ['-af', post.join(',')] : []), ...outArgs, '-y', outPath]);
  for (const f of [...segs, '/dflist.txt']) { try { await ff.deleteFile(f); } catch {} }
  if (code !== 0) throw new Error('壓縮失敗（代碼 ' + code + '）');
  onProgress(1, 'AI 降噪完成');
}
