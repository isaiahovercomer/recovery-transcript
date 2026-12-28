// 「會議範本」頁（0.32.0）：列出我的、共用、官方範本；建立、修改、刪除、申請共用、複製成我的；
// 用樣本（貼上文字、PDF、Word、網址、我的會議）由 AI 產生範本，核對欄位、試產後存成新版本。
import { copyTemplate } from './template-copy.js';
import { h, toast, modal, confirmBox, withBusy, loadingEl } from './ui.js';
import { api, currentUser, session } from './auth.js';
import { settings, projects } from './store.js';
import { generate, generateJSON } from './gemini.js';
import { P } from './prompts.js';
import { normalizeChinese, loadOpenCC } from './text.js';
import { docxText } from './docx-read.js';
import { textFromPdf, urlField } from './source.js';
import { fullText } from './audio.js';
import { friendlyWithReason } from './friendly-error.js';
import { addExamples } from './template-add-example.js';
import { listTemplates, clearTemplateCache, templateLabel } from './template-ui.js';
import { OFFICIAL_SEEDS } from './template-seed.js';
import { normalizeTemplateDraft, combineSamples, templateGenPrompt, previewInfo, PREVIEW_CHARS, linesToList, listToLines,
  citeLabel, HEADER_KEYS, HEADER_KEY_ZH, KNOWN_APPENDICES, DRAFT_LIMITS, parseFrom, templateRevRows, minutesTitleWording } from './template-schema.js';
import { shareState, sampleKind, isQuotaStop, canStartAi, PRELOAD_KEY } from './template-builder-logic.js';

const draftKey = id => 'rt.tplDraft.' + (id || 'new');

/** 沒登入或還沒核准：說清楚，給登入入口 */
function gate(el) {
  const u = currentUser();
  if (u && u.status === 'approved') return true;
  if (!u && session.get()) return true;   // 有登入但暫時連不上：讓後端回原因
  el.replaceChildren(h('div.card', null, h('h2', { role: 'heading', 'aria-level': '1' }, '會議範本'),
    h('p', null, !u ? '建立與管理會議記錄範本要先用 Google 或 LINE 登入，並等管理者核准。' : u.status === 'disabled' ? '你的帳號已被停用，請聯絡管理者。' : '已收到你的申請，管理者核准後就能建立範本。'),
    h('p.hint', null, '不登入也能在開新的交通會議時選用內建的官方範本「' + OFFICIAL_SEEDS.map(s => s.name).join('、') + '」。'),
    !u ? h('a.btn.primary', { href: '#/settings' }, '前往登入') : null));
  return false;
}

// 0.37.0：版本紀錄「看內容」顯示退回時會還原的全部內容（以前只列常設議題和規則）
function revContent(rev) {
  return h('div.tpl-rev', null,
    h('p.hint', null, '按「退回這一版」會把範本名稱和下面每一項都換回這一版；分類和說明不會變。'),
    ...templateRevRows(rev).map(r => h('div.tpl-rev-row', null, h('b', null, r.label),
      r.empty ? h('span.hint', null, '（未填）') : r.items.length ? h('ul', null, ...r.items.map(x => h('li', null, x))) : h('p', { style: 'white-space:pre-wrap;margin:.2em 0' }, r.text))));
}

