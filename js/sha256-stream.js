// 分段計算 SHA-256：不必一次把整檔讀進主執行緒，每塊算完就讓出畫面。

export const SHA256_CHUNK = 512 * 1024;

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const rotr = (x, n) => (x >>> n) | (x << (32 - n));

function compress(h, block, off) {
  const w = new Uint32Array(64);
  for (let i = 0; i < 16; i++) {
    const j = off + i * 4;
    w[i] = ((block[j] << 24) | (block[j + 1] << 16) | (block[j + 2] << 8) | block[j + 3]) >>> 0;
  }
  for (let i = 16; i < 64; i++) {
    const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
    const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
    w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
  }
  let a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
  for (let i = 0; i < 64; i++) {
    const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
    const ch = (e & f) ^ (~e & g);
    const t1 = (hh + S1 + ch + K[i] + w[i]) >>> 0;
    const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
    const maj = (a & b) ^ (a & c) ^ (b & c);
    const t2 = (S0 + maj) >>> 0;
    hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
  }
  h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0; h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0;
  h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0; h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + hh) >>> 0;
}

export function createSha256() {
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const tail = new Uint8Array(64);
  let tailLen = 0, lenLo = 0, lenHi = 0;

  function addLen(n) {
    const lo = (lenLo + n) >>> 0;
    if (lo < lenLo) lenHi = (lenHi + 1) >>> 0;
    lenLo = lo;
    if (n > 0xffffffff) lenHi = (lenHi + Math.floor(n / 0x100000000)) >>> 0;
  }

  function update(u8) {
    const src = u8 instanceof Uint8Array ? u8 : new Uint8Array(u8);
    addLen(src.length);
    let i = 0;
    if (tailLen) {
      const need = 64 - tailLen;
      if (src.length < need) { tail.set(src, tailLen); tailLen += src.length; return; }
      tail.set(src.subarray(0, need), tailLen);
      compress(h, tail, 0);
      tailLen = 0;
      i = need;
    }
    while (i + 64 <= src.length) { compress(h, src, i); i += 64; }
    if (i < src.length) { tail.set(src.subarray(i)); tailLen = src.length - i; }
  }

  function digest() {
    const bitHi = (lenHi << 3) | (lenLo >>> 29);
    const bitLo = (lenLo << 3) >>> 0;
    tail[tailLen] = 0x80;
    tailLen++;
    if (tailLen > 56) {
      tail.fill(0, tailLen);
      compress(h, tail, 0);
      tail.fill(0);
      tailLen = 0;
    } else {
      tail.fill(0, tailLen);
    }
    tail[56] = (bitHi >>> 24) & 0xff; tail[57] = (bitHi >>> 16) & 0xff;
    tail[58] = (bitHi >>> 8) & 0xff; tail[59] = bitHi & 0xff;
    tail[60] = (bitLo >>> 24) & 0xff; tail[61] = (bitLo >>> 16) & 0xff;
    tail[62] = (bitLo >>> 8) & 0xff; tail[63] = bitLo & 0xff;
    compress(h, tail, 0);
    const out = new Uint8Array(32);
    for (let i = 0; i < 8; i++) {
      const v = h[i];
      out[i * 4] = (v >>> 24) & 0xff; out[i * 4 + 1] = (v >>> 16) & 0xff;
      out[i * 4 + 2] = (v >>> 8) & 0xff; out[i * 4 + 3] = v & 0xff;
    }
    return out;
  }

  function hex() {
    return [...digest()].map(b => b.toString(16).padStart(2, '0')).join('');
  }

  return { update, digest, hex };
}

export function sizeOf(data) {
  if (!data) return 0;
  if (typeof data.size === 'number') return data.size;
  if (data instanceof ArrayBuffer) return data.byteLength;
  if (ArrayBuffer.isView(data)) return data.byteLength;
  return 0;
}

export async function* readChunks(data, chunkSize = SHA256_CHUNK) {
  if (data instanceof ArrayBuffer) {
    const u = new Uint8Array(data);
    for (let i = 0; i < u.length; i += chunkSize) yield u.subarray(i, i + chunkSize);
    return;
  }
  if (ArrayBuffer.isView(data)) {
    const u = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    for (let i = 0; i < u.length; i += chunkSize) yield u.subarray(i, i + chunkSize);
    return;
  }
  if (data && typeof data.slice === 'function' && typeof data.size === 'number') {
    for (let i = 0; i < data.size; i += chunkSize) {
      const part = data.slice(i, Math.min(i + chunkSize, data.size));
      yield new Uint8Array(await part.arrayBuffer());
    }
    return;
  }
  if (data && typeof data.arrayBuffer === 'function') {
    const buf = await data.arrayBuffer();
    const u = new Uint8Array(buf);
    for (let i = 0; i < u.length; i += chunkSize) yield u.subarray(i, i + chunkSize);
  }
}

export function yieldToMain() {
  return new Promise(resolve => {
    if (typeof setTimeout === 'function') setTimeout(resolve, 0);
    else resolve();
  });
}

export async function sha256HexStream(data, { onProgress, chunkSize = SHA256_CHUNK, yieldEvery = 1 } = {}) {
  const hasher = createSha256();
  const total = sizeOf(data);
  let done = 0, n = 0;
  for await (const chunk of readChunks(data, chunkSize)) {
    hasher.update(chunk);
    done += chunk.byteLength;
    n++;
    if (onProgress) onProgress(done, total || done);
    if (yieldEvery && n % yieldEvery === 0) await yieldToMain();
  }
  return hasher.hex();
}
