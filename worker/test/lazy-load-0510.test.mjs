import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

function closure(entry) {
  const seen = new Set(), todo = [entry];
  while (todo.length) {
    const f = todo.pop();
    if (seen.has(f) || !fs.existsSync(path.join(root, f))) continue;
    seen.add(f);
    const s = read(f);
    const specs = [
      ...s.matchAll(/(?:^|\n)\s*(?:import|export)\b[^;'"`]*?\bfrom\s*['"](\.[^'"]+)['"]/g),
      ...s.matchAll(/(?:^|\n)\s*import\s*['"](\.[^'"]+)['"]/g),
    ].map(m => m[1]);
    for (const x of specs) todo.push(path.posix.normalize(path.posix.join(path.posix.dirname(f), x)));
  }
  return seen;
}

test('0.51.0 首頁啟動核心不靜態載入步驟、後台、匯出、音訊或設定模組', async () => {
  const initial = closure('js/app.js');
  const lazy = fs.readdirSync(path.join(root, 'js')).filter(f => /^feature-.*\.js$/.test(f) && f !== 'feature-loader.js').map(f => 'js/' + f);
  for (const f of [...lazy, 'js/export.js', 'js/pdf-export.js', 'js/admin.js', 'js/admin-meetings.js', 'js/audio.js', 'js/recorder.js', 'vendor/opencc.js']) {
    assert.ok(!initial.has(f), f + ' 不應在首頁靜態載入');
  }
  const r = await build({
    absWorkingDir: root, entryPoints: ['js/app.js'], outdir: path.join(root, 'unused-test-output'),
    bundle: true, splitting: true, format: 'esm', write: false, metafile: true, external: ['../vendor/*'], logLevel: 'silent',
  });
  const outputs = r.metafile.outputs;
  const entry = Object.keys(outputs).find(k => outputs[k].entryPoint === 'js/app.js');
  const seen = new Set();
  const walk = k => {
    if (seen.has(k) || !outputs[k]) return;
    seen.add(k);
    for (const i of outputs[k].imports) if (i.kind === 'import-statement') walk(i.path);
  };
  walk(entry);
  const inputs = new Set([...seen].flatMap(k => Object.entries(outputs[k].inputs).filter(([, v]) => v.bytesInOutput > 0).map(([f]) => f)));
  for (const f of [...lazy, 'js/export.js', 'js/admin-meetings.js']) assert.ok(!inputs.has(f), '打包後首頁仍包含 ' + f);
  const bytes = [...seen].reduce((n, k) => n + outputs[k].bytes, 0);
  assert.ok(bytes < 300000, '啟動核心未壓縮大小 ' + bytes);
});

test('0.51.0 所有按需模組都在 Service Worker 快取，OpenCC 不預先快取', () => {
  const sw = read('sw.js');
  const files = [...sw.match(/const FILES = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
  const all = fs.readdirSync(path.join(root, 'js')).filter(f => f.endsWith('.js'));
  for (const f of all.filter(f => /^(feature-|admin-meetings|export-lazy|collab-home|runtime-state)/.test(f))) assert.ok(files.includes('js/' + f), f);
  assert.ok(!files.some(f => f.includes('opencc')));
  assert.equal(new Set(files).size, files.length, '快取清單不可重複');
  assert.match(read('js/admin.js'), /import\('\.\/admin-meetings\.js'\)/);
  assert.match(read('js/admin.js'), /import\('\.\/admin-lessons\.js'\)/);
  assert.match(read('js/export-lazy.js'), /import\('\.\/export\.js'\)/);
});

test('0.51.0 功能模組：載入前不下載、同時請求只載一次、失敗後可重試', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-lazy-'));
  try {
    const loader = read('js/feature-loader.js');
    fs.writeFileSync(path.join(dir, 'feature-loader.mjs'), loader);
    // 用同一個 loader，把相對路徑改成暫存模組
    const names = [...loader.matchAll(/import\('\.\/([\w-]+)\.js'\)/g)].map(m => m[1]);
    assert.ok(names.length >= 10);
    fs.writeFileSync(path.join(dir, 'feature-loader.mjs'), loader.replace(/\.js'\)/g, ".mjs')"));
    globalThis.__lazyCounts = {};
    for (const n of new Set(names)) {
      if (n === 'feature-settings') continue;
      fs.writeFileSync(path.join(dir, n + '.mjs'), `globalThis.__lazyCounts[${JSON.stringify(n)}] = (globalThis.__lazyCounts[${JSON.stringify(n)}] || 0) + 1; export const name = ${JSON.stringify(n)};`);
    }
    const m = await import(pathToFileURL(path.join(dir, 'feature-loader.mjs')).href);
    assert.deepEqual(globalThis.__lazyCounts, {});
    const a = m.loadFeature('help'), b = m.loadFeature('help');
    assert.equal(a, b);
    assert.equal((await a).name, 'feature-help');
    assert.deepEqual(globalThis.__lazyCounts, { 'feature-help': 1 });
    await m.loadFeature('audio');
    assert.equal(globalThis.__lazyCounts['feature-sync'], 1);
    await assert.rejects(m.loadFeature('settings'));
    fs.writeFileSync(path.join(dir, 'feature-settings.mjs'), "export const name = 'settings';");
    assert.equal((await m.loadFeature('settings')).name, 'settings');
    await assert.rejects(m.loadFeature('unknown'), /未知的功能模組/);
  } finally {
    delete globalThis.__lazyCounts;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('0.51.0 OpenCC：匯入時不抓字典，第一次轉換才抓一次；失敗可重試，真實字典保留白名單', async () => {
  const saved = { document: globalThis.document, OpenCC: globalThis.OpenCC };
  const scripts = [];
  try {
    delete globalThis.OpenCC;
    globalThis.document = {
      createElement: () => ({ remove() {} }),
      head: { appendChild(s) { scripts.push(s); } },
    };
    const t = await import('../../js/text.js?regression-0510');
    assert.equal(scripts.length, 0);
    const warn = console.warn;
    console.warn = () => {};
    try {
      const first = t.loadOpenCC();
      assert.equal(scripts.length, 1);
      scripts[0].onerror();
      assert.equal(await first, false);
    } finally { console.warn = warn; }
    const p1 = t.loadOpenCC(), p2 = t.loadOpenCC();
    assert.equal(p1, p2);
    assert.equal(scripts.length, 2);
    assert.match(scripts[1].src, /\/vendor\/opencc\.js$/);
    const ctx = {};
    vm.createContext(ctx);
    vm.runInContext(read('vendor/opencc.js'), ctx);
    globalThis.OpenCC = ctx.OpenCC;
    scripts[1].onload();
    assert.equal(await p1, true);
    assert.equal(t.normalizeChinese('我们今天要学习圣经', { wording: false }), '我們今天要學習聖經');
    assert.equal(t.s2t('報名表、點名表、和弦、稽核'), '報名表、點名表、和弦、稽核');
    assert.equal(t.s2t('这是只猫'), '這是隻貓');
    assert.equal(t.t2s('聖經'), '圣经');
    await t.loadOpenCC();
    assert.equal(scripts.length, 2);
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete globalThis[k]; else globalThis[k] = v; }
  }
});

test('0.51.0 範本編輯頁開啟時不預載 OpenCC，新增樣本、產生、試產與儲存前才載入', () => {
  const s = read('js/templates-page.js');
  const start = s.indexOf('async function viewBuilder');
  const end = s.indexOf('const sampleList', start);
  assert.ok(start >= 0 && end > start);
  assert.doesNotMatch(s.slice(start, end), /loadOpenCC\(/);
  assert.match(s, /async function doSave\(\) \{\n\s+await loadOpenCC\(\);/);
  assert.match(s, /async function runPreview\(\) \{\n\s+await loadOpenCC\(\);/);
  assert.match(s, /await loadOpenCC\(\);\n\s+const \{ template, warnings \} = normalizeTemplateDraft/);
});
