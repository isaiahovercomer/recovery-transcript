import assert from 'node:assert/strict';
import { test } from 'node:test';
import { splitMessages } from '../../js/split.js';
import {
  normalizeGatheringKey, sameGathering, hasOutlineText, conferenceTitleFromPieces,
  projectNameFor, findMatchingProject, planOutlineDistribution, applyOutlinePlan,
  summarizeApplyResult, restoreMissingOwnerMeetings,
} from '../../js/outline-split.js';

const SIX = `總題：那靈與召會
第一篇
## 生命的供應
讀經：約翰福音一章
壹　神的經綸

第二篇
## 那靈的工作
讀經：約翰福音三章
壹　那靈

第三篇
## 召會的建造
壹　建造

第四篇
## 基督的身體
壹　身體

第五篇
## 新婦
壹　新婦

第六篇
## 新耶路撒冷
壹　聖城
`;

function memStore(initial = []) {
  let seq = 0;
  const data = initial.map(p => ({ ...p, outline: p.outline ? { ...p.outline } : { text: '' } }));
  return {
    data,
    list: async () => data.map(p => ({ ...p, outline: { ...(p.outline || { text: '' }) } })),
    async create({ name, date, type }) {
      const p = { id: 'n' + (++seq), name, date, type, outline: { text: '', lang: 'zh', withVerses: false } };
      data.push(p);
      return p;
    },
    async save(p) {
      const i = data.findIndex(x => x.id === p.id);
      if (i >= 0) data[i] = p;
      else data.push(p);
      return p;
    },
    async reload() {
      return data.map(p => ({ ...p, outline: { ...(p.outline || { text: '' }) } }));
    },
  };
}

test('分篇：中文第X篇與 Message Two／Message II 都能切開', () => {
  const parts = splitMessages(SIX);
  assert.equal(parts.length, 6);
  assert.match(parts[0].title, /第一篇/);
  assert.match(parts[1].text, /那靈的工作/);
  assert.match(parts[5].title, /第六篇/);

  const en = splitMessages('Message One\nLife\n\nMessage Two\nThe Spirit\n\nMessage Three\nThe Church\n');
  assert.equal(en.length, 3);
  assert.match(en[1].title, /Message Two/i);

  const rom = splitMessages('Message I\nLife\n\nMessage II\nThe Spirit\n\nMessage III\nThe Church\n');
  assert.equal(rom.length, 3);
  assert.match(rom[1].title, /Message II/i);
});

test('名稱模糊比對：忽略空白、全半形與常見異體', () => {
  assert.equal(sameGathering('2026 感恩節特會', '2026感恩節特會'), true);
  assert.equal(sameGathering('2026 感恩節特會', '２０２６感恩節特會'), true);
  assert.equal(sameGathering('臺灣福音聚會', '台湾福音聚會'), true);
  assert.ok(normalizeGatheringKey('2026 感恩節特會'));
  assert.equal(sameGathering('2026感恩節特會', '冬季訓練'), false);
  assert.equal(sameGathering('', '2026感恩節特會'), false);
});

test('從綱要總題取出特會名稱', () => {
  const parts = splitMessages(SIX);
  assert.equal(conferenceTitleFromPieces(parts), '那靈與召會');
});

test('已有綱要的同名同篇聚會會被略過，沒有綱要則填入，不存在則新開', async () => {
  const parts = splitMessages(SIX);
  const current = { id: 'cur', name: '2026 感恩節特會 第二篇', date: '2026-11-28', type: 'message', outline: { text: '' } };
  const first = { id: 'p1', name: '2026感恩節特會 第一篇', date: '2026-11-28', type: 'message', outline: { text: '舊的第一篇綱要' } };
  const thirdEmpty = { id: 'p3', name: '2026 感恩節特會 第三篇', date: '2026-11-28', type: 'message', outline: { text: '  ' } };
  const store = memStore([current, first, thirdEmpty]);
  const plan = planOutlineDistribution({ current, pieces: parts, list: await store.list() });
  assert.equal(plan.needPick, false);
  assert.equal(plan.currentN, 2);
  const byN = Object.fromEntries(plan.rows.map(r => [r.n, r]));
  assert.equal(byN[2].action, 'current');
  assert.equal(byN[1].action, 'skip');
  assert.equal(byN[1].checked, false);
  assert.equal(byN[3].action, 'fill');
  assert.equal(byN[4].action, 'create');
  assert.equal(byN[5].action, 'create');
  assert.equal(byN[6].action, 'create');

  const result = await applyOutlinePlan(plan, {
    current, list: await store.list(),
    createProject: d => store.create(d),
    saveProject: p => store.save(p),
  });
  assert.equal(result.current.label, '第二篇');
  assert.equal(result.skipped.length, 1);
  assert.equal(result.filled.length, 1);
  assert.equal(result.created.length, 3);
  assert.match(summarizeApplyResult(result), /本場已放入第二篇/);

  const reloaded = await store.reload();
  assert.match(reloaded.find(p => p.id === 'cur').outline.text, /那靈的工作/);
  assert.equal(reloaded.find(p => p.id === 'p1').outline.text, '舊的第一篇綱要');
  assert.match(reloaded.find(p => p.id === 'p3').outline.text, /召會的建造/);
  assert.ok(reloaded.some(p => p.name === '2026 感恩節特會 第四篇' && /基督的身體/.test(p.outline.text)));
  assert.ok(reloaded.some(p => p.name === '2026 感恩節特會 第六篇' && /新耶路撒冷/.test(p.outline.text)));
  assert.equal(reloaded.length, 6); // 本場 + 既有兩場 + 新開三場
});

