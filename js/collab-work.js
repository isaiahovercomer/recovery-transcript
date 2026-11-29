// 把本機綱要／逐字稿／合併與標註結果同步到後端。
// 0.30.25 起私密聚會也同步（以前只有公開協作的才同步）：文字不再只存在這台瀏覽器，換裝置登入就載得回來。
// 0.30.26 起後端流程也會寫這一份（做完一段寫一段），所以兩邊都有修改時不再整份二選一，改成一段一段合併（mergeRemoteWork）：
// 只有「同一段兩邊都改了、而且改得不一樣」才打住讓使用者選。
import { debounce } from './autosave.js';
import { isTransientNetError } from './net-resume.js';
import { slotSig } from './work-sig.js';

const STAGE_KEYS = ['raw', 'clean', 'correct', 'para', 'quote', 'final'];

/** 本機存檔後再自動上傳的等待時間（毫秒） */
export const WORK_PUSH_DEBOUNCE_MS = 2500;

export function packWork(p) {
  if (!p) return null;
  const outline = p.outline
    ? { text: p.outline.text || '', lang: p.outline.lang === 'en' ? 'en' : 'zh', withVerses: !!p.outline.withVerses }
    : null;
  const stages = {};
  if (p.stages && typeof p.stages === 'object') {
    for (const k of STAGE_KEYS) {
      if (Array.isArray(p.stages[k])) stages[k] = p.stages[k].map(x => (x == null ? null : String(x)));
    }
  }
  return {
    outline,
    stages: Object.keys(stages).length ? stages : null,
    translation: p.translation || null,
    merge: p.merge ? { overrides: p.merge.overrides || {}, result: p.merge.result || null, edited: p.merge.edited || null } : null,
    analysis: p.analysis || null,
    minutes: p.minutes || '',
    speakers: p.speakers || {},
    corrections: p.corrections || [],
    quotes: p.quotes || [],
  };
}

export function workSig(work) {
  return JSON.stringify(work || null);
}

/** 把伺服器回傳的工作稿收成與 packWork 相同的形狀，方便比對內容。 */
export function packRemoteWork(work) {
  if (!work) return null;
  return packWork({
    outline: work.outline,
    stages: work.stages,
    translation: work.translation,
    merge: work.merge,
    analysis: work.analysis,
    minutes: work.minutes,
    speakers: work.speakers,
    corrections: work.corrections,
    quotes: work.quotes,
  });
}

function emptyMerge(m) {
  return !m || (!m.result && !m.edited && (!m.overrides || !Object.keys(m.overrides).length));
}

/** 逐字稿各階段整理成可以比對的樣子：null 和空字串當成一樣、結尾多出來的空段不算、整個階段都是空的就不列 */
function canonStages(st) {
  if (!st || typeof st !== 'object') return null;
  const out = {};
  for (const k of STAGE_KEYS) {
    if (!Array.isArray(st[k])) continue;
    const arr = st[k].map(x => (x == null ? '' : String(x)));
    while (arr.length && !arr[arr.length - 1]) arr.pop();
    if (arr.length) out[k] = arr;
  }
  return Object.keys(out).length ? out : null;
}

function canonicalizePacked(w) {
  if (!w) return null;
  return {
    outline: w.outline || null,
    stages: canonStages(w.stages),
    translation: w.translation || null,
    merge: emptyMerge(w.merge) ? null : w.merge,
    analysis: w.analysis || null,
    minutes: w.minutes || '',
    speakers: w.speakers || {},
    corrections: w.corrections || [],
    quotes: w.quotes || [],
  };
}

export function sameWorkContent(p, work) {
  if (!p || !work) return false;
  return workSig(canonicalizePacked(packWork(p))) === workSig(canonicalizePacked(packRemoteWork(work)));
}

/** 未登入或沒有權限時的說明；空字串表示可以自動上傳。額度用完仍可上傳已有工作稿。 */
export function autoSyncAuthReason(user) {
  if (!user) return '尚未登入，無法自動把工作稿同步到雲端。請先登入。';
  if (user.status === 'pending') return '帳號尚未核准，無法自動把工作稿同步到雲端。';
  if (user.status === 'disabled') return '帳號已停用，無法自動把工作稿同步到雲端。';
  return '';
}

export function workFlagsHaveContent(steps) {
  if (!steps) return false;
  return !!(steps.outline || steps.transcript || steps.merge || steps.analyze || steps.minutes
    || (Number(steps.rev) || 0) > 0 || (Number(steps.updatedAt) || 0) > 0);
}

function holdConflict(p, work, onConflict, conflicts = null) {
  p.workHoldSig = workSig(packWork(p));
  if (conflicts) p.workConflicts = conflicts.slice(0, 40);
  if (onConflict) onConflict(p, work);
}

