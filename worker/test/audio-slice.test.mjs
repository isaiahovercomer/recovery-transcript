// 無損切段（js/audio-slice.js）：用 ffmpeg 產生的小樣本檔，切出來的小段要能再被自己讀回來、長度正確、聲音資料和原檔逐位元相同
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { probeAudio, sliceAudio, bytesSource, mp3Frame, SLICE_MAX_BYTES } from '../../js/audio-slice.js';

const fx = name => new Uint8Array(readFileSync(new URL('./fixtures/' + name, import.meta.url)));
/** 記錄讀了哪些範圍（確認不會把整個檔讀進來） */
function counted(bytes) {
  const log = [];
  return { size: bytes.length, log, read: async (o, n) => { const b = bytes.subarray(o, Math.min(bytes.length, o + n)); log.push([o, b.length]); return b; } };
}
const contains = (hay, needle) => { outer: for (let i = 0; i + needle.length <= hay.length; i++) { for (let k = 0; k < needle.length; k++) if (hay[i + k] !== needle[k]) continue outer; return i; } return -1; };
function wav(sec, { sr = 44100, ch = 2 } = {}) {
  const n = Math.floor(sec * sr), b = new Uint8Array(44 + n * ch * 2), dv = new DataView(b.buffer);
  b.set(Buffer.from('RIFF')); dv.setUint32(4, 36 + n * ch * 2, true); b.set(Buffer.from('WAVEfmt '), 8);
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, ch, true); dv.setUint32(24, sr, true); dv.setUint32(28, sr * ch * 2, true); dv.setUint16(32, ch * 2, true); dv.setUint16(34, 16, true);
  b.set(Buffer.from('data'), 36); dv.setUint32(40, n * ch * 2, true);
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) dv.setInt16(44 + (i * ch + c) * 2, Math.round(8000 * Math.sin(2 * Math.PI * 440 * i / sr)), true);
  return b;
}

for (const name of ['seg-tail.m4a', 'seg-fast.m4a']) {
  test(`M4A（${name === 'seg-tail.m4a' ? '索引在檔尾' : '索引在檔頭'}）：切出的小段是完整的 m4a，聲音資料與原檔相同`, async () => {
    const bytes = fx(name), src = counted(bytes);
    const info = await probeAudio(src);
    assert.equal(info.kind, 'mp4'); assert.equal(info.sliceable, true);
    assert.ok(Math.abs(info.duration - 24) < 0.2, '長度約 24 秒：' + info.duration);
    assert.ok(src.log.reduce((a, x) => a + x[1], 0) < 8000, '探測只讀檔頭與索引');
    src.log.length = 0;
    const out = await sliceAudio(src, info, 10, 6);
    assert.equal(out.ext, 'm4a'); assert.equal(out.mime, 'audio/mp4');
    assert.ok(out.start <= 10 && out.start > 9.9, '起點對齊到音框：' + out.start);
    assert.ok(out.dur >= 6 && out.dur < 6.2, '長度：' + out.dur);
    assert.equal(src.log.length, 1, '聲音資料一次讀完');
    assert.ok(src.log[0][1] < bytes.length / 2, '只讀這一段');
    // 切出來的檔自己就是合法的 m4a：再探測、再切一次都可以
    const again = await probeAudio(bytesSource(out.bytes));
    assert.equal(again.sliceable, true);
    assert.ok(Math.abs(again.duration - out.dur) < 0.001);
    const inner = await sliceAudio(bytesSource(out.bytes), again, 0, 60);
    // 無損：小段的聲音資料（mdat）在原檔裏找得到一模一樣的一段
    const data = out.bytes.subarray(out.bytes.length - src.log[0][1]);
    assert.ok(contains(bytes, data.subarray(0, 2000)) > 0);
    assert.deepEqual(inner.bytes.subarray(inner.bytes.length - 500), out.bytes.subarray(out.bytes.length - 500));
    // 頭、尾、超出範圍
    const head = await sliceAudio(src, info, 0, 5); assert.equal(head.start, 0);
    const tail = await sliceAudio(src, info, 20, 30); assert.ok(Math.abs(tail.start + tail.dur - info.duration) < 0.001, '尾巴切到檔案結束');
    await assert.rejects(() => sliceAudio(src, info, 99, 5), /沒有聲音資料/);
  });
}

