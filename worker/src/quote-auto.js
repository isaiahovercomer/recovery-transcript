// 後端自動核對宣讀的書報：逐字稿每一段都做完後，由流程接著一處一處查各網站原文、判斷、寫回各段的資料（D1）。
// 一次只做一處（一步一步做，Worker 重啟也能從沒做完的那處接著做）；判斷規則與前台共用（js/quote-auto.js）。
import { runQuoteSearch } from './quote-search.js';
import { buildSearchRequest, rankCandidates } from '../../js/quote-sites.js';
import { needsAutoQuote, quoteAutoSummary, QUOTE_AUTO_MAX } from '../../js/quote-auto.js';
import { autoCheckOne } from '../../js/quote-auto-run.js';

const MAX_TRIES = 2;
const saveData = (env, pid, i, d) => env.DB.prepare('UPDATE pipeline_chunks SET data = ?, updated_at = ? WHERE pid = ? AND i = ?').bind(JSON.stringify(d), Date.now(), pid, i).run();

/** 這條流程的各段書報（含各段分段稿，用來確認口述位置） */
function collect(rows) {
  const chunks = rows.map(r => { let d = {}; try { d = JSON.parse(r.data || '{}'); } catch { /* 略過 */ } return { i: r.i, d }; });
  const items = [];
  for (const c of chunks) (c.d.quotes || []).forEach((q, j) => items.push({ c, j, q }));
  return { chunks, items };
}
/** 目前進度（給畫面與通知）：total 全部、checked 已核對過、pending 還沒；其他同 quoteAutoSummary */
export function quoteProgress(rows) {
  const { items } = collect(rows);
  const s = quoteAutoSummary(items.map(x => x.q));
  return { ...s, pending: s.pending };
}
/**
 * 做下一處。回傳 { more: true } 還有沒做的；{ more: false, summary } 全部做完（或已達上限、或每處都試過了）。
 * deps.quoteDeps 是測試用的假網路／快取。
 */
export async function autoQuoteStep(env, pid, spec, rows, deps = {}) {
  const { chunks, items } = collect(rows);
  const checked = items.filter(x => !needsAutoQuote(x.q)).length;
  const next = checked < QUOTE_AUTO_MAX ? items.find(x => needsAutoQuote(x.q) && (x.q.autoTry || 0) < MAX_TRIES) : null;
  if (!next) return { more: false, summary: quoteAutoSummary(items.map(x => x.q)) };
  const { c, j, q } = next;
  const wording = spec.cfg ? spec.cfg.wording !== false : true;
  const para = x => { const hit = chunks.find(k => k.i === (x.chunk != null ? x.chunk : c.i)); return hit && hit.d.para != null ? String(hit.d.para) : null; };
  const siblings = (c.d.quotes || []);
  try {
    await autoCheckOne(q, {
      search: async x => {
        const res = await (deps.quoteSearch || runQuoteSearch)(buildSearchRequest(x), deps.quoteDeps || {});
        return { candidates: rankCandidates(x.spoken, res.candidates || [], { wording }), sources: res.sources || [] };
      },
      paraOf: () => para(q), siblings,
    });
  } catch (e) {
    const msg = String((e && e.message) || e).slice(0, 160);
    q.autoTry = (q.autoTry || 0) + 1;
    q.bulkError = msg;
    if (q.autoTry >= MAX_TRIES || /沒有可搜尋|沒有足夠/.test(msg)) q.auto = { decision: 'error', fit: 0, cov: 0, rev: 0, reason: '自動核對沒做成：' + msg, at: Date.now() };
  }
  c.d.quotes[j] = q;
  await saveData(env, pid, c.i, c.d);
  return { more: true };
}
