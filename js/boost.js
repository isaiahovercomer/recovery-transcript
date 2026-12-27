// 0.54.0：用第二份錄音補強逐字稿／譯文。前台與後端共用的純函式（不碰 DOM、不連網）。
// 兩種：
//   same   同一語言的另一份錄音（別的手機、別的位置錄的）→ 只補主稿漏掉的、聽錯的、不通的地方
//   interp 另一語言的現場口譯 → 講者原話為主：只用來改善譯文；原稿可能聽錯的地方只列出來提醒，永遠不自動改
// AI 只提出「哪一小句換成甚麼」，位置、根據、長度都由程式檢查；有把握的自動採用，其餘等使用者確認，每一處都能還原。
import { chunkTranslation } from './translate-learn.js';

export const BOOST_KINDS = { same: '同一語言的另一份錄音', interp: '另一語言的口譯錄音' };
export const AUTO_CONF = 0.9;
export const MAX_ITEMS_PER_BLOCK = 8;
const CTX = 14;

/** 比對用：去掉標點、空白、大小寫 */
export const bare = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const guarded = line => /^\s*(~ |> |#|@)/.test(line);
const MARKS = /[\uE000-\uF8FF]/;

/** 把各段文字切成一塊一塊（約 1100 字）：[{ seg, a, o }]；orig＝各段對應的講者原文（只有 interp 用） */
export function buildBlocks(segs, orig = null) {
  const out = [];
  (segs || []).forEach((t, seg) => {
    if (!String(t || '').trim()) return;
    const parts = chunkTranslation(t);
    const o = orig ? String(orig[seg] || '') : '';
    // 原文照字數比例切給各塊，前後多留一些（只是給 AI 對照，不必剛好）
    let done = 0; const all = parts.reduce((n, x) => n + x.length, 0) || 1;
    for (const a of parts) {
      const block = { seg, a };
      if (o) { const s = Math.floor(o.length * done / all) - 400, e = Math.ceil(o.length * (done + a.length) / all) + 400; block.o = o.slice(Math.max(0, s), e); }
      done += a.length;
      out.push(block);
    }
  });
  return out;
}

const JSON_ONLY = '只回 JSON，不要其他說明。';
export function boostPrompt(kind, lang = 'zh') {
  if (kind === 'same') return `你是主恢復聚會信息逐字稿的校對員。同一場信息有兩份錄音，各自用語音辨識做成逐字稿：
A＝主稿（已整理過：去了贅字、改了用字）；B＝另一份錄音的逐字稿（沒整理過，有贅字、錯字，會眾聲音也可能混進來）。
任務：找出「A 漏掉、聽錯、或不通」，而 B 清楚可以補正的地方。
規則：
1. A 是主稿。A 通順而且意思合理的地方一律不動，即使 B 寫得不一樣。
2. 同音字、異體字、標點、贅字、重複、語氣詞的差別都不要列；A 刪掉的口頭禪不要補回來。
3. 會眾的應和不要補。A 整理時把重複的話刪掉，不算漏。
4. 不可以自己造句：補進去的字必須是 B 裏真的有的字（只可以改正明顯的同音錯字）。
5. from＝A 裏要改的那一小句，一字不差照抄（在這一塊裏只出現一次，不跨行，${lang === 'en' ? '3～20 個英文字' : '4～40 個字'}）；to＝改好之後的同一小句。漏掉一句話時，from 抄緊接的前一小句，to＝前一小句＋補上的話。
6. kind：missing＝漏掉、misheard＝聽錯、unclear＝A 不通。conf＝0 到 1，只有上下文和 B 都很清楚才給 0.9 以上。
7. 最多 ${MAX_ITEMS_PER_BLOCK} 處；沒有就回空陣列。
${JSON_ONLY}{"items":[{"from":"…","to":"…","kind":"missing","why":"一句話說明","conf":0.95}]}`;
  const zh = lang === 'zh';   // lang＝口譯（也就是譯文）的語言
  return `你是主恢復職事信息的翻譯審稿人。
O＝講者原話的逐字稿（${zh ? '英文' : '中文'}，語音辨識，前後可能多出一些）；A＝目前的${zh ? '中文' : '英文'}譯文；B＝現場口譯的逐字稿（語音辨識，沒整理過）。
講者的原話永遠為主。做兩件事：
一、tr：A 有漏譯、譯錯、生硬不達意，而 B 說得更準、又合乎 O 的地方。
二、src：B 清楚說了某個意思，而 O 在同一處明顯不通，很可能是 O 聽錯了。只是提醒，要保守。
規則：
1. 口譯常有漏譯、簡化、加話、說錯：O 沒有的意思不可以加進 A。只是換個說法、意思一樣的不要列。
2. tr 的 from＝A 裏那一小句，一字不差照抄（在 A 裏只出現一次，不跨行）；to＝改好之後的同一小句，沿用 B 的說法，合乎職事用語。
3. src 的 from＝O 裏那一小句，一字不差照抄；to＝你認為講者原來說的話（用 O 的語言）。
4. conf＝0 到 1，只有 O 和 B 都清楚支持才給 0.9 以上。
5. tr 最多 ${MAX_ITEMS_PER_BLOCK} 處、src 最多 3 處；沒有就給空陣列。
${JSON_ONLY}{"tr":[{"from":"…","to":"…","why":"一句話說明","conf":0.9}],"src":[{"from":"…","to":"…","why":"…","conf":0.6}]}`;
}
export const boostInput = (kind, block, interp) => (kind === 'same' ? `A（主稿）：\n${block.a}\n\nB（另一份錄音）：\n${interp}`
  : `O（講者原話）：\n${block.o || '（沒有對應的原文：src 給空陣列）'}\n\nA（目前譯文）：\n${block.a}\n\nB（現場口譯）：\n${interp}`);

/** from → to 真正不同的部分（去掉前後相同的字） */
export function diffCore(from, to) {
  const a = [...from], b = [...to];
  let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let j = 0; while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  return { del: a.slice(i, a.length - j).join(''), ins: b.slice(i, b.length - j).join('') };
}
/** ins 有沒有根據：字真的在第二份錄音的逐字稿裏（英文以整個字為單位，補滿半個字） */
function grounded(ins, to, interpBare) {
  const x = bare(ins);
  if (!x) return false;
  return interpBare.includes(x) || (/[a-z]/.test(x) && String(to).toLowerCase().split(/[^a-z0-9']+/).filter(w => w && x.includes(w)).every(w => interpBare.includes(bare(w))) && bare(to).length > 0 && interpBare.includes(bare(to)));
}
const NUMS = /[0-9二三四五六七八九十百千]/;

function one(x, hay, o, interpBare, score, target) {
  const from = String(x && x.from || '').trim(), to = String(x && x.to || '').trim();
  if (from.length < 2 || from.length > 240 || !to || from === to || /\n/.test(from) || /\n/.test(to) || MARKS.test(to)) return null;
  const at = hay.indexOf(from);
  if (at < 0 || hay.indexOf(from, at + 1) >= 0) return null;                 // 找不到、或不只一處：不能確定改哪裏
  const ls = hay.lastIndexOf('\n', at) + 1; let le = hay.indexOf('\n', at); if (le < 0) le = hay.length;
  if (guarded(hay.slice(ls, le)) && (target !== 'text' || !/^@/.test(hay.slice(ls, le)) || /^@/.test(from) || /@/.test(to))) return null;   // 經文、引文行不動；發言者行只動內容
  if (bare(from) === bare(to)) return null;                                   // 只差標點
  const { del, ins } = diffCore(from, to);
  if (to.length > from.length + 160) return null;
  const conf = Math.max(0, Math.min(1, Number(x.conf) || 0));
  const has = grounded(ins, to, interpBare);
  if (target === 'text' && ins && !has) return null;                          // 主稿：補的字在第二份錄音裏找不到 → 不收
  const auto = target !== 'src' && conf >= AUTO_CONF && has && score >= 0.4 && !NUMS.test(del + ins) && !MARKS.test(from)
    && (del ? bare(del).length <= 24 && bare(ins).length <= Math.max(30, bare(del).length * 3) : bare(ins).length <= 60);
  return { seg: o.seg, target, from, to, pre: hay.slice(Math.max(ls, at - CTX), at), post: hay.slice(at + from.length, Math.min(le, at + from.length + CTX)),
    kind: target === 'src' ? 'src' : target === 'tr' ? 'tr' : ['missing', 'misheard', 'unclear'].includes(x.kind) ? x.kind : (del ? 'misheard' : 'missing'),
    why: String(x.why || '').slice(0, 200), conf, auto, ins: bare(ins || to).slice(0, 40) };
}
/** 整理 AI 的回答：每一條都要對得上原文、有根據；同一塊裏互相重疊的只留把握大的 */
export function cleanBoost(kind, data, block, interp, score = 1) {
  const ib = bare(interp), out = [];
  const take = (list, max, hay, target) => { for (const x of (Array.isArray(list) ? list : []).slice(0, max)) { const r = one(x, hay, block, ib, score, target); if (r) out.push(r); } };
  if (kind === 'same') take(data && data.items, MAX_ITEMS_PER_BLOCK, block.a, 'text');
  else { take(data && data.tr, MAX_ITEMS_PER_BLOCK, block.a, 'tr'); if (block.o) take(data && data.src, 3, block.o, 'src'); }
  const keep = [];
  for (const r of out.sort((a, b) => b.conf - a.conf)) if (!keep.some(k => k.target === r.target && (k.from.includes(r.from) || r.from.includes(k.from)))) keep.push(r);
  return keep;
}

/* ---------- 前台：把一處套進文字／還原 ---------- */
/** 在 text 裏找 pre＋what＋post；前後文對不上時，整段只出現一次才算。回傳位置或 -1 */
export function locate(text, what, pre = '', post = '') {
  const t = String(text || '');
  if (!what) return -1;
  for (const [a, b] of [[pre, post], [pre, ''], ['', post]]) {
    if (!a && !b) continue;
    const i = t.indexOf(a + what + b);
    if (i >= 0 && t.indexOf(a + what + b, i + 1) < 0) return i + a.length;
  }
  const i = t.indexOf(what);
  return i >= 0 && t.indexOf(what, i + 1) < 0 ? i : -1;
}
export function swapText(text, from, to, pre, post) {
  const i = locate(text, from, pre, post);
  return i < 0 ? null : text.slice(0, i) + to + text.slice(i + from.length);
}
const STAGES_NEWEST = ['final', 'quote', 'para', 'correct', 'clean', 'raw'];
const has = v => v != null && String(v).trim() !== '';

/**
 * 套用（on=true）或還原（on=false）一處。改得到就回 true；文字已經被改過、找不到就回 false，什麼都不動。
 * text／src：改最新那一版逐字稿；有「書報核對」等衍生版本時，分段那一版也一起改，之後重建才不會不見。
 */
export function setBoostItem(p, it, on) {
  const [a, b] = on ? [it.from, it.to] : [it.to, it.from];
  if (it.target === 'tr') {
    const tr = p.translation, c = tr && tr.chunks && tr.chunks[it.seg];
    const v = has(c) ? swapText(c, a, b, it.pre, it.post) : null;
    if (v == null) return false;
    tr.chunks[it.seg] = v; return true;
  }
  const segs = it.target === 'src' ? [...Array((p.audio && p.audio.chunks || []).length).keys()] : [it.seg];
  const hits = [];
  for (const i of segs) {
    const st = STAGES_NEWEST.find(s => has(((p.stages || {})[s] || [])[i]));
    if (!st) continue;
    const v = swapText(p.stages[st][i], a, b, it.pre, it.post);
    if (v != null) hits.push([i, st, v]);
  }
  if (hits.length !== 1) return false;
  const [i, st, v] = hits[0];
  p.stages[st][i] = v;
  if ((st === 'quote' || st === 'final') && has((p.stages.para || [])[i])) { const w = swapText(p.stages.para[i], a, b, it.pre, it.post); if (w != null) p.stages.para[i] = w; }
  for (const q of p.quotes || []) if (q && q.chunk === i && typeof q.spoken === 'string' && q.spoken.includes(a)) q.spoken = q.spoken.split(a).join(b);
  return true;
}
/** 後端做完的清單放進聚會：有把握的先套用。回傳 { auto, todo } */
export function receiveBoost(p, job, items) {
  const box = p.boost || (p.boost = { items: [] });
  // 上一次還沒決定的換成新的一批；採用過的留着（才能還原）
  const old = (box.items || []).filter(x => x.state === 'auto' || x.state === 'yes');
  let auto = 0, todo = 0;
  const fresh = (items || []).map((x, k) => {
    const it = { ...x, id: job.id + ':' + k, job: job.id, state: 'todo' };
    if (it.auto && setBoostItem(p, it, true)) { it.state = 'auto'; auto++; } else todo++;
    return it;
  });
  box.items = [...fresh, ...old]; delete box.job; box.last = { id: job.id, kind: job.kind, name: job.name || '', at: Date.now(), n: fresh.length };
  return { auto, todo };
}
/** 一處大約在主錄音的第幾秒 */
export function mainTimeOf(p, it) {
  const cs = (p.audio && p.audio.chunks) || [];
  if (it.target === 'tr') {   // 譯文單位和錄音分段不一定對應：照全文比例估
    const all = (p.translation && p.translation.chunks) || [], len = all.reduce((n, x) => n + String(x || '').length, 0) || 1;
    const before = all.slice(0, it.seg).reduce((n, x) => n + String(x || '').length, 0);
    const c = String(all[it.seg] || ''), at = Math.max(0, locate(c, it.state === 'auto' || it.state === 'yes' ? it.to : it.from, it.pre, it.post));
    return (Number(p.audio && p.audio.duration) || 0) * (before + at) / len;
  }
  for (const c of it.target === 'src' ? cs : [cs[it.seg]].filter(Boolean)) {
    const st = STAGES_NEWEST.find(s => has(((p.stages || {})[s] || [])[c.i])); if (!st) continue;
    const t = p.stages[st][c.i], on = it.state === 'auto' || it.state === 'yes';
    const at = locate(t, on ? it.to : it.from, it.pre, it.post);
    if (at >= 0) return (Number(c.start) || 0) + (Number(c.dur) || 0) * at / Math.max(1, t.length);
  }
  return cs[it.seg] ? Number(cs[it.seg].start) || 0 : 0;
}
/** 一處大約在第二份錄音的第幾秒（後端用；texts＝每 segSec 一段的辨識文字，total＝錄音總長，最後一段比較短） */
export function secondTimeOf(texts, segSec, interp, ins, total = 0) {
  const parts = (texts || []).map(bare), all = parts.join('');
  const key = bare(interp);
  let base = key ? all.indexOf(key.slice(0, 24)) : -1;
  if (base < 0) return 0;
  const k = ins ? key.indexOf(ins) : -1;
  let pos = base + Math.max(0, k);
  for (let i = 0; i < parts.length; i++) { if (pos < parts[i].length) { const len = total > i * segSec ? Math.min(segSec, total - i * segSec) : segSec; return i * segSec + len * pos / Math.max(1, parts[i].length); } pos -= parts[i].length; }
  return 0;
}
