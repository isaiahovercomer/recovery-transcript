import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isFileDrag, filesFromEvent, fileMatches, filterFiles, stillInside,
  bindDropZone, installDocumentDropGuard,
} from '../../js/drop-zone.js';

test('isFileDrag 辨識 Files 類型（含 contains／includes）', () => {
  assert.equal(isFileDrag({ dataTransfer: { types: ['Files'] } }), true);
  assert.equal(isFileDrag({ dataTransfer: { types: { contains: t => t === 'Files' } } }), true);
  assert.equal(isFileDrag({ dataTransfer: { types: ['text/plain'] } }), false);
  assert.equal(isFileDrag({}), false);
});

test('fileMatches 支援副檔名與 MIME 萬用字元', () => {
  assert.equal(fileMatches({ name: 'a.mp3', type: 'audio/mpeg' }, 'audio/*,.m4a'), true);
  assert.equal(fileMatches({ name: 'a.m4a', type: '' }, 'audio/*,.m4a'), true);
  assert.equal(fileMatches({ name: 'a.pdf', type: 'application/pdf' }, 'audio/*,.m4a'), false);
  assert.equal(fileMatches({ name: 'x.JPG', type: 'image/jpeg' }, 'image/*,.jpg'), true);
  assert.equal(fileMatches({ name: 'x.bin', type: '' }, ''), true);
});

test('filterFiles 分開可接受與略過的檔', () => {
  const a = { name: 'a.mp3', type: 'audio/mpeg' };
  const b = { name: 'b.png', type: 'image/png' };
  const r = filterFiles([a, b], 'audio/*,.mp3');
  assert.deepEqual(r.ok, [a]);
  assert.deepEqual(r.skipped, [b]);
});

test('filesFromEvent 讀 files 或 items', () => {
  const f = { name: 'a.mp3' };
  assert.deepEqual(filesFromEvent({ dataTransfer: { files: [f] } }), [f]);
  assert.deepEqual(filesFromEvent({ dataTransfer: { files: [], items: [{ kind: 'file', getAsFile: () => f }] } }), [f]);
  assert.deepEqual(filesFromEvent({ dataTransfer: { files: [], items: [{ kind: 'string' }] } }), []);
});

test('stillInside 進入子元素時不算離開', () => {
  const parent = { contains: n => n === child || n === parent };
  const child = {};
  assert.equal(stillInside(parent, child), true);
  assert.equal(stillInside(parent, parent), true);
  assert.equal(stillInside(parent, {}), false);
  assert.equal(stillInside(parent, null), false);
});

function fakeEl() {
  const listeners = new Map();
  const cls = new Set();
  const kids = [];
  const el = {
    listeners,
    classList: { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c) },
    contains: n => n === el || kids.includes(n),
    addEventListener: (t, fn) => { (listeners.get(t) || (listeners.set(t, []), listeners.get(t))).push(fn); },
    removeEventListener: (t, fn) => { const a = listeners.get(t); if (a) listeners.set(t, a.filter(x => x !== fn)); },
    fire(type, ev) { for (const fn of listeners.get(type) || []) fn(ev); },
  };
  el._kids = kids;
  return el;
}

function dragEv(files = [], { relatedTarget = null } = {}) {
  const ev = {
    prevented: false, stopped: false,
    preventDefault() { this.prevented = true; },
    stopPropagation() { this.stopped = true; },
    relatedTarget,
    dataTransfer: { types: files.length ? ['Files'] : [], files, dropEffect: 'none' },
  };
  return ev;
}

test('bindDropZone 攔截 dragover／drop、反白，並把檔案交給 onFiles', () => {
  const el = fakeEl();
  const got = [];
  bindDropZone(el, { onFiles: fs => got.push(fs), accept: 'audio/*,.mp3' });
  const over = dragEv([{ name: 'a.mp3', type: 'audio/mpeg' }]);
  el.fire('dragover', over);
  assert.equal(over.prevented, true);
  assert.equal(over.dataTransfer.dropEffect, 'copy');
  assert.equal(el.classList.contains('over'), true);
  const child = {};
  el.fire('dragleave', dragEv([], { relatedTarget: child }));
  // fake contains 不含 child，會取消反白；改測離開到外面
  el.fire('dragover', dragEv([{ name: 'a.mp3', type: 'audio/mpeg' }]));
  const leave = dragEv([], { relatedTarget: null });
  el.fire('dragleave', leave);
  assert.equal(el.classList.contains('over'), false);
  const drop = dragEv([{ name: 'a.mp3', type: 'audio/mpeg' }, { name: 'b.png', type: 'image/png' }]);
  el.fire('drop', drop);
  assert.equal(drop.prevented, true);
  assert.equal(got.length, 1);
  assert.equal(got[0].length, 1);
  assert.equal(got[0][0].name, 'a.mp3');
  assert.equal(el.classList.contains('over'), false);
});

test('bindDropZone 在 enabled 回傳 false 時仍攔截但不呼叫 onFiles', () => {
  const el = fakeEl();
  let n = 0;
  bindDropZone(el, { enabled: () => false, onFiles: () => { n++; } });
  const drop = dragEv([{ name: 'a.mp3', type: 'audio/mpeg' }]);
  el.fire('drop', drop);
  assert.equal(drop.prevented, true);
  assert.equal(n, 0);
});

test('installDocumentDropGuard 在捕捉階段擋下未對準的檔案拖放', () => {
  const listeners = [];
  const doc = {
    documentElement: { dataset: {} },
    addEventListener: (t, fn, opts) => listeners.push({ t, fn, opts }),
  };
  installDocumentDropGuard(doc);
  assert.equal(doc.documentElement.dataset.rtDropGuard, '1');
  const drop = listeners.find(x => x.t === 'drop');
  assert.equal(drop.opts, true);
  const ev = dragEv([{ name: 'a.mp3' }]);
  drop.fn(ev);
  assert.equal(ev.prevented, true);
  installDocumentDropGuard(doc);
  assert.equal(listeners.filter(x => x.t === 'drop').length, 1);
});
