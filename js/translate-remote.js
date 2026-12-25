// 第 3 步翻譯交給後端（Worker）做：前台只負責「交辦」「定時取回已翻好的段落」「顯示進度」。
// 這裏是不依賴瀏覽器的純函式（交辦內容、取回哪些段落、進度文字），方便測試。

export const REMOTE_POLL_MS = 3000;

/**
 * 交辦內容：只送還沒翻好的單位（已翻好的不重送、不重翻）。
 * meetingId（0.30.30）＝這場聚會在後端的代號：有帶，後端翻完就把譯文直接寫進這場聚會，換瀏覽器或裝置也看得到。
 */
export function buildRemoteRequest({ name, type, localId, dir, units, haveIdx, models, outline = '', meta = null, wording = true, meetingId = '' }) {
  const have = haveIdx instanceof Set ? haveIdx : new Set(haveIdx || []);
  const pending = [];
  units.forEach((text, i) => { if (!have.has(i) && String(text || '').trim()) pending.push({ i, text: String(text).trim() }); });
  return {
    label: name || '翻譯', name: name || '', type: type === 'meeting' ? 'meeting' : 'message', localId: localId || '', ...(meetingId ? { meetingId: String(meetingId) } : {}),
    cfg: { models: { light: String(models.light || models.analyze), analyze: String(models.analyze || models.light) }, wording: false, glossary: [] },
    translate: { dir, units: pending, outline: String(outline || '').slice(0, 20000), ...(wording === false ? { wording: false } : {}), ...(meta ? { meta } : {}) },   // wording：關掉「職事用字」才帶；後端收尾時用
  };
}
/** 取回新完成的段落：後端 stage=done 且還沒寫進本機的（不重複、不漏）。fin＝後端已經收尾好的譯文（1.18.0 起；沒有就要前台自己收尾） */
export function newRemoteDone(view, haveIdx) {
  const have = haveIdx instanceof Set ? haveIdx : new Set(haveIdx || []);
  const out = [];
  for (const c of (view && view.chunks) || []) {
    if (c.stage === 'done' && c.data && typeof c.data.out === 'string' && c.data.out.trim() && !have.has(c.i)) out.push({ i: c.i, out: c.data.out, ...(typeof c.data.fin === 'string' && c.data.fin.trim() ? { fin: c.data.fin } : {}) });
  }
  return out;
}
/** 後端這份流程的狀態摘要 */
export function remoteState(view) {
  const chunks = (view && view.chunks) || [];
  const bad = chunks.filter(c => c.stage === 'error');
  const active = chunks.find(c => c.stage === 'trans' && ((c.data && c.data.note) || c.retryAt)) || null;
  return {
    status: (view && view.status) || 'running',
    done: chunks.filter(c => c.stage === 'done').length,
    total: chunks.length,
    bad: bad.map(c => ({ i: c.i, error: c.error || '' })),
    note: active && active.data && active.data.note || '',
    waitSec: active && active.retryAt && view.now ? Math.max(0, Math.ceil((active.retryAt - view.now) / 1000)) : 0,
    finished: !!view && view.status !== 'running',
  };
}
/** 進度列文字（n：整篇共幾段；doneLocal：本機已有幾段） */
export function remoteStatusText(view, n, doneLocal) {
  const st = remoteState(view);
  const base = `後端正在翻譯：已完成 ${doneLocal}/${n} 段`;
  const extra = st.note ? `（${st.note}）` : '';
  return `${base}${extra}。可以離開網頁，回來會自動取回。`;
}
/** 結束時的說明 */
export function remoteFinalText(view, n, doneLocal) {
  const st = remoteState(view);
  if (view && view.status === 'done' && doneLocal >= n) return '翻譯完成（經文已換成另一語言的恢復本；書報引文請另行核對）';
  if (view && view.status === 'stopped') return `已暫停。已暫存 ${doneLocal}/${n} 段，可從第 ${Math.min(doneLocal + 1, n)} 段繼續。`;
  const why = (view && view.error) || (st.bad[0] && st.bad[0].error) || '原因不明';
  return `${String(why).slice(0, 200)} 已暫存 ${doneLocal}/${n} 段，按「接著翻完」會從沒翻的段落接著做，不會重翻已完成的。`;
}

/**
 * 前台重開（或換裝置、本機沒有紀錄）時，從後端列出的流程挑一條可以接上的：
 * 方向、原稿指紋都對得上、還在跑（或剛結束、有翻好的段落還沒取回）。回傳該流程或 null。
 * localSig：目前逐字稿的指紋（textSig）；dir：目前選的方向。
 */
export function pickRemoteToAdopt(list, { localSig, dir, haveDone = 0, total = 0, pasted = false }) {
  // 0.48.7：這台的譯文已經是「整份一段」（貼上的，或修改後存成整份）＝不是分段流程的那一份，絕不能再把後端的各段接進來。
  // 以前只比「已有幾段 < 後端幾段」，整份一段會被看成「只取回 1 段」，結果第 2 段以後又被寫進來一次（譯文後半重複）。
  if (pasted && haveDone > 0) return null;
  for (const pl of list || []) {
    if (haveDone > 0 && total && pl && pl.meta && pl.meta.total && total !== pl.meta.total) continue;   // 這台已有譯文、但切法（段數）不同：不是同一份
    if (!pl || !pl.meta || pl.dir !== dir || pl.meta.sourceHash !== localSig) continue;
    if (pl.status === 'stopped') continue;
    if (pl.status === 'running') return pl;
    if ((pl.done || 0) > 0 && haveDone < (pl.meta.total || total)) return pl;   // 已結束但前台還沒把譯文取完
  }
  return null;
}
