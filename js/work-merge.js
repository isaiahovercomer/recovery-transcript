// 三方合併（0.30.27）：本機這一份、雲端這一份、上次同步時的那一份。
// 以前只要「本機有還沒上傳的修改、雲端又比較新」就算衝突，停下來請人選一邊；
// 其實多半是兩邊改了不同的地方（這台改綱要，另一台或後端流程寫進逐字稿）。這裏一格一格比：
//   只有雲端改 → 用雲端的；只有本機改 → 留本機的；兩邊改成一樣 → 沒事；
//   兩邊改了同一格而且不一樣 → 才是真的衝突（照舊請人選）。
// 「一格」＝綱要、每一段逐字稿的每一版、譯文、合併結果、標註、會議記錄、發言者名稱、每一段的校正建議、每一段的書報。
// 純函式，不碰 DOM、不連網；後端流程寫進聚會的規則見 worker/src/work.js 的 absorbPipelineRows。
import { mergeServerQuotes } from './quote-auto.js';
import { sameTranslationJob, translationTotal } from './work-sig.js';

const STAGE_KEYS = ['raw', 'clean', 'correct', 'para', 'quote', 'final'];
const UNIT_KEYS = ['translation', 'merge', 'analysis', 'speakers'];

const isEmpty = v => v == null || v === '' || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length);
/** 欄位順序不影響、空的欄位不算：兩邊實質相同就得到同一個字串 */
export function stableString(v) {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  if (typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return v.length ? '[' + v.map(x => stableString(x) || 'null').join(',') + ']' : '';
  const keys = Object.keys(v).filter(k => !isEmpty(v[k]) && v[k] !== false).sort();
  return keys.length ? '{' + keys.map(k => JSON.stringify(k) + ':' + (typeof v[k] === 'string' ? JSON.stringify(v[k]) : stableString(v[k]))).join(',') + '}' : '';
}
/** 短指紋（FNV-1a 加長度）：記「上次同步時雲端每一格長什麼樣」，不必整份再存一次 */
export function hashText(s) {
  s = String(s || '');
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16) + ':' + s.length;
}

const quoteKey = q => (q && Number.isInteger(q.chunk) ? 'quotes:' + q.chunk : 'quotes:-');
/** 把一份工作稿（packWork 的形狀）拆成一格一格：key → 原本的值。空的格子不列。 */
export function workCells(w) {
  const m = new Map();
  if (!w) return m;
  if (w.outline && String(w.outline.text || '').trim()) m.set('outline', w.outline);
  for (const k of STAGE_KEYS) {
    const arr = w.stages && w.stages[k];
    if (!Array.isArray(arr)) continue;
    arr.forEach((x, i) => { if (x != null && String(x) !== '') m.set(`stage:${k}:${i}`, String(x)); });
  }
  for (const k of UNIT_KEYS) {
    let v = w[k];
    if (k === 'merge' && v && !v.result && !v.edited && isEmpty(v.overrides)) v = null;
    if (k === 'analysis' && v && isEmpty(v.tags)) v = null;
    if (k === 'translation' && v && !(Array.isArray(v.chunks) && v.chunks.some(x => String(x || '').trim())) && !v.dir && !v.status) v = null;
    if (!isEmpty(v)) m.set(k, v);
  }
  if (String(w.minutes || '') !== '') m.set('minutes', String(w.minutes));
  (Array.isArray(w.corrections) ? w.corrections : []).forEach((c, i) => { if (c && typeof c === 'object' && Array.isArray(c.edits)) m.set('corr:' + i, c); });
  for (const q of (Array.isArray(w.quotes) ? w.quotes : [])) {
    if (q == null) continue;
    const key = quoteKey(q);
    if (!m.has(key)) m.set(key, []);
    m.get(key).push(q);
  }
  return m;
}
/** 雲端這一份每一格的指紋（同步完記在聚會上，下次才知道雲端哪幾格變了） */
export function cellHashes(w) {
  const out = {};
  for (const [k, v] of workCells(w)) out[k] = hashText(stableString(v));
  return out;
}

const NAMES = { outline: '綱要', translation: '譯文', merge: '合併結果', analysis: '重點標註', minutes: '會議記錄', speakers: '發言者名稱' };
const STAGE_ZH = { raw: '逐字', clean: '去贅字', correct: '校正', para: '分段', quote: '書報核對', final: '定稿' };
/** 給人看的格子名稱（真的衝突時說明是哪裏） */
export function cellLabel(key) {
  const m = /^stage:(\w+):(\d+)$/.exec(key);
  if (m) return `第 ${+m[2] + 1} 段的「${STAGE_ZH[m[1]] || m[1]}」`;
  return NAMES[key] || key;
}

