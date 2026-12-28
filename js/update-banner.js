// 偵測到新版本時顯示不會自動消失的提示列，可一鍵重新整理或暫時關閉。
import { h } from './ui.js';
import { VERSION } from './version.js';
import { shouldShowUpdateBanner, shouldHealShell } from './update-check.js';
import { trace } from './trace.js';

const HIDE_KEY = 'rt-update-hide';
const HEAL_KEY = 'rt-heal-tried';

export { shouldShowUpdateBanner };

/** 強制換成最新版：解除舊的 Service Worker、清掉程式外殼快取、把瀏覽器暫存的程式檔重抓一遍，再重新載入。聚會與錄音資料不受影響。 */
export async function forceUpdate(target = '') {
  try { sessionStorage.setItem(HEAL_KEY, String(target || 'x')); } catch { /* 略過 */ }
  trace('強制更新 → ' + (target || '最新版'));
  try {
    if ('serviceWorker' in navigator) for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
  } catch { /* 略過 */ }
  try {
    for (const k of await caches.keys()) if (k.startsWith('shell-')) await caches.delete(k);
  } catch { /* 略過 */ }
  try {
    // 瀏覽器自己的 HTTP 快取最多會留 10 分鐘：用 reload 模式把程式檔逐一重抓，重新載入才不會又讀到舊檔
    const sw = await (await fetch('sw.js', { cache: 'reload' })).text();
    const list = (sw.match(/const FILES = \[([\s\S]*?)\];/) || [])[1] || '';
    const files = [...list.matchAll(/'([^']+)'/g)].map(m => m[1]).filter(f => /\.(js|css|html)$/.test(f) || f === './');
    await Promise.all(files.map(f => fetch(f, { cache: 'reload' }).catch(() => {})));
  } catch { /* 離線時略過 */ }
  location.reload();
}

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
      h('button.btn.sm.primary', { type: 'button', onclick: () => forceUpdate(ver) }, '立即更新'),
      h('button.btn.sm.quiet', { type: 'button', onclick: () => { hideFor(ver || VERSION); banner.remove(); } }, '稍後')));
  const rec = document.querySelector('.recbar');
  (rec && rec.parentNode ? rec.parentNode.insertBefore(banner, rec) : document.body.appendChild(banner));
}

let waitedSw = false;
const busyTyping = () => { const a = document.activeElement; return !!(a && a.matches && a.matches('textarea, input:not([type=checkbox]):not([type=radio]), select')) || !!document.querySelector('.modal-back'); };
async function checkVersionJson() {
  try {
    const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return;
    const d = await r.json();
    const shown = (document.getElementById('ver') || {}).textContent;
    let tried = '';
    try { tried = sessionStorage.getItem(HEAL_KEY) || ''; } catch { /* 略過 */ }
    const target = shouldHealShell({ local: VERSION, page: shown, remote: d && d.version, triedFor: tried });
    // 剛打開網頁、還沒開始操作：直接換成最新版（舊快取可能讓選檔沒反應）；已經在用就只顯示提示列
    // 0.55.0：先開的是這台裝置裏的舊版（殼和程式版本一致）時，讓 Service Worker 在背景裝新版、裝好自己換頁，不必清掉重抓；裝不成才走下面的強制更新
    if (target && !waitedSw && String(shown || '').replace(/^v/, '') === VERSION && 'serviceWorker' in navigator && navigator.serviceWorker.controller) {
      waitedSw = true;
      navigator.serviceWorker.getRegistration().then(r => r && r.update()).catch(() => {});
      setTimeout(checkVersionJson, 25000);
      return;
    }
    if (target && performance.now() < 40000 && !busyTyping() && !document.querySelector('.recbar') && !document.querySelector('.pdock .pd-item')) { forceUpdate(target); return; }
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
