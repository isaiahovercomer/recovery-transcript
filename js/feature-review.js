// 0.51.0：按需載入的功能模組（review）
import { current, set_current, main } from './app.js';
import { currentUser } from './auth.js';
import { h } from './ui.js';

/** 0.47.9：「確認」頁——管理者與被指定的確認者在前台確認翻譯學習的差異（同後台的翻譯學習） */
async function viewReview() {
  set_current(null); const el = main();
  const u = currentUser();
  if (!u) { el.replaceChildren(h('div.notice.warn', null, '請先登入。', h('a', { href: '#/settings' }, '登入 →'))); return; }
  if (!u.canReview) { el.replaceChildren(h('div.notice.warn', null, '這個頁面只給管理者與被指定的確認者。需要的話請向管理者說。')); return; }
  const { lessonsPanel } = await import('./admin-lessons.js');
  el.replaceChildren(lessonsPanel());
}
export { viewReview };
