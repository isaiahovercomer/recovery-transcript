/** 遠端版本和本機不同、且使用者還沒暫時關閉這次提示時，才顯示更新列。 */
export function shouldShowUpdateBanner(localVer, remoteVer, hiddenFor) {
  const loc = String(localVer || '').replace(/^v/, '');
  const rem = String(remoteVer || '').replace(/^v/, '');
  if (!rem || rem === loc) return false;
  if (hiddenFor && String(hiddenFor).replace(/^v/, '') === rem) return false;
  return true;
}
