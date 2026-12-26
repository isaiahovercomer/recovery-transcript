import { readAppSource, readAdminSource } from './helpers/app-source.mjs';
// 舊路線的 OpenAI 語音辨識改用 gpt-transcribe（worker/src/openai-stt.js）：OpenAI 用假的
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { proxyTranscribe, splitLegacyPrompt, sttModel, legacyModel, STT_NEW, STT_SHUTDOWN_MS, STT_DEPRECATED } from '../src/openai-stt.js';

const BEFORE = Date.UTC(2026, 10, 30), AFTER = Date.UTC(2027, 1, 27);
const PROMPT = '繁體中文。召會聚會逐字稿。專有名詞：召會、神聖的經綸、七會所。';
/** 前台送來的請求（oldClient：0.30.21 以前的欄位） */
async function clientBody({ oldClient = false, prompt = PROMPT, name = '主日-1.ogg', bytes = 25000 } = {}) {
  const fd = new FormData();
  if (oldClient) { fd.append('file', new Blob([new Uint8Array(bytes)], { type: 'audio/ogg' }), name); fd.append('model', 'gpt-4o-transcribe'); fd.append('response_format', 'json'); fd.append('temperature', '0'); fd.append('language', 'zh'); if (prompt) fd.append('prompt', prompt); }
  else { fd.append('model', 'gpt-transcribe'); if (prompt) fd.append('prompt', prompt); fd.append('languages[]', 'zh-tw'); fd.append('file', new Blob([new Uint8Array(bytes)], { type: 'audio/ogg' }), name); }
  const r = new Response(fd);
  return { contentType: r.headers.get('content-type'), body: await r.arrayBuffer() };
}
/** 假的 OpenAI：記下每一次收到的欄位；reply(欄位, 第幾次) 決定回什麼 */
async function withOpenAI(reply, fn) {
  const real = globalThis.fetch, seen = [];
  globalThis.fetch = async (url, init = {}) => {
    assert.equal(String(url), 'https://api.openai.com/v1/audio/transcriptions');
    const f = init.body instanceof FormData ? init.body : await new Response(init.body, { headers: { 'content-type': (init.headers && (typeof init.headers.get === 'function' ? init.headers.get('content-type') : (init.headers['content-type'] || init.headers['Content-Type']))) || '' } }).formData().catch(() => null);
    const got = f ? { model: f.get('model'), prompt: f.get('prompt'), keywords: f.getAll('keywords[]'), languages: f.getAll('languages[]'), language: f.get('language'), response_format: f.get('response_format'), temperature: f.get('temperature'), file: f.get('file') && { name: f.get('file').name, size: f.get('file').size, type: f.get('file').type } } : { raw: true };
    seen.push(got);
    const out = reply(got, seen.length);
    return new Response(typeof out.body === 'string' ? out.body : JSON.stringify(out.body), { status: out.status || 200, headers: { 'content-type': 'application/json' } });
  };
  try { return await fn(seen); } finally { globalThis.fetch = real; }
}
const run = (c, extra = {}) => proxyTranscribe({ key: 'sk-T', ...c, configModel: 'gpt-4o-transcribe', nowMs: BEFORE, ...extra });

test('模型名稱：停用中的舊名稱一律當成 gpt-transcribe；退回時才用舊名稱', () => {
  for (const old of STT_DEPRECATED) { assert.equal(sttModel(old), STT_NEW); assert.equal(legacyModel(old), old); }
  assert.equal(sttModel(''), STT_NEW); assert.equal(sttModel('gpt-transcribe'), STT_NEW); assert.equal(sttModel('gpt-transcribe-2'), 'gpt-transcribe-2');
  assert.equal(legacyModel('gpt-transcribe'), 'gpt-4o-transcribe');
  assert.equal(new Date(STT_SHUTDOWN_MS).toISOString().slice(0, 10), '2027-02-26');
});

