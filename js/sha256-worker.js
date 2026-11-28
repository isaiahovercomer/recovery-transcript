// 在背景執行緒分段計算 SHA-256，主畫面不會被大檔核對卡住。
import { sha256HexStream } from './sha256-stream.js';

self.onmessage = async ({ data: m }) => {
  const { id, file } = m || {};
  try {
    const hex = await sha256HexStream(file, {
      yieldEvery: 0,
      onProgress: (done, total) => self.postMessage({ id, type: 'progress', done, total }),
    });
    self.postMessage({ id, type: 'done', hex });
  } catch (e) {
    self.postMessage({ id, type: 'error', message: String((e && e.message) || e) });
  }
};
