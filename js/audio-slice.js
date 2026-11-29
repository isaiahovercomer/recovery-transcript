// 無損切段：不解碼、不重新壓縮，直接從原檔取出某一段時間的聲音資料，包成可以單獨播放的小檔。
// 前台（Blob）與後端（Cloudflare R2 的範圍讀取）共用，只需要一個來源物件：{ size, read(offset, length) → Promise<Uint8Array> }。
//   M4A／MP4（一般結構，不是分段式）→ .m4a（原本的 AAC 資料原封不動）
//   MP3 → .mp3（整個音框原封不動；變動位元率的檔案，時間是依平均位元率估的）
//   WAV（16 位元 PCM）→ 16kHz 單聲道 .wav（原始 PCM 太大，5 分鐘就超過辨識 API 的 25MB 上限，所以降取樣）
// 不認得或切不了的格式：probeAudio 回 sliceable:false 與原因，呼叫端改走原本的整檔路線。
export const SLICE_MAX_BYTES = 24 * 1024 * 1024;   // 一段最大 24MB（OpenAI 語音辨識單檔上限 25MB）
const MOOV_MAX = 48 * 1024 * 1024;
const WAV_RATE = 16000;

export const blobSource = blob => ({ size: blob.size, read: async (o, n) => new Uint8Array(await blob.slice(o, o + n).arrayBuffer()) });
export const bytesSource = bytes => ({ size: bytes.length, read: async (o, n) => bytes.subarray(o, Math.min(bytes.length, o + n)) });

const u32 = (b, o) => ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3];
const u64 = (b, o) => u32(b, o) * 4294967296 + u32(b, o + 4);
const le16 = (b, o) => b[o] | (b[o + 1] << 8);
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const str4 = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
const no = why => ({ kind: '', duration: 0, sliceable: false, why });

/* ================= MP4／M4A ================= */
/** 走過一層 box：回傳 [{type, start（內容起點）, end, box（含檔頭的起點）}] */
function boxes(b, from, to) {
  const out = [];
  for (let o = from; o + 8 <= to;) {
    let size = u32(b, o), hdr = 8;
    if (size === 1) { if (o + 16 > to) break; size = u64(b, o + 8); hdr = 16; } else if (size === 0) size = to - o;
    if (size < hdr || o + size > to) break;
    out.push({ type: str4(b, o + 4), start: o + hdr, end: o + size, box: o });
    o += size;
  }
  return out;
}
const child = (b, parent, type) => boxes(b, parent.start, parent.end).find(x => x.type === type);

async function probeMp4(src) {
  // 最上層的 box 一個一個看（moov 可能在檔尾），只把 moov 讀進來
  let moovAt = -1, moovLen = 0, frag = false;
  for (let o = 0, k = 0; k < 400 && o + 8 <= src.size; k++) {
    const h = await src.read(o, 16);
    if (!h || h.length < 8) break;
    let size = u32(h, 0), hdr = 8;
    const type = str4(h, 4);
    if (size === 1) { size = u64(h, 8); hdr = 16; } else if (size === 0) size = src.size - o;
    if (size < hdr) break;
    if (type === 'moof') frag = true;
    if (type === 'moov') { moovAt = o + hdr; moovLen = size - hdr; }
    if (moovAt >= 0 && (frag || type === 'mdat')) break;
    o += size;
  }
  if (moovAt < 0) return no('找不到 moov（檔案可能不完整）');
  if (moovLen > MOOV_MAX) return no('檔案索引太大');
  const m = await src.read(moovAt, moovLen);
  if (!m || m.length < moovLen) return no('讀不到檔案索引');
  const top = { start: 0, end: m.length };
  if (frag || child(m, top, 'mvex')) return no('分段式 MP4（fragmented）');
  for (const trak of boxes(m, 0, m.length).filter(x => x.type === 'trak')) {
    const mdia = child(m, trak, 'mdia'); if (!mdia) continue;
    const hdlr = child(m, mdia, 'hdlr'); if (!hdlr || str4(m, hdlr.start + 8) !== 'soun') continue;
    const mdhd = child(m, mdia, 'mdhd'); const minf = child(m, mdia, 'minf'); const stbl = minf && child(m, minf, 'stbl');
    if (!mdhd || !stbl) continue;
    const v1 = m[mdhd.start] === 1;
    const timescale = u32(m, mdhd.start + (v1 ? 20 : 12));
    const need = t => child(m, stbl, t);
    const stsd = need('stsd'), stts = need('stts'), stsc = need('stsc'), stsz = need('stsz'), stco = need('stco'), co64 = need('co64');
    if (!timescale || !stsd || !stts || !stsc || !stsz || !(stco || co64)) return no('音軌的索引不完整');
    const fixed = u32(m, stsz.start + 4), count = u32(m, stsz.start + 8);
    if (!count) return no('音軌沒有資料');
    // stts：每個聲音樣本（音框）的長度；累計出總長
    const tt = []; let total = 0, seen = 0;
    for (let i = 0, n = u32(m, stts.start + 4); i < n; i++) { const c = u32(m, stts.start + 8 + i * 8), d = u32(m, stts.start + 12 + i * 8); tt.push([c, d]); total += c * d; seen += c; }
    if (seen < count && tt.length) total += (count - seen) * tt[tt.length - 1][1];
    return { kind: 'mp4', sliceable: true, duration: total / timescale, timescale, count,
      t: { m, stsd: m.subarray(stsd.box, stsd.end), tt, fixed, stsz: stsz.start + 12, stsc: stsc.start, co: (stco || co64).start, co64: !stco } };
  }
  return no('檔案裏沒有音軌');
}

