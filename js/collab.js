// 公開協作：後端聚會、錄音與照片。沒有勾選的聚會仍只存在這台裝置。
import { h, toast, modal, fmtBytes, todayLocal } from './ui.js';
import { projects } from './store.js';
import { addPhoto } from './photos.js';
import { api, apiRaw, currentUser } from './auth.js';

const PART = 8 * 1024 * 1024;
const SINGLE = 24 * 1024 * 1024;
const PHOTO_MAX = 20 * 1024 * 1024;
const AUDIO_MAX = 512 * 1024 * 1024;
const AUDIO_ACCEPT = 'audio/*,video/*,.m4a,.mp3,.wav,.aac,.ogg,.opus,.flac,.wma,.amr,.mp4,.webm';
const PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.gif,.heic,.heif';
const urls = [];
const blobUrl = blob => { const u = URL.createObjectURL(blob); urls.push(u); return u; };
export function revokeCollabUrls() { while (urls.length) URL.revokeObjectURL(urls.pop()); }

export function fmtStamp(t) {
  if (!t) return '';
  try { return new Date(t).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false }); }
  catch { return ''; }
}
const kindLabel = k => k === 'photo' ? '照片' : '錄音';

export function shareField(initial = { mode: 'private', alsoCollab: false }) {
  let mode = initial.mode || 'private';
  const group = 'share-' + Math.random().toString(36).slice(2, 7);
  const also = h('input', { type: 'checkbox', checked: !!initial.alsoCollab });
  const alsoRow = h('label.tog', { hidden: mode !== 'web' }, also, ' 同時開放公開協作（已登入成員可編輯、上傳；免登入訪客只讀閱讀頁，看不到錄音）');
  const opts = [
    ['private', '只給自己參看（私密）', '不對外公開，只有你看得到。不會出現在免登入的公開列表。'],
    ['collab', '公開協作（需登入）', '已登入且已核准的成員可以一起編輯、上傳錄音與照片。訪客免登入看不到。'],
    ['web', '公開發佈為網頁（免登入可閱覽）', '整理好的內容會出現在「公開信息與記錄」。任何人不用登入就能閱讀。內容準備好後，在匯出區按「發佈為網頁」。'],
  ];
  const labels = opts.map(([id, title, hint]) => {
    const input = h('input', { type: 'radio', name: group, value: id, checked: id === mode });
    return h('label' + (id === mode ? '.on' : ''), null, input, h('span', null, h('b', null, title), h('small.hint', null, hint)));
  });
  labels.forEach(label => {
    label.querySelector('input').addEventListener('change', () => {
      mode = label.querySelector('input').value;
      alsoRow.hidden = mode !== 'web';
      labels.forEach(el => el.classList.toggle('on', el.querySelector('input').checked));
    });
  });
  const box = h('fieldset.choice', null, h('legend', null, '誰可以看見'), ...labels, alsoRow);
  return { box, get() { return { mode, alsoCollab: mode === 'web' && also.checked }; } };
}

export async function requireCollabUser() {
  const u = currentUser();
  if (!u) {
    if (await modal('需要先登入', '公開協作要先用 Google 或 LINE 登入，並等管理者核准。', [['取消', false], ['前往登入', true, 'primary']])) location.hash = '#/settings';
    return false;
  }
  if (u.status !== 'approved') {
    await modal(u.status === 'disabled' ? '帳號已停用' : '等待核准', u.status === 'disabled' ? '你的帳號已被停用，請聯絡管理者。' : '已收到你的申請，管理者核准後才能使用公開協作。');
    return false;
  }
  return true;
}

