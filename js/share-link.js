// 0.39.0：分享連結（純函式，不碰畫面；前台與測試共用）。
// 重點：網址列的 #/p/<本機代號> 只在這台瀏覽器有資料，不能傳給別人；要傳的一律是
//   · 發佈網頁：page.html?id=<後端代號>（免登入，任何人打得開）
//   · 公開協作：#/c/<後端代號>（對方要登入並經管理者核准）
//   · 只給自己：同樣是 #/c/<後端代號>，只有本人（與管理者）登入後打得開，給自己的另一台裝置用
// 還沒同步到後端：沒有可以分享的連結，說明原因。

const enc = encodeURIComponent;

/** 這一場現在的分享狀態與可複製的連結。base＝目前網址（location.href）。 */
export function shareLinkInfo(p, base) {
  const sid = p && p.serverId && !p.serverGone ? String(p.serverId) : '';
  const root = String(base || 'https://example.invalid/');
  if (p && p.webPublished && sid) {
    return { mode: 'web', state: '已發佈', ok: true, canCopy: true, url: new URL('page.html?id=' + enc(sid), root).href,
      note: '有連結的人不用登入就能閱讀。' + (p.collab ? '另外已開放公開協作，成員用編輯連結需登入。' : '') };
  }
  if (p && p.collab && sid) {
    const u = new URL(root); u.search = ''; u.hash = '#/c/' + enc(sid);
    return { mode: 'collab', state: '公開協作', ok: true, canCopy: true, url: u.href,
      note: '對方要用 Google 或 LINE 登入，並經管理者核准，才打得開這個連結。要讓不登入的人也能看，請改成「發佈為網頁」。' };
  }
  if (p && p.collab && !sid) {
    return { mode: 'collab-local', state: '公開協作（還沒同步）', ok: false, canCopy: false, url: '', note: '這場還沒有同步到雲端，所以還沒有可分享的連結。請先登入並等同步完成。' };
  }
  if (p && p.webIntent && !p.webPublished) {
    return { mode: 'web-pending', state: '已選擇發佈，尚未發佈', ok: false, canCopy: false, url: '', note: '內容整理好後按「發佈為網頁」，就會產生免登入的分享連結。' };
  }
  if (p && sid && p.serverMine !== false && !p.webIntent) {
    const u = new URL(root); u.search = ''; u.hash = '#/c/' + enc(sid);
    return { mode: 'private', state: '只給自己（私密）', ok: false, canCopy: true, own: true, url: u.href, note: '只有你看得到。自己的另一台裝置：按「分享 ▾」複製連結，用同一個帳號登入就能開。' };
  }
  return { mode: 'private', own: true, state: '只給自己（私密）', ok: false, canCopy: false, url: '', note: '只有你看得到。要給別人看，按「分享」選公開協作或發佈為網頁。' };
}

/** 網址列可能是 #/p/…（本機代號）：這種網址不可以傳給別人。 */
export function isLocalOnlyHash(hash) { return /^#\/p\//.test(String(hash || '')); }
