// 網頁錄音檔案工具：讀／寫 WebM 長度、判斷有效秒數、把錄音切片合成可播放的單一 blob（不含 ffmpeg）
export function finiteDuration(sec) {
  if (typeof sec !== 'number') return 0;
  return Number.isFinite(sec) && sec > 0 ? sec : 0;
}

const webmType = t => /webm/i.test(t || '');

export function isWebm(blobOrType, bytes) {
  if (bytes && bytes.length >= 4 && bytes[0] === 0x1A && bytes[1] === 0x45 && bytes[2] === 0xDF && bytes[3] === 0xA3) return true;
  const t = typeof blobOrType === 'string' ? blobOrType : (blobOrType && (blobOrType.type || blobOrType.name) || '');
  return webmType(t);
}

/* ---------- 極簡 EBML ---------- */
export function readVint(buf, i) {
  if (i < 0 || i >= buf.length) return null;
  const b0 = buf[i];
  if (!b0) return null;
  let len = 1;
  while (len <= 8 && (b0 & (0x80 >> (len - 1))) === 0) len++;
  if (len > 8 || i + len > buf.length) return null;
  const marker = 0x80 >> (len - 1);
  let val = b0 & (marker - 1);
  for (let k = 1; k < len; k++) val = val * 256 + buf[i + k];
  const max = Math.pow(2, 7 * len) - 1;
  return { len, value: val, unknown: val === max };
}

export function writeVint(value, width) {
  let len = width;
  if (!len) {
    len = 1;
    while (len < 8 && value >= Math.pow(2, 7 * len) - 1) len++; // 全 1 保留給 unknown
  }
  const out = new Uint8Array(len);
  let v = value;
  for (let k = len - 1; k >= 0; k--) { out[k] = v & 0xFF; v = Math.floor(v / 256); }
  out[0] |= 0x80 >> (len - 1);
  return out;
}

function readId(buf, i) {
  const v = readVint(buf, i); if (!v) return null;
  let id = 0;
  for (let k = 0; k < v.len; k++) id = id * 256 + buf[i + k];
  return { id, len: v.len };
}

