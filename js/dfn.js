// DeepFilterNet3 AI 降噪（取代 RNNoise）：在這台裝置上跑，不上傳。
// 做法：每 60 秒切一片（前面多帶 1 秒讓模型先適應），用多個 worker 平行降噪，
// 每片先存成高音質 Opus，最後一次接起來、套人聲加強與音量拉平、壓成要的格式（接縫不會重設音量）。
import { blobs } from './store.js';
import { progressDock, readBlob } from './ui.js';
const BASE = new URL('../vendor/deepfilternet3/', import.meta.url);
const SR = 48000, SLICE = 60, PRE = 1;
const DELAY = 1440; // 模型延遲：FFT 960 − hop 480 + 前瞻 2×480（實測對齊乾淨原音也是 1440）
// 偵測 WebAssembly SIMD（DeepFilterNet3 需要；Safari 16.4 以上、Chrome 91 以上）
const SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);

export function dfnSupported() {
  try { return typeof Worker !== 'undefined' && typeof WebAssembly === 'object' && WebAssembly.validate(SIMD_PROBE); } catch { return false; }
}

let assets = null;
const WASM_SIZE = 9055282, MODEL_SIZE = 7983136; // vendor/deepfilternet3 的實際大小（伺服器壓縮傳送時用來算進度）
async function loadAssets(onLog) {
  if (assets) return assets;
  onLog && onLog('第一次使用：下載 AI 降噪模型 DeepFilterNet3（約 17MB，之後會快取）…');
  // 兩個檔一起下載，右下角顯示合計進度（已快取時很快，不會出現）
  const d = progressDock('下載 AI 降噪模型（第一次使用，之後會快取）', WASM_SIZE + MODEL_SIZE);
  const got = [0, 0];
  const get = async (name, i, size, what) => {
    const r = await fetch(new URL(name, BASE)); if (!r.ok) throw new Error(`下載${what}失敗（HTTP ${r.status}）`);
    return (await readBlob(r, l => { got[i] = l; d.set(got[0] + got[1], WASM_SIZE + MODEL_SIZE); }, size)).arrayBuffer();
  };
  try {
    const [wasm, model] = await Promise.all([get('df_bg.wasm', 0, WASM_SIZE, '降噪模組'), get('dfn3-model.bin', 1, MODEL_SIZE, '降噪模型')]);
    d.done('下載完成');
    assets = { module: await WebAssembly.compile(wasm), model };
    return assets;
  } catch (e) { d.fail('下載失敗：' + e.message); throw e; }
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
 * resume：給一個代表「這個檔＋這組設定」的字串，每做完一片就存進這台裝置（IndexedDB），
 *   中斷（關掉頁面、當掉、切走被系統停掉）後再處理同一個檔，從沒做完的片接著做。
 */
const CK = 'rt-dfn-ck'; // localStorage：{ 前綴: { n 片數, at 時間 } }
const ckLoad = () => { try { return JSON.parse(localStorage.getItem(CK)) || {}; } catch { return {}; } };
const ckSave = m => { try { localStorage.setItem(CK, JSON.stringify(m)); } catch {} };
async function ckDrop(prefix, n) { for (let i = 0; i < n; i++) { try { await blobs.remove(`${prefix}:${i}`); } catch {} } const m = ckLoad(); delete m[prefix]; ckSave(m); }
/** 清掉本機所有降噪斷點與已載入的模型（不刪聚會） */
export async function dfnClearCheckpoints() {
  const m = ckLoad();
  for (const [k, v] of Object.entries(m)) await ckDrop(k, v.n || 0);
  assets = null;
}

/** 清掉 3 天以上沒接續的舊進度 */
async function ckSweep(keep) {
  const m = ckLoad();
  for (const [k, v] of Object.entries(m)) if (k !== keep && Date.now() - (v.at || 0) > 3 * 86400e3) await ckDrop(k, v.n || 0);
}
const hash = s => { let a = 5381, b = 52711; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = (a * 33) ^ c; b = (b * 33) ^ c; } return (a >>> 0).toString(36) + (b >>> 0).toString(36); };

export async function dfnRun(ff, input, outPath, { start = 0, seconds, pre = [], post = [], atten = 100, outArgs, resume = '', onProgress = () => {}, onLog } = {}) {
  const { module, model } = await loadAssets(onLog);
  const total = Math.max(0.5, seconds || 0);
  const N = Math.ceil(total / SLICE);
  const n = workerCount(N);
  const pool = Array.from({ length: n }, () => spawn(module, model, atten));
  // ffmpeg.wasm 一次只能跑一個指令：排隊
  let q = Promise.resolve();
  const ffq = fn => { const r = q.then(fn); q = r.catch(() => {}); return r; };
  const segs = []; let next = 0, done = 0; const t0 = Date.now();
  // 接續：上次已做完的片從這台裝置取回
  const prefix = resume ? 'dfn:' + hash([resume, start, total, atten, pre.join(','), SLICE].join('|')) : '';
  const have = new Set();
  if (prefix) {
    await ckSweep(prefix).catch(() => {});
    const m = ckLoad(); m[prefix] = { n: N, at: Date.now() }; ckSave(m);
    for (let i = 0; i < N; i++) {
      const b = await blobs.get(`${prefix}:${i}`).catch(() => null);
      if (!b) continue;
      await ff.writeFile(`/dfs${i}.ogg`, new Uint8Array(await b.arrayBuffer()));
      segs[i] = `/dfs${i}.ogg`; have.add(i);
    }
    done = have.size;
  }
  const skipped = have.size;
  onProgress(0.92 * done / N, skipped ? `接續上次的 AI 降噪：已完成 ${done}/${N} 片，從沒做完的地方接著做…` : `AI 降噪（DeepFilterNet3，${n} 核心並行）…`);
  try {
    if (done < N) await Promise.all(pool.map(p => p.ready));
    await Promise.all(pool.map(async w => {
      while (next < N) {
        const i = next++;
        if (have.has(i)) continue;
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
        if (prefix) { // 做完一片就存起來，中斷也不怕
          try { const d = await ffq(() => ff.readFile(segs[i])); await blobs.put(`${prefix}:${i}`, new Blob([d.buffer], { type: 'audio/ogg' })); } catch (e) { console.warn('降噪進度存檔失敗', e); }
        }
        done++;
        const el = (Date.now() - t0) / 1000, eta = el / (done - skipped) * (N - done);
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
  if (prefix) await ckDrop(prefix, N); // 完成就不必留進度
  onProgress(1, 'AI 降噪完成');
}
