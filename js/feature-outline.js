// 0.51.0：按需載入的功能模組（outline）
import { projects, blobs, settings } from './store.js';
import { extractMessageNo, exportBasename } from './filenames.js';
import { h, modal, toast, textFieldTools, progress, busyStart, busyEnd, confirmBox } from './ui.js';
import { planOutlineDistribution, messageLabel, applyOutlinePlan, summarizeApplyResult, autoMeetingName } from './outline-split.js';
import { applyShareMode, uploadMeetingFile, pushMeta } from './collab.js';
import { shareOf, urlField, piecesFromOutline, importUrlInto } from './source.js';
import { current, save, canRun, PAGE_SPLIT } from './app.js';
import { noOutlineCard, refreshStepbar, stepCard, helpBox } from './feature-project.js';
import { isTransientNetError } from './net-resume.js';
import { isNetworkError } from './friendly-error.js';
import { enqueueSync } from './offline-sync.js';
import { icon } from './icons.js';
import { bindDropZone } from './drop-zone.js';
import { outlineBlocks } from './merge.js';
import { paintBlocks, mergeOutlineParts, outlineToMarkup } from './doc.js';
import { keepOutlineEssentials } from './outline-parse.js';
import { splitMessages } from './split.js';
import { exportBar } from './export-lazy.js';
import { docxText } from './docx-read.js';
import { loadOpenCC, normalizeChinese } from './text.js';
import { uploadFile, buildBody, parseJSONLoose } from './gemini.js';
import { pdfPageCount } from './pdftext.js';
import { P } from './prompts.js';
import { submitJob, jobText, retryJob, deleteJob, getJob } from './jobs.js';



/** 多篇綱要確認清單：本場放入、既有填入、新開、略過。確定後確實寫入 IndexedDB。 */
async function confirmAndDistributeOutline(host, pieces) {
  if (!pieces || pieces.length < 2) return false;
  const list = await projects.list();
  let selectedN = null;
  if (host && !extractMessageNo(host.name)) {
    const sel = h('select.inp', null,
      h('option', { value: '' }, '請選擇這場是第幾篇'),
      planOutlineDistribution({ current: host, pieces, list }).options.map(n => h('option', { value: n }, messageLabel(n))));
    const ok = await modal('這場聚會還沒標篇數', h('div', null,
      h('p', null, '這份綱要有 ' + pieces.length + ' 篇。請先選「這場是第幾篇」，本場只會放入對應的那一篇，其他篇再分配到既有或新開的聚會。'),
      h('label.fld', null, h('span', null, '這場是第幾篇'), sel)),
      [['取消', null], ['下一步', 'ok', 'primary']]);
    if (ok !== 'ok') return 'cancel';
    selectedN = +sel.value || null;
    if (!selectedN) { toast('請先選擇這場是第幾篇', 'err'); return 'cancel'; }
  }
  const plan = planOutlineDistribution({ current: host, pieces, list, selectedN });
  const keepAll = h('input', { type: 'checkbox' });
  const rowBox = h('div.split-plan-list');
  const paintRows = () => {
    const off = keepAll.checked;
    rowBox.replaceChildren(...plan.rows.map(row => {
      const locked = off || row.action === 'skip';
      const cb = h('input', { type: 'checkbox', checked: !off && row.checked, disabled: locked, onchange: ev => { row.checked = ev.target.checked; } });
      const head = row.action === 'current' ? '本場放入：' + row.label
        : row.action === 'fill' ? '放入既有：' + row.projectName
        : row.action === 'create' ? '新開：' + row.projectName
        : '略過（已有綱要）：' + row.projectName;
      return h('label.split-plan-row' + (row.action === 'skip' ? '.muted' : ''), null,
        cb, h('span', null, head, h('small.hint', null, row.note + (row.title && row.title !== row.label ? '　' + String(row.title).slice(0, 40) : ''))));
    }));
  };
  keepAll.addEventListener('change', paintRows);
  paintRows();
  const ok = await modal('這份綱要有多篇信息', h('div', null,
    h('p', null, `偵測到 ${pieces.length} 篇。請確認要怎麼分配（可個別取消勾選）。公開或私密設定會沿用目前這場。`),
    rowBox,
    h('label.tog', null, keepAll, ' 不要分篇，全部留在這場')),
    [['取消', null], ['確定', 'ok', 'primary']]);
  if (ok !== 'ok') return 'cancel';
  if (keepAll.checked) return false;
  const result = await applyOutlinePlan(plan, {
    current: host,
    list,
    createProject: d => projects.create(d),
    saveProject: p => projects.save(p),
    applyShare: host ? (p => applyShareMode(p, shareOf(host))) : null,
  });
  toast(summarizeApplyResult(result));
  return 'done';
}

