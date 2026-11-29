// 後端流程做完直接寫進聚會（1.20.0，第 2 階段 2b）。
// 以前流程的結果只暫存在 pipeline_chunks，要靠「當初那個瀏覽器」回來取回、寫進它自己的本機，再同步上來；
// 所以在 Safari 錄音、從 LINE 點通知（另一個瀏覽器）就看不到逐字稿。現在每做完一段，後端自己把那一段的
// 逐字辨識／去贅字／校正／分段併進 meeting_work（那場聚會的文字），哪個瀏覽器登入都看得到。
//
// 規則（使用者手改過的不蓋）——流程的結果只在下面三種情況寫進某一格（某一段的某一個階段）：
//   1. 那一格是空的；
//   2. 那一格還是「流程開始時的樣子」（使用者按了重做、接着做，本來就是要換掉的）；
//   3. 那一格還是流程自己上一次寫的。
// 其餘＝流程開始之後有人改過那一格，保留不動。每一格流程只寫一次，寫過之後使用者再改，流程不會再碰。
// 只動流程自己做的那幾格；綱要、翻譯、合併、標註、其他段落完全不碰。
//
// 只有前台交辦時帶 sync 的流程才寫（0.30.26 起的前台會逐段合併；舊版前台只會整份比對，後端一寫它就跳「兩份不一樣」）。
// 翻譯流程不在這裏（譯文的單位切法只有前台知道，下一步再做）。
import { slotSig, PIPE_STAGES, canOverwriteSlot } from '../../js/work-sig.js';
import { ensureWorkTable, mergeSource, WORK_LIMITS } from './work.js';

const parse = (s, fallback) => { if (!s) return fallback; try { const v = JSON.parse(s); return v == null ? fallback : v; } catch { return fallback; } };
const changes = r => Number(r && r.meta && r.meta.changes) || 0;

/** 這條流程要寫進哪一場聚會；不寫就回空字串 */
export function pipelineMeetingId(spec) {
  if (!spec || !spec.sync || spec.translate) return '';
  return String((spec.orig && spec.orig.meetingId) || (spec.live && spec.live.meetingId) || spec.meetingId || '');
}

/** 這條流程帶來的時間區段（寫進 meeting_work.source_json，另一台裝置才知道逐字稿有幾段、各是幾分到幾分） */
export function pipelineSource(spec) {
  const chunks = Array.isArray(spec && spec.chunks) ? spec.chunks : [];
  if (!chunks.length) return null;
  return {
    fileId: (spec.orig && spec.orig.fileId) || '',
    duration: Number((spec.orig && spec.orig.duration) || (spec.live && spec.live.duration) || 0) || 0,
    chunks,
  };
}

/**
 * 流程建立時，記下這幾段在聚會裏「現在的樣子」（每一格的指紋）。之後寫入時用來分辨：
 * 還是這個樣子＝使用者要重做的舊內容，可以換；不一樣了＝開始之後有人改過，不蓋。
 * 回傳 Map<段落編號, wsig 的 JSON 字串>；讀不到（沒有這場的文字）就是空的 Map。
 */
export async function captureBase(env, meetingId, idxs) {
  const out = new Map();
  if (!meetingId || !idxs || !idxs.length) return out;
  try {
    await ensureWorkTable(env);
    const row = await env.DB.prepare('SELECT stages_json FROM meeting_work WHERE meeting_id = ?').bind(meetingId).first();
    const stages = parse(row && row.stages_json, {}) || {};
    for (const i of idxs) {
      const b = {};
      for (const st of PIPE_STAGES) { const h = slotSig(Array.isArray(stages[st]) ? stages[st][i] : ''); if (h) b[st] = h; }
      if (Object.keys(b).length) out.set(i, JSON.stringify({ b }));
    }
  } catch { /* 讀不到就當成都是空的：只會寫進空的格子 */ }
  return out;
}

/** 決定每一格怎麼處理，直接改 stages；回傳 { plan, wrote, kept } */
function planSlots(stages, pending) {
  const plan = [];
  let wrote = 0, kept = 0;
  for (const x of pending) {
    for (const s of x.slots) {
      const arr = Array.isArray(stages[s.st]) ? stages[s.st] : (stages[s.st] = []);
      const cur = arr[x.i];
      let act;
      if (cur === s.text) act = 'same';
      else if (canOverwriteSlot(cur, { base: (x.sig.b || {})[s.st], got: (x.sig.w || {})[s.st] })) act = 'write';
      else act = 'keep';
      if (act === 'write') {
        while (arr.length < x.i) arr.push('');
        arr[x.i] = s.text;
        wrote++;
      } else if (act === 'keep') kept++;
      plan.push({ x, s, act });
    }
  }
  for (const k of Object.keys(stages)) if (Array.isArray(stages[k])) stages[k] = stages[k].map(v => (v == null ? '' : v));
  return { plan, wrote, kept };
}

/**
 * 把流程新做好的段落寫進聚會。pl＝pipelines 那一列，spec＝它的設定。
 * 回傳 { off }（不寫）、{ wrote, kept }、{ gone }（聚會已刪除）、{ big }（超過大小上限）、{ busy }（一直被搶先，下次再試）。
 * 不往外丟錯：這是附帶的寫入，失敗了流程照常做（原本的「取回」還在）。
 */
