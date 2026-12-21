// 聚會資料（0.44.0）：還沒有錄音時，先放聚會綱目、會議提案等資料——貼文字、上傳 PDF／Word／文字檔／照片、貼網址，統一轉成純文字
import { h, toast } from './ui.js';
import { api } from './auth.js';
import { docxText } from './docx-read.js';
import { textFromPdf, b64ToFile } from './source.js';
import { ocrDual } from './material-ocr.js';
import { exportTxt, exportDocx } from './export.js';
import { normalizeChinese, loadOpenCC } from './text.js';
import { MATERIAL_MAX_CHARS, MATERIAL_ACCEPT, MATERIAL_DOC_ACCEPT, MATERIAL_IMG_ACCEPT, materialKind, joinMaterial } from './material-logic.js';

export { MATERIAL_MAX_CHARS, MATERIAL_ACCEPT, materialKind, joinMaterial };

/** 一個檔案轉成文字：PDF 先讀文字層、掃描的才用 AI 辨識；照片用 AI 辨識；Word、文字檔直接讀 */
export async function fileToMaterialText(f, onProgress) {
  const kind = materialKind(f);
  if (kind === 'txt') return { label: f.name, text: await f.text() };
  if (kind === 'docx') { const r = await docxText(f); return { label: f.name, text: typeof r === 'string' ? r : r.text }; }
  if (kind === 'pdf') {
    const r = await textFromPdf(f, { prefer: 'text', onProgress, ocrFn: (file, cb) => ocrDual(file, { isPdf: true, onProgress: cb }) });
    if (r.ocr) return { label: f.name, text: r.ocr.text, note: `${f.name}：掃描檔，用 ${r.ocr.engines.join('＋')} 辨識。${r.ocr.note}` };
    return { label: f.name, text: r.text || '', note: `${f.name}：PDF 裡有文字，直接讀出，沒有用 AI 辨識（字不會錯）。` };
  }
  if (kind === 'image') { const r = await ocrDual(f, { isPdf: false, onProgress }); return { label: f.name, text: r.text, note: `${f.name}：照片，用 ${r.engines.join('＋')} 辨識。${r.note}` }; }
  if (/\.doc$/i.test(f.name)) throw new Error('舊版 .doc 讀不了，請在 Word 另存成 .docx 或 PDF');
  throw new Error('不支援這種檔案（可用 PDF、Word .docx、文字檔、照片）');
}

/** 網址轉文字：YouTube 字幕、PDF、一般網頁都由後端抓 */
export async function urlToMaterialText(url, onProgress) {
  const got = await api('/ingest/url', { method: 'POST', body: { url } });
  if (got.kind === 'pdf') { const r = await textFromPdf(b64ToFile(got.bytes, got.filename || '文件.pdf', 'application/pdf'), { prefer: 'text', onProgress }); return { label: got.title || url, text: r.text || '' }; }
  return { label: got.title || url, text: got.text || '' };
}

/** 收資料的小方塊：貼文字、選檔案（可多個）、貼網址。
 * 「加入資料」：轉成文字後交給 onAdd(text)（建立聚會用）；「只轉成文字」：把結果顯示在下面，可修改、複製、下載 TXT／Word（不建立聚會）。 */