test('舊提示句拆成短提示＋關鍵詞；被裁斷的最後一個詞丟掉', () => {
  assert.deepEqual(splitLegacyPrompt(PROMPT), { prompt: '繁體中文。召會聚會逐字稿。', keywords: ['召會', '神聖的經綸', '七會所'] });
  assert.deepEqual(splitLegacyPrompt('繁體中文。召會聚會逐字稿。專有名詞：召會、神聖的經綸、七會'), { prompt: '繁體中文。召會聚會逐字稿。', keywords: ['召會', '神聖的經綸'] });
  assert.deepEqual(splitLegacyPrompt('繁體中文。召會聚會逐字稿。專有名詞：。'), { prompt: '繁體中文。召會聚會逐字稿。', keywords: [] });
  assert.deepEqual(splitLegacyPrompt('English sermon.'), { prompt: 'English sermon.', keywords: [] });
  assert.deepEqual(splitLegacyPrompt(''), { prompt: '', keywords: [] });
  assert.deepEqual(splitLegacyPrompt('專有名詞：召會、<script>、召會。').keywords, ['召會'], '不合規定的詞（含 < >）與重複的拿掉');
});

test('新舊前台送來的欄位都一樣處理：改用 gpt-transcribe、languages[]、keywords[]，不帶 response_format／temperature／language', async () => {
  for (const oldClient of [true, false]) {
    await withOpenAI(() => ({ body: { text: '主耶穌是神聖經綸的中心', languages: [{ code: 'zh' }] } }), async seen => {
      const r = await run(await clientBody({ oldClient }), { seconds: 540 });   // 1.27.0：前台說幾秒不再採用
      assert.equal(r.status, 200); assert.equal(r.note, 'new');
      assert.deepEqual(JSON.parse(r.body), { text: '主耶穌是神聖經綸的中心', languages: [{ code: 'zh' }], model: 'gpt-transcribe' });
      assert.deepEqual(r.used, { model: 'gpt-transcribe', seconds: 10 });   // 25000 bytes 讀不出檔頭 → 每秒 2.5KB 估
      assert.equal(seen.length, 1);
      assert.deepEqual({ ...seen[0], file: seen[0].file.size }, { model: 'gpt-transcribe', prompt: '繁體中文。召會聚會逐字稿。', keywords: ['召會', '神聖的經綸', '七會所'], languages: ['zh-tw'], language: null, response_format: null, temperature: null, file: 25000 });
    });
  }
});

test('沒有給秒數（舊前台）：照每秒約 2.5KB 估，至少 1 秒', async () => {
  await withOpenAI(() => ({ body: { text: 'x' } }), async () => {
    assert.equal((await run(await clientBody({ oldClient: true, bytes: 1350000 }))).used.seconds, 540);
    assert.ok((await run(await clientBody({ oldClient: true, bytes: 10 }))).used.seconds >= 1);
  });
});

test('gpt-transcribe 不收提示：不帶提示再試一次就好，不必退回舊模型', async () => {
  await withOpenAI((got, n) => (got.prompt || got.keywords.length ? { status: 400, body: { error: { message: 'Invalid value for prompt' } } } : { body: { text: '好了' } }), async seen => {
    const r = await run(await clientBody());
    assert.equal(r.status, 200); assert.equal(r.note, 'new-bare'); assert.equal(JSON.parse(r.body).text, '好了');
    assert.ok(seen.every(x => x.model === 'gpt-transcribe'));
    assert.deepEqual(seen.at(-1).keywords, []); assert.equal(seen.at(-1).prompt, null);
  });
});

