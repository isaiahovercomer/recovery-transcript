// 公開協作的綱要、逐字稿與合併／標註結果。完整稿存在 meeting_work；列表只附帶精簡步驟進度，不下發全文。
import { err, json } from './http.js';
import { slotSig, canOverwriteSlot, sameTranslationJob, translationHasText } from '../../js/work-sig.js';

export const WORK_LIMITS = {
  outline: 200000,
  stages: 450000,
  translation: 250000,
  merge: 450000,
  analysis: 80000,
  minutes: 200000,
  extras: 200000,
  totalChars: 800000,
};

export const WORK_TABLE_SQL = `CREATE TABLE IF NOT EXISTS meeting_work (
  meeting_id TEXT PRIMARY KEY,
  outline_json TEXT NOT NULL DEFAULT '',
  stages_json TEXT NOT NULL DEFAULT '',
  translation_json TEXT NOT NULL DEFAULT '',
  merge_json TEXT NOT NULL DEFAULT '',
  analysis_json TEXT NOT NULL DEFAULT '',
  minutes TEXT NOT NULL DEFAULT '',
  extras_json TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL DEFAULT 0,
  rev INTEGER NOT NULL DEFAULT 0
)`;

const STAGE_KEYS = ['raw', 'clean', 'correct', 'para', 'quote', 'final'];
const workTableOk = new WeakSet();

export async function ensureWorkTable(env) {
  if (!env || !env.DB || workTableOk.has(env.DB)) return;
  await env.DB.prepare(WORK_TABLE_SQL).run();
  workTableOk.add(env.DB);
}

const clip = (v, n) => String(v ?? '').replace(/\0/g, '').slice(0, n);
const parseJson = (s, fallback) => {
  if (!s) return fallback;
  try { return JSON.parse(s); } catch { return fallback; }
};
const dump = (v) => {
  if (v == null) return '';
  const s = JSON.stringify(v);
  return s === 'null' || s === '""' || s === '{}' || s === '[]' ? '' : s;
};

