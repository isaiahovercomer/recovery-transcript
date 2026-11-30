// 以內嵌、子集化的思源宋體（Noto Serif TC）產出可選取、可搜尋的文字 PDF。
// pdf-lib 與字型都在第一次按「PDF」時才載入，不拖慢開頁。
import { layoutDocument } from './pdf-export.js';

export const PDF_LIB_SCRIPTS = [
  'vendor/pdf-lib/fontkit.umd.min.js',
  'vendor/pdf-lib/pdf-lib.min.js',
];

/** 第一次匯出時下載；已快取後可離線使用。 */
export const PDF_FONT_CDN = {
  regular: 'https://cdn.jsdelivr.net/gh/notofonts/noto-cjk@Serif2.003/Serif/SubsetOTF/TC/NotoSerifTC-Regular.otf',
  bold: 'https://cdn.jsdelivr.net/gh/notofonts/noto-cjk@Serif2.003/Serif/SubsetOTF/TC/NotoSerifTC-Bold.otf',
};

export const PDF_FONT_CACHE = 'pdf-fonts-v1';

function loadScript(src) {
  return new Promise((res, rej) => {
    if (typeof document === 'undefined') return rej(new Error('無法在此環境載入腳本'));
    if (document.querySelector(`script[src="${src}"]`)) return res();
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => res();
    s.onerror = () => rej(new Error('載入失敗：' + src));
    document.head.appendChild(s);
  });
}

function vendorUrl(rel) {
  return new URL('../' + rel, import.meta.url).href;
}

let pdfLibLoading;
export async function loadPdfLib() {
  if (pdfLibLoading) return pdfLibLoading;
  pdfLibLoading = (async () => {
    if (typeof document !== 'undefined') {
      if (!(window.fontkit && window.PDFLib)) {
        await loadScript(vendorUrl(PDF_LIB_SCRIPTS[0]));
        await loadScript(vendorUrl(PDF_LIB_SCRIPTS[1]));
      }
      if (!window.PDFLib || !window.fontkit) throw new Error('無法載入 PDF 元件');
      return { pdfLib: window.PDFLib, fontkit: window.fontkit };
    }
    const pdfLib = await import('../vendor/pdf-lib/pdf-lib.esm.min.js');
    const { createRequire } = await import('node:module');
    const require = createRequire(import.meta.url);
    const fontkit = require('../vendor/pdf-lib/fontkit.umd.min.js');
    return { pdfLib, fontkit };
  })();
  try {
    return await pdfLibLoading;
  } catch (e) {
    pdfLibLoading = null;
    throw e;
  }
}

async function cachedFetch(url) {
  if (typeof caches !== 'undefined') {
    const c = await caches.open(PDF_FONT_CACHE);
    const hit = await c.match(url);
    if (hit && hit.ok) return new Uint8Array(await hit.arrayBuffer());
    const r = await fetch(url);
    if (!r.ok) throw new Error('無法載入中文字型');
    try { await c.put(url, r.clone()); } catch { /* 私密模式或容量不足時仍可用這次的結果 */ }
    return new Uint8Array(await r.arrayBuffer());
  }
  if (typeof fetch === 'function') {
    const r = await fetch(url);
    if (!r.ok) throw new Error('無法載入中文字型');
    return new Uint8Array(await r.arrayBuffer());
  }
  const { readFile } = await import('node:fs/promises');
  const { fileURLToPath } = await import('node:url');
  const path = url.startsWith('file:') ? fileURLToPath(url) : url;
  return new Uint8Array(await readFile(path));
}

export async function loadPdfFonts(onProgress, opts = {}) {
  if (opts.fontBytes && opts.fontBytes.regular) return opts.fontBytes;
  const urls = { ...PDF_FONT_CDN, ...(opts.fontUrls || {}) };
  if (onProgress) onProgress('正在載入中文字型（第一次約 16MB，之後可離線使用）…');
  const [regular, bold] = await Promise.all([cachedFetch(urls.regular), cachedFetch(urls.bold)]);
  return { regular, bold };
}

