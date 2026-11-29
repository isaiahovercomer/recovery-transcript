// 小段上傳佇列：先存裝置、照順序傳；斷網先存著、恢復後自動補傳；重新整理後接著傳；對帳、缺段、作廢、不能再試的錯誤
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSegQueue, segQueueText, isRetryable, blobKey, sessionKey } from '../../js/seg-queue.js';

const blob = (n, tag = '') => ({ size: n, type: 'audio/webm', tag });
const seg = (i, n = 2400) => ({ i, start: i * 300, dur: 300, overlap: i ? 2 : 0, mime: 'audio/webm', blob: blob(n, 'b' + i) });
const E = (msg, o) => Object.assign(new Error(msg), o);
function rig({ online = true } = {}) {
  const data = new Map(); const log = []; const timers = []; const events = [];
  const st = { online, failPut: null, failStart: null, failFinish: null, serverN: 0, fullStore: false };
  const store = {
    get: async k => data.get(k), remove: async k => { data.delete(k); }, keys: async () => [...data.keys()],
    put: async (k, v) => { if (st.fullStore && k.startsWith('segb:')) throw new Error('QuotaExceededError'); data.set(k, v); },
  };
  const net = {
    start: async s => { log.push('start'); if (st.failStart) throw st.failStart; return { id: 'p1', n: st.serverN }; },
    put: async (s, x, b, sha) => { if (!st.online) throw E('斷了', { network: true }); if (st.failPut) { const e = st.failPut(x); if (e) throw e; } log.push(`put${x.i}:${b.tag}:${sha}`); st.serverN = Math.max(st.serverN, x.i + 1); return { n: st.serverN }; },
    missing: async (s, x) => { log.push('missing' + x.i); st.serverN = Math.max(st.serverN, x.i + 1); },
    finish: async s => { if (st.failFinish) throw st.failFinish; log.push(`finish:${s.segs.length}:${s.duration}`); },
    drop: async s => { log.push('drop:' + s.pipelineId); },
  };
  const mk = () => createSegQueue({ store, net, sha256: async b => 'h' + b.size, isOnline: () => st.online, setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimer: () => {}, onChange: (pid, s, ev) => events.push(ev) });
  return { q: mk(), mk, data, log, timers, events, st, store };
}
const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); await new Promise(r => setImmediate(r)); };

test('正常：存進裝置 → 建立流程 → 照順序傳 → 傳完刪掉裝置上的 → 結束', async () => {
  const g = rig();
  await g.q.open('P', { sid: 'sid-1' });
  assert.equal(await g.q.add('P', seg(0)), true);
  await g.q.pump(); await settle();
  assert.deepEqual(g.log, ['start', 'put0:b0:h2400']);
  assert.equal(g.data.has(blobKey('P', 'sid-1', 0)), false, '後端收到後才刪掉裝置上的小段');
  await g.q.add('P', seg(1)); await g.q.add('P', seg(2));
  await g.q.close('P', { duration: 900 });
  await g.q.pump(); await settle();
  assert.deepEqual(g.log.slice(2), ['put1:b1:h2400', 'put2:b2:h2400', 'finish:3:900']);
  const s = g.q.get('P');
  assert.equal(s.state, 'done'); assert.equal(s.pipelineId, 'p1'); assert.deepEqual(s.segs.map(x => x.st), ['sent', 'sent', 'sent']);
  assert.match(segQueueText(s), /3 小段都已傳到雲端/);
  assert.ok(g.events.includes('pipeline') && g.events.includes('done'));
  assert.equal([...g.data.keys()].filter(k => k.startsWith('segb:')).length, 0);
});

test('會場沒有網路：小段都先存在裝置上；恢復後自動補傳，一段不少', async () => {
  const g = rig({ online: false });
  await g.q.open('P', { sid: 'sid-1' });
  for (let i = 0; i < 4; i++) await g.q.add('P', seg(i));
  await g.q.close('P', { duration: 1200 });
  await g.q.pump(); await settle();
  assert.deepEqual(g.log, [], '沒有網路時不送');
  assert.equal([...g.data.keys()].filter(k => k.startsWith('segb:')).length, 4);
  assert.match(segQueueText(g.q.get('P'), { online: false }), /沒有網路：4 小段.*先存在這台裝置，恢復連線後自動補傳/);
  assert.ok(g.timers.length > 0, '排了稍後再看一次');
  g.st.online = true;
  await g.q.kick(); await settle();
  assert.deepEqual(g.log, ['start', 'put0:b0:h2400', 'put1:b1:h2400', 'put2:b2:h2400', 'put3:b3:h2400', 'finish:4:1200']);
  assert.equal(g.q.get('P').state, 'done');
});