function applyMeeting(p, m) {
  p.name = m.title || p.name;
  if (m.date) p.date = m.date;
  if (m.type) p.type = m.type;
  p.note = m.note || '';
  p.content = m.content || '';
  p.collab = !!m.public;
  p.webPublished = !!m.webPublished;
  p.webKind = m.webKind || '';
  if (p.webPublished) p.webIntent = true;
  p.serverMine = !!m.mine;
  p._ownerName = m.ownerName || '';
  p._files = m.files || [];
}
export async function pullMeta(p) {
  if (!p || !p.serverId || p.sample) return p;
  const u = currentUser();
  if (!u || u.status !== 'approved') return p;
  try {
    const m = await api('/meetings/' + encodeURIComponent(p.serverId));
    applyMeeting(p, m);
    await projects.save(p);
  } catch (e) {
    if (e.status === 403 || e.status === 404) p.collab = false;
  }
  return p;
}
export async function pushMeta(p) {
  if (!p || !p.serverId) return null;
  const m = await api('/meetings/' + encodeURIComponent(p.serverId), {
    method: 'PATCH',
    body: { title: p.name, note: p.note || '', content: p.content || '', date: p.date || '', type: p.type || 'message' },
  });
  applyMeeting(p, m);
  await projects.save(p);
  return m;
}
export async function syncPublic(p, on) {
  const body = {
    title: p.name || '未命名聚會', note: p.note || '', content: p.content || '',
    date: p.date || '', type: p.type || 'message', localId: p.id, public: !!on,
  };
  let m;
  if (!p.serverId) {
    if (!on) { p.collab = false; await projects.save(p); return null; }
    m = await api('/meetings', { method: 'POST', body });
    p.serverId = m.id;
  } else {
    m = await api('/meetings/' + encodeURIComponent(p.serverId), { method: 'PATCH', body });
  }
  applyMeeting(p, m);
  await projects.save(p);
  return m;
}
export async function ensureMeeting(p, { public: isPublic = false } = {}) {
  const body = {
    title: p.name || '未命名聚會', note: p.note || '', content: p.content || '',
    date: p.date || '', type: p.type || 'message', localId: p.id,
  };
  if (!p.serverId || p.serverMine !== false) body.public = !!isPublic;
  const m = p.serverId
    ? await api('/meetings/' + encodeURIComponent(p.serverId), { method: 'PATCH', body })
    : await api('/meetings', { method: 'POST', body });
  p.serverId = m.id;
  applyMeeting(p, m);
  await projects.save(p);
  return m;
}
export async function unpublishPage(p) {
  if (!p || !p.serverId) { if (p) { p.webPublished = false; await projects.save(p); } return; }
  await api('/meetings/' + encodeURIComponent(p.serverId) + '/page', { method: 'DELETE' });
  p.webPublished = false;
  await projects.save(p);
}
/** mode: private | collab | web。web 可另開 alsoCollab。 */
export async function applyShareMode(p, { mode = 'private', alsoCollab = false } = {}) {
  if (mode === 'private') {
    if ((p.serverId || p.collab || p.webPublished) && !await requireCollabUser()) return false;
    if (p.serverId && p.serverMine !== false && p.collab) await syncPublic(p, false);
    if (p.serverId && p.webPublished) await unpublishPage(p);
    p.collab = false;
    p.webPublished = false;
    p.webIntent = false;
    await projects.save(p);
    return true;
  }
  if (!await requireCollabUser()) return false;
  if (mode === 'collab') {
    await syncPublic(p, true);
    if (p.webPublished) await unpublishPage(p);
    p.webIntent = false;
    await projects.save(p);
    return true;
  }
  await ensureMeeting(p, { public: !!alsoCollab });
  p.webIntent = true;
  await projects.save(p);
  return true;
}
export async function deleteBackend(id) {
  await api('/meetings/' + encodeURIComponent(id), { method: 'DELETE' });
}