export function parseFontCss(font) {
  const s = String(font || '');
  const italic = /\bitalic\b/i.test(s);
  const bold = /\bbold\b/i.test(s);
  const m = s.match(/(\d+(?:\.\d+)?)px/);
  const size = m ? parseFloat(m[1]) : 12;
  let kind = 'serif';
  if (/Times New Roman|\bTimes\b/.test(s)) kind = 'tnr';
  else if (/BiauKai|DFKai-SB|標楷體|Kaiti TC|STKaiti/.test(s)) kind = 'kai';
  return { italic, bold, size, kind };
}

export function parseCssColor(input) {
  const s = String(input || '').trim();
  if (!s || s === 'transparent') return s === 'transparent' ? { r: 0, g: 0, b: 0, a: 0 } : null;
  let m = s.match(/^#([0-9a-f]{3,8})$/i);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = h.split('').map(ch => ch + ch).join('');
    if (h.length === 6 || h.length === 8) {
      return {
        r: parseInt(h.slice(0, 2), 16) / 255,
        g: parseInt(h.slice(2, 4), 16) / 255,
        b: parseInt(h.slice(4, 6), 16) / 255,
        a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
      };
    }
  }
  m = s.match(/^rgba?\(\s*([^)]+)\)$/i);
  if (m) {
    const parts = m[1].split(/[,\s\/]+/).filter(Boolean);
    // also support "rgba(255, 214, 0, .38)"
    const raw = m[1].split(',').map(x => x.trim()).filter(Boolean);
    const use = raw.length >= 3 ? raw : parts;
    if (use.length >= 3) {
      const chan = (v, isAlpha) => {
        if (/%$/.test(v)) return Math.min(1, Math.max(0, parseFloat(v) / 100));
        const n = parseFloat(v);
        if (isAlpha) return Math.min(1, Math.max(0, n));
        return Math.min(1, Math.max(0, n / 255));
      };
      return { r: chan(use[0], false), g: chan(use[1], false), b: chan(use[2], false), a: use[3] != null ? chan(use[3], true) : 1 };
    }
  }
  return null;
}

export function isAsciiText(t) {
  for (const ch of String(t || '')) {
    if ((ch.codePointAt(0) || 0) > 0x7f) return false;
  }
  return true;
}

function styleOf(font, style) {
  const parsed = parseFontCss(font);
  return {
    size: (style && style.size) || parsed.size,
    bold: style && style.bold != null ? !!style.bold : parsed.bold,
    italic: style && style.italic != null ? !!style.italic : parsed.italic,
    kind: (style && style.kind) || parsed.kind,
  };
}

function drawTextPlain(page, text, opts) {
  const t = String(text || '');
  if (!t) return;
  try {
    page.drawText(t, opts);
    return;
  } catch { /* 缺字時改逐字寫，略過無法編碼的字 */ }
  let x = opts.x;
  for (const ch of t) {
    try {
      page.drawText(ch, { ...opts, x });
      x += opts.font.widthOfTextAtSize(ch, opts.size);
    } catch {
      x += opts.size * 0.5;
    }
  }
}

/** 斜體：在文字座標原點做 x 方向傾斜，避免 pdf-lib xSkew 以頁面原點切變把整行拉開。 */
function safeDrawText(page, text, opts, ops) {
  const skew = opts && opts.italicSkew;
  const rest = { ...opts };
  delete rest.italicSkew;
  delete rest.xSkew;
  if (!skew || !ops) return drawTextPlain(page, text, rest);
  const { pushGraphicsState, popGraphicsState, concatTransformationMatrix, toRadians, degrees } = ops;
  const k = Math.tan(toRadians(degrees(12)));
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(1, 0, k, 1, rest.x, rest.y),
  );
  drawTextPlain(page, text, { ...rest, x: 0, y: 0 });
  page.pushOperators(popGraphicsState());
}

async function embedImage(doc, it) {
  try {
    let bytes = it.bytes;
    if (!bytes) return null;
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (u8[0] === 0x89 && u8[1] === 0x50) return await doc.embedPng(u8);
    return await doc.embedJpg(u8);
  } catch {
    return null;
  }
}