function textish(v) { return String(v || '').trim(); }
function stagesHaveText(st) {
  return !!(st && Object.values(st).some(a => Array.isArray(a) && a.some(x => textish(x))));
}

export function hasLocalWork(p) {
  if (!p) return false;
  if (textish(p.outline && p.outline.text)) return true;
  if (stagesHaveText(p.stages)) return true;
  if (p.translation && Array.isArray(p.translation.chunks) && p.translation.chunks.some(x => textish(x))) return true;
  if (p.merge && (p.merge.result || p.merge.edited)) return true;
  if (p.analysis && p.analysis.tags && Object.keys(p.analysis.tags).length) return true;
  if (textish(p.minutes)) return true;
  return false;
}

export function workHasContent(work) {
  if (!work) return false;
  if (textish(work.outline && work.outline.text)) return true;
  if (stagesHaveText(work.stages)) return true;
  if (work.translation && Array.isArray(work.translation.chunks) && work.translation.chunks.some(x => textish(x))) return true;
  if (work.merge && (work.merge.result || work.merge.edited)) return true;
  if (work.analysis && work.analysis.tags && Object.keys(work.analysis.tags).length) return true;
  if (textish(work.minutes)) return true;
  return (Number(work.rev) || 0) > 0;
}

export function isWorkDirty(p) {
  if (!p) return false;
  return workSig(packWork(p)) !== (p.workSyncedSig || '');
}

/**
 * 打開時怎麼對待伺服器稿與本機稿。
 * push：本機有稿且伺服器沒有（舊場補上傳）或本機較新已修改。
 * pull：本機沒有，或伺服器較新且本機沒有未上傳的修改。
 * conflict：兩邊都有、伺服器較新，但本機有未上傳修改 → 保留本機。
 */
export function decideWorkSync(p, work) {
  const local = hasLocalWork(p);
  const remote = workHasContent(work);
  const dirty = isWorkDirty(p);
  const syncedAt = Number(p && p.workSyncedAt) || 0;
  const serverAt = Number(work && work.updatedAt) || 0;
  const neverSynced = !syncedAt && !(p && p.workSyncedSig);
  const localOutline = textish(p && p.outline && p.outline.text);
  const remoteOutline = textish(work && work.outline && work.outline.text);
  if (!local && !remote) return 'none';
  if (local && !remote) return 'push';
  // 第一次打開：本機還沒同步過、有別的內容（例如逐字稿）但綱要是空的，而伺服器已有綱要。
  // 0.30.25 以前這裏直接整份拉下（本機還沒傳過的會議記錄、逐字稿可能被換掉）；現在回報 conflict，
  // 由呼叫端逐段合併（mergeRemoteWork）：空的綱要補上伺服器的，本機獨有的內容留着，真的兩邊不一樣才問。
  if (neverSynced && remote && local && !localOutline && remoteOutline) return 'conflict';
  if (!local && remote) return 'pull';
  if (!dirty && serverAt > syncedAt) return 'pull';
  if (!dirty) return 'none';
  if (dirty && serverAt > syncedAt) return 'conflict';
  return 'push';
}

export function applyWorkToProject(p, work, { mark = true } = {}) {
  if (!p || !work) return p;
  if (work.outline) {
    p.outline = p.outline || { text: '', lang: 'zh', withVerses: false };
    p.outline.text = work.outline.text || '';
    if (work.outline.lang) p.outline.lang = work.outline.lang;
    if ('withVerses' in work.outline) p.outline.withVerses = !!work.outline.withVerses;
  }
  if (work.stages) p.stages = work.stages;
  if (work.translation) p.translation = work.translation;
  if (work.merge) {
    p.merge = p.merge || { overrides: {} };
    if (work.merge.overrides) p.merge.overrides = work.merge.overrides;
    if ('result' in work.merge) p.merge.result = work.merge.result;
    if ('edited' in work.merge) p.merge.edited = work.merge.edited;
  }
  if (work.analysis) p.analysis = work.analysis;
  if (work.minutes != null) p.minutes = work.minutes || '';
  if (work.speakers) p.speakers = work.speakers;
  // 校正建議（每一段的原文與一條一條的修改）後端存不完整——只留得下空殼。空殼不能蓋掉這台裝置上完整的那一份，
  // 也不能放進來（第 2 步「校正」那一頁會讀它的 edits）。所以只有後端那份真的帶着 edits 才換。
  if (Array.isArray(work.corrections) && work.corrections.some(c => c && Array.isArray(c.edits))) p.corrections = work.corrections;
  // 舊版雲端只存了書報的簡化欄位（沒有口述原文和狀態）：這台裝置有完整的就不要被蓋成簡化版
  if (work.quotes && (!(p.quotes || []).length || work.quotes.every(q => q && typeof q === 'object' && q.spoken != null))) p.quotes = work.quotes;
  if (mark) markWorkSynced(p, work);
  return p;
}

