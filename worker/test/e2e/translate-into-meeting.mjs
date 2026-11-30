// 端對端（1.22.0／0.30.30）：後端翻譯做完，譯文直接寫進聚會。
// 先開伺服器：TRANS_DELAY_MS=2500 node worker/test/e2e/live-server.mjs；再跑這一支（要 puppeteer-core 與本機的 Chrome）。
// 情境 1：A 交辦翻譯後馬上關掉 → 沒有任何瀏覽器開着，後端翻完譯文就在聚會裏 → B（全新的瀏覽器、同一個帳號）開通知連結看得到譯文、不會顯示「可能過時」
//          → A 再打開：沒有衝突、沒有未上傳的修改。
// 情境 2：A 一直開着取回，後端同時寫進聚會 → 不跳衝突，兩邊一致。
import puppeteer from 'puppeteer-core';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const dbg = async () => (await fetch('http://localhost:8788/__debug')).json();
const errors = [];
const TEXT = Array.from({ length: 110 }, (_, k) => `第${k + 1}段。` + '主耶穌是神聖經綸的具體化身，召會是基督的身體，我們都要在調和的靈裏生活行動。'.repeat(8)).join('\n\n');

async function open(profile) {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', userDataDir: profile, args: ['--no-sandbox', '--window-size=390,844'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { const t = m.text(); if (m.type() === 'error' && !/Failed to load resource|net::ERR|favicon|gsi|liff|unpkg|404/.test(t)) errors.push('console: ' + t.slice(0, 300)); });
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem('rt.session', 'toke2e');
    window.__toasts = [];   // 畫面上出現過的提示（看有沒有跳出衝突）
    setInterval(() => { const t = document.getElementById('toast'); if (t && /show/.test(t.className) && t.textContent && window.__toasts[window.__toasts.length - 1] !== t.textContent) window.__toasts.push(t.textContent); }, 150);
  });
  return { browser, page };
}
const readProj = (page, id) => page.evaluate(async id => {
  const m = await import('/js/store.js'); const cw = await import('/js/collab-work.js'); const ms = await import('/js/merge-source.js'); const a = await import('/js/audio.js');
  const p = await m.projects.get(id); if (!p) return null;
  const tr = p.translation || {};
  return { serverId: p.serverId, dirty: cw.isWorkDirty(p), hold: !!p.workHoldSig, workRev: p.workRev, status: tr.status, total: tr.total, filled: (tr.chunks || []).filter(x => x && x.trim()).length,
    lens: (tr.chunks || []).map(x => (x || '').length), remote: tr.remote || null, sourceSig: tr.sourceSig || '', stale: ms.translationIsStale(p, a.fullText(p)), audio: p.audio && { mode: p.audio.mode, textOnly: !!p.audio.textOnly } };
}, id);
const card = page => page.evaluate(() => {
  const d = [...document.querySelectorAll('details.card')].find(x => /翻譯（選用）/.test(x.querySelector('summary') ? x.querySelector('summary').textContent : ''));
  if (!d) return null;
  const ta = d.querySelector('textarea'); const st = d.querySelector('.trans-stale');
  return { len: ta ? ta.value.length : -1, head: ta ? ta.value.slice(0, 40) : '', stale: st && !st.hidden ? st.textContent.slice(0, 60) : '', buttons: [...d.querySelectorAll('.trans-toolbar button')].filter(b => !b.hidden).map(b => b.textContent.trim()) };
});
async function newMeeting(page, name) {
  await page.goto('http://localhost:8787/', { waitUntil: 'domcontentloaded' });
  await sleep(1500);
  const id = await page.evaluate(async (name, text) => {
    const m = await import('/js/store.js');
    const p = await m.projects.create({ name, type: 'message' });
    p.audio = { name: '（測試：只有文字）', size: 0, duration: 0, mode: 'text', chunks: [{ i: 0, start: 0, dur: 0 }] };
    p.stages = { raw: [text], clean: [text], correct: [text], para: [text] };
    await m.projects.save(p); return p.id;
  }, name, TEXT);
  // 回首頁讓背景同步把這場連到後端（私密），再打開
  await page.evaluate(() => { location.hash = '#/help'; }); await sleep(300);
  await page.evaluate(() => { location.hash = '#/'; });
  for (let k = 0; k < 40; k++) { await sleep(500); const p = await readProj(page, id); if (p && p.serverId && !p.dirty) break; }
  await page.evaluate(id => { location.hash = `#/p/${id}/transcript`; }, id);
  await page.waitForFunction(() => [...document.querySelectorAll('details.card summary')].some(s => /翻譯（選用）/.test(s.textContent)), { timeout: 20000 });
  await sleep(1500);
  return id;
}
async function clickTranslate(page) {
  await page.evaluate(() => {
    const d = [...document.querySelectorAll('details.card')].find(x => /翻譯（選用）/.test(x.querySelector('summary').textContent));
    d.open = true;
    [...d.querySelectorAll('.trans-toolbar button')].find(b => /開始翻譯/.test(b.textContent)).click();
  });
}
const trPl = async () => (await dbg()).pls.filter(p => p.translate);
const out = {};