export function materialBox({ onAdd, note = '', busy = () => {} } = {}) {
  const ta = h('textarea.inp', { rows: 5, placeholder: '直接貼上文字：聚會綱目、會議提案、議程…' });
  const url = h('input.inp', { type: 'text', placeholder: '或貼網址（網頁、PDF、YouTube）' });
  const pick = h('input', { type: 'file', multiple: true, accept: MATERIAL_DOC_ACCEPT, hidden: true });
  const pickImg = h('input', { type: 'file', multiple: true, accept: MATERIAL_IMG_ACCEPT, hidden: true });
  const chosen = h('div.hint');
  let files = [];
  const drawFiles = () => { chosen.textContent = files.length ? '已選：' + files.map(f => f.name).join('、') : ''; };
  for (const el of [pick, pickImg]) el.addEventListener('change', () => { files = [...files, ...el.files]; el.value = ''; drawFiles(); });
  const msg = h('p.hint', { role: 'status' });
  const notes = h('ul.tl.ocr-notes');
  const result = h('textarea.inp.ocr-result', { rows: 12, hidden: true, 'aria-label': '轉出來的文字' });
  const dl = h('div.row.wrap', { hidden: true },
    h('button.btn.sm', { type: 'button', onclick: () => exportTxt(textBlocks(result.value), '轉出文字') }, '下載 TXT'),
    h('button.btn.sm', { type: 'button', onclick: () => exportDocx(textBlocks(result.value), '轉出文字') }, '下載 Word'),
    h('button.btn.sm', { type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(result.value); toast('已複製'); } catch { result.select(); toast('請按複製', 'err'); } } }, '複製'));
  const resultHint = h('p.hint', { hidden: true }, '文字裡的〔?〕是看不清楚或兩個 AI 讀法不同的地方，請對照原稿修改（直接改下面的文字框），再下載。');
  async function read(max = MATERIAL_MAX_CHARS) {
    const parts = [];
    if (ta.value.trim()) parts.push({ label: '', text: ta.value });
    if (!parts.length && !files.length && !url.value.trim()) { toast('請貼上文字、選檔案或貼網址', 'err'); return null; }
    await loadOpenCC(); notes.replaceChildren();
    for (const [k, f] of files.entries()) {
      msg.textContent = `正在讀取 ${f.name}（${k + 1}/${files.length}）…`;
      try { const r = await fileToMaterialText(f, (v, t) => { if (t) msg.textContent = `${f.name}：${t}`; }); parts.push(r); if (r.note) notes.append(h('li', null, r.note)); }
      catch (e) { toast(`「${f.name}」：${e.message}`, 'err'); }
    }
    if (url.value.trim()) {
      msg.textContent = '正在由後端抓取網址…';
      try { parts.push(await urlToMaterialText(url.value.trim())); } catch (e) { toast('網址：' + e.message, 'err'); }
    }
    const got = joinMaterial(parts.map(p => ({ ...p, text: p.note ? p.text : normalizeChinese(p.text, { wording: false }) })), max);
    if (!got.text) { msg.textContent = '沒有讀到文字。'; return null; }
    return got;
  }
  const clear = () => { ta.value = ''; url.value = ''; files = []; drawFiles(); };
  const guard = fn => async () => {
    add.disabled = only.disabled = true; busy(true);
    try { await fn(); } catch (e) { msg.textContent = ''; toast('失敗：' + e.message, 'err'); }
    finally { add.disabled = only.disabled = false; busy(false); }
  };
  const add = h('button.btn.primary', { type: 'button', onclick: guard(async () => {
    const got = await read(); if (!got) return;
    await onAdd(got.text, { truncated: got.truncated, full: got.full });
    clear(); msg.textContent = got.truncated ? `已加入（資料有 ${got.full.toLocaleString()} 字，只留前 ${MATERIAL_MAX_CHARS.toLocaleString()} 字）` : '已加入';
  }) }, '加入資料');
  const only = h('button.btn', { type: 'button', onclick: guard(async () => {
    const got = await read(Infinity); if (!got) return;
    result.value = got.text; result.hidden = dl.hidden = resultHint.hidden = false;
    msg.textContent = `轉好了，共 ${got.text.length.toLocaleString()} 字。`;
  }) }, '只轉成文字（可下載）');
  return h('div.material-box', null,
    note ? h('p.hint', null, note) : null, ta,
    h('div.row.wrap', null, h('button.btn.sm', { type: 'button', onclick: () => pick.click() }, '選擇檔案（PDF、Word、文字檔）'), pick,
      h('button.btn.sm', { type: 'button', onclick: () => pickImg.click() }, '選照片／拍照'), pickImg), chosen,
    url, h('div.row.wrap', null, onAdd ? add : null, only), msg, notes, resultHint, result, dl);
}

const textBlocks = t => String(t || '').split('\n').filter(x => x.trim()).map(x => ({ k: 'text', runs: [{ t: x }] }));