function cleanOutline(v) {
  if (!v || typeof v !== 'object') return null;
  const text = clip(v.text, WORK_LIMITS.outline);
  const lang = v.lang === 'en' ? 'en' : 'zh';
  return { text, lang, withVerses: !!v.withVerses };
}
function cleanStages(v) {
  if (!v || typeof v !== 'object') return null;
  const out = {};
  let n = 0;
  for (const k of STAGE_KEYS) {
    if (!Array.isArray(v[k])) continue;
    const arr = v[k].slice(0, 200).map(x => clip(x, 40000));
    if (arr.length) { out[k] = arr; n += arr.join('').length; }
    if (n > WORK_LIMITS.stages) return { error: '逐字稿內容超過大小上限' };
  }
  return Object.keys(out).length ? out : null;
}
function cleanTranslation(v) {
  if (!v || typeof v !== 'object') return null;
  const chunks = Array.isArray(v.chunks) ? v.chunks.slice(0, 200).map(x => clip(x, 40000)) : [];
  const text = chunks.join('');
  if (text.length > WORK_LIMITS.translation) return { error: '譯文超過大小上限' };
  if (!chunks.length && !v.dir && !v.status) return null;
  const out = {
    dir: clip(v.dir, 20),
    chunks,
    stale: !!v.stale,
    status: clip(v.status, 40),
    total: Number.isFinite(Number(v.total)) ? Number(v.total) : chunks.length,
    pasted: !!v.pasted,
  };
  // 1.22.0：這份譯文是照哪一份原稿、怎麼切的也一起存。以前只存譯文本身，載到另一台裝置就分不出
  // 「原稿後來有沒有改過」（一律顯示成可能過時），沒翻完的也不一定接得上。都是短字串，不算進譯文的大小上限。
  const hash = clip(v.sourceHash || v.sourceSig, 80);
  if (hash) out.sourceHash = hash;
  if (Array.isArray(v.unitSigs) && v.unitSigs.length) out.unitSigs = v.unitSigs.slice(0, 200).map(x => clip(x, 80));
  const mc = Number(v.maxChars);
  if (Number.isFinite(mc) && mc > 0) out.maxChars = Math.min(100000, Math.floor(mc));
  return out;
}
function cleanRuns(runs) {
  if (!Array.isArray(runs)) return [];
  return runs.slice(0, 400).map(r => {
    if (!r || typeof r !== 'object') return { t: clip(r, 20000) };
    const o = { t: clip(r.t, 20000) };
    if (r.color) o.color = clip(r.color, 40);
    if (r.bg) o.bg = clip(r.bg, 80);
    return o;
  });
}
function cleanBlocks(blocks) {
  if (!Array.isArray(blocks)) return [];
  return blocks.slice(0, 2500).map(b => {
    if (!b || typeof b !== 'object') return null;
    if (b.k === 'image' || b.photo) return null;
    const o = { k: clip(b.k || 'p', 40) };
    if (b.level != null) o.level = Number(b.level) || 0;
    if (b.label) o.label = clip(b.label, 40);
    if (Array.isArray(b.runs)) o.runs = cleanRuns(b.runs);
    return o;
  }).filter(Boolean);
}
function cleanMerge(v) {
  if (!v || typeof v !== 'object') return null;
  const out = {};
  if (v.overrides && typeof v.overrides === 'object') {
    const o = {};
    for (const [k, val] of Object.entries(v.overrides).slice(0, 400)) {
      if (/^\d+$/.test(k)) o[k] = Number(val);
    }
    out.overrides = o;
  }
  if (v.result && typeof v.result === 'object') {
    out.result = {
      source: clip(v.result.source, 20),
      sourceSig: clip(v.result.sourceSig, 80),
      outlineSig: clip(v.result.outlineSig, 80),
      at: Number(v.result.at) || 0,
      alignment: Array.isArray(v.result.alignment) ? v.result.alignment.slice(0, 2000).map(a => ({
        j: Number(a && a.j) || 0,
        unit: typeof (a && a.unit) === 'number' ? a.unit : -1,
        score: typeof (a && a.score) === 'number' ? a.score : 0,
        manual: !!(a && a.manual),
      })) : [],
    };
  }
  if (v.edited && typeof v.edited === 'object') {
    out.edited = {
      source: clip(v.edited.source, 20),
      sourceSig: clip(v.edited.sourceSig, 80),
      outlineSig: clip(v.edited.outlineSig, 80),
      mergeAt: Number(v.edited.mergeAt) || 0,
      at: Number(v.edited.at) || 0,
      blocks: cleanBlocks(v.edited.blocks),
    };
  }
  const s = dump(out);
  if (s.length > WORK_LIMITS.merge) return { error: '合併結果超過大小上限' };
  return s ? out : null;
}
function cleanAnalysis(v) {
  if (!v || typeof v !== 'object') return null;
  const tags = {};
  if (v.tags && typeof v.tags === 'object') {
    for (const [k, val] of Object.entries(v.tags).slice(0, 4000)) {
      if (/^\d+$/.test(k)) tags[k] = clip(val, 20);
    }
  }
  const out = { tags, sig: clip(v.sig, 80), at: Number(v.at) || 0 };
  if (dump(out).length > WORK_LIMITS.analysis) return { error: '標註結果超過大小上限' };
  return out;
}
/**
 * 校正建議：每一段一筆（索引＝第幾段），形狀是 { base: 校正前的全文, edits: [{ type, from, to, why, on, ref }] }。
 * 1.19.0 以前這裏把每一筆存成 { from, to }，而真正的資料沒有這兩個欄位，所以存進去的全是空的；
 * 別台裝置載回來之後，逐字稿「校正」那一版的建議清單會壞掉。1.20.0 起照原樣存；舊的空資料不留。
 * 太大（整份超過 12 萬字）就整份不存：只影響別台裝置能不能調整校正建議，逐字稿本身不受影響。
 */
