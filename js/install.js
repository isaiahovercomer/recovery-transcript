import { icon } from './icons.js';
// 「安裝到手機主畫面」：Android／電腦版 Chrome、Edge 直接跳安裝；iPhone／iPad 顯示步驟；LINE 內建瀏覽器提示改用預設瀏覽器
import { h, modal, toast } from './ui.js';
import { isPhoneOrTablet } from './flow-ui.js';

let deferred = null;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const inLine = () => /\bLine\//i.test(navigator.userAgent);
const buttons = new Set();

export function setupInstall() {
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; });
  addEventListener('appinstalled', () => { deferred = null; toast('已加到主畫面'); buttons.forEach(b => b.remove()); });
  if (new URLSearchParams(location.search).has('install')) setTimeout(openInstall, 600);
}

export function installButton() {
  if (isStandalone()) return null;
  // 0.30.36：電腦上不顯示「安裝到手機主畫面」
  if (!isPhoneOrTablet({ ua: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints || 0, platform: navigator.platform || '', coarse: matchMedia('(pointer: coarse)').matches })) return null;
  const b = h('button.btn.install', { type: 'button', onclick: openInstall }, icon('phone'), '安裝到手機主畫面');
  buttons.add(b); return b;
}

async function openInstall() {
  if (deferred) {
    const e = deferred; deferred = null; e.prompt();
    const r = await e.userChoice.catch(() => null);
    if (r && r.outcome === 'accepted') { toast('正在安裝，完成後會出現在主畫面'); return; }
  }
  const steps = isIOS()
    ? h('ol.isteps', null, h('li', null, '點 Safari 下方（iPad 在右上角）的「分享」⬆︎'), h('li', null, '往下滑，點「加入主畫面」'), h('li', null, '按右上角「新增」'))
    : h('ol.isteps', null, h('li', null, '點瀏覽器右上角的 ⋮'), h('li', null, '選「安裝應用程式」或「加到主畫面」'), h('li', null, '再按「安裝」'));
  modal('安裝到主畫面', h('div.inst', null,
    h('img', { src: 'icons/apple-touch-icon.png', alt: '', width: 72, height: 72 }),
    h('p', null, '以後像 App 一樣一點就開，手機、平板、電腦都可以。'),
    h('p.hint', null, '請注意：iPhone 從主畫面打開時，切到其他 App 會停錄（中間那段沒錄到）。現場錄音請直接用 Safari 打開本網站。'),
    inLine() ? h('p.notice.warn', null, '現在是在 LINE 裏開啟，無法安裝。請點右上角「⋯」→「用預設瀏覽器開啟」。') : null,
    steps));
}
