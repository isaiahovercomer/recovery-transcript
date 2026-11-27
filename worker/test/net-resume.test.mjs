import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  isTransientNetError, nextBackoff, waitingMessage, resumedMessage,
  createResumeCtl, cancelledError, waitForNetwork, withNetResume,
  resumeChunkLoop, createXfer, xferMarkDone, xferSetWaiting, xferClear,
  xferIsActive, xferHint,
} from '../../js/net-resume.js';

test('isTransientNetError：離線、Failed to fetch、逾時、5xx／429 要續傳；權限與額度不要', () => {
  assert.equal(isTransientNetError(null, { online: false }), true);
  assert.equal(isTransientNetError(Object.assign(new Error('Failed to fetch'), { name: 'TypeError' })), true);
  assert.equal(isTransientNetError(Object.assign(new Error('連線不穩，連不上後端'), { network: true })), true);
  assert.equal(isTransientNetError(Object.assign(new Error('逾時'), { timeout: true, status: 524 })), true);
  assert.equal(isTransientNetError(Object.assign(new Error('HTTP 503'), { status: 503 })), true);
  assert.equal(isTransientNetError(Object.assign(new Error('HTTP 429'), { status: 429 })), true);
  assert.equal(isTransientNetError(Object.assign(new Error('請先登入'), { status: 401 })), false);
  assert.equal(isTransientNetError(Object.assign(new Error('額度不足'), { quota: true, status: 429 })), false);
  assert.equal(isTransientNetError(cancelledError()), false);
  assert.equal(isTransientNetError(Object.assign(new Error('金鑰無效'), { status: 403 })), false);
});

test('nextBackoff 指數增長並設上限', () => {
  assert.equal(nextBackoff(0), 2000);
  assert.equal(nextBackoff(2000), 3200);
  assert.equal(nextBackoff(50000, { max: 60000 }), 60000);
});

test('等待與恢復文案含已完成段數', () => {
  assert.equal(waitingMessage({ online: false, done: 2, total: 5 }), '網路已中斷，等待恢復後自動續傳（已完成 2/5 段）…');
  assert.equal(waitingMessage({ online: true, done: 2, total: 5, waitMs: 5000 }), '連線不穩，5 秒後自動續傳（已完成 2/5 段）…');
  assert.equal(resumedMessage({ action: '上傳', current: 3, total: 5 }), '網路已恢復，繼續上傳第 3/5 段…');
});

function env() {
  let online = false;
  const listeners = new Set();
  const pending = [];
  const delay = (ms, signal) => new Promise((res, rej) => {
    const rec = { res, rej };
    const onAbort = () => { rec.dead = true; rej(signal && signal.reason ? signal.reason : cancelledError()); };
    if (signal) {
      if (signal.aborted) { onAbort(); return; }
      signal.addEventListener('abort', onAbort, { once: true });
    }
    pending.push(rec);
  });
  delay.flush = () => { for (const r of pending.splice(0)) if (!r.dead) r.res(); };
  return {
    isOnline: () => online,
    setOnline(v) { online = v; if (v) [...listeners].forEach(cb => cb()); },
    onOnline: cb => { listeners.add(cb); return () => listeners.delete(cb); },
    delay, pending,
  };
}

test('中途斷線後自動等待恢復並續傳，不重做已完成分段', async () => {
  const e = env();
  e.setOnline(false);
  const ran = [];
  const done = new Set([0]); // 第 1 段先前已完成
  let failOnce = true;
  const waits = [], resumes = [];
  const ctl = createResumeCtl();
  const loop = resumeChunkLoop({
    items: [0, 1, 2],
    isDone: i => done.has(i),
    runOne: async i => {
      ran.push(i);
      if (i === 1 && failOnce) {
        failOnce = false;
        throw Object.assign(new Error('Failed to fetch'), { network: true });
      }
      done.add(i);
    },
    ctl, isOnline: e.isOnline, onOnline: e.onOnline, delay: e.delay, settle: 0, startBackoff: 10, offlineCap: 10,
    onWait: msg => waits.push(msg),
    onResume: msg => resumes.push(msg),
  });
  // 讓第 2 段失敗並進入等待
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(ran, [1]);
  assert.equal(done.has(1), false);
  assert.ok(waits.some(m => m.includes('已完成 1/3 段')));
  e.setOnline(true);
  e.delay.flush();
  await loop;
  assert.deepEqual(ran, [1, 1, 2]); // 0 略過；1 失敗後再跑一次；2 只跑一次
  assert.deepEqual([...done].sort(), [0, 1, 2]);
  assert.ok(resumes.some(m => m.includes('網路已恢復')));
});