/** 第幾個樣本開始的時間 ≥ sec（ticks 換算）：回傳 [樣本序號, 該樣本的起始時間（秒）] */
function sampleAt(info, sec) {
  const target = sec * info.timescale; let n = 0, t = 0;
  for (const [c, d] of info.t.tt) {
    if (d > 0 && t + c * d > target) { const k = Math.max(0, Math.floor((target - t) / d)); return [Math.min(info.count, n + k), (t + k * d) / info.timescale]; }
    n += c; t += c * d;
  }
  return [info.count, t / info.timescale];
}
function sampleTicks(info, a, b) {   // 樣本 a..b-1 的長度，壓成 stts 的 [個數, 長度]
  const out = []; let n = 0;
  const push = (c, d) => { if (c <= 0) return; const l = out[out.length - 1]; if (l && l[1] === d) l[0] += c; else out.push([c, d]); };
  for (const [c, d] of info.t.tt) { const lo = Math.max(a, n), hi = Math.min(b, n + c); push(hi - lo, d); n += c; }
  if (n < b && info.t.tt.length) push(b - Math.max(a, n), info.t.tt[info.t.tt.length - 1][1]);
  return out;
}
/** 樣本 a..b-1 在檔案裏的位置：[{off, len}]（連在一起的併成一段）與每個樣本的大小 */
function sampleRuns(info, a, b) {
  const { m, fixed, stsz, stsc, co, co64 } = info.t;
  const size = i => fixed || u32(m, stsz + i * 4);
  const nChunks = u32(m, co + 4), chunkOff = c => co64 ? u64(m, co + 8 + c * 8) : u32(m, co + 8 + c * 4);
  const nEnt = u32(m, stsc + 4), ent = k => [u32(m, stsc + 8 + k * 12), u32(m, stsc + 12 + k * 12)];
  const runs = [], sizes = new Uint32Array(b - a);
  let s = 0;   // 目前這個區塊的第一個樣本序號
  for (let k = 0; k < nEnt && s < b; k++) {
    const [first, spc] = ent(k); const next = k + 1 < nEnt ? ent(k + 1)[0] : nChunks + 1;
    if (!spc) continue;
    let c = first;
    if (s + (next - first) * spc <= a) { s += (next - first) * spc; continue; }   // 整組都在起點之前
    if (s < a) { const skip = Math.floor((a - s) / spc); c += skip; s += skip * spc; }
    for (; c < next && s < b && c <= nChunks; c++, s += spc) {
      let off = chunkOff(c - 1);
      for (let i = s; i < s + spc && i < b && i < info.count; i++) {
        const z = size(i);
        if (i >= a) {
          sizes[i - a] = z;
          const l = runs[runs.length - 1];
          if (l && l.off + l.len === off) l.len += z; else runs.push({ off, len: z });
        }
        off += z;
      }
    }
  }
  return { runs, sizes };
}

