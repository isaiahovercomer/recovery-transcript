import { readAppSource, readAdminSource } from './helpers/app-source.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const NAME = '主恢復信息逐字稿與會議記錄生成器';
const read = n => n === 'js/app.js' ? readAppSource() : n === 'js/admin.js' ? readAdminSource() : readFileSync(new URL('../../' + n, import.meta.url), 'utf8');

test('網頁 <title>、頂欄與頁尾永遠用完整主標題，窄螢幕也不改成短名', () => {
  const index = read('index.html');
  const page = read('page.html');
  const css = read('css/app.css');
  const admin = read('admin.html');
  const manifest = read('manifest.webmanifest');

  const title = html => (html.match(/<title>([^<]*)<\/title>/) || [])[1] || '';
  assert.equal(title(index), NAME);
  assert.match(title(page), new RegExp(NAME.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(index, /property="og:title" content="主恢復信息逐字稿與會議記錄生成器"/);
  assert.match(manifest, /"name": "主恢復信息逐字稿與會議記錄生成器"/);

  for (const [file, html] of [['index.html', index], ['page.html', page]]) {
    const brand = (html.match(/<a class="brand"[^>]*>[\s\S]*?<\/a>/) || [])[0] || '';
    assert.match(brand, new RegExp(NAME), file + ' 頂欄必須有完整主標題');
    assert.equal(brand.includes('brand-short'), false, file + ' 不可再用短站名取代主標題（v0.23.3 已恢復，v0.24.1 又改回短名）');
    assert.match(html, new RegExp('<footer[\\s\\S]*' + NAME));
  }
  assert.match(admin, new RegExp(NAME));

  // 窄螢幕樣式不可把完整標題藏起來，也不可改顯示短名
  const mobile = css.split(/@media\s*\(\s*max-width:\s*520px\s*\)\s*\{/).slice(1).join('\n');
  assert.equal(/\.brand-full\s*\{[^}]*display\s*:\s*none/.test(mobile), false, '窄螢幕不可隱藏 .brand-full');
  assert.equal(/\.brand-short\s*\{[^}]*display\s*:\s*inline/.test(mobile), false, '窄螢幕不可改顯示 .brand-short');
  assert.equal(/\.brand-text\s*\{[^}]*text-overflow\s*:\s*ellipsis/.test(mobile), false, '窄螢幕主標題不可截斷');
});
