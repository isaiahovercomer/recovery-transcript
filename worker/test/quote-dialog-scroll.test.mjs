import { readAppSource, readAdminSource } from './helpers/app-source.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = n => n === 'js/app.js' ? readAppSource() : n === 'js/admin.js' ? readAdminSource() : readFileSync(new URL('../../' + n, import.meta.url), 'utf8');
const css = read('css/app.css');
const app = read('js/app.js');
const ui = read('js/ui.js');

function decls(selector) {
  const out = [];
  const re = new RegExp('(^|[,\\s])' + selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}', 'g');
  let m;
  while ((m = re.exec(css))) out.push(m[2]);
  return out;
}

test('書報引用核對視窗：清單、對照、候選與文字框不自設卷軸', () => {
  const qlist = decls('.qlist').join('\n');
  assert.match(qlist, /display\s*:\s*flex/);
  assert.equal(/max-height\s*:\s*\d/.test(qlist), false, '.qlist 不可再設固定 max-height');
  assert.equal(/overflow\s*:\s*(auto|scroll)/.test(qlist), false, '.qlist 不可再設 overflow 卷軸');

  const small = decls('.diff.small').join('\n');
  assert.match(small, /overflow\s*:\s*visible/);
  assert.equal(/max-height\s*:\s*\d/.test(small), false);

  const cand = decls('.qcand-text').join('\n');
  assert.equal(/max-height\s*:\s*\d/.test(cand), false);
  assert.equal(/overflow\s*:\s*(auto|scroll)/.test(cand), false);

  const short = decls('.editor.short').join('\n');
  assert.match(short, /resize\s*:\s*none/);
  assert.match(short, /overflow\s*:\s*hidden/);
  assert.match(short, /field-sizing\s*:\s*content/);

  const modal = decls('.modal-body').join('\n');
  assert.match(modal, /overflow-y\s*:\s*auto/);
});

test('開頭說明收成一行，細節放在可展開的說明裏', () => {
  assert.match(app, /找到後請對照，按「採用」才會放進逐字稿；找不到可自己貼原文。/);
  assert.match(app, /details\.qhelp/);
  assert.match(app, /查詢方式說明/);
  const open = app.split('async function openQuotes')[1] || '';
  const call = (open.split('await modal')[1] || '').slice(0, 1800);
  assert.match(call, /p\.hint/);
  assert.equal(call.includes('後端會到屬靈書報') && call.includes('details.qhelp'), true);
  assert.match(ui, /export function autosizeTextarea/);
  assert.match(app, /autosizeTextarea\(own\)/);
});
