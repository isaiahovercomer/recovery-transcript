// 登入（Google／LINE）與後端呼叫；金鑰與模型都在後端，由管理者設定
import { settings } from './store.js';

export const API = 'https://recovery-transcript-api.isaiah-overcomer.workers.dev';
const SKEY = 'rt.session';

// 登入憑證存兩處（localStorage＋cookie，60 天）：有些瀏覽器關掉會清其中一處，另一處還在就不用重新登入
const CPATH = location.pathname.replace(/[^/]*$/, '') || '/';
function readCookie() { const m = document.cookie.match(new RegExp('(?:^|; )' + SKEY.replace('.', '\\.') + '=([^;]*)')); return m ? decodeURIComponent(m[1]) : ''; }
function writeCookie(t) {
  try { document.cookie = `${SKEY}=${t ? encodeURIComponent(t) : ''}; path=${CPATH}; max-age=${t ? 60 * 86400 : 0}; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`; } catch {}
}
export const session = {
  get() {
    let t = '';
    try { t = localStorage.getItem(SKEY) || ''; } catch {}
    if (!t) { t = readCookie(); if (t) try { localStorage.setItem(SKEY, t); } catch {} }
    return t;
  },
  set(t) { try { t ? localStorage.setItem(SKEY, t) : localStorage.removeItem(SKEY); } catch {} writeCookie(t); },
};
export const authHeader = () => { const t = session.get(); return t ? { Authorization: 'Bearer ' + t } : {}; };

