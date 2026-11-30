import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chunkBounds, DEFAULT_CHUNK_MIN, HARD_CUT_OVERLAP_SEC, planAudioEnhance } from '../../js/dsp.js';
import {
  filterAsrGlossary, detectTranscriptAnomaly, collapseRepeatLoops, sanitizeTranscript, auditRawChunks, findRepeatLoop,
} from '../../js/transcript-guard.js';
import { groqTextFromResult } from '../../js/transcript-guard.js';

const DUR = 59 * 60 + 8; // 59:08 實測音檔

test('舊的 25 分鐘上限會把 59:08 切成 3 段（對應實測切片）', () => {
  const { bounds } = chunkBounds(DUR, 25 * 60);
  assert.equal(bounds.length, 3);
  assert.ok(Math.abs(bounds[0].end - 25 * 60) < 1);
  assert.ok(Math.abs(bounds[1].end - 50 * 60) < 1);
  assert.ok(Math.abs(bounds[2].end - DUR) < 1);
});

test('改為約 8～10 分鐘後，59:08 約切成 6～8 段，硬切重疊 3 秒，單段不會過長', () => {
  const target = DEFAULT_CHUNK_MIN * 60;
  assert.equal(target, 9 * 60);
  const { bounds } = chunkBounds(DUR, target);
  assert.ok(bounds.length >= 6 && bounds.length <= 8, `實際 ${bounds.length} 段`);
  assert.equal(HARD_CUT_OVERLAP_SEC, 3);
  for (const b of bounds) {
    const dur = b.end - b.start;
    assert.ok(dur <= target * 1.25 + HARD_CUT_OVERLAP_SEC + 0.01, `段長 ${dur} 秒過長`);
    assert.ok(dur > 60, '不應切出過短的段');
    if (b.overlap) assert.equal(b.overlap, HARD_CUT_OVERLAP_SEC);
  }
});

test('小聲錄音（約 -26 dB）會溫和提高音量，且不會用最強制噪', () => {
  const quiet = planAudioEnhance({ noise: -40, speech: -26, snr: 14, hum: 0.2, clip: 0 });
  assert.ok(quiet.gainDb >= 8 && quiet.gainDb <= 12, `gainDb=${quiet.gainDb}`);
  assert.ok(quiet.pre.some(f => f.startsWith('volume=')), '應加入 volume 正規化');
  assert.ok(quiet.post.includes('alimiter=limit=0.95'));
  assert.ok(quiet.dfn <= 30, `dfn=${quiet.dfn} 不應是 100`);
  const loud = planAudioEnhance({ noise: -50, speech: -14, snr: 36, hum: 0.1, clip: 0 });
  assert.equal(loud.gainDb, 0);
  assert.ok(!loud.pre.some(f => f.startsWith('volume=')));
});

test('ASR 詞彙會去掉阿們、哈利路亞等易誘發重複的短語', () => {
  const out = filterAsrGlossary(['召會', '阿們', 'Amen', '哈利路亞', '神聖的經綸', ' amen ']);
  assert.deepEqual(out, ['召會', '神聖的經綸']);
});

test('「阿們。」連續重複會被偵測，並可收成兩次', () => {
  const loop = '弟兄們，我們來看這篇信息。' + '阿們。'.repeat(20);
  const found = detectTranscriptAnomaly(loop, 60);
  assert.ok(found, '應偵測到異常');
  assert.ok(found.reasons.some(r => r.type === 'loop'));
  assert.match(found.summary, /阿們/);
  const collapsed = collapseRepeatLoops(loop);
  assert.equal((collapsed.match(/阿們/g) || []).length, 2);
  assert.match(collapsed, /這篇信息/);
});

test('第 3 段那種每分鐘數千字的爆量與雜訊符號會被攔下來', () => {
  const text = '阿們。'.repeat(9700) + '@@@###***~~~';
  const found = detectTranscriptAnomaly(text, 10 * 60);
  assert.ok(found);
  assert.ok(found.reasons.some(r => r.type === 'tooFast'));
  assert.ok(found.rate > 450);
  assert.ok(found.reasons.some(r => r.type === 'loop'));
});

test('完整度審查：三段都是阿們迴圈時不可亮綠燈，並指出哪幾段異常', () => {
  const chunks = [
    { i: 0, dur: 25 * 60 },
    { i: 1, dur: 25 * 60 },
    { i: 2, dur: 10 * 60 },
  ];
  const raw = [
    '主，我們仰望你。' + '阿們。'.repeat(2200),
    '下一點。' + '阿們。'.repeat(1935),
    '阿們。'.repeat(9700) + '§§§',
  ];
  const r = auditRawChunks(chunks, raw);
  assert.equal(r.ok, false);
  assert.equal(r.anomalies.length, 3);
  assert.deepEqual(r.anomalies.map(a => a.i), [0, 1, 2]);
  assert.ok(r.anomalies.every(a => /重複/.test(a.summary)));
});

test('正常講速、無迴圈的段落不會被誤判', () => {
  const body = Array.from({ length: 40 }, (_, i) => `這是第 ${i + 1} 句正常的內容，講到神聖的經綸與召會的建造。`).join('');
  assert.equal(detectTranscriptAnomaly(body, 5 * 60), null);
  const r = auditRawChunks([{ i: 0, dur: 5 * 60 }], [body]);
  assert.equal(r.ok, true);
  assert.equal(r.anomalies.length, 0);
});

test('Groq verbose_json 會丟掉 compression_ratio 過高或無語音的段', () => {
  const d = {
    text: '你好阿們阿們阿們',
    segments: [
      { text: '你好', compression_ratio: 1.2, no_speech_prob: 0.1, avg_logprob: -0.2 },
      { text: '阿們阿們阿們', compression_ratio: 3.1, no_speech_prob: 0.2, avg_logprob: -0.3 },
      { text: '（噪音）', compression_ratio: 1.1, no_speech_prob: 0.9, avg_logprob: -1.2 },
    ],
  };
  assert.equal(groqTextFromResult(d), '你好');
});

test('findRepeatLoop 能處理沒有標點的連續短語', () => {
  const t = '開始' + '阿們'.repeat(12);
  const loop = findRepeatLoop(t);
  assert.ok(loop && loop.run >= 6);
  assert.match(loop.phrase, /阿們/);
});

test('0.30.36：只是字數偏少（長時間唱詩、禱告）不列為嚴重異常，只放進 thin', () => {
  const body = Array.from({ length: 12 }, (_, i) => `第 ${i + 1} 句正常的內容，講到神聖的經綸。`).join('');
  const r = auditRawChunks([{ i: 0, dur: 25 * 60 }], [body]);
  assert.equal(r.anomalies.length, 0);
  assert.equal(r.thin.length, 1);
  assert.equal(r.thin[0].i, 0);
});
