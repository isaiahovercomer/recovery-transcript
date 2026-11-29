// 錄音輪替：同一個麥克風串流上，兩個 MediaRecorder 交替錄——每 5 分鐘換一手，換手時兩個同時錄 2 秒（重疊）。
// 每一手錄出來的本身就是一個完整、可單獨播放的小檔（約 2.4MB），不必再切，錄好就能傳、傳到就能辨識。
// 這個模組只管「什麼時候開下一手、什麼時候收上一手」，不碰畫面、不碰儲存；錄音機與時鐘由呼叫端給（可單元測試）。
//
// 保命原則（錄音不能重來）：
//   1. 下一手「確實錄到聲音資料」之前，絕不收上一手。下一手開不起來或沒有資料，上一手就繼續錄。
//   2. 連續開不起來（預設 3 次）就放棄輪替並通知呼叫端（onFail）：這次改回原本的整檔流程，主錄音完全不受影響。
//   3. 這裏出任何錯都只影響「邊錄邊傳」，不會動到主錄音（recorder.js 那一個每 5 秒存檔的錄音機）。
export const ROT_SEC = 300;        // 每段 5 分鐘
export const ROT_OVERLAP = 2;      // 換手時重疊 2 秒（接縫不漏字；重複的字由後端的 dedupeHead 去掉）
export const ROT_GRACE = 12;       // 下一手開了這麼久還沒有資料，就當它沒開成
export const ROT_TRIES = 3;
export const ROT_TIMESLICE = 1000; // 每秒吐一次資料：用來確認「真的有在錄」，也當作背景時的時鐘（計時器在背景會被瀏覽器放慢）

const r3 = x => Math.round(x * 1000) / 1000;

/**
 * @param {object} o
 * @param {() => number} o.clock          已錄的秒數（和主錄音同一條時間軸；暫停時不前進）
 * @param {(stream, attempt) => any} o.makeRecorder  回傳瀏覽器的 MediaRecorder（attempt 從 1 起；第 2 次起呼叫端可以改用複製的音軌）
 * @param {(seg) => void} o.onSegment     每錄好一小段：{ i, blob, mime, start, dur, overlap }（start／dur 不含往前多帶的 overlap 秒）
 * @param {(why: string) => void} [o.onFail]  放棄輪替（之後不會再有 onSegment）
 */