/* ---------- 譯文（0.30.30）：後端翻完會直接寫進聚會，這台同時也在取回，所以「兩邊都動過譯文」變成常態 ---------- */
/** 後端不存、只屬於這台的欄位：這台正在跟的後端流程（remote）、舊欄位 sourceSig */
const TR_LOCAL_KEYS = ['sourceSig', 'sourceHash', 'unitSigs', 'maxChars', 'remote'];
const trText = v => (v == null ? '' : String(v));
/**
 * 把後端那一份譯文放進這台。後端那一份沒有的欄位（這台正在跟的後端流程、原稿與各段的指紋——舊版後端不存），
 * 在「同一份翻譯」時留這台原有的；不是同一份就整份換成後端的。sourceSig（判斷譯文有沒有過時用的）沒有就用 sourceHash 補上。
 */
export function adoptTranslation(local, remote) {
  if (!remote || typeof remote !== 'object') return remote || null;
  const out = { ...remote };
  if (local && typeof local === 'object' && sameTranslationJob(local, remote)) {
    for (const k of TR_LOCAL_KEYS) if (out[k] == null && local[k] != null) out[k] = local[k];
  }
  if (out.sourceHash && !out.sourceSig) out.sourceSig = out.sourceHash;
  return out;
}
/**
 * 兩邊都動過譯文：是同一份翻譯（方向、切法相同）就一段一段合——
 * 兩邊一樣 → 沒事；只有一邊改 → 用改過的那邊；兩邊都改了、但有一邊是空的 → 用有字的那邊（後端剛翻好寫進來、或這台剛取回）；
 * 同一段兩邊都改成有字而且不一樣 → 合不起來（回 null，照舊請人選）。不是同一份翻譯也回 null。
 * l＝這台的、b＝上次同步時這台的（那時兩邊各段相同）、s＝後端的。回傳 { value, tookRemote, keptLocal }。
 */
export function mergeTranslation(l, b, s) {
  if (!l || !s || !sameTranslationJob(l, s)) return null;
  const total = translationTotal(l);
  const lc = Array.isArray(l.chunks) ? l.chunks : [], sc = Array.isArray(s.chunks) ? s.chunks : [];
  const bc = b && sameTranslationJob(b, l) && Array.isArray(b.chunks) ? b.chunks : [];   // 上次同步時還不是這一份翻譯：當成每一段都是空的
  const n = Math.max(lc.length, sc.length);
  const chunks = [];
  let tookRemote = false, keptLocal = false;
  for (let i = 0; i < n; i++) {
    const lt = trText(lc[i]), st = trText(sc[i]), bt = trText(bc[i]);
    if (lt === st) chunks.push(lt);
    else if (lt === bt) { chunks.push(st); tookRemote = true; }        // 只有後端改
    else if (st === bt) { chunks.push(lt); keptLocal = true; }         // 只有這台改（包括這台清掉重翻）
    else if (!lt.trim()) { chunks.push(st); tookRemote = true; }       // 兩邊都動過：這台是空的 → 後端剛翻好寫進來的
    else if (!st.trim()) { chunks.push(lt); keptLocal = true; }
    else return null;
  }
  const value = { ...s };
  for (const k of TR_LOCAL_KEYS) if (l[k] != null) value[k] = l[k];
  for (const k of ['stale', 'pasted']) value[k] = (!!l[k] !== !!(b && b[k])) ? !!l[k] : !!s[k];   // 這台改過這個記號就用這台的，否則用後端的
  value.chunks = chunks;
  value.total = total;
  if (l.status || s.status) {
    let filled = 0;
    for (let i = 0; i < total; i++) if (trText(chunks[i]).trim()) filled++;
    value.status = filled >= total ? 'done' : 'partial';
  }
  if (value.status === 'done' && tookRemote && !l.stale) value.stale = false;
  return { value, tookRemote, keptLocal };
}

/**
 * local、base、remote 都是 packWork 的形狀；base＝上次同步時本機的那一份（沒同步過就給空的）。
 * remoteBase＝上次同步時雲端每一格的指紋（cellHashes）；沒有（舊資料）就拿 base 來比，比較保守。
 * 回傳 { ok, merged, conflicts: [格子], fromRemote: [格子], fromLocal: [格子] }。ok 為 false 時 merged 不可用。
 */
