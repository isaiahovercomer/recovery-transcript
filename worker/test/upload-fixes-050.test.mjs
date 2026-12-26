// 0.50.0／1.41.0：使用者回報的三個問題（上傳浮動條與取消、第 2 步誤擋、翻譯無聲關掉）與同時上傳多片
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runOriginalUpload, newCloud, needsResume, cloudStatusText, partBackoff, PART_CONCURRENCY } from '../../js/orig-upload.js';
import { createUploadSessions } from '../../js/upload-session.js';
import { canEnterTranscript, stepUnlocked, resumeStep } from '../../js/steps.js';
import { resolveSave } from '../../js/save-merge.js';
import { dropUnsupportedSampling } from '../src/pipeline.js';
import { readFileSync } from 'node:fs';

const MB = 1024 * 1024, PART = 8 * MB;
const file = size => ({ size, name: 'a.mp3', type: 'audio/mpeg', slice: (a, b) => ({ size: b - a }) });
function proj(size) { const f = file(size); return { id: 'p' + Math.random().toString(36).slice(2), serverId: 'm1', audio: { name: 'a.mp3', size, duration: 600, cloud: newCloud(f) }, _f: f }; }
function cloud({ delay = 5, fail = new Map() } = {}) {
  const st = { put: [], sizes: {}, inflight: 0, maxInflight: 0, aborted: 0, deleted: 0 };
  const api = async (path, { method = 'GET' } = {}) => {
    if (path === '/meetings/m1/uploads' && method === 'POST') return { uploadId: 'u1', partSize: PART };
    if (/\/complete$/.test(path)) return { id: 'u1', kind: 'audio', size: Object.values(st.sizes).reduce((a, b) => a + b, 0), sha256: 'abc' };
    if (/\/verify$/.test(path)) return { ok: true };
    if (/\/uploads\/u1$/.test(path) && method === 'DELETE') { st.deleted++; return { ok: true }; }
    throw new Error('未預期 ' + method + ' ' + path);
  };
  const putPart = (path, blob, { onProgress, signal }) => new Promise((res, rej) => {
    const n = Number(path.split('part=')[1]);
    st.inflight++; st.maxInflight = Math.max(st.maxInflight, st.inflight);
    const t = setTimeout(() => {
      st.inflight--;
      const left = fail.get(n) || 0;
      if (left > 0) { fail.set(n, left - 1); return rej(Object.assign(new Error('網路連線中斷'), { network: true })); }
      onProgress(blob.size); st.put.push(n); st.sizes[n] = blob.size; res({ partNumber: n });
    }, delay);
    signal && signal.addEventListener('abort', () => { clearTimeout(t); st.inflight--; st.aborted++; rej(Object.assign(new Error('已暫停上傳'), { cancelled: true, name: 'AbortError' })); }, { once: true });
  });
  return { st, api, putPart };
}
const deps = (p, c, over = {}) => ({ api: c.api, putPart: c.putPart, getFile: async () => p._f, hash: async () => 'abc', ensureMeeting: async () => {}, save: async () => {}, waitOnline: async () => {}, onDone: async () => {}, backoff: () => 1, ...over });