test('名稱沒有篇數時 needPick，選定後才把對應篇放進本場', () => {
  const parts = splitMessages(SIX);
  const current = { id: 'cur', name: '2026感恩節特會', outline: { text: '' } };
  const plan0 = planOutlineDistribution({ current, pieces: parts, list: [current] });
  assert.equal(plan0.needPick, true);
  assert.ok(plan0.rows.every(r => r.action !== 'current'));
  const plan = planOutlineDistribution({ current, pieces: parts, list: [current], selectedN: 2 });
  assert.equal(plan.needPick, false);
  assert.equal(plan.rows.find(r => r.n === 2).action, 'current');
  assert.equal(projectNameFor('2026感恩節特會', 5), '2026感恩節特會 第五篇');
});

test('登入同步只補本機沒有的後端聚會，不刪、不覆蓋本機已有綱要', async () => {
  const local = [
    { id: 'p-local', name: '本機第二篇', outline: { text: '本機綱要' } },
    { id: 'p-link', name: '待連結', outline: { text: '已有文字' } },
  ];
  const store = memStore(local);
  const remote = [
    { id: 'srv-new', title: '雲端第三篇', date: '2026-11-01', type: 'message', public: false, mine: true },
    { id: 'srv-link', title: '後端名稱', localId: 'p-link', public: true, mine: true },
  ];
  const r = await restoreMissingOwnerMeetings({
    local: await store.list(),
    remote,
    createProject: d => store.create(d),
    saveProject: p => store.save(p),
  });
  assert.equal(r.added, 1);
  assert.equal(r.linked, 1);
  const after = await store.reload();
  const keep = after.find(p => p.id === 'p-local');
  assert.equal(keep.outline.text, '本機綱要');
  assert.equal(after.find(p => p.id === 'p-link').serverId, 'srv-link');
  assert.equal(after.find(p => p.id === 'p-link').outline.text, '已有文字');
  assert.ok(after.some(p => p.serverId === 'srv-new' && p.name === '雲端第三篇'));
  // 再跑一次不會重複開場
  const r2 = await restoreMissingOwnerMeetings({
    local: after,
    remote,
    createProject: d => store.create(d),
    saveProject: p => store.save(p),
  });
  assert.equal(r2.added, 0);
  assert.equal((await store.reload()).length, 3);
});

test('findMatchingProject 要篇數相同且特會名稱相符', () => {
  const list = [
    { id: 'a', name: '2026感恩節特會 第一篇', outline: { text: 'x' } },
    { id: 'b', name: '冬季訓練 第二篇', outline: { text: '' } },
  ];
  const hit = findMatchingProject(list, { gathering: '2026 感恩節特會', n: 1 });
  assert.equal(hit.id, 'a');
  assert.equal(findMatchingProject(list, { gathering: '2026 感恩節特會', n: 2 }), null);
  assert.equal(hasOutlineText(hit), true);
});

test('根因迴歸：新開場一定呼叫 save；雲端合併不刪本機、不覆蓋綱要', async () => {
  const parts = splitMessages(SIX);
  const current = { id: 'cur', name: '特會 第一篇', date: '2026-11-28', type: 'message', outline: { text: '' } };
  const localOnly = { id: 'priv', name: '只給自己參看的聚會', outline: { text: '本機私密綱要' } };
  const store = memStore([current, localOnly]);
  const saves = [];
  const origSave = store.save.bind(store);
  store.save = async p => { saves.push(p.id); return origSave(p); };
  const plan = planOutlineDistribution({ current, pieces: parts, list: await store.list() });
  await applyOutlinePlan(plan, {
    current, list: await store.list(),
    createProject: d => store.create(d),
    saveProject: p => store.save(p),
  });
  const afterCreate = await store.reload();
  assert.ok(afterCreate.length >= 6);
  assert.ok(saves.includes('cur'));
  assert.ok(afterCreate.every(p => saves.includes(p.id) || p.id === 'priv'));
  const remote = [{ id: 'srv-only', title: '後端補回的聚會', date: '2026-11-01', type: 'message', mine: true }];
  const r = await restoreMissingOwnerMeetings({
    local: afterCreate,
    remote,
    createProject: d => store.create(d),
    saveProject: p => store.save(p),
  });
  assert.equal(r.added, 1);
  const final = await store.reload();
  assert.equal(final.find(p => p.id === 'priv').outline.text, '本機私密綱要');
  assert.ok(final.some(p => p.name === '特會 第六篇' && /新耶路撒冷/.test(p.outline.text)));
  assert.ok(final.some(p => p.serverId === 'srv-only'));
});
