// 原檔一條龍：雲端原檔（R2）→ 後端交給 Gemini Files → 後端依「實際長度」切時間區段 → 每段請 Gemini 只聽那一段 → 去贅字／校正／分段。
// Workers 沒有 ffmpeg，不會真的剪音檔：每一段都是同一個原檔，用 videoMetadata 的起訖時間（clip）＋提示詞限定時間範圍。
// 長度由後端自己從 R2 讀檔頭算（MP4／M4A 的 mvhd、WAV 的 fmt／data），讀不到才用前台量到的長度。
export const SEG_MAX_SEC = 600;   // 每段最多 10 分鐘（Gemini 每秒約 32 tokens，10 分鐘約 2 萬 tokens，聽寫輸出也不會太長）
export const SEG_MIN_SEC = 120;
const TAIL_MERGE_SEC = 90;        // 最後一段太短就併進前一段

/** 依總長切時間區段：segSec 介於 2～10 分鐘；最後不到 90 秒的尾巴併到前一段 */
export function planSegments(duration, segSec = SEG_MAX_SEC) {
  const D = Number(duration);
  if (!(D > 0)) return [];
  const L = Math.max(SEG_MIN_SEC, Math.min(SEG_MAX_SEC, Number(segSec) || SEG_MAX_SEC));
  const out = [];
  for (let s = 0; s < D - 0.01; s += L) out.push({ start: s, dur: Math.min(L, D - s) });
  if (out.length > 1 && out[out.length - 1].dur < TAIL_MERGE_SEC) { const t = out.pop(); out[out.length - 1].dur += t.dur; }
  return out.map((c, i) => ({ i, start: Math.round(c.start * 1000) / 1000, dur: Math.round(c.dur * 1000) / 1000, overlap: 0 }));
}

const pad = n => String(Math.floor(n)).padStart(2, '0');
export const clock = sec => { const s = Math.max(0, Math.round(sec)); return s >= 3600 ? `${pad(s / 3600)}:${pad(s % 3600 / 60)}:${pad(s % 60)}` : `${pad(s / 60)}:${pad(s % 60)}`; };

/** 把前台給的範本（含 __ORIG_URI__ 等佔位字）填成這一段要交給 Gemini 的內容 */
export function fillTemplate(tpl, { uri, mime, start, dur, clip = true }) {
  const end = start + dur;
  const s = JSON.stringify(tpl)
    .split('__ORIG_URI__').join(uri).split('__ORIG_MIME__').join(mime)
    .split('__FROM__').join(clock(start)).split('__TO__').join(clock(end));
  const job = JSON.parse(s);
  // videoMetadata（起訖時間）只支援影片；音檔（audio/mp4 等）會被 Gemini 回 400，所以音檔直接靠提示詞限定時間範圍
  if (clip && /^video\//i.test(String(mime || '')) && job.body && job.body.contents) {
    for (const c of job.body.contents) for (const p of c.parts || []) {
      if (p.file_data) p.video_metadata = { start_offset: `${Math.floor(start)}s`, end_offset: `${Math.ceil(end)}s` };
    }
  }
  return job;
}

/* ---------- 從 R2 讀檔頭算長度（不下載整個檔） ---------- */
const u32 = (b, o) => ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3];
const u64 = (b, o) => u32(b, o) * 4294967296 + u32(b, o + 4);
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const str4 = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);

/** MP4／M4A：在 moov 裏找 mvhd（timescale、duration）。bytes 是 moov 的內容 */
export function mvhdDuration(moov) {
  for (let o = 0; o + 8 <= moov.length;) {
    let size = u32(moov, o); const type = str4(moov, o + 4);
    if (size < 8) break;
    if (type === 'mvhd') {
      const v = moov[o + 8];
      const ts = v === 1 ? u32(moov, o + 28) : u32(moov, o + 20);
      const du = v === 1 ? u64(moov, o + 32) : u32(moov, o + 24);
      return ts > 0 ? du / ts : 0;
    }
    o += size;
  }
  return 0;
}
/** WAV：fmt 的 byteRate 與 data 的大小 */
export function wavDuration(head, totalSize) {
  if (str4(head, 0) !== 'RIFF' || str4(head, 8) !== 'WAVE') return 0;
  let byteRate = 0;
  for (let o = 12; o + 8 <= head.length;) {
    const id = str4(head, o); const size = le32(head, o + 4);
    if (id === 'fmt ') byteRate = le32(head, o + 16);
    if (id === 'data') { const len = Math.min(size, totalSize - o - 8); return byteRate > 0 ? len / byteRate : 0; }
    o += 8 + size + (size & 1);
  }
  return 0;
}
async function readRange(env, key, offset, length) {
  const obj = await env.FILES.get(key, { range: { offset, length } });
  if (!obj) return null;
  return new Uint8Array(await obj.arrayBuffer());
}
/** 從 R2 算出錄音實際長度（秒）；不認得的格式回傳 0 */
export async function storedDuration(env, file) {
  try {
    const size = Number(file.size) || 0;
    const head = await readRange(env, file.r2_key, 0, Math.min(size, 64 * 1024));
    if (!head || head.length < 12) return 0;
    if (str4(head, 0) === 'RIFF') return wavDuration(head, size);
    if (str4(head, 4) !== 'ftyp') return 0;
    // 逐一看最上層的 box，找到 moov（可能在檔尾），只讀 moov 本身
    let o = 0;
    for (let k = 0; k < 64 && o + 8 <= size; k++) {
      const h = await readRange(env, file.r2_key, o, 16);
      if (!h || h.length < 8) return 0;
      let bs = u32(h, 0); const type = str4(h, 4); let hdr = 8;
      if (bs === 1) { bs = u64(h, 8); hdr = 16; } else if (bs === 0) bs = size - o;
      if (bs < hdr) return 0;
      if (type === 'moov') {
        const len = Math.min(bs - hdr, 8 * 1024 * 1024);
        const moov = await readRange(env, file.r2_key, o + hdr, len);
        return moov ? mvhdDuration(moov) : 0;
      }
      o += bs;
    }
  } catch { /* 讀不到就交給前台量到的長度 */ }
  return 0;
}

/** 這段辨識結果是否「幾乎沒有字」或陷入重複：每分鐘少於 25 字，或同一短句重複 8 次以上 */
export function looksBroken(text, durSec) {
  const t = String(text || '').replace(/\s+/g, '');
  const min = Math.max(0.5, (Number(durSec) || 0) / 60);
  if (t.length / min < 25) return '幾乎沒有字';
  const m = t.match(/(.{4,20}?)\1{7,}/);
  if (m) return '同一句重複很多次';
  return '';
}
