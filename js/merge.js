// 綱要＋逐字稿合併；重點標註
import { parseOutline, parseTranscript, refRuns, HL } from './doc.js';
import { splitSentences, containment, REF_RE, getVerses, parseRefs, formatRefZh, verseLabel } from './text.js';
import { settings } from './store.js';
import { generateJSON, currentTextProvider } from './gemini.js';
import { P } from './prompts.js';
import { overridesForMerge } from './merge-source.js';

/** 逐字稿 → 句子單位（經文、引文、小標整塊算一個） */
export function transcriptUnits(text) {
  const blocks = parseTranscript(text);
  const units = []; let sid = 0;
  blocks.forEach((b, pi) => {
    const t = b.runs.map(r => r.t).join('');
    if (b.k === 'p' || b.k === 'speaker') {
      let first = true;
      const head = b.k === 'speaker' ? b.runs[0].t : '';
      const body = b.k === 'speaker' ? t.slice(head.length) : t;
      for (const s of splitSentences(body)) {
        units.push({ k: b.k, pi, t: s, sid: sid++, head: first ? head : '' }); first = false;
      }
    } else units.push({ k: b.k, pi, t, block: b });
  });
  return units;
}

/** 讓綱要點方便比對：拿掉出處、編號後的標點 */
const pointCore = t => t.replace(REF_RE, '').replace(/[─—]+\s*$/, '').replace(/[─—]+(?=[。：:.])/, '');

export function align(points, units, { threshold = 0.7, overrides = {} } = {}) {
  const res = []; let ptr = 0;
  points.forEach((pt, j) => {
    const core = pointCore(pt.text);
    if (overrides[j] != null) {
      const u = overrides[j];
      res.push({ j, unit: u, score: u >= 0 ? scoreAt(core, units, u) : 0, manual: true });
      if (u >= 0) ptr = u + 1;
      return;
    }
    let best = -1, bestScore = 0;
    const limit = Math.min(units.length, ptr + 600);
    for (let u = ptr; u < limit; u++) {
      if (units[u].block) continue;
      const sc = scoreAt(core, units, u);
      if (sc >= threshold) {
        best = u; bestScore = sc;
        // 視窗會往後多帶幾句，所以「前一句」也可能過門檻：往後挪到仍保有最高分的最後一句（＝真正念綱要的那一句）
        for (let v = u + 1; v < Math.min(limit, u + 6); v++) {
          if (units[v].block) break;
          const s2 = scoreAt(core, units, v);
          if (s2 >= bestScore - 0.03) { best = v; bestScore = Math.max(bestScore, s2); } else break;
        }
        break;
      }
    }
    res.push({ j, unit: best, score: bestScore });
    if (best >= 0) ptr = best + 1;
  });
  return res;
}
function scoreAt(core, units, u) {
  let w = ''; const need = core.length * 1.4 + 4;
  for (let k = u; k < units.length && k < u + 6 && w.length < need; k++) { if (units[k].block) break; w += units[k].t; }
  return containment(core, w);
}
/** 給「手動指定」用：找分數最高的幾句 */
export function candidates(point, units, n = 8) {
  const core = pointCore(point.text);
  return units.map((u, i) => ({ i, t: u.t, score: u.block ? 0 : scoreAt(core, units, i) }))
    .sort((a, b) => b.score - a.score).slice(0, n);
}

/** 綱要 blocks（可生成綱目附經文）
 * 依「綱目附經文」標準：每個出處逐節列在該點（或讀經）下面，一節一行「弗3:16　經文」；
 * 一個出處 10 節以內逐節列出，超過 10 節寫「從畧。」；同一點裏重複的節不再列。 */
