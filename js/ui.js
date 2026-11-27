// 小工具：建立元素、提示、對話框、進度、螢幕常亮

// append() 遇到 null／false 時略過，不要在畫面上印出「null」
for (const P of [Element.prototype, DocumentFragment.prototype]) {
  const orig = P.append;
  P.append = function (...xs) { return orig.apply(this, xs.filter(x => x != null && x !== false)); };
}
export function h(tag, attrs, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k in el && k !== 'list' && k !== 'form') { try { el[k] = v; } catch { el.setAttribute(k, v); } }
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) el.append(k.nodeType ? k : document.createTextNode(String(k)));
  return el;
}

let toastT;
export function toast(msg, kind = '') {
  let t = document.getElementById('toast');
  if (!t) { t = h('div', { role: 'status', 'aria-live': 'polite' }); t.id = 'toast'; document.body.appendChild(t); }
  t.className = 'toast show ' + kind; t.textContent = msg;
  clearTimeout(toastT); toastT = setTimeout(() => t.className = 'toast', kind === 'err' ? 6000 : 2800);
}

// opts.cls：加在外框與視窗上的 class（例如 'alert' 會比一般視窗更前面、上緣有醒目色條）
export function modal(title, body, buttons = [['關閉', null]], opts = {}) {
  return new Promise(res => {
    const back = h('div.modal-back' + (opts.cls ? '.' + opts.cls : ''));
    const box = h('div.modal' + (opts.cls ? '.' + opts.cls : ''), { role: 'dialog', 'aria-modal': 'true' },
      h('h3', null, title), typeof body === 'string' ? h('div.modal-body', { html: body }) : h('div.modal-body', null, body),
      h('div.modal-btns', null, buttons.map(([label, val, cls]) => h('button.btn' + (cls ? '.' + cls : ''), { type: 'button', onclick: () => { back.remove(); res(val); } }, label))));
    back.appendChild(box); back.addEventListener('click', e => { if (e.target === back) { back.remove(); res(null); } });
    document.body.appendChild(back);
    const f = box.querySelector('input,textarea,select'); (f || box.querySelector('.btn')).focus();
  });
}
export const confirmBox = (title, msg, ok = '確定') => modal(title, msg, [['取消', false], [ok, true, 'primary']]);
export async function promptBox(title, label, value = '') {
  const inp = h('input.inp', { value, type: 'text' });
  const r = await modal(title, h('label.fld', null, h('span', null, label), inp), [['取消', null], ['確定', 'ok', 'primary']]);
  return r === 'ok' ? inp.value.trim() : null;
}

/** 進度列：p.set(0~1, '文字')；給 onCancel 時右邊有「✕」可以停止 */
export function progress(container, { onCancel = null } = {}) {
  const fillEl = h('div.prog-fill'), txt = h('div.prog-txt');
  const x = onCancel ? h('button.prog-x', { type: 'button', title: '停止', 'aria-label': '停止', onclick: () => { x.disabled = true; txt.textContent = '正在停止…'; onCancel(); } }, '✕') : null;
  const bar = h('div.prog' + (onCancel ? '.has-x' : ''), null, fillEl, txt, x);
  container.appendChild(bar);
  const noX = () => { if (x) x.remove(); bar.classList.remove('has-x'); };
  return {
    el: bar,
    set(v, t) { fillEl.style.width = Math.round(v * 100) + '%'; if (t != null) txt.textContent = t; },
    done(t) { this.set(1, t); bar.classList.add('ok'); noX(); },
    fail(t) { bar.classList.add('fail'); txt.textContent = t; noX(); },
    remove() { bar.remove(); },
  };
}

/* ---------- 下載／上傳進度圈：浮在右下角，大檔案才看得出有在動 ---------- */
let dockEl = null;
const RING_C = 2 * Math.PI * 18;
function fmtLeft(sec) {
  if (!isFinite(sec) || sec < 1) return '';
  if (sec < 60) return `剩約 ${Math.ceil(sec)} 秒`;
  const m = Math.floor(sec / 60), s = Math.round(sec % 60);
  return m < 60 ? `剩約 ${m} 分${s ? ' ' + s + ' 秒' : ''}` : `剩約 ${Math.floor(m / 60)} 小時 ${m % 60} 分`;
}
/**
 * progressDock('下載錄音：xxx', 總位元組) → d.set(已傳, 總數)、d.text('…')、d.done()、d.fail('…')
 * 總數不知道時圓圈會一直轉，並顯示已傳多少。很快就完成（例如有快取）就不出現，免得一閃而過。
 */
