// 公開協作：把本機綱要／逐字稿／合併與標註結果同步到後端（私密聚會不上傳）。
import { debounce } from './autosave.js';
import { isTransientNetError } from './net-resume.js';

const STAGE_KEYS = ['raw', 'clean', 'correct', 'para', 'quote', 'final'];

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
  // 第一次打開：本機還沒同步過、綱要是空的，但伺服器已有綱要 → 拉下（不要把空綱要當成衝突去覆蓋伺服器）
  if (neverSynced && remote && !localOutline && remoteOutline) return 'pull';
  if (!local && remote) return 'pull';
  if (!dirty && serverAt > syncedAt) return 'pull';
  if (!dirty) return 'none';
  if (dirty && serverAt > syncedAt) return 'conflict';
  return 'push';
}

export function applyWorkToProject(p, work) {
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
  if (work.corrections) p.corrections = work.corrections;
  if (work.quotes) p.quotes = work.quotes;
  markWorkSynced(p, work);
  return p;
}

export function markWorkSynced(p, work) {
  if (!p) return p;
  p.workRev = Number(work && work.rev) || 0;
  p.workSyncedAt = Number(work && work.updatedAt) || Date.now();
  p.workSyncedSig = workSig(packWork(p));
  p.workHoldSig = '';
  return p;
}

export function canSyncWork(p) {
  return !!(p && p.collab && p.serverId && !p.sample);
}

/** 打開聚會時依 decideWorkSync 決定拉下、補上傳或保留本機。注入 api／save／push，方便測試。 */
export async function syncWorkOnOpen(p, work, { pushWork, saveProject, onConflict } = {}) {
  if (!canSyncWork(p)) return { action: 'skip' };
  const action = decideWorkSync(p, work);
  if (action === 'pull') {
    applyWorkToProject(p, work);
    if (saveProject) await saveProject(p);
    return { action };
  }
  if (action === 'push') {
    const saved = pushWork ? await pushWork(p) : null;
    return { action, work: saved };
  }
  if (action === 'conflict') {
    p.workHoldSig = workSig(packWork(p));
    if (onConflict) onConflict(p, work);
    return { action };
  }
  return { action: 'none' };
}

export async function pushProjectWork(p, { api, saveProject } = {}) {
  if (!canSyncWork(p) || !api) return null;
  if (!isWorkDirty(p) && p.workRev) return null;
  if (!hasLocalWork(p) && !p.workRev) return null;
  const body = { work: packWork(p), workRev: Number(p.workRev) || 0 };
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
let hooks = { api: null, saveProject: null, onError: null, enqueueWork: null };

export function configureWorkSync({ api, saveProject, onError, enqueueWork } = {}) {
  hooks = { api, saveProject, onError, enqueueWork };
}

async function runPush(p) {
  // 打開時若已判定衝突並打住，即使稍早因存檔排了上傳，到點時也不可送出
  if (shouldHoldWorkPush(p)) return;
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (offline && hooks.enqueueWork) { await hooks.enqueueWork(p); return; }
  try {
    await pushProjectWork(p, hooks);
  } catch (e) {
    if (hooks.enqueueWork && isTransientNetError(e)) {
      try { await hooks.enqueueWork(p); return; } catch { /* 佇列失敗再交給 onError */ }
    }
    if (hooks.onError) try { hooks.onError(e); } catch { /* 提示失敗不擋下次 */ }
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
    d = debounce(() => { const cur = d.project; if (cur) runPush(cur); }, 1200);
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
