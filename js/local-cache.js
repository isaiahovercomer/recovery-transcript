// 清理本機模型快取與中斷錄音／降噪暫存；不刪已存聚會與稿件。

export const MODEL_CACHE = 'models-dfn3-v1';

/** 降噪斷點（dfn:）與尚未組成聚會的錄音片段（rec:）才是可清的暫存。 */
export function isTempBlobKey(key) {
  const k = String(key || '');
  return k.startsWith('dfn:') || k.startsWith('rec:');
}

export function cachesToClear(names, { modelCache = MODEL_CACHE } = {}) {
  return (names || []).filter(n => n === modelCache || String(n).startsWith('models-'));
}

/**
 * 清掉模型 Cache Storage、dfn/rec 暫存 blob，以及未完成錄音中繼資料。
 * 正在錄音時略過 rec: 與未完成錄音，以免打斷進行中的錄音。
 * 依賴以參數注入，方便單元測試。
 */
export async function clearLocalCaches({
  cachesApi = null,
  cacheNames = null,
  listBlobKeys = async () => [],
  removeBlob = async () => {},
  clearDfnCheckpoints = async () => {},
  discardUnfinished = async () => {},
  recordingActive = () => false,
  modelCache = MODEL_CACHE,
} = {}) {
  const result = { caches: 0, blobs: 0, unfinished: false, skippedRecording: false };
  const active = !!recordingActive();
  if (active) result.skippedRecording = true;

  if (cachesApi && typeof cachesApi.keys === 'function') {
    const names = cacheNames || await cachesApi.keys();
    for (const n of cachesToClear(names, { modelCache })) {
      await cachesApi.delete(n);
      result.caches++;
    }
  }

  const keys = await listBlobKeys();
  for (const k of keys || []) {
    if (!isTempBlobKey(k)) continue;
    if (active && String(k).startsWith('rec:')) continue;
    await removeBlob(k);
    result.blobs++;
  }

  await clearDfnCheckpoints();
  if (!active) {
    await discardUnfinished();
    result.unfinished = true;
  }
  return result;
}
