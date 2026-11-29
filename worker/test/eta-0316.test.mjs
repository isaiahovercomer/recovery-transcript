// v0.30.16：後端一條龍「大約還要幾分鐘」的估計（純函式）；同一段網頁錄音只顯示一張卡片的判斷
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pipelineFraction, pipelineEtaSec, etaText } from '../../js/eta-progress.js';
import { audioComesFromRecording } from '../../js/rec-file.js';

const chunks = (...stages) => stages.map((stage, i) => ({ i, stage }));
const T0 = 1_800_000_000_000;

test('完成比例：依每段走到哪一步計分', () => {
  assert.equal(pipelineFraction([]), 0);
  assert.equal(pipelineFraction(chunks('raw', 'raw')), 0);
  assert.equal(pipelineFraction(chunks('done', 'done')), 1);
  assert.equal(pipelineFraction(chunks('done', 'raw')), 0.5);
  assert.ok(pipelineFraction(chunks('clean')) < pipelineFraction(chunks('correct')));
  assert.ok(pipelineFraction(chunks('correct')) < pipelineFraction(chunks('para')));
  assert.equal(pipelineFraction(chunks('error', 'done')), 1, '失敗的段也算走完（不會再動）');
  assert.equal(pipelineFraction(chunks('不認得')), 0);
});

test('預估剩餘時間：照到目前為止的速度外推', () => {
  // 10 分鐘做完一半 → 大約還要 10 分鐘
  const half = { createdAt: T0, now: T0 + 600_000, chunks: chunks('done', 'done', 'raw', 'raw') };
  assert.equal(Math.round(pipelineEtaSec(half)), 600);
  // 10 分鐘做完四分之一 → 還要 30 分鐘
  const quarter = { createdAt: T0, now: T0 + 600_000, chunks: chunks('done', 'raw', 'raw', 'raw') };
  assert.equal(Math.round(pipelineEtaSec(quarter)), 1800);
});

test('預估剩餘時間：太早、沒進度、已做完都不估', () => {
  assert.equal(pipelineEtaSec(null), null);
  assert.equal(pipelineEtaSec({ createdAt: T0, now: T0 + 30_000, chunks: chunks('done', 'raw') }), null, '不到 1 分鐘');
  assert.equal(pipelineEtaSec({ createdAt: T0, now: T0 + 600_000, chunks: chunks('raw', 'raw', 'raw') }), null, '還沒有任何進度');
  assert.equal(pipelineEtaSec({ createdAt: T0, now: T0 + 600_000, chunks: chunks(...Array(20).fill('raw'), 'rawwait') }), null, '做完不到 8%');
  assert.equal(pipelineEtaSec({ createdAt: T0, now: T0 + 600_000, chunks: chunks('done', 'done') }), null, '已經做完');
  assert.equal(pipelineEtaSec({ now: T0, chunks: chunks('done', 'raw') }), null, '沒有開始時間');
  // 上限 6 小時，不會顯示離譜的數字
  assert.equal(pipelineEtaSec({ createdAt: T0, now: T0 + 5 * 3600_000, chunks: chunks('done', ...Array(9).fill('raw')) }), 6 * 3600);
});

test('文字：分鐘、小時（以 5 分為單位）', () => {
  assert.equal(etaText(null), '');
  assert.equal(etaText(0), '');
  assert.equal(etaText(20), '大約還要 1 分鐘');
  assert.equal(etaText(12 * 60), '大約還要 12 分鐘');
  assert.equal(etaText(59 * 60), '大約還要 59 分鐘');
  assert.equal(etaText(60 * 60), '大約還要 1 小時');
  assert.equal(etaText(82 * 60), '大約還要 1 小時 20 分');
  assert.equal(etaText(118 * 60), '大約還要 2 小時', '58 分進位成整點');
});

test('同一段錄音只顯示一張卡片：錄音檔就是網頁錄的那一段才合併', () => {
  assert.equal(audioComesFromRecording({ audio: { origKey: 'rec:p1:raw' }, recording: { key: 'rec:p1:raw' } }), true);
  assert.equal(audioComesFromRecording({ audio: { procKey: 'rec:p1:raw' }, recording: { key: 'rec:p1:raw' } }), true);
  assert.equal(audioComesFromRecording({ audio: { origKey: 'p1:orig' }, recording: { key: 'rec:p1:raw' } }), false, '另外選的檔：兩張卡片都要在');
  assert.equal(audioComesFromRecording({ audio: null, recording: { key: 'rec:p1:raw' } }), false);
  assert.equal(audioComesFromRecording({ audio: { origKey: 'x' }, recording: null }), false);
});
