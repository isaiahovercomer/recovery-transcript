// 0.43.0：網頁逐字辨識的引擎選擇與備援順序（js/raw-engine.js 是純函式，直接測）
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { pickRawEngine, directChain, geminiFallbackOk, backupEngineFor, meetingFlagFor, chunkSecOf, isDirectEngine, DIRECT_ZH, SCRIBE_MAX_SEC } from '../../js/raw-engine.js';
import { segSecFor } from '../../js/gemini-tier.js';

const keys = { apiKey: 'server', openaiKey: 'server', xaiKey: 'server', groqKey: 'server' };
const S = (o = {}) => ({ engine: 'scribe', geminiTier: '1', chunkMin: 9, models: { analyze: 'gemini-4-neon' }, ...keys, ...o });
const msg = { type: 'message', audio: { mode: 'chunks' } }, mtg = { type: 'meeting', audio: { mode: 'chunks' } }, whole = { type: 'message', audio: { mode: 'whole' } };

test('scribe 是預設：聚會信息、交通會議都用 scribe；整檔模式仍是 llm（雲端原檔由後端一條龍）', () => {
  assert.equal(pickRawEngine(msg, S()), 'scribe');
  assert.equal(pickRawEngine(mtg, S()), 'scribe');
  assert.equal(pickRawEngine(whole, S()), 'llm');
  assert.equal(pickRawEngine({ ...msg, _rawEngine: 'cfwhisper' }, S()), 'cfwhisper');
  assert.ok(isDirectEngine('scribe') && isDirectEngine('cfwhisper'));
  assert.equal(DIRECT_ZH.scribe, 'ElevenLabs Scribe');
});

test('兩個旗標都關：鏈只有 scribe，也不交給 Gemini', () => {
  for (const p of [msg, mtg]) {
    assert.deepEqual(directChain('scribe', S(), p.type === 'meeting'), ['scribe']);
    assert.equal(geminiFallbackOk('scribe', S()), false);
  }
  assert.deepEqual(directChain('cfwhisper', S(), false), ['cfwhisper']);
});

test('legacyDirectFallback 開：接 OpenAI、Grok（交通會議不用 OpenAI；沒金鑰的不接）；geminiAudio 開才交給 Gemini', () => {
  assert.deepEqual(directChain('scribe', S({ legacyDirectFallback: true }), false), ['scribe', 'openai', 'xai']);
  assert.deepEqual(directChain('scribe', S({ legacyDirectFallback: true }), true), ['scribe', 'xai']);
  assert.deepEqual(directChain('scribe', S({ legacyDirectFallback: true, xaiKey: '' }), false), ['scribe', 'openai']);
  assert.deepEqual(directChain('scribe', S({ legacyDirectFallback: 'true' }), false), ['scribe'], '只認 true');
  assert.equal(geminiFallbackOk('scribe', S({ geminiAudio: true })), true);
  assert.equal(geminiFallbackOk('scribe', S({ geminiAudio: true, apiKey: '' })), false);
});

test('舊引擎值（管理者手動選用）行為不變', () => {
  const o = S({ engine: 'openai' });
  assert.equal(pickRawEngine(msg, o), 'openai');
  assert.equal(pickRawEngine(mtg, o), 'xai', '交通會議：有 Grok 金鑰交給 Grok');
  assert.equal(pickRawEngine(mtg, { ...o, xaiKey: '' }), 'transcribe');
  assert.deepEqual(directChain('openai', o, false), ['openai', 'xai']);
  assert.deepEqual(directChain('xai', S({ engine: 'xai' }), true), ['xai']);
  assert.deepEqual(directChain('groq', S({ engine: 'groq' }), false), ['groq', 'openai', 'xai']);
  assert.equal(geminiFallbackOk('openai', o), true, '舊引擎有 Gemini 金鑰就退回 Gemini（不看 geminiAudio）');
  assert.equal(geminiFallbackOk('openai', { ...o, apiKey: '' }), false);
  assert.equal(pickRawEngine(msg, S({ engine: 'groq' })), 'groq');
  assert.equal(pickRawEngine(mtg, S({ engine: 'groq' })), 'transcribe');
  assert.equal(pickRawEngine(msg, S({ engine: 'transcribe' })), 'transcribe');
  assert.equal(pickRawEngine(msg, S({ engine: 'llm' })), 'llm');
  assert.equal(pickRawEngine(whole, o), 'llm');
  assert.equal(backupEngineFor(msg, o), 'llm');
  assert.equal(meetingFlagFor(mtg, { ...o, xaiKey: '' }, 'transcribe'), 'OpenAI 不能分辨發言者，交通會議這一段改用 Gemini 專用辨識');
  assert.equal(meetingFlagFor(mtg, o, 'xai'), '');
});

