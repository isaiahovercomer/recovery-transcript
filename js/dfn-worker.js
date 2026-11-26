// DeepFilterNet3 背景工作：收 48kHz 單聲道 PCM，回傳降噪後的 PCM（每個 worker 一份模型）
import { initSync, df_create, df_get_frame_length, df_process_chunk } from '../vendor/deepfilternet3/df.js';

let st = 0, hop = 480;
self.onmessage = ({ data: m }) => {
  try {
    if (m.type === 'init') {
      initSync(m.module);
      st = df_create(new Uint8Array(m.model), m.atten);
      hop = df_get_frame_length(st);
      self.postMessage({ type: 'ready' });
    } else if (m.type === 'run') {
      const x = m.pcm, n = Math.ceil(x.length / hop) * hop;
      let inp = x; if (n !== x.length) { inp = new Float32Array(n); inp.set(x); }
      const out = df_process_chunk(st, inp);
      self.postMessage({ type: 'done', id: m.id, out }, [out.buffer]);
    }
  } catch (e) {
    self.postMessage({ type: 'error', id: m.id, error: String((e && e.message) || e) });
  }
};