export const CORRECTIONS_BUDGET = 120000;
function cleanCorrections(list) {
  const out = list.slice(0, 200).map(c => {
    if (!c || typeof c !== 'object' || !Array.isArray(c.edits)) return null;
    return {
      base: clip(c.base, 40000),
      edits: c.edits.slice(0, 300).map(e => {
        if (!e || typeof e !== 'object' || e.from == null) return null;
        const o = { type: e.type === 'verse' ? 'verse' : 'word', from: clip(e.from, 2000), to: clip(e.to, 6000), why: clip(e.why, 300), on: !!e.on };
        if (e.ref && typeof e.ref === 'object') { const r = JSON.stringify(e.ref); if (r.length <= 400) o.ref = JSON.parse(r); }
        return o;
      }).filter(Boolean),
    };
  });
  while (out.length && out[out.length - 1] == null) out.pop();
  return JSON.stringify(out).length > CORRECTIONS_BUDGET ? [] : out;
}
function cleanExtras(body) {
  const extras = {};
  if (body.speakers && typeof body.speakers === 'object') {
    const o = {};
    // 1.26.1：0.34.0 起每段各自對應（「段號#spk_N」），200 筆很快就滿、後面的會悄悄不見；放寬到 2000 筆
    for (const [k, v] of Object.entries(body.speakers).slice(0, 2000)) o[clip(k, 40)] = clip(v, 80);
    extras.speakers = o;
  }
  if (Array.isArray(body.corrections)) extras.corrections = cleanCorrections(body.corrections);
  if (Array.isArray(body.quotes)) {
    extras.quotes = body.quotes.slice(0, 200).map(q => {
      if (!q || typeof q !== 'object') return clip(q, 400);
      const o = {};
      for (const k of ['title', 'ref', 'text', 'book', 'note']) if (q[k] != null) o[k] = clip(q[k], 2000);
      // v0.30.13：書報核對要跨裝置保住的欄位（口述原文、狀態、採用的原文、自動核對結果）。口述原文一直保留，才能還原。
      for (const k of ['hint', 'spoken']) if (q[k] != null) o[k] = clip(q[k], 1500);
      if (q.useText != null) o.useText = clip(q.useText, 1800);
      if (Number.isInteger(q.chunk) && q.chunk >= 0 && q.chunk < 1000) o.chunk = q.chunk;
      if (['todo', 'found', 'notfound', 'accepted', 'rejected'].includes(q.status)) o.status = q.status;
      if (q.result && typeof q.result === 'object') o.result = { found: !!q.result.found, title: clip(q.result.title, 200), where: clip(q.result.where, 200), url: clip(q.result.url, 400), engine: clip(q.result.engine, 20), site: clip(q.result.site, 100), confidence: Number(q.result.confidence) || 0 };
      if (q.auto && typeof q.auto === 'object') o.auto = { decision: clip(q.auto.decision, 12), fit: Number(q.auto.fit) || 0, cov: Number(q.auto.cov) || 0, rev: Number(q.auto.rev) || 0, reason: clip(q.auto.reason, 300), at: Number(q.auto.at) || 0, ...(q.auto.site ? { site: clip(q.auto.site, 100) } : {}) };
      return o;
    });
  }
  const s = dump(extras);
  if (s.length > WORK_LIMITS.extras) return { error: '附加資料超過大小上限' };
  return s ? extras : null;
}

export function sanitizeWork(input) {
  if (!input || typeof input !== 'object') return { error: '請提供要同步的綱要或逐字稿' };
  const outline = cleanOutline(input.outline);
  const stages = cleanStages(input.stages);
  if (stages && stages.error) return stages;
  const translation = cleanTranslation(input.translation);
  if (translation && translation.error) return translation;
  const merge = cleanMerge(input.merge);
  if (merge && merge.error) return merge;
  const analysis = cleanAnalysis(input.analysis);
  if (analysis && analysis.error) return analysis;
  const minutes = clip(input.minutes, WORK_LIMITS.minutes);
  const extras = cleanExtras(input);
  if (extras && extras.error) return extras;
  const cols = {
    outline_json: dump(outline),
    stages_json: dump(stages),
    translation_json: dump(translation),
    merge_json: dump(merge),
    analysis_json: dump(analysis),
    minutes,
    extras_json: dump(extras),
  };
  const total = Object.values(cols).reduce((n, s) => n + s.length, 0);
  if (total > WORK_LIMITS.totalChars) return { error: '綱要與逐字稿合計超過大小上限（約 80 萬字）' };
  return { cols, packed: { outline, stages, translation, merge, analysis, minutes, extras } };
}

