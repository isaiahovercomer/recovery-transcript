// 把本機綱要／逐字稿／合併與標註結果同步到後端。
// 0.30.25 起私密聚會也同步（以前只有公開協作的才同步）：文字不再只存在這台瀏覽器，換裝置登入就載得回來。
import { debounce } from './autosave.js';
import { isTransientNetError } from './net-resume.js';
import { mergeWork3, cellHashes, adoptTranslation } from './work-merge.js';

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

function canonicalizePacked(w) {
  if (!w) return null;
  return {
    outline: w.outline || null,
    stages: w.stages && Object.keys(w.stages).length ? w.stages : null,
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

function holdConflict(p, work, onConflict) {
  p.workHoldSig = workSig(packWork(p));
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
  // 第一次同步：本機還沒同步過、有別的內容（例如逐字稿、會議記錄）但綱要是空的，而伺服器已有綱要。
  // 0.30.27 以前這裏直接整份拉下——本機還沒傳過的會議記錄會被清掉、逐字稿可能被伺服器的換掉。
  // 0.30.28：回報 conflict，四個呼叫的地方都會先逐格合併（tryMergeRemote）：空的綱要補上伺服器的，
  // 本機獨有的內容留着並接着上傳，真的兩邊都有而且不一樣才請人選。
  if (neverSynced && local && remote && !localOutline && remoteOutline) return 'conflict';
  if (!local && remote) return 'pull';
  if (!dirty && serverAt > syncedAt) return 'pull';
  if (!dirty) return 'none';
  if (dirty && serverAt > syncedAt) return 'conflict';
  return 'push';
}

/**
 * 這台裝置沒有這場的錄音，但逐字稿已經從後端載回來（換了瀏覽器、換手機，或後端流程做完才在這台打開）：
 * 補一筆「只有文字」的錄音資料，第 2 步以後才進得去、看得到逐字稿。形式和「來自網址的逐字稿」相同（mode: 'text'），
 * 多一個 textOnly 記號；之後在這台選檔或錄音，會照平常換成真的錄音資料。回傳有沒有改動。
 */
export function ensureTextOnlyAudio(p) {
  if (!p || p.sample) return false;
  if (p.audio && !p.audio.textOnly) return false;
  const n = Math.max(0, ...STAGE_KEYS.map(k => (p.stages && Array.isArray(p.stages[k]) ? p.stages[k].length : 0)));
  if (!n || !stagesHaveText(p.stages)) return false;
  if (p.audio && (p.audio.chunks || []).length === n) return false;
  p.audio = { name: '這台裝置沒有錄音（只有文字）', size: 0, duration: 0, mode: 'text', textOnly: true,
    chunks: Array.from({ length: n }, (_, i) => ({ i, start: 0, dur: 0 })) };
  return true;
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
  // 0.30.30：後端那一份沒有的本機欄位（這台正在跟的後端翻譯流程、原稿指紋）在同一份翻譯時留着，不然取回會接不上、譯文會被當成過時
  if (work.translation) p.translation = adoptTranslation(p.translation, work.translation);
  if (work.merge) {
    p.merge = p.merge || { overrides: {} };
    if (work.merge.overrides) p.merge.overrides = work.merge.overrides;
    if ('result' in work.merge) p.merge.result = work.merge.result;
    if ('edited' in work.merge) p.merge.edited = work.merge.edited;
  }
  if (work.analysis) p.analysis = work.analysis;
  if (work.minutes != null) p.minutes = work.minutes || '';
  if (work.speakers) p.speakers = work.speakers;
  // 校正建議每段一筆 { base, edits }。後端 1.19.0 以前把它存成空的 { from, to }，載回來會讓「校正」那一版的建議清單壞掉：
  // 雲端是那種舊資料時，這台有完整的就留着，沒有就清空。
  if (work.corrections) {
    const ok = c => c == null || (typeof c === 'object' && Array.isArray(c.edits));
    if (work.corrections.every(ok)) p.corrections = work.corrections;
    else if (!(p.corrections || []).some(c => c && Array.isArray(c.edits))) p.corrections = [];
  }
  // 舊版雲端只存了書報的簡化欄位（沒有口述原文和狀態）：這台裝置有完整的就不要被蓋成簡化版
  if (work.quotes && (!(p.quotes || []).length || work.quotes.every(q => q && typeof q === 'object' && q.spoken != null))) p.quotes = work.quotes;
  ensureTextOnlyAudio(p);
  markWorkSynced(p, work);
  return p;
}

/**
 * 記下「已經和雲端同步到這裏」。sentSig＝這次實際送出去的那一份（上傳時用）：
 * 送出去到收到回覆之間使用者又打了字，那幾個字還沒上傳，不能跟着被記成已同步。
 * 另外記下雲端這一份每一格的指紋（workRemote），下次兩邊都有修改時才分得出雲端改了哪幾格（見 work-merge.js）。
 */
export function markWorkSynced(p, work, { sentSig } = {}) {
  if (!p) return p;
  p.workRev = Number(work && work.rev) || 0;
  p.workSyncedAt = Number(work && work.updatedAt) || Date.now();
  p.workSyncedSig = sentSig || workSig(packWork(p));
  p.workHoldSig = '';
  if (work && ('stages' in work || 'outline' in work)) p.workRemote = cellHashes(packRemoteWork(work));
  else delete p.workRemote;
  return p;
}

/**
 * 本機有還沒上傳的修改、雲端又比較新：先試着把兩邊合起來（改的不是同一個地方就合得起來）。
 * 合得起來：聚會物件已經換成合併後的內容，「上次同步」記成雲端這一份（本機多出來的修改接著會上傳）。
 * 回傳 mergeWork3 的結果；ok 為 false 表示兩邊改了同一格，照舊請人選。
 */
export function tryMergeRemote(p, work) {
  if (!p || !work) return { ok: false, conflicts: ['?'], fromRemote: [], fromLocal: [] };
  let base = null;
  try { base = p.workSyncedSig ? JSON.parse(p.workSyncedSig) : null; } catch { base = null; }
  const remote = packRemoteWork(work);
  const r = mergeWork3({ local: packWork(p), base: base || packWork({}), remote, remoteBase: base ? (p.workRemote || null) : null });
  if (!r.ok) return r;
  applyWorkToProject(p, { ...r.merged, rev: work.rev, updatedAt: work.updatedAt });
  p.workSyncedSig = workSig(remote);
  p.workRemote = cellHashes(remote);
  return r;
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
    const m = tryMergeRemote(p, work);
    if (m.ok) {
      if (saveProject) { p._skipWorkPush = true; try { await saveProject(p); } finally { p._skipWorkPush = false; } }
      const saved = (pushWork && isWorkDirty(p)) ? await pushWork(p) : null;
      return { action: 'merge', work: saved, fromRemote: m.fromRemote, fromLocal: m.fromLocal };
    }
    p.workHoldSig = workSig(packWork(p));
    if (onConflict) onConflict(p, work, m.conflicts);
    return { action, conflicts: m.conflicts };
  }
  return { action: 'none' };
}

export async function pushProjectWork(p, { api, saveProject, mode } = {}) {
  if (!canSyncWork(p) || !api) return null;
  if (!isWorkDirty(p) && p.workRev) return null;
  if (!hasLocalWork(p) && !p.workRev) return null;
  const body = { work: packWork(p), workRev: Number(p.workRev) || 0 };
  const sentSig = workSig(body.work);
  if (mode === 'auto') body.mode = 'auto';
  // 用 POST：瀏覽器對 PATCH 會先做 CORS 預檢，舊後端 Allow-Methods 沒有 PATCH，預檢結果還會被快取最多一天。POST 本來就在允許清單裏。
  const data = await api('/meetings/' + encodeURIComponent(p.serverId) + '/work', { method: 'POST', body });
  const work = data && data.work;
  if (work) {
    markWorkSynced(p, work, { sentSig });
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
  const action = decideWorkSync(p, work);
  if (action === 'conflict') {
    // 兩邊改的不是同一個地方（例如這台改綱要、後端流程剛把逐字稿寫進來）：合起來，不必請人選
    const m = tryMergeRemote(p, work);
    if (m.ok) {
      if (saveProject) { p._skipWorkPush = true; try { await saveProject(p); } finally { p._skipWorkPush = false; } }
      let saved = null;
      if (isWorkDirty(p)) {
        const fn = pushWork || (api ? (proj => pushProjectWork(proj, { api, saveProject, mode })) : null);
        saved = fn ? await fn(p) : null;
      }
      return { action: 'merge', work: saved || work, fromRemote: m.fromRemote, fromLocal: m.fromLocal };
    }
    holdConflict(p, work, onConflict);
    if (saveProject) await saveProject(p);
    return { action, work, conflicts: m.conflicts };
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
  const once = () => reconcileAndMaybePush(p, {
    api: hooks.api, saveProject: hooks.saveProject, onConflict: hooks.onConflict, mode: 'auto', skipPull: true,
  });
  try {
    try { await once(); }
    catch (e) {
      // 409＝看完雲端到送出之間，雲端又多了一版（另一台裝置，或後端流程剛寫進來）：再對一次，把兩邊合起來
      if (!(e && e.status === 409)) throw e;
      await once();
    }
  } catch (e) {
    const denied = permissionReason(e);
    if (denied) { if (hooks.onError) try { hooks.onError(Object.assign(new Error(denied), { status: 403, project: p })); } catch {} return; }
    if (e && e.status === 409) {
      holdConflict(p, p._work, hooks.onConflict);
      if (hooks.saveProject) try { await hooks.saveProject(p); } catch {}
      return;
    }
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