async function fileBlob(meetingId, fileId) {
  const r = await apiRaw('/meetings/' + encodeURIComponent(meetingId) + '/files/' + encodeURIComponent(fileId));
  return r.blob();
}
export async function uploadMeetingFile(meetingId, file, kind, onProgress) {
  const max = kind === 'photo' ? PHOTO_MAX : AUDIO_MAX;
  if (file.size > max) throw new Error(kind === 'photo' ? '照片超過 20MB' : '錄音超過 512MB');
  if (!file.size) throw new Error('檔案是空的');
  const status = t => onProgress && onProgress(t);
  if (file.size <= SINGLE) {
    status('正在上傳' + (kind === 'photo' ? '照片' : '錄音') + '…');
    const r = await apiRaw('/meetings/' + encodeURIComponent(meetingId) + '/files', {
      method: 'POST',
      headers: {
        'content-type': file.type || 'application/octet-stream',
        'x-file-name': encodeURIComponent(file.name || (kind === 'photo' ? '照片' : '錄音')),
        'x-file-kind': kind,
      },
      body: file,
    });
    return r.json();
  }
  const start = await api('/meetings/' + encodeURIComponent(meetingId) + '/uploads', {
    method: 'POST', body: { kind, name: file.name, mime: file.type || 'application/octet-stream', size: file.size },
  });
  const partSize = start.partSize || PART;
  try {
    let n = 1;
    for (let i = 0; i < file.size; i += partSize, n++) {
      status(`正在上傳${kind === 'photo' ? '照片' : '錄音'}（第 ${n} 段）…`);
      await apiRaw('/meetings/' + encodeURIComponent(meetingId) + '/uploads/' + encodeURIComponent(start.uploadId) + '?part=' + n, {
        method: 'PUT', body: file.slice(i, i + partSize), headers: { 'content-type': 'application/octet-stream' },
      });
    }
    return api('/meetings/' + encodeURIComponent(meetingId) + '/uploads/' + encodeURIComponent(start.uploadId) + '/complete', { method: 'POST', body: {} });
  } catch (e) {
    try { await api('/meetings/' + encodeURIComponent(meetingId) + '/uploads/' + encodeURIComponent(start.uploadId), { method: 'DELETE' }); } catch { /* 中止失敗不遮住原本的錯誤 */ }
    throw e;
  }
}

function uploaderLine(f) {
  return `上傳者 ${f.uploaderName || '使用者'}・${fmtStamp(f.createdAt)}・${fmtBytes(f.size || 0)}`;
}
async function downloadSaved(meetingId, file) {
  const blob = await fileBlob(meetingId, file.id);
  const a = h('a', { href: blobUrl(blob), download: file.name || kindLabel(file.kind) });
  document.body.append(a); a.click();
  setTimeout(() => a.remove(), 1500);
}
async function enlarge(meetingId, file) {
  const blob = await fileBlob(meetingId, file.id);
  const url = blobUrl(blob);
  await modal(file.name || '照片', h('div', null,
    h('img.lightbox-img', { src: url, alt: file.name || '照片' }),
    h('p.muted', null, uploaderLine(file)),
    h('div.row.wrap', null, h('a.btn.sm', { href: url, download: file.name || '照片' }, '下載'))));
}

export async function importSharedAudio(meeting, file) {
  if (!await requireCollabUser()) return;
  toast('正在下載錄音…');
  const blob = await fileBlob(meeting.id, file.id);
  const f = new File([blob], file.name || '錄音', { type: file.mime || blob.type || 'application/octet-stream' });
  let local = (await projects.list()).find(p => p.serverId === meeting.id && !p.sample);
  if (!local) {
    local = await projects.create({
      name: meeting.title || '未命名聚會', date: meeting.date || todayLocal(), type: meeting.type || 'message',
      note: meeting.note || '', content: meeting.content || '',
    });
    local.serverId = meeting.id;
    local.collab = !!meeting.public;
    local.serverMine = !!meeting.mine;
    await projects.save(local);
  }
  window.__pendingAudio = f;
  window.__pendingAudioNote = `公開協作錄音，上傳者 ${file.uploaderName || '使用者'}，${fmtStamp(file.createdAt)}`;
  const to = `#/p/${local.id}/audio`;
  if (location.hash === to) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = to;
}

