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

export function modal(title, body, buttons = [['關閉', null]]) {
  return new Promise(res => {
    const back = h('div.modal-back');
    const box = h('div.modal', { role: 'dialog', 'aria-modal': 'true' },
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

/** 進度列：p.set(0~1, '文字') */
export function progress(container) {
  const bar = h('div.prog', null, h('div.prog-fill'), h('div.prog-txt'));
  container.appendChild(bar);
  return {
    el: bar,
    set(v, txt) { bar.firstChild.style.width = Math.round(v * 100) + '%'; if (txt != null) bar.lastChild.textContent = txt; },
    done(txt) { this.set(1, txt); bar.classList.add('ok'); },
    fail(txt) { bar.classList.add('fail'); bar.lastChild.textContent = txt; },
    remove() { bar.remove(); },
  };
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
