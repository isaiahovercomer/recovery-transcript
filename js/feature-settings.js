// 0.51.0：按需載入的功能模組（settings）
import { currentUser, unlink, loadMe, logout } from './auth.js';
import { h, confirmBox, toast, withBusy } from './ui.js';
import { loginButtons, PROVIDER_NAME, route, promptLineFriend, main, storageHintEl } from './app.js';
import { settings, blobs } from './store.js';
import { clearLocalCaches, MODEL_CACHE } from './local-cache.js';
import { dfnClearCheckpoints } from './dfn.js';
import { discardRecording, recording } from './recorder.js';
import { readTrace, clearTrace } from './trace.js';
import { VERSION } from './version.js';
import { forceUpdate } from './update-banner.js';

function accountCard() {
  const u = currentUser();
  if (!u) return h('div.card', null, h('h2.sec.m0', null, '登入'),
    h('p.hint', null, '用 Google 或 LINE 登入。第一次登入後要等管理者核准；之後在任何裝置登入同一個帳號都能用，不必貼金鑰、也不必選模型。'),
    loginButtons());
  const st = { approved: h('span.chip.ok', null, '已核准'), pending: h('span.chip', null, '等待核准'), disabled: h('span.chip', null, '已停用') }[u.status];
  const linked = new Set(u.identities.map(i => i.provider));
  const missing = ['google', 'line'].filter(p => !linked.has(p));
  return h('div.card', null, h('h2.sec.m0', null, '我的帳號'),
    h('div.row.wrap', null, u.picture ? h('img.avatar', { src: u.picture, alt: '', referrerpolicy: 'no-referrer' }) : h('span.avatar.avatar-initial', { 'aria-hidden': 'true' }, (u.name || '用').slice(0, 1)), h('b', null, u.name), st, u.role === 'admin' ? h('span.chip.ok', null, '管理者') : null),
    h('ul.tl', null, u.identities.map(i => h('li', null, `${PROVIDER_NAME[i.provider] || i.provider}：${i.name || ''}${i.email ? '（' + i.email + '）' : ''}　`,
      u.identities.length > 1 ? h('button.link.danger', { type: 'button', onclick: async () => { if (await confirmBox('解除綁定？', `之後就不能用 ${PROVIDER_NAME[i.provider]} 登入這個帳號。`, '解除', { danger: true })) { try { await unlink(i.provider); route(); } catch (e) { toast(e.message, 'err'); } } } }, '解除綁定') : null))),
    missing.length ? h('div', null, h('p.hint', null, `把 ${missing.map(p => PROVIDER_NAME[p]).join('、')} 帳號也綁上來，之後用哪一個登入都是同一個人：`), loginButtons({ link: true })) : null,
    u.status === 'pending' ? h('p.hint', null, '已送出申請，管理者核准後就能使用。', h('button.link', { type: 'button', onclick: () => loadMe(true).then(route) }, '重新檢查')) : null,
    u.quota && u.status === 'approved' ? h('p.hint', null, `本月全體額度已用 ${u.quota.percent}%`) : null,
    linked.has('line') ? h('p.hint', null, '逐字稿做完會用 LINE 官方帳號通知你（要先加好友）。',
      h('button.link', { type: 'button', onclick: () => promptLineFriend({ force: true }) }, '加官方帳號好友')) : null,
    h('div.row.wrap', null,
      u.role === 'admin' ? h('a.btn.primary', { href: 'admin.html' }, '開啟管理後台') : null,
      h('button.btn.sm.danger', { type: 'button', onclick: async () => { await logout(); route(); } }, '登出')));
}

