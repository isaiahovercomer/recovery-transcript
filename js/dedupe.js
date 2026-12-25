// 0.48.5：偵測「整段內容貼了兩次以上」並自動只留完整的第一次（純函式，不碰 DOM）。
// 背景：講者的信息逐字稿／譯文在某些情況下會整篇出現兩遍（例如同一份錄音上傳了兩次、後端流程與手動貼上都寫進同一場聚會、
// 翻譯單位重複）。這裏不猜原因，只看文字本身：一段（或連續幾段）與前面已留下的內容幾乎一樣，而且夠長，就判為重複貼上。
// 判斷用「字串片段指紋」：把每段去掉空白標點後切成連續 6 字的片段，一段裏 70% 以上的片段在前面出現過就算重複。
// 為了不誤刪講者真的重複講的話（例如宣讀兩次同一節經文、「阿們」），門檻是：重複的連續內容至少 260 字（去標點後）。

const norm = s => String(s || '').replace(/[\s\u3000]+/g, '').replace(/[。．.！!？?，,、；;：:「」『』“”"'（）()—─…\-]/g, '');
const K = 6;
function shingles(n) {
  const out = [];
  for (let i = 0; i + K <= n.length; i++) out.push(n.slice(i, i + K));
  return out;
}

/**
 * 找出重複段落。回傳 { text, removed:[{index,chars,preview,dupOf}], removedChars }。
 * opts.minRun：連續重複的最少字數（預設 260）；opts.ratio：一段算重複的相似比例（預設 0.7）。
 */
export function dedupeBlocks(text, opts = {}) {
  const minRun = opts.minRun || 260, ratio = opts.ratio || 0.5;
  const src = String(text || '');
  // 以「句」為單位（保留各句後面的標點與換行），第二份的分段和第一份不同時也抓得到
  const units = src.match(/[^。！？!?\n]*(?:[。！？!?]+[」』”）)]*|\n+|$)/g).filter(u => u !== '');
  const info = units.map(u => ({ p: u, n: norm(u) }));
  const seen = new Map();
  const dup = new Array(units.length).fill(false);
  const dupOf = new Array(units.length).fill(-1);
  // 句子很短時單句不判斷，改看前後各 2 句合起來（滑動視窗）
  for (let i = 0; i < info.length; i++) {
    let n = info[i].n, lo = i, hi = i;
    while (n.length < 40 && (lo > 0 || hi < info.length - 1)) {
      if (hi < info.length - 1) { hi++; n += info[hi].n; }
      if (n.length < 40 && lo > 0) { lo--; n = info[lo].n + n; }
      if (hi - lo >= 4) break;
    }
    const sh = shingles(n);
    if (sh.length >= 8) {
      let hit = 0; const from = new Map();
      for (const g of sh) { if (seen.has(g)) { hit++; const j = seen.get(g); from.set(j, (from.get(j) || 0) + 1); } }
      if (hit / sh.length >= ratio) { dup[i] = true; dupOf[i] = [...from.entries()].sort((a, b) => b[1] - a[1])[0][0]; }
    }
    if (!dup[i]) for (const g of shingles(info[i].n)) if (!seen.has(g)) seen.set(g, i);
  }
  const drop = new Set(), removed = [];
  let i = 0;
  while (i < info.length) {
    if (!dup[i]) { i++; continue; }
    let j = i, chars = 0, last = i;
    while (j < info.length) {
      if (dup[j]) { chars += info[j].n.length; last = j; j++; }
      else if (info[j].n.length <= 120 && dup.slice(j + 1, j + 4).some(Boolean)) j++;
      else break;
    }
    if (chars >= minRun) {
      for (let k = i; k <= last; k++) drop.add(k);
      removed.push({ index: i, to: last, chars, preview: info[i].p.replace(/\s+/g, ' ').slice(0, 40), dupOf: dupOf[i] });
    }
    i = last + 1;
  }
  if (!drop.size) return { text: src, removed: [], removedChars: 0 };
  const kept = units.filter((_, k) => !drop.has(k)).join('').replace(/\n{3,}/g, '\n\n');
  return { text: kept, removed, removedChars: removed.reduce((s, r) => s + r.chars, 0) };
}

/** 只回傳要不要提醒、重複了多少（不改文字） */
export function hasDuplicateBlocks(text, opts) {
  const r = dedupeBlocks(text, opts);
  return r.removed.length ? { runs: r.removed.length, chars: r.removedChars } : null;
}

/**
 * 診斷：重複是在哪一個環節出現的。依序檢查：各段音檔的原始辨識、各段整理後文字、各段譯文、整篇接起來的原稿、整篇接起來的譯文。
 * 回傳 [{ where, detail }]，空陣列＝都沒有重複。p 是一場聚會物件（要有 stages、translation）。
 */
export function diagnoseDuplicates(p, { fullText, translationText } = {}) {
  const out = [];
  const stages = (p && p.stages) || {};
  const chunkDup = arr => {
    const hits = [];
    const sig = (arr || []).map(t => shingles(norm(t)));
    for (let i = 0; i < sig.length; i++) for (let j = i + 1; j < sig.length; j++) {
      if (sig[i].length < 60 || sig[j].length < 60) continue;
      const si = new Set(sig[i]); let m = 0; for (const g of sig[j]) if (si.has(g)) m++;
      if (m / sig[j].length >= 0.7) hits.push([i + 1, j + 1]);
    }
    return hits;
  };
  for (const k of ['raw', 'clean', 'correct', 'para', 'quote', 'final']) {
    const h = chunkDup(stages[k]);
    if (h.length) out.push({ where: `辨識／整理階段「${k}」的第 ${h.map(x => x.join('、')).join('；')} 段內容幾乎一樣`, cause: '同一份錄音（或內容相同的兩個音檔）被當成兩段放進來——常見原因是重複上傳，或自動流程做完後又手動再加一次' });
  }
  const tr = (p && p.translation && p.translation.chunks) || [];
  const th = chunkDup(tr);
  if (th.length) out.push({ where: `譯文第 ${th.map(x => x.join('、')).join('；')} 段內容幾乎一樣`, cause: '翻譯單位重複：原稿本身有重複，或後端與前台各翻一次再寫進同一場聚會' });
  if (fullText) { const r = dedupeBlocks(fullText(p)); if (r.removed.length && !out.length) out.push({ where: `整篇原稿接起來後有 ${r.removed.length} 處重複（共約 ${r.removedChars} 字）`, cause: '重複在原稿裏就有（不是各段之間的問題）：可能是同一段文字被貼了兩次' }); }
  if (translationText) { const r = dedupeBlocks(translationText(p)); if (r.removed.length && !out.some(x => /譯文/.test(x.where))) out.push({ where: `整篇譯文接起來後有 ${r.removed.length} 處重複（共約 ${r.removedChars} 字）`, cause: '重複出現在翻譯結果裏' }); }
  return out;
}
