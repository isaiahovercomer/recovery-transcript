import { readAppSource, readAdminSource } from './helpers/app-source.mjs';
import { FRONT, API } from './_version.mjs';
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { segmentSpeakers, nameFor, applySegmentSpeakers, normalizeMapping, unifyNames, mappingToSpeakers, minutesReplacements, applyToMinutes, mergeHints, speakerInput, speakerPrompt } from '../../js/speaker-map.js';
globalThis.location = { pathname: '/' };
const { fullText } = await import('../../js/audio.js');
const p = {audio:{chunks:[{},{}]}, stages:{raw:['@spk_1：舊','@spk_1：二'],para:['@spk_1：新\n@spk_2:話',null]}, speakers:{spk_1:'全球','0#spk_1':'甲','1#spk_1':'乙'}};
test('segment extraction and mapping preserve segment identities', () => { const s=segmentSpeakers(p); assert.equal(s[0].lines[0],'新'); assert.equal(nameFor(p,0,'spk_1'),'甲'); assert.match(applySegmentSpeakers(p,1,'@spk_1：二'),/乙/); assert.match(fullText(p),/甲：新/); assert.match(fullText(p),/乙：二/); assert.match(fullText({...p,speakers:{}}),/@spk_1：新/); });
test('normalization, replacements and hints', () => { const s=segmentSpeakers(p); const rows=normalizeMapping({speakers:[{seg:1,spk:'spk_1',name:'王'}]},s,{roster:['王弟兄']}); assert.equal(rows[0].name,'王弟兄'); assert.equal(rows.length,3); assert.equal(unifyNames(rows).summary.unknown,2); assert.equal(mappingToSpeakers(rows,p.speakers)['1#spk_1'],''); /* 0.35.0：有舊的全域對應時，清空存成空字串，不再退回舊名字 */ const r=minutesReplacements([{i:0,spk:'spk_1',name:'甲'},{i:1,spk:'spk_1',name:'乙'}],{}); assert.deepEqual(r.ambiguous,['spk_1']); assert.equal(applyToMinutes('spk_1 spk_10',[['spk_1','甲']]),'甲 spk_10'); const b={speakerHints:[{name:'甲',topics:['事'],cues:[]}]}; assert.deepEqual(mergeHints(b,[{name:'甲',topics:['事','工'],cues:[]}],[{name:'甲'}]).speakerHints[0].topics,['事','工']); assert.equal(b.speakerHints[0].topics.length,1); assert.match(speakerInput(s,{}),/第 1 段/); assert.match(speakerPrompt({}),/JSON/); });
test('extracts clipped samples from latest stage and counts all speech', () => { const x={audio:{chunks:[{}]},stages:{raw:['@a：old'],correct:['@a：'+'x'.repeat(120)+'\n@a:y\n@a:z\n@a:q']}}; const [s]=segmentSpeakers(x); assert.equal(s.lines.length,3); assert.equal(s.lines[0].length,100); assert.equal(s.chars,123); });
test('legacy mapping, normalization and line budget', () => { assert.match(fullText({...p,speakers:{spk_1:'王弟兄'}}),/@王弟兄：二/); const s=segmentSpeakers(p); const rows=normalizeMapping({speakers:[{seg:2,spk:'spk_1',name:' 李 ',confidence:'unexpected',why:'简'},{seg:9,spk:'spk_1',name:'忽略'}]},s,{roster:['李弟兄'],toTrad:x=>x.replace('简','簡')}); assert.equal(rows[2].name,'李弟兄'); assert.equal(rows[2].confidence,'low'); assert.equal(rows[2].why,'簡'); const input=speakerInput([{i:0,spk:'a',lines:['a'.repeat(100),'more']},{i:0,spk:'b',lines:['b'.repeat(100),'more']}],{maxChars:80}); assert.ok(input.length<=80); assert.match(input,/@a/); assert.match(input,/@b/); });
test('names unify, unique labels replace and hints are limited', () => { const u=unifyNames([{i:0,spk:'a',name:'Ａ 弟兄'},{i:1,spk:'b',name:'A弟兄'}]); assert.equal(u.summary.people.length,1); assert.equal(u.summary.people[0].segments,2); const r=minutesReplacements([{spk:'spk_1',name:'甲'}],{}); assert.deepEqual(r.replacements,[['spk_1','甲']]); assert.equal(applyToMinutes('@spk_1 spk_10',r.replacements),'甲 spk_10'); const result=mergeHints({},Array.from({length:50},(_,i)=>({name:'人'+i,topics:Array.from({length:10},(_,n)=>String(n).repeat(50)),cues:[]})),Array.from({length:50},(_,i)=>({name:'人'+i}))); assert.equal(result.speakerHints.length,40); assert.equal(result.speakerHints[0].topics.length,8); assert.equal(result.speakerHints[0].topics[0].length,40); });
test('prompt and integration contracts', async () => { const {readFileSync} = await import('node:fs'); const read = f => f === 'js/app.js' ? readAppSource() : f === 'js/admin.js' ? readAdminSource() : readFileSync(new URL('../../'+f, import.meta.url),'utf8'); const prompt=speakerPrompt({}); for (const phrase of ['同一人','不可編造','seg 從 1','"speakers"','"hints"']) assert.ok(prompt.includes(phrase)); assert.match(read('js/app.js'),/speakerEditor\(p/); for (const f of ['js/speaker-map.js','js/speaker-ui.js']) { assert.ok(read('sw.js').includes(f)); assert.doesNotMatch(read(f),/[\u{1F300}-\u{1FAFF}\u2600-\u27BF\u2020]/u); } for (const f of ['version.json','js/version.js','sw.js','index.html','page.html']) assert.ok(read(f).includes(FRONT)); assert.ok(read('worker/src/index.js').includes(`VERSION = '${API}'`)); });

test('發言者提示：列出名單與過去提示、說明每段標記各自獨立、只輸出 JSON；沒有名單時說明只能靠稱呼', () => {
  const s = speakerPrompt({ roster: ['陳弟兄｜北區｜主席', { name: '林弟兄', unit: '南區', role: '訓練中心' }], hints: [{ name: '林弟兄', topics: ['高峰訓練'], cues: ['自稱我是林弟兄'] }], templateName: '北區照顧者交通' });
  for (const k of ['「北區照顧者交通」', '陳弟兄｜北區｜主席', '林弟兄｜南區｜訓練中心', '林弟兄：常報告 高峰訓練；自稱我是林弟兄', '同一個標記在不同段可能是不同的人', '不可編造名字', 'seg 從 1 開始', '只輸出 JSON']) assert.ok(s.includes(k), k);
  assert.ok(speakerPrompt({}).includes('沒有名單'));
  assert.doesNotMatch(s, /[\u{1F300}-\u{1FAFF}\u2600-\u27BF\u271D\u2020]/u);
});

test('前台接線：import 在檔頭說明之後；額度用完在畫面內停下、不跳第二個視窗；保留舊的全部一起改', async () => {
  const { readFileSync } = await import('node:fs');
  const read = f => readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
  const app = read('js/app.js');
  assert.ok(app.startsWith('// 主恢復信息'));
  assert.match(readAppSource(), /全部段落一起改（舊方式）/);
  const ui = read('js/speaker-ui.js');
  assert.match(ui, /isQuotaStop\(e\)\) \{ stop\.textContent/);
  assert.match(ui, /canStartAi\(currentUser\(\)\)/);
  assert.match(ui, /記在範本裏，下次認得更準/);
  assert.match(read('js/audio.js'), /out\.push\(applySegmentSpeakers\(p, i, t\)\.trim\(\)\)/);
  assert.match(read('js/filenames.js'), /stem = \(title \|\| ''\) \+ '會議記錄'/);
});

test('0.35.0：清空某段的名字後，那段不再退回舊的全域對應', () => {
  const x = { audio: { chunks: [{}, {}] }, stages: {}, speakers: { spk_1: '王弟兄', '0#spk_1': '李弟兄' } };
  x.speakers = mappingToSpeakers([{ i: 0, spk: 'spk_1', name: '' }], x.speakers);
  assert.equal(nameFor(x, 0, 'spk_1'), '');
  assert.equal(nameFor(x, 1, 'spk_1'), '王弟兄');
  assert.equal(applySegmentSpeakers(x, 0, '@spk_1：好'), '@spk_1：好');
  const y = mappingToSpeakers([{ i: 0, spk: 'spk_2', name: '' }], {});
  assert.equal('0#spk_2' in y, false);
});

test('0.35.0：會議記錄只換「每一段都填了同一個名字」的標記；有段落沒填就保留原樣並列出來', () => {
  const r = minutesReplacements([{ i: 0, spk: 'spk_1', name: '王弟兄' }, { i: 1, spk: 'spk_1', name: '' }, { i: 0, spk: 'spk_2', name: '林弟兄' }, { i: 1, spk: 'spk_2', name: '林弟兄' }], {});
  assert.deepEqual(r.replacements, [['spk_2', '林弟兄']]);
  assert.deepEqual(r.unresolved, ['spk_1']);
  assert.equal(applyToMinutes('spk_1 說；spk_2 報告', r.replacements), 'spk_1 說；林弟兄 報告');
  const legacy = minutesReplacements([{ i: 0, spk: 'spk_2', name: '林弟兄' }], { spk_9: '陳弟兄', spk_2: '別人' });
  assert.deepEqual(legacy.replacements.sort(), [['spk_2', '林弟兄'], ['spk_9', '陳弟兄']].sort());
});
