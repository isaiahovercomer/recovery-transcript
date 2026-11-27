import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { stepDone, stepUnlocked, stepsOf } from '../../js/steps.js';

function project(over = {}) {
  return {
    type: 'message',
    audio: null,
    stages: {},
    outline: { text: '' },
    analysis: null,
    minutes: '',
    ...over,
  };
}

const audio = { chunks: [0, 1] };

describe('stepUnlocked 步驟鎖定', () => {
  it('第 1 步永遠解鎖；其後在前一步完成前鎖定', () => {
    const p = project();
    assert.equal(stepUnlocked(p, 'audio'), true);
    assert.equal(stepUnlocked(p, 'transcript'), false);
    assert.equal(stepUnlocked(p, 'outline'), false);
    assert.equal(stepUnlocked(p, 'merge'), false);
    assert.equal(stepUnlocked(p, 'analyze'), false);
  });
  it('錄音完成才解鎖逐字稿；逐字稿完成才解鎖綱要', () => {
    const p = project({ audio, stages: {} });
    assert.equal(stepDone(p, 'audio'), true);
    assert.equal(stepUnlocked(p, 'transcript'), true);
    assert.equal(stepUnlocked(p, 'outline'), false);
    p.stages = { para: ['a', 'b'] };
    assert.equal(stepDone(p, 'transcript'), true);
    assert.equal(stepUnlocked(p, 'outline'), true);
    assert.equal(stepUnlocked(p, 'merge'), false);
    p.outline = { text: '壹 神的經綸' };
    assert.equal(stepUnlocked(p, 'merge'), true);
    // 合併的完成條件是「已有綱要＋逐字稿」，故綱要填完後第 5 步也一併解鎖
    assert.equal(stepDone(p, 'merge'), true);
    assert.equal(stepUnlocked(p, 'analyze'), true);
  });
  it('交通會議是錄音 → 逐字稿 → 歸納總結', () => {
    const p = project({ type: 'meeting' });
    assert.deepEqual(stepsOf(p).map(s => s[0]), ['audio', 'transcript', 'minutes']);
    assert.equal(stepUnlocked(p, 'minutes'), false);
    p.audio = audio;
    p.stages = { para: ['a', 'b'] };
    assert.equal(stepUnlocked(p, 'minutes'), true);
  });
  it('段數不足不算逐字稿完成，後續仍鎖定', () => {
    const p = project({ audio, stages: { para: ['a'] } });
    assert.equal(stepDone(p, 'transcript'), false);
    assert.equal(stepUnlocked(p, 'outline'), false);
  });
});
