// 小工具：建立元素、提示、對話框、進度、按鈕執行中、動向說明、螢幕常亮
import { stagedEta, formatPct } from './eta-progress.js';
import { friendlyWithReason, friendlyErrorMessage, isNetworkError } from './friendly-error.js';
import { isBrowserOnline, errorSetsOfflineBanner } from './net-resume.js';
export { isBrowserOnline, errorSetsOfflineBanner };

// append／replaceChildren／prepend／before／after 遇到 null／false 時略過，不要在畫面上印出「null」
const _okKid = x => x != null && x !== false;
const _patchInsert = (proto, name) => {
  if (!proto || typeof proto[name] !== 'function') return;
  const orig = proto[name];
  proto[name] = function (...xs) { return orig.apply(this, xs.filter(_okKid)); };
};
for (const P of [typeof Element !== 'undefined' ? Element.prototype : null,
  typeof DocumentFragment !== 'undefined' ? DocumentFragment.prototype : null].filter(Boolean)) {
  for (const name of ['append', 'prepend', 'replaceChildren']) _patchInsert(P, name);
}
if (typeof Element !== 'undefined') {
  for (const name of ['before', 'after', 'replaceWith']) _patchInsert(Element.prototype, name);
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

let toastT, bannerHideT;
/** 頂部小提示：離線或恢復連線時用，不擋步驟內容。state: 'offline' | 'syncing' | '' */
export function setNetBanner(state, { count } = {}) {
  if (typeof document === 'undefined') return;
  let el = document.getElementById('net-banner');
  if (!el) {
    el = document.createElement('div');
    el.id = 'net-banner';
    el.className = 'net-banner';
    el.setAttribute('role', 'status');
    const top = document.querySelector('header.top');
    if (top && top.parentNode) top.after(el);
    else document.body.insertBefore(el, document.body.firstChild);
  }
  if (!state) {
    el.hidden = true;
    el.textContent = '';
    el.className = 'net-banner';
    return;
  }
  el.hidden = false;
  if (state === 'syncing') {
    el.className = 'net-banner syncing';
    const n = Number(count) || 0;
    el.textContent = n > 0 ? `已恢復連線，正在同步 ${n} 項` : '已恢復連線';
    clearTimeout(bannerHideT);
    bannerHideT = setTimeout(() => {
      if (typeof navigator === 'undefined' || navigator.onLine !== false) setNetBanner('');
    }, 2800);
  } else {
    el.className = 'net-banner';
    el.textContent = '離線中，變更會先存在這台裝置';
  }
}

/** 已恢復連線時清掉過期的離線橫幅（同步中的提示留給 setNetBanner('syncing') 處理）。 */
export function clearStaleOfflineBanner() {
  if (typeof document === 'undefined') return;
  if (!isBrowserOnline()) return;
  const el = document.getElementById('net-banner');
  if (el && !el.hidden && !el.classList.contains('syncing') && /離線/.test(el.textContent || '')) setNetBanner('');
}

export function toast(msg, kind = '') {
  if (kind === 'err' && isNetworkError(msg) && errorSetsOfflineBanner(msg)) { setNetBanner('offline'); return; }
  let t = document.getElementById('toast');
  if (!t) { t = h('div', { role: 'status', 'aria-live': 'polite' }); t.id = 'toast'; document.body.appendChild(t); }
  const text = kind === 'err' ? ((typeof msg === 'string' && /[\u3400-\u9fff]/.test(msg) && msg.length <= 300) ? msg : friendlyWithReason(msg)) : msg; // 已是中文說明的長訊息照原樣顯示，不再被換成「請再試一次」
  t.className = 'toast show ' + kind; t.textContent = text;
  clearTimeout(toastT); toastT = setTimeout(() => t.className = 'toast', kind === 'err' ? 6000 : 2800);
}

/* ================= 即時回饋：按鈕按下立刻看得到、說清楚現在在做什麼 =================
 * spinner()        純 CSS 小轉圈
 * withBusy(btn, '正在校正…', async ctl => {…}, opts)   按鈕立刻變成「轉圈＋動詞」並鎖住，成功失敗都一定恢復
 * busyOn / busyLabel / busyOff                          不包函式時手動切換（例如長流程中途換字）
 * liveStatus(container|null, '正在…', {hint})          動向說明列：轉圈＋文字＋「已等 8 秒」；container 給 null 就浮在畫面下方
 * loadingEl('載入中…')                                  載入中的一行（含轉圈）
 * progress()（下面）                                    進度列：自帶轉圈、經過時間、久沒更新時顯示「仍在進行」
 */
export const spinner = (cls = '') => h('i.spin' + (cls ? '.' + cls : ''), { 'aria-hidden': 'true' });
const sleepMs = ms => new Promise(r => setTimeout(r, ms));
/** 經過時間：8 秒、2 分 05 秒、1 小時 3 分 */
export function fmtElapsed(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  if (sec < 60) return sec + ' 秒';
  const m = Math.floor(sec / 60), s = sec % 60;
  if (m < 60) return `${m} 分${s ? ' ' + String(s).padStart(2, '0') + ' 秒' : ''}`;
  return `${Math.floor(m / 60)} 小時 ${m % 60} 分`;
}
const errMsg = e => (e && e.message) || (typeof e === 'string' ? e : '原因不明');
export const loadingEl = (text = '載入中…') => h('p.hint.loading', { role: 'status' }, spinner('sm'), h('span', null, text));

const SAVED = new WeakMap(); // 按鈕 → 原本的內容與 disabled（還原用）
/** 按鈕改成「轉圈＋文字」並鎖住（已經是執行中就只換字） */
export function busyOn(btn, label) {
  if (!btn) return;
  if (SAVED.has(btn)) { busyLabel(btn, label); return; }
  SAVED.set(btn, { kids: [...btn.childNodes], disabled: btn.disabled });
  btn.replaceChildren(spinner(), h('span.busy-label', null, label));
  btn.classList.add('busy'); btn.disabled = true; btn.setAttribute('aria-busy', 'true');
}
/** 執行中的按鈕換一句說明（沒在執行中就等於 busyOn） */
export function busyLabel(btn, label) {
  if (!btn) return;
  const el = SAVED.has(btn) && btn.querySelector(':scope > .busy-label');
  if (el) el.textContent = label;
  else if (SAVED.has(btn)) btn.replaceChildren(spinner(), h('span.busy-label', null, label));   // 內容被別處改掉時就地重建，不再互相遞迴
  else busyOn(btn, label);
}
/** 還原按鈕（沒在執行中就什麼都不做） */
export function busyOff(btn) {
  const s = btn && SAVED.get(btn); if (!s) return;
  SAVED.delete(btn);
  btn.replaceChildren(...s.kids);
  btn.classList.remove('busy'); btn.disabled = s.disabled; btn.removeAttribute('aria-busy');
}
export const isBtnBusy = btn => !!btn && SAVED.has(btn);
/** 鎖住一個區塊裏的其他按鈕（不含停止鈕），回傳解鎖函式 */
function lockAll(box, except) {
  const list = [...box.querySelectorAll('button:not(.prog-x)')].filter(b => b !== except && !b.disabled);
  list.forEach(b => { b.disabled = true; });
  return () => list.forEach(b => { b.disabled = false; });
}
/**
 * 包住一個會等的動作：按下去立刻「轉圈＋動詞」並鎖住防連點；做完（成功或失敗）一定還原。
 *   fn(ctl)：ctl.label(t) 換字、ctl.release() 先還原（例如接下來要等使用者操作）、ctl.hold(t) 再變回執行中
 *   opts.ok：成功後的 toast（字串或 r => 字串）；opts.err：失敗 toast 的開頭（例如「Word 匯出失敗：」）
 *   opts.rethrow：失敗時丟出去（不 toast，由呼叫者處理）；opts.lock：同時鎖住這個區塊裏的其他按鈕
 *   opts.minMs：太快做完也至少讓人看到這麼久（預設 0.45 秒），不然像沒按到
 * 失敗回傳 undefined；已經在執行中再按會直接略過。
 */
export async function withBusy(btn, label, fn, { ok = null, err = '', rethrow = false, lock = null, minMs = 450 } = {}) {
  if (btn && SAVED.has(btn)) return undefined;
  const t0 = Date.now();
  busyOn(btn, label);
  const unlock = lock ? lockAll(lock, btn) : null;
  const ctl = { label: t => busyLabel(btn, t), release: () => busyOff(btn), hold: t => busyOn(btn, t) };
  try {
    const r = await fn(ctl);
    if (ok) toast(typeof ok === 'function' ? ok(r) : ok);
    return r;
  } catch (e) {
    if (rethrow) throw e;
    console.error(e);
    toast(friendlyErrorMessage(e), 'err');
    return undefined;
  } finally {
    const rest = minMs - (Date.now() - t0);
    if (rest > 0 && btn && SAVED.has(btn)) await sleepMs(rest);
    busyOff(btn);
    if (unlock) unlock();
  }
}

/**
 * 動向說明列：s = liveStatus(box, '正在用 Claude 查《書名》原文…', { hint: '通常 20～60 秒' })
 * s.set('新的一句', 新的小字?)、s.done('完成')、s.fail('失敗原因')、s.remove()。
 * 超過 3 秒會顯示「已等 N 秒」。container 給 null 就浮在畫面下方（沒有固定位置的操作用）。
 * opts.delay：很快就做完的就不出現（毫秒）。計時器在 done／fail／remove 都會清掉。
 */
export function liveStatus(container, text = '', { hint = '', delay = 0 } = {}) {
  const txt = h('span.ls-txt', null, text), el = h('span.ls-el'), sub = h('div.ls-hint', null, hint);
  const spin = spinner('sm');
  const box = h('div.livestat' + (container ? '' : '.livefloat'), { role: 'status', 'aria-live': 'polite' }, h('div.ls-row', null, spin, txt, el), sub);
  sub.hidden = !hint; box.hidden = delay > 0;
  (container || document.body).appendChild(box);
  const t0 = Date.now(); let timer = null, gone = 0, showT = null, ended = false;
  if (delay > 0) showT = setTimeout(() => { box.hidden = false; }, delay);
  const paint = () => { const s = (Date.now() - t0) / 1000; el.textContent = s >= 3 ? `已等 ${fmtElapsed(s)}` : ''; };
  const stop = () => { clearInterval(timer); timer = null; clearTimeout(showT); };
  timer = setInterval(() => { if (!box.isConnected) { if (++gone > 60) stop(); return; } gone = 0; paint(); }, 1000);
  const end = (cls, t, keep) => {
    if (ended) return; ended = true; stop(); clearTimeout(showT);
    box.hidden = false; box.classList.add(cls); txt.textContent = t; sub.hidden = true;
    const s = (Date.now() - t0) / 1000; el.textContent = cls === 'ok' && s >= 5 ? `用了 ${fmtElapsed(s)}` : '';
    if (keep > 0) setTimeout(() => box.remove(), keep);
  };
  return {
    el: box,
    set(t, h2) { if (ended) return; if (t != null) txt.textContent = t; if (h2 !== undefined) { sub.textContent = h2; sub.hidden = !h2; } },
    done(t = '完成') { end('ok', t, container ? 2500 : 2500); },
    fail(t = '失敗') { end('fail', friendlyErrorMessage(t), container ? 0 : 8000); },
    remove() { ended = true; stop(); box.remove(); },
  };
}

/** 文字框隨內容長高，不在框內出現卷軸（由外層容器捲動）。 */
export function autosizeTextarea(ta) {
  if (!ta) return;
  const grow = () => {
    if (!ta.isConnected) return;
    ta.style.height = 'auto';
    ta.style.height = ta.scrollHeight + 'px';
  };
  ta.addEventListener('input', grow);
  const start = () => { if (!ta.isConnected) return false; grow(); return true; };
  if (start()) requestAnimationFrame(grow);
  else if (typeof MutationObserver !== 'undefined') {
    const mo = new MutationObserver(() => { if (start()) mo.disconnect(); });
    mo.observe(document.documentElement, { childList: true, subtree: true });
  }
}

let MODAL_SEQ = 0;
// 0.50.0：body 是字串時一律當純文字（換行照原樣）；只有 opts.html 為 true 才當 HTML（逐字稿裏的發言者標籤等使用者文字不會被當成程式執行）
// opts.cls：加在外框與視窗上的 class（例如 'alert' 會比一般視窗更前面、上緣有醒目色條）
export function modal(title, body, buttons = [['關閉', null]], opts = {}) {
  return new Promise(res => {
    // 0.34.1：視窗有名字（讀螢幕軟體會念標題）、Tab 不會跑到背後的頁面、關掉後游標回到原本按的按鈕
    const opener = typeof document !== 'undefined' ? document.activeElement : null;
    const hid = 'mdl-' + (++MODAL_SEQ);
    const back = h('div.modal-back' + (opts.cls ? '.' + opts.cls : ''));
    const box = h('div.modal' + (opts.cls ? '.' + opts.cls : ''), { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': hid },
      h('h3', { id: hid }, title), typeof body === 'string' ? (opts.html ? h('div.modal-body', { html: body }) : h('div.modal-body.plain', null, body)) : h('div.modal-body', null, body),
      h('div.modal-btns', null, buttons.map(([label, val, cls]) => h('button.btn' + (cls ? '.' + cls : ''), { type: 'button', onclick: () => close(val) }, label))));
    // 0.30.36：按 Esc 關閉（等同按背景或「取消」）；疊了好幾層時只關最上面那層
    const onKey = e => {
      const all = document.querySelectorAll('.modal-back');
      if (all[all.length - 1] !== back) return;
      if (e.key === 'Tab') {
        const items = [...box.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')].filter(x => !x.disabled && !x.hidden && x.offsetParent !== null);
        if (!items.length) return;
        const first = items[0], last = items[items.length - 1];
        if (!box.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
        else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        return;
      }
      if (e.key !== 'Escape' || e.isComposing) return;
      e.preventDefault(); close(null);
    };
    function close(val) {
      document.removeEventListener('keydown', onKey); back.remove(); res(val);
      try { if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus({ preventScroll: true }); } catch {}
    }
    back.appendChild(box); back.addEventListener('click', e => { if (e.target === back) close(null); });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(back);
    const f = box.querySelector('input,textarea,select'); (f || box.querySelector('.btn')).focus();
  });
}
export const confirmBox = (title, msg, ok = '確定', { danger = false } = {}) => modal(title, msg, [['取消', false], [ok, true, danger ? 'danger' : 'primary']]);
export async function promptBox(title, label, value = '') {
  const inp = h('input.inp', { value, type: 'text' });
  const r = await modal(title, h('label.fld', null, h('span', null, label), inp), [['取消', null], ['確定', 'ok', 'primary']]);
  return r === 'ok' ? inp.value.trim() : null;
}

/**
 * 進度列：p.set(0~1, '文字')；給 onCancel 時右邊有「✕」可以停止。
 * 自帶轉圈與「已 N 秒」；超過 20 秒沒有新進度會多顯示「仍在進行」，讓人知道沒有卡住。
 */
export function progress(container, { onCancel = null, text = '準備中…' } = {}) {
  const fillEl = h('div.prog-fill'), txt = h('div.prog-txt', null, text), pctEl = h('span.prog-pct'), elT = h('span.prog-el'), spin = spinner('sm');
  const x = onCancel ? h('button.prog-x', { type: 'button', title: '停止', 'aria-label': '停止', onclick: () => { x.disabled = true; txt.textContent = '正在停止…'; onCancel(); } }, '✕') : null;
  const bar = h('div.prog' + (onCancel ? '.has-x' : ''), null, fillEl, spin, txt, pctEl, elT, x);
  const acts = h('div.prog-acts', { hidden: true });
  const wrap = h('div.prog-wrap', null, bar, acts);
  container.appendChild(wrap);
  const t0 = Date.now(); let last = t0, timer = null, gone = 0, etaTimer = null, ended = false;
  const paint = () => {
    const s = (Date.now() - t0) / 1000, idle = (Date.now() - last) / 1000;
    elT.textContent = s >= 1 ? `已 ${fmtElapsed(s)}` + (!etaTimer ? (idle >= 30 ? `・已 ${Math.floor(idle)} 秒沒有新進度，可按 ✕ 停止後再試` : idle >= 20 ? '・仍在進行' : '') : '') : '';
  };
  const stop = () => { clearInterval(timer); timer = null; };
  const start = () => { if (!timer && !ended) timer = setInterval(() => { if (!wrap.isConnected) { if (++gone > 30) { stop(); stopEta(); } return; } gone = 0; paint(); }, 500); };
  start();
  const noX = () => { if (x) x.remove(); bar.classList.remove('has-x'); };
  const hideResume = () => { acts.replaceChildren(); acts.hidden = true; };
  const showPct = v => {
    const s = formatPct(v);
    pctEl.textContent = s;
    pctEl.hidden = !s;
  };
  const apply = (v, t) => {
    if (ended) return; // 完成或失敗後，遲到的進度回報不能再讓計時重新跳動
    last = Date.now(); start();
    if (v != null) { fillEl.style.width = Math.round(Math.max(0, Math.min(1, v)) * 100) + '%'; showPct(v); }
    if (t != null) txt.textContent = t;
  };
  const stopEta = () => { if (etaTimer) { clearInterval(etaTimer); etaTimer = null; } };
  const startEta = (opts = {}) => {
    stopEta();
    const tStart = Date.now();
    const tick = () => {
      if (!wrap.isConnected) { stopEta(); return; }
      const elapsed = (Date.now() - tStart) / 1000;
      const v = stagedEta({ ...opts, elapsed });
      const label = opts.textFn ? opts.textFn() : opts.text;
      apply(v, label != null ? label : undefined);
    };
    tick();
    etaTimer = setInterval(tick, 300);
    return stopEta;
  };
  return {
    el: wrap,
    bar,
    set(v, t) { apply(v, t); },
    startEta, stopEta,
    done(t) { apply(1, t); ended = true; stop(); stopEta(); wrap.classList.add('ok'); bar.classList.add('ok'); hideResume(); noX(); const s = (Date.now() - t0) / 1000; elT.textContent = s >= 1 ? `用了 ${fmtElapsed(s)}` : ''; },
    fail(t) { ended = true; stop(); stopEta(); wrap.classList.add('fail'); bar.classList.add('fail'); txt.textContent = (typeof t === 'string' && /[\u3400-\u9fff]/.test(t) && t.length <= 400) ? t : friendlyWithReason(t); elT.textContent = ''; pctEl.textContent = ''; pctEl.hidden = true; hideResume(); noX(); },
    showResume({ onRetry, onCancel: onAbort } = {}) {
      acts.hidden = false;
      acts.replaceChildren(
        onRetry ? h('button.btn.sm.quiet', { type: 'button', onclick: onRetry }, '立即重試') : null,
        onAbort ? h('button.btn.sm.quiet', { type: 'button', onclick: onAbort }, '取消') : null,
      );
    },
    hideResume,
    remove() { stopEta(); stop(); wrap.remove(); },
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
export function progressDock(label, total = 0, { delay = 350, verb = '已下載', onCancel = null, cancelText = '取消上傳', start = '準備中…' } = {}) {
  const ring = h('div.pd-ring', { html: `<svg viewBox="0 0 44 44" aria-hidden="true"><circle class="trk" cx="22" cy="22" r="18"/><circle class="arc" cx="22" cy="22" r="18" stroke-dasharray="${RING_C}" stroke-dashoffset="${RING_C}"/></svg><span class="pct"></span>` });
  const arc = ring.querySelector('.arc'), pct = ring.querySelector('.pct');
  const sub = h('div.pd-sub', null, start), fill = h('i'), name = h('div.pd-name', null, label);
  // 有「取消」時按鈕放在進度條裏面（0.50.0）：不必捲回第 1 步才找得到
  const cancel = onCancel ? h('button.pd-cancel', { type: 'button', onclick: ev => { ev.preventDefault(); cancel.disabled = true; cancel.textContent = '取消中…'; try { onCancel(); } catch { /* 由呼叫端處理 */ } } }, cancelText) : null;
  const item = h('div.pd-item.indet' + (cancel ? '.has-cancel' : ''), null, ring, h('div.pd-txt', null, name, sub, h('div.pd-bar', null, fill)), cancel);
  let shown = false, ended = false, t0 = Date.now(), lastPaint = 0;
  const show = () => {
    if (shown || ended) return; shown = true;
    if (!dockEl || !dockEl.isConnected) { dockEl = h('div.pdock', { role: 'status', 'aria-live': 'polite' }); document.body.append(dockEl); }
    dockEl.append(item);
  };
  // delay 0：同步畫出來（使用者一按就看得到，不等下一個事件循環）
  const timer = delay > 0 ? setTimeout(show, delay) : (show(), 0);
  const close = ms => { ended = true; clearTimeout(timer); if (cancel) cancel.remove(); setTimeout(() => item.remove(), ms); };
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
    get el() { return item; },
    get ended() { return ended; },
    set(loaded, tot = total) {
      const now = Date.now();
      if (now - lastPaint < 120 && loaded < tot) return; // 不必每一小塊都重畫
      lastPaint = now; paint(loaded, tot);
    },
    /** 還沒有位元組進度時（準備中、排隊中）：轉圈＋文字，百分比顯示 pctText（例如「0%」） */
    pending(t, pctText = '') { item.classList.add('indet'); pct.textContent = pctText; sub.textContent = t; },
    label(t) { name.textContent = t; },
    text(t) { sub.textContent = t; },
    restart() { t0 = Date.now(); },
    done(t = '完成') { if (!shown) { close(0); return; } paint(1, 1); sub.textContent = t; item.classList.add('ok'); close(1600); },
    fail(t = '失敗') { show(); item.classList.remove('indet'); item.classList.add('fail'); pct.textContent = '!'; sub.textContent = t; close(6000); },
    /** 立刻收掉（例如使用者按了取消） */
    close(t = '', ms = 1200) { if (ended) return; if (t) { sub.textContent = t; item.classList.remove('indet'); pct.textContent = ''; } close(t ? ms : 0); },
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

/* 長時間工作：螢幕常亮＋離開前提醒＋畫面最上緣的流動細條（body.is-busy） */
let lock = null, busy = 0;
const beforeUnload = e => { e.preventDefault(); e.returnValue = ''; };
export async function busyStart() {
  busy++;
  if (busy === 1) { addEventListener('beforeunload', beforeUnload); document.body.classList.add('is-busy'); } // 畫面最上緣出現流動細條，看得出「正在做事」
  try { if ('wakeLock' in navigator && !lock) lock = await navigator.wakeLock.request('screen'); } catch {}
}
export const isBusy = () => busy > 0;
export function busyEnd() {
  busy = Math.max(0, busy - 1);
  if (!busy) { removeEventListener('beforeunload', beforeUnload); document.body.classList.remove('is-busy'); if (lock) { lock.release().catch(() => {}); lock = null; } }
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', async () => {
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

/** 文字框旁不搶眼的「清空」鈕：沒有內容時隱藏；內容較長會先確認。setValue 可為 async。 */
export function clearTextBtn({ getValue, setValue, confirmTitle = '清空這段文字？', confirmBody = '清空後需要重新產生或自行貼上，無法復原。', minConfirm = 1 } = {}) {
  const sync = () => {
    const has = !!(getValue && String(getValue() || '').trim());
    btn.hidden = !has;
    btn.disabled = !has;
  };
  const btn = h('button.btn.sm.quiet.clear-field', { type: 'button', title: '清空這段文字', onclick: async ev => {
    const cur = String((getValue && getValue()) || '');
    if (!cur.trim()) { sync(); toast('這裏已經是空的'); return; }
    // 0.39.0：只要有內容就一律確認（以前少於 80 字不問）；按鈕用紅色危險樣式，預設焦點在「取消」
    if ([...cur.trim()].length >= minConfirm && !await confirmBox(confirmTitle, confirmBody, '清空', { danger: true })) return;
    await setValue('');
    sync();
    toast('已清空');
  } }, '清空');
  btn.sync = sync;
  sync();
  return btn;
}

/** 文字框旁不搶眼的「複製／貼上／清空」：與清空並排。貼上優先讀剪貼簿，權限不夠就聚焦文字框請長按貼上。 */
export function textFieldTools({ getValue, setValue, focus, confirmTitle, confirmBody, minConfirm = 1, copyLabel = '複製', copiedLabel = '已複製' } = {}) {
  const copyBtn = h('button.btn.sm.quiet.field-tool', { type: 'button', title: copyLabel === '複製全文' ? '複製整份文字' : '複製這段文字' }, copyLabel);
  const pasteBtn = h('button.btn.sm.quiet.field-tool', { type: 'button', title: '貼上文字' }, '貼上');
  const clearBtn = clearTextBtn({ getValue, setValue, confirmTitle, confirmBody, minConfirm });
  let copiedT = 0;
  copyBtn.addEventListener('click', async () => {
    const cur = String((getValue && getValue()) || '');
    if (!cur.trim()) { toast('這裏還沒有文字可以複製'); return; }
    try {
      await navigator.clipboard.writeText(cur);
      copyBtn.textContent = copiedLabel;
      clearTimeout(copiedT);
      copiedT = setTimeout(() => { if (copyBtn.isConnected) copyBtn.textContent = copyLabel; }, 1600);
    } catch {
      toast('無法自動複製，請長按文字框自行複製', 'err');
      if (focus) try { focus(); } catch {}
    }
  });
  pasteBtn.addEventListener('click', async () => {
    let text = '';
    try { text = await navigator.clipboard.readText(); }
    catch {
      toast('瀏覽器沒有允許讀取剪貼簿，請點一下文字框後長按貼上');
      if (focus) try { focus(); } catch {}
      return;
    }
    if (!String(text || '').trim()) { toast('剪貼簿是空的'); return; }
    await setValue(String(text));
    if (clearBtn.sync) clearBtn.sync();
    toast('已貼上');
  });
  const box = h('span.field-tools', null, copyBtn, pasteBtn, clearBtn);
  box.sync = () => { if (clearBtn.sync) clearBtn.sync(); };
  box.copyBtn = copyBtn;
  box.pasteBtn = pasteBtn;
  box.clearBtn = clearBtn;
  return box;
}

/**
 * 0.49.0：全站共用的下拉選單（匯出「更多」、分享、翻譯「⋯」、聚會「⋯」都用這一個）。
 * nodes 是現成的按鈕：它們自己的 onclick、hidden、文字照舊由原來的程式控制；按下任何一個就收起選單。
 */
export function popMenu(label, nodes, { cls = '', aria = '', title = '' } = {}) {
  const box = h('div.pmore' + cls);
  const btn = h('button.btn.pmore-btn' + (label === '⋯' ? '.pmore-dots' : ''), { type: 'button', 'aria-expanded': 'false', 'aria-haspopup': 'true', 'aria-label': aria || null, title: title || null }, label);
  const menu = h('div.pmore-menu', { hidden: true });
  const close = () => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); document.removeEventListener('click', onDoc); document.removeEventListener('keydown', onKey); };
  const onDoc = ev => { if (!box.isConnected || !box.contains(ev.target)) close(); };
  const onKey = ev => { if (ev.key === 'Escape') { close(); btn.focus(); } };
  btn.addEventListener('click', ev => {
    ev.preventDefault(); ev.stopPropagation();
    if (!menu.hidden) return close();
    document.querySelectorAll('.pmore-menu:not([hidden])').forEach(m => { m.hidden = true; m.previousElementSibling?.setAttribute('aria-expanded', 'false'); });
    menu.hidden = false; btn.setAttribute('aria-expanded', 'true');
    // 靠右放會超出畫面左邊、靠左放會超出右邊：量過再決定
    menu.classList.remove('to-right');
    if (menu.getBoundingClientRect().right > document.documentElement.clientWidth - 8) menu.classList.add('to-right');
    setTimeout(() => { document.addEventListener('click', onDoc); document.addEventListener('keydown', onKey); }, 0);
  });
  menu.addEventListener('click', ev => { if (ev.target.closest('button, a')) close(); });
  menu.append(...nodes);
  box.append(btn, menu);
  box.btn = btn; box.menu = menu;
  return box;
}
