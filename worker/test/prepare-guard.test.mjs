import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  hasDownstreamWork, hasTranscriptWork, largeAudioRisk, largeAudioWarning,
  LARGE_FILE_BYTES, LONG_AUDIO_SEC, isUncompressedAudio, PREPARE_WIPE_TITLE, PREPARE_WIPE_BODY,
} from '../../js/prepare-guard.js';

test('hasDownstreamWork：有逐字稿／翻譯／分析／修改稿時為真', () => {
  assert.equal(hasDownstreamWork({}), false);
  assert.equal(hasTranscriptWork({ stages: { para: ['弟兄們。'] } }), true);
  assert.equal(hasDownstreamWork({ stages: { para: ['弟兄們。'] } }), true);
  assert.equal(hasDownstreamWork({ translation: { text: 'hi' } }), true);
  assert.equal(hasDownstreamWork({ analysis: { tags: {}, sig: '1' } }), true);
  assert.equal(hasDownstreamWork({ minutes: '記要' }), true);
  assert.equal(hasDownstreamWork({ merge: { result: { at: 1 } } }), true);
  assert.equal(hasDownstreamWork({ merge: { edited: { blocks: [] } } }), true);
  assert.match(PREPARE_WIPE_TITLE, /重新處理/);
  assert.match(PREPARE_WIPE_BODY, /清除/);
});

test('大檔與未壓縮 WAV／長錄音會提出風險與 iPhone 建議', () => {
  assert.equal(isUncompressedAudio({ name: 'a.wav', type: 'audio/wav' }), true);
  assert.equal(isUncompressedAudio({ name: 'a.m4a', type: 'audio/mp4' }), false);
  assert.equal(largeAudioRisk({ name: 'a.m4a', size: 10e6, type: 'audio/mp4' }, 20 * 60), null);
  const wav = largeAudioRisk({ name: 'long.wav', size: LARGE_FILE_BYTES + 1, type: 'audio/wav' }, LONG_AUDIO_SEC);
  assert.ok(wav);
  assert.equal(wav.uncompressed, true);
  assert.equal(wav.long, true);
  const msg = largeAudioWarning(wav);
  assert.match(msg, /WAV|未壓縮/);
  assert.match(msg, /iPhone/);
  assert.match(msg, /系統錄音機/);
});
