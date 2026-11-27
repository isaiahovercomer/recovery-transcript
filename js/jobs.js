// 背景 AI 工作（後端 /jobs）：先交辦，後端在背景辨識；前台斷線、關掉頁面都不影響，回來再查狀態拿結果
import { API, session } from './auth.js';

async function call(path, { method = 'GET', body } = {}) {
  const t = session.get();
  if (!t) throw Object.assign(new Error('請先登入（右上角「登入」）。'), { status: 401 });
  let r;
  try {
    r = await fetch(API + path, { method, headers: { Authorization: 'Bearer ' + t, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  } catch (e) { throw Object.assign(new Error('連線不穩，連不上後端'), { network: true }); }
  const d = await r.json().catch(() => ({}));
  // 後端錯誤是 { error: { message, code } }，不能直接當字串（會變成 [object Object]）
  const msg = d.error && typeof d.error === 'object' ? d.error.message : d.error;
  if (!r.ok) {
    const err = Object.assign(new Error(msg || ('HTTP ' + r.status)), { status: r.status });
    if (r.status === 429 || r.status === 408 || r.status === 524 || r.status >= 500) err.transient = true;
    throw err;
  }
  return d;
}
export const submitJob = b => call('/jobs', { method: 'POST', body: b });
export const getJob = id => call('/jobs/' + id);
export const retryJob = id => call(`/jobs/${id}/retry`, { method: 'POST' });
export const deleteJob = id => call('/jobs/' + id, { method: 'DELETE' }).catch(() => {});

/** 狀態的中文說明 */
export function jobText(j) {
  const sec = s => { s = Math.max(0, Math.round(s)); return s >= 60 ? `${Math.floor(s / 60)} 分 ${String(s % 60).padStart(2, '0')} 秒` : `${s} 秒`; };
  const since = t => (j.now - t) / 1000;
  switch (j.status) {
    case 'queued': return j.error ? `暫時失敗，後端稍後自動重試（第 ${j.attempts} 次失敗：${j.error}）` : `已交給後端，排隊中（${sec(since(j.createdAt))}）`;
    case 'running': return `後端辨識中…已 ${sec(since(j.startedAt))}${j.attempts > 1 ? `（第 ${j.attempts} 次嘗試）` : ''}${j.kind === 'ocr' ? '；一頁約 10～30 秒' : ''}`;
    case 'stalled': return `辨識超過 16 分鐘沒有結果，可能卡住了，請按「重新辨識」`;
    case 'done': return '辨識完成';
    case 'error': return '辨識失敗：' + (j.error || '原因不明');
    default: return j.status;
  }
}

/** 後端自動處理流程（逐字稿一條龍）：start → 回傳 { id }；get → 各段進度與結果；stop → 停止或刪除 */
export const pipelineApi = {
  start: b => call('/pipelines', { method: 'POST', body: b }),
  get: id => call('/pipelines/' + id),
  stop: id => call('/pipelines/' + id, { method: 'DELETE' }),
};