test('MP3：固定與變動位元率都切在音框邊界，Xing 資訊框不帶進小段', async () => {
  for (const name of ['seg-cbr.mp3', 'seg-vbr.mp3']) {
    const bytes = fx(name), src = counted(bytes);
    const info = await probeAudio(src);
    assert.equal(info.kind, 'mp3'); assert.equal(info.sliceable, true);
    assert.ok(Math.abs(info.duration - 24) < 0.3, name + ' 長度：' + info.duration);
    for (const [s, d] of [[0, 5], [8, 6], [20, 30]]) {
      const out = await sliceAudio(src, info, s, d);
      assert.equal(out.ext, 'mp3');
      let o = 0, n = 0;
      for (;;) { const f = mp3Frame(out.bytes, o); if (!f) break; o += f.len; n++; }
      assert.equal(o, out.bytes.length, `${name} [${s}]：從頭到尾都是完整的音框`);
      assert.ok(n > 20);
      assert.ok(Math.abs(out.dur - Math.min(d, info.duration - s)) < 0.4, `${name} [${s}] 長度 ${out.dur}`);
      assert.equal(Buffer.from(out.bytes).includes(Buffer.from('Xing')) || Buffer.from(out.bytes).includes(Buffer.from('Info')), false);
      assert.ok(contains(bytes, out.bytes.subarray(0, 600)) > 0, '音框原封不動');
    }
  }
});

test('WAV：切出的小段降成 16kHz 單聲道，長度正確', async () => {
  const bytes = wav(7), src = counted(bytes);
  const info = await probeAudio(src);
  assert.equal(info.kind, 'wav'); assert.ok(Math.abs(info.duration - 7) < 0.001);
  const out = await sliceAudio(src, info, 2, 3);
  assert.equal(out.ext, 'wav'); assert.equal(out.bytes.length, 44 + 3 * 16000 * 2);
  const dv = new DataView(out.bytes.buffer);
  assert.equal(dv.getUint32(24, true), 16000); assert.equal(dv.getUint16(22, true), 1);
  let peak = 0; for (let i = 44; i < out.bytes.length; i += 2) peak = Math.max(peak, Math.abs(dv.getInt16(i, true)));
  assert.ok(peak > 5000 && peak <= 8000, '聲音還在：' + peak);
  const again = await probeAudio(bytesSource(out.bytes));
  assert.ok(Math.abs(again.duration - 3) < 0.001);
  assert.equal((await probeAudio(bytesSource(wav(1, { sr: 8000, ch: 1 })))).sliceable, true);
});

test('切不了的格式說清楚原因，不丟例外', async () => {
  const frag = await probeAudio(bytesSource(fx('seg-frag.mp4')));
  assert.equal(frag.sliceable, false); assert.match(frag.why, /分段式/);
  const webm = await probeAudio(bytesSource(Uint8Array.of(0x1a, 0x45, 0xdf, 0xa3, 1, 0, 0, 0, 0, 0, 0, 0x1f, 0x42, 0x86, 0x81, 1, 0, 0)));
  assert.equal(webm.sliceable, false); assert.match(webm.why, /WebM/);
  assert.equal((await probeAudio(bytesSource(new Uint8Array(64)))).sliceable, false);
  assert.equal((await probeAudio({ size: 100, read: async () => { throw new Error('斷線'); } })).sliceable, false);
  await assert.rejects(() => sliceAudio(bytesSource(new Uint8Array(64)), frag, 0, 5), /分段式/);
  assert.equal(SLICE_MAX_BYTES < 25 * 1024 * 1024, true);
});
