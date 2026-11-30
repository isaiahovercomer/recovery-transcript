import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  safeFileStem, parseZhInt, toZhInt, extractMessageNo,
  gatheringName, exportBasename, withExt, outlineSubject,
} from '../../js/filenames.js';

test('safeFileStem 清掉非法字元並修剪空白', () => {
  assert.equal(safeFileStem('  特會/第一篇:*?  '), '特會 第一篇');
  assert.equal(safeFileStem('a\\b:c*d?e"f<g>h|i'), 'a b c d e f g h i');
  assert.equal(safeFileStem('   ', '信息逐字稿'), '信息逐字稿');
  assert.equal(safeFileStem(''), '未命名');
});

test('parseZhInt／toZhInt 一到九十九', () => {
  assert.equal(parseZhInt('一'), 1);
  assert.equal(parseZhInt('十'), 10);
  assert.equal(parseZhInt('十二'), 12);
  assert.equal(parseZhInt('二十一'), 21);
  assert.equal(parseZhInt('99'), 99);
  assert.equal(toZhInt(1), '一');
  assert.equal(toZhInt(10), '十');
  assert.equal(toZhInt(12), '十二');
  assert.equal(toZhInt(21), '二十一');
});

test('extractMessageNo 從中英文名稱與綱要取篇數', () => {
  assert.deepEqual(extractMessageNo('2026感恩節特會 第一篇'), { n: 1, label: '第一篇' });
  assert.deepEqual(extractMessageNo('感恩節特會', '第二篇 神的經綸'), { n: 2, label: '第二篇' });
  assert.deepEqual(extractMessageNo('Thanksgiving Message Three'), { n: 3, label: '第三篇' });
  assert.deepEqual(extractMessageNo('Message 4'), { n: 4, label: '第四篇' });
  assert.equal(extractMessageNo('感恩節特會'), null);
});

test('信息模式：有篇數組成「名稱 第X篇信息逐字稿」，沒有篇數不加第X篇', () => {
  assert.equal(
    exportBasename({ name: '2026感恩節特會 第一篇', type: 'message' }, 'transcript'),
    '2026感恩節特會 第一篇信息逐字稿',
  );
  assert.equal(
    exportBasename({ name: '2026感恩節特會', type: 'message' }, 'transcript'),
    '2026感恩節特會 信息逐字稿',
  );
  assert.equal(
    exportBasename({ name: '', type: 'message' }, 'transcript'),
    '信息逐字稿',
  );
});

test('信息不重複拼接已有的「第X篇」或「信息逐字稿」', () => {
  assert.equal(
    exportBasename({ name: '2026感恩節特會 第一篇信息逐字稿', type: 'message' }, 'transcript'),
    '2026感恩節特會 第一篇信息逐字稿',
  );
  assert.equal(
    exportBasename({ name: '2026感恩節特會 第一篇', type: 'message' }, 'transcript'),
    '2026感恩節特會 第一篇信息逐字稿',
  );
});

test('翻譯稿加上（翻譯），錄音用信息錄音或錄音並可附日期', () => {
  assert.equal(
    exportBasename({ name: '特會 第一篇', type: 'message' }, 'translation'),
    '特會 第一篇信息逐字稿（翻譯）',
  );
  assert.equal(
    exportBasename({ name: '特會 第一篇', type: 'message' }, 'recording'),
    '特會 第一篇信息錄音',
  );
  assert.equal(
    exportBasename({ name: '特會', type: 'message', date: '2026-11-27' }, 'recording'),
    '特會 錄音 2026-11-27',
  );
  assert.equal(
    exportBasename({ name: '特會', type: 'message', date: '2026-11-27' }, 'recording').includes('信息錄音'),
    false,
  );
});

test('交通會議：會議記錄不重複，沒有名稱時退回預設', () => {
  assert.equal(
    exportBasename({ name: '照顧者事奉交通', type: 'meeting' }, 'minutes'),
    '照顧者事奉交通會議記錄',
  );
  assert.equal(
    exportBasename({ name: '照顧者事奉交通會議記錄', type: 'meeting' }, 'minutes'),
    '照顧者事奉交通會議記錄',
  );
  assert.equal(
    exportBasename({ name: '', type: 'meeting' }, 'minutes'),
    '會議記錄',
  );
  assert.equal(
    exportBasename({ name: '長老同工交通', type: 'meeting' }, 'transcript'),
    '長老同工交通會議逐字稿',
  );
});

test('合併稿、標註、歸納總結與逐字稿同一檔名；綱要仍用綱要字樣；withExt 加副檔名', () => {
  const p = { name: '2026感恩節特會 第一篇', type: 'message' };
  assert.equal(exportBasename(p, 'merged'), '2026感恩節特會 第一篇信息逐字稿');
  assert.equal(exportBasename(p, 'analysis'), '2026感恩節特會 第一篇信息逐字稿');
  assert.equal(exportBasename(p, 'summary'), '2026感恩節特會 第一篇信息逐字稿');
  assert.equal(exportBasename(p, 'transcript'), '2026感恩節特會 第一篇信息逐字稿');
  assert.equal(exportBasename(p, 'outline'), '2026感恩節特會 第一篇信息綱要');
  assert.equal(exportBasename(p, 'outlineVerses'), '2026感恩節特會 第一篇信息綱目附經文');
  assert.equal(withExt(exportBasename(p, 'analysis'), 'pdf'), '2026感恩節特會 第一篇信息逐字稿.pdf');
  assert.equal(gatheringName(p), '2026感恩節特會');
});

test('交通會議：合併、標註、歸納總結一律會議記錄；錄音與逐字稿除外', () => {
  const p = { name: '照顧者事奉交通', type: 'meeting' };
  assert.equal(exportBasename(p, 'merged'), '照顧者事奉交通會議記錄');
  assert.equal(exportBasename(p, 'analysis'), '照顧者事奉交通會議記錄');
  assert.equal(exportBasename(p, 'summary'), '照顧者事奉交通會議記錄');
  assert.equal(exportBasename(p, 'minutes'), '照顧者事奉交通會議記錄');
  assert.equal(exportBasename(p, 'transcript'), '照顧者事奉交通會議逐字稿');
  assert.equal(exportBasename(p, 'recording'), '照顧者事奉交通 錄音');
});

test('檔名清掉斜線等非法字元', () => {
  assert.equal(
    exportBasename({ name: '2026/感恩節:特會 第一篇', type: 'message' }, 'transcript'),
    '2026 感恩節 特會 第一篇信息逐字稿',
  );
});

test('0.30.36：工具頁的綱要名稱留空時，檔名用綱要裏的總題（不再出現「綱要 第一篇…」）', () => {
  assert.equal(outlineSubject('總題：神聖的分賜\n第一篇　享受基督'), '神聖的分賜');
  assert.equal(outlineSubject('第一篇'), '');
  assert.equal(exportBasename({ name: '', outline: { text: '總題：測試特會\n第一篇　享受基督' } }, 'outlineVerses'), '測試特會 第一篇信息綱目附經文');
  assert.equal(exportBasename({ name: '', outline: { text: '第一篇　享受基督' } }, 'outline'), '第一篇信息綱要');
  assert.equal(exportBasename({ name: '2026 秋季 第一篇', outline: { text: '總題：X' } }, 'outlineVerses'), '2026 秋季 第一篇信息綱目附經文');
});