function fileLists(m, { onChange, upload = true, onAttach = null } = {}) {
  const audios = (m.files || []).filter(f => f.kind === 'audio');
  const photos = (m.files || []).filter(f => f.kind === 'photo');
  const status = h('div.hint');
  const audioInput = h('input', { type: 'file', accept: AUDIO_ACCEPT, multiple: true, hidden: true });
  const photoInput = h('input', { type: 'file', accept: PHOTO_ACCEPT, multiple: true, hidden: true });
  async function send(list, kind) {
    if (!list.length) return;
    try {
      for (const file of list) {
        await uploadMeetingFile(m.id, file, kind, t => { status.textContent = t; });
      }
      status.textContent = '';
      toast('已上傳');
      onChange && onChange();
    } catch (e) { status.textContent = ''; toast(e.message, 'err'); }
  }
  audioInput.onchange = () => { const fs = [...audioInput.files]; audioInput.value = ''; send(fs, 'audio'); };
  photoInput.onchange = () => { const fs = [...photoInput.files]; photoInput.value = ''; send(fs, 'photo'); };
  const remove = async f => {
    const ok = await modal('刪除' + kindLabel(f.kind), h('p', null, '確定刪除「', f.name || kindLabel(f.kind), '」？'), [['取消', false], ['刪除', true, 'primary']]);
    if (!ok) return;
    try { await api('/meetings/' + encodeURIComponent(m.id) + '/files/' + encodeURIComponent(f.id), { method: 'DELETE' }); toast('已刪除'); onChange && onChange(); }
    catch (e) { toast(e.message, 'err'); }
  };
  const gallery = h('div.gallery');
  photos.forEach(f => {
    const fig = h('figure', null,
      h('button.thumbbtn', { type: 'button', onclick: () => enlarge(m.id, f).catch(e => toast(e.message, 'err')) }, '載入預覽'),
      h('figcaption', null, h('b', null, f.name || '照片'), h('span.muted', null, uploaderLine(f))),
      h('div.row.wrap', null,
        onAttach ? h('button.btn.sm.primary', { type: 'button', onclick: () => onAttach(f).catch(e => toast(e.message, 'err')) }, '加入附圖') : null,
        h('button.btn.sm', { type: 'button', onclick: () => downloadSaved(m.id, f).catch(e => toast(e.message, 'err')) }, '下載'),
        h('button.link.danger', { type: 'button', onclick: () => remove(f) }, '刪除')));
    gallery.append(fig);
    fileBlob(m.id, f.id).then(blob => {
      const img = h('img', { src: blobUrl(blob), alt: f.name || '照片' });
      const btn = fig.querySelector('.thumbbtn');
      btn.replaceChildren(img);
    }).catch(() => { const btn = fig.querySelector('.thumbbtn'); if (btn) btn.textContent = '無法預覽，請下載'; });
  });
  return h('div', null,
    upload ? h('div.row.wrap', null,
      h('button.btn.sm.primary', { type: 'button', onclick: () => audioInput.click() }, '上傳錄音'), audioInput,
      h('button.btn.sm', { type: 'button', onclick: () => photoInput.click() }, '上傳照片'), photoInput) : null,
    status,
    h('h3.sec', null, upload ? '錄音' : '一起配搭的人分享的錄音'),
    audios.length ? h('div.filelist', null, audios.map(f => h('div.filerow', null,
      h('div', null, h('b', null, f.name || '錄音'), h('div.muted', null, uploaderLine(f))),
      h('div.row.wrap', null,
        h('button.btn.sm.primary', { type: 'button', onclick: () => importSharedAudio(m, f).catch(e => toast(e.message, 'err')) }, '用這段錄音整理'),
        h('button.btn.sm', { type: 'button', onclick: () => downloadSaved(m.id, f).catch(e => toast(e.message, 'err')) }, '下載'),
        h('button.link.danger', { type: 'button', onclick: () => remove(f) }, '刪除'))))) : h('p.hint', null, upload ? '還沒有錄音。可以分段上傳，整理時會沿用現有的逐字稿流程。' : '還沒有。在下面第 1 步「錄音」錄好或選好的錄音，會自動分享到這裏。'),
    h('h3.sec', null, upload ? '照片' : '一起配搭的人分享的照片'),
    photos.length ? gallery : h('p.hint', null, upload ? '還沒有照片。可以上傳簡報、筆記、黑板或聚會現場的照片，點一下可以放大。' : '還沒有。在下面「黑板與圖表照片」或第 3 步「綱要」上傳的照片，會自動分享到這裏；按「加入附圖」可把別人分享的照片附到你的記錄裏。'));
}

