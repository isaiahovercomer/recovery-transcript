// 公開協作的綱要、逐字稿與合併／標註結果。完整稿存在 meeting_work；列表只附帶精簡步驟進度，不下發全文。
import { err, json } from './http.js';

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
  rev INTEGER NOT NULL DEFAULT 0,
  source_json TEXT NOT NULL DEFAULT ''
)`;

const STAGE_KEYS = ['raw', 'clean', 'correct', 'para', 'quote', 'final'];
const workTableOk = new WeakSet();

export async function ensureWorkTable(env) {
  if (!env || !env.DB || workTableOk.has(env.DB)) return;
  await env.DB.prepare(WORK_TABLE_SQL).run();
  // 1.20.0：錄音的時間區段（source_json）。已經有這張表的資料庫補上這一欄；有了就會報錯，略過即可
  try { await env.DB.prepare("ALTER TABLE meeting_work ADD COLUMN source_json TEXT NOT NULL DEFAULT ''").run(); } catch { /* 已經有這欄 */ }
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
  return {
    dir: clip(v.dir, 20),
    chunks,
    stale: !!v.stale,
    status: clip(v.status, 40),
    total: Number.isFinite(Number(v.total)) ? Number(v.total) : chunks.length,
    pasted: !!v.pasted,
  };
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
function cleanExtras(body) {
  const extras = {};
  if (body.speakers && typeof body.speakers === 'object') {
    const o = {};
    for (const [k, v] of Object.entries(body.speakers).slice(0, 200)) o[clip(k, 40)] = clip(v, 80);
    extras.speakers = o;
  }
  if (Array.isArray(body.corrections)) {
    extras.corrections = body.corrections.slice(0, 500).map(c => {
      if (!c || typeof c !== 'object') return null;
      return { from: clip(c.from ?? c[0], 400), to: clip(c.to ?? c[1], 400) };
    }).filter(Boolean);
  }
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
      source: null,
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
    source: parseJson(row.source_json, null),
    updatedAt: Number(row.updated_at) || 0,
    rev: Number(row.rev) || 0,
  };
}

/**
 * 錄音的時間區段（1.20.0）：這場聚會的逐字稿是照哪一個錄音檔、切成哪幾段做出來的。
 * 另一台裝置沒有錄音檔，要靠這個才知道逐字稿有幾段、每段是幾分到幾分（才看得到第 2 步、才播得到對的位置）。
 * 這一欄只有後端自己寫（流程做完時），或前台明確送 source 來時寫；一般存綱要、逐字稿不會動到它。
 */
export function cleanSource(v) {
  if (!v || typeof v !== 'object' || !Array.isArray(v.chunks)) return null;
  const seen = new Set();
  const chunks = [];
  for (const c of v.chunks.slice(0, 400)) {
    if (!c || typeof c !== 'object') continue;
    const i = Math.floor(Number(c.i)), start = Number(c.start), dur = Number(c.dur), overlap = Number(c.overlap) || 0;
    if (!(i >= 0 && i < 400) || seen.has(i) || !(start >= 0) || !(dur > 0) || !Number.isFinite(start) || !Number.isFinite(dur)) continue;
    seen.add(i);
    chunks.push({ i, start, dur, ...(overlap > 0 && overlap <= 30 ? { overlap } : {}) });
  }
  if (!chunks.length) return null;
  chunks.sort((a, b) => a.i - b.i);
  const fileId = /^[0-9a-f]{8,64}$/i.test(String(v.fileId || '')) ? String(v.fileId) : '';
  const duration = Number(v.duration) > 0 && Number.isFinite(Number(v.duration)) ? Number(v.duration) : 0;
  return { ...(fileId ? { fileId } : {}), ...(duration ? { duration } : {}), chunks };
}

/** 流程這次做的幾段併進原有的時間區段（同一個錄音檔才併；換了錄音檔就整份換掉） */
export function mergeSource(old, add) {
  const a = cleanSource(add);
  if (!a) return cleanSource(old);
  const o = cleanSource(old);
  if (!o || (a.fileId && o.fileId && a.fileId !== o.fileId)) return a;
  const byI = new Map(o.chunks.map(c => [c.i, c]));
  for (const c of a.chunks) byI.set(c.i, c);
  const fileId = a.fileId || o.fileId || '';
  const duration = a.duration || o.duration || 0;
  return { ...(fileId ? { fileId } : {}), ...(duration ? { duration } : {}), chunks: [...byI.values()].sort((x, y) => x.i - y.i) };
}

/** 前台送來的時間區段（原本那台裝置才會送）：整份換掉。失敗不往外丟——這只是附帶資料，不能害綱要、逐字稿存不進去。 */
export async function saveSource(env, meetingId, input) {
  try {
    const src = cleanSource(input);
    if (!src) return false;
    await ensureWorkTable(env);
    const s = JSON.stringify(src);
    if (s.length > 60000) return false;
    const r = await env.DB.prepare('UPDATE meeting_work SET source_json = ? WHERE meeting_id = ? AND source_json != ?').bind(s, meetingId, s).run();
    return !!(r && r.meta && r.meta.changes);
  } catch { return false; }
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

/**
 * guardRev（1.20.0）：只在後端這一份「仍然是這個版本」時才寫；被別人（另一台裝置、後端流程）搶先寫了就不寫，回傳 raced。
 * 沒給 guardRev 就是原本的行為（直接蓋）。
 */
export async function saveWork(env, meetingId, input, { now = Date.now(), guardRev = null } = {}) {
  const clean = sanitizeWork(input);
  if (clean.error) {
    const e = new Error(clean.error);
    e.status = 413;
    throw e;
  }
  await ensureWorkTable(env);
  const prev = await env.DB.prepare('SELECT rev, updated_at, source_json FROM meeting_work WHERE meeting_id = ?').bind(meetingId).first();
  const prevRev = Number(prev && prev.rev) || 0;
  const prevAt = Number(prev && prev.updated_at) || 0;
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
      rev = excluded.rev${guardRev == null ? '' : `
      WHERE meeting_work.rev = ${prevRev}`}`).bind(
    meetingId, c.outline_json, c.stages_json, c.translation_json, c.merge_json,
    c.analysis_json, c.minutes, c.extras_json, updatedAt, rev,
  ).run();
  if (guardRev != null && res && res.meta && res.meta.changes === 0) return { raced: true, prevRev };
  const work = { ...presentWork({ ...c, updated_at: updatedAt, rev, source_json: (prev && prev.source_json) || '' }) };
  return { work, prevRev, overwritten: prevRev > 0 };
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