export function markWorkSynced(p, work) {
  if (!p) return p;
  p.workRev = Number(work && work.rev) || 0;
  p.workSyncedAt = Number(work && work.updatedAt) || Date.now();
  p.workSyncedSig = workSig(packWork(p));
  p.workHoldSig = '';
  delete p.workConflicts;
  p.workBase = baseOf(packWork(p), work, p.workSyncedSig);
  return p;
}

/* ---------- 逐段合併（0.30.26） ---------- */
// 合併的單位：綱要、翻譯、合併結果、標註、會議記錄、發言者、書報各算一塊；逐字稿是「每一段的每一個階段」各算一格。
// 要知道「誰改過」，得記得上次同步時的樣子。本機和後端存的形狀不完全一樣（後端會裁掉一些只有這台裝置用得到的欄位），
// 所以兩邊各記各的指紋：l＝上次同步時本機的樣子、r＝上次同步時後端的樣子；之後各自和自己那一份比，不拿本機的去比後端的。
const MERGE_FIELDS = ['outline', 'translation', 'merge', 'analysis', 'minutes', 'speakers', 'quotes'];
export const MERGE_FIELD_ZH = { outline: '綱要', translation: '翻譯', merge: '合併結果', analysis: '重點標註', minutes: '會議記錄', speakers: '發言者名稱', quotes: '書報核對' };
const STAGE_ZH = { raw: '逐字辨識', clean: '去贅字', correct: '校正', para: '分段', quote: '書報核對', final: '定稿' };

function fieldEmpty(f, v) {
  if (v == null || v === '') return true;
  if (f === 'outline') return !textish(v.text);
  if (f === 'merge') return emptyMerge(v);
  if (f === 'translation') return !(Array.isArray(v.chunks) && v.chunks.some(x => textish(x)));
  if (f === 'analysis') return !(v.tags && Object.keys(v.tags).length) && Object.keys(v).length <= 1;
  if (f === 'minutes') return !textish(v);
  if (Array.isArray(v)) return !v.length;
  if (typeof v === 'object') return !Object.keys(v).length;
  return false;
}
function fieldSig(f, v) {
  if (fieldEmpty(f, v)) return '';
  if (f === 'outline') return slotSig(`${v.text || ''}\u0001${v.lang === 'en' ? 'en' : 'zh'}\u0001${v.withVerses ? 1 : 0}`);
  return slotSig(typeof v === 'string' ? v : JSON.stringify(v));
}
function sigsOf(src) {
  const out = { stages: {} };
  for (const f of MERGE_FIELDS) out[f] = fieldSig(f, src && src[f]);
  const st = (src && src.stages) || {};
  for (const k of STAGE_KEYS) if (Array.isArray(st[k])) out.stages[k] = st[k].map(slotSig);
  return out;
}
/** 記下「上次同步時的樣子」。work 不是後端完整的那一份（例如只有版本號）就不記後端那一半，合併時會保守處理。 */
function baseOf(localPacked, work, syncedSig) {
  const full = !!work && (Number(work.rev) || 0) > 0 && ('stages' in work || 'outline' in work);
  return { for: slotSig(syncedSig || ''), l: sigsOf(localPacked), r: full ? sigsOf(work) : null };
}
/** 這場聚會記着的「上次同步時的樣子」還能不能用（舊版程式同步過之後就對不上了，不能用） */
function usableBase(p) {
  const b = p && p.workBase;
  if (!b || !b.l || b.for !== slotSig(p.workSyncedSig || '')) return null;
  return b;
}
/**
 * 這台裝置上的稿和上次同步時一樣（沒有還沒上傳的修改）、卻還沒有記下「上次同步時的樣子」（0.30.25 以前同步的）：現在補記。
 * 逐字稿各段本機和後端存的一樣是純文字，所以後端那一半也補得出來；其他欄位後端那一半不知道，合併時保守處理。
 */
export function ensureWorkBase(p, work = null) {
  if (!p || usableBase(p) || !p.workSyncedSig || isWorkDirty(p)) return false;
  const l = sigsOf(packWork(p));
  // 手上剛好有後端那一份、而且就是上次同步的那一版：後端那一半也一起記，之後合併就不必保守
  const exact = !!work && (Number(work.rev) || 0) > 0 && (Number(work.rev) || 0) === (Number(p.workRev) || 0) && ('stages' in work || 'outline' in work);
  p.workBase = { for: slotSig(p.workSyncedSig), l, r: exact ? sigsOf(work) : null, rs: l.stages };
  return true;
}

