// 自動核對宣讀的書報：查各網站原文 → 判斷（採用／灰色／維持口述）→ 寫回。前台（沒做完的補查）與後端 Worker 共用。
import { searchQuoteSites, rankCandidates, applyCandidate, slimCandidates, buildSearchRequest } from './quote-sites.js';
import { needsAutoQuote, judgeQuote, findLoose, QUOTE_AUTO_MAX } from './quote-auto.js';

/** 把判斷結果寫回這一處：採用就放進出版原文（status=accepted），否則維持口述（status 不變）；一律留下 q.auto 說明 */
export function applyAutoResult(q, j, candidates, { now = Date.now() } = {}) {
  q.siteCandidates = slimCandidates((candidates || []).slice(0, 4));
  q.auto = { decision: j.decision, fit: j.fit, cov: j.cov, rev: j.rev, reason: j.reason, at: now, ...(j.best ? { site: j.best.sourceName || j.best.source || '' } : {}) };
  q.bulkError = '';
  if (j.decision === 'adopt' && j.best) applyCandidate(q, { ...j.best, score: j.fit });
  return q;
}
/** 一處的「口述範圍」是否和已採用的其他處重疊（重疊的第二處不自動採用，免得替換互相吃掉） */
export function overlapsAdopted(para, q, siblings) {
  const key = findLoose(para, q.spoken); if (!key) return false;
  const i = para.indexOf(key), j = i + key.length;
  for (const o of siblings || []) {
    if (o === q || o.status !== 'accepted') continue;
    const k2 = findLoose(para, o.spoken); if (!k2) continue;
    const a = para.indexOf(k2), b = a + k2.length;
    if (i < b && a < j) return true;
  }
  return false;
}
/** 對一處做完整的自動核對（查網站、判斷、寫回）；search(q) 回傳 { candidates(已轉繁)、sources } */
export async function autoCheckOne(q, { search, paraOf = () => null, siblings = [] } = {}) {
  const res = await search(q);
  if (q.status !== 'todo' || q.auto) return { decision: 'skipped' };   // 查的時候已經有人手動處理了，不蓋掉
  const para = paraOf(q);
  let j = judgeQuote(q, res.candidates, { paraText: para });
  if (j.decision === 'adopt' && para != null && overlapsAdopted(para, q, siblings)) j = { ...j, decision: 'gray', reason: '這段口述和另一處已採用的範圍重疊，維持口述' };
  applyAutoResult(q, j, res.candidates);
  q.siteSources = res.sources || [];
  return j;
}
/**
 * 前台用：依序（不同時打）自動核對還沒核對的書報。失敗的那一處先跳過（記錄 q.bulkError，不寫 auto，下次還會再試）。
 * paraOf(q)＝取得該處所在段落的分段稿。
 */
export async function autoCheckAll(qs, { search, paraOf, onProgress = () => {}, gapMs = 800, signal, sleep = ms => new Promise(r => setTimeout(r, ms)), max = QUOTE_AUTO_MAX } = {}) {
  const todo = (qs || []).filter(needsAutoQuote).slice(0, max);
  const out = { checked: 0, failed: 0 };
  for (let k = 0; k < todo.length; k++) {
    if (signal && signal.aborted) break;
    const q = todo[k];
    onProgress(k, todo.length, q);
    try { await autoCheckOne(q, { search, paraOf, siblings: qs }); out.checked++; }
    catch (e) {
      q.bulkError = (e && e.message) || String(e);
      if (/沒有足夠的文字|沒有可搜尋/.test(q.bulkError)) { q.auto = { decision: 'none', fit: 0, cov: 0, rev: 0, reason: '口述太短，無法搜尋', at: Date.now() }; out.checked++; }
      else out.failed++;
      if (/429|太頻繁|rate/i.test(q.bulkError)) { await sleep(gapMs * 8); }
    }
    if (k < todo.length - 1) await sleep(gapMs);
  }
  onProgress(todo.length, todo.length, null);
  return out;
}
export { searchQuoteSites, rankCandidates, buildSearchRequest };
