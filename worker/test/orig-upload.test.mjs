import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  chooseAudioRoute, newCloud, missingParts, partBytes, runOriginalUpload, cloudStatusText, cloudPercent, cloudReady,
  needsResume, wholeChunks, adoptUploadState, stopAndWait, isUploading, geminiProgressText, ORIG_MAX,
} from '../../js/orig-upload.js';

const MB = 1024 * 1024;
const PART = 8 * MB;
const file = (size, name = '錄音.m4a', type = 'audio/mp4') => ({ size, name, type, slice: (a, b) => ({ from: a, to: b, size: b - a }) });

/** 假的雲端：記下收到的片段，可在指定時機斷線 */
function fakeCloud({ failPartOnce = 0, failCompleteAfterCommit = false, partsBefore = [] } = {}) {
  const st = { parts: new Map(partsBefore.map(n => [n, 1])), started: 0, files: [], put: [], completeCalls: 0, verify: 0, deleted: [] };
  let failed = false;
  const api = async (path, { method = 'GET', body } = {}) => {
    if (path === '/meetings/m1/uploads' && method === 'POST') { st.started++; return { uploadId: 'u' + st.started, partSize: PART }; }
    let m = path.match(/^\/meetings\/m1\/uploads\/(u\d+)$/);
    if (m && method === 'GET') {
      if (st.files.some(f => f.id === m[1])) throw Object.assign(new Error('找不到這次上傳'), { status: 404 });
      return { uploadId: m[1], size: st.size, partSize: PART, parts: [...st.parts.entries()].map(([partNumber, size]) => ({ partNumber, size: st.sizes[partNumber] })) };
    }
    m = path.match(/^\/meetings\/m1\/uploads\/(u\d+)\/complete$/);
    if (m) {
      st.completeCalls++;
      const total = Object.values(st.sizes).reduce((a, b) => a + b, 0);
      const f = { id: m[1], kind: 'audio', name: '錄音.m4a', size: total, sha256: body.sha256 };
      st.files.push(f);
      if (failCompleteAfterCommit && !failed) { failed = true; throw Object.assign(new Error('連線不穩，連不上後端'), { network: true }); }
      return f;
    }
    if (path === '/meetings/m1' && method === 'GET') return { id: 'm1', files: st.files };
    m = path.match(/^\/meetings\/m1\/files\/(u\d+)\/verify$/);
    if (m) { st.verify++; return { ok: true, sha256: 'abc' }; }
    m = path.match(/^\/meetings\/m1\/files\/(u\d+)$/);
    if (m && method === 'DELETE') { st.deleted.push(m[1]); return { ok: true }; }
    throw new Error('未預期的呼叫 ' + method + ' ' + path);
  };
  const putPart = async (path, blob, { onProgress }) => {
    const n = Number(path.split('part=')[1]);
    if (failPartOnce && n === failPartOnce && !st.failedOnce) { st.failedOnce = true; onProgress(blob.size / 2); throw Object.assign(new Error('網路連線中斷'), { network: true }); }
    onProgress(blob.size);
    st.parts.set(n, 1); st.sizes[n] = blob.size; st.put.push(n);
    return { partNumber: n, size: blob.size };
  };
  st.sizes = {};
  for (const n of partsBefore) st.sizes[n] = PART;
  return { st, api, putPart };
}
function proj(size, extra = {}) {
  const f = file(size);
  const p = { id: 'p' + Math.random().toString(36).slice(2), serverId: 'm1', audio: { name: f.name, size, duration: 600, cloud: newCloud(f) }, _f: f, saves: 0 };
  Object.assign(p.audio.cloud, extra);
  return p;
}
const deps = (p, cloud, over = {}) => ({
  api: cloud.api, putPart: cloud.putPart, getFile: async () => p._f, hash: async () => 'abc', ensureMeeting: async () => {},
  save: async () => { p.saves++; }, waitOnline: async () => {}, onDone: async () => {}, ...over,
});

test('選檔：預設直傳原檔；降噪、超過 512MB、不支援格式才在本機處理', () => {
  assert.equal(chooseAudioRoute({ file: file(100 * MB) }).mode, 'original');
  assert.equal(chooseAudioRoute({ file: file(100 * MB), hq: true }).mode, 'local');
  const big = chooseAudioRoute({ file: file(ORIG_MAX + 1) });
  assert.equal(big.mode, 'local'); assert.match(big.reason, /512MB/);
  const wma = chooseAudioRoute({ file: file(10 * MB, '舊錄音.wma') });
  assert.equal(wma.mode, 'local'); assert.match(wma.reason, /格式/);
  assert.equal(chooseAudioRoute({ file: file(0) }).mode, 'none');
  assert.equal(chooseAudioRoute({ file: file(ORIG_MAX) }).mode, 'original');
});