const UNKNOWN = '?';   // 不知道上次同步時的樣子（不會和任何真的指紋相等，所以永遠算「改過了」）
function decideUnit({ same, lNow, lBase, rNow, rBase, lEmpty, rEmpty }) {
  if (same) return { pick: 'same', lc: false };
  // 不知道上次同步時的樣子（undefined）就當成「改過了」
  const lc = lBase !== undefined ? lNow !== lBase : true;
  const rc = rBase !== undefined ? rNow !== rBase : true;
  if (!rc) return { pick: 'L', lc };            // 後端這一塊沒變：用本機的（本機有沒有改都一樣）
  if (!lc) return { pick: 'R', lc };            // 本機沒改：用後端的
  if (lEmpty) return { pick: 'R', lc };         // 兩邊都變了，但本機是空的（例如按了重做先清掉）：用後端的
  if (rEmpty) return { pick: 'L', lc };
  return { pick: 'conflict', lc };              // 同一塊兩邊都改了，而且不一樣
}

/**
 * 逐段合併後端那一份（work）和這台裝置上的稿。
 * prefer：'local'／'remote'——同一塊兩邊都改了的時候用哪一邊；不給的話遇到這種情形就什麼都不動，回傳 ok:false 與衝突清單。
 * 合併成功（ok:true）之後 p 已經是合併後的樣子、同步記號指向後端這一版；本機若還有後端沒有的修改（dirty），
 * isWorkDirty(p) 會是 true，照平常帶版本上傳即可。took＝有幾塊換成了後端的內容（畫面要不要重畫看這個）。
 */
export function mergeRemoteWork(p, work, { prefer = '' } = {}) {
  if (!p || !work) return { ok: false, conflicts: [], took: 0, dirty: false };
  const base = usableBase(p);
  const L = packWork(p);
  // 「如果單純把後端那一份載下來，這台裝置會變成什麼樣」：用和平常載回一樣的規則（書報、校正建議的保護都在裏面），但不動到真的 p。
  // 只拿它來取值（決定用後端的那幾塊就照它換）；「誰改過」各自和自己上次同步時的指紋比，不靠它。
  const view = {
    outline: p.outline ? { ...p.outline } : null, stages: p.stages, translation: p.translation,
    merge: p.merge ? { ...p.merge } : null, analysis: p.analysis, minutes: p.minutes, speakers: p.speakers,
    corrections: p.corrections, quotes: p.quotes,
  };
  applyWorkToProject(view, work, { mark: false });
  const V = packWork(view);
  const picks = {}, conflicts = [];
  // 合併之後新的「上次同步時的樣子」：l＝這一塊本機和後端一致時本機的指紋（還有本機獨有修改的那一塊，沿用舊的，這樣它一直算「改過、還沒傳」）
  const nl = { stages: {} }, nr = sigsOf(work);
  let took = 0, dirty = false;
  const settle = (d, lNow, vNow, lBase) => {
    const pick = d.pick === 'conflict' ? (prefer === 'remote' ? 'R' : prefer === 'local' ? 'L' : 'conflict') : d.pick;
    if (pick === 'R') return { pick, l: vNow };
    if (pick === 'L' && (d.lc || d.pick === 'conflict')) { dirty = true; return { pick, l: lBase !== undefined ? lBase : UNKNOWN }; }
    return { pick, l: lNow };
  };
  for (const f of MERGE_FIELDS) {
    const lNow = fieldSig(f, L[f]), vNow = fieldSig(f, V[f]), rNow = fieldSig(f, work[f]);
    const lBase = base ? base.l[f] : undefined;
    // 「一樣」：載回後端那一份之後這一塊不會變。但後端這一塊是空的、本機有內容時，載回本來就不會動本機——那不是一樣，是本機多出來的
    const same = lNow === vNow && !(!rNow && !!lNow);
    const d = decideUnit({ same, lNow, rNow, lBase, rBase: base && base.r ? base.r[f] : undefined, lEmpty: !lNow, rEmpty: !rNow });
    if (d.pick === 'conflict') conflicts.push({ field: f });
    const r = settle(d, lNow, vNow, lBase);
    picks[f] = r.pick; nl[f] = r.l;
  }
  // 逐字稿各段本機和後端存的一樣是純文字，直接拿後端的來比、來取值
  const lst = L.stages || {}, rst = work.stages || {};
  const stages = {};
  const baseRs = base ? ((base.r && base.r.stages) || base.rs || null) : null;
  for (const k of STAGE_KEYS) {
    const la = Array.isArray(lst[k]) ? lst[k] : null, va = Array.isArray(rst[k]) ? rst[k] : null;
    if (!la && !va) continue;
    const n = Math.max(la ? la.length : 0, va ? va.length : 0);
    const out = [], sig = [];
    const lb = base && base.l.stages[k], rb = baseRs && baseRs[k];
    for (let i = 0; i < n; i++) {
      const l = la ? la[i] : null, v = va ? va[i] : null;
      const lNow = slotSig(l), vNow = slotSig(v), rNow = vNow;
      const lBase = base ? ((lb && lb[i]) || '') : undefined;
      const d = decideUnit({
        same: lNow === vNow && (l == null ? '' : String(l)) === (v == null ? '' : String(v)), lNow, rNow,
        lBase, rBase: baseRs ? ((rb && rb[i]) || '') : undefined, lEmpty: !lNow, rEmpty: !rNow,
      });
      if (d.pick === 'conflict') conflicts.push({ stage: k, i });
      const r = settle(d, lNow, vNow, lBase);
      if (r.pick === 'L') out.push(l == null ? null : l);
      else { out.push(v == null ? (l == null ? null : '') : v); if (r.pick === 'R') took++; }
      sig.push(r.l);
    }
    // 結尾多出來的空段不留（和後端那一份一樣長，才不會被當成「本機有修改」多傳一次）
    while (out.length > (va ? va.length : 0) && !slotSig(out[out.length - 1])) { out.pop(); sig.pop(); }
    if (out.length || va) { stages[k] = out; nl.stages[k] = sig; }
  }
  if (conflicts.length && !prefer) return { ok: false, conflicts, took: 0, dirty: true };
  // 動手：選後端的那幾塊換成「載回後的樣子」，其餘不動
  for (const f of MERGE_FIELDS) {
    if (picks[f] !== 'R') continue;
    took++;
    if (f === 'outline') p.outline = view.outline;
    else p[f] = view[f];
  }
  const other = {};
  for (const [k, v] of Object.entries(p.stages || {})) if (!STAGE_KEYS.includes(k)) other[k] = v;
  p.stages = { ...other, ...stages };
  // 同步記號指向後端這一版。本機還有後端沒有的修改：記號故意和現在的稿對不上（前面加 ~），這樣就一直算「還沒上傳」，直到真的傳上去
  const now = workSig(packWork(p));
  p.workRev = Number(work.rev) || 0;
  p.workSyncedAt = Number(work.updatedAt) || Date.now();
  p.workSyncedSig = dirty ? '~' + now : now;
  p.workHoldSig = '';
  delete p.workConflicts;
  p.workBase = { for: slotSig(p.workSyncedSig), l: nl, r: nr };
  return { ok: true, conflicts, took, dirty };
}

