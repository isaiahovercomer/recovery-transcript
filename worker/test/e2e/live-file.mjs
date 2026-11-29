// 端對端：選一個已有的 m4a → 在裝置上無損切成小段 → 邊傳邊辨識 → 整個原檔排在後面傳
import puppeteer from 'puppeteer-core';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const dbg = async (q = '') => (await fetch('http://localhost:8788/__debug' + q)).json();
const errors = [];
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--window-size=390,844'] });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { const t = m.text(); if (m.type() === 'error' && !/Failed to load resource|net::ERR|favicon|gsi|liff|unpkg|404/.test(t)) errors.push('console: ' + t.slice(0, 300)); });
await page.evaluateOnNewDocument(() => { localStorage.setItem('rt.session', 'toke2e'); localStorage.setItem('rt.liveSegSec', '8'); });
await page.goto('http://localhost:8787/', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('input[type=file]', { timeout: 20000 });
const inp = await page.$('input[type=file]');
await inp.uploadFile(process.env.FILE);
let d = null, seen = [];
for (let k = 0; k < 100; k++) {
  await sleep(1500);
  d = await dbg();
  const lp = d.pls.find(p => p.live);
  const line = await page.evaluate(() => { const b = document.querySelector('.liveinfo'); return b && !b.hidden ? b.innerText.replace(/\s+/g, ' ') : ''; });
  if (line && seen[seen.length - 1] !== line) seen.push(line);
  if (lp && lp.status !== 'running' && d.files.length) break;
}
await sleep(2000);
const pid = await page.evaluate(() => (location.hash.match(/#\/p\/([^/]+)/) || [])[1]);
const mid = await dbg();
await page.evaluate(id => { location.hash = `#/p/${id}/transcript`; }, pid);
await sleep(9000);
d = await dbg();
const proj = await page.evaluate(async id => {
  const m = await import('/js/store.js'); const p = await m.projects.get(id); const L = await import('/js/live-seg.js');
  return { dur: p.audio && p.audio.duration, cloud: p.audio && p.audio.cloud && p.audio.cloud.state, chunks: p.audio && p.audio.chunks,
    stages: Object.fromEntries(Object.entries(p.stages || {}).map(([k, v]) => [k, (v || []).map(x => (x ? x.length : 0))])), pipeline: p.pipeline || null, last: p.lastPipeline && p.lastPipeline.status, session: L.liveSession(id), keys: (await m.blobs.keys()).filter(k => /^seg/.test(k)) };
}, pid);
console.log(JSON.stringify({ seen, midPls: mid.pls.map(p => ({ status: p.status, n: p.n, live: !!p.live, orig: p.orig, notify: p.notify && JSON.parse(p.notify).kind })), files: mid.files.map(f => [f.name, f.size, f.duration]), openai: d.log.openai.map(o => [o.name, o.type, o.size]), proj, errors }, null, 1));
await browser.close();