test('missingParts／partBytes：只補沒收到或大小不對的片段', () => {
  const size = 20 * MB; // 8 + 8 + 4
  assert.deepEqual(missingParts(size, PART, []), { total: 3, missing: [1, 2, 3] });
  assert.deepEqual(missingParts(size, PART, [{ partNumber: 1, size: PART }, { partNumber: 2, size: PART }]), { total: 3, missing: [3] });
  assert.deepEqual(missingParts(size, PART, [{ partNumber: 1, size: PART }, { partNumber: 3, size: 4 * MB }]), { total: 3, missing: [2] });
  assert.deepEqual(missingParts(size, PART, [{ partNumber: 1, size: 5 * MB }]).missing, [1, 2, 3]); // 大小不對要重傳
  assert.equal(partBytes(size, PART, 3), 4 * MB);
  assert.equal(partBytes(size, PART, 1), PART);
  assert.deepEqual(missingParts(8 * MB, PART, [{ partNumber: 1, size: PART }]), { total: 1, missing: [] });
});

test('第一次上傳：開始、分片、合併、核對，狀態變成完成', async () => {
  const p = proj(20 * MB); const c = fakeCloud(); const done = [];
  const out = await runOriginalUpload(p, deps(p, c, { onDone: async (_p, r) => done.push(r.id) }));
  assert.deepEqual(c.st.put, [1, 2, 3]);
  assert.equal(p.audio.cloud.state, 'done');
  assert.equal(p.audio.cloud.fileId, out.id);
  assert.equal(c.st.verify, 1);
  assert.deepEqual(done, ['u1']);
  assert.ok(cloudReady(p));
  assert.equal(cloudPercent(p.audio.cloud), 100);
  assert.equal(isUploading(p.id), false);
});

test('中途斷線：等網路恢復後只補傳還沒收到的片段（不從頭來）', async () => {
  const p = proj(20 * MB); const c = fakeCloud({ failPartOnce: 2 }); const waits = []; const states = [];
  // 0.50.0：一次一片、單片不重試時，交給外層等網路（同時傳 4 片＋單片重試另有測試）
  await runOriginalUpload(p, deps(p, c, { concurrency: 1, partRetries: 1, waitOnline: async (_s, tries) => { waits.push(tries); states.push(p.audio.cloud.state); } }));
  assert.deepEqual(c.st.put, [1, 2, 3]); // 第 2 片失敗一次後重送，第 1 片沒有再傳
  assert.equal(c.st.started, 1, '沿用同一個上傳工作');
  assert.deepEqual(waits, [1]);
  assert.deepEqual(states, ['waiting']);
  assert.equal(p.audio.cloud.state, 'done');
});

test('重新整理後接續：記得 uploadId，問後端已收到哪些片段，只傳缺的', async () => {
  const p = proj(20 * MB, { uploadId: 'u1', partSize: PART, state: 'uploading' });
  const c = fakeCloud({ partsBefore: [1, 2] }); c.st.size = 20 * MB; c.st.started = 1;
  await runOriginalUpload(p, deps(p, c));
  assert.deepEqual(c.st.put, [3]);
  assert.equal(c.st.started, 1);
  assert.equal(p.audio.cloud.state, 'done');
});

test('合併成功但回應沒收到：再來時從檔案清單認出已完成，不重傳', async () => {
  const p = proj(20 * MB); const c = fakeCloud({ failCompleteAfterCommit: true });
  await runOriginalUpload(p, deps(p, c));
  assert.deepEqual(c.st.put, [1, 2, 3]);
  assert.equal(c.st.completeCalls, 1);
  assert.equal(c.st.files.length, 1);
  assert.equal(p.audio.cloud.state, 'done');
});

test('上傳到一半被暫停：狀態為 paused，再開始會接續', async () => {
  const p = proj(20 * MB); const c = fakeCloud();
  const ctl = new AbortController();
  let n = 0;
  const putPart = async (path, blob, o) => { await c.putPart(path, blob, o); if (++n === 1) ctl.abort(); };
  await assert.rejects(runOriginalUpload(p, deps(p, c, { putPart, signal: ctl.signal })), e => e.cancelled === true);
  assert.equal(p.audio.cloud.state, 'paused');
  assert.match(cloudStatusText(p.audio.cloud), /已暫停/);
  assert.ok(needsResume(p) === true);
  c.st.size = 20 * MB;
  await runOriginalUpload(p, deps(p, c));
  assert.deepEqual(c.st.put, [1, 2, 3]);
  assert.equal(p.audio.cloud.state, 'done');
});