export async function outlineBlocks(outlineText, { withVerses = false } = {}) {
  const blocks = parseOutline(outlineText);
  if (!withVerses) return blocks;
  const out = []; let lastBook = null;
  for (const b of blocks) {
    out.push(b);
    if (b.k !== 'point' && b.k !== 'reading') continue;
    const refs = []; REF_RE.lastIndex = 0; let m;
    const text = b.runs.map(r => r.t).join('');
    while ((m = REF_RE.exec(text))) { const rs = parseRefs(m[0], lastBook); if (rs.length) lastBook = rs[rs.length - 1].osis; refs.push(...rs); }
    if (!refs.length) continue;
    const lines = [], seen = new Set();
    for (const r of refs.slice(0, 40)) {
      const to = Math.max(r.from, r.to || r.from);
      if (to - r.from + 1 > 10) { lines.push(`${verseLabel({ ...r, to })}　從畧。`); continue; }
      for (const v of await getVerses({ ...r, to })) {
        const key = `${r.osis}.${r.ch}.${v.n}`;
        if (seen.has(key)) continue; seen.add(key);
        lines.push(`${verseLabel({ osis: r.osis, ch: r.ch, from: v.n })}　${v.zh}`);
      }
    }
    if (lines.length) out.push({ k: 'verses', level: b.k === 'reading' ? 0 : b.level, runs: [{ t: lines.join('\n'), color: settings.get().colors.verse }] });
  }
  return out;
}

/** 產生合併文件 */
export async function buildMerged(p, transcriptText) {
  const s = settings.get();
  const ob = await outlineBlocks(p.outline.text, { withVerses: p.outline.withVerses });
  const units = transcriptUnits(transcriptText);
  const ptBlocks = ob.filter(b => b.k === 'point');
  const points = ptBlocks.map(b => ({ text: b.runs.map(r => r.t).join(''), level: b.level, label: b.label }));
  const al = align(points, units, { threshold: (s.matchThreshold || 70) / 100, overrides: overridesForMerge(p, transcriptText) });
  const startOf = new Map(); al.forEach(a => { if (a.unit >= 0) startOf.set(a.unit, a.j); });
  const tags = (p.analysis && p.analysis.tags) || {};
  // 依「每點從哪一句開始」把句子分給各點
  const owner = new Array(units.length).fill(-1); let cur = -1;
  for (let u = 0; u < units.length; u++) { if (startOf.has(u)) cur = startOf.get(u); owner[u] = cur; }
  const groups = new Map(); // j(-1=前言) → units
  units.forEach((u, k) => { const j = owner[k]; if (!groups.has(j)) groups.set(j, []); groups.get(j).push(u); });

  const out = []; let pj = -1, introDone = false;
  for (let i = 0; i < ob.length; i++) {
    const b = ob[i];
    if (b.k !== 'point') { out.push(b); continue; }
    if (!introDone) { pushUnits(out, groups.get(-1) || [], 0, tags); introDone = true; }
    pj++;
    // 綱要點後面若有附經文，先放經文再放逐字稿
    out.push(b);
    while (ob[i + 1] && ob[i + 1].k === 'verses') out.push(ob[++i]);
    pushUnits(out, groups.get(pj) || [], b.level, tags);
  }
  if (!introDone) pushUnits(out, groups.get(-1) || [], 0, tags);
  return { blocks: out, alignment: al, points, units };
}

function pushUnits(out, list, level, tags) {
  const c = settings.get().colors;
  let curPi = null, cur = null;
  for (const u of list) {
    if (u.block) { out.push({ ...u.block, level }); curPi = null; cur = null; continue; }
    if (u.pi !== curPi || !cur) {
      cur = { k: u.k === 'speaker' ? 'speaker' : 'p', level, runs: [] }; out.push(cur); curPi = u.pi;
    }
    if (u.head) cur.runs.push({ t: u.head, color: c.transcript, bold: true });
    const tag = tags[u.sid];
    const base = { color: c.transcript, ...(tag && HL[tag] ? { bg: HL[tag].css, bgDocx: HL[tag].docx } : {}) };
    cur.runs.push(...refRuns(u.t, base));
  }
}

/** 只有逐字稿（沒有綱要）時的 blocks，也套用標註 */
export function transcriptBlocks(text, p) {
  const tags = (p && p.analysis && p.analysis.tags) || {};
  const out = []; pushUnits(out, transcriptUnits(text), 0, tags);
  return out;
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
