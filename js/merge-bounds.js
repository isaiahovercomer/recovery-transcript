// 合併對齊的切分邊界：引號不可中斷、句界對齊、逐字稿覆蓋比對。不依賴登入或 AI。
import { parseTranscript, refRuns, HL } from './doc.js';
import { splitSentences } from './text.js';
import { settings } from './store.js';

/** 未閉合的『』「」“” 計數（開 − 閉）。 */
export function quoteBalance(text) {
  const s = String(text || '');
  const opens = (s.match(/[「『“]/g) || []).length;
  const closes = (s.match(/[」』”]/g) || []).length;
  return opens - closes;
}

/**
 * 斷句若在引號中間切開（例如遇分號），把未結束的引文接回同一單位。
 * 不改文字內容，只合併被切開的片段。
 */
export function coalesceQuotedUnits(list) {
  const out = [];
  let buf = null, bal = 0;
  const flush = () => { if (buf) out.push(buf); buf = null; bal = 0; };
  for (const u of list || []) {
    if (!u || u.block) { flush(); if (u) out.push(u); continue; }
    if (buf && buf.pi === u.pi && buf.k === u.k && bal > 0) {
      buf = { ...buf, t: String(buf.t || '') + String(u.t || '') };
      if (u.head) buf.head = String(buf.head || '') + String(u.head || '');
      bal += quoteBalance(u.t);
      if (bal <= 0) flush();
      continue;
    }
    if (buf) flush();
    bal = quoteBalance(u.t);
    if (bal > 0) buf = { ...u };
    else out.push(u);
  }
  flush();
  return out;
}

/**
 * 對齊起點若落在未關閉引號或同一句的後半，往後移到引號結束（或句末）之後。
 * 手動指定的起點不改。
 */
export function snapAlignmentStarts(alignment, units) {
  const list = units || [];
  const n = list.length;
  const prefix = new Array(n + 1).fill(0);
  for (let i = 0; i < n; i++) {
    let b = prefix[i];
    if (list[i] && list[i].block) b = 0;
    else b += quoteBalance((list[i] && list[i].t) || '');
    if (b < 0) b = 0;
    prefix[i + 1] = b;
  }
  const afterQuote = u => {
    if (!(u >= 0 && u < n)) return u;
    if (prefix[u] <= 0) return u;
    let bal = prefix[u];
    let i = u;
    while (i < n && bal > 0) {
      if (!(list[i] && list[i].block)) bal += quoteBalance(list[i].t);
      i++;
    }
    return i < n ? i : n;
  };
  const listA = alignment || [];
  const nextStart = i => {
    for (let k = i + 1; k < listA.length; k++) if (listA[k] && listA[k].unit >= 0) return listA[k].unit;
    return n;
  };
  return listA.map((a, i) => {
    if (!a || a.manual || !(a.unit >= 0)) return a;
    let snapped = afterQuote(a.unit);
    const cap = nextStart(i);
    if (snapped >= cap) snapped = a.unit; // 不可越過下一點起點
    return snapped === a.unit ? a : { ...a, unit: snapped, snapped: true };
  });
}

const COVERAGE_KS = new Set(['p', 'speaker', 'quote', 'verse', 'heading']);
function plainChars(s) {
  return String(s || '').replace(/[\s　]/g, '');
}