test('傳到一半斷線：停在那一段，等一下自動再試；重新整理（新的佇列物件）也接著傳', async () => {
  const g = rig();
  await g.q.open('P', { sid: 'sid-1' });
  await g.q.add('P', seg(0)); await g.q.pump(); await settle();
  g.st.online = true; g.st.failPut = x => (x.i === 1 ? E('網路連線中斷', { network: true }) : null);
  await g.q.add('P', seg(1)); await g.q.add('P', seg(2));
  await g.q.pump(); await settle();
  assert.equal(g.q.get('P').tries, 1, '等待期間有新的小段進來，不會馬上再撞一次');
  let s = g.q.get('P');
  assert.deepEqual(s.segs.map(x => x.st), ['sent', 'local', 'local']); assert.equal(s.waiting, true);
  assert.match(segQueueText(s), /連線不穩：已傳 1／3 段/);
  assert.equal(g.timers[g.timers.length - 1].ms, 2000, '第一次等 2 秒');
  // 重新整理：記憶體清空，從裝置讀回來
  const q2 = g.mk();
  g.st.failPut = null;
  await q2.pump(); await settle();
  s = q2.get('P');
  assert.deepEqual(s.segs.map(x => x.st), ['sent', 'sent', 'sent']); assert.equal(s.state, 'open', '還沒按結束就不收尾');
  assert.deepEqual(g.log.filter(x => x.startsWith('put')), ['put0:b0:h2400', 'put1:b1:h2400', 'put2:b2:h2400']);
  assert.equal(g.log.filter(x => x === 'start').length, 1, '已經有流程就不再建立');
});

test('對帳：後端說「請先傳第 2 段」→ 前面的當作已傳；以為傳過但後端沒有、裝置上也沒了 → 報缺段', async () => {
  const g = rig();
  await g.q.open('P', { sid: 'sid-1' });
  let first = true;
  g.st.failPut = x => { if (x.i === 0 && first) { first = false; return E('請先傳第 2 段', { status: 409, code: 'out_of_order', data: { expect: 1 } }); } return null; };
  for (let i = 0; i < 3; i++) await g.q.add('P', seg(i));
  await g.q.pump(); await settle();
  assert.deepEqual(g.log, ['start', 'put1:b1:h2400', 'put2:b2:h2400'], '第 1 段後端已經有了，不再傳');
  // 裝置上的小段不見了
  const h = rig({ online: false });
  await h.q.open('P', { sid: 'sid-9' });
  await h.q.add('P', seg(0)); await h.q.add('P', seg(1)); await settle();
  h.data.delete(blobKey('P', 'sid-9', 0));
  h.st.online = true;
  const q2 = h.mk(); await q2.pump(); await settle();
  assert.deepEqual(h.log, ['start', 'missing0', 'put1:b1:h2400']);
  assert.deepEqual(q2.get('P').segs.map(x => x.st), ['missing', 'sent']);
});

test('不能再試的錯誤（後端沒開放、流程不見了）：標成失敗、清掉裝置上的小段，不再重試', async () => {
  const g = rig();
  g.st.failStart = E('「邊錄邊傳」目前沒有開放', { status: 403, code: 'live_off' });
  await g.q.open('P', { sid: 'sid-1' });
  await g.q.add('P', seg(0)); await g.q.pump(); await settle();
  const s = g.q.get('P');
  assert.equal(s.state, 'failed'); assert.match(segQueueText(s), /沒有成功.*錄音不受影響.*整個檔上傳/);
  assert.equal([...g.data.keys()].filter(k => k.startsWith('segb:')).length, 0);
  assert.equal(await g.q.add('P', seg(1)), false, '失敗後不再收小段');
  assert.ok(g.events.includes('failed'));
  await g.q.clear('P'); assert.equal(g.q.get('P'), null); assert.equal(g.data.has(sessionKey('P')), false);
  assert.equal(isRetryable(E('x', { status: 503 })), true); assert.equal(isRetryable(E('x', { status: 404 })), false);
  assert.equal(isRetryable(E('x', { status: 409, code: 'closed' })), false); assert.equal(isRetryable(E('Failed to fetch')), true);
});

test('太短的錄音（誤按）整個作廢；捨棄錄音會把後端那條也刪掉；裝置空間不足時先留在記憶體照樣傳', async () => {
  const g = rig();
  await g.q.open('P', { sid: 'sid-1' });
  g.st.online = false;
  await g.q.add('P', seg(0, 50));
  g.st.online = true;
  await g.q.close('P', { duration: 4 });
  await settle();
  assert.equal(g.q.get('P'), null); assert.deepEqual(g.log, [], '不到 10 秒、還沒傳過：不建立流程');
  assert.equal(g.data.size, 0);
  // 捨棄
  await g.q.open('Q', { sid: 'sid-2' });
  await g.q.add('Q', seg(0)); await g.q.pump(); await settle();
  await g.q.add('Q', seg(1));
  await g.q.abort('Q', '捨棄錄音'); await settle();
  assert.ok(g.log.includes('drop:p1')); assert.equal(g.q.get('Q'), null); assert.equal(g.data.size, 0);
  // 空間不足
  const h = rig(); h.st.fullStore = true;
  await h.q.open('P', { sid: 'sid-3' });
  assert.equal(await h.q.add('P', seg(0)), true);
  await h.q.pump(); await settle();
  assert.deepEqual(h.log, ['start', 'put0:b0:h2400']);
});

test('同一場再開新的工作階段：舊的作廢（還在傳的把後端那條刪掉）', async () => {
  const g = rig();
  await g.q.open('P', { sid: 'sid-1' });
  await g.q.add('P', seg(0)); await g.q.pump(); await settle();
  await g.q.open('P', { sid: 'sid-2' }); await settle();
  assert.ok(g.log.includes('drop:p1'));
  const s = g.q.get('P'); assert.equal(s.sid, 'sid-2'); assert.equal(s.segs.length, 0); assert.equal(s.pipelineId, '');
});
