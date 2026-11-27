// 黑板、白板、簡報、圖表的照片：存在這台裝置（縮到長邊 1600px 的 JPEG），
// 匯出逐字稿、合併稿、重點標註、歸納總結時，以圖片附在最後的「附圖」。
import { blobs } from './store.js';

const MAX = 1600;

/** 照片縮小成 JPEG；回傳 {blob, w, h} */
async function shrink(file) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch {
    bmp = await new Promise((res, rej) => {
      const img = new Image(); const u = URL.createObjectURL(file);
      img.onload = () => { URL.revokeObjectURL(u); res(img); };
      img.onerror = () => { URL.revokeObjectURL(u); rej(new Error(`無法讀取「${file.name}」（請改用 JPG 或 PNG）`)); };
      img.src = u;
    });
  }
  const sw = bmp.width, sh = bmp.height, k = Math.min(1, MAX / Math.max(sw, sh));
  const w = Math.round(sw * k), h = Math.round(sh * k);
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(bmp, 0, 0, w, h);
  if (bmp.close) bmp.close();
  const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.85));
  if (!blob) throw new Error('照片轉換失敗');
  return { blob, w, h };
}

export async function addPhoto(p, file) {
  const { blob, w, h } = await shrink(file);
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const key = `photo:${p.id}:${id}`;
  await blobs.put(key, blob);
  p.photos = p.photos || [];
  const entry = { id, key, name: (file.name || '照片').replace(/\.[^.]+$/, ''), caption: '', w, h };
  p.photos.push(entry);
  return entry;
}

export async function removePhoto(p, id) {
  const i = (p.photos || []).findIndex(x => x.id === id);
  if (i < 0) return;
  await blobs.remove(p.photos[i].key);
  p.photos.splice(i, 1);
}

export function movePhoto(p, id, d) {
  const a = p.photos || [], i = a.findIndex(x => x.id === id), j = i + d;
  if (i < 0 || j < 0 || j >= a.length) return;
  [a[i], a[j]] = [a[j], a[i]];
}

const toDataUrl = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });

/** 匯出用的「附圖」blocks（沒有照片回傳 []） */
export async function photoBlocks(p) {
  const list = (p && p.photos) || [];
  const out = [];
  for (const [i, ph] of list.entries()) {
    const blob = await blobs.get(ph.key); if (!blob) continue;
    const src = await toDataUrl(blob);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    out.push({ k: 'image', src, bytes, w: ph.w, h: ph.h, photo: true, runs: [{ t: `圖 ${i + 1}　${ph.caption || ph.name}` }] });
  }
  return out.length ? [{ k: 'heading', photo: true, runs: [{ t: '附圖' }] }, ...out] : [];
}
