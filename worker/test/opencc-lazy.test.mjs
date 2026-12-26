import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { dirname, resolve, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const read = f => readFileSync(resolve(root, f), 'utf8');

/** 一個入口靜態 import 得到的所有檔（含跨行的 import { … } from）。 */
function closure(entry) {
  const seen = [], todo = [entry];
  while (todo.length) {
    const f = todo.shift();
    if (seen.includes(f) || !existsSync(resolve(root, f))) continue;
    seen.push(f);
    const s = read(f);
    const specs = [...s.matchAll(/(?:^|\n)\s*(?:import|export)\b[^;'"`]*?\bfrom\s*['"](\.[^'"]+)['"]/g), ...s.matchAll(/(?:^|\n)\s*import\s*['"](\.[^'"]+)['"]/g)].map(m => m[1]);
    for (const x of specs) todo.push(normalize(join(dirname(f), x)).replace(/\\/g, '/'));
  }
  return seen;
}
const swFiles = () => [...read('sw.js').match(/const FILES = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]);

test('預先快取：首頁、公開頁、管理後台一開始就會載入的每一個檔都在 sw.js 的清單裏（更新後立刻斷網也開得起來）', () => {
  const files = new Set(swFiles());
  for (const entry of ['js/app.js', 'js/page.js', 'js/admin.js']) {
    const miss = closure(entry).filter(f => !files.has(f));
    assert.deepEqual(miss, [], `${entry} 會載入、但 sw.js 沒有預先快取：${miss.join('、')}`);
  }
  assert.ok(closure('js/feature-project.js').includes('js/flow-ui.js'), '跨行的 import 也要算到');
  for (const f of files) if (f !== './') assert.ok(existsSync(resolve(root, f)), `清單裏的 ${f} 不存在（少一個檔 SW 就裝不起來）`);
});

test('OpenCC 只在實際簡轉繁時載入：兩個 HTML、首頁與路由都不預載', () => {
  for (const f of ['index.html', 'page.html']) assert.doesNotMatch(read(f), /<script[^>]*opencc/i, f);
  const app = read('js/app.js');
  assert.match(app, /try \{ await route\(\); \} finally \{ firstScreenRendered\(\); \}/);
  assert.doesNotMatch(app, /loadOpenCC\(/);
  // OpenCC 放在不隨版本清掉的快取，只下載一次
  const sw = read('sw.js');
  assert.match(sw, /u\.pathname\.endsWith\('\/vendor\/opencc\.js'\)/);
  assert.ok(!swFiles().includes('vendor/opencc.js'), '不放進每版都重抓的外殼清單');
});

test('會做簡繁轉換的地方，動手前都先等 OpenCC 載好', () => {
  const USE = /\b(normalizeChinese|s2t|t2s)\(/;
  // 同步的小函式：只能經由右邊這些（已經會等的）非同步函式進來
  const SYNC_OK = { 'js/audio.js': ['txJob'], 'js/stages-core.js': ['finishRaw'], 'js/quote-sites.js': ['zhProbes', 'buildSearchRequest', 'convertCandidate'], 'js/text.js': ['normalizeChinese', 's2t', 't2s', 'missing'] };
  const bad = [];
  for (const f of ['js/app.js', ...readdirSync(resolve(root, 'js')).filter(f => /^feature-.*\.js$/.test(f)).map(f => 'js/' + f), 'js/speaker-ui.js', 'js/audio.js', 'js/source.js', 'js/stages-core.js', 'js/quote-sites.js', 'js/text.js', 'js/collab.js', 'js/public.js', 'js/tools.js', 'js/page.js']) {
    const lines = read(f).split('\n');
    let fn = null;   // 目前所在的最外層具名函式
    lines.forEach((line, i) => {
      const m = line.match(/^(?:export )?(async )?function\s+([A-Za-z0-9_]+)\s*\(/);
      if (m) fn = { name: m[2], async: !!m[1], start: i };
      if (!USE.test(line) || /^\s*(\/\/|\*|\/\*)/.test(line) || /^import |^export function (normalizeChinese|s2t|t2s)/.test(line)) return;
      if (/await loadOpenCC\(\)/.test(line)) return;                                 // 同一行先等了
      if (fn && (SYNC_OK[f] || []).includes(fn.name)) return;
      const waited = fn && lines.slice(fn.start, i).some(l => /await loadOpenCC\(\)/.test(l));
      if (!waited) bad.push(`${f}:${i + 1}（${fn ? fn.name : '最外層'}）`);
    });
  }
  assert.deepEqual(bad, [], '這些地方做簡繁轉換前沒有先 await loadOpenCC()：' + bad.join('、'));
  // 那幾個同步小函式的呼叫端
  const audio = read('js/audio.js'), qs = read('js/quote-sites.js');
  for (const name of ['finishTranslation', 'makeMinutes', 'submitAllRaw', 'stageRaw', 'startServerPipeline']) assert.match(audio, new RegExp(`async function ${name}\\([^\\n]*\\{\\n  await loadOpenCC\\(\\);`), name);
  assert.match(qs, /async function searchQuoteSites\([^\n]*\{\n  await loadOpenCC\(\);/);
  assert.match(read('js/stages-core.js'), /async function coreCorrect\([^\n]*\{\n  await loadOpenCC\(\);/);
});

test('還沒載到 OpenCC 就被呼叫：照原文放行，但不記住「不轉換」；載到之後就會轉', async () => {
  const saved = globalThis.OpenCC;
  try {
    delete globalThis.OpenCC;
    const t = await import('../../js/text.js?lazy=' + Date.now());
    assert.equal(t.s2t('简体字'), '简体字');
    assert.equal(t.t2s('繁體字'), '繁體字');
    assert.equal(await t.loadOpenCC(), false, '沒有 document（Node／Worker）又沒有 OpenCC 時回 false，不丟例外');
    globalThis.OpenCC = { Converter: ({ from, to }) => s => `${from}>${to}:${s}` };
    assert.equal(await t.loadOpenCC(), true);
    assert.equal(t.s2t('简体字'), 'cn>t:简体字', '之前放行過一次，現在仍然會轉');
    assert.equal(t.t2s('繁體字'), 't>cn:繁體字');
  } finally { if (saved) globalThis.OpenCC = saved; else delete globalThis.OpenCC; }
});