test('gpt-transcribe 完全不收（400／404）：停用日以前退回舊模型、舊欄位；停用日以後不退，把錯誤回給前台', async () => {
  const reply = got => (got.model === 'gpt-transcribe' ? { status: 404, body: { error: { message: 'The model `gpt-transcribe` does not exist' } } } : { body: { text: '舊模型聽到的', usage: { input_tokens: 900, output_tokens: 80 } } });
  await withOpenAI(reply, async seen => {
    const r = await run(await clientBody({ oldClient: true }), { configModel: 'gpt-4o-mini-transcribe' });
    assert.equal(r.status, 200); assert.equal(r.note, 'legacy'); assert.equal(JSON.parse(r.body).text, '舊模型聽到的');
    assert.deepEqual(r.used, { model: 'gpt-4o-mini-transcribe', usage: { input_tokens: 900, output_tokens: 80 } });
    const last = seen.at(-1);
    assert.deepEqual({ ...last, file: last.file.name }, { model: 'gpt-4o-mini-transcribe', prompt: PROMPT, keywords: [], languages: [], language: 'zh', response_format: 'json', temperature: '0', file: '主日-1.ogg' });
  });
  await withOpenAI(reply, async seen => {
    const r = await run(await clientBody(), { nowMs: AFTER });
    assert.equal(r.status, 404); assert.equal(r.note, 'error'); assert.equal(r.used, null);
    assert.match(JSON.parse(r.body).error.message, /gpt-transcribe/);
    assert.ok(seen.every(x => x.model === 'gpt-transcribe'), '停用日以後不再碰舊模型');
  });
});

test('金鑰無效、額度不足、太忙、對方當機：不退回舊模型（換模型也沒用），狀態碼照前台看得懂的方式回去', async () => {
  const cases = [
    [{ status: 401, body: { error: { message: 'Incorrect API key' } } }, 401, undefined],
    [{ status: 429, body: { error: { message: 'You exceeded your current quota', code: 'insufficient_quota' } } }, 429, 'insufficient_quota'],
    [{ status: 429, body: { error: { message: 'Rate limit reached' } } }, 429, 'rate_limit_exceeded'],
    [{ status: 503, body: { error: { message: 'overloaded' } } }, 503, undefined]];
  for (const [resp, status, code] of cases) {
    await withOpenAI(() => resp, async seen => {
      const r = await run(await clientBody());
      assert.equal(r.status, status); assert.equal(r.used, null); assert.equal(JSON.parse(r.body).error.code, code);
      assert.equal(seen.length, 1, '只打一次，沒有改打舊模型');
    });
  }
});

test('看不懂的請求（不是 multipart）：原樣轉給 OpenAI，行為和以前一樣', async () => {
  await withOpenAI(() => ({ body: { text: '你好', usage: { input_tokens: 1000, output_tokens: 100 } } }), async seen => {
    const r = await proxyTranscribe({ key: 'sk-T', contentType: 'multipart/form-data; boundary=b', body: new TextEncoder().encode('x').buffer, configModel: 'gpt-transcribe', nowMs: BEFORE });
    assert.equal(r.status, 200); assert.equal(r.note, 'raw'); assert.equal(r.used.model, 'gpt-4o-transcribe', '回來的是 tokens 用量＝舊模型');
    assert.ok(seen[0].raw);
  });
});

test('前台與設定：不再有停用中的模型當預設或選項；前台送的欄位直接給 OpenAI 也是 gpt-transcribe 的寫法', () => {
  const read = f => f === 'js/app.js' ? readAppSource() : f === 'js/admin.js' ? readAdminSource() : readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
  const client = read('js/openai.js');
  assert.match(client, /fd\.append\('model', 'gpt-transcribe'\)/);
  assert.match(client, /fd\.append\('languages\[\]'/);
  assert.match(client, /audio\/transcriptions\?sec=\$\{Math\.round\(durSec\) \|\| 0\}/);
  for (const gone of ["'response_format'", "'temperature'", "fd.append('language',"]) assert.ok(!client.includes(gone), gone);
  assert.match(read('js/store.js'), /openaiModel: 'gpt-transcribe'/);
  const idx = read('worker/src/index.js');
  assert.match(idx, /openaiModel: 'gpt-transcribe'/);
  assert.doesNotMatch(idx, /c\.openaiModel = 'gpt-4o/);
  const admin = read('js/admin.js');
  assert.doesNotMatch(admin, /\['gpt-4o-(mini-)?transcribe',/, '後台不再給選舊模型');
  assert.match(admin, /OpenAI 語音辨識（gpt-transcribe）/);
});
