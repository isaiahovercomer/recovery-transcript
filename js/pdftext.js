// 在瀏覽器擷取 PDF 文字。幾乎沒有文字的頁面視為掃描頁，交給呼叫端做 OCR。

let loading;
function loadScript(src) {
  return new Promise((res, rej) => {
    if (window.pdfjsLib) return res();
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => res();
    s.onerror = () => rej(new Error('無法載入 PDF 文字擷取元件'));
    document.head.appendChild(s);
  });
}
async function lib() {
  loading = loading || loadScript(new URL('../vendor/pdfjs/pdf.min.js', import.meta.url).href).then(() => {
    const pdfjs = window.pdfjsLib;
    if (!pdfjs) throw new Error('無法載入 PDF 文字擷取元件');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.js', import.meta.url).href;
    return pdfjs;
  });
  return loading;
}

/** lines：依 pdf.js 的行尾記號（hasEOL）保留換行（0.52.0 職事文字校對要逐行標行號）；豫設照舊用空白串起來。 */
export async function extractPdfText(file, onProgress, { lines = false } = {}) {
  const pdfjs = await lib();
  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjs.getDocument({ data }).promise;
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    onProgress && onProgress((i - 1) / pdf.numPages, `擷取第 ${i}／${pdf.numPages} 頁文字`);
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const text = lines
      ? content.items.map(it => (it.str || '') + (it.hasEOL ? '\n' : '')).join('').replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+\n/g, '\n').trim()
      : content.items.map(it => it.str || '').join(' ').replace(/[ \t]{2,}/g, ' ').trim();
    pages.push({ page: i, text });
  }
  const text = pages.map((p, i) => (i ? '\n\f\n' : '') + p.text).join('\n').trim();
  const thin = pages.filter(p => p.text.length < 24).length;
  return { pages, text, pageCount: pdf.numPages, thin: !text || thin >= Math.ceil(pages.length / 2) };
}

/** 把文字很少的頁面畫成圖，供掃描頁 OCR。最多 40 頁。 */
export async function renderThinPages(file, pages, onProgress) {
  const pdfjs = await lib();
  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjs.getDocument({ data }).promise;
  const targets = (pages || []).filter(p => p.text.length < 24).slice(0, 40);
  const out = [];
  for (let n = 0; n < targets.length; n++) {
    const info = targets[n];
    onProgress && onProgress(n / targets.length, `準備掃描頁第 ${info.page} 頁`);
    const page = await pdf.getPage(info.page);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(1.5, 1400 / Math.max(1, base.width)) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.72));
    out.push({ page: info.page, blob });
  }
  return out;
}

/** PDF 有幾頁（只讀目錄，很快） */
export async function pdfPageCount(file) {
  const pdfjs = await lib();
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const n = pdf.numPages; try { pdf.destroy(); } catch {}
  return n;
}
