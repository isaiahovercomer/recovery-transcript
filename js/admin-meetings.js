// 0.51.0：管理後台的聚會管理，切換到此頁才載入。
import { h, loadingEl, toast, withBusy, modal, fmtBytes } from './ui.js';
import { api, apiRaw } from './auth.js';
import { fmtTime } from './text.js';
import { fmtStamp } from './admin.js';
let meetState = { q: '', pub: 'all', web: 'all' };

export function meetingsPanel() {
  const q = h('input.inp', { value: meetState.q, placeholder: '搜尋標題、建立者、備註' });
  const pub = h('select.inp', null,
    h('option', { value: 'all', selected: meetState.pub === 'all' }, '協作：全部'),
    h('option', { value: '1', selected: meetState.pub === '1' }, '公開協作'),
    h('option', { value: '0', selected: meetState.pub === '0' }, '未開協作'));
  const web = h('select.inp', null,
    h('option', { value: 'all', selected: meetState.web === 'all' }, '網頁：全部'),
    h('option', { value: '1', selected: meetState.web === '1' }, '已發佈網頁'),
    h('option', { value: '0', selected: meetState.web === '0' }, '未發佈網頁'));
  const table = h('div');
  const detail = h('div.detailbox');
  const selected = new Set();
  async function reload(announce = false) {
    meetState = { q: q.value.trim(), pub: pub.value, web: web.value };
    table.replaceChildren(loadingEl(announce || meetState.q ? '正在搜尋聚會…' : '正在載入聚會清單…'));
    detail.replaceChildren();
    try {
      const d = await api('/admin/meetings?q=' + encodeURIComponent(meetState.q) + '&pub=' + encodeURIComponent(meetState.pub) + '&web=' + encodeURIComponent(meetState.web));
      selected.clear();
      table.replaceChildren(meetingTable(d.meetings || [], selected, { reload, detail, truncated: !!d.truncated }));
      if (announce === true) toast(`找到 ${(d.meetings || []).length} 場聚會`);
    } catch (e) { table.replaceChildren(h('div.notice.warn', null, '讀取聚會失敗：' + e.message)); if (announce === true) toast('搜尋失敗：' + e.message, 'err'); }
  }
  async function run(path, body, msg) {
    await api(path, { method: 'POST', body: { ...body, q: meetState.q, pub: meetState.pub, web: meetState.web } });
    toast(msg);
    await reload();
  }
  q.addEventListener('change', () => reload());
  pub.addEventListener('change', () => reload());
  web.addEventListener('change', () => reload());
  const box = h('div', null,
    h('h1.pagetitle', null, '聚會管理'),
    h('p.hint', null, '列出存在後端的聚會。可以搜尋、切換公開協作、上架或下架免登入閱讀頁、修改標題與備註，以及刪除個別錄音、照片或整場聚會。刪除會一併清掉關聯的檔案與資料列。只給自己參看、尚未發佈的聚會不會出現在公開列表。'),
    h('div.row.wrap.filters', null, q, pub, web, h('button.btn.sm.primary', { type: 'button', onclick: e => withBusy(e.currentTarget, '搜尋中…', () => reload(true)) }, '搜尋'),
      h('button.btn.sm', { type: 'button', onclick: e => batchVis(true, e.currentTarget) }, '設為公開協作'),
      h('button.btn.sm', { type: 'button', onclick: e => batchVis(false, e.currentTarget) }, '取消公開協作'),
      h('button.btn.sm', { type: 'button', onclick: e => batchPage(true, e.currentTarget) }, '上架公開網頁'),
      h('button.btn.sm', { type: 'button', onclick: e => batchPage(false, e.currentTarget) }, '下架公開網頁'),
      h('button.btn.sm', { type: 'button', onclick: e => batchDelete(e.currentTarget) }, '刪除選取')),
    table, detail);
  async function batchVis(on, btn) {
    const ids = [...selected];
    if (!ids.length) return toast('請先勾選聚會', 'err');
    const ok = await modal(on ? '設為公開協作' : '取消公開協作', h('p', null, on ? `把選取的 ${ids.length} 場聚會設為公開協作？已核准的使用者都可以查看並一起編輯。` : `取消選取的 ${ids.length} 場聚會的公開協作？其他使用者將看不到。`), [['取消', false], ['確定', true, 'primary']]);
    if (!ok) return;
    await withBusy(btn, on ? '正在設為公開協作…' : '正在取消公開協作…', () => run('/admin/meetings/visibility', { ids, public: on }, `${on ? '已設為公開協作' : '已取消公開協作'}（${ids.length} 場）`), { err: '操作失敗：' });
  }
  async function batchOnePage(m) {
    const on = !m.webPublished;
    const r = await api('/admin/meetings/page', { method: 'POST', body: { ids: [m.id], published: on } });
    if (on && r.skipped && r.skipped.length) toast('這場還沒有可上架的內容，請先由匯出區發佈為網頁', 'err');
    else toast(on ? '已上架公開網頁' : '已下架公開網頁');
    await reload();
  }
  async function batchPage(on, btn) {
    const ids = [...selected];
    if (!ids.length) return toast('請先勾選聚會', 'err');
    const ok = await modal(on ? '上架公開網頁' : '下架公開網頁', h('p', null, on ? `把選取的 ${ids.length} 場裏，已經有內容的公開頁上架？還沒發佈過內容的會略過。` : `下架選取的 ${ids.length} 場公開網頁？訪客將無法再免登入閱讀。`), [['取消', false], ['確定', true, 'primary']]);
    if (!ok) return;
    await withBusy(btn, on ? '正在上架公開網頁…' : '正在下架公開網頁…', async () => {
      const r = await api('/admin/meetings/page', { method: 'POST', body: { ids, published: on, q: meetState.q, pub: meetState.pub, web: meetState.web } });
      toast(on ? (r.skipped && r.skipped.length ? `已上架 ${r.published} 場，${r.skipped.length} 場還沒有內容` : '已上架公開網頁') : '已下架公開網頁');
      await reload();
    }, { err: '操作失敗：' });
  }
  async function batchDelete(btn) {
    const ids = [...selected];
    if (!ids.length) return toast('請先勾選聚會', 'err');
    const ok = await modal('刪除選取的聚會', h('p', null, `確定刪除選取的 ${ids.length} 場聚會？錄音、照片與資料列會一併刪除，無法復原。`), [['取消', false], ['刪除', true, 'primary']]);
    if (!ok) return;
    await withBusy(btn, '正在刪除…', () => run('/admin/meetings/delete', { ids }, `已刪除 ${ids.length} 場聚會`), { err: '刪除失敗：' });
  }
  reload();
  return box;

  function meetingTable(rows, picked, ctx) {
    const all = h('input', { type: 'checkbox' });
    all.addEventListener('change', () => {
      box.querySelectorAll('input.rowpick').forEach(x => {
        x.checked = all.checked;
        if (all.checked) picked.add(x.value); else picked.delete(x.value);
      });
    });
    const body = rows.map(m => {
      const cb = h('input.rowpick', { type: 'checkbox', value: m.id });
      cb.addEventListener('change', () => { if (cb.checked) picked.add(m.id); else picked.delete(m.id); });
      return h('tr', null,
        h('td', null, cb),
        h('td', null, h('b', null, m.title || '未命名聚會'), m.note ? h('div.muted', null, m.note) : null),
        h('td', null, m.ownerName || '（未知）'),
        h('td', null, fmtStamp(m.createdAt)),
        h('td', null, fmtStamp(m.updatedAt)),
        h('td', null, m.public ? h('span.chip.ok', null, '公開協作') : h('span.chip', null, '未公開')),
        h('td', null, m.webPublished ? h('span.chip.ok', null, '已發佈') : h('span.chip', null, '未發佈')),
        h('td', null, String(m.audioCount || 0)),
        h('td', null, String(m.photoCount || 0)),
        h('td', null, h('div.row.wrap', null,
          h('button.btn.sm', { type: 'button', onclick: e => withBusy(e.currentTarget, '載入中…', () => openMeeting(m.id)) }, '整理'),
          m.webPublished ? h('a.btn.sm', { href: 'page.html?id=' + encodeURIComponent(m.id), target: '_blank', rel: 'noopener' }, '開啟公開頁') : null,
          h('button.btn.sm', { type: 'button', onclick: e => withBusy(e.currentTarget, '正在更新…', () => run('/admin/meetings/visibility', { ids: [m.id], public: !m.public }, m.public ? '已取消公開協作' : '已設為公開協作'), { err: '操作失敗：' }) }, m.public ? '取消公開協作' : '設為公開協作'),
          h('button.btn.sm', { type: 'button', onclick: e => withBusy(e.currentTarget, m.webPublished ? '正在下架…' : '正在上架…', () => batchOnePage(m), { err: '操作失敗：' }) }, m.webPublished ? '下架網頁' : '上架網頁'))));
    });
    return h('div', null,
      ctx.truncated ? h('p.hint', null, '只顯示前 200 場，請用搜尋縮小範圍。') : null,
      rows.length ? h('div.tablewrap', null, h('table.mtable', null,
        h('thead', null, h('tr', null, h('th', null, all), ['標題', '建立者', '建立時間', '更新時間', '公開協作', '公開網頁', '錄音', '照片', '操作'].map(t => h('th', null, t)))),
        h('tbody', null, body))) : h('p.hint', null, '沒有符合的聚會。'));
  }
  async function openMeeting(id) {
    detail.replaceChildren(loadingEl('正在載入這場聚會…'));
    try {
      const m = await api('/admin/meetings/' + encodeURIComponent(id));
      detail.replaceChildren(meetingDetail(m));
      detail.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (e) { detail.replaceChildren(h('div.notice.warn', null, '載入失敗：' + e.message)); toast('載入失敗：' + e.message, 'err'); }
  }
  function meetingDetail(m) {
    const title = h('input.inp', { value: m.title || '' });
    const note = h('textarea.inp', { rows: 3, value: m.note || '' });
    const content = h('textarea.inp', { rows: 4, value: m.content || '' });
    const date = h('input.inp', { type: 'date', value: m.date || '' });
    const type = h('select.inp', null,
      h('option', { value: 'message', selected: m.type !== 'meeting' }, '聚會信息'),
      h('option', { value: 'meeting', selected: m.type === 'meeting' }, '交通會議'));
    const save = async btn => {
      await withBusy(btn, '正在儲存…', async () => {
        const next = await api('/admin/meetings/update', { method: 'POST', body: { id: m.id, title: title.value.trim(), note: note.value, content: content.value, date: date.value, type: type.value } });
        toast('已儲存');
        await reload();
        detail.replaceChildren(meetingDetail(next));
      }, { err: '儲存失敗：' });
    };
    const files = m.files || [];
    return h('section.card', null,
      h('h2.sec.m0', null, '整理聚會'),
      h('p.hint', null, '建立者：', m.ownerName || '（未知）', '　', m.public ? h('span.chip.ok', null, '公開協作') : h('span.chip', null, '未公開'), '　', m.webPublished ? h('span.chip.ok', null, '公開發佈頁面') : h('span.chip', null, '未發佈網頁'),
        m.webPublished ? h('a', { href: 'page.html?id=' + encodeURIComponent(m.id), target: '_blank', rel: 'noopener' }, '　開啟公開頁') : null),
      h('label.fld', null, h('span', null, '標題'), title),
      h('div.row.wrap', null, h('label.fld', null, h('span', null, '日期'), date), h('label.fld', null, h('span', null, '類型'), type)),
      h('label.fld', null, h('span', null, '備註'), note),
      h('label.fld', null, h('span', null, '共同筆記'), content),
      h('div.row.wrap', null, h('button.btn.sm.primary', { type: 'button', onclick: e => save(e.currentTarget) }, '儲存'), h('button.btn.sm', { type: 'button', onclick: () => detail.replaceChildren() }, '關閉')),
      h('h3.sec', null, '錄音與照片'),
      files.length ? h('div.filelist', null, files.map(f => h('div.filerow', null,
        h('div', null, h('b', null, (f.kind === 'photo' ? '照片　' : '錄音　') + (f.name || '')), h('div.muted', null, `上傳者 ${f.uploaderName || '使用者'}・${fmtStamp(f.createdAt)}${f.duration ? '・長 ' + fmtTime(f.duration) : ''}${f.size ? '・' + fmtBytes(f.size) : ''}`)),
        h('div.row.wrap', null,
          f.kind === 'photo' ? h('button.btn.sm', { type: 'button', onclick: e => withBusy(e.currentTarget, '正在載入照片…', ctl => previewAdminFile(m.id, f, ctl)) }, '預覽') : null,
          h('button.link.danger', { type: 'button', onclick: e => removeAdminFile(m, f, e.currentTarget) }, '刪除'))))) : h('p.hint', null, '沒有錄音或照片。'));
  }
  async function removeAdminFile(m, f, btn) {
    const ok = await modal('刪除' + (f.kind === 'photo' ? '照片' : '錄音'), h('p', null, '確定刪除「', f.name || '檔案', '」？'), [['取消', false], ['刪除', true, 'primary']]);
    if (!ok) return;
    await withBusy(btn, '正在刪除…', async () => {
      const next = await api('/admin/meetings/files/delete', { method: 'POST', body: { meetingId: m.id, fileIds: [f.id] } });
      toast('已刪除');
      detail.replaceChildren(meetingDetail(next));
    }, { err: '刪除失敗：' });
  }
}

async function previewAdminFile(meetingId, file, ctl = null) {
  try {
    const r = await apiRaw('/admin/meetings/' + encodeURIComponent(meetingId) + '/files/' + encodeURIComponent(file.id));
    const url = URL.createObjectURL(await r.blob());
    ctl && ctl.release(); // 下載好了、視窗要打開，按鈕先還原
    await modal(file.name || '照片', h('div', null, h('img.lightbox-img', { src: url, alt: file.name || '照片' })));
    URL.revokeObjectURL(url);
  } catch (e) { toast('無法預覽：' + e.message, 'err'); }
}
