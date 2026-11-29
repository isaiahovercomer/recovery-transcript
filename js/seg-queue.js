// 小段上傳佇列（邊錄邊傳）：每一小段先存進這台裝置（IndexedDB），再照順序傳到後端；
// 會場沒有網路、切到別的 App、關掉頁面都沒關係——小段留在裝置上，一有網路（或下次打開網站）就自動從沒傳的那一段接著傳。
// 後端確認收到、內容核對相符之後，才把裝置上的那一小段刪掉。
// 本檔只放邏輯（可單元測試）；儲存、網路、時鐘都由呼叫端注入（js/live-seg.js）。
//
// 一場聚會（pid）同時只有一個工作階段（session）：
//   { v, pid, sid, source: 'rec'|'file', state: 'open'|'closing'|'done'|'failed'|'aborted',
//     pipelineId, segs: [{ i, start, dur, overlap, size, mime, st: 'local'|'sent'|'missing' }],
//     duration, error, waiting, tries, createdAt, updatedAt }
export const SEGQ_PREFIX = 'segq:';
export const SEGB_PREFIX = 'segb:';
export const SEG_MIN_AUTO_SEC = 10;   // 和整檔流程一樣：不到 10 秒的錄音（多半是誤按）不自動辨識
const BACKOFF = [2000, 4000, 8000, 15000, 30000, 60000];
const OFFLINE_POLL = 30000;
const MAX_FATAL_TRIES = 4;

export const sessionKey = pid => SEGQ_PREFIX + pid;
export const blobKey = (pid, sid, i) => `${SEGB_PREFIX}${pid}:${sid}:${i}`;
export const newSid = () => 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
const copy = s => (s ? JSON.parse(JSON.stringify(s)) : null);
const pending = s => (s ? s.segs.filter(x => x.st === 'local') : []);

/** 這個錯誤等一下再試就可能好（斷網、逾時、後端忙）；其他的再試也沒用 */
export function isRetryable(e) {
  if (!e) return false;
  if (e.fatal) return false;
  if (e.network || e.transient || e.name === 'AbortError' || e.name === 'TypeError') return true;
  const s = Number(e.status) || 0;
  if (!s) return /網路|連線|逾時|network|timeout|failed to fetch|load failed/i.test(String(e.message || ''));
  if (s === 401 || s === 408 || s === 425 || s === 429 || s >= 500) return true;   // 401：登入過期，重新登入後接著傳（小段留著）
  if (s === 409 && e.code === 'retry') return true;
  if (s === 422 && e.code === 'sha_mismatch') return true;
  return false;
}

/** 畫面上的一行狀態 */
export function segQueueText(s, { online = true } = {}) {
  if (!s) return '';
  const total = s.segs.length, left = pending(s).length, sent = total - left;
  const mb = n => (n / 1048576).toFixed(1) + 'MB';
  const leftBytes = pending(s).reduce((n, x) => n + (x.size || 0), 0);
  if (s.state === 'aborted') return '';
  if (s.state === 'failed') return `邊錄邊傳這次沒有成功（${String(s.error || '原因不明').slice(0, 80)}）；錄音不受影響，會照原本的方式整個檔上傳後再辨識。`;
  if (s.state === 'done') return `${total} 小段都已傳到雲端並交給後端辨識。`;
  if (!total) return s.source === 'file' ? '正在這台裝置上把錄音切成小段…' : '邊錄邊傳：每 5 分鐘一小段，錄好就自動上傳、開始辨識。';
  if (!left) return s.state === 'closing' ? `${total} 小段都傳完了，正在通知後端收尾…` : `邊錄邊傳：已傳 ${sent} 段，後端辨識中。`;
  if (!online) return `沒有網路：${left} 小段（${mb(leftBytes)}）先存在這台裝置，恢復連線後自動補傳。已傳 ${sent}／${total} 段。`;
  if (s.waiting) return `連線不穩：已傳 ${sent}／${total} 段，剩下 ${left} 段（${mb(leftBytes)}）存在這台裝置，會自動再試。`;
  return `正在上傳小段：已傳 ${sent}／${total} 段。`;
}

/**
 * @param {object} d
 * @param {{get, put, remove, keys}} d.store   IndexedDB 的 blobs 表（值可以是 Blob，也可以是一般物件）
 * @param {object} d.net  { start(s) → { id, n }, put(s, seg, blob, sha) → { n }, missing(s, seg), finish(s), have(s) → { have: [] }, drop(s) }
 * @param {(blob) => Promise<string>} [d.sha256]
 * @param {() => boolean} [d.isOnline]
 * @param {(fn, ms) => any} [d.setTimer]
 * @param {(pid, session, ev) => void} [d.onChange]  ev：'open'|'seg'|'sent'|'pipeline'|'closing'|'done'|'failed'|'aborted'|'wait'
 */
