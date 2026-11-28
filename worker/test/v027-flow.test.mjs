// v0.27.0：空白段落不算完成、一鍵查全部逐一查並遇到限流會等
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasStageText, stageDoneCount } from '../../js/stages-core.js';
import { searchAllQuotes, bulkDefaultChoice } from '../../js/quote-sites.js';

test('空字串的逐字稿不算完成（完整度檢查不能說 10 段都有）', () => {
  assert.equal(hasStageText(''), false);
  assert.equal(hasStageText('  \n'), false);
  assert.equal(hasStageText(null), false);
  assert.equal(hasStageText('主'), true);
  const p = { stages: { raw: ['', '有字', '有字'], para: [undefined, '有字', null] } };
  assert.equal(stageDoneCount(p, 'raw', 3), 2);
  assert.equal(stageDoneCount(p, 'para', 3), 1);
});

test('一鍵查全部：一次一處、限流時等一下再查同一處、沒結果寫原因', async () => {
  const qs = [{ spoken: 'a' }, { spoken: 'b' }, { spoken: 'c' }];
  let calls = [], hit429 = false, inFlight = 0, maxFlight = 0;
  const search = async q => {
    inFlight++; maxFlight = Math.max(maxFlight, inFlight); calls.push(q.spoken);
    await new Promise(r => setTimeout(r, 1)); inFlight--;
    if (q.spoken === 'b' && !hit429) { hit429 = true; throw new Error('HTTP 429 太頻繁'); }
    if (q.spoken === 'c') return { candidates: [], sources: [] };
    return { candidates: [{ source: 's', text: '原文' + q.spoken, score: q.spoken === 'a' ? 0.9 : 0.3 }], sources: [] };
  };
  const prog = [];
  await searchAllQuotes(qs, { search, gapMs: 0, sleep: async () => {}, onProgress: (k, n) => prog.push(`${k}/${n}`) });
  assert.equal(maxFlight, 1);
  assert.deepEqual(calls, ['a', 'b', 'b', 'c']);
  assert.equal(bulkDefaultChoice(qs[0]), 'adopt');
  assert.equal(bulkDefaultChoice(qs[1]), 'keep', '吻合度低預設保留口述');
  assert.equal(bulkDefaultChoice(qs[2]), 'keep');
  assert.match(qs[2].bulkError, /沒有找到/);
  assert.equal(prog.at(-1), '3/3');
});
