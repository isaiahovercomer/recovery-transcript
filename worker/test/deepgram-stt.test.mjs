import { readAppSource } from './helpers/app-source.mjs';
// 1.39.5：Deepgram 備援（Scribe → Deepgram → Cloudflare Whisper）
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deepgramTranscribe, dgParse, dgQuery } from '../src/deepgram-stt.js';
import { sttChain } from '../src/stt-proxy.js';

const DG_KEY = 'dg-SECRET-KEY-4242';
const dgBody = { metadata: { duration: 12.5 }, results: { channels: [{ alternatives: [{ transcript: '神圣的经纶' }] }],
  utterances: [{ start: 0, speaker: 0, transcript: '神圣的经纶' }, { start: 3, speaker: 0, transcript: '阿们' }, { start: 5, speaker: 1, transcript: '哈利路亚' }] } };
const ok = body => async () => new Response(JSON.stringify(body), { status: 200 });
const fail = status => async () => new Response(JSON.stringify({ err_msg: 'boom ' + status }), { status });

test('dgQuery：nova-3＋zh-TW；meeting 才開 diarize', () => {
  assert.match(dgQuery(), /model=nova-3/); assert.match(dgQuery(), /language=zh-TW/); assert.doesNotMatch(dgQuery(), /diarize/);
  assert.match(dgQuery({ meeting: true }), /diarize=true/);
});

test('dgParse：聚會信息一段一行並轉繁體；交通會議依發言者合併成「@spk_N：」', () => {
  assert.equal(dgParse(dgBody).text, '神聖的經綸\n阿們\n哈利路亞');
  const m = dgParse(dgBody, { meeting: true });
  assert.equal(m.text, '@spk_1：神聖的經綸阿們\n@spk_2：哈利路亞'); assert.equal(m.audioSec, 12.5);
});

test('deepgramTranscribe：標頭用 Token＋金鑰；沒金鑰／空檔直接丟錯', async () => {
  let seen;
  const out = await deepgramTranscribe(DG_KEY, { bytes: new Uint8Array(10) }, async (u, i) => { seen = { u: String(u), h: i.headers }; return ok(dgBody)(); });
  assert.match(seen.u, /^https:\/\/api\.deepgram\.com\/v1\/listen\?/); assert.equal(seen.h.Authorization, 'Token ' + DG_KEY);
  assert.ok(out.text.includes('神聖'));
  await assert.rejects(() => deepgramTranscribe('', { bytes: new Uint8Array(1) }), /金鑰/);
  await assert.rejects(() => deepgramTranscribe(DG_KEY, { bytes: new Uint8Array(0) }, ok(dgBody)), /空/);
});

test('deepgramTranscribe 錯誤分類：401＝金鑰無效、402＝餘額不足、429／5xx 可再試；錯誤訊息不含金鑰；400 會換 nova-2 再試', async () => {
  await assert.rejects(() => deepgramTranscribe(DG_KEY, { bytes: new Uint8Array(1) }, fail(401)), e => e.badKey && !e.message.includes(DG_KEY));
  await assert.rejects(() => deepgramTranscribe(DG_KEY, { bytes: new Uint8Array(1) }, fail(402)), e => e.quota);
  await assert.rejects(() => deepgramTranscribe(DG_KEY, { bytes: new Uint8Array(1) }, fail(503)), e => e.retry);
  const models = [];
  const out = await deepgramTranscribe(DG_KEY, { bytes: new Uint8Array(1) }, async u => { models.push(new URL(u).searchParams.get('model')); return models.length === 1 ? fail(400)() : ok(dgBody)(); });
  assert.deepEqual(models, ['nova-3', 'nova-2']); assert.equal(out.model, 'nova-2');
});

const mkEnv = ai => ({ AI: ai });
const keys = map => async (env, name) => map[name] || '';
const conf = async () => ({ sharedVocab: '' });
const goodAI = { run: async () => ({ text: '这是召会', segments: [{ text: '这是召会' }] }) };

async function withFetch(handler, fn) {
  const real = globalThis.fetch; globalThis.fetch = handler;
  try { return await fn(); } finally { globalThis.fetch = real; }
}

test('sttChain：Scribe 失敗＋有 Deepgram 金鑰 → 用 Deepgram（provider=deepgram，flag 註明），不碰 Cloudflare', async () => {
  let aiCalls = 0;
  const env = mkEnv({ run: async () => { aiCalls++; return {}; } });
  await withFetch(async u => String(u).includes('elevenlabs') ? new Response('{"detail":{"status":"quota_exceeded"}}', { status: 402 }) : ok(dgBody)(), async () => {
    const out = await sttChain(env, { bytes: new Uint8Array(100), mime: 'audio/ogg', ext: 'ogg' }, { getKey: keys({ elevenlabs: 'xi', deepgram: DG_KEY }), getConfig: conf });
    assert.equal(out.provider, 'deepgram'); assert.equal(out.model, 'deepgram-nova-3'); assert.match(out.flag, /Deepgram/); assert.ok(out.text.includes('神聖'));
    assert.equal(aiCalls, 0);
  });
});

test('sttChain：Scribe、Deepgram 都失敗 → 才用 Cloudflare，flag 帶原因', async () => {
  await withFetch(async u => String(u).includes('elevenlabs') ? new Response('{}', { status: 500 }) : fail(500)(), async () => {
    const out = await sttChain(mkEnv(goodAI), { bytes: new Uint8Array(100), mime: 'audio/ogg', ext: 'ogg' }, { getKey: keys({ elevenlabs: 'xi', deepgram: DG_KEY }), getConfig: conf });
    assert.equal(out.provider, 'cfwhisper'); assert.match(out.flag, /Cloudflare/);
  });
});

test('sttChain：沒有 Deepgram 金鑰 → 完全不呼叫 Deepgram；prefer=cfwhisper 也跳過 Deepgram', async () => {
  const urls = [];
  await withFetch(async u => { urls.push(String(u)); return new Response('{}', { status: 500 }); }, async () => {
    const a = await sttChain(mkEnv(goodAI), { bytes: new Uint8Array(100), mime: 'audio/ogg', ext: 'ogg' }, { getKey: keys({ elevenlabs: 'xi' }), getConfig: conf });
    assert.equal(a.provider, 'cfwhisper');
    const b = await sttChain(mkEnv(goodAI), { bytes: new Uint8Array(100), mime: 'audio/ogg', ext: 'ogg', prefer: 'cfwhisper' }, { getKey: keys({ elevenlabs: 'xi', deepgram: DG_KEY }), getConfig: conf });
    assert.equal(b.provider, 'cfwhisper');
  });
  assert.equal(urls.filter(u => u.includes('deepgram')).length, 0);
});

test('首頁「公開協作」預設收闔；「我的聚會」0.49.0 起直接列出最近幾場', async () => {
  const { readFileSync } = await import('node:fs');
  const c = readFileSync(new URL('../../js/collab.js', import.meta.url), 'utf8');
  const a = readAppSource();
  assert.match(readFileSync(new URL('../../js/collab-home.js', import.meta.url), 'utf8'), /const foldOpen = \{ mine: false, collab: false \}/);
  assert.match(a, /myMeetings\(list/); assert.match(a, /看全部 \$\{list\.length\} 場/); assert.match(a, /homeFold\('collab'/);
  assert.doesNotMatch(c, /h\('section', \{ 'data-public-collab'/);
});