export function createSegQueue(d) {
  const { store, net } = d;
  const isOnline = d.isOnline || (() => true);
  const setTimer = d.setTimer || ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = d.clearTimer || (t => clearTimeout(t));
  const onChange = d.onChange || (() => {});
  const now = d.now || (() => Date.now());
  const sessions = new Map();   // pid → session（記憶體裏的那一份才是準的，每次改動都寫回 store）
  const mem = new Map();        // 還沒寫進 store（或寫不進去）的小段先留在記憶體
  const until = new Map();      // pid → 最早什麼時候再試（等待期間有新的小段進來，不會提早衝出去再撞一次）
  let loaded = null, running = null, again = false, timer = null;

  const emit = (s, ev) => { try { onChange(s.pid, copy(s), ev); } catch { /* 畫面的事 */ } };
  const save = async s => { s.updatedAt = now(); try { await store.put(sessionKey(s.pid), copy(s)); } catch { /* 空間不足：記憶體裏還有，這次開著頁面仍會傳完 */ } };

  /** 把上次留下來的工作階段讀回來（重新整理、隔天再打開） */
  function load() {
    if (loaded) return loaded;
    loaded = (async () => {
      let keys = [];
      try { keys = (await store.keys()) || []; } catch { keys = []; }
      for (const k of keys) {
        if (typeof k !== 'string' || !k.startsWith(SEGQ_PREFIX)) continue;
        try { const s = await store.get(k); if (s && s.pid && Array.isArray(s.segs) && !sessions.has(s.pid)) sessions.set(s.pid, s); } catch { /* 壞掉的略過 */ }
      }
    })();
    return loaded;
  }

  async function dropBlobs(s) {
    for (const x of s.segs) { const k = blobKey(s.pid, s.sid, x.i); mem.delete(k); try { await store.remove(k); } catch { /* 已不在 */ } }
  }
  async function forget(s) {
    await dropBlobs(s);
    sessions.delete(s.pid);
    try { await store.remove(sessionKey(s.pid)); } catch { /* 已不在 */ }
  }

  function schedule(ms) {
    if (timer) clearTimer(timer);
    timer = setTimer(() => { timer = null; pump(); }, ms);
  }

  /** 傳一個工作階段，直到傳完、要等一下、或確定沒辦法。回傳要不要再排一次（毫秒；0＝不用） */
  async function drive(s) {
    if (s.state === 'aborted') {
      if (s.pipelineId && !s.dropped) {
        if (!isOnline()) return OFFLINE_POLL;
        try { await net.drop(copy(s)); } catch (e) { if (isRetryable(e) && (s.tries = (s.tries || 0) + 1) < 6) { await save(s); return BACKOFF[Math.min(s.tries, BACKOFF.length - 1)]; } }
      }
      await forget(s);
      return 0;
    }
    if (s.state === 'done' || s.state === 'failed') return 0;
    if (!s.segs.length && s.state === 'open') return 0;
    if (!isOnline()) { if (!s.waiting) { s.waiting = true; await save(s); emit(s, 'wait'); } return OFFLINE_POLL; }
    try {
      if (!s.pipelineId) {
        const r = await net.start(copy(s));
        s.pipelineId = r.id;
        await save(s); emit(s, 'pipeline');
        if (r.n > 0) await reconcile(s, r.n);   // 後端其實已經有這條（上次建立成功但沒收到回應）
      }
      for (;;) {
        const x = s.segs.find(y => y.st === 'local');
        if (!x) break;
        if (s.state === 'aborted') return 0;
        const k = blobKey(s.pid, s.sid, x.i);
        let blob = mem.get(k) || null;
        if (!blob) { try { blob = await store.get(k); } catch { blob = null; } }
        try {
          if (!blob || !blob.size) { await net.missing(copy(s), { ...x }); x.st = 'missing'; }
          else {
            let sha = ''; try { sha = d.sha256 ? await d.sha256(blob) : ''; } catch { sha = ''; }
            await net.put(copy(s), { ...x }, blob, sha);
            x.st = 'sent';
          }
        } catch (e) {
          if (e && e.status === 409 && e.code === 'out_of_order') { await reconcile(s, Number(e.data && e.data.expect != null ? e.data.expect : e.expect) || 0); continue; }
          throw e;
        }
        mem.delete(k); try { await store.remove(k); } catch { /* 已不在 */ }
        s.waiting = false; s.error = ''; s.tries = 0;
        await save(s); emit(s, 'sent');
      }
      if (s.state === 'closing') {
        await net.finish(copy(s));
        s.state = 'done'; s.waiting = false; s.error = '';
        await save(s); emit(s, 'done');
      }
      return 0;
    } catch (e) {
      s.tries = (s.tries || 0) + 1;
      s.error = String((e && e.message) || e).slice(0, 200);
      if (isRetryable(e) && !(e && e.code === 'sha_mismatch' && s.tries >= MAX_FATAL_TRIES)) {
        s.waiting = true;
        await save(s); emit(s, 'wait');
        return BACKOFF[Math.min(s.tries - 1, BACKOFF.length - 1)];
      }
      // 再試也沒用（後端沒開放、流程不見了、格式不收…）：這次不用邊錄邊傳，交回整檔流程；裝置上的小段不再需要
      s.state = 'failed'; s.waiting = false;
      await dropBlobs(s);
      await save(s); emit(s, 'failed');
      return 0;
    }
  }

  /** 後端說它有 n 段：n 之前的都當作已傳；n 之後我們以為傳過的，其實沒到，改回待傳（裝置上沒有了就報缺段） */
  async function reconcile(s, n) {
    for (const x of s.segs) {
      if (x.i < n && x.st === 'local') { x.st = 'sent'; const k = blobKey(s.pid, s.sid, x.i); mem.delete(k); try { await store.remove(k); } catch { /* 已不在 */ } }
      if (x.i >= n && x.st !== 'local') x.st = 'local';
    }
    await save(s);
  }

  async function pump() {
    if (running) { again = true; return running; }
    running = (async () => {
      await load();
      let next = 0;
      do {
        again = false; next = 0;
        for (const s of [...sessions.values()]) {
          let w = (until.get(s.pid) || 0) - now();
          if (!(w > 0) || s.state === 'aborted') {   // 作廢的不必等（只是清東西）
            try { w = await drive(s); } catch { w = BACKOFF[2]; }
            if (w > 0) until.set(s.pid, now() + w); else until.delete(s.pid);
          }
          if (w > 0 && (!next || w < next)) next = w;
        }
      } while (again);
      if (next) schedule(next);
    })().finally(() => { running = null; });
    return running;
  }

  return {
    load, pump,
    /** 立刻再試（網路恢復、回到畫面、使用者按「現在重試」）：把等待時間歸零 */
    async kick() { await load(); until.clear(); for (const s of sessions.values()) if (s.waiting) s.tries = 0; return pump(); },
    get: pid => copy(sessions.get(pid)),
    all: () => [...sessions.values()].map(copy),
    /** 開一個新的工作階段（同一場聚會舊的那個會先作廢） */
    async open(pid, { sid = newSid(), source = 'rec' } = {}) {
      await load();
      const old = sessions.get(pid);
      if (old) {
        // 還在傳的舊流程：後端那條盡量刪掉（不等它）；已經做完的不動（結果可能還沒取回）
        if (old.pipelineId && (old.state === 'open' || old.state === 'closing')) { try { Promise.resolve(net.drop(copy(old))).catch(() => {}); } catch { /* 略過 */ } }
        old.state = 'aborted';
        await forget(old);
      }
      const s = { v: 1, pid, sid, source, state: 'open', pipelineId: '', segs: [], duration: 0, error: '', waiting: false, tries: 0, createdAt: now(), updatedAt: now() };
      sessions.set(pid, s);
      await save(s); emit(s, 'open');
      return copy(s);
    },
    /** 加一小段：先存進裝置，再排隊上傳。存不進去（空間不足）就先留在記憶體，這次開著頁面仍會傳。 */
    async add(pid, seg) {
      const s = sessions.get(pid);
      if (!s || s.state !== 'open') return false;
      if (s.segs.some(x => x.i === seg.i)) return true;
      const k = blobKey(pid, s.sid, seg.i);
      mem.set(k, seg.blob);
      let kept = true;
      try { await store.put(k, seg.blob); mem.delete(k); } catch { kept = false; }
      if (sessions.get(pid) !== s || s.state !== 'open') { mem.delete(k); try { await store.remove(k); } catch { /* 已不在 */ } return false; }
      s.segs.push({ i: seg.i, start: seg.start, dur: seg.dur, overlap: seg.overlap || 0, size: seg.blob.size, mime: seg.mime || seg.blob.type || '', st: 'local', ...(kept ? {} : { memOnly: true }) });
      s.segs.sort((a, b) => a.i - b.i);
      await save(s); emit(s, 'seg');
      pump();
      return true;
    },
    /** 錄音結束（或檔案切完）：全部傳完之後通知後端收尾。太短（多半是誤按）而且還沒傳過任何東西，就整個作廢。 */
    async close(pid, { duration = 0, minSec = SEG_MIN_AUTO_SEC } = {}) {
      const s = sessions.get(pid);
      if (!s || s.state !== 'open') return copy(s);
      s.duration = duration;
      if (!s.segs.length || (duration > 0 && duration < minSec && !s.pipelineId)) { s.state = 'aborted'; until.delete(pid); await dropBlobs(s); await save(s); emit(s, 'aborted'); pump(); return copy(s); }
      s.state = 'closing';
      await save(s); emit(s, 'closing');
      if (!s.waiting) until.delete(pid);
      pump();
      return copy(s);
    },
    /** 作廢（捨棄錄音、輪替失敗、改走整檔流程）：裝置上的小段刪掉，後端那條也盡量刪掉 */
    async abort(pid, why = '') {
      await load();
      const s = sessions.get(pid);
      if (!s || s.state === 'aborted') return;
      s.state = 'aborted'; s.error = why;
      until.delete(pid);
      await dropBlobs(s);
      await save(s); emit(s, 'aborted');
      pump();
    },
    /** 完成或失敗之後，把紀錄收掉（聚會刪除、結果已取回） */
    async clear(pid) { await load(); const s = sessions.get(pid); if (s) await forget(s); },
  };
}