function netErr(cause) {
  const e = new Error('連線不穩，連不上後端');
  e.network = true;
  if (cause) e.cause = cause;
  return e;
}
export async function api(path, { method = 'GET', body } = {}) {
  let r;
  try {
    r = await fetch(API + path, {
      method, headers: { ...authHeader(), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) { throw netErr(e); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error((d.error && d.error.message) || 'HTTP ' + r.status); e.status = r.status; e.code = d.error && d.error.code; throw e; }
  return d;
}
/** 上傳或下載檔案。錯誤訊息仍從 JSON 讀，成功時保留原始 Response。 */
export async function apiRaw(path, { method = 'GET', body, headers = {} } = {}) {
  let r;
  try { r = await fetch(API + path, { method, headers: { ...authHeader(), ...headers }, body }); }
  catch (e) { throw netErr(e); }
  if (!r.ok) {
    let msg = 'HTTP ' + r.status, code;
    try { const d = await r.json(); msg = (d.error && d.error.message) || msg; code = d.error && d.error.code; } catch { /* 非 JSON */ }
    const e = new Error(msg); e.status = r.status; e.code = code; throw e;
  }
  return r;
}

/* ---------- 目前使用者 ---------- */
let _me = null, _mePromise = null;
const listeners = new Set();
export const onAuthChange = fn => listeners.add(fn);
function setMe(me) {
  _me = me;
  settings.applyServer(me && me.config ? me.config : null);
  listeners.forEach(fn => { try { fn(me); } catch {} });
}
export const currentUser = () => _me;
const ME_KEY = 'rt.me';
function cacheMe(me) {
  try { me ? localStorage.setItem(ME_KEY, JSON.stringify({ me, at: Date.now() })) : localStorage.removeItem(ME_KEY); } catch {}
}
export function cachedUser() {
  try {
    const d = JSON.parse(localStorage.getItem(ME_KEY) || 'null');
    return d && d.me ? d.me : null;
  } catch { return null; }
}
export async function loadMe(force = false) {
  if (!session.get()) { setMe(null); cacheMe(null); return null; }
  if (_mePromise && !force) return _mePromise;
  const cached = cachedUser();
  if (cached && !_me) setMe(cached);
  _mePromise = api('/me').then(me => { setMe(me); cacheMe(me); return me; }).catch(e => {
    if (e.status === 401) { session.set(''); cacheMe(null); setMe(null); return null; }
    if (cached) { setMe(cached); return cached; }
    throw e;
  }).finally(() => { setTimeout(() => { _mePromise = null; }, 0); });
  return _mePromise;
}

let _pub = null;
// 失敗不要記住（否則一次網路不穩，Google 按鈕和 LINE 登入要整頁重新整理才會好）；連線錯誤統一顯示中文
export const publicConfig = () => (_pub = _pub || (async () => {
  let r;
  try { r = await fetch(API + '/public-config'); }
  catch (e) { await new Promise(ok => setTimeout(ok, 1500)); try { r = await fetch(API + '/public-config'); } catch (e2) { throw netErr(e2); } }
  if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { status: r.status });
  return r.json();
})().catch(e => { _pub = null; throw e; }));

async function exchange(provider, token, link) {
  const d = await api('/auth/login', { method: 'POST', body: { provider, token, link: !!link } });
  if (d.token) session.set(d.token);
  setMe(d.me);
  return d.me;
}

export async function logout() {
  try { await api('/auth/logout', { method: 'POST' }); } catch {}
  session.set(''); cacheMe(null); setMe(null);
}
export async function unlink(provider) { setMe(await api('/me/unlink', { method: 'POST', body: { provider } })); }

/** 第三方登入程式（Google／LINE）載入或連線失敗：多半是瀏覽器的追蹤保護（Firefox 嚴格模式）或擋廣告外掛擋住了 */
const NET_RE = /NetworkError|Failed to fetch|Load failed|載入失敗|ERR_|network/i;
function blockedErr(who, cause) {
  const m = String((cause && cause.message) || cause || '');
  if (!NET_RE.test(m)) return cause instanceof Error ? cause : new Error(m);
  const host = who === 'Google' ? 'accounts.google.com' : 'api.line.me、static.line-scdn.net';
  const e = new Error(`連不上 ${who} 登入服務（${host}）。可能被瀏覽器的追蹤保護或擋廣告外掛擋住：請對這個網站關閉「加強型追蹤保護」或外掛後重新整理，或改用另一種登入方式／其他瀏覽器`);
  e.network = true; e.blocked = who; e.cause = cause;
  return e;
}

/* ---------- Google（Google Identity Services） ---------- */
let _gis = null;
// 0.30.36：Google 登入只初始化一次（以前每畫一次按鈕就 initialize 一次，主控台會警告重複初始化）；callback 交給最近一次畫的按鈕
let _gisInitFor = '', _gisCb = null;
function loadScript(src) {
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.async = true; s.onload = res; s.onerror = () => rej(new Error('載入失敗：' + src)); document.head.appendChild(s); });
}
/** 在 el 裏放 Google 登入按鈕；link=true 表示綁定到目前帳號 */
export async function googleButton(el, { link = false, text = 'signin_with', onStart, onDone, onError } = {}) {
  const { googleClientId } = await publicConfig();
  if (!googleClientId) { el.textContent = '（Google 登入尚未設定）'; return; }
  _gis = _gis || loadScript('https://accounts.google.com/gsi/client').catch(e => { _gis = null; throw blockedErr('Google', e); });
  await _gis;
  _gisCb = async r => { try { onStart && onStart(); const me = await exchange('google', r.credential, link); onDone && onDone(me); } catch (e) { onError && onError(e); } };
  if (_gisInitFor !== googleClientId) {
    google.accounts.id.initialize({ client_id: googleClientId, ux_mode: 'popup', auto_select: false, callback: r => _gisCb && _gisCb(r) });
    _gisInitFor = googleClientId;
  }
  google.accounts.id.renderButton(el, { theme: 'outline', size: 'large', shape: 'pill', text, locale: 'zh-TW', width: 260 });
}

