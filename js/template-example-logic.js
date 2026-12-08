// 「新增範例」的純函式（不碰瀏覽器，方便測試）
import { normalizeChinese } from './text.js';

export const EXAMPLE_MAX_CHARS = 30000;   // 後端單份上限（worker/src/templates.js）
export const EXAMPLE_MAX_COUNT = 50;      // 每個範本最多幾份（同上）

/** 整理成要送出的清單：轉繁體、去空白、擋掉空的與太長的；回 { items, problems } */
export function prepareExamples(entries, { existing = 0 } = {}) {
  const items = [], problems = [];
  for (const e of entries) {
    const text = normalizeChinese(String(e.text || ''), { wording: false }).trim();
    const title = String(e.title || '').trim().slice(0, 120);
    if (!text) { problems.push(`「${title || '貼上的文字'}」沒有可讀的文字`); continue; }
    if (text.length > EXAMPLE_MAX_CHARS) { problems.push(`「${title || '貼上的文字'}」有 ${text.length.toLocaleString()} 字，超過單份上限 ${EXAMPLE_MAX_CHARS.toLocaleString()} 字，請分成幾份`); continue; }
    items.push({ title, text, source: e.source || 'paste' });
  }
  if (existing + items.length > EXAMPLE_MAX_COUNT) problems.push(`每個範本最多 ${EXAMPLE_MAX_COUNT} 份範例（已有 ${existing} 份，這次要加 ${items.length} 份）`);
  return { items, problems };
}
