// 0.39.0：每一步最上面的「分享」狀態列；0.49.0：動作收成一顆「分享 ▾」。
import { h, toast, popMenu } from './ui.js';
import { shareLinkInfo } from './share-link.js';

/** publish：有稿子可以發佈的步驟才傳進來。openSettings：展開「誰可以看見」。 */
export function shareBar(p, { publish = null, openSettings = null, access = null, ensureOwn = null, base = (typeof location !== 'undefined' ? location.href : '') } = {}) {
  if (!p || p.sample) return null;
  let info = shareLinkInfo(p, base);
  const shown = h('input.inp.sb-url', { readOnly: true, value: info.url, hidden: true, onfocus: ev => ev.target.select(), 'aria-label': '分享連結' });
  const copy = h('button.sb-copy', { type: 'button', onclick: async () => {
    if (!info.canCopy && info.own && ensureOwn) {   // 還沒存到雲端：先存一份（仍是私密），才有連結
      try { if (!await ensureOwn(menu.btn)) return; } catch (e) { return toast('還沒有建立連結：' + e.message, 'err'); }
      info = shareLinkInfo(p, base); shown.value = info.url;
    }
    if (!info.canCopy) return toast(info.note);
    try { await navigator.clipboard.writeText(info.url); toast(info.own ? '已複製。在另一台裝置用同一個帳號登入就能開，別人打不開' : info.mode === 'collab' ? '已複製分享連結（對方要登入並經核准才打得開）' : '已複製分享連結（不用登入就能看）'); }
    catch { shown.hidden = false; shown.focus(); shown.select(); toast('請長按下面的網址複製'); }
  } }, info.own ? '複製給自己開的連結' : '複製分享連結');
  const pub = publish ? h('button.sb-pub', { type: 'button', onclick: () => publish(menu.btn) }, p.webPublished ? '更新發佈的網頁' : '發佈為網頁') : null;
  const set = openSettings ? h('button.sb-set', { type: 'button', onclick: openSettings }, '誰可以看見…') : null;
  const menu = popMenu('分享 ▾', [copy, pub, access, set].filter(Boolean), { cls: '.sb-menu', aria: '分享' });
  return h('div.sharebar', { 'data-sharebar': info.mode },
    h('div.sb-row', null, h('span.chip' + (info.ok ? '.ok' : ''), null, info.state), h('p.hint.sb-note', null, info.note), menu),
    shown);
}
