// 0.39.0：每一步最上面的「分享」狀態列：目前怎麼分享、複製分享連結、發佈為網頁。
import { h, toast } from './ui.js';
import { shareLinkInfo } from './share-link.js';

/** publish：有可以發佈的內容那一步（歸納總結、最後一步）才傳進來；沒傳就不放發佈鈕。openSettings：展開「誰可以看見」。 */
export function shareBar(p, { publish = null, openSettings = null, base = (typeof location !== 'undefined' ? location.href : '') } = {}) {
  if (!p || p.sample) return null;
  const info = shareLinkInfo(p, base);
  const shown = h('input.inp.sb-url', { readOnly: true, value: info.url, hidden: true, onfocus: ev => ev.target.select(), 'aria-label': '分享連結' });
  const copy = h('button.btn.sm.sb-copy', { type: 'button', disabled: !info.canCopy, title: info.canCopy ? '複製可以傳給別人的連結' : info.note, onclick: async ev => {
    if (!info.canCopy) return;
    const b = ev.currentTarget;
    try { await navigator.clipboard.writeText(info.url); b.textContent = '已複製分享連結'; setTimeout(() => { if (b.isConnected) b.textContent = '複製分享連結'; }, 2000); toast(info.mode === 'collab' ? '已複製分享連結（對方要登入並經核准才能打開）' : '已複製分享連結'); }
    catch { shown.hidden = false; shown.focus(); shown.select(); toast('請長按下面的網址複製'); }
  } }, '複製分享連結');
  const pub = publish ? h('button.btn.sm.sb-pub', { type: 'button', onclick: ev => publish(ev.currentTarget) }, p.webPublished ? '更新發佈' : '發佈為網頁') : null;
  const set = openSettings ? h('button.btn.sm.sb-set', { type: 'button', onclick: openSettings }, '分享設定') : null;
  return h('div.sharebar', { 'data-sharebar': info.mode },
    h('div.sb-row', null,
      h('div.sb-status', null, h('b.sb-label', null, '分享'),
        h('span.chip' + (info.ok ? '.ok' : ''), null, info.state)),
      h('div.sb-actions', null, copy, pub, set)),
    h('p.hint.sb-note', null, info.note),
    shown);
}
