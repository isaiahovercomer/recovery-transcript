// 聚會資料（0.44.0）：還沒有錄音時，先放聚會綱目、會議提案等資料——貼文字、上傳 PDF／Word／文字檔／照片、貼網址，統一轉成純文字
import { h, toast } from './ui.js';
import { api } from './auth.js';
import { docxText } from './docx-read.js';
import { textFromPdf, ocrImage, b64ToFile } from './source.js';
import { normalizeChinese, loadOpenCC } from './text.js';
import { MATERIAL_MAX_CHARS, MATERIAL_ACCEPT, materialKind, joinMaterial } from './material-logic.js';

export { MATERIAL_MAX_CHARS, MATERIAL_ACCEPT, materialKind, joinMaterial };

/** 一個檔案轉成文字：PDF 先讀文字層、掃描的才用 AI 辨識；照片用 AI 辨識；Word、文字檔直接讀 */
export async function fileToMaterialText(f, onProgress) {
  const kind = materialKind(f);
  if (kind === 'txt') return { label: f.name, text: await f.text() };
  if (kind === 'docx') { const r = await docxText(f); return { label: f.name, text: typeof r === 'string' ? r : r.text }; }
  if (kind === 'pdf') { const r = await textFromPdf(f, { prefer: 'text', onProgress }); return { label: f.name, text: r.text || '' }; }
  if (kind === 'image') return { label: f.name, text: await ocrImage(f) };
  if (/\.doc$/i.test(f.name)) throw new Error('舊版 .doc 讀不了，請在 Word 另存成 .docx 或 PDF');
  throw new Error('不支援這種檔案（可用 PDF、Word .docx、文字檔、照片）');
}

/** 網址轉文字：YouTube 字幕、PDF、一般網頁都由後端抓 */
export async function urlToMaterialText(url, onProgress) {
  const got = await api('/ingest/url', { method: 'POST', body: { url } });
  if (got.kind === 'pdf') { const r = await textFromPdf(b64ToFile(got.bytes, got.filename || '文件.pdf', 'application/pdf'), { prefer: 'text', onProgress }); return { label: got.title || url, text: r.text || '' }; }
  return { label: got.title || url, text: got.text || '' };
}

/** 收資料的小方塊：貼文字、選檔案（可多個）、貼網址；按「加入」後轉成文字交給 onAdd(text, {truncated})。回傳 DOM。 */
export function materialBox({ onAdd, note = '', busy = () => {} } = {}) {
  const ta = h('textarea.inp', { rows: 5, placeholder: '直接貼上文字：聚會綱目、會議提案、議程…' });
  const url = h('input.inp', { type: 'text', placeholder: '或貼網址（網頁、PDF、YouTube）' });
  const pick = h('input', { type: 'file', multiple: true, accept: MATERIAL_ACCEPT, hidden: true });
  const chosen = h('div.hint');
  let files = [];
  const drawFiles = () => { chosen.textContent = files.length ? '已選：' + files.map(f => f.name).join('、') : ''; };
  pick.addEventListener('change', () => { files = [...files, ...pick.files]; pick.value = ''; drawFiles(); });
  const msg = h('p.hint', { role: 'status' });
  const add = h('button.btn.primary', { type: 'button' }, '加入資料');
  add.addEventListener('click', async () => {
    const parts = [];
    if (ta.value.trim()) parts.push({ label: '', text: ta.value });
    if (!parts.length && !files.length && !url.value.trim()) { toast('請貼上文字、選檔案或貼網址', 'err'); return; }
    add.disabled = true; busy(true);
    try {
      await loadOpenCC();
      for (const [k, f] of files.entries()) {
        msg.textContent = `正在讀取 ${f.name}（${k + 1}/${files.length}）…`;
        try { parts.push(await fileToMaterialText(f, (v, t) => { if (t) msg.textContent = `${f.name}：${t}`; })); }
        catch (e) { toast(`「${f.name}」：${e.message}`, 'err'); }
      }
      if (url.value.trim()) {
        msg.textContent = '正在由後端抓取網址…';
        try { parts.push(await urlToMaterialText(url.value.trim())); } catch (e) { toast('網址：' + e.message, 'err'); }
      }
      const got = joinMaterial(parts.map(p => ({ ...p, text: normalizeChinese(p.text, { wording: false }) })));
      if (!got.text) { msg.textContent = '沒有讀到文字，資料沒有加入。'; return; }
      await onAdd(got.text, { truncated: got.truncated, full: got.full });
      ta.value = ''; url.value = ''; files = []; drawFiles();
      msg.textContent = got.truncated ? `已加入（資料有 ${got.full.toLocaleString()} 字，只留前 ${MATERIAL_MAX_CHARS.toLocaleString()} 字）` : '已加入';
    } catch (e) { msg.textContent = ''; toast('加入失敗：' + e.message, 'err'); }
    finally { add.disabled = false; busy(false); }
  });
  return h('div.material-box', null,
    note ? h('p.hint', null, note) : null, ta,
    h('div.row.wrap', null, h('button.btn.sm', { type: 'button', onclick: () => pick.click() }, '選擇檔案（PDF、Word、文字檔、照片）'), pick), chosen,
    url, h('div.row.wrap', null, add), msg);
}
