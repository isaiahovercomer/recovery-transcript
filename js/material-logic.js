// 聚會資料的純函式（不碰瀏覽器，方便測試）
export const MATERIAL_MAX_CHARS = 20000;   // 一場聚會「聚會資料」的字數上限（太長的資料送給 AI 也只會稀釋重點）
// 0.45.0：手機上 accept 一有 image/*，Android 會只跳「相機／相片和影片」的挑選器，選不到 PDF、Word。
// 所以文件和照片分成兩個按鈕：文件的 accept 不含 image/*（直接開檔案管理員），照片另一個按鈕。
export const MATERIAL_DOC_ACCEPT = '.pdf,.docx,.doc,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain';
export const MATERIAL_IMG_ACCEPT = 'image/*';
export const MATERIAL_ACCEPT = MATERIAL_DOC_ACCEPT + ',' + MATERIAL_IMG_ACCEPT;

const isPdf = f => /\.pdf$/i.test(f.name) || f.type === 'application/pdf';
const isDocx = f => /\.docx$/i.test(f.name) || f.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const isTxt = f => /\.(txt|md)$/i.test(f.name) || f.type === 'text/plain';
const isImg = f => /^image\//.test(f.type || '') || /\.(jpe?g|png|webp|heic|heif|gif)$/i.test(f.name);

/** 這個檔案是哪一類：'txt' | 'docx' | 'pdf' | 'image' | ''（不支援；舊版 .doc 也算不支援） */
export function materialKind(f) {
  if (isTxt(f)) return 'txt'; if (isDocx(f)) return 'docx'; if (isPdf(f)) return 'pdf'; if (isImg(f)) return 'image';
  return '';
}

/** 把幾段資料接成一份：每段前面標來源（只有一段又沒有標題時不加標題）；超過上限的部分截掉並回報 */
export function joinMaterial(parts, max = MATERIAL_MAX_CHARS) {
  const ps = parts.map(p => ({ label: String(p.label || '').trim(), text: String(p.text || '').trim() })).filter(p => p.text);
  let text = ps.length === 1 ? ps[0].text : ps.map(p => (p.label ? `【${p.label}】\n` : '') + p.text).join('\n\n');
  const full = text.length;
  if (text.length > max) text = text.slice(0, max);
  return { text, truncated: full > max, full };
}