export function projectCollabCard(p) {
  const ownerToggle = !p.serverId || p.serverMine !== false;
  const mode = p.webPublished || p.webIntent ? 'web' : p.collab ? 'collab' : 'private';
  const share = ownerToggle ? shareField({ mode, alsoCollab: !!(mode === 'web' && p.collab) }) : null;
  const note = h('textarea.inp', { rows: 2, value: p.note || '', placeholder: '給一起配搭的人看的備註' });
  const content = h('textarea.inp', { rows: 4, value: p.content || '', placeholder: '共同筆記。已核准的使用者都可以改。' });
  const files = h('div');
  const saveText = async () => {
    p.note = note.value.trim();
    p.content = content.value.trim();
    await projects.save(p);
    if (p.serverId) { await pushMeta(p); toast('已儲存'); }
    else toast('已存在這台裝置');
  };
  const apply = async () => {
    const next = share.get();
    if (next.mode === 'private' && (p.collab || p.webPublished)) {
      const ok = await modal('改為只給自己參看', '免登入的公開頁會下架。若目前有公開協作，其他使用者也會看不到。已上傳的檔案仍保留給你和管理者。', [['返回', false], ['只給自己', true, 'primary']]);
      if (!ok) return;
    } else if (next.mode === 'collab' && p.webPublished) {
      const ok = await modal('改為公開協作', '免登入的公開閱讀頁會下架。已登入且已核准的成員仍可一起編輯。', [['返回', false], ['改為公開協作', true, 'primary']]);
      if (!ok) return;
    }
    try {
      const ok = await applyShareMode(p, next);
      if (!ok) return;
      toast('已更新分享方式');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    } catch (e) { toast(e.message, 'err'); }
  };
  const reloadFiles = () => { if (p.serverId) fill(p.serverId); };
  function fill(id) {
    files.replaceChildren(h('p.hint', null, '載入錄音與照片…'));
    api('/meetings/' + encodeURIComponent(id)).then(m => {
      p._files = m.files || [];
      files.replaceChildren(fileLists(m, { onChange: reloadFiles, upload: false, onAttach: async f => {
        const blob = await fileBlob(m.id, f.id);
        await addPhoto(p, new File([blob], f.name || '照片', { type: blob.type || 'image/jpeg' }));
        await projects.save(p); toast('已加入下方的「黑板與圖表照片」，匯出時會附上');
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      } }));
    }).catch(e => files.replaceChildren(h('p.hint', null, e.message)));
  }
  if (p.serverId && currentUser() && currentUser().status === 'approved') fill(p.serverId);
  const link = p.webPublished && p.serverId ? ('page.html?id=' + encodeURIComponent(p.serverId)) : '';
  return h('section.card', null,
    h('h2.sec.m0', null, '誰可以看見'),
    ownerToggle ? share.box : h('p', null, h('span.chip.ok', null, '公開協作'), ' 這場聚會由 ', p._ownerName || '建立者', ' 開放，你可以直接一起編輯。'),
    link ? h('p', null, h('a', { href: link, target: '_blank', rel: 'noopener' }, '開啟公開閱讀頁')) : (p.webIntent ? h('p.hint', null, '已選擇公開發佈。內容整理好後，在下面匯出區按「發佈為網頁」，就會出現在公開列表。') : null),
    h('div.row.wrap', null,
      ownerToggle ? h('button.btn.sm.primary', { type: 'button', onclick: apply }, '套用分享方式') : null,
      link && ownerToggle ? h('button.btn.sm', { type: 'button', onclick: async () => {
        const ok = await modal('取消發佈', '下架後，免登入的訪客看不到這頁。若公開協作仍開啟，已登入的成員還是可以一起編輯。', [['返回', false], ['下架', true, 'primary']]);
        if (!ok) return;
        try { await unpublishPage(p); p.webIntent = false; await projects.save(p); toast('已下架公開網頁'); window.dispatchEvent(new HashChangeEvent('hashchange')); }
        catch (e) { toast(e.message, 'err'); }
      } }, '取消發佈') : null),
    h('label.fld', null, h('span', null, '備註'), note),
    h('label.fld', null, h('span', null, '共同筆記'), content),
    h('div.row.wrap', null, h('button.btn.sm', { type: 'button', onclick: () => saveText().catch(e => toast(e.message, 'err')) }, p.serverId ? '儲存備註與筆記' : '儲存備註')),
    p.serverId ? files : null);
}