function tabOutline(body) {
  const p = current;
  const skip = noOutlineCard(p);
  if (skip) body.append(skip);
  outlineEditor(body, p, {
    save,
    share: p.serverId && p.collab ? async f => {
        try {
          if (typeof navigator !== 'undefined' && navigator.onLine === false) throw Object.assign(new Error('網路已中斷'), { network: true });
          return await uploadMeetingFile(p.serverId, f, 'photo');
        } catch (e) {
          if (isTransientNetError(e) || isNetworkError(e)) {
            const key = `queue-photo:${p.id}:${f.name || '照片'}`;
            await blobs.put(key, f);
            await enqueueSync({ type: 'photo', projectId: p.id, entityKey: key, payload: { blobKey: key, name: f.name || '照片' } });
            return;
          }
          throw e;
        }
      } : null,
  });
}

const OUTLINE_IMG = /^image\//;
const isDocx = f => /\.docx$/i.test(f.name) || f.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const isTxt = f => /\.(txt|md)$/i.test(f.name) || f.type === 'text/plain';
const isPdf = f => /\.pdf$/i.test(f.name) || f.type === 'application/pdf';

/**
 * 綱要編輯器：上傳／貼上（可編輯文字）→ 勾選生成綱目附經文與排版預覽 → 匯出綱要。
 * 聚會的第 3 步與「工具 → 生成綱目附經文」共用。host.outline = {text, lang, withVerses}
 * share(f)：公開協作的聚會，上傳的照片同時分享給配搭的人。standalone：工具頁（不建立聚會、不載網址）。
 */