export function mergeWork3({ local, base, remote, remoteBase = null } = {}) {
  const L = workCells(local), B = workCells(base), S = workCells(remote);
  const keys = new Set([...L.keys(), ...B.keys(), ...S.keys()]);
  const pick = new Map();
  const conflicts = [], fromRemote = [], fromLocal = [];
  for (const key of keys) {
    const lv = L.get(key), sv = S.get(key);
    const l = stableString(lv), b = stableString(B.get(key)), s = stableString(sv);
    const localChanged = l !== b;
    const remoteChanged = remoteBase ? hashText(s) !== (remoteBase[key] || hashText('')) : s !== b;
    if (!localChanged) { pick.set(key, sv); if (s !== l) fromRemote.push(key); continue; }
    if (!remoteChanged || l === s) { pick.set(key, lv); if (s !== l) fromLocal.push(key); continue; }
    if (key.startsWith('quotes:')) {
      // 書報：兩邊都動過 → 以雲端這一段的清單為準，這台手動核對過的結果保留（和取回後端結果時同一條規則）
      const c = key === 'quotes:-' ? undefined : +key.slice(7);
      pick.set(key, c === undefined ? (lv || []) : mergeServerQuotes(lv || [], c, sv || []));
      fromLocal.push(key); continue;
    }
    if (key.startsWith('corr:')) { pick.set(key, lv); fromLocal.push(key); continue; }   // 校正建議：留這台的（勾選狀態在這台）
    // 0.53.0：這台清掉逐字稿重新辨識，後端剛好把新的寫進來 → 用後端新的那一份（不是衝突；空白不能蓋掉剛做好的字）
    // 只限整份逐字稿都清空；只清掉其中一格的照舊算衝突，請人選。
    if (key.startsWith('stage:') && !l && s && ![...L.keys()].some(k => k.startsWith('stage:'))) { pick.set(key, sv); fromRemote.push(key); continue; }
    if (key === 'translation') {
      // 譯文：同一份翻譯就一段一段合（後端剛把翻好的段落寫進來、這台也正在取回，是常態，不該跳出來問）
      const m = mergeTranslation(lv, B.get(key), sv);
      if (m) { pick.set(key, m.value); if (m.tookRemote) fromRemote.push(key); if (m.keptLocal || !m.tookRemote) fromLocal.push(key); continue; }
    }
    conflicts.push(key);
  }
  if (conflicts.length) return { ok: false, merged: null, conflicts, fromRemote, fromLocal };
  const src = k => (pick.has(k) ? pick.get(k) : undefined);
  const stages = {};
  for (const k of STAGE_KEYS) {
    const len = Math.max(Array.isArray(local && local.stages && local.stages[k]) ? local.stages[k].length : 0,
      Array.isArray(remote && remote.stages && remote.stages[k]) ? remote.stages[k].length : 0);
    if (!len) continue;
    stages[k] = Array.from({ length: len }, (_, i) => { const v = src(`stage:${k}:${i}`); return v == null ? '' : v; });
  }
  const corrLen = Math.max(...[...pick.keys()].filter(k => k.startsWith('corr:') && pick.get(k)).map(k => +k.slice(5) + 1), 0);
  const quoteKeys = [...pick.keys()].filter(k => k.startsWith('quotes:') && pick.get(k) && pick.get(k).length)
    .sort((a, b2) => (a === 'quotes:-') - (b2 === 'quotes:-') || (+a.slice(7)) - (+b2.slice(7)));
  const lo = (local && local.outline) || (remote && remote.outline) || null;
  const merged = {
    outline: src('outline') || (lo ? { text: '', lang: lo.lang === 'en' ? 'en' : 'zh', withVerses: !!lo.withVerses } : null),
    stages: Object.keys(stages).length ? stages : null,
    translation: src('translation') || null,
    merge: src('merge') || null,
    analysis: src('analysis') || null,
    minutes: src('minutes') || '',
    speakers: src('speakers') || {},
    corrections: Array.from({ length: corrLen }, (_, i) => src('corr:' + i) || null),
    quotes: quoteKeys.flatMap(k => pick.get(k)),
  };
  return { ok: true, merged, conflicts, fromRemote, fromLocal };
}