export function presentWork(row) {
  if (!row) {
    return {
      outline: null, stages: null, translation: null, merge: null, analysis: null,
      minutes: '', speakers: {}, corrections: [], quotes: [],
      updatedAt: 0, rev: 0,
    };
  }
  const extras = parseJson(row.extras_json, {}) || {};
  return {
    outline: parseJson(row.outline_json, null),
    stages: parseJson(row.stages_json, null),
    translation: parseJson(row.translation_json, null),
    merge: parseJson(row.merge_json, null),
    analysis: parseJson(row.analysis_json, null),
    minutes: row.minutes || '',
    speakers: extras.speakers || {},
    corrections: extras.corrections || [],
    quotes: extras.quotes || [],
    updatedAt: Number(row.updated_at) || 0,
    rev: Number(row.rev) || 0,
  };
}

export function workHasContent(work) {
  if (!work) return false;
  if (work.rev > 0 || work.updatedAt > 0) {
    const o = work.outline && String(work.outline.text || '').trim();
    const st = work.stages && Object.values(work.stages).some(a => Array.isArray(a) && a.some(x => String(x || '').trim()));
    const tr = work.translation && Array.isArray(work.translation.chunks) && work.translation.chunks.some(x => String(x || '').trim());
    const mg = !!(work.merge && (work.merge.result || work.merge.edited));
    const an = !!(work.analysis && work.analysis.tags && Object.keys(work.analysis.tags).length);
    const mi = String(work.minutes || '').trim();
    if (o || st || tr || mg || an || mi) return true;
    // rev>0 但內容被清空，仍視為「伺服器有一筆工作稿」
    return work.rev > 0;
  }
  return false;
}

export async function loadWork(env, meetingId) {
  try {
    await ensureWorkTable(env);
    const q = env.DB.prepare('SELECT * FROM meeting_work WHERE meeting_id = ?');
    const row = await q.bind(meetingId).first();
    return presentWork(row);
  } catch (e) {
    if (/no such table/i.test(String(e && e.message || e))) return presentWork(null);
    throw e;
  }
}

export async function saveWork(env, meetingId, input, { now = Date.now(), expectRev = null } = {}) {
  const clean = sanitizeWork(input);
  if (clean.error) {
    const e = new Error(clean.error);
    e.status = 413;
    throw e;
  }
  await ensureWorkTable(env);
  const prev = await env.DB.prepare('SELECT rev, updated_at FROM meeting_work WHERE meeting_id = ?').bind(meetingId).first();
  const prevRev = Number(prev && prev.rev) || 0;
  const prevAt = Number(prev && prev.updated_at) || 0;
  if (expectRev != null && prevRev !== Number(expectRev)) throw racedError();
  const rev = prevRev + 1;
  const updatedAt = Math.max(now, prevAt + 1);
  const c = clean.cols;
  const res = await env.DB.prepare(`INSERT INTO meeting_work
    (meeting_id, outline_json, stages_json, translation_json, merge_json, analysis_json, minutes, extras_json, updated_at, rev)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(meeting_id) DO UPDATE SET
      outline_json = excluded.outline_json,
      stages_json = excluded.stages_json,
      translation_json = excluded.translation_json,
      merge_json = excluded.merge_json,
      analysis_json = excluded.analysis_json,
      minutes = excluded.minutes,
      extras_json = excluded.extras_json,
      updated_at = excluded.updated_at,
      rev = excluded.rev
    WHERE meeting_work.rev = ?`).bind(
    meetingId, c.outline_json, c.stages_json, c.translation_json, c.merge_json,
    c.analysis_json, c.minutes, c.extras_json, updatedAt, rev, prevRev,
  ).run();
  // 讀版本和寫入之間，另一邊（另一台裝置，或後端流程做完寫進來）剛好也存了一次：這次不寫，由呼叫的人決定重來還是回報衝突。
  // 回報「沒有改到任何一列」時再讀一次確認（真的寫進去了就照常回傳），不單靠那個數字。
  if (res && res.meta && res.meta.changes === 0) {
    // 1.26.1：同一毫秒兩份不同內容都算出同一個 rev／時間時，只比 rev 和時間會把沒寫進去的那份誤當成功；連內容一起比
    const now2 = await env.DB.prepare('SELECT * FROM meeting_work WHERE meeting_id = ?').bind(meetingId).first();
    const same = now2 && Number(now2.rev) === rev && Number(now2.updated_at) === updatedAt
      && ['outline_json', 'stages_json', 'translation_json', 'merge_json', 'analysis_json', 'minutes', 'extras_json'].every(k => String(now2[k] ?? '') === String(c[k] ?? ''));
    if (!same) throw racedError();
  }
  const work = { ...presentWork({ ...c, updated_at: updatedAt, rev }) };
  return { work, prevRev, overwritten: prevRev > 0 };
}

