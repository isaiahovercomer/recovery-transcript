// 會議記錄範本第 3 階段（0.33.0）：挑定稿範例、名單與詞彙建議、比對初稿學規則。純函式，前台與測試共用。
import { DRAFT_LIMITS } from './template-schema.js';

export function bigrams(text) {
  const chars = Array.from(String(text || '').toLowerCase().replace(/[^\p{Script=Han}\p{L}\p{N}]/gu, ''));
  return new Set(chars.slice(1).map((c, i) => chars[i] + c));
}
export function similarity(a, b) {
  const x = bigrams(a), y = bigrams(b);
  const union = new Set([...x, ...y]);
  return union.size ? [...x].filter(v => y.has(v)).length / union.size : 0;
}
/** 共用範本的範例由後端放進提示詞：前台只送這個記號，後端換成範例全文（別人讀不到原文） */
export const EXAMPLES_MARKER_RE = /\[\[RT_EXAMPLES:(tpl-[a-z0-9-]{4,64})\]\]/g;
export const examplesMarker = id => `[[RT_EXAMPLES:${id}]]`;
/** 提示詞裏的【過去的定稿範例】一段（前台與後端共用，兩邊一字不差） */
export function examplesSection(examples) {
  if (!Array.isArray(examples) || !examples.length) return '';
  return '【過去的定稿範例】（只學格式、用字與記錄的詳細程度，不要抄裏面的內容；這次的內容一律以逐字稿為準）\n' + examples.map((e, i) => `--- 範例 ${i + 1}：${e.title || ''}${e.meetDate ? '（' + e.meetDate + '）' : ''} ---\n${e.text}`).join('\n\n');
}
export function pickExamples(examples, transcript, { sections = [], max = 3, budget = 12000, perExample = 6000 } = {}) {
  let left = Math.max(0, budget);
  return (Array.isArray(examples) ? examples : []).map(e => ({ ...e, score: similarity(transcript, e.text) + 0.05 * sections.filter(s => { const title = typeof s === 'string' ? s : s?.title; return title && String(e.text || '').includes(title); }).length }))
    .sort((a,b) => Number(!!b.pinned) - Number(!!a.pinned) || (a.pinned && b.pinned ? 0 : b.score - a.score) || (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, Math.max(0, max)).flatMap(e => { const text = String(e.text || '').slice(0, Math.min(perExample, left)); left -= text.length; return text ? [{ id:e.id, title:e.title, meetDate:e.meetDate, text, score:e.score, pinned:!!e.pinned }] : []; });
}
// 名單建議：定稿裏出現的「○○弟兄／○○姊妹」，名單上還沒有的。去掉前面黏著的虛詞（請、由、和…），排除泛稱（眾弟兄、各位弟兄…）
const LEAD = /^[請由和與跟及向對給為是的了在把讓請謝感並或同各位眾眾多年輕老年青年全體所有其他這那些位]+/;
const GENERIC = /^(眾|各位|諸位|年輕|年長|青年|老|弟兄|全體|所有|其他|這些|那些|一位|兩位|幾位|多位)$/;
export function rosterSuggestions(finalText, roster = []) {
  const existing = (Array.isArray(roster) ? roster : []).map(x => typeof x === 'string' ? x : Object.values(x || {}).join(' '));
  const out = [];
  for (const m of String(finalText || '').matchAll(/([\u4e00-\u9fff]{1,4})(弟兄|姊妹)/g)) {
    let name = m[1].replace(LEAD, '');
    if (name.length > 3) name = name.slice(-3);
    if (!name || GENERIC.test(name) || /弟兄|姊妹/.test(name)) continue;
    const full = name + m[2];
    if (!out.includes(full) && !existing.some(y => y.includes(full))) out.push(full);
    if (out.length >= 20) break;
  }
  return out;
}
// 詞彙建議：第 2 步校正時保留（勾選）的短詞修正，例如「高峰（非高鋒）」；經文、長句不算
export function glossarySuggestions(corrections, glossary = []) {
  const out = [];
  function visit(v) {
    if (Array.isArray(v)) return v.forEach(visit);
    if (!v || typeof v !== 'object') return;
    const from = v.from || v.wrong || v.original, to = v.to || v.correct || v.corrected;
    if (from && to) {
      const f = String(from).trim(), t = String(to).trim();
      if (v.accepted !== false && v.rejected !== true && v.on !== false && v.type !== 'verse' && f !== t && f.length <= 12 && t.length <= 12 && !/\n/.test(f + t)) out.push(`${t}（非${f}）`);
      return;
    }
    Object.values(v).forEach(visit);
  }
  visit(corrections);
  const have = (Array.isArray(glossary) ? glossary : []).map(String);
  return [...new Set(out)].filter(x => !have.includes(x) && !have.some(g => g.startsWith(x.split('（')[0] + '（'))).slice(0, 20);
}
/** 比對 AI 初稿與定稿，歸納可以重複使用的規則（0～5 條） */
export function learnPrompt({ template } = {}) {
  const rules = (template?.body?.learnedRules || []).map(x => typeof x === 'string' ? x : x.text).filter(Boolean);
  return `你是召會事奉交通的記錄弟兄。下面有同一場會議的兩份紀要：【AI 初稿】是 AI 照範本「${template?.name || '交通會議'}」整理的，【定稿】是記錄弟兄修改後的版本。
請比對兩份，找出記錄弟兄一貫的修改方向，歸納成 0 到 5 條「以後每次都適用」的規則（格式、編號、用字、稱呼、哪些事一定要記、記到多詳細）。

【原則】
1. 規則要是通則，不要把這次會議的事實（人名、數字、日期、決議內容）寫成規則。
2. 只是改錯字、補上這次漏掉的一件事，不算規則；沒有值得歸納的就回空陣列。
3. 健康、休養、請假與私事照會議所說的記，不要建議刪除或淡化。
4. 繁體中文、職事用字；不要使用表情符號或圖示。
5. 不要重複既有的規則${rules.length ? '：\n' + rules.map(r => '- ' + r).join('\n') : '（目前沒有）'}

只輸出 JSON：{"rules":[{"text":"規則","why":"從哪裏看出來（一句話）"}]}`;
}
export function normalizeLearned(raw, existingRules = [], toTrad = x => x) {
  const seen = new Set(existingRules.map(x => typeof x === 'string' ? x.trim() : String(x?.text || '').trim()));
  return (Array.isArray(raw?.rules) ? raw.rules : []).flatMap(r => { const text = String(toTrad(String(r?.text || ''))).trim().slice(0,300); if (!text || seen.has(text)) return []; seen.add(text); return [{text, why:String(toTrad(String(r?.why || ''))).trim().slice(0,300)}]; }).slice(0,5);
}
export function applyLearning(body = {}, { rules = [], roster = [], glossary = [], label = '' } = {}) {
  const result = structuredClone(body);
  const append = (old, add, limit, key) => { const a = Array.isArray(old) ? [...old] : []; const seen = new Set(a.map(key)); for (const x of add) { const k = key(x); if (k && !seen.has(k) && a.length < limit) { a.push(x); seen.add(k); } } return a; };
  result.learnedRules = append(result.learnedRules, rules.map(r => ({text: String(typeof r === 'string' ? r : r.text || '').trim().slice(0,300), from:[], by:'learned', note:label})), DRAFT_LIMITS.rules, x => typeof x === 'string' ? x : x?.text);
  result.roster = append(result.roster, roster.map(x => String(x).trim().slice(0,DRAFT_LIMITS.item)), DRAFT_LIMITS.list, x => typeof x === 'string' ? x : x?.name);
  result.glossary = append(result.glossary, glossary.map(x => String(x).trim().slice(0,DRAFT_LIMITS.item)), DRAFT_LIMITS.list, x => x);
  return result;
}
