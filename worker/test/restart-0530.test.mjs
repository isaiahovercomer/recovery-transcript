import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canRestart, hasPrevTranscript, clearTranscript, restoreTranscript } from '../../js/transcript-restart.js';
import { mergeWork3, cellHashes } from '../../js/work-merge.js';
import { applyTone, corePara } from '../../js/stages-core.js';

const mk = () => ({ audio: { mode: 'whole', duration: 1200, chunks: [{ i: 0, start: 0, dur: 600 }, { i: 1, start: 600, dur: 600 }] },
  stages: { raw: ['甲', '乙'], para: ['甲。', '乙。'] }, corrections: [{ base: '甲', edits: [] }], quotes: [{ chunk: 0, spoken: 'x', status: 'accepted' }],
  flags: { raw0: 'a', rawAlert1: 'b', correct0: 'c', other: 'k' }, jobs: { raw0: { id: 1 }, raw1L: { id: 2 }, clean0: {} }, outline: { text: '綱要' },
  translation: { dir: 'zh2en', chunks: ['A'], total: 1 }, minutes: '記錄', analysis: { tags: [{ i: 1, c: 'def' }] } });

test('清除逐字稿：文字、校正、書報、標註、舊辨識工作清空；錄音、綱要、譯文、會議記錄留着，譯文標成過時', () => {
  const p = mk(); assert.equal(canRestart(p), true);
  clearTranscript(p, 5);
  assert.deepEqual(p.stages, {}); assert.deepEqual(p.quotes, []); assert.deepEqual(p.corrections, []); assert.equal(p.analysis, null);
  assert.deepEqual(Object.keys(p.jobs), ['clean0']); assert.deepEqual(p.flags, { other: 'k' });
  assert.equal(p.outline.text, '綱要'); assert.equal(p.minutes, '記錄'); assert.deepEqual(p.translation.chunks, ['A']); assert.equal(p.translation.stale, true);
  assert.equal(p.audio.chunks.length, 2); assert.equal(canRestart(p), false); assert.equal(hasPrevTranscript(p), true);
});
test('換回上一份：內容與分段時間原樣回來；新的那一份變成上一份，可以再換過來', () => {
  const p = mk(), old = mk();
  clearTranscript(p);
  p.audio.chunks = [{ i: 0, start: 0, dur: 1200 }]; p.stages = { raw: ['新'], para: ['新。'] };
  assert.equal(restoreTranscript(p), true);
  assert.deepEqual(p.stages, old.stages); assert.deepEqual(p.audio.chunks, old.audio.chunks); assert.deepEqual(p.quotes, old.quotes); assert.deepEqual(p.flags, old.flags); assert.deepEqual(p.analysis, old.analysis);
  assert.deepEqual(p.prevTranscript.stages.para, ['新。']);
  restoreTranscript(p); assert.deepEqual(p.stages.para, ['新。']); assert.equal(p.audio.chunks.length, 1);
});
test('只有文字、範例、後端處理中：不提供重新辨識', () => {
  const t = mk(); t.audio.mode = 'text'; assert.equal(canRestart(t), false);
  assert.equal(canRestart({ ...mk(), sample: true }), false); assert.equal(canRestart({ ...mk(), pipeline: { id: 1 } }), false); assert.equal(canRestart({ ...mk(), stages: {} }), false);
});
test('同步：這台清空、後端剛寫進新稿 → 用新稿；雲端沒變 → 保持清空；只是改前一步讓分段作廢的照舊算衝突', () => {
  const base = { stages: { raw: ['舊'], para: ['舊。'] } }, remoteBase = cellHashes(base);
  const a = mergeWork3({ local: { stages: {} }, base, remote: { stages: { raw: ['新'], para: ['新。'] } }, remoteBase });
  assert.equal(a.ok, true); assert.deepEqual(a.merged.stages.para, ['新。']); assert.deepEqual(a.merged.stages.raw, ['新']);
  const b = mergeWork3({ local: { stages: {} }, base, remote: base, remoteBase });
  assert.equal(b.ok, true); assert.ok(!(b.merged.stages && (b.merged.stages.para || []).some(Boolean)));
  const c = mergeWork3({ local: { stages: { raw: ['舊改'], para: [''] } }, base, remote: { stages: { raw: ['舊'], para: ['別人改。'] } }, remoteBase });
  assert.equal(c.ok, false);
});
test('語氣標點：只換句尾句號；經文引文不碰；驚歎號太多就不用；英文縮寫與多句的不碰', () => {
  const S = [{ t: '你愛主嗎。' }, { t: '主阿，我們愛你。」' }, { t: '~ 經文。', block: true }, { t: 'Do you love Him.' }, { t: 'He came. He saw.' }, { t: '他說了甚麼！' }];
  const r = applyTone(S, { ask: [1, 3, 4, 5, 6], exclaim: [2, 99, 'x'] }).map(s => s.t);
  assert.deepEqual(r, ['你愛主嗎？', '主阿，我們愛你！」', '~ 經文。', 'Do you love Him?', 'He came. He saw.', '他說了甚麼！']);
  const many = Array.from({ length: 10 }, () => ({ t: '話。' }));
  assert.ok(applyTone(many, { ask: [1], exclaim: [2, 3, 4, 5, 6] }).map(s => s.t).join('') === '話？' + '話。'.repeat(9));
});
test('分段：套上語氣標點仍通過核對；模型沒給 ask／exclaim（舊回覆）照舊', async () => {
  const p = { type: 'message', stages: { raw: ['弟兄們要起來。你在那裏。我們來讀經。'], clean: [], correct: [] }, flags: {} };
  const ai = data => ({ generateJSON: async () => ({ data }) });
  await corePara(p, 0, { ai: ai({ starts: [1, 3], ask: [2], exclaim: [1] }), cfg: { models: {} } });
  assert.equal(p.stages.para[0], '弟兄們要起來！你在那裏？\n\n我們來讀經。');
  await corePara(p, 0, { ai: ai({ starts: [1] }), cfg: { models: {} } });
  assert.equal(p.stages.para[0], '弟兄們要起來。你在那裏。我們來讀經。');
});