function outlineEditor(body, host, { save: doSave, share = null, standalone = false, title = '上傳綱要' }) {
  host.outline = host.outline || { text: '', lang: 'zh', withVerses: false };
  const o = host.outline;
  // 只收文件類型：Android 才會直接打開「檔案」選擇器（收任何類型時會先跳出相機、相簿）
  const pickFiles = h('input', { type: 'file', accept: '.pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain', multiple: true, hidden: true, onchange: () => { const fs = [...pickFiles.files]; pickFiles.value = ''; addFiles(fs); } });
  const pickPhotos = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: () => { const fs = [...pickPhotos.files]; pickPhotos.value = ''; addFiles(fs); } });
  const drop = h('div.drop', { 'data-drop': 'outline' },
    h('b', null, '上傳綱要'), h('span', null, '把 PDF、Word、文字檔或照片拖到這裏，或按「選檔案」「拍照／相簿」。可一次選多個（依檔名順序）'),
    h('div.row.wrap.center', null,
      h('button.btn.primary', { type: 'button', onclick: () => pickFiles.click() }, icon('file'), '選檔案'),
      h('button.btn', { type: 'button', onclick: () => pickPhotos.click() }, icon('camera'), '拍照／相簿')),
    pickFiles, pickPhotos);
  bindDropZone(drop, { onFiles: fs => addFiles(fs) });
  const url = standalone ? null : urlField({ placeholder: '綱要 PDF、文字檔或公開網頁', onSubmit: loadOutlineUrl, hint: '可貼綱要 PDF、文字檔或公開網頁。由後端抓取公開網址，不接受內網或本機位址。' });
  const ta = h('textarea.editor', { spellcheck: false, value: o.text, placeholder: '辨識完成後會出現在這裏，也可以直接貼上綱要文字。\n\n格式：\n# 文件標題\n總題：…\n第一篇\n## 篇題\n讀經：…\n壹　…\n　一　…\n　　1　…\n　　　a　…' });
  const clearOutline = textFieldTools({
    getValue: () => ta.value,
    setValue: async v => { ta.value = v; o.text = v; await doSave(); await refresh(); syncOutlineStep(); },
    focus: () => ta.focus(),
    confirmTitle: '清空綱要文字？',
    confirmBody: '會清掉「可編輯文字」裏的綱要。上傳的檔案還在，可重新辨識或自行貼上。',
  });
  ta.addEventListener('input', () => { if (clearOutline.sync) clearOutline.sync(); });
  const preview = h('div.doc.paper', { tabindex: '0', role: 'region', 'aria-label': '排版預覽' });
  const withV = h('input', { type: 'checkbox', checked: !!o.withVerses });
  let t, cachedOutline = [];
  const upd = async () => { cachedOutline = await outlineBlocks(ta.value, { withVerses: withV.checked }); };
  const corpusWarn = h('div.notice.warn', { hidden: true }, '恢復本經文語料暫時連不上，所以經文沒有附上。請確認網路後，把「生成綱目附經文」取消再勾一次（或稍後再開這一頁）。');
  // 0.46.5：辨識或貼上綱要後，聚會還沒取名就自動取「特會訓練名稱 第N篇」
  const autoName = async () => {
    if (standalone || !host || host.sample) return;
    const nm = autoMeetingName(host, { outlineText: ta.value });
    if (!nm) return;
    host.name = nm; await doSave();
    const hd = document.querySelector('h1.ptitle'); if (hd) hd.textContent = nm;
    if (host.serverId) { try { await pushMeta(host); } catch { /* 公開協作更新失敗不擋 */ } }
  };
  // 0.52.0：經文出處查核（章節越界、單章書卷、範圍倒置、約一／約壹…），沒有異常就不顯示；查核程式用到才載入
  const refWarn = h('div.notice.warn.ref-check', { hidden: true, role: 'status' });
  let refSeq = 0;
  const checkOutlineRefs = async text => {
    const seq = ++refSeq;
    if (!text.trim()) { refWarn.hidden = true; return; }
    let issues;
    try { ({ issues } = (await import('./proofread.js')).checkRefs(text)); } catch { return; }
    if (seq !== refSeq) return;
    const bad = issues.filter(x => x.severity === 'error' || x.rule === 'V-ABBR-AMBIG');
    refWarn.hidden = !bad.length;
    if (!bad.length) { refWarn.replaceChildren(); return; }
    refWarn.replaceChildren(
      h('b', null, `經文出處有 ${bad.length} 處要確認`),
      h('ul.tl', null, bad.slice(0, 5).map(x => h('li', null, `第 ${x.line} 行「${x.text}」：${x.message}`))),
      bad.length > 5 ? h('p', null, `還有 ${bad.length - 5} 處。`) : null,
      h('p', null, '完整查核（含用字、綱目格式）請用 ', h('a', { href: '#/tools/proofread' }, '工具 → 職事文字校對'), '。'));
  };
  const refresh = async () => { await autoName(); await upd(); corpusWarn.hidden = !(withV.checked && cachedOutline.corpusFailed); await paintBlocks(preview, cachedOutline, '<p class="hint">（預覽）</p>'); checkOutlineRefs(ta.value); };
  const syncOutlineStep = () => { if (!standalone) refreshStepbar(host, 'outline'); };
  const commitOutline = async () => { o.text = ta.value; await doSave(); await refresh(); syncOutlineStep(); };
  ta.addEventListener('input', () => { clearTimeout(t); t = setTimeout(commitOutline, 400); });
  ta.addEventListener('paste', () => { clearTimeout(t); t = setTimeout(async () => {
    { const clean = keepOutlineEssentials(ta.value); if (clean !== ta.value) ta.value = clean; }   // 0.46.9：貼上帶有 Markdown 記號的文字時一併清掉
    if (!standalone) {
      const pieces = splitMessages(ta.value);
      if (pieces && pieces.length > 1) {
        const r = await confirmAndDistributeOutline(host, pieces);
        if (r === 'done') { ta.value = o.text || ''; await refresh(); syncOutlineStep(); return; }
      }
    }
    await commitOutline();
  }, 80); });
  withV.addEventListener('change', () => { o.withVerses = withV.checked; doSave(); refresh(); });
  const prog = h('div');
  const name = () => exportBasename(host, withV.checked ? 'outlineVerses' : 'outline');
  body.append(
    stepCard(title, '綱要的 PDF、Word、文字檔或照片（可一次選多個）' + (standalone ? '' : '，或貼上網址') + '。也可直接把綱要貼到下方「可編輯文字」。辨識或貼上後，「排版預覽」會即時照特會綱目排版。', drop, url, prog,
      share ? h('p.hint', null, '這場聚會是公開協作：上傳的照片會同時分享給一起配搭的人。') : null),
    h('div.col.outline-text', null, h('div.colhead', null, h('b', null, '可編輯文字'), clearOutline), ta),
    h('div.row.wrap', null, h('label.tog', null, withV, ' 生成綱目附經文')),
    h('p.hint', null, '勾選後，綱目每一點（和讀經）引用的經節，會自動查恢復本，逐節列在該點下面（一節一行；一個出處超過 40 節寫「從畧」）。'),
    corpusWarn, refWarn,
    h('div.col.outline-preview', null, h('div.colhead', null, h('b', null, '排版預覽')), preview),
    exportBar(() => cachedOutline, name, { label: '匯出綱要', publish: true }),
    helpBox('說明：綱要的格式與注意事項',
      h('ul.tl', null,
        h('li', null, 'PDF、照片用 AI 辨識（模型：', settings.get().models.ocr, '），請對照原稿檢查；看不清楚的字會標成〔?〕。Word、文字檔直接讀取文字，不用 AI。'),
        h('li', null, 'Word 檔若用「自動編號」（壹、一、1 是 Word 自己產生的），編號讀不到；請另存成 PDF 再上傳，或在「可編輯文字」補上編號。'),
        h('li', null, '也可以不上傳，直接把綱要文字貼到「可編輯文字」。'),
        h('li', null, '匯入文字（上傳檔案、貼上）時會自動整理：去掉 Markdown 記號（** > --- 等），只留訓練名稱、主題、篇序與篇題、讀經、綱目點和已附好的經文，夾在中間不相干的文字（前言、說明、備註等）整行刪掉。讀經之前除了標題（訓練名稱、總題、篇序、篇題）以外的文字、tag、多餘標題也會自動刪掉。整份找不到綱目點時不刪。'),
        h('li', null, '每行開頭：「# 」文件標題、「總題：」、「第一篇」、「## 」篇題、「讀經：」；綱目點以 壹／一／1／a／i 開頭（英文 I. A. 1. a.）。'),
        h('li', null, '經節出處（如 弗三16～19，或「腓立比書一章二十一節上半」「羅馬書八章一至二節」）會自動認出來。勾「生成綱目附經文」，經文取自恢復本，依「綱目附經文」格式：一節一行「弗3:16　經文」，一個出處 40 節以內逐節列出，超過 40 節寫「從畧。」。'))));
  refresh();

  async function addFiles(files) {
    if (!files.length) return;
    if (o.job) { toast('上一次的辨識還在後端進行中，請等它完成或按「取消」', 'err'); return; }
    files.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant', { numeric: true }));
    const bad = files.filter(f => !(isPdf(f) || isDocx(f) || isTxt(f) || OUTLINE_IMG.test(f.type) || /\.(jpe?g|png|webp|heic|heif|gif)$/i.test(f.name)));
    if (bad.length) { toast('不支援的檔案：' + bad.map(f => f.name).join('、') + '（可用 PDF、Word .docx、文字檔、照片；舊版 .doc 請另存成 .docx 或 PDF）', 'err'); files = files.filter(f => !bad.includes(f)); }
    if (!files.length) return;
    const local = files.filter(f => isDocx(f) || isTxt(f));
    const ai = files.filter(f => !local.includes(f));
    if (ai.length && !await canRun()) return;
    const pr = progress(prog); await busyStart();
    let md = '', warn = '';
    try {
      for (const f of local) {
        pr.set(0.05, `正在讀取 ${f.name}…`);
        if (isTxt(f)) md += (md ? '\n\n' : '') + (await f.text()).trim();
        else { const r = await docxText(f); md += (md ? '\n\n' : '') + r.text; if (r.numbered > 3) warn = '（這份 Word 用了自動編號，壹、一、1 等編號可能讀不到，請檢查）'; }
      }
      if (local.length) { await loadOpenCC(); md = normalizeChinese(md, { wording: false }); }
      if (!ai.length) { pr.remove(); await finishOutline(md, o.lang || 'zh', '已讀取，請檢查一次' + warn); return; }
      // 1. 先把檔案上傳（存在 Gemini 48 小時）；大份 PDF 記下頁數，分頁辨識
      const units = [];
      for (const [k, f] of ai.entries()) {
        const file = await uploadFile(f, { name: f.name, mime: f.type || (isPdf(f) ? 'application/pdf' : 'image/jpeg'),
          onProgress: (v, note) => pr.set((k + v) / ai.length * 0.85, note || `正在上傳綱要 ${k + 1}/${ai.length}：${f.name}（${Math.round(v * 100)}%）`) });
        let n = 1;
        if (isPdf(f)) { try { n = await pdfPageCount(f); } catch { n = 1; } }
        const tag = ai.length > 1 ? f.name + ' ' : '';
        if (n >= PAGE_SPLIT && n <= 80) for (let pg = 1; pg <= n; pg++) units.push({ file, label: `${tag}第 ${pg} 頁`, what: `這份 PDF 的第 ${pg} 頁（共 ${n} 頁）` });
        else units.push({ file, label: tag ? f.name : (n > 1 ? `全部 ${n} 頁` : f.name), what: '' });
      }
      // 2. 交給後端在背景辨識（斷線、關掉頁面都不影響）；分頁時每頁一個工作，同時辨識，完成一頁就存在後端
      const model = settings.get().models.ocr;
      const label = (host.name || '綱要') + '：' + ai.map(f => f.name).join('、').slice(0, 100);
      const multi = units.length > 1;
      const pages = [];
      for (const [k, u] of units.entries()) {
        pr.set(0.85 + 0.15 * k / units.length, multi ? `正在交給後端辨識：${u.label}（${k + 1}/${units.length}）` : '正在交給後端辨識…');
        const ask = multi ? P.ocrPage(u.what || `這一份（第 ${k + 1} 份，共 ${units.length} 份；前後份是同一份綱要依序拍的）`) : '請辨識這份綱要。';
        const body = buildBody([{ file: u.file }, { text: ask }], { system: P.ocr, model, thinking: multi ? 'low' : 'medium', json: true });
        const { id } = await submitJob({ kind: 'ocr', model, body, label: label + (multi ? '：' + u.label : '') });
        pages.push({ id, label: u.label, result: null });
      }
      o.job = { pages, at: Date.now(), names: ai.map(f => f.name), local: md, warn };
      await doSave();
      pr.remove();
      if (share) {
        const imgs = ai.filter(f => !isPdf(f));
        for (const f of imgs) {
          try { await share(f); }
          catch (e) {
            if (isTransientNetError(e) || isNetworkError(e)) {
              const key = `queue-photo:${host.id}:${f.name}`;
              await blobs.put(key, f);
              await enqueueSync({ type: 'photo', projectId: host.id, entityKey: key, payload: { blobKey: key, name: f.name } });
            } else toast('分享照片失敗：' + e.message, 'err');
          }
        }
        if (imgs.length) toast('照片已分享給一起配搭的人');
      }
    } catch (e) { pr.fail(e.message); return; }
    finally { busyEnd(); }
    followJob();
  }

  /* ---- 背景辨識的狀態：可離開頁面，回來自動接著顯示；分頁辨識時，完成一頁就先存起來 ---- */
  let following = false;
  async function followJob() {
    if (following || !o.job) return;
    following = true;
    const job = o.job;
    if (!job.pages) { job.pages = [{ id: job.id, label: job.names.join('、'), result: null }]; delete job.id; await doSave(); } // 舊版：一份一個工作
    const P_ = job.pages, multi = P_.length > 1;
    const msg = h('div.jobmsg'); const bar = h('div.jobbar', null, h('i')); const list = h('ul.tl.joblist'); const det = h('div.hint');
    const btns = h('div.row.wrap');
    const box = h('div.jobbox', null, h('b', null, multi ? `綱要分頁辨識（共 ${P_.length} 頁，在後端同時進行）` : '綱要辨識（在後端進行）'), msg, multi ? bar : null, list, det, btns);
    prog.replaceChildren(box);
    let stop = false, wait = 3000;
    const st = new Map(); // id → 最後一次查到的狀態
    const isBad = j => j && (j.status === 'error' || j.status === 'stalled');
    const left = () => P_.filter(x => x.result == null);
    const paint = note => {
      const done = P_.length - left().length;
      const bad = left().filter(x => isBad(st.get(x.id)));
      if (note) msg.textContent = note;
      else if (!multi) { const j = st.get(P_[0].id); msg.textContent = j ? (P_[0].err || jobText(j)) : '查詢中…'; }
      else msg.textContent = `已完成 ${done}/${P_.length} 頁` + (bad.length ? `，${bad.length} 頁失敗（按「重新辨識失敗的頁」）` : done < P_.length ? '，其餘辨識中…' : '');
      msg.className = 'jobmsg' + (bad.length ? (bad.some(x => st.get(x.id).status === 'error') ? ' err' : ' warn') : '');
      bar.firstChild.style.width = Math.round(done / P_.length * 100) + '%';
      list.replaceChildren(...(multi ? left() : []).slice(0, 12).map(x => { const j = st.get(x.id); return h('li' + (isBad(j) ? '.err' : ''), null, h('b', null, x.label + '：'), x.err || (j ? jobText(j) : '查詢中…')); }),
        ...(multi && left().length > 12 ? [h('li', null, `…還有 ${left().length - 12} 頁`)] : []));
      det.textContent = `檔案：${job.names.join('、')}　交辦時間：${new Date(job.at).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' })}　已上傳到後端，可以離開這頁或關掉螢幕，回來會自動接著顯示結果。` +
        (multi ? '每辨識完一頁就先存起來，失敗只要重做那一頁。' : '');
      btns.replaceChildren(
        h('button.btn.sm', { type: 'button', onclick: () => { wait = 3000; tick(true); } }, icon('refresh'), '重新檢查狀態'),
        h('button.btn.sm' + (bad.length ? '.primary' : ''), { type: 'button', onclick: async () => {
          const todo = bad.length ? bad : left();
          if (!bad.length && !await confirmBox('重新辨識？', multi ? `還沒完成的 ${todo.length} 頁會從頭再辨識（已完成的頁保留，檔案不用重傳）。` : '後端會從頭再辨識一次（已上傳的檔案不用重傳）。', '重新辨識')) return;
          try { for (const x of todo) { st.set(x.id, await retryJob(x.id)); x.err = ''; } await doSave(); paint(); wait = 3000; tick(); }
          catch (e) { toast(e.message, 'err'); }
        } }, bad.length && multi ? `↻ 重新辨識失敗的頁（${bad.length}）` : '↻ 重新辨識'),
        h('button.btn.sm', { type: 'button', onclick: async () => {
          if (!await confirmBox('取消這次辨識？', '後端的工作會刪除' + (multi ? '（已完成的頁也不保留）' : '') + '；要辨識請重新上傳。', '取消辨識')) return;
          stop = true; P_.forEach(x => deleteJob(x.id)); o.job = null; await doSave(); prog.replaceChildren(); following = false;
        } }, '✕ 取消'));
    };
    let timer = null;
    async function tick(manual) {
      clearTimeout(timer);
      if (stop) return;
      if (!box.isConnected) { following = false; return; } // 離開頁面就停；回來會重新開始
      let netErr = null;
      await Promise.all(left().map(async x => {
        try {
          const j = await getJob(x.id); st.set(x.id, j);
          if (j.status === 'done') {
            try { parseJSONLoose(j.result); x.result = j.result; x.err = ''; deleteJob(x.id); }
            catch (e) { x.err = '辨識結果無法解析，請按「重新辨識」。'; st.set(x.id, { ...j, status: 'error' }); }
          }
        } catch (e) {
          if (e.status === 404) { x.err = '找不到這頁的辨識工作（可能已超過 7 天被清除），請取消後重新上傳。'; st.set(x.id, { status: 'error' }); }
          else netErr = e;
        }
      }));
      if (P_.some(x => x.result != null)) await doSave(); // 完成的頁先存在這台裝置
      if (!left().length) { stop = true; following = false; await onDone(); return; }
      if (netErr) { paint((netErr.network ? '連線不穩，' : netErr.message + '，') + `${Math.round(wait / 1000)} 秒後再查一次…（後端仍在辨識）`); wait = Math.min(30000, wait * 1.6); }
      else { paint(); wait = left().some(x => { const j = st.get(x.id); return j && (j.status === 'running' || j.status === 'queued'); }) ? 3000 : 15000; }
      if (manual) toast('已更新狀態');
      timer = setTimeout(tick, wait);
    }
    paint('查詢中…'); tick();
    async function onDone() {
      const data = mergeOutlineParts(P_.map(x => { try { return parseJSONLoose(x.result); } catch { return null; } }));
      let got = outlineToMarkup(data);
      if (data.lang !== 'en') { await loadOpenCC(); got = normalizeChinese(got, { wording: false }); }
      const lang = data.lang || 'zh';
      o.job = null; await doSave(); prog.replaceChildren();
      await finishOutline((job.local ? job.local + '\n\n' : '') + got, lang, '辨識完成，請檢查一次' + (job.warn || ''), data);
    }
  }
  async function finishOutline(md, lang, doneText, data) {
    md = keepOutlineEssentials(md);   // 0.46.9：去掉 Markdown 記號，只留訓練名稱、主題、篇題、讀經、綱目點、經文，中間不相干的文字刪掉
    if (!standalone) {
      const pieces = (data && piecesFromOutline(data)) || splitMessages(md);
      if (pieces && pieces.length > 1) {
        const r = await confirmAndDistributeOutline(host, pieces);
        if (r === 'cancel') return;
        if (r === 'done') {
          ta.value = o.text || '';
          await refresh();
          syncOutlineStep();
          const pr = progress(prog); pr.done(doneText || '已依各篇分配完成');
          return;
        }
      }
    }
    if (o.text.trim() && !await confirmBox('取代現有綱要？', '已經有綱要文字。要用這次的結果取代嗎？（取消＝接在後面）', '取代')) md = o.text.trim() + '\n\n' + md;
    o.text = md; o.lang = lang; await doSave();
    ta.value = md; await refresh();
    syncOutlineStep();
    const pr = progress(prog); pr.done(doneText);
  }
  if (o.job) setTimeout(followJob, 0); // 上次的辨識還沒拿到結果：自動接著查

  async function loadOutlineUrl(link) {
    const pr = progress(prog);
    await busyStart();
    try {
      const r = await importUrlInto({ url: link, prefer: 'outline', current: host, onProgress: (v, x) => pr.set(v, x), onDistributeOutline: pieces => confirmAndDistributeOutline(host, pieces) });
      if (r.cancelled) { pr.remove(); return; }
      if (r.distributed) {
        ta.value = host.outline.text || '';
        await refresh();
        syncOutlineStep();
        pr.done('已依各篇分配完成');
        return;
      }
      if (r.many) { location.hash = '#/'; return; }
      ta.value = host.outline.text;
      await refresh();
      syncOutlineStep();
      pr.done('已載入');
    } catch (e) { pr.fail(e.message); }
    finally { busyEnd(); }
  }
}
export { outlineEditor, tabOutline };