export async function publicSection() {
  const head = h('h2.sec', null, '公開協作');
  const u = currentUser();
  if (!u || u.status !== 'approved') {
    return h('section', null, head, h('p.hint', null, '登入並經管理者核准後，可以看見公開協作的聚會。這份清單與只存在這台裝置的私人聚會分開。'));
  }
  let meetings = [];
  try { meetings = (await api('/meetings/public')).meetings || []; }
  catch (e) { return h('section', null, head, h('p.hint', null, '公開協作清單暫時讀不到：' + e.message)); }
  const cards = meetings.length ? h('div.plist', null, meetings.map(m => h('a.pcard', { href: '#/c/' + encodeURIComponent(m.id) },
    h('div.pc-top', null, h('b', null, m.title || '未命名聚會'), h('span.muted', null, `${m.date || '未填日期'}・${m.type === 'meeting' ? '交通會議' : '聚會信息'}`)),
    h('div.chips', null,
      h('span.chip.ok', null, '公開協作'),
      m.mine ? h('span.chip', null, '我建立的') : h('span.chip', null, m.ownerName || '其他使用者'),
      h('span.chip', null, `錄音 ${m.audioCount || 0}`),
      h('span.chip', null, `照片 ${m.photoCount || 0}`)),
    h('div.pc-next', null, '打開並一起協作 ›')))) : h('p.hint', null, '目前沒有公開協作的聚會。');
  return h('section', null, head,
    h('p.hint', null, '這裡是已開放公開協作的聚會，與上方只在這台裝置的私人聚會分開。已登入且已核准的使用者都可以查看、修改基本資料與筆記，並上傳錄音、照片。'),
    cards);
}