function racedError() {
  const e = new Error('同一時間有另一份存檔');
  e.status = 409; e.code = 'work_raced';
  return e;
}

const PIPE_STAGES = ['raw', 'clean', 'correct', 'para'];
/**
 * 流程建立當下，這場聚會裏各段各版「現在的樣子」（指紋；空的不記）。1.21.0：流程結束要寫進聚會時用它分辨——
 * 那一格還是這個樣子＝使用者要重做、接着做的舊內容，可以換；不一樣了＝流程開始之後有人手改過，不蓋。
 * idxs＝這條流程要做的段落；null＝現有的每一段（邊錄邊傳：段落是之後才加的）。
 * 回傳 { 段落編號: { raw, clean, correct, para } }；讀不到就回空的（等於「只寫進空的格子」）。
 */
export async function captureSlotBase(env, meetingId, idxs = null) {
  const base = {};
  try {
    const cur = await loadWork(env, meetingId);
    const want = idxs ? new Set(idxs.map(i => i | 0)) : null;
    for (const st of PIPE_STAGES) {
      const arr = cur.stages && Array.isArray(cur.stages[st]) ? cur.stages[st] : [];
      arr.forEach((x, i) => { if (want && !want.has(i)) return; const h = slotSig(x); if (h) (base[i] || (base[i] = {}))[st] = h; });
    }
  } catch { /* 讀不到就當成都是空的 */ }
  return base;
}

/**
 * 後端流程做完的結果直接寫進聚會（1.20.0）。以前結果只暫存在 pipeline_chunks 7 天，要靠「當初那個瀏覽器」回來取；
 * 換一個瀏覽器（例如從 LINE 通知點進來）就看不到。現在流程一結束，後端自己把各段的逐字稿併進 meeting_work，
 * 任何一台登入的裝置照平常的同步就拿得到。
 * 規則和前台取回時一樣：只寫這條流程處理的那幾段、只寫 逐字／去贅字／校正／分段 四版；沒有文字的（失敗的段落）不寫，
 * 不會把原有的蓋成空白；綱要、合併、標註、會議記錄、譯文、「書報核對」與「定稿」兩版都不碰。
 * 書報：這台之前手動核對過的保留（mergeQuotes 由呼叫的人傳入，和前台用同一個函式）。
 * rows＝pipeline_chunks 的列。回傳 { changed, rev, kept }；內容沒有不同就不寫（版本不動）。
 * base（1.21.0）＝流程建立當下各格的指紋（captureSlotBase）。有給的話，**使用者手改過的不蓋**：某一格只在
 * 「是空的」或「還是流程建立當下的樣子」時才寫；其餘＝流程開始之後有人改過那一格，保留，記在 kept（[{ i, st }]）。
 * 沒給（1.20.0 建立、還在跑的流程）就照 1.20.0 的行為直接寫。
 */