export function createRotator({ clock, makeRecorder, onSegment, onFail = () => {}, segSec = ROT_SEC, overlap = ROT_OVERLAP, grace = ROT_GRACE, tries = ROT_TRIES, timeslice = ROT_TIMESLICE, makeBlob = (parts, type) => new Blob(parts, { type }) }) {
  let stream = null, cur = null, nxt = null;
  let emitted = 0, prevEnd = -1, fails = 0, paused = false, dead = false, stopping = null;
  const state = () => ({ segments: emitted, active: !!cur, overlapping: !!nxt, dead, fails });

  function fail(why) {
    if (dead) return;
    dead = true;
    for (const h of [nxt, cur]) if (h) { h.discard = true; try { if (h.rec.state !== 'inactive') h.rec.stop(); } catch { /* 已停 */ } }
    cur = nxt = null;
    try { onFail(why); } catch { /* 呼叫端的事 */ }
  }

  /** 開一手。開不起來回傳 null（不丟例外）。 */
  function spawn(attempt) {
    let rec;
    try { rec = makeRecorder(stream, attempt); } catch { return null; }
    if (!rec) return null;
    const h = { rec, t0: clock(), parts: [], bytes: 0, got: false, end: -1, discard: false, done: null, boundary: 0 };
    h.done = new Promise(res => { h.finish = res; });
    rec.ondataavailable = e => {
      const b = e && e.data;
      if (b && b.size) { h.parts.push(b); h.bytes += b.size; h.got = true; }
      tick();
    };
    rec.onerror = () => { h.broken = true; };
    rec.onstop = () => { emit(h); h.finish(); };
    try { rec.start(timeslice); } catch { return null; }
    if (paused) { try { rec.pause(); } catch { /* 有些瀏覽器剛開始不能暫停 */ } }
    return h;
  }

  function emit(h) {
    if (h.emitted) return; h.emitted = true;
    if (h === cur) cur = null;
    if (h === nxt) nxt = null;
    if (h.discard || dead) return;
    const end = h.end >= 0 ? h.end : clock();
    if (!h.bytes || !(end - h.t0 > 0.2)) {
      // 這一手什麼都沒錄到：整段時間就少一塊，後端的逐字稿會缺，所以這次不用邊錄邊傳
      if (end - h.t0 > 3) fail('有一小段沒有錄到資料');
      return;
    }
    const ov = prevEnd > h.t0 ? Math.min(prevEnd - h.t0, end - h.t0 - 0.2) : 0;
    prevEnd = end;
    const mime = (h.rec.mimeType || (h.parts[0] && h.parts[0].type) || '').split(';')[0];
    const seg = { i: emitted++, blob: makeBlob(h.parts, mime), mime, start: r3(h.t0 + ov), dur: r3(end - h.t0 - ov), overlap: r3(ov) };
    h.parts = [];
    try { onSegment(seg); } catch (e) { fail('小段存檔失敗：' + (e && e.message || e)); }
  }

  function stopHand(h, at) {
    if (!h) return;
    h.end = at;
    try { if (h.rec.state !== 'inactive') h.rec.stop(); else { emit(h); h.finish(); } }
    catch { emit(h); h.finish(); }
  }

  /** 看現在該不該開下一手／收上一手。由計時器、主錄音與各手的資料事件呼叫，多叫幾次沒關係。 */
  function tick() {
    if (dead || paused || stopping || !cur) return;
    const t = clock();
    if (!nxt && t >= cur.boundary - overlap) {
      const h = spawn(fails + 1);
      if (!h) { if (++fails >= tries) fail('開不了第二個錄音機'); else cur.boundary = Math.max(cur.boundary, t + overlap + 1); return; }   // 開不成：上一手照錄，過一會兒再試
      h.boundary = cur.boundary + segSec;
      nxt = h;
      return;
    }
    if (!nxt) return;
    if (nxt.got && !nxt.broken) {
      if (t >= cur.boundary && t >= nxt.t0 + Math.min(overlap, 1)) {   // 下一手確實有資料了，才收上一手
        const old = cur;
        cur = nxt; nxt = null; fails = 0;
        stopHand(old, t);
      }
      return;
    }
    if (nxt.broken || t >= nxt.t0 + grace) {   // 下一手沒有資料：丟掉它，上一手繼續錄，等一下再開一次
      const bad = nxt; nxt = null;
      bad.discard = true;
      try { if (bad.rec.state !== 'inactive') bad.rec.stop(); } catch { /* 已停 */ }
      if (++fails >= tries) fail('第二個錄音機沒有錄到資料');
      else cur.boundary = Math.max(cur.boundary, t + overlap + 1);
    }
  }

  return {
    state, tick,
    /** 接上麥克風串流（開始錄、或被系統中斷後接續）。回傳 false 表示這次不用邊錄邊傳。 */
    attach(s) {
      if (dead) return false;
      stream = s; stopping = null;
      const h = spawn(1);
      if (!h) { fail('這個瀏覽器不能同時開第二個錄音機'); return false; }
      h.boundary = h.t0 + segSec;
      cur = h; nxt = null;
      return true;
    },
    /** 麥克風被系統收走：把目前這一手收成一小段（下一手若正在重疊，內容已包含在這一手裏，丟掉） */
    detach() {
      if (dead) return;
      const t = clock();
      if (nxt) { const n = nxt; nxt = null; n.discard = true; try { if (n.rec.state !== 'inactive') n.rec.stop(); } catch { /* 已停 */ } }
      if (cur) stopHand(cur, t);
      stream = null;
    },
    pause() { paused = true; for (const h of [cur, nxt]) if (h) { try { if (h.rec.state === 'recording') h.rec.pause(); } catch { /* 略過 */ } } },
    resume() { paused = false; for (const h of [cur, nxt]) if (h) { try { if (h.rec.state === 'paused') h.rec.resume(); } catch { /* 略過 */ } } },
    /** 結束：收最後一小段。回傳的 Promise 在最後一段交出去之後完成（最多等 waitMs）。 */
    stop(waitMs = 5000) {
      if (stopping) return stopping;
      if (dead || !cur) return (stopping = Promise.resolve(state()));
      const t = clock();
      const last = cur;
      if (nxt) { const n = nxt; nxt = null; n.discard = true; try { if (n.rec.state !== 'inactive') n.rec.stop(); } catch { /* 已停 */ } }
      stopping = Promise.race([last.done, new Promise(res => setTimeout(res, waitMs))]).then(() => { if (!last.emitted) emit(last); return state(); });
      stopHand(last, t);
      return stopping;
    },
    /** 放棄（捨棄錄音時）：不再交出任何小段 */
    cancel() { if (!dead) { dead = true; for (const h of [nxt, cur]) if (h) { h.discard = true; try { if (h.rec.state !== 'inactive') h.rec.stop(); } catch { /* 已停 */ } } cur = nxt = null; } },
  };
}
