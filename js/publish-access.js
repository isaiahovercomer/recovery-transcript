// 公開網頁發佈權限：與後端 worker/src/pages.js 的 canPublish 對齊（建立者或管理者）

export function isAdminUser(user) {
  return !!(user && user.role === 'admin');
}

/** 可否為此聚會發佈或下架公開網頁（本機、建立者、或已登入的管理者） */
export function canPublishPage(p, user) {
  if (isAdminUser(user)) return true;
  if (p && p.serverId && p.serverMine === false) return false;
  return true;
}

/** 分享方式、下架公開頁等建立者控件：管理者同樣可操作 */
export function isOwnerOrAdmin(p, user) {
  if (isAdminUser(user)) return true;
  return !p || !p.serverId || p.serverMine !== false;
}