/* ---------- 情境 1 ---------- */
const profA = mkdtempSync(path.join(os.tmpdir(), 'rt-A-'));
let A = await open(profA);
const id1 = await newMeeting(A.page, '翻譯測試一');
const before = await readProj(A.page, id1);
await clickTranslate(A.page);
let pl = null;
for (let k = 0; k < 40 && !pl; k++) { await sleep(250); pl = (await trPl())[0]; }
await sleep(1200);   // 讓「開始翻譯」當下的空殼同步上去
out.s1_start = { serverId: before.serverId, pipeline: pl && { n: pl.n, status: pl.status, meetingId: pl.meetingId === before.serverId }, cardWhileRunning: await card(A.page) };
await A.browser.close();   // 沒有任何瀏覽器開着
for (let k = 0; k < 120; k++) { await sleep(1000); pl = (await trPl())[0]; if (pl.status !== 'running') break; }
let d = await dbg();
const w1 = d.work.find(w => w.id === before.serverId);
out.s1_backend = { pipeline: pl.status, notify: pl.notify && JSON.parse(pl.notify).kind, rev: w1.rev, tr: w1.translation && { dir: w1.translation.dir, status: w1.translation.status, total: w1.translation.total, lens: w1.translation.chunks.map(x => x.length), hasSigs: !!(w1.translation.sourceHash && w1.translation.unitSigs && w1.translation.maxChars) } };

const profB = mkdtempSync(path.join(os.tmpdir(), 'rt-B-'));
const B = await open(profB);
await B.page.goto(`http://localhost:8787/#/p/${id1}/transcript/${before.serverId}`, { waitUntil: 'domcontentloaded' });
await B.page.waitForFunction(() => [...document.querySelectorAll('details.card summary')].some(s => /翻譯（選用）/.test(s.textContent)), { timeout: 30000 });
await sleep(3000);
const idB = await B.page.evaluate(() => (location.hash.match(/#\/p\/([^/]+)/) || [])[1]);
out.s1_B = { newLocalId: idB !== id1, hash: await B.page.evaluate(() => location.hash.replace(/p[a-z0-9]+/, 'p…')), card: await card(B.page), proj: await readProj(B.page, idB), toasts: await B.page.evaluate(() => window.__toasts) };
await B.browser.close();

A = await open(profA);
await A.page.goto(`http://localhost:8787/#/p/${id1}/transcript`, { waitUntil: 'domcontentloaded' });
await A.page.waitForFunction(() => [...document.querySelectorAll('details.card summary')].some(s => /翻譯（選用）/.test(s.textContent)), { timeout: 30000 });
await sleep(6000);
out.s1_A_again = { card: await card(A.page), proj: await readProj(A.page, id1), toasts: await A.page.evaluate(() => window.__toasts) };
d = await dbg();
out.s1_after = { rev: d.work.find(w => w.id === before.serverId).rev, pipelines: (await trPl()).map(p => p.status) };

/* ---------- 情境 2：A 一直開着 ---------- */
const id2 = await newMeeting(A.page, '翻譯測試二');
const b2 = await readProj(A.page, id2);
await clickTranslate(A.page);
let pl2 = null;
for (let k = 0; k < 160; k++) { await sleep(1000); pl2 = (await trPl()).find(p => p.meetingId === b2.serverId); const p = await readProj(A.page, id2); if ((!pl2 || pl2.status !== 'running') && p.status === 'done' && !p.dirty && k > 5) break; }
await sleep(6000);
d = await dbg();
const w2 = d.work.find(w => w.id === b2.serverId);
const p2 = await readProj(A.page, id2);
out.s2 = { workPush: d.log.workPush, pipelineGone: !pl2, pipeline: pl2 && pl2.status, serverRev: w2.rev, server: w2.translation && { status: w2.translation.status, lens: w2.translation.chunks.map(x => x.length) }, local: p2, same: JSON.stringify(w2.translation.chunks.map(x => x.length)) === JSON.stringify(p2.lens), card: await card(A.page), toasts: await A.page.evaluate(() => window.__toasts) };
await A.browser.close();
console.log(JSON.stringify({ ...out, errors }, null, 1));