/* ---------- LINE（LIFF，可在一般瀏覽器用） ---------- */
const LKEY = 'rt.lineIntent';
let _liff = null;
async function liffReady() {
  const { liffId } = await publicConfig();
  if (!liffId) throw new Error('LINE 登入尚未設定');
  // LIFF 初始化會連 static.line-scdn.net 和 api.line.me；被擋時 Firefox 只丟出英文的 NetworkError，這裏換成看得懂的說明，且失敗不記住
  _liff = _liff || loadScript('https://static.line-scdn.net/liff/edge/2/sdk.js').then(() => liff.init({ liffId }))
    .catch(e => { _liff = null; throw blockedErr('LINE', e); });
  await _liff;
  return liff;
}
export async function lineLogin({ link = false } = {}) {
  try { sessionStorage.setItem(LKEY, JSON.stringify({ link, back: location.hash || '#/' })); } catch {}
  const L = await liffReady();
  if (!L.isLoggedIn()) { L.login({ redirectUri: location.origin + location.pathname }); return null; } // 會離開頁面，回來後由 resumeLineLogin 接續
  return finishLine(L, link);
}
const RKEY = 'rt.line.refresh';
async function finishLine(L, link) {
  const token = L.getIDToken();
  if (!token) throw new Error('LINE 沒有回傳身分（請確認 LIFF 有 openid 權限）');
  // LINE 給的身分憑證約 1 小時就過期，舊的會被後端拒絕：過期就重新向 LINE 拿一次（不用再按）
  let exp = 0; try { exp = (L.getDecodedIDToken() || {}).exp || 0; } catch {}
  if (exp && exp * 1000 < Date.now() + 60000) {
    let last = 0; try { last = +sessionStorage.getItem(RKEY) || 0; } catch {}
    if (Date.now() - last > 120000) {
      try { sessionStorage.setItem(RKEY, String(Date.now())); sessionStorage.setItem(LKEY, JSON.stringify({ link, back: location.hash || '#/' })); } catch {}
      try { L.logout(); } catch {}
      L.login({ redirectUri: location.origin + location.pathname });
      return null; // 會離開頁面，回來後由 resumeLineLogin 接續
    }
    throw new Error('LINE 登入逾時，請關掉這個頁面再從 LINE 打開一次');
  }
  try { sessionStorage.removeItem(RKEY); } catch {}
  try { sessionStorage.removeItem(LKEY); } catch {}
  return exchange('line', token, link);
}
/** 頁面載入時呼叫：LINE 登入後跳回來就接著完成登入 */
/** 0.40.1：LINE 登入要不要在開頁時處理。pending＝LINE 登入跳回來要接著完成（要先做完才畫畫面）；
 *  auto＝在 LINE 裏面打開且還沒登入（要載 LIFF 程式，可以先畫畫面、背景處理）；都不是就什麼也不用做。 */
export function lineResumeKind() {
  let intent = null;
  try { intent = JSON.parse(sessionStorage.getItem(LKEY) || 'null'); } catch {}
  const inLine = /Line\//i.test(navigator.userAgent);
  const fromLiff = /[?&](code|liff\.state|liffClientId)=/.test(location.search);
  if (intent || fromLiff) return 'pending';
  return inLine && !session.get() ? 'auto' : '';
}
export async function resumeLineLogin() {
  let intent = null;
  try { intent = JSON.parse(sessionStorage.getItem(LKEY) || 'null'); } catch {}
  const inLine = /Line\//i.test(navigator.userAgent);
  const fromLiff = /[?&](code|liff\.state|liffClientId)=/.test(location.search);
  if (!intent && !fromLiff && !(inLine && !session.get())) return null;
  try {
    const L = await liffReady();
    if (!L.isLoggedIn()) return null;
    const me = await finishLine(L, intent ? intent.link : false);
    if (location.search) history.replaceState(null, '', location.pathname + (intent && intent.back || location.hash || ''));
    return me;
  } catch (e) { try { sessionStorage.removeItem(LKEY); } catch {} throw e; }
}

/** 是否已加 LINE 官方帳號好友（LIFF 要和官方帳號連結才查得到）；查不到回 null */
export async function lineFriendship() {
  try {
    const L = await liffReady();
    if (!L.isLoggedIn() || typeof L.getFriendship !== 'function') return null;
    const r = await L.getFriendship();
    return r && typeof r.friendFlag === 'boolean' ? r.friendFlag : null;
  } catch { return null; }
}