const W = () => { const parts = []; let n = 0; return { n: () => n,
  u8: (...v) => { parts.push(Uint8Array.from(v)); n += v.length; }, u16: v => { parts.push(Uint8Array.of(v >>> 8 & 255, v & 255)); n += 2; },
  u32: v => { parts.push(Uint8Array.of(v >>> 24 & 255, v >>> 16 & 255, v >>> 8 & 255, v & 255)); n += 4; },
  str: s => { parts.push(Uint8Array.from(s, ch => ch.charCodeAt(0))); n += s.length; }, zero: k => { parts.push(new Uint8Array(k)); n += k; },
  raw: b => { parts.push(b); n += b.length; },
  out: () => { const o = new Uint8Array(n); let p = 0; for (const x of parts) { o.set(x, p); p += x.length; } return o; } }; };
function box(type, ...payload) {
  const w = W(); let len = 8; for (const p of payload) len += p.length;
  w.u32(len); w.str(type); for (const p of payload) w.raw(p);
  return w.out();
}
const full = (type, flags, fn) => { const w = W(); w.u32(flags); fn(w); return box(type, w.out()); };
const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000];

async function sliceMp4(src, info, start, dur) {
  const [a, t0] = sampleAt(info, Math.max(0, start));
  let [b] = sampleAt(info, Math.max(0, start) + dur);
  if (b < info.count) b++;                       // 含住結尾那個音框
  if (b <= a) throw new Error('這個時間範圍沒有聲音資料');
  const { runs, sizes } = sampleRuns(info, a, b);
  let dataLen = 0; for (const z of sizes) dataLen += z;
  if (!runs.length || !dataLen) throw new Error('這個時間範圍沒有聲音資料');
  if (dataLen > SLICE_MAX_BYTES) throw new Error('這一段超過 24MB，請縮短每段的長度');
  // 讀資料：聲音資料連在一起（純音檔）就一次讀；和影像交錯得太碎就不切（交給整檔路線）
  const data = new Uint8Array(dataLen);
  const span = runs[runs.length - 1].off + runs[runs.length - 1].len - runs[0].off;
  if (span <= dataLen * 1.25 + 262144) {
    const buf = await src.read(runs[0].off, span);
    if (!buf || buf.length < span) throw new Error('原檔讀取不完整');
    let p = 0; for (const r of runs) { data.set(buf.subarray(r.off - runs[0].off, r.off - runs[0].off + r.len), p); p += r.len; }
  } else if (runs.length <= 40) {
    let p = 0;
    for (const r of runs) { const buf = await src.read(r.off, r.len); if (!buf || buf.length < r.len) throw new Error('原檔讀取不完整'); data.set(buf.subarray(0, r.len), p); p += r.len; }
  } else throw new Error('聲音和影像交錯存放，無法直接切段');

  const tt = sampleTicks(info, a, b); let ticks = 0; for (const [c, d] of tt) ticks += c * d;
  const n = b - a, ts = info.timescale;
  const stbl = mdatOff => box('stbl', info.t.stsd,
    full('stts', 0, w => { w.u32(tt.length); for (const [c, d] of tt) { w.u32(c); w.u32(d); } }),
    full('stsc', 0, w => { w.u32(1); w.u32(1); w.u32(n); w.u32(1); }),
    full('stsz', 0, w => { w.u32(0); w.u32(n); const z = new Uint8Array(n * 4); for (let i = 0; i < n; i++) { const v = sizes[i]; z[i * 4] = v >>> 24; z[i * 4 + 1] = v >>> 16 & 255; z[i * 4 + 2] = v >>> 8 & 255; z[i * 4 + 3] = v & 255; } w.raw(z); }),
    full('stco', 0, w => { w.u32(1); w.u32(mdatOff); }));
  const moov = mdatOff => box('moov',
    full('mvhd', 0, w => { w.u32(0); w.u32(0); w.u32(ts); w.u32(ticks); w.u32(0x10000); w.u16(0x100); w.zero(10); for (const v of MATRIX) w.u32(v); w.zero(24); w.u32(2); }),
    box('trak',
      full('tkhd', 7, w => { w.u32(0); w.u32(0); w.u32(1); w.u32(0); w.u32(ticks); w.zero(8); w.u16(0); w.u16(0); w.u16(0x100); w.u16(0); for (const v of MATRIX) w.u32(v); w.u32(0); w.u32(0); }),
      box('mdia',
        full('mdhd', 0, w => { w.u32(0); w.u32(0); w.u32(ts); w.u32(ticks); w.u16(0x55c4); w.u16(0); }),
        full('hdlr', 0, w => { w.u32(0); w.str('soun'); w.zero(12); w.str('SoundHandler'); w.u8(0); }),
        box('minf', full('smhd', 0, w => { w.u16(0); w.u16(0); }),
          box('dinf', full('dref', 0, w => { w.u32(1); w.raw(full('url ', 1, () => {})); })),
          stbl(mdatOff)))));
  const ftyp = box('ftyp', Uint8Array.from('M4A \0\0\0\0M4A mp42isom', ch => ch.charCodeAt(0)));
  const head = moov(0).length + ftyp.length + 8;   // moov 的大小和 mdat 位置無關，先算一次長度
  const mv = moov(head);
  const out = new Uint8Array(head + dataLen); let p = 0;
  out.set(ftyp, p); p += ftyp.length; out.set(mv, p); p += mv.length;
  const mh = W(); mh.u32(8 + dataLen); mh.str('mdat'); out.set(mh.out(), p); p += 8; out.set(data, p);
  return { bytes: out, mime: 'audio/mp4', ext: 'm4a', start: t0, dur: ticks / ts };
}

