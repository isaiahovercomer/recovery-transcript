// 掃描檔／照片轉文字（0.45.0）：Claude 與 Gemini 各讀一次，以 Claude 為主；兩邊不同的地方標〔?〕。
import { generate, generateClaude } from './gemini.js';
import { fileToBase64 } from './ui.js';
import { settings } from './store.js';
import { normalizeChinese, loadOpenCC } from './text.js';
import { compareOcr } from './ocr-compare.js';

const ASK_PDF = '請把這份 PDF 逐頁轉寫成繁體中文純文字，頁與頁之間空一行。要求：逐字照原文，不要摘要、不要改寫、不要補充；保留原本的段落與編號（壹、一、1、a 等）；看不清楚的字寫成〔?〕；只輸出轉寫的文字。';
const ASK_IMG = '請把這張圖片的文字逐字轉寫成繁體中文純文字。要求：逐字照原文，不要摘要、不要改寫；保留原本的段落與編號；看不清楚的字寫成〔?〕；只輸出轉寫的文字。';
const CLAUDE_MAX_BYTES = 20 * 1048576;   // Claude 的 PDF 上限 32MB（base64 後會變大），保守抓 20MB；更大的只用 Gemini

async function viaClaude(file, isPdf) {
  if (file.size > CLAUDE_MAX_BYTES) throw new Error('檔案太大，Claude 不讀');
  const data = await fileToBase64(file);
  const { text } = await generateClaude([{ inline: { mime: isPdf ? 'application/pdf' : (file.type || 'image/jpeg'), data } }, { text: isPdf ? ASK_PDF : ASK_IMG }], { maxTokens: 32000 });
  return text;
}
async function viaGemini(file, isPdf) {
  const data = await fileToBase64(file);
  const { text } = await generate([{ inline: { mime: isPdf ? 'application/pdf' : (file.type || 'image/jpeg'), data } }, { text: isPdf ? ASK_PDF : ASK_IMG }], { model: settings.get().models.ocr, temperature: 0.1 });
  return text;
}

/**
 * 回傳 { text, diffs, engines:['Claude','Gemini'], note }。兩家都成功：比對；只有一家成功：直接用它並在 note 說明；都失敗：丟錯。
 */
export async function ocrDual(file, { isPdf, onProgress } = {}) {
  await loadOpenCC();
  onProgress && onProgress(0.7, 'Claude 與 Gemini 同時辨識中（可能要 1～3 分鐘）…');
  const [c, g] = await Promise.allSettled([viaClaude(file, isPdf), viaGemini(file, isPdf)]);
  const ct = c.status === 'fulfilled' ? String(c.value || '').trim() : '';
  const gt = g.status === 'fulfilled' ? String(g.value || '').trim() : '';
  const fix = t => normalizeChinese(t, { wording: false }).trim();
  if (ct && gt) { const r = compareOcr(fix(ct), fix(gt)); return { ...r, text: r.text, engines: ['Claude', 'Gemini'], note: r.same ? '兩個 AI 讀的結果一致' : `兩個 AI 有 ${r.diffs.length} 處讀法不同，已在文字裡標〔?〕，請核對` }; }
  if (ct) return { text: fix(ct), diffs: [], engines: ['Claude'], single: true, note: 'Gemini 沒有回應（' + (g.reason?.message || '失敗') + '），只有 Claude 的結果，沒有比對' };
  if (gt) return { text: fix(gt), diffs: [], engines: ['Gemini'], single: true, note: 'Claude 沒有回應（' + (c.reason?.message || '失敗') + '），只有 Gemini 的結果，沒有比對' };
  throw new Error('兩個 AI 都沒辨識成功：' + (c.reason?.message || '') + '／' + (g.reason?.message || ''));
}