/** 比對原稿／翻譯稿與合併（或匯出）blocks 的逐字稿文字，找出遺漏與重複。 */
export function compareTranscriptCoverage(sourceText, blocks) {
  const srcUnits = transcriptUnits(sourceText);
  const srcText = srcUnits.filter(u => !u.block || COVERAGE_KS.has((u.block && u.block.k) || u.k)).map(u => u.block ? (u.block.runs || []).map(r => r.t).join('') : `${u.head || ''}${u.t || ''}`).join('');
  const merged = (blocks || []).filter(b => COVERAGE_KS.has(b.k)).map(b => (b.runs || []).map(r => r.t).join('')).join('');
  const a = plainChars(srcText), b = plainChars(merged);
  // 簡化：用字元計數與最長公共子序列近似之外，直接找來源裏連續片段是否都出現
  let ia = 0, miss = [];
  const window = 24;
  while (ia < a.length) {
    if (b.includes(a.slice(ia, Math.min(a.length, ia + window))) || b.includes(a[ia])) {
      // walk while matching
      const idx = b.indexOf(a.slice(ia, Math.min(a.length, ia + Math.min(window, a.length - ia))));
      if (idx >= 0) {
        let k = 0;
        while (ia + k < a.length && idx + k < b.length && a[ia + k] === b[idx + k]) k++;
        ia += Math.max(1, k);
        continue;
      }
    }
    const start = ia;
    ia++;
    while (ia < a.length && !b.includes(a.slice(ia, Math.min(a.length, ia + window)))) ia++;
    miss.push(a.slice(start, ia));
  }
  // 重複：來源只出現一次、合併出現兩次以上的 18 字片段
  const extras = [];
  const seen = new Map();
  for (let i = 0; i + 18 <= b.length; i++) {
    const g = b.slice(i, i + 18);
    seen.set(g, (seen.get(g) || 0) + 1);
  }
  const srcCount = new Map();
  for (let i = 0; i + 18 <= a.length; i++) {
    const g = a.slice(i, i + 18);
    srcCount.set(g, (srcCount.get(g) || 0) + 1);
  }
  for (const [g, c] of seen) {
    if (c >= 2 && (srcCount.get(g) || 0) < c) extras.push({ snippet: g, source: srcCount.get(g) || 0, merged: c });
  }
  // unique extras by snippet
  const uniq = [];
  const got = new Set();
  for (const e of extras) {
    if (got.has(e.snippet)) continue;
    got.add(e.snippet);
    uniq.push(e);
  }
  return {
    sourceChars: a.length,
    mergedChars: b.length,
    missingChars: miss.join('').length,
    missingSnippets: miss.filter(s => s.length >= 4).slice(0, 20),
    extraSnippets: uniq.slice(0, 20),
    ok: miss.join('').length === 0 && uniq.length === 0,
  };
}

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
  return coalesceQuotedUnits(units);
}



/** 輸出裏屬於逐字稿本文的區塊（不含綱要點、讀經、附列經文） */
export const TRANSCRIPT_BLOCK_KS = new Set(['p', 'speaker', 'quote', 'verse', 'heading']);

/**
 * 對齊最高原則：逐字稿完整、順序不變；對齊只是依序把綱要點插入切分處。
 * 自動對齊的點都有起點（可與下一點同一單位，表示插在下一點之前、沒有獨立正文）。
 * 只有使用者手動選「這點沒有念到」的點沒有起點，仍依綱要順序出現，緊接在下一個已對上點之前。
 * 不會刪減、重排或丢掉任何逐字單位。
 */
export function assembleMergedBlocks(outlineBlocks, units, alignment, { tags = {} } = {}) {
  const list = units || [];
  const al = alignment || [];
  const startOf = new Map();
  al.forEach(a => { if (a && a.unit >= 0) startOf.set(a.unit, a.j); });
  const owner = new Array(list.length).fill(-1);
  let cur = -1;
  for (let u = 0; u < list.length; u++) { if (startOf.has(u)) cur = startOf.get(u); owner[u] = cur; }
  const groups = new Map();
  list.forEach((u, k) => { const j = owner[k]; if (!groups.has(j)) groups.set(j, []); groups.get(j).push(u); });

  const out = [];
  let pj = -1, introDone = false;
  const ob = outlineBlocks || [];
  for (let i = 0; i < ob.length; i++) {
    const b = ob[i];
    if (!b) continue;
    if (b.k !== 'point') { out.push(b); continue; }
    if (!introDone) { pushUnits(out, groups.get(-1) || [], 0, tags); introDone = true; }
    pj++;
    out.push(b);
    while (ob[i + 1] && ob[i + 1].k === 'verses') out.push(ob[++i]);
    pushUnits(out, groups.get(pj) || [], b.level, tags);
  }
  if (!introDone) pushUnits(out, groups.get(-1) || [], 0, tags);
  return out;
}

function pushUnits(out, list, level, tags) {
  const c = (settings.get() && settings.get().colors) || {};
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

function blockRunText(b) {
  return ((b && b.runs) || []).map(r => (r && r.t) || '').join('');
}

/** 去掉空白後的逐字稿正文（已排除綱要點與附列經文等插入內容）。 */
export function transcriptPlainFromBlocks(blocks) {
  return plainChars((blocks || []).filter(b => b && TRANSCRIPT_BLOCK_KS.has(b.k)).map(blockRunText).join(''));
}

/** 來源逐字稿經相同斷句後的正文（去掉空白），用來和合併／匯出比對。 */
export function sourceTranscriptPlain(sourceText) {
  const units = transcriptUnits(sourceText);
  const text = units.map(u => {
    if (u.block) return ((u.block.runs || []).map(r => r.t).join(''));
    return `${u.head || ''}${u.t || ''}`;
  }).join('');
  return plainChars(text);
}

export function outlinePointsFromBlocks(blocks) {
  return (blocks || []).filter(b => b && b.k === 'point').map(b => ({
    label: b.label || '',
    level: b.level || 0,
    text: blockRunText(b),
  }));
}
