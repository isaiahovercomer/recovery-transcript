// 分享到本網站（0.45.5）：Android 的選檔視窗找不到「檔案」時，可在錄音程式／檔案管理員按「分享」→「逐字稿生成器」。
// sw.js 收到分享的檔案後放進快取 rt-share-v1，這裏取出來並清掉。
export const SHARE_CACHE = 'rt-share-v1';

export function hasSharedFlag(search = (typeof location !== 'undefined' ? location.search : '')) {
  return /[?&]shared=1(?:&|$)/.test(search || '');
}

/** 取出分享來的檔案（取一次就清掉），回傳 File[]；沒有或失敗回傳 [] */
export async function takeSharedFiles() {
  try {
    if (typeof caches === 'undefined') return [];
    const c = await caches.open(SHARE_CACHE);
    const keys = await c.keys();
    const out = [];
    for (const k of keys) {
      const r = await c.match(k); if (!r) continue;
      const blob = await r.blob();
      let name = '分享的錄音';
      try { name = decodeURIComponent(r.headers.get('x-name') || name); } catch { /* 用預設名稱 */ }
      out.push(new File([blob], name, { type: blob.type || r.headers.get('content-type') || '' }));
    }
    for (const k of keys) await c.delete(k);
    return out;
  } catch { return []; }
}
