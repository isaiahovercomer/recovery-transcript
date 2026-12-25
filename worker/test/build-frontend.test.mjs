// 0.43.1：前台打包（npm run build）能產生、內容完整
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSite } from '../scripts/build-frontend.mjs';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = mkdtempSync(join(tmpdir(), 'rt-build-'));
const info = await buildSite(out, { quiet: true });
test.after(() => rmSync(out, { recursive: true, force: true }));
const read = f => readFileSync(join(out, f), 'utf8');

test('打包：三個頁面改指向打包檔，載不到時退回原始檔', () => {
  for (const [html, src] of [['index.html', 'js/app.js'], ['page.html', 'js/page.js'], ['admin.html', 'js/admin.js']]) {
    const s = read(html), b = info.entries[src];
    assert.match(b, /^js\/b-[a-z]+-[A-Z0-9]+\.js$/);
    assert.ok(s.includes(`<script type="module" src="${b}" onerror=`), html);
    assert.ok(s.includes(`s.src='${src}'`), html + ' 退回原始檔');
    assert.ok(!s.includes(`src="${src}"`), html + ' 不該再直接載原始檔');
    assert.ok(s.includes(`href="${info.css}" onerror="this.onerror=null;this.href='css/app.css'"`), html);
    assert.ok(existsSync(join(out, b)) && !existsSync(join(out, b + '.map')), b);
    assert.ok(!read(b).includes('sourceMappingURL='), b);   // 0.49.0：對照檔不上線
  }
});

test('打包：vendor 原封不動、原始 js 仍在、不含 worker 與文件', () => {
  const walk = d => readdirSync(d).flatMap(n => statSync(join(d, n)).isDirectory() ? walk(join(d, n)).map(x => n + '/' + x) : [n]);
  for (const f of walk(join(ROOT, 'vendor'))) assert.ok(readFileSync(join(ROOT, 'vendor', f)).equals(readFileSync(join(out, 'vendor', f))), f);
  for (const f of readdirSync(join(ROOT, 'js'))) assert.ok(existsSync(join(out, 'js', f)), f);
  for (const f of ['worker', '.git', 'docs', 'HANDOFF.md', 'README.md', 'DEPLOY-LOG.md']) assert.ok(!existsSync(join(out, f)), f);
  assert.equal(read('_headers'), readFileSync(join(ROOT, '_headers'), 'utf8'));
  assert.equal(read('version.json'), readFileSync(join(ROOT, 'version.json'), 'utf8'));
});

test('打包：sw.js 預先快取清單換成打包檔，每個都存在，快取名稱帶指紋', () => {
  const sw = read('sw.js');
  const files = JSON.parse(sw.match(/const FILES = (\[[^\]]*\]);/)[1]);
  for (const f of files) assert.ok(f === './' || existsSync(join(out, f)), f);
  for (const f of info.js) assert.ok(files.includes(f), f);
  for (const f of ['js/sha256-worker.js', 'js/sha256-stream.js', 'js/dfn-worker.js', 'index.html', 'page.html', 'admin.html', info.css]) assert.ok(files.includes(f), f);
  assert.ok(!files.includes('js/app.js') && !files.includes('css/app.css'));
  assert.ok(sw.includes('const SHELL = `shell-${VERSION}-' + info.fingerprint + '`'));
  assert.match(sw, /if \(!cacheable\(new URL\(f, self\.location\.href\)\.pathname, r\)\) throw/);
});

test('打包：首頁用不到的範本頁、工具、範例另外成塊；用字與檔名規則原樣保留', () => {
  const app = read(info.entries['js/app.js']);
  assert.ok(!app.includes('建立與管理會議記錄範本'), '範本頁不該在首頁的程式裏');
  const all = info.js.map(read).join('\n');
  for (const w of ['藉着', '紀要', '發佈', '管理後台']) assert.ok(all.includes(w), w);
  for (const v of ['../vendor/opencc.js', '../vendor/ffmpeg/index.js', '../vendor/pdfjs/pdf.min.js', '../vendor/deepfilternet3/', './sha256-worker.js', './dfn-worker.js']) assert.ok(all.includes(v), 'vendor／worker 路徑相對 js/ 不變：' + v);
  assert.ok(info.js.every(f => f.startsWith('js/b-')));
});

test('打包：同一份原始碼再打包一次，檔名不變（可重現）', async () => {
  const again = await buildSite(out, { quiet: true });
  assert.deepEqual(again.js, info.js);
  assert.equal(again.css, info.css);
});
