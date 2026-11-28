/** 遠端版本和本機不同、且使用者還沒暫時關閉這次提示時，才顯示更新列。 */
export function shouldShowUpdateBanner(localVer, remoteVer, hiddenFor) {
  const loc = String(localVer || '').replace(/^v/, '');
  const rem = String(remoteVer || '').replace(/^v/, '');
  if (!rem || rem === loc) return false;
  if (hiddenFor && String(hiddenFor).replace(/^v/, '') === rem) return false;
  return true;
}

const clean = v => String(v || '').replace(/^v/, '').trim();
/**
 * 這台裝置跑的程式版本和網站最新版不同：回傳要換到的版本（要自動清掉舊快取並重新載入），否則回傳空字串。
 * 同一個目標版本一次瀏覽只試一次（triedFor），避免網站暫時不一致時一直重新整理。
 */
export function shouldHealShell({ local, page, remote, triedFor } = {}) {
  const target = clean(remote) || clean(page);
  if (!target || target === clean(local)) return '';
  if (triedFor && clean(triedFor) === target) return '';
  return target;
}