/** 衝突清單寫成人看得懂的一句：「綱要、逐字稿第 3 段（分段）」 */
export function describeConflicts(conflicts, max = 6) {
  const bits = [];
  const seen = new Set();
  for (const c of conflicts || []) {
    const t = c.field ? (MERGE_FIELD_ZH[c.field] || c.field) : `逐字稿第 ${c.i + 1} 段（${STAGE_ZH[c.stage] || c.stage}）`;
    if (!seen.has(t)) { seen.add(t); bits.push(t); }
  }
  return bits.length > max ? bits.slice(0, max).join('、') + ` 等 ${bits.length} 處` : bits.join('、');
}

/** 這場聚會的錄音切成哪幾段（存稿時順便帶給後端，另一台裝置才知道逐字稿有幾段、各是幾分到幾分）。從後端拿來的那一份不再送回去。 */
export function sourceOf(p) {
  const a = p && p.audio;
  if (!a || a.mode === 'text' || a.fromBackend || !Array.isArray(a.chunks) || !a.chunks.length) return null;
  const chunks = [];
  for (const c of a.chunks) {
    if (!c || !(Number(c.dur) > 0) || !(Number(c.start) >= 0)) return null;
    chunks.push({ i: c.i, start: Number(c.start), dur: Number(c.dur), ...(c.overlap ? { overlap: Number(c.overlap) } : {}) });
  }
  if (chunks.some((c, k) => c.i !== k)) return null;
  const fileId = (a.cloud && a.cloud.state === 'done' && a.cloud.fileId) || a.origServerFileId || a.serverFileId || '';
  return { ...(fileId ? { fileId } : {}), ...(Number(a.duration) > 0 ? { duration: Number(a.duration) } : {}), chunks };
}

/**
 * 這場聚會的文字要不要和後端同步：已連到後端（有 serverId）、不是範例，而且
 * 是公開協作（大家一起改），或是我自己的聚會（私密的也算）。
 * 別人的私密聚會（管理者打開看的）不同步：serverMine === false 而且不是公開協作。
 * serverGone：後端那一份已經不在了（在別的裝置刪掉）——不再同步，也不會自動重建，免得刪掉的聚會又跑回來。
 */
export function canSyncWork(p) {
  return !!(p && p.serverId && !p.sample && !p.serverGone && (p.collab || p.serverMine !== false));
}

