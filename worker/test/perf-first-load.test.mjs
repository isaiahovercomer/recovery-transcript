import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { staticGraph, block } from '../scripts/gen-modulepreload.mjs';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
const app = readFileSync(join(ROOT, 'js/app.js'), 'utf8');
const collab = readFileSync(join(ROOT, 'js/auth.js'), 'utf8');

test('index.html 的 modulepreload 清單與 js/app.js 靜態 import 圖一致（node worker/scripts/gen-modulepreload.mjs --write 重新產生）', () => {
  const list = staticGraph();
  assert.ok(list.length > 50);
  assert.ok(html.includes(block(list)), 'modulepreload 清單過期了');
  for (const f of list) assert.ok(existsSync(join(ROOT, f)), f);
});

test('開頁提早連上後端；Service Worker 等頁面載完才註冊', () => {
  assert.ok(!/<link rel="modulepreload"/.test(html), '靜態 modulepreload 會拖慢第一次繪出，要等繪出後才加');
  assert.match(html, /requestAnimationFrame\(function \(\) \{ setTimeout\(go, 0\)/);
  assert.match(html, /<link rel="preconnect" href="https:\/\/recovery-transcript-api\.[^"]+" crossorigin>/);
  assert.match(html, /addEventListener\('load'[\s\S]{0,80}regSw/);
  assert.ok(!/^\s*navigator\.serviceWorker\.register\('sw\.js'\)/m.test(html));
});

test('啟動不再等網路才畫第一個畫面：有上次登入資料就先畫，/me 與補回聚會在背景', () => {
  const boot = app.slice(app.indexOf('0.40.1：開頁不再等網路'));
  assert.match(boot, /const cached = session\.get\(\) \? cachedUser\(\) : null/);
  assert.match(boot, /if \(cached\) \{[\s\S]*loadMe\(\)\.catch\(meFail\)/);
  assert.ok(boot.indexOf('await route()') > boot.indexOf('if (cached) {'));
  // 有上次登入資料時，route() 之前不能 await 網路
  const cachedBranch = boot.slice(boot.indexOf('if (cached) {'), boot.indexOf('} else {\n    try { await loadMe()'));
  assert.ok(!/await /.test(cachedBranch));
  assert.match(collab, /export function lineResumeKind/);
});

test('首頁先畫出來，公開協作區等後端回來再換掉', () => {
  assert.match(app, /const sharedP = publicSection\(\);[\s\S]{0,400}shared\.replaceWith\(sec\)/);
});

test('Worker：/me 與 /meetings 不再一個個循序查 D1', () => {
  const idx = readFileSync(join(ROOT, 'worker/src/index.js'), 'utf8');
  const me = idx.slice(idx.indexOf('async function meOf'), idx.indexOf('/* ---------------- 用量'));
  assert.match(me, /env\.DB\.batch\(\[/);
  assert.ok(!/await getSetting|await monthCost|await identitiesOf/.test(me));
  const mt = readFileSync(join(ROOT, 'worker/src/meetings.js'), 'utf8');
  assert.equal((mt.match(/const stepsMap = loadWorkProgressMap/g) || []).length, 2);
  const toml = readFileSync(join(ROOT, 'worker/wrangler.toml'), 'utf8');
  assert.match(toml, /\[placement\]\s*\nmode = "smart"/);
});
