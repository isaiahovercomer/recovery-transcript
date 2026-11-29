import assert from 'node:assert/strict';
import { test } from 'node:test';
import { debounce, bindAutosave, flushAllDrafts, detachAllDrafts, setAutosaveErrorHandler } from '../../js/autosave.js';

function makeField(value) {
  const listeners = {};
  return {
    value,
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    removeEventListener(type, fn) { listeners[type] = (listeners[type] || []).filter(f => f !== fn); },
    dispatch(type) { for (const f of listeners[type] || []) f(); },
  };
}

test('debounce 在延遲內只執行最後一次，flush 可立即執行', async () => {
  const hits = [];
  const d = debounce(v => hits.push(v), 30);
  d(1); d(2); d(3);
  assert.deepEqual(hits, []);
  await new Promise(r => setTimeout(r, 50));
  assert.deepEqual(hits, [3]);
  d(4);
  d.flush(5);
  assert.deepEqual(hits, [3, 5]);
});

test('700ms 內快速切換段落，前一段草稿不會覆寫新段', async () => {
  const p = { stages: { para: ['一段原文', '二段原文'] } };
  let disk = structuredClone(p.stages);
  const el1 = makeField('一段原文');
  const stage = 'para', chunk = 0; // 綁定時固定捕捉，不讀後來變掉的外層索引
  const h1 = bindAutosave(el1, {
    write: v => { p.stages[stage] = p.stages[stage] || []; p.stages[stage][chunk] = v; },
    save: async () => { disk = structuredClone(p.stages); },
    delay: 700,
  });
  el1.value = '一段已改';
  el1.dispatch('input');
  // 700ms 內切到第 2 段：先 flush 舊草稿並解除監聽，再綁定新段
  await h1.flush();
  h1.detach();
  const el2 = makeField(p.stages.para[1]);
  const chunk2 = 1;
  const h2 = bindAutosave(el2, {
    write: v => { p.stages.para[chunk2] = v; },
    save: async () => { disk = structuredClone(p.stages); },
    delay: 700,
  });
  await new Promise(r => setTimeout(r, 750));
  assert.equal(p.stages.para[0], '一段已改');
  assert.equal(p.stages.para[1], '二段原文');
  assert.equal(disk.para[0], '一段已改');
  assert.equal(disk.para[1], '二段原文');
  h2.detach();
});

test('save() reject 時保持 dirty，下次 flush 會重試成功', async () => {
  const notes = [];
  setAutosaveErrorHandler(e => notes.push(e.message));
  let fails = 1, saves = 0;
  const disk = { v: 'orig' };
  const el = makeField('orig');
  const h = bindAutosave(el, {
    write: () => {},
    save: async () => {
      saves++;
      if (fails) { fails--; throw new Error('空間不夠'); }
      disk.v = el.value;
    },
    delay: 20,
  });
  el.value = 'new';
  await assert.rejects(() => h.flush(), /空間不夠/);
  assert.equal(h.dirty(), true);
  assert.equal(saves, 1);
  assert.equal(disk.v, 'orig');
  assert.ok(notes.includes('空間不夠'));
  await h.flush();
  assert.equal(h.dirty(), false);
  assert.equal(saves, 2);
  assert.equal(disk.v, 'new');
  h.detach();
  setAutosaveErrorHandler(null);
});

test('前次 save() 未完成時再打字，flushAllDrafts 最終落盤為最新值', async () => {
  let release;
  const gate = new Promise(r => { release = r; });
  let started;
  const firstStarted = new Promise(r => { started = r; });
  const mem = { v: 'orig' };
  const disk = { v: 'orig' };
  const snaps = [];
  const el = makeField('orig');
  const h = bindAutosave(el, {
    write: v => { mem.v = v; },
    save: async () => {
      const snap = mem.v; // 模擬開始交易時擷取的快照
      snaps.push(snap);
      if (snaps.length === 1) started();
      await gate;
      disk.v = snap;
    },
    delay: 40,
  });
  el.value = 'first';
  const first = h.flush();
  await firstStarted; // 確保第一次寫入已開始且快照為 first
  el.value = 'second';
  el.dispatch('input');
  const all = flushAllDrafts();
  release();
  await all;
  await first.catch(() => {});
  assert.equal(disk.v, 'second');
  assert.equal(h.dirty(), false);
  assert.ok(snaps.includes('first') && snaps.includes('second'), '應先寫 first 再補寫 second，不可略過最後一次');
  h.detach();
  detachAllDrafts();
});

test('0.30.26：文字框沒被改過，flush 不會把它的舊內容寫回記憶體（剛從後端載回來的那一段不會被蓋回去）；有改過的照舊寫入', async () => {
  const p = { stages: { para: ['這台原本的第一段'] } };
  let saves = 0;
  const el = makeField(p.stages.para[0]);
  const h = bindAutosave(el, { write: v => { p.stages.para[0] = v; }, save: async () => { saves++; }, delay: 700 });
  // 畫面畫好之後，背景從後端載回了較新的第一段（文字框裏還是舊的）
  p.stages.para[0] = '另一台裝置改過的第一段';
  await flushAllDrafts();   // 重畫之前會沖一次
  assert.equal(p.stages.para[0], '另一台裝置改過的第一段', '沒人動過文字框，就不能把舊字寫回去');
  assert.equal(saves, 0);
  assert.equal(h.dirty(), false);
  // 使用者真的打了字：照舊寫入並存檔
  el.value = '使用者在這台改的第一段';
  el.dispatch('input');
  await flushAllDrafts();
  assert.equal(p.stages.para[0], '使用者在這台改的第一段');
  assert.equal(saves, 1);
  h.detach();
});