test('scribe：交通會議不會出現「改用 Gemini」提示；重跑「改用備援」→ Gemini 音訊沒開用 Cloudflare Whisper', () => {
  assert.equal(meetingFlagFor(mtg, S(), 'scribe'), '');
  assert.equal(meetingFlagFor({ ...mtg, audio: { mode: 'whole' } }, S(), 'llm'), '');
  assert.equal(backupEngineFor(msg, S()), 'cfwhisper');
  assert.equal(backupEngineFor(msg, S({ geminiAudio: true })), 'llm');
});

test('每段長度：scribe 不套 Gemini Tier 縮短，但最長 15 分鐘；交通會議也一樣；整檔（forGemini）照舊', () => {
  const opt = { tierSec: segSecFor, defMin: 9 };
  assert.equal(chunkSecOf(msg, S({ chunkMin: 9 }), false, opt), 540);
  assert.equal(chunkSecOf(mtg, S({ chunkMin: 9 }), false, opt), 540);
  assert.equal(chunkSecOf(msg, S({ chunkMin: 25 }), false, opt), SCRIBE_MAX_SEC);
  assert.equal(chunkSecOf(msg, S({ chunkMin: 9 }), true, opt), segSecFor('1', 540));
  assert.equal(chunkSecOf(msg, S({ engine: 'openai', chunkMin: 25 }), false, opt), 1500, 'OpenAI 照舊（23 分鐘由 openai.js 擋）');
  assert.equal(chunkSecOf(mtg, S({ engine: 'openai', chunkMin: 9 }), false, opt), segSecFor('1', 540), '交通會議 OpenAI 改用 Gemini：照 Tier 縮短');
  assert.equal(chunkSecOf(msg, S({ engine: 'transcribe', chunkMin: 9 }), false, opt), segSecFor('1', 540));
});

test('stt.js：送 /stt/transcribe（帶登入）；錯誤分類；stageRaw 接上 scribe 鏈、旗標與失敗訊息；整檔沒開 Gemini 音訊不交給 Gemini', async () => {
  const src = readFileSync(new URL('../../js/stt.js', import.meta.url), 'utf8');
  assert.match(src, /API \+ '\/stt\/transcribe'/);
  assert.match(src, /Authorization: 'Bearer ' \+ token\(\)/);
  assert.doesNotMatch(src.replace(/\/\/.*$/gm, ''), /openai|gemini|xi-api-key/i, '程式本身（不算註解）不碰 OpenAI／Gemini、不碰金鑰');
  const pure = src.slice(src.indexOf('export function sttErrorInfo'), src.indexOf('/**\n * 把一段音訊'));
  const mod = await import('data:text/javascript,' + encodeURIComponent(pure));
  assert.equal(mod.sttErrorInfo(429, {}, '12').wait, 12);
  assert.ok(mod.sttErrorInfo(402, { error: { message: '本月的總額度已用完' } }).fatal);
  assert.equal(mod.sttErrorInfo(502, { error: { message: 'x', retry: true } }).retry, true);
  assert.equal(mod.sttErrorInfo(502, { error: { message: 'x', retry: false } }).retry, false);
  assert.equal(mod.sttErrorInfo(413, { error: { message: '請在設定把「每段長度」調短' } }).retry, false);
  const a = readFileSync(new URL('../../js/audio.js', import.meta.url), 'utf8');
  assert.match(a, /const chain = directChain\(eng, s, meeting\)/);
  assert.match(a, /if \(!geminiFallbackOk\(eng, s\)\)/);
  assert.match(a, /第 \$\{i \+ 1\} 段語音辨識失敗/);
  assert.match(a, /if \(s\.engine === 'scribe' && !geminiAudioOn\(s\)\) throw new Error\(wholeNeedsCloudMsg\(a\)\)/);
  const store = readFileSync(new URL('../../js/store.js', import.meta.url), 'utf8');
  assert.match(store, /'live', 'geminiAudio', 'legacyDirectFallback'\]/);
  assert.match(store, /engine: 'scribe'/);
  const sw = readFileSync(new URL('../../sw.js', import.meta.url), 'utf8');
  for (const f of ['js/stt.js', 'js/raw-engine.js']) assert.ok(sw.includes(`'${f}'`), f);
  const ad = readFileSync(new URL('../../js/admin.js', import.meta.url), 'utf8');
  assert.match(ad, /\[\['scribe', 'ElevenLabs Scribe v3（主）＋ Cloudflare Whisper（備援）/);
  assert.match(ad, /legacyDirectFallback: legacyDirectFallback\.value === 'on'/);
});
