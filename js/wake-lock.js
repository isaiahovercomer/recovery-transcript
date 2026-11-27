// 螢幕 Wake Lock：錄音時盡量不要讓手機自動鎖屏。不支援或被拒絕時靜默略過。
export function getWakeLockApi(nav = (typeof navigator !== 'undefined' ? navigator : undefined)) {
  return nav && nav.wakeLock && typeof nav.wakeLock.request === 'function' ? nav.wakeLock : null;
}

export function createWakeLock(getApi = getWakeLockApi) {
  let current = null;
  async function request() {
    const api = typeof getApi === 'function' ? getApi() : getApi;
    if (!api || typeof api.request !== 'function') return null;
    try {
      current = await api.request('screen');
      return current;
    } catch {
      current = null;
      return null;
    }
  }
  async function release() {
    const lock = current;
    current = null;
    if (!lock) return;
    try { await lock.release(); } catch {}
  }
  /** 頁面隱藏時瀏覽器會自動釋放；回到前景且仍應持有時再申請一次。暫停錄音時 shouldHold 為 false。 */
  async function onVisibilityChange(visibilityState, shouldHold) {
    const hidden = visibilityState === 'hidden';
    if (hidden) { await release(); return; }
    if (shouldHold) await request();
  }
  return {
    request, release, onVisibilityChange,
    isHeld: () => !!current,
    current: () => current,
  };
}
