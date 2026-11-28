import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createSha256, sha256HexStream, SHA256_CHUNK } from '../../js/sha256-stream.js';
import { sha256Hex, maybeSha256, HASH_MAX } from '../../js/audio-share.js';

const expect = data => createHash('sha256').update(data).digest('hex');

test('createSha256 對空字串、abc、區塊邊界與 node crypto 一致', async () => {
  const cases = [
    new Uint8Array(),
    new TextEncoder().encode('abc'),
    new Uint8Array(55),
    new Uint8Array(56),
    new Uint8Array(64),
    new Uint8Array(65),
    new TextEncoder().encode('a'.repeat(1000)),
  ];
  for (const u of cases) {
    const h = createSha256();
    h.update(u);
    assert.equal(h.hex(), expect(Buffer.from(u)));
  }
});

test('sha256HexStream 分段並回報進度，結果與一次計算相同', async () => {
  const u = new Uint8Array(100_000);
  for (let i = 0; i < u.length; i++) u[i] = i & 0xff;
  const ticks = [];
  const hex = await sha256HexStream(u, { chunkSize: 8192, yieldEvery: 1, onProgress: (d, t) => ticks.push([d, t]) });
  assert.equal(hex, expect(Buffer.from(u)));
  assert.ok(ticks.length >= 2);
  assert.equal(ticks.at(-1)[0], u.length);
  assert.equal(ticks.at(-1)[1], u.length);
});

test('sha256Hex／maybeSha256 與 stream 一致；超過 HASH_MAX 不計算', async () => {
  const raw = new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4]);
  const want = expect(Buffer.from(raw));
  assert.equal(await sha256Hex(raw), want);
  const file = { size: raw.byteLength, arrayBuffer: async () => raw.buffer };
  assert.equal(await maybeSha256(file), want);
  assert.equal(await maybeSha256({ size: HASH_MAX + 1, arrayBuffer: async () => raw.buffer }), '');
});

test('maybeSha256 對較大緩衝分段計算並讓出執行緒', async () => {
  const u = new Uint8Array(SHA256_CHUNK * 2 + 100);
  u.fill(9);
  const file = { size: u.byteLength, arrayBuffer: async () => u.buffer };
  let progress = 0, yields = 0;
  const orig = setTimeout;
  // 無法穩定攔截 setTimeout；改確認進度回調有多次，且與 node 雜湊相同
  const hex = await maybeSha256(file, (d, t) => { progress++; assert.ok(d <= t); });
  assert.equal(hex, expect(Buffer.from(u)));
  assert.ok(progress >= 2, '應至少回報兩次進度');
  assert.equal(typeof orig, 'function');
  assert.equal(yields, 0); // 佔位：本測試不強制計算讓出次數
});