export function progressDock(label, total = 0, { delay = 350, verb = '已下載' } = {}) {
  const ring = h('div.pd-ring', { html: `<svg viewBox="0 0 44 44" aria-hidden="true"><circle class="trk" cx="22" cy="22" r="18"/><circle class="arc" cx="22" cy="22" r="18" stroke-dasharray="${RING_C}" stroke-dashoffset="${RING_C}"/></svg><span class="pct"></span>` });
  const arc = ring.querySelector('.arc'), pct = ring.querySelector('.pct');
  const sub = h('div.pd-sub', null, '準備中…'), fill = h('i');
  const item = h('div.pd-item.indet', null, ring, h('div.pd-txt', null, h('div.pd-name', null, label), sub, h('div.pd-bar', null, fill)));
  let shown = false, ended = false, t0 = Date.now(), lastPaint = 0;
  const show = () => {
    if (shown || ended) return; shown = true;
    if (!dockEl || !dockEl.isConnected) { dockEl = h('div.pdock', { role: 'status', 'aria-live': 'polite' }); document.body.append(dockEl); }
    dockEl.append(item);
  };
  const timer = setTimeout(show, delay);
  const close = ms => { ended = true; clearTimeout(timer); setTimeout(() => item.remove(), ms); };
  const paint = (loaded, tot) => {
    if (tot > 0 && loaded <= tot) {
      const v = loaded / tot;
      item.classList.remove('indet');
      arc.style.strokeDashoffset = String(RING_C * (1 - v));
      pct.textContent = Math.floor(v * 100) + '%';
      fill.style.width = (v * 100).toFixed(1) + '%';
      const sec = (Date.now() - t0) / 1000, speed = loaded / Math.max(sec, .001);
      sub.textContent = `${fmtBytes(loaded)} / ${fmtBytes(tot)}` + (sec > 2 && loaded > 0 ? '　' + fmtLeft((tot - loaded) / speed) : '');
    } else {
      item.classList.add('indet'); pct.textContent = '';
      sub.textContent = loaded ? `${verb} ${fmtBytes(loaded)}` : '連線中…';
    }
  };
  return {
    set(loaded, tot = total) {
      const now = Date.now();
      if (now - lastPaint < 120 && loaded < tot) return; // 不必每一小塊都重畫
      lastPaint = now; paint(loaded, tot);
    },
    text(t) { sub.textContent = t; },
    restart() { t0 = Date.now(); },
    done(t = '完成') { if (!shown) { close(0); return; } paint(1, 1); sub.textContent = t; item.classList.add('ok'); close(1600); },
    fail(t = '失敗') { show(); item.classList.remove('indet'); item.classList.add('fail'); pct.textContent = '!'; sub.textContent = t; close(6000); },
  };
}
/** 讀取回應內容並回報進度；伺服器沒給大小時用 sizeHint（例如檔案清單上記的大小） */
export async function readBlob(r, onProgress, sizeHint = 0) {
  const type = r.headers.get('content-type') || '';
  const enc = r.headers.get('content-encoding');
  // 有壓縮時 content-length 是壓縮後的大小，對不上解開後的位元組，改用 sizeHint
  const total = sizeHint || (!enc && +r.headers.get('content-length')) || 0;
  if (!r.body || !r.body.getReader) { const b = await r.blob(); onProgress && onProgress(b.size, b.size); return b; }
  const reader = r.body.getReader(); const chunks = []; let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); got += value.length;
    onProgress && onProgress(got, total);
  }
  return new Blob(chunks, { type });
}
/** 下載並顯示進度圈：getResponse() 回傳 fetch 的 Response */
export async function fetchBlobWithProgress(label, getResponse, sizeHint = 0) {
  const d = progressDock(label, sizeHint);
  try {
    const b = await readBlob(await getResponse(), (l, t) => d.set(l, t), sizeHint);
    d.done('下載完成'); return b;
  } catch (e) { d.fail('下載失敗：' + (e.message || e)); throw e; }
}

/* 長時間工作：螢幕常亮＋離開前提醒 */
let lock = null, busy = 0;
const beforeUnload = e => { e.preventDefault(); e.returnValue = ''; };
export async function busyStart() {
  busy++;
  if (busy === 1) addEventListener('beforeunload', beforeUnload);
  try { if ('wakeLock' in navigator && !lock) lock = await navigator.wakeLock.request('screen'); } catch {}
}
export const isBusy = () => busy > 0;
export function busyEnd() {
  busy = Math.max(0, busy - 1);
  if (!busy) { removeEventListener('beforeunload', beforeUnload); if (lock) { lock.release().catch(() => {}); lock = null; } }
}
document.addEventListener('visibilitychange', async () => {
  if (busy && document.visibilityState === 'visible' && !lock) { try { lock = await navigator.wakeLock.request('screen'); } catch {} }
});

export function fmtBytes(n) {
  if (n < 1024) return n + ' B';
  if (n < 1048576) return (n / 1024).toFixed(0) + ' KB';
  if (n < 1073741824) return (n / 1048576).toFixed(1) + ' MB';
  return (n / 1073741824).toFixed(2) + ' GB';
}
export function fileToBase64(file) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(file); });
}

/** 今天（本機時區）YYYY-MM-DD；toISOString 是國際標準時間，台灣半夜會變成前一天 */
export const todayLocal = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