/* ================= MP3 ================= */
const BR = { 11: [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448], 12: [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384], 13: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  21: [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256], 22: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] };
const SR = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
/** 讀一個 MP3 音框檔頭；不是合法的檔頭回 null */
export function mp3Frame(b, o) {
  if (o + 4 > b.length || b[o] !== 0xff || (b[o + 1] & 0xe0) !== 0xe0) return null;
  const ver = b[o + 1] >> 3 & 3, layer = 4 - (b[o + 1] >> 1 & 3), bri = b[o + 2] >> 4, sri = b[o + 2] >> 2 & 3, pad = b[o + 2] >> 1 & 1;
  if (ver === 1 || layer === 4 || bri === 0 || bri === 15 || sri === 3) return null;
  const v1 = ver === 3, sr = SR[ver][sri], br = (BR[(v1 ? 10 : 20) + (v1 ? layer : layer === 1 ? 1 : 2)] || [])[bri] * 1000;
  if (!br) return null;
  const spf = layer === 1 ? 384 : layer === 2 ? 1152 : v1 ? 1152 : 576;
  const len = layer === 1 ? (Math.floor(12 * br / sr) + pad) * 4 : Math.floor((spf / 8) * br / sr) + pad;
  return len > 4 ? { ver, layer, sr, br, spf, len, mono: (b[o + 3] >> 6) === 3 } : null;
}
/** 從 o 起找到「連續 3 個合法、規格相同的音框」的位置（緩衝區到底、沒辦法再往下驗證時就接受） */
function mp3Sync(b, o, like) {
  const same = (f, g) => !!g && g.sr === f.sr && g.layer === f.layer;
  for (; o + 4 <= b.length; o++) {
    const f = mp3Frame(b, o);
    if (!f || (like && !same(like, f))) continue;
    const p2 = o + f.len;
    if (p2 + 4 > b.length) return o;
    const f2 = mp3Frame(b, p2);
    if (!same(f, f2)) continue;
    const p3 = p2 + f2.len;
    if (p3 + 4 > b.length || same(f, mp3Frame(b, p3))) return o;
  }
  return -1;
}
async function probeMp3(src) {
  let o = 0;
  const h = await src.read(0, 10);
  if (h.length >= 10 && h[0] === 0x49 && h[1] === 0x44 && h[2] === 0x33) o = 10 + ((h[6] & 127) << 21 | (h[7] & 127) << 14 | (h[8] & 127) << 7 | (h[9] & 127));
  const buf = await src.read(o, Math.min(src.size - o, 262144));
  const at = mp3Sync(buf, 0, null);
  if (at < 0) return no('找不到 MP3 音框');
  const f = mp3Frame(buf, at);
  let dataStart = o + at, end = src.size, frames = 0;
  if (src.size > 128) { const tag = await src.read(src.size - 128, 3); if (tag[0] === 0x54 && tag[1] === 0x41 && tag[2] === 0x47) end -= 128; }
  // 第一個音框若是 Xing／Info／VBRI 資訊框：讀出總音框數，並跳過它（留著會讓播放器以為整個檔只有原本那麼長）
  const side = f.ver === 3 ? (f.mono ? 17 : 32) : (f.mono ? 9 : 17);
  const x = at + 4 + side, tag = x + 4 <= buf.length ? str4(buf, x) : '';
  if (tag === 'Xing' || tag === 'Info') { if (buf[x + 7] & 1) frames = u32(buf, x + 8); dataStart += f.len; }
  else if (at + 40 <= buf.length && str4(buf, at + 36) === 'VBRI') { frames = u32(buf, at + 50); dataStart += f.len; }
  const bytes = Math.max(0, end - dataStart);
  const duration = frames > 0 ? frames * f.spf / f.sr : bytes * 8 / f.br;
  if (!(duration > 0)) return no('算不出 MP3 的長度');
  return { kind: 'mp3', sliceable: true, duration, approx: true, t: { dataStart, end, bps: bytes / duration, like: f } };
}
async function sliceMp3(src, info, start, dur) {
  const { dataStart, end, bps, like } = info.t;
  const s0 = Math.max(0, start);
  const from = s0 <= 0 ? dataStart : Math.min(end, dataStart + Math.floor(bps * s0));
  const want = Math.min(end - from, Math.ceil(bps * dur * 1.15) + 16384);   // 變動位元率：多讀一點再依音框數收尾
  if (want > SLICE_MAX_BYTES) throw new Error('這一段超過 24MB，請縮短每段的長度');
  const buf = await src.read(from, want);
  let o = mp3Sync(buf, 0, like);
  if (o < 0) throw new Error('這個時間範圍找不到 MP3 音框');
  const first = o; let got = 0;
  for (;;) { const f = mp3Frame(buf, o); if (!f || o + f.len > buf.length) break; o += f.len; got += f.spf / f.sr; if (got >= dur) break; }
  if (o <= first) throw new Error('這個時間範圍沒有聲音資料');
  return { bytes: buf.slice(first, o), mime: 'audio/mpeg', ext: 'mp3', start: s0 <= 0 ? 0 : (from + first - dataStart) / bps, dur: got, approx: true };
}