export async function absorbPipelineRows(env, meetingId, rows, { mergeQuotes, base = null, now = Date.now() } = {}) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const kept = [];
    const cur = await loadWork(env, meetingId);
    const stages = {};
    for (const [k, v] of Object.entries(cur.stages || {})) if (Array.isArray(v)) stages[k] = v.slice();
    const corrections = Array.isArray(cur.corrections) ? cur.corrections.slice() : [];
    let quotes = Array.isArray(cur.quotes) ? cur.quotes : [];
    let touched = 0;
    for (const r of rows || []) {
      const i = r.i | 0;
      let d; try { d = JSON.parse(r.data || '{}'); } catch { continue; }
      if (i < 0 || i >= 200) continue;
      for (const st of PIPE_STAGES) {
        if (typeof d[st] !== 'string' || !d[st].trim()) continue;
        const arr = stages[st] || (stages[st] = []);
        while (arr.length < i) arr.push('');
        if (arr[i] === d[st]) continue;
        if (base && !canOverwriteSlot(arr[i], { base: (base[i] || {})[st] })) { kept.push({ i, st }); continue; }
        arr[i] = d[st]; touched++;
      }
      if (d.correction && Array.isArray(d.correction.edits)) { while (corrections.length < i) corrections.push(null); corrections[i] = d.correction; }
      if (Array.isArray(d.quotes) && mergeQuotes) quotes = mergeQuotes(quotes, i, d.quotes);
    }
    const next = sanitizeWork({ ...cur, stages, corrections, quotes });
    if (next.error) return { changed: false, rev: cur.rev, skipped: next.error, kept };
    const before = sanitizeWork(cur);
    if (!touched && !before.error && before.cols.extras_json === next.cols.extras_json && before.cols.stages_json === next.cols.stages_json) return { changed: false, rev: cur.rev, kept };
    try {
      const out = await saveWork(env, meetingId, { ...cur, stages, corrections, quotes }, { now, expectRev: cur.rev });
      return { changed: true, rev: out.work.rev, updatedAt: out.work.updatedAt, kept };
    } catch (e) {
      if (!e || e.code !== 'work_raced') throw e;   // 剛好有人同時存了一次：重讀再併一次
    }
  }
  return { changed: false, rev: 0, skipped: '一直有人同時在存', kept: [] };
}

/**
 * 翻譯流程建立當下，這場聚會裏「同一份翻譯」各單位現在的樣子（指紋；空的不記）。
 * job＝{ dir, total, unitSigs }（這條流程翻的是哪一份）。聚會裏現在放的不是同一份翻譯，或讀不到 → 空的（等於「只寫進空的格子」）。
 */
export async function captureTranslationBase(env, meetingId, job, idxs = null) {
  const base = {};
  try {
    const tr = (await loadWork(env, meetingId)).translation;
    if (!translationHasText(tr) || !sameTranslationJob(tr, job)) return base;
    const want = idxs ? new Set(idxs.map(i => i | 0)) : null;
    tr.chunks.forEach((x, i) => { if (want && !want.has(i)) return; const h = slotSig(x); if (h) base[i] = h; });
  } catch { /* 讀不到就當成都是空的 */ }
  return base;
}

/**
 * 後端翻譯流程的結果直接寫進聚會（1.22.0；逐字稿是 1.20.0 的 absorbPipelineRows）。
 * 以前譯文只暫存在 pipeline_chunks 7 天，要靠「當初那個瀏覽器」開着或回來才取得到；現在流程一結束就併進 meeting_work 的譯文。
 * units＝[{ i, text }]：已經收尾好（經文換成恢復本）的譯文，i 是翻譯單位的編號；空白的不寫。
 * job＝{ dir, total, unitSigs, sourceHash, maxChars }：這條流程翻的是哪一份原稿、怎麼切的。
 * 規則：
 *  - 聚會裏已經有譯文、而且不是同一份翻譯（方向或切法不同、或是使用者自己貼上的）→ 整份不寫（skipped: 'other'）。
 *  - 同一份（或聚會裏還沒有譯文）→ 一段一段寫：那一段是空的、或還是流程建立當下的樣子（base）才寫；
 *    其餘＝流程開始之後有人改過那一段（或原來的瀏覽器已經自己取回、存上來了），保留，記在 kept。
 *  - 只動譯文這一欄；綱要、逐字稿、合併、標註、會議記錄都不碰。內容沒有不同就不寫（版本不動）。
 * 回傳 { changed, rev, updatedAt, kept: [i], wrote, same, skipped }。
 */
