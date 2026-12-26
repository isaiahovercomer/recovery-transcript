import { h } from './ui.js';
const urls = [];
export const blobUrl = blob => { const u = URL.createObjectURL(blob); urls.push(u); return u; };
export function revokeCollabUrls() { while (urls.length) URL.revokeObjectURL(urls.pop()); }

/** 0.47.5：首頁的「我的聚會」「公開協作」預設收闔，點標題展開；展開狀態記在這個分頁裏（重畫首頁、背景更新清單時不會又收起來） */
const foldOpen = { mine: false, collab: false };
export function homeFold(key, title, attrs, ...kids) {
  const d = h('details.home-fold', { ...(attrs || {}), open: !!foldOpen[key] }, h('summary', null, h('h2.sec', null, title)), ...kids);
  d.addEventListener('toggle', () => { foldOpen[key] = d.open; });
  return d;
}

export function publicSectionSignedOut(u) {
  const authReason = !u ? '尚未登入，無法自動把工作稿同步到雲端。請先登入。' : u.status === 'pending' ? '帳號尚未核准，無法自動把工作稿同步到雲端。' : u.status === 'disabled' ? '帳號已停用，無法自動把工作稿同步到雲端。' : '';
  return homeFold('collab', '公開協作', { 'data-public-collab': '1' }, h('p.hint', null, '登入並經管理者核准後，可以看見公開協作的聚會。這份清單與只存在這台裝置的私人聚會分開。' + (authReason ? ' ' + authReason : '')));
}
