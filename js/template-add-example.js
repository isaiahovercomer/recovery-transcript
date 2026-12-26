// 範本頁「定稿範例」卡片的「新增範例」：貼文字或上傳檔案（PDF、Word .docx、文字檔，可一次選好幾個），每份存成一份範例。
// 不需要先有一場聚會；範例全文只有範本擁有者與管理者看得到（和「存成範例」存的範例一樣）。
import { h, toast, modal } from './ui.js';
import { api } from './auth.js';
import { loadOpenCC } from './text.js';
import { docxText } from './docx-read.js';
import { textFromPdf } from './source.js';
import { friendlyWithReason } from './friendly-error.js';
import { prepareExamples, EXAMPLE_MAX_CHARS, EXAMPLE_MAX_COUNT } from './template-example-logic.js';


/** 把一個檔案讀成文字：回 { title, text }；不支援的格式丟 Error（訊息給人看） */
export async function readExampleFile(f) {
  const n = f.name || '檔案';
  if (/\.doc$/i.test(n) || f.type === 'application/msword') throw new Error('舊版 .doc 瀏覽器讀不了，請用 Word 另存成 .docx 或 PDF 再上傳');
  if (/\.docx$/i.test(n)) { const r = await docxText(f); return { title: n.replace(/\.docx$/i, ''), text: typeof r === 'string' ? r : r.text }; }
  if (/\.pdf$/i.test(n) || f.type === 'application/pdf') { const r = await textFromPdf(f, { prefer: 'text' }); return { title: n.replace(/\.pdf$/i, ''), text: r.text }; }
  if (/\.(txt|md)$/i.test(n) || (f.type || '').startsWith('text/')) return { title: n.replace(/\.(txt|md)$/i, ''), text: await f.text() };
  throw new Error('不支援這種檔案（可用 PDF、Word .docx、文字檔）');
}

/** 開視窗讓使用者貼文字或選檔案，確認後逐份送到後端；回傳新增的份數（取消回 0）。existing：目前已有幾份 */
export async function addExamples(tpl, { existing = 0 } = {}) {
  const files = [];   // { title, text, source: 'upload' }
  const title = h('input.inp', { type: 'text', placeholder: '標題（選填），例：2026/11 照顧者交通' });
  const date = h('input.inp', { type: 'text', maxlength: 20, placeholder: '日期（選填），例：2026/11/20' });
  const paste = h('textarea.inp', { rows: 8, placeholder: '把一份定稿的會議記錄整份貼在這裏' });
  const list = h('div');
  const draw = () => list.replaceChildren(...files.map((x, i) => h('div.row.wrap', null,
    h('span', null, `${x.title}　${x.text.length.toLocaleString()} 字`),
    h('button.btn.sm', { type: 'button', onclick: () => { files.splice(i, 1); draw(); } }, '移除'))));
  const pick = h('input', { type: 'file', multiple: true, hidden: true,
    accept: '.pdf,.docx,.doc,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain',
    onchange: async e => {
      const picked = [...e.target.files]; e.target.value = '';
      for (const f of picked) {
        try { const r = await readExampleFile(f); files.push({ ...r, source: 'upload' }); }
        catch (err) { toast(`「${f.name}」：` + friendlyWithReason(err), 'err'); }
      }
      draw();
    } });
  const body = h('div', null,
    h('p.hint', null, `每份存成一份範例，這個範本目前有 ${existing} 份，最多 ${EXAMPLE_MAX_COUNT} 份。將儲存完整內容，包括健康與私事；全文只有你和管理者看得到。`),
    h('label.fld', null, h('span', null, '貼上文字（一份）'), paste),
    h('label.fld', null, h('span', null, '標題'), title), h('label.fld', null, h('span', null, '日期'), date),
    h('div.row.wrap', null, h('button.btn.sm', { type: 'button', onclick: () => pick.click() }, '上傳檔案（可選好幾個）'), pick),
    h('small.hint', null, 'PDF、Word（.docx）、文字檔；舊版 .doc 請先另存成 .docx 或 PDF。每份最多 30,000 字。'), list);
  for (;;) {
    if (!await modal('新增範例', body, [['取消', false], ['儲存', true, 'primary']])) return 0;
    const entries = [...files];
    if (paste.value.trim()) entries.unshift({ title: title.value, text: paste.value, source: 'paste' });
    if (!entries.length) { toast('請貼上文字或選擇檔案', 'err'); continue; }
    await loadOpenCC().catch(() => {});
    const { items, problems } = prepareExamples(entries, { existing });
    if (problems.length) { toast(problems[0], 'err'); continue; }
    let done = 0;
    for (const x of items) {
      try {
        await api('/templates/' + encodeURIComponent(tpl.id) + '/examples', { method: 'POST', body: { text: x.text, title: x.title, meetDate: date.value.trim(), source: x.source } });
        done++;
      } catch (e) { toast(`「${x.title || '貼上的文字'}」沒存成：${e.message}（已存 ${done} 份）`, 'err'); break; }
    }
    if (done) toast(`已新增 ${done} 份範例`);
    return done;
  }
}