/* ================= 設定 ================= */
function viewSettings() {
  const s = settings.get(); const el = main(); el.replaceChildren();
  const fld = (label, input, hint) => h('label.fld', null, h('span', null, label), input, hint ? h('small.hint', null, hint) : null);
  const inp = (path, opts = {}) => {
    const get = () => path.split('.').reduce((o, k) => o[k], settings.get());
    const e = opts.options ? h('select.inp', null, opts.options.map(([v, t]) => h('option', { value: v, selected: String(get()) === String(v) }, t)))
      : h('input.inp', { type: opts.type || 'text', value: get(), placeholder: opts.ph || '' });
    e.addEventListener('change', () => {
      const v = opts.type === 'checkbox' ? e.checked : opts.type === 'number' ? +e.value : e.value.trim();
      const patch = {}; let o = patch; const ks = path.split('.');
      ks.slice(0, -1).forEach(k => { o[k] = {}; o = o[k]; }); o[ks[ks.length - 1]] = v;
      settings.set(patch); toast('已儲存');
    });
    if (opts.type === 'checkbox') e.checked = get();
    return e;
  };
  el.append(
    h('h1.pagetitle', null, '設定'),
    accountCard(),
    h('div.card', null, h('h2.sec.m0', null, '這台裝置的儲存空間'), storageHintEl(),
      h('p.hint', null, '聚會、錄音與照片會存在這台瀏覽器。空間不夠時，請先匯出重要稿件，再到「我的聚會」刪除舊場次。'),
      h('div.row.wrap', null, h('button.btn', { type: 'button', onclick: async ev => {
        const ok = await confirmBox('清理本機快取／暫存？', '會清掉降噪模型快取與尚未完成的錄音暫存，下次使用時會重新下載模型。已儲存的聚會與稿件不會刪除。', '清理');
        if (!ok) return;
        await withBusy(ev.currentTarget, '正在清理…', async () => {
          const r = await clearLocalCaches({
            cachesApi: typeof caches !== 'undefined' ? caches : null,
            listBlobKeys: () => blobs.keys(),
            removeBlob: k => blobs.remove(k),
            clearDfnCheckpoints: dfnClearCheckpoints,
            discardUnfinished: () => discardRecording(),
            recordingActive: () => !!recording(),
            modelCache: MODEL_CACHE,
          });
          if (r.skippedRecording) toast('已清理模型快取與降噪暫存；目前正在錄音，未完成錄音暫存先保留');
          else toast('已清理本機快取與暫存');
        });
      } }, '清理本機快取／暫存'))),
    h('div.card', null, h('h2.sec.m0', null, '錄音'),
      fld('每段長度（分鐘）', inp('chunkMin', { type: 'number' }), '建議 8～10 分鐘（較不容易出現長段幻覺）；會議模式也不建議超過 15 分鐘'),
      fld('我的自訂詞彙（人名、地名、書名，每行一個）', (() => { const t = h('textarea.inp', { rows: 3, value: s.vocabExtra }); t.onchange = () => { settings.set({ vocabExtra: t.value }); toast('已儲存'); }; return t; })(),
        '已內建約 980 個職事常用詞（取自歷年特會綱目、信息與晨興聖言），管理者也可以加共用詞彙；這裏只要補充你自己常遇到的特別詞。只存在這台裝置。')),
    h('div.card', null, h('h2.sec.m0', null, '用字與格式'),
      h('label.tog', null, inp('wording', { type: 'checkbox' }), ' 套用職事用字規則（裏、着、祂、甚麼、召會、喫、作、彀…）'),
      h('label.tog', null, inp('autoQuotes', { type: 'checkbox' }), ' 逐字稿每一段都做好後，自動核對宣讀的書報（吻合度高的直接採用出版原文，其餘維持口述；口述原文都保留，可還原）'),
      fld('書報引文的引號', inp('quoteMark', { options: [['『』', '『』（台灣雙引號）'], ['“”', '“ ”']] })),
      fld('書名', inp('bookMark', { options: [['《》', '加《》'], ['none', '不加（官方綱目寫法）']] })),
      fld('紙張', inp('paper', { options: [['A4', 'A4'], ['Letter', 'Letter（官方綱目）']] })),
      fld('內文中文字型（Word）', inp('fontBody'), '官方綱目用華康中明體；沒有安裝時 Word 會自動替代'),
      fld('標題字型（Word）', inp('fontTitle')),
      fld('逐字稿顏色', inp('colors.transcript', { type: 'color' })), fld('經文顏色', inp('colors.verse', { type: 'color' }))),
    diagCard(),
  );
  const grid = h('div.settings-grid');
  [...el.querySelectorAll(':scope > .card')].forEach(card => grid.append(card));
  el.append(grid);
}
/** 診斷：目前版本、離線外殼版本與最近的選檔／上傳紀錄；選檔沒反應時可回報這裏的內容，或一鍵強制更新 */
function diagCard() {
  const pre = h('div.hint.diagnostic-data', { role: 'status', tabindex: '0' }, '讀取中…');
  let diagnosticText = '';
  const refresh = async () => {
    let shell = '無';
    try { shell = (await caches.keys()).filter(k => k.startsWith('shell-')).join('、') || '無'; } catch { /* 略過 */ }
    let sw = '無';
    try { const r = await navigator.serviceWorker.getRegistration(); sw = r ? (r.active ? '已啟用' : '安裝中') + (r.waiting ? '（有新版等待）' : '') : '未註冊'; } catch { /* 略過 */ }
    const lines = readTrace();
    diagnosticText = `程式版本：${VERSION}\n離線外殼：${shell}\nService Worker：${sw}\n瀏覽器：${navigator.userAgent}\n\n最近操作紀錄：\n${lines.length ? lines.join('\n') : '（尚無）'}`;
    pre.replaceChildren(h('dl', null, ...[['程式版本', VERSION], ['離線外殼', shell], ['Service Worker', sw], ['瀏覽器', navigator.userAgent]].flatMap(([label, value]) => [h('dt', null, label), h('dd', null, value)])), h('div.diag-log', null, h('b', null, '最近操作紀錄'), h('div', null, lines.length ? lines.join('\n') : '（尚無）')));
  };
  refresh();
  return h('div.card', null, h('h2.sec.m0', null, '診斷'),
    h('p.hint', null, '選檔、拖放或上傳沒反應時，先按「強制更新到最新版」；仍有問題，把下面的內容貼給管理者。'),
    pre,
    h('div.row.wrap', null,
      h('button.btn.primary', { type: 'button', onclick: () => forceUpdate('manual') }, '強制更新到最新版'),
      h('button.btn', { type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(diagnosticText); toast('已複製'); } catch { toast('無法複製，請手動選取', 'err'); } } }, '複製內容'),
      h('button.btn.danger', { type: 'button', onclick: () => { clearTrace(); refresh(); } }, '清除紀錄')));
}
export { viewSettings };