function concatBytes(parts) {
  const n = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(n); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

function float64be(n) {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setFloat64(0, n, false);
  return b;
}

function readFloat(buf, i, size) {
  if (i + size > buf.length) return null;
  const v = new DataView(buf.buffer, buf.byteOffset + i, size);
  if (size === 4) return v.getFloat32(0, false);
  if (size === 8) return v.getFloat64(0, false);
  return null;
}

const ID = {
  EBML: 0x1A45DFA3,
  Segment: 0x18538067,
  Info: 0x1549A966,
  TimecodeScale: 0x2AD7B1,
  Duration: 0x4489,
};

function walk(buf, start, end, fn) {
  let i = start;
  while (i < end) {
    const id = readId(buf, i); if (!id) break;
    const sz = readVint(buf, i + id.len); if (!sz) break;
    const dataStart = i + id.len + sz.len;
    const dataEnd = sz.unknown ? end : Math.min(end, dataStart + sz.value);
    const r = fn({ id: id.id, idLen: id.len, size: sz, at: i, dataStart, dataEnd });
    if (r === 'stop') return;
    i = dataEnd;
  }
}

function findChild(buf, start, end, want) {
  let found = null;
  walk(buf, start, end, el => { if (el.id === want && !found) found = el; });
  return found;
}

/** 讀取 WebM／EBML 裏的 Duration（秒）。沒有或無效則回 0。 */
export function readWebmDuration(bytes) {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const ebml = findChild(buf, 0, buf.length, ID.EBML);
  if (!ebml) return 0;
  const seg = findChild(buf, ebml.dataEnd, buf.length, ID.Segment);
  if (!seg) return 0;
  const info = findChild(buf, seg.dataStart, seg.dataEnd, ID.Info);
  if (!info) return 0;
  let scale = 1e6, dur = 0;
  walk(buf, info.dataStart, info.dataEnd, el => {
    if (el.id === ID.TimecodeScale) {
      let v = 0; for (let i = el.dataStart; i < el.dataEnd; i++) v = v * 256 + buf[i];
      if (v > 0) scale = v;
    }
    if (el.id === ID.Duration) {
      const f = readFloat(buf, el.dataStart, el.dataEnd - el.dataStart);
      if (f && isFinite(f) && f > 0) dur = f;
    }
  });
  // Duration 單位是 TimecodeScale（預設 1e6 奈秒＝1 毫秒）
  return dur > 0 ? dur * scale / 1e9 : 0;
}

/**
 * 把 Duration 寫進 WebM 的 Info 段。MediaRecorder 常省略這個欄位，播放器就顯示 Infinity／無法拖拉。
 * durationSec 為實際秒數。成功回傳新的 Uint8Array，失敗回傳 null。
 */
export function patchWebmDuration(bytes, durationSec) {
  const sec = finiteDuration(durationSec);
  if (!sec) return null;
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const ebml = findChild(buf, 0, buf.length, ID.EBML);
  if (!ebml) return null;
  const seg = findChild(buf, ebml.dataEnd, buf.length, ID.Segment);
  if (!seg) return null;
  const info = findChild(buf, seg.dataStart, seg.dataEnd, ID.Info);
  if (!info) return null;

  let scale = 1e6;
  let exist = null;
  walk(buf, info.dataStart, info.dataEnd, el => {
    if (el.id === ID.TimecodeScale) {
      let v = 0; for (let i = el.dataStart; i < el.dataEnd; i++) v = v * 256 + buf[i];
      if (v > 0) scale = v;
    }
    if (el.id === ID.Duration) exist = el;
  });
  const value = sec * 1e9 / scale; // 以 TimecodeScale 為單位
  const data = float64be(value);
  const durEl = concatBytes([new Uint8Array([0x44, 0x89]), writeVint(8), data]); // ID + size + float64

  let out;
  if (exist) {
    const oldLen = exist.dataEnd - exist.at;
    const delta = durEl.length - oldLen;
    out = new Uint8Array(buf.length + delta);
    out.set(buf.subarray(0, exist.at), 0);
    out.set(durEl, exist.at);
    out.set(buf.subarray(exist.dataEnd), exist.at + durEl.length);
    return rewriteSizes(out, info, seg, delta, exist.at);
  }
  // 插在 Info 內容結尾
  out = new Uint8Array(buf.length + durEl.length);
  out.set(buf.subarray(0, info.dataEnd), 0);
  out.set(durEl, info.dataEnd);
  out.set(buf.subarray(info.dataEnd), info.dataEnd + durEl.length);
  return rewriteSizes(out, info, seg, durEl.length, info.dataEnd);
}

function rewriteSizes(buf, info, seg, delta, changeAt) {
  if (!delta) return buf;
  // 更新 Info 的已知 size；Segment 若是未知長度就不動
  const patched = buf.slice();
  if (!info.size.unknown) {
    const newSize = info.size.value + delta;
    const vin = writeVint(newSize, info.size.len);
    if (vin.length !== info.size.len) return null; // 不夠寬，放棄（交給 ffmpeg 重封）
    patched.set(vin, info.at + info.idLen);
  }
  if (!seg.size.unknown) {
    const newSize = seg.size.value + delta;
    const vin = writeVint(newSize, seg.size.len);
    if (vin.length !== seg.size.len) return null;
    patched.set(vin, seg.at + seg.idLen);
  }
  return patched;
}

/** 測試用：組一份最小 WebM（EBML + Segment + Info，可含或不含 Duration） */
export function buildMinimalWebm({ durationSec = 0, scale = 1e6, unknownSegment = true } = {}) {
  const u8 = (...a) => new Uint8Array(a);
  const scaleEl = concatBytes([u8(0x2A, 0xD7, 0xB1), writeVint(3), u8((scale >> 16) & 0xFF, (scale >> 8) & 0xFF, scale & 0xFF)]);
  const app = concatBytes([u8(0x4D, 0x80), writeVint(4), new TextEncoder().encode('test')]);
  let infoBody = concatBytes([scaleEl, app]);
  if (durationSec > 0) {
    const value = durationSec * 1e9 / scale;
    const durEl = concatBytes([u8(0x44, 0x89), writeVint(8), float64be(value)]);
    infoBody = concatBytes([infoBody, durEl]);
  }
  const info = concatBytes([u8(0x15, 0x49, 0xA9, 0x66), writeVint(infoBody.length), infoBody]);
  const segSize = unknownSegment ? u8(0x01, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF) : writeVint(info.length);
  const seg = concatBytes([u8(0x18, 0x53, 0x80, 0x67), segSize, info]);
  const doctype = concatBytes([u8(0x42, 0x82), writeVint(4), new TextEncoder().encode('webm')]);
  const ebmlBody = doctype;
  const ebml = concatBytes([u8(0x1A, 0x45, 0xDF, 0xA3), writeVint(ebmlBody.length), ebmlBody]);
  return concatBytes([ebml, seg]);
}

/** 把同一段 MediaRecorder 的 timeslice 接成一個 blob（檔頭＋後續 Cluster） */
export function joinSlices(blobs, type) {
  const list = (blobs || []).filter(b => b && b.size);
  if (!list.length) return null;
  return new Blob(list, { type: (type || list[0].type || 'audio/webm').split(';')[0] });
}