/**
 * 依既有 layoutDocument 排版，寫出內嵌子集字型的文字 PDF（Uint8Array）。
 * opts.pdfLib、opts.fontkit、opts.fontBytes.regular 必填；opts.fontBytes.bold 可省略。
 */
export async function buildTextPdfBytes(blocks, opts = {}, onProgress) {
  const pdfLib = opts.pdfLib;
  const fontkit = opts.fontkit;
  const fontBytes = opts.fontBytes;
  if (!pdfLib || !fontkit) throw new Error('缺少 PDF 元件');
  if (!fontBytes || !fontBytes.regular) throw new Error('缺少中文字型');

  const { PDFDocument, rgb, StandardFonts, degrees, toRadians, pushGraphicsState, popGraphicsState, concatTransformationMatrix } = pdfLib;
  const textOps = { pushGraphicsState, popGraphicsState, concatTransformationMatrix, toRadians, degrees };
  if (onProgress) onProgress('正在嵌入字型…');
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(String(opts.title || '未命名'));
  doc.setProducer('recovery-transcript pdf-export');
  doc.setCreator('主恢復信息逐字稿與會議記錄生成器');

  const fontR = await doc.embedFont(fontBytes.regular, { subset: true });
  const fontB = await doc.embedFont(fontBytes.bold || fontBytes.regular, { subset: true });
  const timesR = await doc.embedFont(StandardFonts.TimesRoman);
  const timesB = await doc.embedFont(StandardFonts.TimesRomanBold);
  const timesI = await doc.embedFont(StandardFonts.TimesRomanItalic);
  const timesBI = await doc.embedFont(StandardFonts.TimesRomanBoldItalic);

  const pickFont = (st, text) => {
    if (st.kind === 'tnr' && isAsciiText(text)) {
      if (st.bold && st.italic) return timesBI;
      if (st.bold) return timesB;
      if (st.italic) return timesI;
      return timesR;
    }
    return st.bold ? fontB : fontR;
  };

  const measure = (text, font, style) => {
    const t = String(text || '');
    if (!t) return 0;
    const st = styleOf(font, style);
    try { return pickFont(st, t).widthOfTextAtSize(t, st.size); }
    catch { return [...t].reduce((w, ch) => {
      try { return w + pickFont(st, ch).widthOfTextAtSize(ch, st.size); }
      catch { return w + st.size * ((ch.codePointAt(0) || 0) > 0x7f ? 1 : 0.5); }
    }, 0); }
  };

  const laid = opts.laid || layoutDocument(blocks, { ...opts, measure });
  const W = laid.paper.w, H = laid.paper.h;
  const { l: ml, t: mt, b: mb } = laid.margins;
  const total = laid.pages.length;
  const yFromTop = y => H - y;
  const toPaint = c => {
    const p = parseCssColor(c) || { r: 0, g: 0, b: 0, a: 1 };
    return { color: rgb(p.r, p.g, p.b), opacity: p.a == null ? 1 : p.a };
  };

  for (let i = 0; i < total; i++) {
    if (onProgress) onProgress(`正在產生 PDF（第 ${i + 1}/${total} 頁）…`);
    const page = doc.addPage([W, H]);

    for (const it of laid.pages[i]) {
      if (it.type === 'line') {
        const base = yFromTop(mt + it.y + it.h * 0.8);
        for (const p of it.parts) {
          if (p.bg) {
            const bg = parseCssColor(p.bg);
            if (bg && bg.a !== 0) {
              const hBox = it.h * 0.92;
              const top = mt + it.y + it.h * 0.08;
              page.drawRectangle({
                x: ml + p.x,
                y: yFromTop(top + hBox),
                width: Math.max(0, p.w || 0),
                height: hBox,
                color: rgb(bg.r, bg.g, bg.b),
                opacity: bg.a == null ? 1 : bg.a,
                borderWidth: 0,
              });
            }
          }
          const st = styleOf(p.font, p);
          const text = String(p.t || '');
          if (text) {
            const col = toPaint(p.color || '#000');
            const font = pickFont(st, text);
            const drawOpts = {
              x: ml + p.x,
              y: base,
              size: st.size,
              font,
              color: col.color,
              opacity: col.opacity,
              italicSkew: !!(st.italic && !(st.kind === 'tnr' && isAsciiText(text))),
            };
            safeDrawText(page, text, drawOpts, textOps);
          }
          if (p.u) {
            const col = toPaint(p.color || '#000');
            page.drawLine({
              start: { x: ml + p.x, y: base - 1 },
              end: { x: ml + (p.x || 0) + (p.w || 0), y: base - 1 },
              thickness: 0.6,
              color: col.color,
              opacity: col.opacity,
            });
          }
        }
      } else if (it.type === 'table-row') {
        const x0 = ml;
        const y0top = mt + it.y;
        const yBottom = yFromTop(y0top + it.h);
        if (it.head) {
          page.drawRectangle({
            x: x0, y: yBottom, width: it.colW * it.cols, height: it.h,
            color: rgb(0xed / 255, 0xed / 255, 0xed / 255),
          });
        }
        const border = rgb(0x99 / 255, 0x99 / 255, 0x99 / 255);
        for (let c = 0; c <= it.cols; c++) {
          page.drawLine({
            start: { x: x0 + c * it.colW, y: yBottom },
            end: { x: x0 + c * it.colW, y: yBottom + it.h },
            thickness: 0.6, color: border,
          });
        }
        page.drawLine({
          start: { x: x0, y: yBottom + it.h },
          end: { x: x0 + it.colW * it.cols, y: yBottom + it.h },
          thickness: 0.6, color: border,
        });
        page.drawLine({
          start: { x: x0, y: yBottom },
          end: { x: x0 + it.colW * it.cols, y: yBottom },
          thickness: 0.6, color: border,
        });
        it.cells.forEach((lines, c) => {
          const lh = (it.size || 11) * 1.37;
          lines.forEach((segs, li) => {
            let cx = x0 + c * it.colW + it.pad;
            const base = yFromTop(y0top + it.pad + (li + 0.8) * lh);
            for (const p of segs) {
              const st = styleOf(p.font, p);
              const text = String(p.t || '');
              const col = toPaint(p.color || '#000');
              if (text) {
                safeDrawText(page, text, {
                  x: cx, y: base, size: st.size || it.size, font: pickFont(st, text),
                  color: col.color, opacity: col.opacity,
                  italicSkew: !!st.italic,
                }, textOps);
              }
              cx += p.w || measure(p.t, p.font, p);
            }
          });
        });
      }
    }

    for (const it of laid.pages[i]) {
      if (it.type !== 'image') continue;
      const img = await embedImage(doc, it);
      if (!img) continue;
      const top = mt + it.y;
      page.drawImage(img, {
        x: ml + it.x,
        y: yFromTop(top + it.h),
        width: it.w,
        height: it.h,
      });
    }

    const num = String(i + 1);
    const footSize = 9;
    const nw = fontR.widthOfTextAtSize(num, footSize);
    page.drawText(num, {
      x: W / 2 - nw / 2,
      y: mb * 0.45,
      size: footSize,
      font: fontR,
      color: rgb(0x55 / 255, 0x55 / 255, 0x55 / 255),
    });
  }

  // fontkit 對完全沒畫過字形的子集字型（例如全文都沒粗體）編碼時會崩潰。
  // 在版心外各畫一個極小空白，確保每個內嵌字型都有至少一個字形。
  const first = doc.getPages()[0];
  if (first) {
    const invis = { x: -50, y: -50, size: 0.01, color: rgb(1, 1, 1), opacity: 0 };
    first.drawText(' ', { ...invis, font: fontR });
    first.drawText(' ', { ...invis, font: fontB });
  }

  if (onProgress) onProgress('正在寫出 PDF…');
  return await doc.save({ useObjectStreams: false });
}

export async function createTextPdfBlob(blocks, opts = {}, onProgress) {
  const libs = (opts.pdfLib && opts.fontkit) ? { pdfLib: opts.pdfLib, fontkit: opts.fontkit } : await loadPdfLib();
  const fontBytes = opts.fontBytes || await loadPdfFonts(onProgress, opts);
  const bytes = await buildTextPdfBytes(blocks, { ...opts, ...libs, fontBytes }, onProgress);
  return new Blob([bytes], { type: 'application/pdf' });
}
