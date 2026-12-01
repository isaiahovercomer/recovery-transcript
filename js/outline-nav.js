// 公開閱讀頁：從綱目大點／中點做右側懸浮導覽，並支援磁性滑動選擇
export const NAV_MAX_ALL = 18;
export const NAV_MAX_MAJORS = 12;

const titleOf = b => (b && b.runs || []).map(r => r.t || '').join('').replace(/\s+/g, ' ').trim();

/** 標題摘要（中英都按字元數，避免把短標籤切得太碎） */
export function summarizeTitle(text, max = 22) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  const chars = [...s];
  if (chars.length <= max) return s;
  return chars.slice(0, max).join('').replace(/[，、。；：,.!?；\s]+$/u, '') + '…';
}

/** 從 blocks 取出大點（level 1：壹／I.）與中點（level 2：一／A.） */
export function collectPoints(blocks) {
  const out = [];
  (blocks || []).forEach((b, i) => {
    if (!b || b.k !== 'point') return;
    const level = b.level | 0;
    if (level !== 1 && level !== 2) return;
    const label = String(b.label || '').trim();
    const title = titleOf(b);
    out.push({
      index: i,
      level,
      kind: level === 1 ? 'major' : 'minor',
      label,
      title,
      summary: summarizeTitle(title),
    });
  });
  return out;
}

/** 從已渲染的 .d-pt.l1／.d-pt.l2 取出導覽點（沒有 blocks 時的後備） */
export function collectPointsFromEl(root) {
  if (!root || !root.querySelectorAll) return [];
  return [...root.querySelectorAll('.d-pt.l1, .d-pt.l2')].map(el => {
    const level = el.classList.contains('l1') ? 1 : 2;
    const lab = el.querySelector('.lab');
    const label = (lab ? lab.textContent : '').trim();
    const title = (lab ? el.textContent.slice(el.textContent.indexOf(lab.textContent) + lab.textContent.length) : el.textContent).replace(/\s+/g, ' ').trim();
    const index = el.hasAttribute('data-i') ? +el.getAttribute('data-i') : -1;
    return { index, level, kind: level === 1 ? 'major' : 'minor', label, title, summary: summarizeTitle(title), el };
  }).filter(p => p.index >= 0 || p.label || p.title);
}

function keyOf(p) { return p == null ? null : p.index; }

export function owningMajor(points, current) {
  if (!current || !points || !points.length) return null;
  if (current.kind === 'major') return current;
  const at = points.findIndex(p => p.index === current.index);
  for (let i = (at < 0 ? points.length : at) - 1; i >= 0; i--) {
    if (points[i].kind === 'major') return points[i];
  }
  return null;
}

export function minorsOf(points, major) {
  if (!major || !points) return [];
  const i = points.findIndex(p => p.index === major.index);
  if (i < 0) return [];
  const kids = [];
  for (let j = i + 1; j < points.length; j++) {
    if (points[j].kind === 'major') break;
    if (points[j].kind === 'minor') kids.push(points[j]);
  }
  return kids;
}

export function resolveCurrent(points, currentIndex) {
  if (!points || !points.length) return null;
  if (currentIndex == null || currentIndex !== currentIndex) return points[0];
  let cur = points[0];
  for (const p of points) {
    if (p.index <= currentIndex) cur = p;
    else break;
  }
  return cur;
}

/** 在列表裏取一段以目前項目為中心、最多 max 筆的視窗 */
export function windowAround(items, currentIndex, max) {
  if (!items || !items.length) return [];
  if (items.length <= max) return items.slice();
  let i = items.findIndex(p => p.index === currentIndex);
  if (i < 0) i = 0;
  let start = Math.max(0, i - Math.floor((max - 1) / 2));
  let end = start + max;
  if (end > items.length) { end = items.length; start = Math.max(0, end - max); }
  return items.slice(start, end);
}

/**
 * 依大點／中點數量決定軌道上要列出哪些段落。
 * currentIndex：目前閱讀（或滑動吸附）到的那一點的 block 編號。
 */
export function pickNavItems(points, opts = {}) {
  const maxAll = opts.maxAll ?? NAV_MAX_ALL;
  const maxMajors = opts.maxMajors ?? NAV_MAX_MAJORS;
  const list = points || [];
  if (list.length < 2) return [];
  const majors = list.filter(p => p.kind === 'major');
  const current = resolveCurrent(list, opts.currentIndex);

  if (list.length <= maxAll) return list.slice();
  if (!majors.length) return windowAround(list, current && current.index, maxAll);
  if (majors.length > maxMajors) return majors.slice();

  const major = owningMajor(list, current) || majors[0];
  const kids = minorsOf(list, major);
  const budget = Math.max(3, maxAll - majors.length);
  const shownKids = windowAround(kids, current && current.index, budget);
  const out = [];
  for (const m of majors) {
    out.push(m);
    if (m.index === major.index) out.push(...shownKids);
  }
  return out;
}

function vibrate(ms) {
  try { if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(ms); } catch {}
}