test('本機原檔不見了或大小變了：停下來並說清楚（不亂傳）', async () => {
  const p = proj(10 * MB); const c = fakeCloud();
  await assert.rejects(runOriginalUpload(p, deps(p, c, { getFile: async () => null })), /原檔已不在這台裝置/);
  assert.equal(p.audio.cloud.state, 'error');
  assert.equal(c.st.started, 0);
  const q = proj(10 * MB);
  await assert.rejects(runOriginalUpload(q, deps(q, c, { getFile: async () => file(9 * MB) })), /大小與上次不同/);
});

test('雲端內容核對不符：刪掉重傳，不當成成功', async () => {
  const p = proj(10 * MB); const c = fakeCloud();
  const bad = { ...c, api: async (path, o) => (/verify$/.test(path) ? { ok: false } : c.api(path, o)) };
  await assert.rejects(runOriginalUpload(p, deps(p, bad)), /核對不符/);
  assert.deepEqual(c.st.deleted, ['u1']);
  assert.equal(p.audio.cloud.fileId, '');
  assert.equal(p.audio.cloud.state, 'error');
});

test('核對服務暫時不可用：大小已核對就照常完成', async () => {
  const p = proj(10 * MB); const c = fakeCloud();
  const flaky = { ...c, api: async (path, o) => { if (/verify$/.test(path)) throw Object.assign(new Error('x'), { status: 503 }); return c.api(path, o); } };
  await runOriginalUpload(p, deps(p, flaky));
  assert.equal(p.audio.cloud.state, 'done');
});

test('權限等非暫時性錯誤：直接停在錯誤，不無限重試', async () => {
  const p = proj(10 * MB); const c = fakeCloud(); let waited = 0;
  const api = async () => { throw Object.assign(new Error('不能上傳到這場聚會'), { status: 403 }); };
  await assert.rejects(runOriginalUpload(p, deps(p, { ...c, api }, { waitOnline: async () => { waited++; } })), /不能上傳/);
  assert.equal(waited, 0);
  assert.equal(p.audio.cloud.state, 'error');
});

test('連續多次完全連不上：停在可繼續的狀態', async () => {
  const p = proj(10 * MB); const c = fakeCloud(); let waited = 0;
  const api = async () => { throw Object.assign(new Error('連線不穩，連不上後端'), { network: true }); };
  await assert.rejects(runOriginalUpload(p, deps(p, { ...c, api }, { waitOnline: async () => { waited++; } })));
  assert.equal(waited, 6);
  assert.equal(p.audio.cloud.state, 'error');
  assert.ok(needsResume(p), '網路類錯誤，回到前景或上線時可再自動接續');
});

test('同一場聚會同時只會有一個上傳在跑', async () => {
  const p = proj(10 * MB); const c = fakeCloud(); let gate; const hold = new Promise(r => { gate = r; });
  const putPart = async (...a) => { await hold; return c.putPart(...a); };
  const d = deps(p, c, { putPart });
  const a = runOriginalUpload(p, d); const b = runOriginalUpload(p, d);
  assert.equal(a, b);
  assert.equal(isUploading(p.id), true);
  gate(); await a;
  assert.equal(c.st.started, 1);
  const p2 = proj(10 * MB, { uploadId: 'x' });
  void p2;
  await stopAndWait(p.id); // 沒在跑時直接返回
});

test('尚未建立雲端聚會時（離線選的檔）：先建立聚會再上傳', async () => {
  const p = proj(10 * MB); p.serverId = '';
  const c = fakeCloud(); let made = 0;
  await runOriginalUpload(p, deps(p, c, { ensureMeeting: async pj => { made++; pj.serverId = 'm1'; } }));
  assert.equal(made, 1);
  assert.equal(p.audio.cloud.state, 'done');
});

test('狀態文字、區段切法、同步另一份專案物件', () => {
  const c = newCloud(file(100)); c.sent = 25;
  assert.match(cloudStatusText(c), /25%/);
  c.state = 'waiting'; assert.match(cloudStatusText(c), /恢復後自動續傳/);
  assert.deepEqual(wholeChunks(1300, 600).map(x => [x.start, Math.round(x.dur)]), [[0, 600], [600, 600], [1200, 100]]);
  assert.match(geminiProgressText({ status: 'running', sent: 50, size: 100 }), /50%/);
  assert.equal(needsResume({ audio: { cloud: { state: 'done' } } }), false);
  assert.equal(needsResume({ audio: { cloud: { state: 'uploading' } } }), true);
  assert.equal(needsResume({ audio: { cloud: { state: 'error', error: '不能上傳到這場聚會' } } }), false);
  const dst = { audio: { cloud: newCloud(file(100)) } }; const src = { audio: { cloud: { ...newCloud(file(100)), state: 'done', fileId: 'f' }, serverFileId: 'f' } };
  assert.equal(adoptUploadState(dst, src), true);
  assert.equal(dst.audio.cloud.state, 'done'); assert.equal(dst.audio.serverFileId, 'f');
  assert.notEqual(dst.audio.cloud, src.audio.cloud);
});