/* ================= WAV（16 位元 PCM） ================= */
async function probeWav(src) {
  const h = await src.read(0, Math.min(src.size, 65536));
  let fmt = null;
  for (let o = 12; o + 8 <= h.length;) {
    const id = str4(h, o), size = le32(h, o + 4);
    if (id === 'fmt ') fmt = { tag: le16(h, o + 8), ch: le16(h, o + 10), sr: le32(h, o + 12), align: le16(h, o + 20), bits: le16(h, o + 22), sub: size >= 40 ? le16(h, o + 32) : 0 };
    if (id === 'data') {
      if (!fmt) return no('WAV 檔頭不完整');
      const pcm = fmt.tag === 1 || (fmt.tag === 0xfffe && fmt.sub === 1);
      if (!pcm || fmt.bits !== 16 || !fmt.ch || !fmt.sr || fmt.align !== fmt.ch * 2) return no('只支援 16 位元 PCM 的 WAV');
      const len = Math.min(size, src.size - o - 8), frames = Math.floor(len / fmt.align);
      return { kind: 'wav', sliceable: true, duration: frames / fmt.sr, t: { ...fmt, data: o + 8, frames } };
    }
    o += 8 + size + (size & 1);
  }
  return no('WAV 檔頭不完整');
}
async function sliceWav(src, info, start, dur) {
  const { ch, sr, align, data, frames } = info.t;
  const rate = Math.min(WAV_RATE, sr), ratio = sr / rate;
  const a = Math.min(frames, Math.max(0, Math.floor(start * sr))), b = Math.min(frames, a + Math.ceil(dur * sr));
  const nOut = Math.floor((b - a) / ratio);
  if (nOut <= 0) throw new Error('這個時間範圍沒有聲音資料');
  if (44 + nOut * 2 > SLICE_MAX_BYTES) throw new Error('這一段超過 24MB，請縮短每段的長度');
  const out = new Uint8Array(44 + nOut * 2), dv = new DataView(out.buffer);
  out.set(Uint8Array.from('RIFF\0\0\0\0WAVEfmt ', c => c.charCodeAt(0)), 0); dv.setUint32(4, 36 + nOut * 2, true);
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  out.set(Uint8Array.from('data', c => c.charCodeAt(0)), 36); dv.setUint32(40, nOut * 2, true);
  const STEP = 65536;   // 一次處理這麼多個輸出樣本（約 4 秒），不把整段原始 PCM 放進記憶體
  for (let k0 = 0; k0 < nOut; k0 += STEP) {
    const k1 = Math.min(nOut, k0 + STEP), f0 = a + Math.floor(k0 * ratio), f1 = Math.min(b, a + Math.floor(k1 * ratio));
    const buf = await src.read(data + f0 * align, (f1 - f0) * align);
    const pv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength - (buf.byteLength % 2));
    for (let k = k0; k < k1; k++) {
      const lo = a + Math.floor(k * ratio) - f0, hi = Math.max(lo + 1, a + Math.floor((k + 1) * ratio) - f0);
      let sum = 0, cnt = 0;
      for (let f = lo; f < hi; f++) for (let c = 0; c < ch; c++) { const p = (f * ch + c) * 2; if (p + 2 <= pv.byteLength) { sum += pv.getInt16(p, true); cnt++; } }
      dv.setInt16(44 + k * 2, cnt ? Math.round(sum / cnt) : 0, true);
    }
  }
  return { bytes: out, mime: 'audio/wav', ext: 'wav', start: a / sr, dur: nOut / rate };
}

