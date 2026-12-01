import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AUDIO_FILE_ACCEPT, acceptHasMediaWildcard, openFilePicker } from '../../js/media-accept.js';
import { stepsOf, stepDone, firstOpenStep, projectFromWorkSteps } from '../../js/steps.js';

test('選檔 accept 不用 audio/*、video/* 萬用符，但仍包含常見錄音與影片副檔名', () => {
  assert.equal(acceptHasMediaWildcard(AUDIO_FILE_ACCEPT), false);
  assert.equal(acceptHasMediaWildcard('audio/*,video/*,.mp3'), true);
  assert.match(AUDIO_FILE_ACCEPT, /\.m4a/);
  assert.match(AUDIO_FILE_ACCEPT, /\.mp3/);
  assert.match(AUDIO_FILE_ACCEPT, /\.mp4/);
  assert.match(AUDIO_FILE_ACCEPT, /\.webm/);
  assert.match(AUDIO_FILE_ACCEPT, /audio\/mpeg/);
});

test('已核准時 openFilePicker 同步打開對話框，不先走非同步', () => {
  const calls = [];
  const input = { click() { calls.push('click'); } };
  openFilePicker(input, { canOpen: () => true, requestOpen: async () => { calls.push('async'); return true; } });
  assert.deepEqual(calls, ['click']);
});

test('未核准時 openFilePicker 先等 requestOpen，核准後才打開', async () => {
  const calls = [];
  const input = { click() { calls.push('click'); } };
  let release;
  const gate = new Promise(r => { release = r; });
  openFilePicker(input, { canOpen: () => false, requestOpen: () => gate.then(() => { calls.push('ok'); return true; }) });
  assert.deepEqual(calls, []);
  release();
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(calls, ['ok', 'click']);
});

test('projectFromWorkSteps：雲端工作進度對應與我的聚會相同的步驟勾選', () => {
  const empty = projectFromWorkSteps({ audioCount: 0, type: 'message', workSteps: {} });
  const steps = stepsOf(empty);
  assert.deepEqual(steps.map(s => s[0]), ['audio', 'transcript', 'outline', 'merge', 'analyze']);
  assert.ok(steps.every(([id]) => !stepDone(empty, id)));
  assert.equal(firstOpenStep(empty), 'audio');

  const mid = projectFromWorkSteps({
    audioCount: 1,
    type: 'message',
    workSteps: { outline: true, transcript: true, merge: true, analyze: false, minutes: false },
  });
  assert.equal(stepDone(mid, 'audio'), true);
  assert.equal(stepDone(mid, 'transcript'), true);
  assert.equal(stepDone(mid, 'outline'), true);
  assert.equal(stepDone(mid, 'merge'), true);
  assert.equal(stepDone(mid, 'analyze'), false);
  assert.equal(firstOpenStep(mid), 'analyze');

  const fifth = projectFromWorkSteps({
    audioCount: 0,
    type: 'message',
    workSteps: { outline: true, transcript: false, merge: false, analyze: false, minutes: false },
  });
  assert.equal(stepDone(fifth, 'outline'), false);   // 0.36.0：逐字稿沒完成時，後面的步驟一律不打勾
  assert.equal(stepDone(fifth, 'audio'), false);
  assert.equal(firstOpenStep(fifth), 'audio');
});
