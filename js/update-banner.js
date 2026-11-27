// 偵測到新版本時顯示不會自動消失的提示列，可一鍵重新整理或暫時關閉。
import { h } from './ui.js';
import { VERSION } from './version.js';
import { shouldShowUpdateBanner } from './update-check.js';

const HIDE_KEY = 'rt-update-hide';

export { shouldShowUpdateBanner };

function hiddenVer() {
  try { return sessionStorage.getItem(HIDE_KEY) || ''; } catch { return ''; }
}
function hideFor(ver) {
  try { sessionStorage.setItem(HIDE_KEY, String(ver || '').replace(/^v/, '')); } catch {}
}

export function showUpdateBanner(remoteVer) {
  const ver = String(remoteVer || '').replace(/^v/, '') || '';
  if (document.getElementById('update-banner')) return;
  if (!shouldShowUpdateBanner(VERSION, ver || 'newer', hiddenVer()) && !ver) return;
  if (ver && !shouldShowUpdateBanner(VERSION, ver, hiddenVer())) return;
  const banner = h('div.update-banner', { id: 'update-banner', role: 'status' },
    h('p', null, '有新版本可以使用，重新整理後即可套用。'),
    h('div.update-banner-btns', null,
      h('button.btn.sm.primary', { type: 'button', onclick: () => location.reload() }, '立即重新整理'),
      h('button.btn.sm.quiet', { type: 'button', onclick: () => { hideFor(ver || VERSION); banner.remove(); } }, '稍後')));
  const rec = document.querySelector('.recbar');
  (rec && rec.parentNode ? rec.parentNode.insertBefore(banner, rec) : document.body.appendChild(banner));
}

async function checkVersionJson() {
  try {
    const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return;
    const d = await r.json();
    if (shouldShowUpdateBanner(VERSION, d && d.version, hiddenVer())) showUpdateBanner(d.version);
  } catch { /* 離線時略過 */ }
}

/** 註冊 Service Worker，並在發現新版本時顯示提示列。 */
export function setupUpdateBanner() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    checkVersionJson();
    return;
  }
  navigator.serviceWorker.register('sw.js').then(reg => {
    const maybe = () => {
      if (reg.waiting && navigator.serviceWorker.controller) showUpdateBanner(VERSION);
    };
    maybe();
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      if (!nw) return;
      nw.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) showUpdateBanner(VERSION);
      });
    });
    setInterval(() => { reg.update().catch(() => {}); checkVersionJson(); }, 5 * 60 * 1000);
  }).catch(() => {});
  checkVersionJson();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkVersionJson();
  });
}