/**
 * 還沒連到後端的本機聚會（從來沒上傳過錄音的私密聚會）：有綱要或逐字稿就先在後端建一列（私密），之後照平常同步。
 * 一輪最多做 limit 場；失敗的下一輪再試。回傳這一輪新連上的場數。ensure(p) 由呼叫端給（collab.js 的 ensureMeeting）。
 */
export async function linkLocalMeetingsForBackup({ projects, ensure, limit = 10 } = {}) {
  let linked = 0;
  for (const p of projects || []) {
    if (linked >= limit) break;
    if (!p || p.sample || p.serverId || !hasLocalWork(p)) continue;
    try { await ensure(p); if (p.serverId) linked++; }
    catch (e) { if (e && (e.status === 401 || e.status === 403)) break; /* 其他錯誤（斷線等）：這一場下一輪再試 */ }
  }
  return linked;
}

/** 打開聚會時依 decideWorkSync 決定拉下、補上傳或保留本機。注入 api／save／push，方便測試。 */
export async function syncWorkOnOpen(p, work, { pushWork, saveProject, onConflict } = {}) {
  if (!canSyncWork(p)) return { action: 'skip' };
  ensureWorkBase(p, work);
  const action = decideWorkSync(p, work);
  if (action === 'pull') {
    applyWorkToProject(p, work);
    if (saveProject) await saveProject(p);
    return { action };
  }
  if (action === 'push') {
    let saved = null;
    try { saved = pushWork ? await pushWork(p) : null; }
    catch (e) {
      // 帶版本上傳、後端剛好又變了（多半是後端流程剛寫進一段）：不是錯誤，交給背景的自動同步重新合併再傳
      if (e && e.status === 409) { scheduleWorkPush(p); return { action: 'later' }; }
      throw e;
    }
    return { action, work: saved };
  }
  if (action === 'conflict') {
    // 兩邊都有修改：先逐段合併。合得起來就不必問（存檔後，本機還有後端沒有的修改會照平常自動上傳）
    const m = mergeRemoteWork(p, work);
    if (m.ok) {
      if (saveProject) await saveProject(p);
      return { action: 'merge', took: m.took };
    }
    p.workHoldSig = workSig(packWork(p));
    p.workConflicts = m.conflicts.slice(0, 40);
    if (onConflict) onConflict(p, work);
    return { action, conflicts: m.conflicts };
  }
  return { action: 'none' };
}

export async function pushProjectWork(p, { api, saveProject, mode } = {}) {
  if (!canSyncWork(p) || !api) return null;
  if (!isWorkDirty(p) && p.workRev) return null;
  if (!hasLocalWork(p) && !p.workRev) return null;
  const body = { work: packWork(p), workRev: Number(p.workRev) || 0 };
  if (mode === 'auto') body.mode = 'auto';
  const source = sourceOf(p);
  if (source) body.source = source;   // 0.30.26：錄音切成哪幾段（舊後端會直接忽略）
  // 用 POST：瀏覽器對 PATCH 會先做 CORS 預檢，舊後端 Allow-Methods 沒有 PATCH，預檢結果還會被快取最多一天。POST 本來就在允許清單裏。
  const data = await api('/meetings/' + encodeURIComponent(p.serverId) + '/work', { method: 'POST', body });
  const work = data && data.work;
  if (work) {
    markWorkSynced(p, work);
    if (saveProject) {
      p._skipWorkPush = true;
      try { await saveProject(p); } finally { p._skipWorkPush = false; }
    }
  }
  return work;
}

const pushers = new Map();
let hooks = { api: null, saveProject: null, onError: null, enqueueWork: null, onConflict: null, getUser: null };

export function configureWorkSync({ api, saveProject, onError, enqueueWork, onConflict, getUser } = {}) {
  hooks = { api, saveProject, onError, enqueueWork, onConflict, getUser };
}

function permissionReason(e) {
  const msg = String((e && e.message) || e || '');
  if ((e && e.status === 403) || /不能修改|沒有公開協作|只有公開協作/.test(msg)) {
    return '沒有權限上傳這場聚會的工作稿' + (msg ? '：' + msg : '');
  }
  return '';
}

async function loadRemoteWork(p, api) {
  const data = await api('/meetings/' + encodeURIComponent(p.serverId) + '/work');
  const work = data && data.work;
  if (work) p._work = work;
  return work || { rev: 0, updatedAt: 0 };
}

/** 這台裝置從來沒同步過這一場，而且本機沒有任何文字（換手機、清除瀏覽器資料後剛補回來的聚會）。 */
export function isBlankNeverSynced(p) {
  return !!p && !hasLocalWork(p) && !p.workSyncedSig && !(Number(p.workSyncedAt) || 0) && !(Number(p.workRev) || 0);
}