export async function viewTemplates(el, sub) {
  if (!gate(el)) return;
  if (sub) return viewBuilder(el, sub === 'new' ? '' : decodeURIComponent(sub));
  el.replaceChildren(loadingEl('正在載入範本…'));
  let list;
  try { list = await listTemplates({ force: true }); }
  catch (e) { el.replaceChildren(h('div.card', null, h('p', null, '載入範本失敗：' + friendlyWithReason(e)))); return; }
  const mine = list.filter(t => t.mine && t.scope !== 'official');
  const shared = list.filter(t => !t.mine && t.scope === 'shared');
  const official = list.filter(t => t.scope === 'official');

  const card = t => {
    const st = shareState(t);
    const btns = [];
    if (t.editable) btns.push(h('a.btn.sm', { href: '#/templates/' + encodeURIComponent(t.id) }, '編輯'));
    else btns.push(h('a.btn.sm', { href: '#/templates/' + encodeURIComponent(t.id) }, '查看'));
    if (!t.mine || t.scope === 'official') btns.push(h('button.btn.sm', { type: 'button', onclick: e => withBusy(e.currentTarget, '正在複製…', () => duplicate(t)) }, '複製成我的'));
    if (t.mine && t.scope === 'own') btns.push(h('button.btn.sm', { type: 'button', onclick: e => withBusy(e.currentTarget, '正在送出…', () => requestShare(t)) }, t.shareStatus === 'rejected' ? '重新申請共用' : '申請共用'));
    if (t.mine && t.scope === 'shared') btns.push(h('button.btn.sm', { type: 'button', onclick: e => withBusy(e.currentTarget, '正在處理…', () => unshare(t)) }, t.shareStatus === 'pending' ? '撤回共用申請' : '取消共用'));
    if (t.mine && t.scope !== 'official') btns.push(h('button.btn.sm.danger', { type: 'button', onclick: () => removeOwn(t) }, '刪除'));
    return h('div.tpl-card', { 'data-id': t.id },
      h('div.tpl-card-head', null, h('b', null, t.name), h('span.tpl-tag.' + st.cls, null, st.text)),
      h('small.hint', null, [t.category, t.owner && t.owner.name && !t.mine ? '建立者：' + t.owner.name : '', '第 ' + (t.rev || 1) + ' 版'].filter(Boolean).join('　')),
      t.description ? h('p.tpl-desc', null, t.description) : null,
      t.shareStatus === 'rejected' && t.shareNote ? h('p.hint', null, '退回原因：' + t.shareNote) : null,
      h('div.row.wrap', null, btns));
  };
  const section = (title, items, empty) => h('div.card', null, h('h3', null, title),
    items.length ? h('div.tpl-grid', null, items.map(card)) : h('p.hint', null, empty));

  el.replaceChildren(
    h('div.card', null, h('h2', { role: 'heading', 'aria-level': '1' }, '會議範本'),
      h('p', null, '範本決定 AI 怎麼把交通會議的逐字稿整理成紀要：表頭、常設議題、用字、附錄與各種寫法。開新的交通會議時可以選用。'),
      h('div.row.wrap', null, h('a.btn.primary', { href: '#/templates/new', id: 'tpl-new' }, '建立新範本')),
      h('small.hint', null, '自己建立的範本只有自己看得到；要給所有人用，按「申請共用」，管理者核准後才會出現在別人的清單。')),
    list.stale ? h('div.notice.warn', { role: 'status' }, h('p.m0', null, '暫時連不上後端，下面只列出內建的官方範本' + (list.length > OFFICIAL_SEEDS.length ? '和上次載入的清單' : '') + '，你的範本沒有不見。'),
      h('button.btn.sm', { type: 'button', onclick: () => viewTemplates(el) }, '重新載入')) : null,
    section('我的範本', mine, '還沒有自己的範本。可以按「建立新範本」，或把下面的範本「複製成我的」再修改。'),
    section('共用範本', shared, '目前沒有別人共用的範本。'),
    section('官方範本', official, '沒有官方範本。'));

  async function duplicate(t) {
    const d = await copyTemplate(t, { max: DRAFT_LIMITS.name });
    clearTemplateCache();
    toast('已複製成我的範本');
    location.hash = '#/templates/' + encodeURIComponent(d.template.id);
  }
  async function requestShare(t) {
    if (!await confirmBox('申請共用？', `「${t.name}」送給管理者核准後，所有核准的使用者都能選用。核准前只有你看得到；之後你再修改，要重新核准。`, '送出申請')) return;
    await api('/templates/' + encodeURIComponent(t.id) + '/share', { method: 'POST', body: {} });
    clearTemplateCache(); toast(currentUser() && currentUser().role === 'admin' ? '已共用' : '已送出，等管理者核准'); viewTemplates(el);
  }
  async function unshare(t) {
    await api('/templates/' + encodeURIComponent(t.id) + '/unshare', { method: 'POST', body: {} });
    clearTemplateCache(); toast('已改回只有自己用'); viewTemplates(el);
  }
  async function removeOwn(t) {
    if (!await confirmBox('刪除這個範本？', `刪除「${t.name}」後，開新會議時就選不到它；已經套用過的會議保留當時的格式，不受影響。`, '刪除', { danger: true })) return;
    try {
      await api('/templates/' + encodeURIComponent(t.id) + '/archive', { method: 'POST', body: {} });
      clearTemplateCache(); toast('已刪除'); viewTemplates(el);
    } catch (e) { toast('刪除失敗：' + friendlyWithReason(e), 'err'); }
  }
}

/* ---------------- 建立／修改範本 ---------------- */
/** 0.35.0：「共用時也參考範例」開關（預設關）。關：只有擁有者與管理者產生記錄時參考範例；開：別人用這個範本時也參考（原文不給他們看） */
function shareExamplesToggle(tpl) {
  const cb = h('input', { type: 'checkbox', id: 'tpl-share-examples', checked: !!tpl.shareExamples });
  const note = h('small.hint', null, tpl.shareExamples ? '已打開：別人用這個範本產生記錄時，AI 也會參考你的定稿範例。' : '目前關閉：只有你（和管理者）產生記錄時會參考範例。');
  cb.addEventListener('change', async () => {
    const on = cb.checked;
    if (on && !await confirmBox('共用時也參考範例？', '打開後，別人用這個範本（共用或官方）產生記錄時，AI 也會參考你的定稿範例，讓格式和用語更一致。範例原文不會給他們看，但範例可能含健康、私事等內容，AI 寫出的記錄有可能帶到片段。確定可以再打開。', '打開')) { cb.checked = false; return; }
    cb.disabled = true;
    try {
      const d = await api('/templates/' + encodeURIComponent(tpl.id) + '/share-examples', { method: 'POST', body: { on } });
      tpl.shareExamples = !!(d && d.template && d.template.shareExamples);
      cb.checked = tpl.shareExamples;
      note.textContent = tpl.shareExamples ? '已打開：別人用這個範本產生記錄時，AI 也會參考你的定稿範例。' : '目前關閉：只有你（和管理者）產生記錄時會參考範例。';
      clearTemplateCache();
      toast(tpl.shareExamples ? '已打開「共用時也參考範例」' : '已關閉「共用時也參考範例」');
    } catch (e) { cb.checked = !on; toast('設定沒有存好：' + friendlyWithReason(e), 'err'); }
    finally { cb.disabled = false; }
  });
  return h('div.share-ex', null, h('label.learn-item', null, cb, h('span', null, h('b', null, '共用時也參考範例'), note)));
}

