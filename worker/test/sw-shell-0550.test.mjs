// 0.55.0：開網頁先用裝置裏的版本（不等網路）；管理後台、version.json 照舊走網路
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
const src = readFileSync(new URL('../../sw.js', import.meta.url), 'utf8');
function load({ cached = {}, net = async () => new Response('net') } = {}) {
  const on = {}; const calls = [];
  const cache = { match: async k => cached[k], put: async () => {}, keys: async () => [] };
  const self = { addEventListener: (t, f) => { on[t] = f; }, location: new URL('https://x.test/sw.js'), skipWaiting() {}, clients: { claim() {} } };
  vm.runInNewContext(src, { self, location: self.location, caches: { open: async () => cache, match: async () => undefined, keys: async () => [], has: async () => false }, fetch: async r => { calls.push(r.url || String(r)); return net(r); }, URL, Request, Response, Promise, encodeURIComponent, console });
  const go = async (path, mode = 'navigate') => { let p; on.fetch({ request: { method: 'GET', url: 'https://x.test' + path, mode }, respondWith: x => { p = x; } }); return p && (await p); };
  return { go, calls };
}
test('首頁、登入回來、分享頁：直接用存好的殼，不連網路', async () => {
  const { go, calls } = load({ cached: { './': new Response('home'), 'page.html': new Response('page') } });
  for (const [p, want] of [['/', 'home'], ['/?code=1&state=2', 'home']]) { const r = load({ cached: { './': new Response('home') } }); assert.equal(await (await r.go(p)).text(), want); assert.equal(r.calls.length, 0); }
  assert.equal(await (await go('/page?m=abc')).text(), 'page'); assert.equal(calls.length, 0);
});
test('轉址過的 page.html 重新包過才拿來開頁（不然瀏覽器會拒絕）', async () => {
  const r = new Response('page', { headers: { 'content-type': 'text/html' } }); Object.defineProperty(r, 'redirected', { value: true });
  const out = await load({ cached: { 'page.html': r } }).go('/page.html');
  assert.equal(out.redirected, false); assert.equal(await out.text(), 'page'); assert.equal(out.headers.get('content-type'), 'text/html');
});
test('沒有存殼、管理後台、version.json：走網路', async () => {
  const a = load(); assert.equal(await (await a.go('/')).text(), 'net');
  const b = load({ cached: { './': new Response('home') } });
  assert.equal(await (await b.go('/admin')).text(), 'net'); assert.equal(await (await b.go('/version.json?t=1', 'cors')).text(), 'net'); assert.equal(b.calls.length, 2);
});
test('有新版時不清掉重抓，先讓 Service Worker 換；使用者正在打字時不重新載入', () => {
  const ub = readFileSync(new URL('../../js/update-banner.js', import.meta.url), 'utf8');
  assert.match(ub, /waitedSw = true;\s*navigator\.serviceWorker\.getRegistration\(\)/);
  assert.match(readFileSync(new URL('../../index.html', import.meta.url), 'utf8'), /activeElement\.matches\('textarea/);
});
