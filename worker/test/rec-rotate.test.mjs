// 錄音輪替：每 5 分鐘換一手、重疊 2 秒；下一手沒有資料之前不收上一手；開不成就放棄（主錄音不受影響）
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRotator, ROT_SEC, ROT_OVERLAP } from '../../js/rec-rotate.js';

/** 假的時鐘＋假的 MediaRecorder：advance(sec) 每 0.5 秒走一步，錄音中的每一手每秒吐一塊資料 */
function rig({ dataFrom = () => true, failSpawn = () => false } = {}) {
  let t = 0; const recs = []; const segs = []; const fails = [];
  class Rec {
    constructor(stream, attempt) { this.n = recs.length; this.attempt = attempt; this.stream = stream; this.state = 'inactive'; this.mimeType = 'audio/webm;codecs=opus'; this.since = 0; recs.push(this); }
    start() { this.state = 'recording'; this.since = t; this.startedAt = t; }
    pause() { this.state = 'paused'; }
    resume() { this.state = 'recording'; }
    stop() { if (this.state === 'inactive') return; this.state = 'inactive'; this.stoppedAt = t; if (dataFrom(this)) this.ondataavailable({ data: { size: 10, n: this.n, tail: true } }); queueMicrotask(() => this.onstop && this.onstop()); }
    beat() { if (this.state === 'recording' && t - this.since >= 1 && dataFrom(this)) { this.since = t; this.ondataavailable({ data: { size: 1000, n: this.n } }); } }
  }
  const rot = createRotator({
    clock: () => t, onSegment: s => segs.push(s), onFail: w => fails.push(w),
    makeRecorder: (stream, attempt) => { if (failSpawn(recs.length, attempt)) throw new Error('no'); return new Rec(stream, attempt); },
    makeBlob: (parts, type) => ({ size: parts.reduce((n, p) => n + p.size, 0), type, parts: parts.length }),
  });
  const advance = async (sec, { paused = false } = {}) => {
    for (let k = 0; k < sec * 2; k++) { if (!paused) t = Math.round((t + 0.5) * 10) / 10; for (const r of [...recs]) r.beat(); rot.tick(); await Promise.resolve(); await Promise.resolve(); }
  };
  return { rot, recs, segs, fails, advance, now: () => t, set: v => { t = v; } };
}
const near = (a, b, tol = 1.6) => assert.ok(Math.abs(a - b) <= tol, `${a} 應該接近 ${b}`);

test('12 分鐘：三段，每段 5 分鐘，第 2 段起帶 2 秒重疊，時間軸首尾相接', async () => {
  const g = rig();
  assert.equal(g.rot.attach('S'), true);
  await g.advance(298.5);
  assert.equal(g.recs.length, 2, '第 298 秒開第二手');
  assert.equal(g.recs[0].state, 'recording', '重疊期間兩手都在錄');
  await g.advance(3);
  assert.equal(g.recs[0].state, 'inactive'); near(g.recs[0].stoppedAt, 300, 1);
  assert.equal(g.segs.length, 1);
  await g.advance(720 - g.now());
  await g.rot.stop();
  assert.equal(g.segs.length, 3);
  assert.deepEqual(g.segs.map(s => s.i), [0, 1, 2]);
  assert.equal(g.segs[0].start, 0); assert.equal(g.segs[0].overlap, 0); near(g.segs[0].dur, 300, 1);
  near(g.segs[1].overlap, ROT_OVERLAP, 1); near(g.segs[1].dur, ROT_SEC, 1.5);
  for (let i = 1; i < 3; i++) assert.equal(g.segs[i].start, Math.round((g.segs[i - 1].start + g.segs[i - 1].dur) * 1000) / 1000, '下一段從上一段結束的地方算起');
  near(g.segs[2].start + g.segs[2].dur, 720, 0.6);
  assert.ok(g.segs.every(s => s.mime === 'audio/webm' && s.blob.size > 0));
  assert.deepEqual(g.fails, []);
  assert.equal(g.recs.filter(r => r.state !== 'inactive').length, 0, '結束後沒有還開著的錄音機');
});

test('下一手一直沒有資料：上一手繼續錄，重開三次都不行就放棄，不再交出小段', async () => {
  const g = rig({ dataFrom: r => r.n === 0 });
  g.rot.attach('S');
  await g.advance(330);
  assert.equal(g.recs[0].state, 'recording', '下一手沒有資料之前，絕不收上一手');
  assert.equal(g.segs.length, 0);
  await g.advance(60);
  assert.equal(g.fails.length, 1); assert.match(g.fails[0], /沒有錄到資料/);
  assert.deepEqual(g.recs.slice(1).map(r => r.attempt), [1, 2, 3], '每次重開都告訴呼叫端是第幾次（可以改用複製的音軌）');
  assert.equal(g.recs.filter(r => r.state !== 'inactive').length, 0, '放棄後把自己的錄音機都收掉');
  await g.rot.stop();
  assert.equal(g.segs.length, 0);
  assert.equal(g.rot.attach('S2'), false, '放棄之後不會再開');
});

test('第二手第一次開不成、第二次成功：照常輪替', async () => {
  const g = rig({ failSpawn: (n, attempt) => n === 1 && attempt === 1 });
  g.rot.attach('S');
  await g.advance(320);
  assert.equal(g.segs.length, 1); assert.deepEqual(g.fails, []);
  assert.ok(g.segs[0].dur > 300 && g.segs[0].dur < 312, '第一段多錄了幾秒，沒有漏：' + g.segs[0].dur);
  await g.advance(40); await g.rot.stop();
  assert.equal(g.segs.length, 2); assert.equal(g.segs[1].start, g.segs[0].dur);
});

test('一開始就開不了第二個錄音機：attach 回 false，通知一次', () => {
  const g = rig({ failSpawn: () => true });
  assert.equal(g.rot.attach('S'), false);
  assert.equal(g.fails.length, 1);
});

test('暫停時不輪替；被系統中斷（detach）收成一段，接續（attach）從同一個時間點再開', async () => {
  const g = rig();
  g.rot.attach('S');
  await g.advance(100);
  g.rot.pause();
  assert.equal(g.recs[0].state, 'paused');
  await g.advance(400, { paused: true });
  assert.equal(g.recs.length, 1, '暫停時時鐘不走，不會開下一手');
  g.rot.resume();
  await g.advance(50);
  g.rot.detach(); await g.advance(0.5, { paused: true });
  assert.equal(g.segs.length, 1); assert.equal(g.segs[0].dur, 150);
  assert.equal(g.rot.attach('S2'), true);
  await g.advance(30); await g.rot.stop();
  assert.equal(g.segs.length, 2);
  assert.equal(g.segs[1].start, 150); assert.equal(g.segs[1].overlap, 0); assert.equal(g.segs[1].dur, 30);
  assert.equal(g.recs[1].stream, 'S2');
});

test('重疊期間按結束：只交出上一手（下一手的內容已經在裏面）；取消後不交出任何東西', async () => {
  const g = rig();
  g.rot.attach('S');
  await g.advance(299);
  assert.equal(g.recs.length, 2);
  await g.rot.stop();
  assert.equal(g.segs.length, 1); assert.equal(g.segs[0].dur, 299);
  const h = rig(); h.rot.attach('S'); await h.advance(20); h.rot.cancel(); await h.advance(1);
  assert.equal(h.segs.length, 0); assert.equal(h.recs[0].state, 'inactive');
});