test('連續暫時失敗後仍續傳成功；已完成的不重傳', async () => {
  const e = env();
  e.setOnline(true);
  const ran = [];
  const done = new Set();
  let fails = 3;
  const loop = resumeChunkLoop({
    items: ['a', 'b'],
    isDone: x => done.has(x),
    runOne: async x => {
      ran.push(x);
      if (x === 'a' && fails > 0) { fails--; throw Object.assign(new Error('HTTP 503'), { status: 503 }); }
      done.add(x);
    },
    isOnline: e.isOnline, onOnline: e.onOnline, delay: e.delay, settle: 0, startBackoff: 10,
  });
  const pump = (async () => {
    for (let i = 0; i < 20 && done.size < 2; i++) { await Promise.resolve(); e.delay.flush(); }
  })();
  await loop;
  await pump;
  assert.equal(ran.filter(x => x === 'a').length, 4); // 3 次失敗 + 1 次成功
  assert.equal(ran.filter(x => x === 'b').length, 1);
});

test('等待時取消會停，不丟已完成分段', async () => {
  const e = env();
  e.setOnline(false);
  const done = new Set();
  const ctl = createResumeCtl();
  const loop = resumeChunkLoop({
    items: [1, 2],
    isDone: i => done.has(i),
    runOne: async i => {
      if (!done.has(1) && i === 1) { done.add(1); throw Object.assign(new Error('Failed to fetch'), { network: true }); }
      done.add(i);
    },
    ctl, isOnline: e.isOnline, onOnline: e.onOnline, delay: e.delay, settle: 0,
  });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(done.has(1), true);
  assert.equal(done.has(2), false);
  ctl.cancel();
  await assert.rejects(loop, err => err.cancelled && /取消/.test(err.message));
  assert.equal(done.has(1), true);
  assert.equal(done.has(2), false);
});

test('立即重試會結束等待並再跑未完成段', async () => {
  const e = env();
  e.setOnline(true);
  const ran = [];
  const done = new Set();
  let fail = true;
  const ctl = createResumeCtl();
  const loop = resumeChunkLoop({
    items: [1],
    isDone: i => done.has(i),
    runOne: async i => {
      ran.push(i);
      if (fail) { fail = false; throw Object.assign(new Error('連線不穩，連不上後端'), { network: true }); }
      done.add(i);
    },
    ctl, isOnline: e.isOnline, onOnline: e.onOnline, delay: e.delay, settle: 0, startBackoff: 60_000,
  });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(done.size, 0);
  ctl.retryNow();
  await loop;
  assert.deepEqual(ran, [1, 1]);
  assert.equal(done.has(1), true);
});

test('進度持久化：中斷後可讀回已完成段數與提示', () => {
  const p = {};
  p.xfer = createXfer({ kind: 'upload', total: 4 });
  xferMarkDone(p.xfer, 0);
  xferMarkDone(p.xfer, 1);
  xferSetWaiting(p.xfer, '網路已中斷，等待恢復後自動續傳（已完成 2/4 段）…', 2);
  assert.equal(xferIsActive(p.xfer), true);
  const hint = xferHint(p.xfer);
  assert.match(hint, /已完成 2\/4 段/);
  assert.match(hint, /繼續續傳/);
  // 模擬重新整理：把物件 JSON 再讀回來
  const restored = JSON.parse(JSON.stringify(p));
  assert.equal(xferIsActive(restored.xfer), true);
  assert.deepEqual(restored.xfer.done, [0, 1]);
  xferClear(restored);
  assert.equal(xferIsActive(restored.xfer), false);
});

test('401 不會進入自動續傳', async () => {
  await assert.rejects(
    withNetResume(async () => { throw Object.assign(new Error('請先登入'), { status: 401 }); }, { startBackoff: 10 }),
    err => err.status === 401,
  );
});
