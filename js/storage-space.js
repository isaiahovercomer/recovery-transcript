// 這台裝置的瀏覽器儲存空間：辨識寫入失敗，並顯示約略已用容量。

export const STORAGE_SHORT = '這台裝置儲存空間不夠，請先匯出並刪除舊聚會。';

export function isStorageQuotaError(e) {
  if (!e) return false;
  if (e.storageQuota) return true;
  const name = e.name || '';
  const code = e.code;
  if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED') return true;
  if (code === 22 || code === 1014) return true;
  const m = String(e.message || '');
  return /QuotaExceeded|quota exceeded|the quota has been exceeded|NS_ERROR_DOM_QUOTA_REACHED|儲存空間不夠/i.test(m);
}

export function storageError(e) {
  return Object.assign(new Error(STORAGE_SHORT), { storageQuota: true, cause: e });
}

export function formatStorageBytes(n) {
  const x = Number(n);
  if (!Number.isFinite(x) || x < 0) return '';
  if (x < 1024) return Math.round(x) + ' B';
  if (x < 1048576) return (x / 1024).toFixed(x < 10 * 1024 ? 1 : 0) + ' KB';
  if (x < 1073741824) return (x / 1048576).toFixed(x < 10 * 1048576 ? 1 : 0) + ' MB';
  return (x / 1073741824).toFixed(2) + ' GB';
}

/** 依 navigator.storage.estimate() 的結果組成一句說明 */
export function storageUsageText(estimate) {
  if (!estimate || estimate.usage == null || !Number.isFinite(Number(estimate.usage))) return '';
  const used = formatStorageBytes(estimate.usage);
  const quota = estimate.quota != null && Number.isFinite(Number(estimate.quota)) && estimate.quota > 0
    ? formatStorageBytes(estimate.quota) : '';
  const pct = quota && estimate.quota > 0 ? Math.round((estimate.usage / estimate.quota) * 100) : null;
  const base = quota
    ? `這台裝置已用約 ${used}／${quota}${pct != null ? `（${pct}%）` : ''}。`
    : `這台裝置已用約 ${used}。`;
  return base + '空間不夠時，請先匯出並刪除舊聚會。';
}

export async function estimateStorage(est = (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.estimate)
  ? () => navigator.storage.estimate() : null) {
  if (!est) return null;
  try { return await est(); } catch { return null; }
}