/* ================= 對外 ================= */
/** 看這個檔能不能切：{ kind, duration（秒）, sliceable, why } */
export async function probeAudio(src) {
  try {
    if (!src || !(src.size > 16)) return no('檔案是空的');
    const h = await src.read(0, 12);
    if (h.length < 12) return no('檔案太小');
    if (str4(h, 4) === 'ftyp') return await probeMp4(src);
    if (str4(h, 0) === 'RIFF' && str4(h, 8) === 'WAVE') return await probeWav(src);
    if ((h[0] === 0x49 && h[1] === 0x44 && h[2] === 0x33) || (h[0] === 0xff && (h[1] & 0xe0) === 0xe0)) return await probeMp3(src);
    if (h[0] === 0x1a && h[1] === 0x45 && h[2] === 0xdf && h[3] === 0xa3) return no('WebM 還不能直接切段');
    if (str4(h, 0) === 'OggS') return no('Ogg 還不能直接切段');
    return no('不認得的錄音格式');
  } catch (e) { return no('讀檔失敗：' + (e && e.message || e)); }
}
/** 切出 start 起 dur 秒的一小段：{ bytes, mime, ext, start（實際起點）, dur（實際長度） } */
export async function sliceAudio(src, info, start, dur) {
  if (!info || !info.sliceable) throw new Error((info && info.why) || '這個格式不能切段');
  if (!(dur > 0)) throw new Error('時間範圍不正確');
  return info.kind === 'mp4' ? sliceMp4(src, info, start, dur) : info.kind === 'mp3' ? sliceMp3(src, info, start, dur) : sliceWav(src, info, start, dur);
}