export async function flushPipelineWork(env, pl, spec, opt = {}) {
  try { return await flush(env, pl, spec, opt); }
  catch (e) { return { error: String((e && e.message) || e).slice(0, 200) }; }
}
/** 這一段從上次處理之後有沒有再動過：看更新時間與內容長度（同一毫秒內連續改兩次時，時間會一樣，所以長度也要看） */
const seen = (sig, r) => (sig.at || 0) === r.updated_at && (sig.len || 0) === (Number(r.len) || 0);
/** force：不管記號，每一段都重新核對一次（流程要收尾、停止、刪除之前用：保證做好的段落沒有漏寫的） */
async function flush(env, pl, spec, { force = false } = {}) {
  const meetingId = pipelineMeetingId(spec);
  if (!meetingId) return { off: true };
  // 先只看每一段「有沒有動過」（不讀內容）；都沒動就不用做事
  if (!force) {
    const { results: heads } = await env.DB.prepare('SELECT i, updated_at, length(data) AS len, wsig FROM pipeline_chunks WHERE pid = ?').bind(pl.id).all();
    if (!(heads || []).some(r => !seen(parse(r.wsig, {}), r))) return { wrote: 0, kept: 0 };
  }
  const { results: rows } = await env.DB.prepare('SELECT i, data, updated_at, length(data) AS len, wsig FROM pipeline_chunks WHERE pid = ? ORDER BY i').bind(pl.id).all();
  const pending = [];
  for (const r of rows || []) {
    const sig = parse(r.wsig, {});
    if (!force && seen(sig, r)) continue;
    const d = parse(r.data, {});
    const slots = [];
    for (const st of PIPE_STAGES) {
      const text = d[st];
      if (typeof text !== 'string' || !text.trim()) continue;
      const h = slotSig(text);
      if ((sig.w || {})[st] !== h) slots.push({ st, text, h });
    }
    pending.push({ i: r.i, at: r.updated_at, len: Number(r.len) || 0, raw: r.wsig || '', sig, slots });
  }
  let out = { wrote: 0, kept: 0 };
  if (pending.some(x => x.slots.length)) {
    const meeting = await env.DB.prepare('SELECT id FROM meetings WHERE id = ?').bind(meetingId).first();
    out = meeting ? await writeSlots(env, meetingId, spec, pending) : { gone: true };   // 聚會刪掉了：不要又把它的文字建回來
    if (out.busy) return out;   // 沒寫成：不記「已處理」，下一步再試
  }
  // 記下每一段處理到哪裏（不動 updated_at；這一段之後再有變動，更新時間或長度會不一樣，就會再看一次）。
  // 記號沒變的不必寫（force 時多半每一段都沒變）
  for (const x of pending) {
    const next = JSON.stringify({ ...x.sig, at: x.at, len: x.len });
    if (next === x.raw) continue;
    await env.DB.prepare('UPDATE pipeline_chunks SET wsig = ? WHERE pid = ? AND i = ? AND updated_at = ?').bind(next, pl.id, x.i, x.at).run();
  }
  return out;
}

async function writeSlots(env, meetingId, spec, pending) {
  await ensureWorkTable(env);
  for (let attempt = 0; attempt < 4; attempt++) {
    const row = await env.DB.prepare('SELECT stages_json, source_json, rev, updated_at FROM meeting_work WHERE meeting_id = ?').bind(meetingId).first();
    const stages = parse(row && row.stages_json, {}) || {};
    const { plan, wrote, kept } = planSlots(stages, pending);
    const oldSource = (row && row.source_json) || '';
    const merged = mergeSource(parse(oldSource, null), pipelineSource(spec));
    const source = merged ? JSON.stringify(merged) : oldSource;
    if (wrote) {
      const stagesJson = JSON.stringify(stages);
      // 太大（和前台存檔同一個上限）：不寫（前台取回的路還在），也不一直重試
      const chars = Object.values(stages).reduce((n, a) => n + (Array.isArray(a) ? a.join('').length : 0), 0);
      if (chars > WORK_LIMITS.stages) return { big: true, wrote: 0, kept };
      const rev = Number(row && row.rev) || 0;
      const t = Math.max(Date.now(), (Number(row && row.updated_at) || 0) + 1);
      const res = row
        ? await env.DB.prepare('UPDATE meeting_work SET stages_json = ?, source_json = ?, updated_at = ?, rev = ? WHERE meeting_id = ? AND rev = ?')
          .bind(stagesJson, source, t, rev + 1, meetingId, rev).run()
        : await env.DB.prepare('INSERT INTO meeting_work (meeting_id, stages_json, source_json, updated_at, rev) VALUES (?, ?, ?, ?, 1) ON CONFLICT(meeting_id) DO NOTHING')
          .bind(meetingId, stagesJson, source, t).run();
      if (!changes(res)) continue;   // 同一瞬間別人（前台的存檔）先寫了：重讀、重新判斷再寫
      await env.DB.prepare('UPDATE meetings SET updated_at = ? WHERE id = ?').bind(t, meetingId).run();
    } else if (row && source !== oldSource) {
      // 文字都已經在了（多半是原本那台裝置先同步上來的），只補時間區段；不算一次改稿，版本不加
      await env.DB.prepare('UPDATE meeting_work SET source_json = ? WHERE meeting_id = ? AND rev = ?').bind(source, meetingId, Number(row.rev) || 0).run();
    }
    for (const { x, s, act } of plan) {
      x.sig.w = { ...(x.sig.w || {}), [s.st]: s.h };
      if (act === 'keep') x.sig.kept = { ...(x.sig.kept || {}), [s.st]: 1 };
    }
    return { wrote, kept };
  }
  return { busy: true, wrote: 0, kept: 0 };
}