export async function absorbTranslationUnits(env, meetingId, units, { job, base = null, now = Date.now() } = {}) {
  const total = Number(job && job.total) | 0;
  const list = (units || []).filter(u => u && Number.isInteger(u.i) && u.i >= 0 && u.i < 200 && String(u.text || '').trim()).map(u => ({ i: u.i, text: clip(u.text, 40000) }));   // 和存檔時同一個長度上限，下次比對才會一樣
  if (!job || !job.dir || total <= 0 || total > 200) return { changed: false, rev: 0, kept: [], wrote: 0, same: 0, skipped: '流程沒有帶這份翻譯的切法' };
  for (let attempt = 0; attempt < 4; attempt++) {
    const cur = await loadWork(env, meetingId);
    const had = translationHasText(cur.translation);
    if (had && !sameTranslationJob(cur.translation, { dir: job.dir, total, unitSigs: job.unitSigs })) return { changed: false, rev: cur.rev, kept: [], wrote: 0, same: 0, skipped: 'other' };
    const tr = had ? { ...cur.translation, chunks: cur.translation.chunks.slice() } : { dir: job.dir, chunks: [], stale: false, status: 'partial', total, pasted: false };
    const kept = [];
    let wrote = 0, same = 0;
    for (const u of list) {
      if (u.i >= total) continue;
      while (tr.chunks.length < u.i) tr.chunks.push('');
      const was = tr.chunks[u.i];
      if (was === u.text) { same++; continue; }
      if (!canOverwriteSlot(was, { base: base ? base[u.i] : '' })) { kept.push(u.i); continue; }
      tr.chunks[u.i] = u.text; wrote++;
    }
    if (!wrote) return { changed: false, rev: cur.rev, kept, wrote, same };
    let filled = 0;
    for (let i = 0; i < total; i++) if (String(tr.chunks[i] == null ? '' : tr.chunks[i]).trim()) filled++;
    tr.total = total;
    tr.status = filled >= total ? 'done' : 'partial';
    tr.stale = false;   // 和前台取回時一樣：寫進新的譯文＝這份譯文對應流程開始時的那份原稿（原稿之後又改過，前台會用指紋比出來）
    if (job.sourceHash) tr.sourceHash = String(job.sourceHash);
    if (Array.isArray(job.unitSigs) && job.unitSigs.length === total) tr.unitSigs = job.unitSigs.slice();
    if (Number(job.maxChars) > 0) tr.maxChars = Number(job.maxChars);
    const input = { ...cur, translation: tr };
    const next = sanitizeWork(input);
    if (next.error) return { changed: false, rev: cur.rev, kept, wrote: 0, same, skipped: next.error };
    try {
      const out = await saveWork(env, meetingId, input, { now, expectRev: cur.rev });
      return { changed: true, rev: out.work.rev, updatedAt: out.work.updatedAt, kept, wrote, same };
    } catch (e) {
      if (!e || e.code !== 'work_raced') throw e;   // 剛好有人同時存了一次：重讀再併一次
    }
  }
  return { changed: false, rev: 0, kept: [], wrote: 0, same: 0, skipped: '一直有人同時在存' };
}

export async function deleteWork(env, ids) {
  const clean = (ids || []).filter(Boolean);
  if (!clean.length) return;
  const marks = clean.map(() => '?').join(',');
  try {
    await env.DB.prepare(`DELETE FROM meeting_work WHERE meeting_id IN (${marks})`).bind(...clean).run();
  } catch (e) {
    if (!/no such table/i.test(String(e && e.message || e))) throw e;
  }
}

export function workError(message, status = 413) {
  return err(message, status);
}

export function workJson(data, status = 200) {
  return json(data, status);
}


