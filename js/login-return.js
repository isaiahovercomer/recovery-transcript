// 0.30.36：從「需要先登入」的地方（例如別人分享的公開協作連結）按「前往登入」，登入完成後回到原來那一頁。
// 存在 sessionStorage（同一個分頁，LINE 登入跳轉回來也還在），30 分鐘內有效，用過就清掉。
const KEY = 'rt.loginBack';
const TTL = 30 * 60 * 1000;

const store = s => s || (typeof sessionStorage !== 'undefined' ? sessionStorage : null);

/** 記下登入後要回去的畫面（只收站內的 #/ 路徑，設定頁本身不記） */
export function rememberLoginReturn(hash, storage, now = Date.now()) {
  const h = String(hash || '');
  if (!/^#\//.test(h) || /^#\/settings\b/.test(h)) return false;
  try { store(storage).setItem(KEY, JSON.stringify({ hash: h, at: now })); return true; } catch { return false; }
}

/** 登入完成時取出要回去的畫面（取一次就清掉；過期或沒有就回傳空字串） */
export function takeLoginReturn(storage, now = Date.now()) {
  const s = store(storage);
  let d = null;
  try { d = JSON.parse(s.getItem(KEY) || 'null'); s.removeItem(KEY); } catch { return ''; }
  if (!d || typeof d.hash !== 'string' || !/^#\//.test(d.hash)) return '';
  if (!(now - (d.at || 0) < TTL)) return '';
  return d.hash;
}