test('同時上傳：預設 4 片並行、每一片都送到、只送一次，進度到 100%', async () => {
  assert.equal(PART_CONCURRENCY, 4);
  const p = proj(80 * MB); const c = cloud();
  await runOriginalUpload(p, deps(p, c));
  assert.equal(c.st.maxInflight, 4);
  assert.deepEqual([...c.st.put].sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal(p.audio.cloud.state, 'done');
  assert.equal(p.audio.cloud.sent, 80 * MB);
});

test('單一片段暫時失敗：在原地指數退避重試，不必整批停下等網路', async () => {
  const p = proj(32 * MB); const c = cloud({ fail: new Map([[2, 2]]) }); let waited = 0;
  await runOriginalUpload(p, deps(p, c, { waitOnline: async () => { waited++; } }));
  assert.equal(waited, 0);
  assert.deepEqual([...c.st.put].sort(), [1, 2, 3, 4]);
  assert.equal(p.audio.cloud.state, 'done');
});

test('退避時間：每次加倍、最多 8 秒，帶抖動', () => {
  assert.equal(partBackoff(0, () => 0.5), 600);
  assert.equal(partBackoff(1, () => 0.5), 1200);
  assert.equal(partBackoff(10, () => 0.5), 8000);
  assert.ok(partBackoff(0, () => 0) < partBackoff(0, () => 1));
});

test('取消上傳：所有進行中的片段請求都被中止，狀態是暫停、不再自動接續', async () => {
  const p = proj(64 * MB); const c = cloud({ delay: 200 }); const ac = new AbortController();
  const run = runOriginalUpload(p, deps(p, c, { signal: ac.signal }));
  await new Promise(r => setTimeout(r, 30));
  ac.abort();
  await assert.rejects(run, e => e.cancelled === true);
  assert.equal(c.st.aborted, 4, '4 個並行的請求都被中止');
  assert.equal(c.st.inflight, 0);
  // 使用者按「取消上傳」後，app 把狀態記成 cancelled：不會因為回到畫面或恢復網路又自動傳
  p.audio.cloud.state = 'cancelled';
  assert.equal(needsResume(p), false);
  assert.match(cloudStatusText(p.audio.cloud), /已取消上傳/);
});

test('上傳工作：同一場聚會不能重複開始（防重複點選）；取消會跑完所有清理並中止 signal', async () => {
  const u = createUploadSessions();
  const s = u.begin('p1', { name: 'a.mp3', size: 10 });
  assert.ok(s); assert.equal(s.phase, 'preparing');
  assert.equal(u.begin('p1'), null, '第二次點選不會開第二個上傳');
  assert.ok(u.begin('p2'), '別場聚會不受影響');
  const order = [];
  s.onCancel(() => order.push('xhr')).onCancel(async () => { order.push('multipart'); throw new Error('後端暫時連不上'); });
  const r = await u.cancel('p1');
  assert.equal(r.ok, true); assert.equal(r.errors.length, 1, '清理失敗不會讓取消卡住');
  assert.deepEqual(order, ['multipart', 'xhr']);
  assert.equal(s.signal.aborted, true); assert.equal(s.cancelled, true);
  assert.equal(u.active('p1'), false);
  assert.ok(u.begin('p1'), '取消後可以重新選檔');
});

test('上傳工作：結束後才能再開始；舊的那一個結束不會清掉新開的', () => {
  const u = createUploadSessions();
  const a = u.begin('p'); a.end();
  const b = u.begin('p'); a.end();
  assert.equal(u.get('p'), b);
});

test('Bug B：原檔上傳中、小段邊傳、後端處理中、已有逐字稿，都可以進第 2 步', () => {
  const base = { id: 'x', type: 'message' };
  assert.equal(canEnterTranscript(base), false);
  assert.equal(stepUnlocked(base, 'transcript'), false);
  assert.equal(canEnterTranscript(base, { picking: true }), true, '正在選檔／存檔（p.audio 還沒寫好）');
  assert.equal(canEnterTranscript(base, { uploading: true }), true);
  assert.equal(canEnterTranscript(base, { liveBusy: true }), true);
  assert.equal(canEnterTranscript({ ...base, audio: { cloud: { state: 'uploading' } } }), true);
  assert.equal(canEnterTranscript({ ...base, pipeline: { id: 'pl' } }), true, '後端排隊／處理中');
  assert.equal(canEnterTranscript({ ...base, jobs: { a: 1 } }), true);
  assert.equal(canEnterTranscript({ ...base, stages: { raw: [null, '第一段'] } }), true);
  assert.equal(canEnterTranscript({ ...base, stages: { raw: [null, '  '] } }), false);
  assert.equal(stepUnlocked({ ...base, pipeline: { id: 'pl' } }, 'transcript'), true);
  assert.equal(stepUnlocked(base, 'transcript', { uploading: true }), true);
  // 第 3 步以後規則不變
  assert.equal(stepUnlocked({ ...base, audio: { chunks: [{}] } }, 'merge'), false);
  assert.equal(resumeStep({ ...base, lastStep: 'transcript' }, { uploading: true }), 'transcript');
});

test('Bug B：背景同步的舊副本（還沒有錄音）存檔，不會把已附加的錄音蓋掉', () => {
  const cur = { id: 'x', localRev: 30, audio: { name: 'a.mp3', cloud: { state: 'uploading' } }, name: '聚會' };
  const stale = { id: 'x', localRev: 2, audio: null, name: '聚會' };
  const { record, adopted } = resolveSave(stale, cur, null, 1);
  assert.ok(adopted.includes('audio'));
  assert.ok(record.audio && record.audio.name === 'a.mp3');
});

test('Bug C：模型回 400 說 temperature 不支援時拿掉取樣參數再送（各家都適用）', () => {
  const r = { model: 'claude-haiku-5-5', temperature: 0.2, top_p: 0.9, messages: [] };
  assert.equal(dropUnsupportedSampling(r, { error: { message: '`temperature` is deprecated for this model.' } }), true);
  assert.ok(!('temperature' in r) && !('top_p' in r));
  const o = { model: 'gpt-6', temperature: 0.2 };
  assert.equal(dropUnsupportedSampling(o, { error: { message: "Unsupported parameter: 'temperature'" } }), true);
  assert.equal(dropUnsupportedSampling({ model: 'x' }, { error: { message: 'temperature' } }), false, '沒有可拿的就不重送');
  assert.equal(dropUnsupportedSampling({ temperature: 1 }, { error: { message: 'max_tokens too large' } }), false);
});

test('Bug C：翻譯卡片一頁只建一次（重畫不再把它摺起、拿掉正在跑的後端翻譯）', () => {
  const src = readFileSync(new URL('../../js/app.js', import.meta.url), 'utf8');
  assert.match(src, /viewer\.append\(card, transCard\(\)\)/);
  assert.doesNotMatch(src, /viewer\.append\(card, translateCard\(\)\)/);
  assert.match(src, /info\.reason !== 'units'/, '剛開始翻（一段都還沒回來）不能當成對不上而丟掉後端那份');
  assert.match(src, /if \(!card\.isConnected\) \{ if \(!location\.hash\.startsWith\(`#\/p\/\$\{p\.id\}\/`\)\) toast\(/, '離開頁面時要有訊息，不能默默結束');
});

test('Bug A：選檔一開始（任何 await 之前）就建立上傳工作與浮動進度條，浮動條裏有「取消上傳」', () => {
  const src = readFileSync(new URL('../../js/app.js', import.meta.url), 'utf8');
  const i = src.indexOf('async function pick(file) {');
  const body = src.slice(i, src.indexOf('async function pickInner', i));
  const firstAwait = body.indexOf('await ');
  const begin = body.indexOf('beginUpload(');
  assert.ok(begin > 0 && begin < firstAwait, 'beginUpload 要在第一個 await 之前');
  assert.match(src, /progressDock\('上傳原檔：' \+ \(name \|\| '錄音'\), size, \{[^}]*onCancel: \(\) => cancelUpload\(pid\)/);
  const ui = readFileSync(new URL('../../js/ui.js', import.meta.url), 'utf8');
  assert.match(ui, /const timer = delay > 0 \? setTimeout\(show, delay\) : \(show\(\), 0\)/, 'delay 0 時同步畫出');
});

test('效能：預先算好的 STAT_TERMS 與由語料算出的一致（語料更新要跑 tools/gen-stat-terms.mjs）', async () => {
  const { CORPUS_TERMS: pairs } = await import('../../js/corpus-terms.js');
  const { STAT_TERMS, computeStatTerms } = await import('../../js/vocab.js');
  assert.deepEqual(STAT_TERMS, computeStatTerms(pairs));
  const vocabSrc = readFileSync(new URL('../../js/vocab.js', import.meta.url), 'utf8');
  assert.doesNotMatch(vocabSrc, /from '\.\/corpus-terms\.js'/, '首頁會載入的 vocab.js 不可以再直接載入整份語料');
});

test('Bug B：使用者自己移除錄音（audioRemovedAt 較新）時，存檔合併不會把舊錄音補回來', () => {
  const cur = { id: 'x', localRev: 30, audio: { name: 'a.mp3' } };
  const mine = { id: 'x', localRev: 2, audio: null, audioRemovedAt: Date.now() };
  const { record } = resolveSave(mine, cur, null, 1);
  assert.equal(record.audio, null);
});

test('資安：公開協作聚會刪檔／取消別人的上傳要是上傳者、擁有者或管理者', () => {
  const src = readFileSync(new URL('../src/meetings.js', import.meta.url), 'utf8');
  assert.match(src, /只有上傳的人或聚會擁有者可以刪除這個檔案/);
  assert.match(src, /up\.uploader_id !== user\.id && !canDeleteMeeting\(user, row\)/);
  const ui = readFileSync(new URL('../../js/ui.js', import.meta.url), 'utf8');
  assert.match(ui, /opts\.html \? h\('div\.modal-body', \{ html: body \}\) : h\('div\.modal-body\.plain', null, body\)/, '對話框字串預設當純文字');
});

test('資安：每人每小時 AI 呼叫上限，查詢失敗不擋人', async () => {
  const { userHourCalls, USER_HOURLY_CALLS } = await import('../src/index.js');
  assert.equal(USER_HOURLY_CALLS, 600);
  let bound = null;
  const env = { DB: { prepare: () => ({ bind: (...a) => { bound = a; return { first: async () => ({ n: 42 }) }; } }) } };
  assert.equal(await userHourCalls(env, 'u1', Date.UTC(2026, 11, 1, 0, 0)), 42);
  assert.equal(bound[0], 'u1'); assert.equal(bound[1], '2026-12'); assert.equal(bound[2], '2026-12');
  const broken = { DB: { prepare: () => { throw new Error('D1 down'); } } };
  assert.equal(await userHourCalls(broken, 'u1'), 0);
});