/** 精簡步驟進度（不下發稿件全文），給公開協作／我的聚會列表卡片用。 */
export function summarizeWorkFlags(work) {
  const outline = !!(work && work.outline && String(work.outline.text || '').trim());
  const stages = !!(work && work.stages && Object.values(work.stages).some(a => Array.isArray(a) && a.some(x => String(x || '').trim())));
  const translation = !!(work && work.translation && Array.isArray(work.translation.chunks) && work.translation.chunks.some(x => String(x || '').trim()));
  const merge = !!(work && work.merge && (work.merge.result || work.merge.edited));
  const analyze = !!(work && work.analysis && work.analysis.tags && Object.keys(work.analysis.tags).length);
  const minutes = !!String((work && work.minutes) || '').trim();
  return {
    outline,
    transcript: !!(stages || translation),
    merge: !!(merge || analyze),
    analyze,
    minutes,
    rev: Number(work && work.rev) || 0,
    updatedAt: Number((work && (work.updatedAt || work.updated_at)) || 0),
  };
}

const emptySteps = () => ({ outline: false, transcript: false, merge: false, analyze: false, minutes: false, rev: 0, updatedAt: 0 });

function flagsFromSqlRow(r) {
  const outline = !!Number(r.has_outline);
  const transcript = !!(Number(r.has_stages) || Number(r.has_translation));
  const analyze = !!Number(r.has_analysis);
  return {
    outline,
    transcript,
    merge: !!(Number(r.has_merge) || analyze),
    analyze,
    minutes: !!Number(r.has_minutes),
    rev: Number(r.rev) || 0,
    updatedAt: Number(r.updatedAt || r.updated_at) || 0,
  };
}

/**
 * 一次查出多場聚會的步驟進度，只取旗標、不讀稿件正文。
 * meeting_work 不存在或 JSON 函式不可用時回空進度，不讓列表失敗。
 */
export async function loadWorkProgressMap(env, ids) {
  const map = new Map();
  const clean = [...new Set((ids || []).filter(Boolean))];
  if (!clean.length) return map;
  try {
    await ensureWorkTable(env);
    const marks = clean.map(() => '?').join(',');
    const sql = `SELECT meeting_id, rev, updated_at AS updatedAt,
      CASE WHEN outline_json != '' AND TRIM(COALESCE(json_extract(outline_json, '$.text'), '')) != '' THEN 1 ELSE 0 END AS has_outline,
      CASE WHEN stages_json != '' AND (
        json_array_length(COALESCE(json_extract(stages_json, '$.para'), '[]')) > 0
        OR json_array_length(COALESCE(json_extract(stages_json, '$.final'), '[]')) > 0
        OR json_array_length(COALESCE(json_extract(stages_json, '$.correct'), '[]')) > 0
        OR json_array_length(COALESCE(json_extract(stages_json, '$.clean'), '[]')) > 0
        OR json_array_length(COALESCE(json_extract(stages_json, '$.raw'), '[]')) > 0
        OR json_array_length(COALESCE(json_extract(stages_json, '$.quote'), '[]')) > 0
      ) THEN 1 ELSE 0 END AS has_stages,
      CASE WHEN translation_json != '' AND json_array_length(COALESCE(json_extract(translation_json, '$.chunks'), '[]')) > 0 THEN 1 ELSE 0 END AS has_translation,
      CASE WHEN merge_json != '' AND (
        json_extract(merge_json, '$.result') IS NOT NULL
        OR json_extract(merge_json, '$.edited') IS NOT NULL
      ) THEN 1 ELSE 0 END AS has_merge,
      CASE WHEN analysis_json != '' AND json_extract(analysis_json, '$.tags') IS NOT NULL
        AND CAST(json_extract(analysis_json, '$.tags') AS TEXT) NOT IN ('{}', 'null', '') THEN 1 ELSE 0 END AS has_analysis,
      CASE WHEN TRIM(COALESCE(minutes, '')) != '' THEN 1 ELSE 0 END AS has_minutes
      FROM meeting_work WHERE meeting_id IN (${marks})`;
    const { results } = await env.DB.prepare(sql).bind(...clean).all();
    for (const r of results || []) map.set(r.meeting_id, flagsFromSqlRow(r));
  } catch (e) {
    const msg = String((e && e.message) || e);
    if (!/no such table|json_extract|json_array_length|no such function/i.test(msg)) throw e;
  }
  for (const id of clean) if (!map.has(id)) map.set(id, emptySteps());
  return map;
}