/** 自動上傳前先看雲端：只在雲端沒有或較舊時才傳；內容相同就記成已同步；衝突則打住。 */
export async function reconcileAndMaybePush(p, {
  api, saveProject, onConflict, pushWork, mode = 'auto', remote, skipPull = true, pullWhenBlank = false,
} = {}) {
  if (!canSyncWork(p)) return { action: 'skip' };
  if (shouldHoldWorkPush(p)) return { action: 'conflict' };
  let work = remote;
  if (work == null && api) work = await loadRemoteWork(p, api);
  work = work || { rev: 0, updatedAt: 0 };
  if (hasLocalWork(p) && workHasContent(work) && sameWorkContent(p, work)) {
    markWorkSynced(p, work);
    if (saveProject) await saveProject(p);
    return { action: 'same', work };
  }
  ensureWorkBase(p, work);
  const action = decideWorkSync(p, work);
  if (action === 'conflict') {
    // 兩邊都有修改：先逐段合併；只有同一段兩邊都改了才打住
    const m = mergeRemoteWork(p, work);
    if (!m.ok) {
      holdConflict(p, work, onConflict, m.conflicts);
      if (saveProject) await saveProject(p);
      return { action, work, conflicts: m.conflicts };
    }
    // 先把合併的結果存好（這一次存檔不要又排一次上傳），本機還有後端沒有的修改就接着傳
    if (saveProject) { p._skipWorkPush = true; try { await saveProject(p); } finally { p._skipWorkPush = false; } }
    if (isWorkDirty(p)) {
      const fn = pushWork || (api ? (proj => pushProjectWork(proj, { api, saveProject, mode })) : null);
      const saved = fn ? await fn(p) : null;
      return { action: 'merge', work: saved || work, took: m.took, pushed: !!saved };
    }
    return { action: 'merge', work, took: m.took, pushed: false };
  }
  if (action === 'push') {
    const fn = pushWork || (api ? (proj => pushProjectWork(proj, { api, saveProject, mode })) : null);
    const saved = fn ? await fn(p) : null;
    return { action, work: saved };
  }
  // pullWhenBlank：這台裝置從來沒同步過這一場、本機一個字都沒有（新裝置剛把聚會補回來）→ 背景也直接載回，沒有東西會被蓋掉
  if (action === 'pull' && work && (!skipPull || (pullWhenBlank && isBlankNeverSynced(p)))) {
    applyWorkToProject(p, work);
    if (saveProject) await saveProject(p);
    return { action, work };
  }
  return { action: action === 'pull' ? 'none' : (action || 'none'), work };
}

async function runPush(p) {
  // 打開時若已判定衝突並打住，即使稍早因存檔排了上傳，到點時也不可送出
  if (shouldHoldWorkPush(p)) return;
  const auth = autoSyncAuthReason(hooks.getUser && hooks.getUser());
  if (auth) { if (hooks.onError) try { hooks.onError(Object.assign(new Error(auth), { code: 'auth' })); } catch {} return; }
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (offline && hooks.enqueueWork) { await hooks.enqueueWork(p); return; }
  for (let attempt = 0; ; attempt++) {
    try {
      await reconcileAndMaybePush(p, {
        api: hooks.api, saveProject: hooks.saveProject, onConflict: hooks.onConflict, mode: 'auto', skipPull: true,
      });
      return;
    } catch (e) {
      const denied = permissionReason(e);
      if (denied) { if (hooks.onError) try { hooks.onError(Object.assign(new Error(denied), { status: 403, project: p })); } catch {} return; }
      if (e && e.status === 409) {
        // 讀完後端那一份、還沒傳上去的那一下子，後端又變了（後端流程正在一段一段寫）：重新讀、重新合併再傳。
        // 試了幾次都搶不到就先放着——稿還是標成未上傳，下次存檔或背景同步會再試；真的合不起來的會在上面打住。
        if (attempt < 3) continue;
        return;
      }
      if (hooks.enqueueWork && isTransientNetError(e)) {
        try { await hooks.enqueueWork(p); return; } catch { /* 佇列失敗再交給 onError */ }
      }
      if (hooks.onError) try { hooks.onError(e); } catch { /* 提示失敗不擋下次 */ }
      return;
    }
  }
}

export function shouldHoldWorkPush(p) {
  return !!(p && p.workHoldSig && workSig(packWork(p)) === p.workHoldSig);
}

export function scheduleWorkPush(p) {
  if (!p || p._skipWorkPush || !canSyncWork(p)) return;
  if (shouldHoldWorkPush(p)) return;
  if (p.workHoldSig) p.workHoldSig = '';
  if (!isWorkDirty(p)) return;
  if (!hasLocalWork(p) && !p.workRev) return;
  const id = p.id;
  let d = pushers.get(id);
  if (!d) {
    d = debounce(() => { const cur = d.project; if (cur) runPush(cur); }, WORK_PUSH_DEBOUNCE_MS);
    pushers.set(id, d);
  }
  d.project = p;
  d();
}

