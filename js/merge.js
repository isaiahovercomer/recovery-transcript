// 綱要＋逐字稿合併；重點標註。
// 最高原則：逐字稿完整、順序不變；對齊只是依序把綱要點插入切分處，不得刪減或重排逐字內容。
import { parseOutline, HL } from './doc.js';
import { keepOutlineEssentials } from './outline-parse.js';
import { getVerses, verseLabel, corpusStatus } from './text.js';
import { extractRefs, linesForOutlineRefs } from './zh-refs.js';
import { settings } from './store.js';
import { generateJSON, currentTextProvider } from './gemini.js';
import { P } from './prompts.js';
import { overridesForMerge, reflowMergedBlocks } from './merge-source.js';
import { align, candidates, pointCore } from './align.js';
export { align, candidates, pointCore };
export { transcriptUnits, quoteBalance, coalesceQuotedUnits, snapAlignmentStarts, compareTranscriptCoverage } from './merge-bounds.js';
import { transcriptUnits, snapAlignmentStarts, assembleMergedBlocks } from './merge-bounds.js';
export { assembleMergedBlocks, transcriptPlainFromBlocks, sourceTranscriptPlain, outlinePointsFromBlocks, TRANSCRIPT_BLOCK_KS } from './merge-bounds.js';


/** 綱要 blocks（可生成綱目附經文）
 * 依「綱目附經文」標準：每個出處逐節列在該點（或讀經）下面，一節一行「弗3:16　經文」；
 * 一個出處（含跨章範圍）40 節以內逐節列出，超過 40 節寫「從畧。」；同一點裏重複的節不再列。 */
export async function outlineBlocks(outlineText, { withVerses = false } = {}) {
  const blocks = parseOutline(keepOutlineEssentials(outlineText));   // 0.48.3：預覽、匯出、合併一律先清掉 tags、關鍵字、重複標題等不相干的行（不只貼上那一刻）
  if (!withVerses) return blocks;
  if (blocks.some(b => b.k === 'verses')) return blocks;   // 0.45.2：文字裡已經附好經文就直接用，不再重複生成
  const out = []; let lastBook = null;
  const fails0 = corpusStatus().fails; let missed = 0;
  for (const b of blocks) {
    out.push(b);
    if (b.k !== 'point' && b.k !== 'reading') continue;
    const text = b.runs.map(r => r.t).join('');
    const refs = extractRefs(text, lastBook);
    if (refs.length) lastBook = refs[refs.length - 1].osis;
    if (!refs.length) continue;
    const lines = await linesForOutlineRefs(refs, getVerses, verseLabel);
    if (lines.length) out.push({ k: 'verses', level: b.k === 'reading' ? 0 : b.level, runs: [{ t: lines.join('\n'), color: settings.get().colors.verse }] });
    else missed++;
  }
  // 有出處卻一節都沒附上，而且這期間語料讀取失敗：讓畫面說清楚（不是「這份綱目沒有經節」）
  out.corpusFailed = missed > 0 && corpusStatus().fails > fails0;
  return out;
}

/** 產生合併文件 */
export async function buildMerged(p, transcriptText, { alignment } = {}) {
  const s = settings.get();
  const ob = await outlineBlocks(p.outline.text, { withVerses: p.outline.withVerses });
  const units = transcriptUnits(transcriptText);
  const ptBlocks = ob.filter(b => b.k === 'point');
  const points = ptBlocks.map(b => ({ text: b.runs.map(r => r.t).join(''), level: b.level, label: b.label }));
  const saved = Array.isArray(alignment) ? alignment : null;
  const al = (saved && saved.length === points.length)
    ? saved.map((a, j) => ({ j, unit: a.unit, score: a.score || 0, manual: !!a.manual }))
    : align(points, units, { threshold: (s.matchThreshold || 70) / 100, overrides: overridesForMerge(p, transcriptText) });
  const alSnapped = snapAlignmentStarts(al, units);
  const tags = (p.analysis && p.analysis.tags) || {};
  const out = assembleMergedBlocks(ob, units, alSnapped, { tags });
  return { blocks: reflowMergedBlocks(out), alignment: alSnapped, points, units };
}

/** 只有逐字稿（沒有綱要）時的 blocks，也套用標註 */
export function transcriptBlocks(text, p) {
  const tags = (p && p.analysis && p.analysis.tags) || {};
  return reflowMergedBlocks(assembleMergedBlocks([], transcriptUnits(text), [], { tags }));
}

/* ---------- 重點標註（模型只回傳句號與類別） ---------- */
export async function analyze(p, text, onProgress) {
  const units = transcriptUnits(text).filter(u => !u.block);
  const tags = {};
  const BATCH = 220;
  for (let k = 0; k < units.length; k += BATCH) {
    const part = units.slice(k, k + BATCH);
    const numbered = part.map(u => `[${u.sid}] ${u.t}`).join('\n');
    const note = (prov = currentTextProvider()) => `正在交給 ${prov} 標註重點：已分析 ${k}/${units.length} 句`;
    const batches = Math.max(1, Math.ceil(units.length / BATCH));
    const bi = Math.floor(k / BATCH) + 1;
    onProgress && onProgress(k / units.length, note(), { waiting: true, index: bi, total: batches, chars: numbered.length });
    const { data } = await generateJSON([{ text: numbered }], {
      system: P.analyze, model: settings.get().models.analyze, thinking: 'low',
      onProvider: nextProv => onProgress && onProgress(k / units.length, note(nextProv), { waiting: true, index: bi, total: batches, chars: numbered.length }),
    });
    for (const t of data.tags || []) if (HL[t.c] && part.some(u => u.sid === +t.i)) tags[+t.i] = t.c;
  }
  p.analysis = { tags, sig: sig(text), at: Date.now() };
}
export const sig = t => { let h = 0; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return h + ':' + t.length; };