export async function viewCollab(id, el) {
  el.replaceChildren(h('p.hint', null, '載入中…'));
  let m;
  try { m = await api('/meetings/' + encodeURIComponent(id)); }
  catch (e) {
    el.replaceChildren(h('a.back', { href: '#/' }, '‹ 我的聚會'), h('div.notice.warn', null, e.status === 401 ? '請先登入。' : e.message));
    return;
  }
  const title = h('input.inp', { value: m.title || '' });
  const date = h('input.inp', { type: 'date', value: m.date || '' });
  const type = h('select.inp', null,
    h('option', { value: 'message', selected: m.type !== 'meeting' }, '聚會信息（一位講者）'),
    h('option', { value: 'meeting', selected: m.type === 'meeting' }, '交通會議（多人發言）'));
  const note = h('textarea.inp', { rows: 2, value: m.note || '' });
  const content = h('textarea.inp', { rows: 5, value: m.content || '' });
  const pub = h('input', { type: 'checkbox', checked: !!m.public });
  const filesHost = h('div');
  const paintFiles = meeting => filesHost.replaceChildren(fileLists(meeting, { onChange: reload }));
  async function reload() {
    m = await api('/meetings/' + encodeURIComponent(id));
    paintFiles(m);
  }
  async function save() {
    const body = { title: title.value.trim() || '未命名聚會', date: date.value, type: type.value, note: note.value.trim(), content: content.value.trim() };
    if (m.mine) body.public = pub.checked;
    m = await api('/meetings/' + encodeURIComponent(id), { method: 'PATCH', body });
    toast('已儲存');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  }
  pub.onchange = async () => {
    if (!m.mine) { pub.checked = !!m.public; return; }
    if (!pub.checked) {
      const ok = await modal('取消公開協作', '取消後，其他使用者將看不到這場聚會。已上傳的錄音與照片會保留。', [['返回', false], ['取消公開協作', true, 'primary']]);
      if (!ok) { pub.checked = true; return; }
    }
    try { await save(); }
    catch (e) { pub.checked = !!m.public; toast(e.message, 'err'); }
  };
  const locals = (await projects.list()).filter(p => p.serverId === m.id && !p.sample);
  paintFiles(m);
  el.replaceChildren(
    h('a.back', { href: '#/' }, '‹ 我的聚會'),
    h('div.phead', null, h('h1.ptitle', null, m.title || '未命名聚會'),
      h('span.pmeta', null, `${m.date || '未填日期'}・${m.type === 'meeting' ? '交通會議' : '聚會信息'}・`, m.mine ? '我建立的' : (m.ownerName || '其他使用者'))),
    h('section.card', null,
      h('h2.sec.m0', null, '誰可以看見'),
      h('p', null,
        m.public ? h('span.chip.ok', null, '公開協作') : h('span.chip', null, '未開協作'),
        m.webPublished ? h('span.chip.ok', null, '公開發佈頁面') : h('span.chip', null, '未發佈網頁')),
      m.webPublished ? h('p', null, h('a', { href: 'page.html?id=' + encodeURIComponent(m.id), target: '_blank', rel: 'noopener' }, '開啟公開閱讀頁')) : h('p.hint', null, '免登入閱讀頁要在這台裝置打開聚會，於匯出區按「發佈為網頁」。'),
      m.mine ? h('label.tog', null, pub, ' 公開協作（需登入）') : h('p.hint', null, '這場聚會已開放公開協作。你可以修改基本資料、筆記，並上傳錄音與照片。取消公開協作、下架或刪除整場聚會，由建立者或管理者處理。'),
      m.mine && m.webPublished ? h('button.btn.sm', { type: 'button', onclick: async () => {
        const ok = await modal('取消發佈', '下架後，免登入的訪客看不到這頁。公開協作不會因此關閉。', [['返回', false], ['下架', true, 'primary']]);
        if (!ok) return;
        try {
          await api('/meetings/' + encodeURIComponent(m.id) + '/page', { method: 'DELETE' });
          toast('已下架');
          window.dispatchEvent(new HashChangeEvent('hashchange'));
        } catch (e) { toast(e.message, 'err'); }
      } }, '取消發佈網頁') : null,
      h('div.startgrid', null,
        h('label.fld', null, h('span', null, '名稱'), title),
        h('label.fld', null, h('span', null, '日期'), date),
        h('label.fld', null, h('span', null, '類型'), type)),
      h('label.fld', null, h('span', null, '備註'), note),
      h('label.fld', null, h('span', null, '共同筆記'), content),
      h('div.row.wrap', null,
        h('button.btn.primary', { type: 'button', onclick: () => save().catch(e => toast(e.message, 'err')) }, '儲存'),
        locals[0] ? h('a.btn', { href: `#/p/${locals[0].id}/audio` }, '在這台裝置繼續整理') : null)),
    h('section.card', null,
      h('h2.sec.m0', null, '一起上傳'),
      h('p.hint', null, '錄音可以分段上傳。按「用這段錄音整理」會下載到這台裝置，接著走原本的降噪、逐字與整理流程，並標出上傳者與時間。照片可預覽、放大與下載。'),
      filesHost));
}
