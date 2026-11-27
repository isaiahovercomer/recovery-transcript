import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stepDone, stepUnlocked, firstOpenStep, resumeStep } from '../../js/steps.js';
import {
  hasSavedMerge, savedMergeMatches, persistMergeResult, savedAlignment, clearMergeResult,
} from '../../js/merge-persist.js';

const SRC = '弟兄們，我們來看神的經綸。這是第一句。';
const project = (over = {}) => ({
  type: 'message',
  audio: { chunks: [0, 1] },
  stages: { para: ['a', 'b'] },
  outline: { text: '壹　神的經綸' },
  analysis: null,
  merge: { overrides: {} },
  ...over,
});

test('對齊結果寫入後 hasSavedMerge／signatures 相符，重開仍命中', () => {
  const p = project();
  assert.equal(hasSavedMerge(p), false);
  assert.equal(savedMergeMatches(p, SRC), false);
  persistMergeResult(p, SRC, [{ j: 0, unit: 0, score: 0.8, manual: false }]);
  assert.equal(hasSavedMerge(p), true);
  assert.equal(savedMergeMatches(p, SRC), true);
  assert.equal(savedAlignment(p)[0].unit, 0);

  const reopened = JSON.parse(JSON.stringify(p));
  assert.equal(hasSavedMerge(reopened), true);
  assert.equal(savedMergeMatches(reopened, SRC), true);
  assert.equal(reopened.mergeSourceManual || null, null);
});

test('來源或綱要變更後 savedMergeMatches 為假，但結果仍保留', () => {
  const p = project();
  persistMergeResult(p, SRC, [{ j: 0, unit: 0, score: 1 }]);
  p.outline = { text: '壹　神的經綸\n貳　另一點' };
  assert.equal(hasSavedMerge(p), true);
  assert.equal(savedMergeMatches(p, SRC), false);
  clearMergeResult(p);
  assert.equal(hasSavedMerge(p), false);
});

test('第 4 步完成須有已存對齊；舊場僅有分析仍視為已合併以免鎖住第 5 步', () => {
  const p = project();
  assert.equal(stepDone(p, 'merge'), false);
  assert.equal(stepUnlocked(p, 'analyze'), false);
  persistMergeResult(p, SRC, [{ j: 0, unit: 0, score: 1 }]);
  assert.equal(stepDone(p, 'merge'), true);
  assert.equal(stepUnlocked(p, 'analyze'), true);

  const legacy = project({ analysis: { tags: { 0: 'def' }, sig: 'x' } });
  assert.equal(hasSavedMerge(legacy), false);
  assert.equal(stepDone(legacy, 'merge'), true);
  assert.equal(stepUnlocked(legacy, 'analyze'), true);
  assert.equal(stepDone(legacy, 'analyze'), true);
});

test('resumeStep 優先回到 lastStep；已標註則回第 5 步', () => {
  const p = project();
  persistMergeResult(p, SRC, [{ j: 0, unit: 0, score: 1 }]);
  p.lastStep = 'merge';
  assert.equal(resumeStep(p), 'merge');
  p.analysis = { tags: {}, sig: 'x' };
  p.lastStep = 'analyze';
  assert.equal(resumeStep(p), 'analyze');
  const q = project({ analysis: { tags: {}, sig: 'x' } }); // 無 lastStep
  assert.equal(resumeStep(q), 'analyze');
  const open = project({ outline: { text: '' } });
  assert.equal(firstOpenStep(open), 'outline');
  assert.equal(resumeStep(open), 'outline');
});

test('手動來源選擇與 lastStep 會隨資料一起還原', () => {
  const p = project({ mergeSourceManual: 'translation', lastStep: 'analyze', analysis: { tags: { 0: 'def' } } });
  persistMergeResult(p, SRC, [{ j: 0, unit: 1, score: 0.7, manual: true }]);
  const reopened = JSON.parse(JSON.stringify(p));
  assert.equal(reopened.mergeSourceManual, 'translation');
  assert.equal(reopened.lastStep, 'analyze');
  assert.equal(reopened.analysis.tags[0], 'def');
  assert.equal(savedMergeMatches(reopened, SRC), true);
  assert.equal(resumeStep(reopened), 'analyze');
});