export function flushWorkPushes() {
  const jobs = [];
  for (const d of pushers.values()) {
    if (d.flush && d.project) jobs.push(Promise.resolve(d.flush()).catch(() => {}));
  }
  return Promise.all(jobs);
}

function emptyWork() { return { rev: 0, updatedAt: 0 }; }

async function remoteForAuto(p, { api, workStepsByMeetingId }) {
  const steps = workStepsByMeetingId && workStepsByMeetingId[p.serverId];
  if (steps && !workFlagsHaveContent(steps)) return emptyWork();
  if (!api) {
    if (!steps) return emptyWork();
    // 沒有 api 時只知道旗標：有內容就當成「雲端已有稿」（正文未知，不當成相同內容）
    return { rev: Number(steps.rev) || 1, updatedAt: Number(steps.updatedAt) || 1, outline: steps.outline ? { text: '' } : null };
  }
  return loadRemoteWork(p, api);
}

/**
 * 掃描已連結公開協作的本機場次，把雲端沒有或較舊的工作稿自動上傳。
 * 衝突不覆蓋。測試請注入 api／pushWork／list，不可對真實線上聚會呼叫。
 */
export async function autoSyncLinkedWork({
  projects: list, listProjects, api, saveProject, getUser, isOnline,
  workStepsByMeetingId, loadMeetingSteps, pushWork, onConflict, onAuth, onItem,
} = {}) {
  const reason = autoSyncAuthReason(typeof getUser === 'function' ? getUser() : getUser);
  if (reason) {
    if (onAuth) onAuth(reason);
    return { skipped: 'auth', reason, results: [], pushed: 0, pulled: 0, conflicts: 0, errors: 0 };
  }
  const online = typeof isOnline === 'function' ? isOnline() : isOnline;
  if (online === false) {
    const msg = '目前離線，無法自動把工作稿同步到雲端。恢復連線後會再傳。';
    return { skipped: 'offline', reason: msg, results: [], pushed: 0, pulled: 0, conflicts: 0, errors: 0 };
  }
  const projects = list || (listProjects ? await listProjects() : []);
  let stepsMap = workStepsByMeetingId || {};
  if (loadMeetingSteps && !workStepsByMeetingId) {
    try {
      const meetings = await loadMeetingSteps();
      stepsMap = { ...stepsMap };
      for (const m of meetings || []) {
        if (m && m.id) stepsMap[m.id] = m.workSteps || emptyWork();
      }
    } catch { /* 列表讀不到時改對單一場次取工作稿 */ }
  }
  const results = [];
  for (const p of projects || []) {
    if (!canSyncWork(p)) continue;
    let item;
    try {
      if (shouldHoldWorkPush(p)) {
        item = { id: p.id, serverId: p.serverId, action: 'conflict' };
        results.push(item);
        if (onItem) onItem(item, p);
        continue;
      }
      if (!hasLocalWork(p) && !isWorkDirty(p)) continue;
      if (!isWorkDirty(p) && p.workRev) {
        const steps = stepsMap[p.serverId];
        if (steps && (Number(steps.rev) || 0) <= (Number(p.workRev) || 0)) continue;
        // 0.30.26：後端比較新、這台沒有要傳的修改——背景本來就不載回（打開那一場時才載），不必把整份抓下來又丟掉。
        // 後端做完直接寫進聚會之後，「後端比較新」會很常見；清單上已經沒有這一場的（可能被刪了）照舊去問一次。
        if (steps && api) continue;
      }
      const remote = await remoteForAuto(p, { api, workStepsByMeetingId: stepsMap });
      const out = await reconcileAndMaybePush(p, {
        api, saveProject, onConflict, pushWork, mode: 'auto', remote, skipPull: true, pullWhenBlank: true,
      });
      item = { id: p.id, serverId: p.serverId, action: out.action };
    } catch (e) {
      const denied = permissionReason(e);
      item = { id: p.id, serverId: p.serverId, action: 'error', reason: denied || String((e && e.message) || e), status: e && e.status };
    }
    results.push(item);
    if (onItem) onItem(item, p);
  }
  return {
    skipped: '',
    reason: '',
    results,
    pushed: results.filter(r => r.action === 'push').length,
    pulled: results.filter(r => r.action === 'pull').length,
    conflicts: results.filter(r => r.action === 'conflict').length,
    errors: results.filter(r => r.action === 'error').length,
  };
}

let autoSyncRunning = null;

/** 同一時間只跑一輪背景補傳。 */
export function kickAutoSyncLinkedWork(opts) {
  if (autoSyncRunning) return autoSyncRunning;
  autoSyncRunning = Promise.resolve()
    .then(() => autoSyncLinkedWork(opts))
    .finally(() => { autoSyncRunning = null; });
  return autoSyncRunning;
}
