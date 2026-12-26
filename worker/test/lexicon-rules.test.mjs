// 0.48.7：主恢復用語庫與逐字稿規則（用戶以「第五篇信息」逐字稿 PDF 為例提出的規則）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyZhFixes, lexiconGlossary, LEX_ASR_ZH } from '../../js/ministry-lexicon.js';
import { ministryWording, MINISTRY_TERMS } from '../../js/text.js';
import { translateGlossary } from '../../js/translate-units.js';
import { markQuote } from '../../js/stages-core.js';
import { endsOpen, ITALIC_ON, ITALIC_OFF } from '../../js/doc.js';
import { keepOutlineEssentials } from '../../js/outline-parse.js';
import { outlineGuide } from '../../js/prompts.js';

test('哈利路亞一律改阿利路亞；經倫、分次、巴伯姊妹也改', () => {
  assert.equal(applyZhFixes('哈利路亞！神聖的分次與經倫'), '阿利路亞！神聖的分賜與經綸');
  assert.equal(ministryWording('哈利路亞，那位巴伯姊妹').text, '阿利路亞，那位和受恩姊妹');
});
test('英翻中固定譯法：identified→聯合、Hallelujah→阿利路亞，並帶進翻譯指示與辨識詞彙', () => {
  const g = translateGlossary('en2zh');
  assert.match(g, /identified＝聯合/); assert.match(g, /Hallelujah＝阿利路亞/); assert.match(g, /the processed Triune God＝經過過程的三一神/);
  assert.match(translateGlossary('zh2en'), /阿利路亞＝Hallelujah/);
  assert.ok(MINISTRY_TERMS.includes('和受恩') && MINISTRY_TERMS.includes('安那翰') && LEX_ASR_ZH.includes('蓋恩夫人'));
  assert.ok(lexiconGlossary('en2zh').length > 2000);
});
test('綱目優先：翻譯指示要求先採用綱目的說法（聯合不寫認同）', () => {
  const guide = outlineGuide('en2zh', '壹 我們與基督聯合——羅六3');
  assert.match(guide, /優先採用綱目的說法/); assert.match(guide, /聯合/);
});
test('引文：書報、詩歌原文加「」，引文與（出處）用斜體記號', () => {
  assert.equal(markQuote('我是一隻籠中小鳥', '大本詩歌524首'), `「${ITALIC_ON}我是一隻籠中小鳥${ITALIC_OFF}」${ITALIC_ON}（大本詩歌524首）${ITALIC_OFF}`);
  assert.equal(markQuote('某段原文', ''), `「${ITALIC_ON}某段原文${ITALIC_OFF}」`);
});
test('分段：前一段沒說完（停在破折號、逗號、沒有句號）就接起來', () => {
  const p = t => ({ runs: [{ t }] });
  assert.equal(endsOpen(p('他發覺還有另一個──')), true);
  assert.equal(endsOpen(p('這乃是看見我們與這位經過過程的三一神聯合的問題，')), true);
  assert.equal(endsOpen(p('我們活出基督徒的生活，不是')), true);
  assert.equal(endsOpen(p('這是一件親密的事。')), false);
  assert.equal(endsOpen(p('你喜歡嗎？')), false);
  assert.equal(endsOpen(p('他說：「好。」')), false);
});
test('綱目預覽：標題區之後保留讀經、讀經下的經節行與第壹大點以前的前言，標籤行刪掉', () => {
  const out = keepOutlineEssentials(`訓練名稱: 2026年十二月半年度訓練\n信徒（二）\n第五篇 他們的現在\n讀經：太二八19\n太28:19　所以你們要去\n綱要與經文\n這美好的過去，我們已經看過了。現在我們來看信徒的現在。\n壹 經過過程的三一神——羅八2：`);
  assert.match(out, /^# 2026年十二月半年度訓練\n總題：信徒（二）\n第五篇\n## 他們的現在\n讀經：/);
  assert.match(out, /這美好的過去/); assert.doesNotMatch(out, /綱要與經文/);
});

test('逐字稿的出處維持原來的藍色（不另外上暗紅），書報引文斜體', async () => {
  const { transRuns, parseTranscript } = await import('../../js/doc.js');
  const { settings } = await import('../../js/store.js');
  const verse = settings.get().colors.verse;
  const runs = transRuns(`保羅在羅馬八章作了發現，成為肉體在第三節，我給你們念詩歌第524首。林前六章十七節也是。${ITALIC_ON}我是一隻籠中小鳥${ITALIC_OFF}`, '#1F3A68');
  assert.ok(runs.every(r => r.color !== verse), '逐字稿不該有暗紅');
  assert.ok(runs.some(r => r.italic && r.t.includes('籠中小鳥')));
  assert.ok(!runs.some(r => /[\uE010\uE011]/.test(r.t)));
  // 沒說完的段落接起來
  const bl = parseTranscript('他發覺還有另一個──\n\n在他肉體裏運行。\n\n新的一段開始。');
  assert.equal(bl.filter(b => b.k === 'p').length, 2);
});

test('語料統計對照詞：只挑出現在原文的，用語庫已有的不重複', async () => {
  const { corpusGlossary, translateGlossary, loadCorpusTerms } = await import('../../js/translate-units.js');
  const { CORPUS_TERMS } = await import('../../js/corpus-terms.js');
  assert.equal(await loadCorpusTerms(), true);   // 0.50.0：前台翻譯時才載入語料
  assert.ok(CORPUS_TERMS.length > 1000);
  const g = corpusGlossary('zh2en', '我們要享受基督的寶座和耶和華的恩典，建造召會。');
  assert.match(g, /寶座＝throne/); assert.ok(!/召會＝/.test(g), '用語庫已有的不重複');
  const g2 = corpusGlossary('en2zh', 'We sit on the throne and enjoy the riches.');
  assert.match(g2, /throne＝寶座/);
  assert.equal(corpusGlossary('zh2en', ''), '');
  assert.ok(translateGlossary('zh2en', '寶座').includes('throne'));
  assert.ok(corpusGlossary('zh2en', CORPUS_TERMS.map(t => t[0]).join('')).split('；').length <= 83, '最多 80 筆');
});

test('綱要預覽：已存在編輯器裡的文字（不是剛貼上）也清掉 tags、關鍵字行與重複標題', async () => {
  const { keepOutlineEssentials } = await import('../../js/outline-parse.js');
  const out = keepOutlineEssentials(`訓練名稱: 2026年十二月半年度訓練\n主題: 信徒（二）\n篇數: 第八篇\n篇題: 十字架上的基督\ntags:半年度訓練\n信徒\n十字架\n信徒（二）\n第八篇 十字架上的基督\n讀經：西二13~15\n壹、基督的十字架——西二13~15：`);
  assert.doesNotMatch(out, /tags|關鍵|^十字架$/m);
  assert.match(out, /^# 2026年十二月半年度訓練\n總題：信徒（二）\n第八篇\n## 十字架上的基督\n讀經：/);
});

test('重複貼上偵測：整段內容出現兩次只留第一次；講者真的重複的短句不動', async () => {
  const { dedupeBlocks } = await import('../../js/dedupe.js');
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const pool = Array.from({ length: 600 }, (_, k) => String.fromCharCode(0x4e00 + k * 3));
  const para = () => Array.from({ length: 6 }, () => Array.from({ length: 45 }, () => pool[Math.floor(rnd() * 600)]).join('')).join('，') + '。';
  const body = Array.from({ length: 8 }, () => para()).join('\n\n');
  const doubled = body + '\n\n' + body;
  const r = dedupeBlocks(doubled);
  assert.equal(r.text, body);
  assert.ok(r.removed.length >= 1 && r.removedChars > 300);
  // 沒重複就原樣
  assert.equal(dedupeBlocks(body).text, body);
  // 短而重複（阿們、一節經文念兩次）不動
  const small = '主耶穌是我們的生命。\n\n阿們。\n\n阿們。\n\n主耶穌是我們的生命。';
  assert.equal(dedupeBlocks(small).text, small);
});

test('書報出處：講者沒說要讀、沒說書名篇次就不放出處', async () => {
  const { explicitCue } = await import('../../js/stages-core.js');
  const spoken = '神的救贖是基督的血帶進生機的救恩';
  assert.equal(explicitCue(`我們來看這一段。${spoken}。`, spoken, ['新約總論']), true);
  assert.equal(explicitCue(`新約總論第392篇說，${spoken}。`, spoken, ['新約總論']), true);
  assert.equal(explicitCue(`所以我們知道，${spoken}，阿們。`, spoken, ['新約總論']), false);
});

test('經文行懸掛縮排：切出標籤與本文', async () => {
  const { verseLineSplit, labelEm } = await import('../../js/doc.js');
  const a = verseLineSplit('羅5:17　若因一人的過犯，死就藉著這一人作了王');
  assert.equal(a.label, '羅5:17'); assert.match(a.body, /^若因一人/);
  assert.equal(verseLineSplit('這是一般的句子，沒有標籤'), null);
  assert.ok(labelEm('羅5:17') > 2);
});

test('「引文」（書報出處）沒有標記也一律斜體', async () => {
  const { transRuns } = await import('../../js/doc.js');
  const runs = transRuns('他說「基督是我們的生命與一切」（新約總論，第392篇）這是很大的事。', '#1F3A68');
  assert.ok(runs.some(r => r.italic && r.t.includes('基督是我們的生命')));
  assert.ok(runs.some(r => r.italic && r.t.includes('第392篇')));
});

test('綱目預覽：前言只留像一段話的文字，出處清單與 <u> 殘留不留', () => {
  const out = keepOutlineEssentials(`# 訓練\n總題：信徒\n第七篇\n## 救贖\n讀經：羅三24\n羅三24～25，弗一7，西一14\n羅3:24 但因神的恩典，<u>藉著救贖</u>\n一大點講到神的福音\n這是真正的前言，講到神的救贖。\n壹 神的福音——羅一1：`);
  assert.doesNotMatch(out, /<u>|一大點講到|羅三24～25/);
  assert.match(out, /真正的前言/);
});

test('0.48.7 去重：夾在重複段之間、只出現一次的句子一定留下', async () => {
  const { dedupeBlocks } = await import('../../js/dedupe.js');
  let seed = 11; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const sent = () => Array.from({ length: 40 }, () => String.fromCharCode(0x4e00 + Math.floor(rnd() * 3000))).join('') + '。';
  const body = Array.from({ length: 30 }, sent);
  const only = ['這一句只有第二次才講到而且很要緊。', sent(), '好麼？'];
  const second = [...body.slice(0, 10), only[0], ...body.slice(10, 20), only[1], ...body.slice(20), only[2]];
  const r = dedupeBlocks(body.join('') + '\n\n' + second.join(''));
  for (const x of only) assert.ok(r.text.includes(x), x);
  for (const x of body) assert.equal(r.text.split(x).length - 1, 1);
  // 講者再念一次約 400 字：不動
  const read = body.slice(0, 10).join(''); const t = body.join('') + '\n\n我們再念一次：' + read + only[1];
  assert.equal(dedupeBlocks(t).text, t);
});

test('0.48.7 顏色：讀經行黑色、逐字稿裏的經文藍色，只有附經文暗紅', async () => {
  const { parseTranscript, parseOutline } = await import('../../js/doc.js');
  const { settings } = await import('../../js/store.js');
  const c = settings.get().colors;
  assert.ok(parseTranscript('~ 賊來了，無非是要偷竊').every(b => b.runs.every(r => r.color === c.transcript)));
  const o = parseOutline('讀經：約十10\n約10:10　賊來了，無非是要偷竊\n壹　基督來──約十10。');
  assert.ok(o.filter(b => b.k === 'reading').every(b => b.runs.every(r => !r.color)));
  assert.ok(o.filter(b => b.k === 'verses').every(b => b.runs.every(r => r.color === c.verse)));
});

test('0.48.7 譯文重複的根因：整份存成一段後，不可以再把後端各段接進來', async () => {
  const { beginUnitTranslation, writeTranslationUnit, countFilled } = await import('../../js/translate-units.js');
  const { translationText, applyPastedTranslation, textSig, repairTranslationRepeats } = await import('../../js/merge-source.js');
  const { pickRemoteToAdopt, newRemoteDone } = await import('../../js/translate-remote.js');
  const src = Array.from({ length: 60 }, (_, i) => `Paragraph ${i} ` + 'the Lord is our life and our righteousness in this age. '.repeat(16)).join('\n\n');
  const p = { translation: null };
  const info = beginUnitTranslation(p, 'en2zh', src, { maxChars: 9000 });
  assert.ok(info.total >= 5);
  const zh = i => `第${i}單位的譯文。` + Array.from({ length: 60 }, (_, k) => `這是第${i}單位的第${k}句，內容各不相同。`).join('');
  info.units.forEach((_, i) => writeTranslationUnit(p, i, zh(i), { total: info.total }));
  const clean = translationText(p);
  // 分段完成的譯文：後端流程還在，也不該再接（段數已滿）
  const pl = { id: 'x', dir: 'en2zh', status: 'done', done: info.total, meta: { sourceHash: textSig(src.trim()), total: info.total, maxChars: 9000 } };
  assert.equal(pickRemoteToAdopt([pl], { localSig: textSig(src.trim()), dir: 'en2zh', haveDone: countFilled(p.translation.chunks, p.translation.total), total: p.translation.total }), null);
  // 存成整份一段（舊版譯文框自動儲存做的事）之後：不接、寫入也被擋下
  applyPastedTranslation(p, clean, 'en2zh', src);
  const tr = p.translation;
  assert.equal(pickRemoteToAdopt([pl], { localSig: textSig(src.trim()), dir: 'en2zh', haveDone: countFilled(tr.chunks, tr.total), total: tr.total, pasted: true }), null);
  const view = { status: 'done', chunks: info.units.map((_, i) => ({ i, stage: 'done', data: { out: zh(i), fin: zh(i) } })) };
  for (const c of newRemoteDone(view, new Set([0]))) writeTranslationUnit(p, c.i, c.fin, { total: info.total });
  assert.equal(translationText(p), clean);
  // 還沒有譯文、或同一份翻到一半：照常接
  assert.ok(pickRemoteToAdopt([pl], { localSig: textSig(src.trim()), dir: 'en2zh', haveDone: 0, total: 0 }));
  assert.ok(pickRemoteToAdopt([pl], { localSig: textSig(src.trim()), dir: 'en2zh', haveDone: 2, total: info.total }));

  // 舊資料的修復：[第一段][其餘][其餘] 與 [第一段][二三][二三][四五]
  const u = info.units.map((_, i) => zh(i));
  const bad7 = { translation: { dir: 'en2zh', chunks: [[u.join('\n\n'), ...u.slice(1)].join('\n\n')], status: 'done', total: 1, pasted: true } };
  assert.ok(repairTranslationRepeats(bad7) > 300);
  assert.equal(bad7.translation.chunks[0].replace(/\s+/g, ''), u.join('').replace(/\s+/g, ''));
  const bad5 = { translation: { dir: 'en2zh', chunks: [[u[0], u[1], u[2], u[1], u[2], u[3], u[4]].join('\n\n')], status: 'done', total: 1, pasted: true } };
  assert.ok(repairTranslationRepeats(bad5) > 300);
  assert.equal(bad5.translation.chunks[0].replace(/\s+/g, ''), u.slice(0, 5).join('').replace(/\s+/g, ''));
  // 沒有重複的不動；講者把一句話講兩次（短）也不動
  const ok = { translation: { dir: 'en2zh', chunks: [u.join('\n\n') + '\n\n阿們。阿們。主耶穌我愛你。主耶穌我愛你。'], status: 'done', total: 1, pasted: true } };
  const before = ok.translation.chunks[0];
  assert.equal(repairTranslationRepeats(ok), 0); assert.equal(ok.translation.chunks[0], before);
});

test('1.40.0 翻譯流程：譯文已寫進聚會的不再列出', async () => {
  const { readFileSync } = await import('node:fs');
  const s = readFileSync(new URL('../src/translate-run.js', import.meta.url), 'utf8');
  assert.match(s, /spec\.inMeeting && r\.status !== 'running'\) continue/);
  assert.match(s, /json_set\(spec, '\$\.inMeeting', 1\)/);
});

test('0.49.1 固定用語：擘餅聚會、複合的靈、人名；已翻好的稿也改', async () => {
  const L = await import('../../js/ministry-lexicon.js');
  const { repairTranslationWording } = await import('../../js/merge-source.js');
  const { translateGlossary } = await import('../../js/translate-units.js');
  const g = translateGlossary('en2zh', "the Lord's table meeting");
  assert.match(g, /the Lord's table meeting＝擘餅聚會/); assert.match(g, /the compound Spirit＝複合的靈/); assert.doesNotMatch(g, /＝主桌(?!子)/);
  assert.match(translateGlossary('zh2en', '擘餅聚會'), /擘餅聚會＝the Lord's table meeting/);
  assert.equal(L.applyZhFixes('我盼望在下一次的主桌聚會，以及主的桌子聚會'), '我盼望在下一次的擘餅聚會，以及擘餅聚會');
  assert.equal(L.applyZhFixes('在主桌上；主桌子的表記'), '在主的桌子上；主桌子的表記');
  assert.deepEqual(L.applySourceFixes(['the compound Spirit', 'our mingled spirit'], ['調和的靈', '調和的靈']), ['複合的靈', '調和的靈']);
  assert.equal(L.applyZhFixes('那調和的膏油所豫表的調和的靈；我們調和的靈'), '那複合的膏油所豫表的複合的靈；我們調和的靈');
  const p = { translation: { dir: 'en2zh', chunks: ['來到桌子聚會'] } };
  assert.equal(repairTranslationWording(p), 1); assert.equal(p.translation.chunks[0], '來到擘餅聚會'); assert.equal(repairTranslationWording(p), 0);
});

test('0.49.1 防呆：用語庫每一條都要和歷年特會中英綱要對得上（防止憑印象寫錯）', async () => {
  const { readFileSync } = await import('node:fs'); const { gunzipSync } = await import('node:zlib');
  const { LEX } = await import('../../js/ministry-lexicon.js');
  const n = s => s.replace(/[\s,，的之]/g, '');
  const rows = gunzipSync(readFileSync(new URL('../../data/corpus/outline-pairs.jsonl.gz', import.meta.url))).toString().trim().split('\n').map(l => JSON.parse(l))
    .filter(r => r.zh.length < 260 && r.en.length < 900).map(r => ({ zh: n(r.zh), en: r.en.toLowerCase().replace(/’/g, "'") }));
  const skip = new Set(['John', 'Watchman Nee', 'Brother Watchman Nee', 'Morning Revival']);   // 出處用簡稱，或掃描把「柝」「興」認錯
  const bad = [];
  for (const [en, zh] of LEX) {
    if (skip.has(en)) continue;
    const re = new RegExp('(^|[^a-z])' + en.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z]|$)');
    const hit = rows.filter(r => re.test(r.en)); if (hit.length < 10) continue;
    const want = n(zh).split('…').pop().replace(/^與/, '');
    const rate = hit.filter(r => r.zh.includes(want)).length / hit.length;
    if (rate < 0.15) bad.push(`${en}＝${zh}（${hit.length} 例只有 ${Math.round(rate * 100)}%）`);
  }
  assert.deepEqual(bad, []);
});

test('0.49.1 綱目：螢光筆記號 ==…== 不留在排版裏', () => {
  const out = keepOutlineEssentials('總題：救贖\n第七篇\n讀經：弗一7\n伍 神救贖我們，相信的罪人==罪得洗淨==，相信的罪人==與神和好==，不再作仇敵==');
  assert.doesNotMatch(out, /=/); assert.match(out, /罪人罪得洗淨，相信的罪人與神和好/);
});
