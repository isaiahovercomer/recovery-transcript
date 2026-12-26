// 把目前這份稿發佈成免登入閱讀頁，或取得分享連結。
import { h, toast, modal, liveStatus } from './ui.js';
import { projects } from './store.js';
import { suppliedBlocks } from './doc.js';
import { api, currentUser } from './auth.js';
import { ensureMeeting } from './collab.js';
import { canPublishPage } from './publish-access.js';
import { prepareExportBlocks, keepOutputBlocks } from './export-prep.js';

import { currentPublishProject as projectOf } from './publish-context.js';
export { bindProject } from './publish-context.js';

export function pageLink(id) {
  return new URL('page.html?id=' + encodeURIComponent(id), location.href).href;
}
function packRun(r) {
  const o = { t: String(r.t || '') };
  if (r.color) o.color = r.color;
  if (r.bg) o.bg = r.bg;
  if (r.italic) o.italic = true;
  if (r.bold) o.bold = true;
  if (r.u) o.u = true;
  return o;
}
export function packBlocks(blocks) {
  // 本機照片（附圖）不放進公開網頁；公開頁的照片用「顯示照片」選項，取自共享區
  // 綱要點即使沒有標題正文也要保留，不可因空 runs 被濾掉
  return keepOutputBlocks(suppliedBlocks(blocks || [])).map(b => {
    if (b.k === 'table') {
      return {
        k: 'table', cols: b.cols || 0, head: b.head || null,
        rows: (b.rows || []).map(row => (row || []).map(cell => (cell || []).map(packRun))),
      };
    }
    return { k: b.k, level: b.level || 0, label: b.label || '', runs: (b.runs || []).map(packRun) };
  });
}

async function requireUser() {
  const u = currentUser();
  if (!u) {
    if (await modal('需要先登入', '發佈公開網頁要先用 Google 或 LINE 登入，並等管理者核准。', [['取消', false], ['前往登入', true, 'primary']])) location.hash = '#/settings';
    return false;
  }
  if (u.status !== 'approved') {
    await modal(u.status === 'disabled' ? '帳號已停用' : '等待核准', u.status === 'disabled' ? '你的帳號已被停用，請聯絡管理者。' : '已收到你的申請，管理者核准後才能發佈公開網頁。');
    return false;
  }
  return true;
}

export async function publishBlocks(blocks, _name, opts = {}) {
  const busy = opts.busy; // 匯出列按鈕的執行中控制：要等使用者確認的時候先還原，確認後才顯示「正在發佈…」
  const p = projectOf();
  if (!p) return toast('請先打開一場聚會', 'err');
  if (p.sample) return toast('範例不能發佈成公開網頁', 'err');
  const packed = packBlocks(prepareExportBlocks(blocks));
  if (!packed.length) return toast('目前沒有內容可以發佈', 'err');
  if (!canPublishPage(p, currentUser())) return toast('只有建立者或管理者可以發佈這場聚會的公開網頁', 'err');
  busy && busy.release();
  if (!await requireUser()) return;
  const photos = (p._files || []).filter(f => f.kind === 'photo');
  const show = h('input', { type: 'checkbox' });
  const kind = opts.kind || (p.type === 'meeting' ? 'minutes' : 'transcript');
  const ok = await modal('發佈為網頁', h('div', null,
    h('p', null, '發佈後免登入即可公開閱讀，並出現在「公開信息與記錄」。同一場聚會再發佈會更新同一頁。'),
    h('p', null, '標題：', p.name || '未命名聚會'),
    h('p', null, '類別：', kind === 'minutes' ? '會議記錄' : '聚會信息逐字稿'),
    photos.length ? h('label.tog', null, show, ' 一併顯示已上傳的照片（不含錄音）') : h('p.hint', null, '這場聚會還沒有可公開的照片。錄音不會出現在免登入頁面。')),
  [['取消', false], ['發佈', true, 'primary']]);
  if (!ok) return;
  busy && busy.hold('正在發佈…');
  const live = liveStatus(null, '正在發佈：建立後端聚會…', { hint: p.webPublished ? '更新同一個公開頁' : '發佈後任何人不用登入就能閱讀' });
  let link;
  try {
    await ensureMeeting(p, { public: !!p.collab });
    live.set('正在發佈：上傳內容到公開頁…');
    const data = await api('/meetings/' + encodeURIComponent(p.serverId) + '/page', {
      method: 'PUT',
      body: { title: p.name, date: p.date || '', kind, blocks: packed, showPhotos: !!show.checked },
    });
    live.set('正在發佈：儲存發佈狀態…');
    p.webPublished = true;
    p.webIntent = true;
    await projects.save(p);
    live.remove();
    link = pageLink(data.id);
  } catch (e) { live.remove(); toast('發佈失敗：' + (e.message || '原因不明'), 'err'); return; }
  busy && busy.release(); // 接下來是「已發佈」視窗，按鈕先還原
  try {
    const input = h('input.inp', { value: link, readOnly: true });
    await modal('已發佈', h('div', null,
      h('p', null, '已發佈為公開閱讀頁。免登入即可公開閱讀，可以把連結分享出去。'),
      input,
      h('div.row.wrap', null,
        h('button.btn', { type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(link); toast('已複製連結'); } catch { toast('無法複製', 'err'); } } }, '複製連結'),
        h('a.btn.primary', { href: link, target: '_blank', rel: 'noopener' }, '開啟閱讀頁'))));
  } catch (e) { toast(e.message || '發佈失敗', 'err'); }
  // 0.37.1：關掉「已發佈」視窗後重畫目前畫面，「目前：還沒發佈為網頁」與下方分享狀態才會更新（取消發佈本來就會重畫）
  if (typeof window !== 'undefined' && String(location.hash || '').startsWith('#/p/')) window.dispatchEvent(new HashChangeEvent('hashchange'));
}