function pointEl(article, p) {
  if (p && p.el && p.el.isConnected) return p.el;
  if (!article || p == null || p.index == null) return null;
  return article.querySelector(`.d-pt[data-i="${p.index}"]`);
}

function scrollToPoint(article, p, behavior) {
  const el = pointEl(article, p);
  if (!el) return;
  el.scrollIntoView({ behavior: behavior || 'smooth', block: 'start' });
}

function currentFromScroll(article, points) {
  const els = points.map(p => [p, pointEl(article, p)]).filter(([, el]) => el);
  if (!els.length) return points[0];
  const line = Math.min(160, Math.max(72, window.innerHeight * 0.28));
  let cur = els[0][0];
  for (const [p, el] of els) {
    if (el.getBoundingClientRect().top <= line + 10) cur = p;
    else break;
  }
  const last = els[els.length - 1];
  if (last && last[1].getBoundingClientRect().top < window.innerHeight * 0.5 &&
      (window.innerHeight + window.scrollY) >= (document.documentElement.scrollHeight - 8)) {
    cur = last[0];
  }
  return cur;
}

/**
 * 在公開閱讀頁掛上右側懸浮導覽。少於 2 個導覽點時不顯示。
 * 回傳拆除函式。
 */
export function mountOutlineNav(article, { blocks, root } = {}) {
  const points = (blocks && collectPoints(blocks).length ? collectPoints(blocks) : collectPointsFromEl(article));
  if (points.length < 2 || !article) return () => {};

  for (const p of points) {
    const el = pointEl(article, p);
    if (!el) continue;
    p.el = el;
    if (!el.id) el.id = 'onav-' + p.index;
  }

  const el = (name, cls, attrs) => {
    const n = document.createElement(name);
    if (cls) n.className = cls;
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'text') n.textContent = v;
      else n.setAttribute(k, v === true ? '' : String(v));
    }
    return n;
  };
  const tip = el('div', 'onav-tip', { role: 'status', 'aria-live': 'polite' });
  tip.hidden = true;
  const track = el('div', 'onav-track');
  const nav = el('nav', 'outline-nav', { 'aria-label': '綱目導覽' });
  nav.append(track, tip);
  const host = root || article.parentNode || document.body;
  const fab = el('button', 'onav-fab', { type: 'button', 'aria-label': '目錄', 'aria-expanded': 'false', text: '目錄' });
  const backdrop = el('button', 'onav-backdrop', { type: 'button', 'aria-label': '關閉目錄' });
  backdrop.hidden = true;
  const drawer = el('div', 'onav-drawer', { role: 'dialog', 'aria-label': '綱目目錄' });
  drawer.hidden = true;
  const drawerHead = el('div', 'onav-drawer-head');
  const drawerClose = el('button', 'onav-drawer-close', { type: 'button', 'aria-label': '關閉目錄', text: '關閉' });
  drawerHead.append(el('b', '', { text: '目錄' }), drawerClose);
  const drawerList = el('div', 'onav-drawer-list', { role: 'list' });
  drawer.append(drawerHead, drawerList);
  host.append(nav, fab, backdrop, drawer);
  document.body.classList.add('has-onav');

  function setDrawer(open) {
    const was = !drawer.hidden;
    fab.setAttribute('aria-expanded', open ? 'true' : 'false');
    drawer.hidden = !open;
    backdrop.hidden = !open;
    document.body.classList.toggle('onav-drawer-open', open);
    // 0.36.1：打開時焦點移進目錄、Esc 關閉、關閉後回到「目錄」按鈕
    if (open && !was) setTimeout(() => { const f = drawerList.querySelector('button, a') || drawerClose; try { f.focus({ preventScroll: true }); } catch {} }, 0);
    if (!open && was) try { fab.focus({ preventScroll: true }); } catch {}
  }
  drawer.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); setDrawer(false); return; }
    if (e.key !== 'Tab') return;
    const f = [...drawer.querySelectorAll('button, a[href]')].filter(x => !x.disabled && x.offsetParent);
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  });
  fab.addEventListener('click', () => setDrawer(true));
  drawerClose.addEventListener('click', () => setDrawer(false));
  backdrop.addEventListener('click', () => setDrawer(false));

  let currentIndex = (resolveCurrent(points, points[0].index) || points[0]).index;
  let visible = pickNavItems(points, { currentIndex });
  let scrubbing = false, pending = false, lastSnap = -1, startY = 0;

  function tipText(p) {
    const lab = p.label || (p.kind === 'major' ? '大點' : '中點');
    const body = p.title || p.summary || '';
    return body ? `${lab}　${body}` : lab;
  }
  function placeTip(p) {
    const btn = track.querySelector(`.onav-item[data-index="${p.index}"]`);
    if (!btn) { tip.hidden = true; return; }
    tip.hidden = false;
    tip.textContent = tipText(p);
    const nr = nav.getBoundingClientRect();
    const br = btn.getBoundingClientRect();
    let top = br.top + br.height / 2 - nr.top - tip.offsetHeight / 2;
    top = Math.max(4, Math.min(nr.height - tip.offsetHeight - 4, top));
    tip.style.top = top + 'px';
  }
  function paint(snapIndex) {
    visible = pickNavItems(points, { currentIndex });
    track.replaceChildren(...visible.map(p => {
      const on = p.index === currentIndex;
      const snap = snapIndex === p.index;
      const cls = 'onav-item ' + (p.kind === 'major' ? 'onav-major' : 'onav-minor') + (on ? ' on' : '') + (snap ? ' snap' : '');
      const btn = el('button', cls, {
        type: 'button',
        'data-index': String(p.index),
        title: tipText(p),
        'aria-label': tipText(p),
      });
      if (on) btn.setAttribute('aria-current', 'location');
      const lab = el('span', 'onav-lab', { text: p.label || '•' });
      btn.append(lab);
      return btn;
    }));
    drawerList.replaceChildren(...points.map(p => {
      const on = p.index === currentIndex;
      const btn = el('button', 'onav-drawer-item ' + (p.kind === 'major' ? 'onav-major' : 'onav-minor') + (on ? ' on' : ''), {
        type: 'button',
        'data-index': String(p.index),
      });
      if (on) btn.setAttribute('aria-current', 'location');
      btn.append(el('span', 'onav-lab', { text: p.label || '•' }), el('span', 'onav-drawer-title', { text: p.title || p.summary || '' }));
      btn.addEventListener('click', () => { go(p, 'smooth'); setDrawer(false); });
      return btn;
    }));
  }
  paint();

  function go(p, behavior) {
    if (!p) return;
    currentIndex = p.index;
    paint(scrubbing ? p.index : undefined);
    if (scrubbing) placeTip(p);
    scrollToPoint(article, p, behavior);
  }
  function nearest(clientY) {
    const items = [...track.querySelectorAll('.onav-item')];
    if (!items.length) return null;
    let best = null, dist = Infinity;
    for (const el of items) {
      const r = el.getBoundingClientRect();
      const d = Math.abs(r.top + r.height / 2 - clientY);
      if (d < dist) { dist = d; best = el; }
    }
    const idx = best ? +best.dataset.index : NaN;
    return points.find(p => p.index === idx) || null;
  }
  function onScrub(e) {
    const p = nearest(e.clientY);
    if (!p) return;
    if (p.index !== lastSnap) {
      lastSnap = p.index;
      vibrate(8);
      go(p, 'auto');
    } else if (scrubbing) placeTip(p);
  }

  track.addEventListener('pointerdown', e => {
    if (e.button != null && e.button !== 0) return;
    pending = true;
    scrubbing = false;
    startY = e.clientY;
    lastSnap = -1;
    try { track.setPointerCapture(e.pointerId); } catch {}
  });
  track.addEventListener('pointermove', e => {
    if (!pending && !scrubbing) return;
    if (pending && Math.abs(e.clientY - startY) > 6) {
      pending = false;
      scrubbing = true;
      nav.classList.add('scrubbing');
      tip.hidden = false;
    }
    if (scrubbing) {
      if (e.cancelable) e.preventDefault();
      onScrub(e);
    }
  });
  const endPtr = e => {
    if (pending) {
      pending = false;
      const btn = e.target && e.target.closest && e.target.closest('.onav-item');
      const hit = (btn && points.find(x => x.index === +btn.dataset.index)) || nearest(e.clientY);
      if (hit) go(hit, 'smooth');
    }
    if (scrubbing) {
      scrubbing = false;
      nav.classList.add('settling');
      nav.classList.remove('scrubbing');
      tip.hidden = true;
      paint();
    }
    pending = false;
  };
  track.addEventListener('pointerup', endPtr);
  track.addEventListener('pointercancel', endPtr);
  track.addEventListener('click', e => {
    e.preventDefault();
    // 0.36.1：鍵盤（Enter／空白鍵）按綱目點也能跳過去；滑鼠與觸控照舊由 pointer 事件處理
    if (e.detail !== 0) return;
    const btn = e.target && e.target.closest && e.target.closest('.onav-item');
    const hit = btn && points.find(x => x.index === +btn.dataset.index);
    if (hit) go(hit, 'smooth');
  });

  let ticking = false;
  const onScroll = () => {
    if (!nav.isConnected) { teardown(); return; }
    if (scrubbing || pending) return;
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      const cur = currentFromScroll(article, points);
      if (!cur || cur.index === currentIndex) return;
      currentIndex = cur.index;
      paint();
    });
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });

  const ac = new AbortController();
  const parent = nav.parentNode;
  const mo = new MutationObserver(() => { if (!nav.isConnected) teardown(); });
  if (parent) mo.observe(parent, { childList: true });

  function teardown() {
    if (teardown.done) return;
    teardown.done = true;
    mo.disconnect();
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onScroll);
    setDrawer(false);
    nav.remove();
    fab.remove();
    backdrop.remove();
    drawer.remove();
    document.body.classList.remove('has-onav');
    ac.abort();
  }
  ac.signal.addEventListener('abort', teardown);
  return teardown;
}
