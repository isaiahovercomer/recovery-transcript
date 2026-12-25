// 0.48.5：偵測「整段內容貼了兩次以上」並自動只留完整的第一次（純函式，不碰 DOM）。
// 背景：講者的信息逐字稿／譯文在某些情況下會整篇出現兩遍（例如同一份錄音上傳了兩次、後端流程與手動貼上都寫進同一場聚會、
// 翻譯單位重複）。這裏不猜原因，只看文字本身：一段（或連續幾段）與前面已留下的內容幾乎一樣，而且夠長，就判為重複貼上。
// 判斷用「字串片段指紋」：把每句去掉空白標點後切成連續 6 字的片段，看前面有沒有出現過（門檻見 dedupeBlocks）。

const norm = s => String(s || '').replace(/[\s\u3000]+/g, '').replace(/[。．.！!？?，,、；;：:「」『』“”"'（）()—─…\-]/g, '');
const K = 6;
function shingles(n) {
  const out = [];
  for (let i = 0; i + K <= n.length; i++) out.push(n.slice(i, i + K));
  return out;
}

/**
 * 找出整段重複。回傳 { text, removed:[{index,to,chars,preview,dupOf}], removedChars }。
 * 0.48.6：原則是「寧可留下重複，不可刪掉只出現一次的話」：
 *   - 每一句只看它自己：八成以上的片段在前面出現過才算重複；夾在重複段之間、但前面沒有的句子一律保留。
 *   - 很短的句子（「阿們。」）只有前後都是重複、而且前面有一模一樣的，才跟著刪。
 *   - 連續重複的內容合計要到 minRun（預設 600 字）才動，講者再念一次經文、重述重點不受影響。
 */
export function dedupeBlocks(text, opts = {}) {
  const minRun = opts.minRun || 600, ratio = opts.ratio || 0.8, minUnit = 12;
  const src = String(text || '');
  const units = src.match(/[^。！？!?\n]*(?:[。！？!?]+[」』”）)]*|\n+|$)/g).filter(u => u !== '');
  const info = units.map(u => ({ p: u, n: norm(u) }));
  const seen = new Map(), exact = new Set();
  const state = new Array(units.length).fill('new'); // new｜dup｜short（短句，前面有一樣的）｜blank
  const dupOf = new Array(units.length).fill(-1);
  for (let i = 0; i < info.length; i++) {
    const n = info[i].n;
    if (!n) { state[i] = 'blank'; continue; }
    if (n.length < minUnit) { if (exact.has(n)) state[i] = 'short'; exact.add(n); continue; }
    const sh = shingles(n);
    let hit = 0, first = -1;
    for (const g of sh) if (seen.has(g)) { hit++; if (first < 0) first = seen.get(g); }
    if (hit / sh.length >= ratio) { state[i] = 'dup'; dupOf[i] = first; }
    else for (const g of sh) if (!seen.has(g)) seen.set(g, i);
  }
  const drop = new Set(), removed = [];
  for (let i = 0; i < info.length;) {
    if (state[i] !== 'dup') { i++; continue; }
    // 一串重複：中間可以夾少量新內容（合計 160 字內），但新內容會留下
    let last = i, chars = 0, gap = 0;
    for (let j = i; j < info.length; j++) {
      if (state[j] === 'dup') { chars += info[j].n.length; last = j; gap = 0; }
      else if (state[j] === 'new') { gap += info[j].n.length; if (gap > 160) break; }
    }
    if (chars >= minRun) {
      const near = (k, d) => { for (k += d; k >= i && k <= last; k += d) if (state[k] !== 'blank' && state[k] !== 'short') return state[k] === 'dup'; return false; };
      for (let k = i; k <= last; k++) if (state[k] === 'dup' || (state[k] === 'short' && near(k, -1) && near(k, 1))) drop.add(k);
      removed.push({ index: i, to: last, chars, preview: info[i].p.replace(/\s+/g, ' ').slice(0, 40), dupOf: dupOf[i] });
    }
    i = last + 1;
  }
  if (!drop.size) return { text: src, removed: [], removedChars: 0 };
  const kept = units.filter((_, k) => !drop.has(k)).join('').replace(/\n{3,}/g, '\n\n').replace(/\n+$/, m => (/\n$/.test(src) ? m : ''));
  return { text: kept, removed, removedChars: removed.reduce((x, r) => x + r.chars, 0) };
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

/**
 * 0.48.7：移除「緊接着、一字不差又出現一次」的整段內容（至少 min 字，預設 300）。
 * 這是系統錯誤才會留下的痕跡（同一批譯文被接進來兩次），人講話不會連續幾百字連標點都一樣，所以可以自動處理、不必問。
 * 比對時不看空白與換行；保留第一次，拿掉緊接在後面的那一次；有三次以上會一直處理到沒有為止。
 * 回傳 { text, removed: [{ at, chars }], removedChars }（chars 以不含空白計）。
 */
export function removeTandemRepeats(text, { min = 300 } = {}) {
  let cur = String(text || '');
  const removed = [];
  const K = 24;
  for (let round = 0; round < 8; round++) {
    const map = [];
    let z = '';
    for (let i = 0; i < cur.length; i++) { const ch = cur[i]; if (!/\s/.test(ch)) { z += ch; map.push(i); } }
    if (z.length < min * 2) break;
    const pos = new Map();
    let hit = null;
    for (let i = 0; i + K <= z.length && !hit; i++) {
      const g = z.slice(i, i + K);
      const j = pos.get(g);
      if (j == null) { pos.set(g, i); continue; }
      const d = i - j;
      if (d < min) continue;
      // 從 j 起長度 d 的一段，緊接着（從 i 起）又出現一次；第二次若剛好到全文結尾可以少幾個字
      const second = z.slice(i, i + d);
      if (second.length >= Math.max(min, d * 0.9) && z.slice(j, j + second.length) === second && (second.length === d || i + second.length === z.length)) hit = { i, len: second.length };
    }
    if (!hit) break;
    // 往前、往後把同一個重複區間對齊到段落開頭比較乾淨：直接切掉 [i, i+len) 這一段（旋轉後結果相同）
    const from = map[hit.i], to = hit.i + hit.len < map.length ? map[hit.i + hit.len] : cur.length;
    cur = (cur.slice(0, from).replace(/[ \t]+$/, '') + cur.slice(to)).replace(/\n{3,}/g, '\n\n');
    removed.push({ at: from, chars: hit.len });
  }
  return { text: removed.length ? cur.trim() : String(text || ''), removed, removedChars: removed.reduce((s, r) => s + r.chars, 0) };
}