async function viewBuilder(el, id) {
  el.replaceChildren(loadingEl('正在準備範本…'));
  let tpl = null;
  if (id) {
    try { tpl = (await api('/templates/' + encodeURIComponent(id))).template; }
    catch (e) {
      const seed = OFFICIAL_SEEDS.find(s => s.id === id);
      if (!seed) { el.replaceChildren(h('div.card', null, h('p', null, '找不到這個範本：' + friendlyWithReason(e)), h('a.btn', { href: '#/templates' }, '回到範本清單'))); return; }
      tpl = { ...seed, scope: 'official', editable: false, mine: false, body: seed.body };
    }
  }
  const editable = !tpl || !!tpl.editable;
  let saved = null; try { saved = JSON.parse(sessionStorage.getItem(draftKey(id)) || 'null'); } catch {}
  // 0.34.1：草稿記下當時是第幾版；範本在別處已經改成新版時，不拿舊草稿去蓋新版（樣本保留，表單改用最新版）
  let staleDraft = false;
  if (saved && saved.draft && tpl && Number(saved.baseRev || 0) && Number(saved.baseRev) !== Number(tpl.rev)) { staleDraft = Number(saved.baseRev); saved = { samples: saved.samples }; }
  const state = {
    samples: saved && Array.isArray(saved.samples) ? saved.samples : [],
    draft: saved && saved.draft ? saved.draft : tpl ? { name: tpl.name, category: tpl.category, description: tpl.description, body: tpl.body || {} } : null,
    preview: '', warnings: [],
  };
  // 第 5 步「用這場的記錄建立新範本」帶過來的樣本
  if (!id) {
    try {
      const pre = JSON.parse(sessionStorage.getItem(PRELOAD_KEY) || 'null');
      sessionStorage.removeItem(PRELOAD_KEY);
      if (pre && pre.text && !state.samples.some(s => s.text === pre.text)) state.samples.push({ label: pre.label || '這場會議的記錄', kind: 'meeting', text: String(pre.text), transcript: String(pre.transcript || '') });
    } catch {}
  }
  // 0.34.1：直接在空白表單填的內容也記下來（以前沒有用 AI 產生過就不記，換頁回來就不見）
  if (staleDraft) setTimeout(() => toast(`這個範本已經更新到第 ${tpl.rev} 版；你先前在第 ${staleDraft} 版沒存的修改已捨棄，表單改用最新版（樣本還在）。`), 300);
  const keep = () => { try { sessionStorage.setItem(draftKey(id), JSON.stringify({ samples: state.samples, draft: collect(false) || null, baseRev: tpl ? tpl.rev : 0 })); } catch {} };

  /* 樣本 */
  const sampleList = h('div.tpl-samples');
  const drawSamples = () => {
    sampleList.replaceChildren(...(state.samples.length ? state.samples.map((s, i) => h('div.tpl-sample', null,
      h('div.row.wrap', null, h('b', null, `樣本 ${i + 1}`), h('span', null, s.label), h('small.hint', null, `${sampleKind(s.kind)}，${s.text.length.toLocaleString()} 字`),
        editable ? h('button.btn.sm', { type: 'button', onclick: () => { state.samples.splice(i, 1); drawSamples(); keep(); } }, '移除') : null),
      h('details', null, h('summary', null, '看內容'), h('pre.tpl-pre', null, s.text.slice(0, 4000) + (s.text.length > 4000 ? '\n…（以下省略）' : ''))))) : [h('p.hint', null, '還沒有樣本。可以貼上會議記錄、上傳 PDF 或 Word、貼網址，或選一場自己的會議；可以加好幾份。')]));
    drawPreviewSrc();
  };
  let sampleQueue = Promise.resolve();
  const addSample = (label, kind, text, extra = {}) => {
    const run = async () => {
      if (String(text || '').trim()) await loadOpenCC();
      return addSampleNow(label, kind, text, extra);
    };
    const p = sampleQueue.then(run, run);
    sampleQueue = p.catch(() => {});
    return p;
  };
  const addSampleNow = (label, kind, text, extra = {}) => {
    const t = normalizeChinese(String(text || ''), { wording: false }).trim();
    if (!t) { toast('這份樣本沒有可讀的文字', 'err'); return false; }
    if (state.samples.length >= DRAFT_LIMITS.samples) { toast(`最多 ${DRAFT_LIMITS.samples} 份樣本`, 'err'); return false; }
    state.samples.push({ label: String(label || '').trim() || `樣本 ${state.samples.length + 1}`, kind, text: t, ...extra });
    drawSamples(); keep(); toast(`已加入樣本 ${state.samples.length}`);
    return true;
  };
  const pasteTa = h('textarea.inp.tpl-paste', { rows: 6, placeholder: '把一份會議記錄整份貼在這裏' });
  const pasteName = h('input.inp', { type: 'text', placeholder: '例：2026/11 照顧者交通' });
  const fileInp = h('input', { type: 'file', accept: '.pdf,.docx,.doc,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain', multiple: true, hidden: true,
    onchange: async e => { const files = [...e.target.files]; e.target.value = ''; for (const f of files) await addFile(f); } });
  async function addFile(f) {
    const n = f.name || '檔案';
    try {
      if (/\.doc$/i.test(n) || f.type === 'application/msword') { await modal('舊版 Word 檔', `「${n}」是舊版 .doc，瀏覽器讀不了。請用 Word 另存成 .docx 或 PDF 再上傳。`); return; }
      if (/\.docx$/i.test(n)) { const r = await docxText(f); await addSample(n.replace(/\.docx$/i, ''), 'docx', typeof r === 'string' ? r : r.text); return; }
      if (/\.pdf$/i.test(n) || f.type === 'application/pdf') { const r = await textFromPdf(f, { prefer: 'text' }); await addSample(n.replace(/\.pdf$/i, ''), 'pdf', r.text); return; }
      if (/\.(txt|md)$/i.test(n) || (f.type || '').startsWith('text/')) { await addSample(n.replace(/\.(txt|md)$/i, ''), 'text', await f.text()); return; }
      toast(`不支援的檔案：${n}（可用 PDF、Word .docx、文字檔）`, 'err');
    } catch (e) { toast(`讀不到「${n}」：` + friendlyWithReason(e), 'err'); }
  }
  const url = urlField({ placeholder: '會議記錄的網頁、PDF 或文字檔網址', hint: '由後端抓取公開網址（不接受內網或本機位址）。',
    onSubmit: async u => {
      const got = await api('/ingest/url', { method: 'POST', body: { url: u } });
      let text = got.text || '';
      if (got.kind === 'pdf') {
        const bin = atob(got.bytes); const arr = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        text = (await textFromPdf(new File([arr], got.filename || '文件.pdf', { type: 'application/pdf' }), { prefer: 'text' })).text;
      }
      await addSample(got.title || u, 'url', text, { url: got.sourceUrl || u });
    } });
  const meetSel = h('select.inp', { 'aria-label': '我的會議' }, h('option', { value: '' }, '載入中…'));
  let meetings = [];
  projects.list().then(all => {
    meetings = all.filter(p => p.type === 'meeting' && !p.sample && (String(p.minutes || '').trim() || fullText(p).trim()));
    meetSel.replaceChildren(h('option', { value: '' }, meetings.length ? '選一場會議' : '（還沒有可用的交通會議）'),
      ...meetings.map(p => h('option', { value: p.id }, `${p.date || ''} ${(p.meeting && p.meeting.name) || p.name}${String(p.minutes || '').trim() ? '' : '（只有逐字稿）'}`)));
    drawPreviewSrc();
  }).catch(() => meetSel.replaceChildren(h('option', { value: '' }, '（讀不到本機的會議）')));
  const addMeeting = () => {
    const p = meetings.find(x => x.id === meetSel.value);
    if (!p) return toast('請先選一場會議', 'err');
    const minutes = String(p.minutes || '').trim();
    addSample(`${p.date || ''} ${(p.meeting && p.meeting.name) || p.name}`.trim(), 'meeting', minutes || fullText(p), { transcript: fullText(p).slice(0, PREVIEW_CHARS * 2), onlyTranscript: !minutes });
  };

  const sourcesCard = h('div.card', { id: 'tpl-sources' }, h('h3', null, '1. 會議記錄樣本'),
    h('p.hint', null, '給 AI 看同一類會議的幾份記錄（越多份越準）。記錄裏的健康、私事照原樣保留。'),
    sampleList,
    editable ? [
      h('details.tpl-add', { open: !state.samples.length }, h('summary', null, '貼上文字'),
        h('label.fld', null, h('span', null, '樣本名稱'), pasteName), pasteTa,
        h('div.row.wrap', null, h('button.btn', { type: 'button', onclick: async () => { const text = pasteTa.value, name = pasteName.value; if (await addSample(name, 'text', text)) { if (pasteTa.value === text) pasteTa.value = ''; if (pasteName.value === name) pasteName.value = ''; } } }, '加入這段文字'))),
      h('details.tpl-add', null, h('summary', null, '上傳 PDF 或 Word'),
        h('div.row.wrap', null, h('button.btn', { type: 'button', onclick: () => fileInp.click() }, '選擇檔案'), fileInp),
        h('small.hint', null, '可用 PDF、Word（.docx）、文字檔，可一次選好幾個。舊版 .doc 請先另存成 .docx 或 PDF。')),
      h('details.tpl-add', null, h('summary', null, '貼上網址'), url),
      h('details.tpl-add', null, h('summary', null, '選我的會議'),
        h('div.row.wrap', null, meetSel, h('button.btn', { type: 'button', onclick: addMeeting }, '加入這場的記錄')),
        h('small.hint', null, '用這場的歸納總結當樣本；還沒產生歸納總結的，改用逐字稿。')),
    ] : null);

  /* AI 產生 */
  const genStatus = h('div.tpl-gen-status', { role: 'status' });
  const genBtn = h('button.btn.primary', { type: 'button', id: 'tpl-gen', onclick: e => withBusy(e.currentTarget, '正在由 AI 產生範本…', runGenerate) }, '由 AI 產生範本');
  const genCard = editable ? h('div.card', null, h('h3', null, '2. 由 AI 產生範本'),
    h('p.hint', null, 'AI 讀過上面的樣本，歸納出表頭、常設議題、用字與寫法規則；每一條都會註明出自哪一份樣本。產生後可以在下面逐項修改。'),
    h('div.row.wrap', null, genBtn), genStatus) : null;

  async function runGenerate() {
    if (!state.samples.length) return toast('請先加入至少一份樣本', 'err');
    const gateMsg = canStartAi(currentUser());
    if (gateMsg) { await modal('不能使用 AI', gateMsg); return; }
    if ((state.draft || formTouched()) && !await confirmBox('重新產生範本？', '會用 AI 的結果取代下面目前的欄位（包含你手動改過的地方）。', '重新產生')) return;
    const comb = combineSamples(state.samples);
    let who = '';
    genStatus.replaceChildren(h('p.hint', null, '正在分析樣本，通常要半分鐘到兩分鐘…'));
    try {
      const { data } = await generateJSON([{ text: comb.text }], {
        system: P.template({ count: comb.count, category: (state.draft && state.draft.category) || '交通會議' }),
        model: settings.get().models.analyze, thinking: 'medium', timeoutKind: 'minutes',
        onProvider: w => { who = w || who; genStatus.replaceChildren(h('p.hint', null, `正在用 ${who} 分析 ${comb.count} 份樣本…`)); },
      });
      await loadOpenCC();
      const { template, warnings } = normalizeTemplateDraft(data, { nSamples: comb.count, toTrad: s => normalizeChinese(s), sources: state.samples });
      if (tpl) { template.name = state.draft && state.draft.name || template.name; }
      state.draft = template; state.warnings = warnings;
      if (comb.cut.length) warnings.push(`樣本 ${comb.cut.join('、')} 太長，只給 AI 看了前面一部分。`);
      drawForm(); keep();
      genStatus.replaceChildren(h('p.ok', null, `已產生（${who || 'AI'}），請逐項核對，必要時按「試產」比對，再按「儲存範本」。`), warnings.length ? h('ul.hint', null, warnings.map(w => h('li', null, w))) : null);
    } catch (e) {
      genStatus.replaceChildren(h('p.err', null, isQuotaStop(e) ? 'AI 額度已用完（花費上限），已經停止，不會自動重試。請管理者調高上限或等額度重置後再按一次。' : '產生失敗：' + friendlyWithReason(e)));
    }
  }

  /* 範本欄位表單 */
  // 0.36.1：新範本還沒按過 AI 產生、但自己已經填了欄位，也要先問再取代
  const formTouched = () => !!F.name && [F.name, F.description, F.sections, F.must, F.glossary, F.numberStyle, F.roster, F.extra, F.footer].some(x => x && String(x.value || '').trim());
  const form = h('div.tpl-form');
  const fld = (label, inp, cite) => h('label.fld.wide', null, h('span', null, label, cite ? h('small.tpl-cite', null, '　' + citeLabel(cite)) : null), inp);
  let F = {};
  function drawForm() {
    const d = state.draft || { name: '', category: '交通會議', description: '', body: {} };
    const b = d.body || {};
    const ev = b.evidence || {};
    const dis = !editable;
    F = {
      name: h('input.inp', { type: 'text', value: d.name || '', maxLength: DRAFT_LIMITS.name, disabled: dis, id: 'tpl-name' }),
      category: h('input.inp', { type: 'text', value: d.category || '交通會議', maxLength: DRAFT_LIMITS.category, disabled: dis }),
      description: h('textarea.inp', { rows: 2, value: d.description || '', maxLength: DRAFT_LIMITS.description, disabled: dis }),
      titlePattern: h('input.inp', { type: 'text', value: minutesTitleWording(b.titlePattern || '{date}{name}紀要'), disabled: dis }),
      sections: h('textarea.inp', { rows: 5, value: listToLines(b.standingSections), disabled: dis }),
      must: h('textarea.inp', { rows: 4, value: listToLines(b.mustCapture), disabled: dis }),
      glossary: h('textarea.inp', { rows: 4, value: listToLines(b.glossary), disabled: dis }),
      numberStyle: h('textarea.inp', { rows: 2, value: b.numberStyle || '', disabled: dis }),
      longF: h('input', { type: 'checkbox', checked: !!b.longFellowship, disabled: dis }),
      personal: h('input', { type: 'checkbox', checked: b.recordPersonal !== false, disabled: dis }),
      appendixOther: h('textarea.inp', { rows: 2, value: listToLines((b.appendices || []).filter(a => !KNOWN_APPENDICES.includes(a))), disabled: dis, placeholder: '其他附錄，一行一個' }),
      footer: h('input.inp', { type: 'text', value: b.footer == null ? '' : b.footer, disabled: dis }),
      roster: h('textarea.inp', { rows: 3, value: listToLines((b.roster || []).map(r => typeof r === 'string' ? r : [r.name, r.unit, r.role].filter(Boolean).join('｜'))), disabled: dis, placeholder: '稱呼｜所屬｜常負責的事，一行一位' }),
      extra: h('textarea.inp', { rows: 3, value: b.extraRules || '', disabled: dis }),
      note: h('input.inp', { type: 'text', placeholder: '例：依 11 月三份記錄調整', maxLength: 300 }),
    };
    F.appx = KNOWN_APPENDICES.map(a => ({ a, el: h('input', { type: 'checkbox', checked: (b.appendices == null ? KNOWN_APPENDICES : b.appendices).includes(a), disabled: dis }) }));
    F.header = (Array.isArray(b.header) && b.header.length ? b.header : HEADER_KEYS.map(k => ({ key: k, label: HEADER_KEY_ZH[k] }))).map(x => ({ ...x }));
    F.rules = (Array.isArray(b.learnedRules) ? b.learnedRules : []).map(r => typeof r === 'string' ? { text: r, from: [], by: 'user' } : { ...r });
    const headBox = h('div.tpl-header-rows');
    // 0.37.1：自訂欄位的 key 取「還沒用過的最小 xN」；以前用列數＋1，刪掉中間一列再加會撞名，存檔時後面那欄被丟掉
    const nextCustomKey = () => { let n = 1; while (F.header.some(y => y.key === 'x' + n)) n++; return 'x' + n; };
    const drawHead = () => headBox.replaceChildren(...F.header.map((x, i) => h('div.tpl-hrow', null,
      h('select.inp', { disabled: dis, 'aria-label': '欄位', onchange: e => { x.key = e.target.value; drawHead(); keep(); } },
        [...HEADER_KEYS.map(k => h('option', { value: k, selected: x.key === k }, HEADER_KEY_ZH[k])), h('option', { value: /^x\d+$/.test(x.key) ? x.key : nextCustomKey(), selected: !HEADER_KEYS.includes(x.key) }, '其他')]),
      h('input.inp', { type: 'text', value: x.label || '', placeholder: '標籤', disabled: dis, 'aria-label': '標籤', oninput: e => { x.label = e.target.value; } }),
      h('input.inp', { type: 'text', value: x.default || '', placeholder: x.key === 'date' ? '（用會議日期）' : '每次都一樣的值', disabled: dis || x.key === 'date', 'aria-label': '預設值', oninput: e => { x.default = e.target.value; } }),
      editable ? h('button.btn.sm', { type: 'button', onclick: () => { F.header.splice(i, 1); drawHead(); keep(); } }, '移除') : null)),
      editable ? h('button.btn.sm', { type: 'button', onclick: () => { F.header.push({ key: nextCustomKey(), label: '' }); drawHead(); keep(); } }, '加一個表頭欄位') : '');
    drawHead();
    const ruleBox = h('div.tpl-rules');
    const drawRules = () => ruleBox.replaceChildren(...F.rules.map((r, i) => h('div.tpl-rule', null,
      h('textarea.inp', { rows: 2, value: r.text, disabled: dis, 'aria-label': `規則 ${i + 1}`, oninput: e => { r.text = e.target.value; r.by = r.by || 'user'; } }),
      h('div.row.wrap', null, h('small.tpl-cite', null, r.by === 'user' && !r.from.length ? '自己加的' : citeLabel(r.from)),
        editable ? h('button.btn.sm', { type: 'button', onclick: () => { F.rules.splice(i, 1); drawRules(); keep(); } }, '刪除') : null))),
      editable ? h('button.btn.sm', { type: 'button', onclick: () => { F.rules.push({ text: '', from: [], by: 'user' }); drawRules(); keep(); } }, '加一條規則') : '');
    drawRules();
    const srcs = Array.isArray(b.sources) && b.sources.length ? h('small.hint', null, '這個版本依據的樣本：' + b.sources.map(s => `樣本 ${s.n}「${s.label}」`).join('、')) : null;
    form.replaceChildren(
      fld('範本名稱', F.name), fld('分類', F.category), fld('說明（選範本時顯示）', F.description),
      fld('紀要標題寫法（{date} 日期、{name} 會議名稱）', F.titlePattern, ev.titlePattern),
      h('div.fld.wide', null, h('span', null, '表頭欄位', ev.header ? h('small.tpl-cite', null, '　' + citeLabel(ev.header)) : null), headBox),
      fld('常設議題（一行一個，照常見順序）', F.sections, ev.standingSections),
      fld('一定要記的項目（一行一個）', F.must, ev.mustCapture),
      fld('常用詞與正確寫法（一行一個）', F.glossary, ev.glossary),
      fld('數字、日期、時間寫法', F.numberStyle, ev.numberStyle),
      h('label.chk', null, F.longF, ' 重要弟兄的長篇交通完整記錄（保留第一人稱與要點）', ev.longFellowship ? h('small.tpl-cite', null, '　' + citeLabel(ev.longFellowship)) : null),
      h('label.chk', null, F.personal, ' 健康、請假與私事照會議所說的記', ev.recordPersonal ? h('small.tpl-cite', null, '　' + citeLabel(ev.recordPersonal)) : null),
      h('div.fld.wide', null, h('span', null, '附錄', ev.appendices ? h('small.tpl-cite', null, '　' + citeLabel(ev.appendices)) : null),
        h('div.row.wrap', null, F.appx.map(x => h('label.chk', null, x.el, ' ' + x.a))), F.appendixOther),
      fld('常出席的人', F.roster, ev.roster),
      h('div.fld.wide', null, h('span', null, '寫法規則（AI 歸納的會註明出自哪一份樣本）'), ruleBox),
      fld('其他補充規則', F.extra),
      fld('最後一行固定文字', F.footer, ev.footer),
      srcs,
      editable ? fld('這次修改說明（存進版本紀錄）', F.note) : null);
  }
  /** 表單 → 範本（再跑一次整理，確保格式與長度） */
  function collect(convert = true) {
    if (!F.name) return state.draft;
    const b0 = (state.draft && state.draft.body) || {};
    const appendices = [...F.appx.filter(x => x.el.checked).map(x => x.a), ...linesToList(F.appendixOther.value, 6)];
    const raw = {
      name: F.name.value, category: F.category.value, description: F.description.value,
      titlePattern: F.titlePattern.value,
      header: F.header.filter(x => String(x.label || '').trim() || x.key === 'date'),
      standingSections: linesToList(F.sections.value), mustCapture: linesToList(F.must.value), glossary: linesToList(F.glossary.value),
      numberStyle: F.numberStyle.value, longFellowship: F.longF.checked, recordPersonal: F.personal.checked,
      appendices, footer: F.footer.value, roster: linesToList(F.roster.value), learnedRules: F.rules.map(r => ({ ...r, from: parseFrom(r.from) })),
      extraRules: F.extra.value, evidence: b0.evidence || {}, sources: b0.sources, speakerHints: b0.speakerHints,
    };
    const { template } = normalizeTemplateDraft(raw, { toTrad: s => convert || globalThis.OpenCC ? normalizeChinese(s) : s });
    if (!String(F.name.value).trim()) template.name = '';
    return template;
  }
  const formCard = h('div.card', { id: 'tpl-form-card' }, h('h3', null, editable ? '3. 核對範本內容' : '範本內容'),
    !editable ? h('p.hint', null, tpl && tpl.scope === 'official' ? '這是官方範本，只能查看。要修改，請按「複製成我的」。' : '這是別人共用的範本，只能查看。要修改，請按「複製成我的」。') : null,
    form);

  /* 試產 */
  const pvSrc = h('select.inp', { 'aria-label': '試產用的內容' });
  const pvTa = h('textarea.inp', { rows: 4, placeholder: '也可以把一段會議逐字稿貼在這裏（「@名字：」表示發言者）' });
  // 0.36.1：在文字框貼上或打字，就自動改用「貼上的逐字稿」（以前上面還選着樣本，試產用的不是貼上的內容）
  pvTa.addEventListener('input', () => { if (pvTa.value.trim() && [...pvSrc.options].some(o => o.value === 'paste')) pvSrc.value = 'paste'; });
  const pvOut = h('div.tpl-preview');
  function drawPreviewSrc() {
    const opts = [];
    state.samples.forEach((s, i) => { if (s.transcript) opts.push(h('option', { value: 'tr:' + i }, `樣本 ${i + 1} 那場的逐字稿`)); });
    meetings.filter(p => fullText(p).trim()).slice(0, 30).forEach(p => opts.push(h('option', { value: 'm:' + p.id }, `我的會議逐字稿：${p.date || ''} ${(p.meeting && p.meeting.name) || p.name}`)));
    state.samples.forEach((s, i) => opts.push(h('option', { value: 's:' + i }, `樣本 ${i + 1}：${s.label}`)));
    opts.push(h('option', { value: 'paste' }, '貼上的逐字稿（下面的文字框）'));
    const was = pvSrc.value;
    pvSrc.replaceChildren(...opts);
    // 0.37.1：剛開頁時清單只有「貼上的逐字稿」；會議載入後不要一直卡在空白的貼上框（試產會說沒有內容）
    if (was && [...pvSrc.options].some(o => o.value === was) && (was !== 'paste' || pvTa.value.trim())) pvSrc.value = was;
  }
  function previewSource() {
    const v = pvSrc.value || '';
    if (v === 'paste') return { text: pvTa.value.trim(), label: '貼上的逐字稿' };
    if (v.startsWith('tr:')) { const s = state.samples[+v.slice(3)]; return s ? { text: s.transcript, label: `樣本 ${+v.slice(3) + 1} 那場的逐字稿`, compare: s.text } : { text: '' }; }
    if (v.startsWith('m:')) { const p = meetings.find(x => x.id === v.slice(2)); return p ? { text: fullText(p), label: '會議逐字稿', compare: p.minutes || '' } : { text: '' }; }
    if (v.startsWith('s:')) { const s = state.samples[+v.slice(2)]; return s ? { text: s.text, label: `樣本 ${+v.slice(2) + 1}`, compare: s.text } : { text: '' }; }
    return { text: '' };
  }
  async function runPreview() {
    await loadOpenCC();
    const t = collect();
    if (!t) return toast('請先產生或填好範本內容', 'err');
    const src = previewSource();
    if (!String(src.text || '').trim()) return toast('沒有可以試產的內容：請選一份樣本或貼上逐字稿', 'err');
    const gateMsg = canStartAi(currentUser());
    if (gateMsg) { await modal('不能使用 AI', gateMsg); return; }
    const part = String(src.text).slice(0, PREVIEW_CHARS);
    pvOut.replaceChildren(h('p.hint', null, '正在試產…'));
    try {
      const { text } = await generate([{ text: part }], { system: P.minutes(previewInfo(t.name), { name: t.name, category: t.category, body: t.body }), model: settings.get().models.analyze, thinking: 'low', timeoutKind: 'minutes' });
      await loadOpenCC();
      const out = normalizeChinese(String(text || '').trim());
      pvOut.replaceChildren(
        h('p.hint', null, `用「${src.label}」的前 ${part.length.toLocaleString()} 字試產（只是預覽，不會存進任何會議）。`),
        h('div.tpl-compare', null,
          h('div', null, h('b', null, '試產結果'), h('pre.tpl-pre', { id: 'tpl-preview-out' }, out || '（AI 沒有回傳內容）')),
          src.compare ? h('div', null, h('b', null, '對照：原本的記錄'), h('pre.tpl-pre', null, String(src.compare).slice(0, PREVIEW_CHARS))) : null));
    } catch (e) {
      pvOut.replaceChildren(h('p.err', null, isQuotaStop(e) ? 'AI 額度已用完（花費上限），已經停止，不會自動重試。' : '試產失敗：' + friendlyWithReason(e)));
    }
  }
  const previewCard = h('div.card', { id: 'tpl-preview-card' }, h('h3', null, editable ? '4. 試產比對' : '試產'),
    h('p.hint', null, `用目前表單裏的範本，把一段內容（前 ${PREVIEW_CHARS.toLocaleString()} 字）整理成紀要，和原本的記錄比對；滿意再儲存。`),
    h('div.row.wrap', null, pvSrc, h('button.btn', { type: 'button', id: 'tpl-try', onclick: e => withBusy(e.currentTarget, '正在試產…', runPreview) }, '試產')),
    pvTa, pvOut);

  /* 儲存 */
  async function doSave() {
    await loadOpenCC();
    const t = collect();
    if (!t || !t.name) { toast('請填範本名稱', 'err'); F.name && F.name.focus(); return; }
    const body = { name: t.name, category: t.category, description: t.description, body: t.body };
    let d;
    try {
    if (tpl && tpl.editable) {
      d = await api('/templates/' + encodeURIComponent(tpl.id), { method: 'PUT', body: { ...body, rev: tpl.rev, note: F.note.value.trim() || (state.samples.length ? `依 ${state.samples.length} 份樣本修改` : '修改') } });
    } else {
      d = await api('/templates', { method: 'POST', body });
    }
    } catch (e) {
      // 0.37.0：名稱跟自己的其他範本重複：說清楚並把游標放回名稱欄
      if (e && e.code === 'duplicate_name') { toast(e.message, 'err'); if (F.name) { F.name.focus(); F.name.select(); } return; }
      throw e;
    }
    clearTemplateCache();
    try { sessionStorage.removeItem(draftKey(id)); } catch {}
    const nt = d.template;
    toast(tpl ? `已存成第 ${nt.rev} 版` + (nt.scope === 'shared' && nt.shareStatus === 'pending' ? '，共用的新版要等管理者核准' : '') : '已建立範本');
    location.hash = '#/templates/' + encodeURIComponent(nt.id);
    if (tpl) viewBuilder(el, nt.id);
  }
  const saveBar = editable ? h('div.card.tpl-savebar', null, h('div.row.wrap', null,
    h('button.btn.primary', { type: 'button', id: 'tpl-save', onclick: e => withBusy(e.currentTarget, '正在儲存…', doSave, { err: '儲存失敗：' }) }, tpl ? '儲存範本（存成新版本）' : '儲存範本'),
    h('a.btn', { href: '#/templates' }, '回到範本清單')),
    h('small.hint', null, '只有你看得到；要給所有人用，回到清單按「申請共用」。')) :
    h('div.card', null, h('div.row.wrap', null,
      h('button.btn.primary', { type: 'button', onclick: e => withBusy(e.currentTarget, '正在複製…', async () => {
        const d = await copyTemplate(tpl, { max: DRAFT_LIMITS.name });
        clearTemplateCache(); toast('已複製成我的範本'); location.hash = '#/templates/' + encodeURIComponent(d.template.id);
      }) }, '複製成我的'), h('a.btn', { href: '#/templates' }, '回到範本清單')));

  const head = h('div.card', null, h('h2', null, tpl ? (editable ? '修改範本' : '查看範本') : '建立新範本'),
    tpl ? h('p', null, templateLabel(tpl) + `　第 ${tpl.rev || 1} 版`) : h('p', null, '加入幾份同一類會議的記錄，讓 AI 歸納出範本；也可以不給樣本，直接在下面填。'));
  if (!state.draft && !editable) state.draft = { name: '', body: {} };
  drawForm(); drawSamples();
  let exampleCount = 0, refresh = async () => {};
  const examplesCard = tpl && editable ? h('div.card', null, h('h3', null, '定稿範例'), h('p.hint', null, '範例全文只有範本擁有者和管理者看得到。'), h('div.row.wrap', null, h('button.btn.sm.primary', { type: 'button', onclick: async () => { if (await addExamples(tpl, { existing: exampleCount }) ) await refresh(); } }, '新增範例')), shareExamplesToggle(tpl)) : null;
  const revsCard = tpl && editable ? h('div.card', null, h('h3', null, '版本紀錄')) : null;
  if (examplesCard) {
    const list = h('div.learn-card'); examplesCard.append(list);
    refresh = async () => { try { const {examples} = await api('/templates/' + encodeURIComponent(tpl.id) + '/examples'); exampleCount = examples.length; list.replaceChildren(...examples.map(x => h('div.learn-group', null, h('span', null, `${x.title || '未命名'} ${x.meetDate || ''}　${x.chars} 字${x.pinned ? '　已釘選' : ''}`), h('div.row.wrap', null,
      h('button.btn.sm', {type:'button', onclick:async () => { try { await api('/templates/' + encodeURIComponent(tpl.id) + '/examples/' + encodeURIComponent(x.id) + '/pin', {method:'POST', body:{pinned:!x.pinned}}); await refresh(); } catch(e) { toast(e.message, 'err'); } }}, x.pinned ? '取消釘選' : '釘選'),
      h('button.btn.sm', {type:'button', onclick:async () => { if (!await confirmBox('刪除範例？', '這份定稿範例會被刪除。', '刪除', {danger:true})) return; try { await api('/templates/' + encodeURIComponent(tpl.id) + '/examples/' + encodeURIComponent(x.id), {method:'DELETE'}); await refresh(); } catch(e) { toast(e.message, 'err'); } }}, '刪除'))))); if (!examples.length) list.append(h('p.hint', null, '尚無定稿範例。')); } catch(e) { list.replaceChildren(h('p.hint', null, '無法讀取範例：' + e.message)); } }; refresh();
  }
  if (revsCard) {
    api('/templates/' + encodeURIComponent(tpl.id) + '/revs').then(({revs}) => { revsCard.append(...revs.map(r => h('div.learn-group', null, h('span', null, `第 ${r.rev} 版　${new Date(r.createdAt).toLocaleString('zh-TW', {timeZone:'Asia/Taipei'})}　${r.note || ''}`), editable && r.rev !== tpl.rev ? h('div.row.wrap', null,
      h('button.btn.sm', {type:'button', onclick:async () => { try { const {rev} = await api('/templates/' + encodeURIComponent(tpl.id) + '/revs/' + r.rev); await modal(`第 ${r.rev} 版的完整內容`, revContent(rev)); } catch(e) { toast(e.message, 'err'); } }}, '看內容'),
      h('button.btn.sm', {type:'button', onclick:async () => { if (!await confirmBox('退回這一版？', `會以第 ${r.rev} 版內容建立新版本。`, '退回')) return; try { await api('/templates/' + encodeURIComponent(tpl.id) + '/revert', {method:'POST', body:{rev:r.rev, currentRev:tpl.rev}}); clearTemplateCache(); try { const sv = JSON.parse(sessionStorage.getItem(draftKey(id)) || 'null'); sessionStorage.setItem(draftKey(id), JSON.stringify({ samples: (sv && sv.samples) || [] })); } catch {} /* 0.37.1：退回後不再跳「草稿是舊版」的提示；樣本保留 */ location.reload(); } catch(e) { if (e && e.code === 'duplicate_name') await modal('不能退回這一版', e.message); else toast(e.message, 'err'); } }}, '退回這一版')) : null))); }).catch(e => revsCard.append(h('p.hint', null, '無法讀取版本：' + e.message)));
  }
  el.replaceChildren(head, editable || state.samples.length ? sourcesCard : '', genCard || '', formCard, previewCard, examplesCard || '', revsCard || '', saveBar);
  form.addEventListener('input', () => keep());
}
