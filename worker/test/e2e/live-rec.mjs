// 端對端：真的 Chrome（假麥克風）錄音 → 輪替小段 → 中途斷網 → 恢復 → 結束 → 後端做完 → 前台取回
import puppeteer from 'puppeteer-core';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const dbg = async (q = '') => (await fetch('http://localhost:8788/__debug' + q)).json();
const SEG = Number(process.env.SEG || 8), REC_MS = Number(process.env.REC_MS || 30000), OFF_MS = Number(process.env.OFF_MS || 12000);
const errors = [], warns = [];
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--window-size=390,844'] });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { const t = m.text(); if (m.type() === 'error' && !/Failed to load resource|net::ERR|favicon|gsi|liff|unpkg/.test(t)) errors.push('console: ' + t.slice(0, 300)); if (m.type() === 'warning') warns.push(t.slice(0, 200)); });
if (process.env.BREAK2) await page.evaluateOnNewDocument(() => {
  // 模擬「這個瀏覽器不能同時開第二個錄音機」：第一個（主錄音）與第二個（第一手小段）正常，之後開的都不會有資料
  const Real = window.MediaRecorder; let n = 0;
  window.MediaRecorder = class extends Real { constructor(...a) { super(...a); this.__n = ++n; } start(...a) { if (this.__n > 2) return; return super.start(...a); } };
  window.MediaRecorder.isTypeSupported = Real.isTypeSupported.bind(Real);
});
await page.evaluateOnNewDocument((seg) => { localStorage.setItem('rt.session', 'toke2e'); localStorage.setItem('rt.liveSegSec', String(seg)); localStorage.setItem('rt-rec-backup', 'off'); }, SEG);
await page.goto('http://localhost:8787/', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('button.recbtn', { timeout: 20000 });
const live = await page.evaluate(async () => { const m = await import('/js/live-seg.js'); return { enabled: m.liveEnabled(), seg: m.liveSegSec() }; });
console.log('live', JSON.stringify(live));
const t0 = Date.now();
await page.click('button.recbtn');
await page.waitForSelector('.recbar', { timeout: 15000 });
const bar = async () => page.evaluate(() => { const b = document.querySelector('.recbar'); return b ? b.innerText.replace(/\s+/g, ' ') : ''; });
await sleep(Math.max(1000, REC_MS - OFF_MS - 6000));
console.log('bar@' + Math.round((Date.now() - t0) / 1000) + 's:', await bar());
let before = await dbg();
console.log('server before offline: n=', before.pls.map(p => p.n).join(','), 'live objects=', before.r2.filter(x => x[0].startsWith('live/')).length);
if (OFF_MS > 0) {
  await page.setOfflineMode(true);
  await sleep(OFF_MS);
  console.log('bar offline:', await bar());
  const mid = await dbg();
  console.log('server during offline: n=', mid.pls.map(p => p.n).join(','));
  console.log('step1 live line:', await page.evaluate(() => { const b = document.querySelector('.liveinfo'); return b && !b.hidden ? b.innerText.replace(/\s+/g, ' ') : '(none)'; }));
  await page.setOfflineMode(false);
  await sleep(6000);
  console.log('bar back online:', await bar());
}
const recSec = (Date.now() - t0) / 1000;
await page.evaluate(() => { const b = [...document.querySelectorAll('.recbar button')].find(x => /結束/.test(x.textContent)); b.click(); });
console.log('stopped after', recSec.toFixed(1), 's');
let d = null;
for (let k = 0; k < Number(process.env.MAXWAIT || 90); k++) {
  await sleep(2000);
  d = await dbg();
  const livePl = d.pls.find(p => p.live);
  if (livePl && livePl.status !== 'running') break;
  if (process.env.EXPECT_ORIG && d.pls.find(p => p.orig)) break;
}
await sleep(3000);
// 到第 2 步：自動取回結果
const pid = await page.evaluate(() => (location.hash.match(/#\/p\/([^/]+)/) || [])[1]);
await page.evaluate(id => { location.hash = `#/p/${id}/transcript`; }, pid);
await sleep(9000);
d = await dbg();
const proj = await page.evaluate(async id => {
  const m = await import('/js/store.js'); const p = await m.projects.get(id);
  const L = await import('/js/live-seg.js');
  return { hasAudio: !!p.audio, mode: p.audio && p.audio.mode, dur: p.audio && p.audio.duration, cloud: p.audio && p.audio.cloud && { state: p.audio.cloud.state, size: p.audio.cloud.size, fileId: !!p.audio.cloud.fileId },
    chunks: p.audio && p.audio.chunks, stages: Object.fromEntries(Object.entries(p.stages || {}).map(([k, v]) => [k, (v || []).map(x => (x ? x.length : 0))])), pipeline: p.pipeline || null, last: p.lastPipeline || null,
    rec: p.recording && { size: p.recording.size, duration: p.recording.duration }, session: L.liveSession(id), keys: (await m.blobs.keys()).filter(k => /^seg/.test(k)) };
}, pid);
console.log('RESULT ' + JSON.stringify({ recSec, pls: d.pls.map(p => ({ id: p.id.slice(0, 6), status: p.status, n: p.n, live: !!p.live, open: p.live && p.live.open, orig: p.orig, notify: p.notify && JSON.parse(p.notify).kind, chunks: p.chunks })), rows: d.rows.map(r => `${r.i}:${r.stage}${r.error ? '!' + r.error.slice(0, 40) : ''}`), files: d.files, r2: d.r2, openai: d.log.openai, inline: d.log.inline, proj, errors, warns: warns.slice(0, 8) }, null, 1));
await page.screenshot({ path: (process.env.OUT || '/tmp') + '/step2.png' });
await browser.close();
