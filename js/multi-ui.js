// 0.56.0：第 1 步「同場錄音」：同一場會議好幾支手機錄的，對齊、合併成一個檔，試聽後按一次才轉逐字稿。
import { h, toast, withBusy, confirmBox, fmtBytes, busyStart, busyEnd } from './ui.js';
import { projects } from './store.js';
import { icon } from './icons.js';
import { pickerAccept, onlyMedia, nextFileInputId } from './media-accept.js';
import { bindDropZone } from './drop-zone.js';
import { AUDIO_FILE_ACCEPT as AUDIO_ACCEPT } from './media-accept.js';
import { spans, srcOf, refOf, LIMITS } from './multi-merge.js';
import { addFiles, runMulti, cancelRun, isRunning, outReady, outKey, limitError, usable, sourceWav, sourceBlob, outBlob, dropMulti, applyDraft, resetAuto, alignByClap, trialClip, useAsRef, killWorker, REASONS } from './multi-audio.js';

const live = new Map();   // pid → 目前畫面上的那張卡（處理中換頁再回來，接回同一個進度）
const prog = new Map();   // pid → 最近的進度
const hms = s => { const t = Math.max(0, Math.round(s)), q = n => String(n).padStart(2, '0'); return `${q(Math.floor(t / 3600))}:${q(Math.floor(t / 60) % 60)}:${q(t % 60)}`; };
const save = p => projects.save(p);
const mergedName = p => `${String(p.name || '聚會').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80)}_合併錄音.m4a`;

/** 開始（或接着）處理；畫面不在也會做完 */
export async function driveMulti(p) {
  if (isRunning(p.id)) return;
  await busyStart();
  try {
    await runMulti(p, { progress: (t, v) => { prog.set(p.id, { t, v }); const c = live.get(p.id); if (c && c._prog) c._prog(); }, draw: () => { const c = live.get(p.id); if (c && c._draw) c._draw(); } });
  } finally { busyEnd(); prog.delete(p.id); const c = live.get(p.id); if (c && c._draw) c._draw(); }
}

/** onStart(file, sourceCount)：把這一個檔交給原本的單檔流程；回傳 true＝已接手 */
export function createMultiCard({ p, onStart, onLeave }) {
  const m = p.multi, pickId = nextFileInputId('mm-add'), body = h('div.mm-body'), player = h('div.mm-player', { hidden: true });
  const file = h('input.file-inv', { type: 'file', accept: pickerAccept(), id: pickId, multiple: true, onchange: () => { const r = onlyMedia(file.files); file.value = ''; add(r.ok, r.skipped); } });
  let undo = null, starting = false, audio = null, urls = [], playing = null; const opened = new Set();
  const card = h('section.card.mm-card', { 'data-mm': '' });
  const again = () => { m.rev++; m.failed = ''; save(p); draw(); driveMulti(p); };

  async function add(files, skipped = []) {
    if (skipped.length) toast(`「${skipped[0].name}」不是錄音或影片檔，沒有加入。`, 'err');
    if (!files.length) return;
    const r = await addFiles(p, files); await save(p);
    if (r.dup.length) toast(`「${r.dup[0]}」已在清單中`);
    if (!r.kept) toast('這台裝置空間不足，沒辦法把原始錄音留一份在這裏，請自行保留原檔；處理完成前不要關閉這一頁。', 'err');
    draw(); driveMulti(p);
  }
  function move(i, d) { const [s] = m.sources.splice(i, 1); m.sources.splice(i + d, 0, s); save(p); draw(); const b = card.querySelector(`[data-mv="${s.id}:${d}"]`); if (b) b.focus(); }
  function remove(s) {
    const i = m.sources.indexOf(s); if (i < 0) return;
    if (undo) undo.done();
    m.sources.splice(i, 1); if (m.refId === s.id) { m.refId = ''; m.refManual = false; for (const x of m.sources) { x.manual = false; x.segs = null; } }
    const t = setTimeout(() => undo && undo.done(), 5000);
    undo = { s, i, done() { clearTimeout(t); undo = null; draw(); }, back() { clearTimeout(t); m.sources.splice(Math.min(i, m.sources.length), 0, s); undo = null; again(); } };
    stopPlay(); again();
  }

  /* ---- 播放：同一條時間軸，合併檔和每支原始錄音可以切換着聽 ---- */
  function stopPlay() { if (audio) audio.pause(); for (const u of urls) URL.revokeObjectURL(u); urls = []; audio = null; playing = null; player.hidden = true; player.replaceChildren(); }
  const tOf = (id, sec) => { if (id === 'out' || !m.out) return sec; const s = m.sources.find(x => x.id === id), sp = spans(s.segs || []).find(q => sec >= q.from - m.out.start - 0.05 && sec <= q.to - m.out.start + 0.05); return sp ? srcOf(sp.seg, sec + m.out.start) : null; };
  const outOf = (id, sec) => { if (id === 'out' || !m.out) return sec; const s = m.sources.find(x => x.id === id), g = (s.segs || []).find(q => sec >= q.s0 && sec <= q.s1); return g ? refOf(g, sec) - m.out.start : 0; };
  async function play(id, at = null, { stopAfter = 0 } = {}) {
    const blobP = id === 'out' ? outBlob(p) : sourceWav(p, m.sources.find(s => s.id === id)), blob = await blobP;
    if (!blob) return toast(id === 'out' ? '找不到合併後的錄音，請按「重新合併」。' : '這台裝置上找不到這個錄音。', 'err');
    const aligned = outReady(m) && at != null, t = aligned ? tOf(id, at) : (at || 0);
    stopPlay(); playing = id; player.hidden = false;
    const note = h('p.hint', { role: 'status' });
    const names = [['out', '合併後'], ...m.sources.filter(s => !s.err).map(s => [s.id, s.name])];
    const u = URL.createObjectURL(blob); urls.push(u); audio = h('audio.player', { controls: true, src: u, preload: 'metadata' }); const el = audio;
    const chips = outReady(m) ? h('div.row.wrap.mm-chips', { role: 'group', 'aria-label': '切換聽哪一支' }, names.map(([k, n]) => h('button.btn.sm' + (k === id ? '.on' : ''), { type: 'button', 'aria-pressed': String(k === id), onclick: () => play(k, outOf(id, el.currentTime)) }, n))) : null;
    player.replaceChildren(...[h('b', null, `正在聽：${(names.find(x => x[0] === id) || ['', ''])[1]}`), el, chips, note].filter(Boolean));
    if (t == null) { note.textContent = '這支錄音此時沒有聲音'; return; }
    const go = () => { el.currentTime = t; el.play().catch(() => {}); };
    if (el.readyState >= 1) go(); else el.addEventListener('loadedmetadata', go, { once: true });
    if (stopAfter) { const lim = () => { if (el.currentTime >= t + stopAfter) { el.pause(); el.removeEventListener('timeupdate', lim); } }; el.addEventListener('timeupdate', lim); }
  }

  /* ---- 一支錄音 ---- */
  const isRef = s => s.id === m.refId;
  function stateChip(s) {
    if (s.err) return h('span.chip.warn', null, '有問題');
    if (isRef(s)) return h('span.chip.ok', null, '基準');
    if (s.draft) return h('span.chip.warn', null, '調整還沒套用');
    if (s.ok) return h('span.chip.ok', null, s.manual ? '手動對齊' : '已對齊');
    if (s.reason) return h('span.chip.warn', null, '無法自動對齊');
    return h('span.chip', null, isRunning(p.id) ? '處理中' : '等待處理');
  }
  function row(s, i) {
    const n = m.sources.length, busy = isRunning(p.id), ic = (label, txt, on, dis, extra = {}) => h('button.btn.sm.quiet.mm-ic', { type: 'button', 'aria-label': `${label} ${s.name}`, title: label, disabled: dis, onclick: on, ...extra }, txt);
    const msg = s.err || (!s.ok && s.reason ? `無法自動對齊「${s.name}」：${REASONS[s.reason] || '請手動調整或移除'}。` : '') || (s.warn ? '對齊可能不準：請試聽，有回音就手動調整。' : '');
    return h('li.mm-row', { 'data-src': s.id },
      h('div.mm-main', null, h('b.mm-name', null, s.name), h('span.mm-meta', null, [s.dur ? hms(s.dur) : '', fmtBytes(s.size)].filter(Boolean).join('　')), stateChip(s)),
      h('div.mm-act', null,
        ic('試聽', icon('headphones'), () => play(s.id), !!s.err || !s.dur),
        ic('上移', '↑', () => move(i, -1), i === 0, { 'data-mv': s.id + ':-1' }), ic('下移', '↓', () => move(i, 1), i === n - 1, { 'data-mv': s.id + ':1' }),
        h('button.btn.sm.quiet', { type: 'button', 'aria-label': `移除 ${s.name}`, onclick: () => remove(s) }, '移除')),
      msg ? h('p.mm-msg', { role: 'alert' }, msg) : null,
      s.unsaved ? h('p.hint', null, '這台裝置空間不足，這支原始錄音沒有留一份在這裏，請自行保留原檔。') : null,
      ...(outReady(m) ? (s.notes || []) : []).map(t => h('p.hint', null, t)),
      !busy && !s.err && s.dur && m.refId && !isRef(s) && !limitError(m) ? adjust(s) : null);
  }
  /* ---- 調整對齊（平常收起來；對不起來才自動打開） ---- */
  function adjust(s) {
    const ref = m.sources.find(x => x.id === m.refId); if (!ref) return null;
    const failed = !s.ok && !!s.reason, g = (s.segs || [{ off: 0, rate: 0 }])[0], now = () => -g.off / (1 + g.rate) + (s.draft || 0);
    const num = h('input.inp.sm', { type: 'number', step: '0.001', value: now().toFixed(3), 'aria-label': `${s.name} 開始位置（秒）`, onchange: () => { s.draft = +(Number(num.value) - (now() - (s.draft || 0))).toFixed(3) || 0; mark(); } });
    const mark = () => { opened.add(s.id); save(p); draw(); };
    const nudge = d => { s.draft = +((s.draft || 0) + d).toFixed(3); mark(); };
    const box = h('div.mm-trial');
    const trial = async btn => withBusy(btn, '準備中…', async () => {
      const segs = s.segs || [{ off: 0, rate: 0, s0: 0, s1: s.dur }], a = Math.max(0, refOf(segs[0], segs[0].s0) + (s.draft || 0)), b = Math.min(ref.dur, refOf(segs.at(-1), segs.at(-1).s1) + (s.draft || 0)), at = Math.max(0, (a + b) / 2 - 10);
      if (b - a < 1) return toast('這個位置和基準錄音沒有重疊', 'err');
      const url = URL.createObjectURL(await trialClip(p, s, at)); box.replaceChildren(h('audio.player', { controls: true, autoplay: true, src: url }), h('p.hint', null, '基準和這一支一起播 20 秒：沒有回音就是對齊了。'));
    }, { err: '不能試聽：' });
    const clap = (t, src) => { const list = src.claps || []; return h('label.fld', null, h('span', null, t), h('span.row', null, h('input.inp.sm', { type: 'number', step: '0.01', min: '0', 'data-clap': src.id, value: list.length ? list[0].toFixed(2) : '', placeholder: '秒' }),
      h('button.btn.sm', { type: 'button', 'aria-label': `聽 ${src.name} 的這個位置`, onclick: ev => { const v = Number(ev.currentTarget.parentNode.querySelector('input').value) || 0; listenRaw(src, Math.max(0, v - 1)); } }, '聽聽看'))); };
    const d = h('details.mm-adjust', { open: failed || !!s.draft || opened.has(s.id) }, h('summary', null, '調整對齊'),
      h('label.fld', null, h('span', null, `開始位置：比「${ref.name}」晚幾秒開始錄（負數＝比較早）`), num),
      h('div.row.wrap', null, h('button.btn.sm', { type: 'button', onclick: () => nudge(-0.1) }, '提早 0.1 秒'), h('button.btn.sm', { type: 'button', onclick: () => nudge(0.1) }, '延後 0.1 秒'),
        h('button.btn.sm', { type: 'button', onclick: ev => trial(ev.currentTarget) }, '試聽對齊'),
        h('button.btn.sm' + (s.draft || failed ? '.primary' : ''), { type: 'button', disabled: !s.draft && !failed, onclick: () => { if (!s.draft && failed) { s.segs = s.segs || [{ off: 0, rate: 0, s0: 0, s1: s.dur }]; s.manual = true; s.ok = true; s.reason = ''; } applyDraft(s); again(); } }, '套用調整'),
        s.manual || s.draft ? h('button.btn.sm.quiet', { type: 'button', onclick: () => { if (s.manual) { resetAuto(m, s); again(); } else { s.draft = 0; save(p); draw(); } } }, '恢復自動對齊') : null),
      box,
      h('details.mm-clap', null, h('summary', null, '用拍手對齊'), h('p.hint', null, '填同一聲拍手在兩支錄音裏各是第幾秒；已先填上系統找到的位置。'),
        clap(`「${ref.name}」的拍手`, ref), clap(`「${s.name}」的拍手`, s),
        h('button.btn.sm', { type: 'button', onclick: ev => withBusy(ev.currentTarget, '對齊中…', async () => {
          const v = q => { const e = d.querySelector(`[data-clap="${q.id}"]`); return e.value === '' ? NaN : Number(e.value); }, a = v(ref), b = v(s);
          if (!(a >= 0) || !(b >= 0)) return toast('兩支錄音的拍手秒數都要填', 'err');
          const fine = await alignByClap(p, s, a, b); toast(fine ? '已用拍手對齊，並用整場的聲音校正過。' : '已照拍手的位置對齊；整場的聲音對不出更準的位置，請試聽確認。', fine ? '' : 'err'); again();
        }, { err: '對齊沒有成功：' }) }, '用這聲拍手對齊')),
      s.segs && !s.pause ? h('button.btn.sm.quiet', { type: 'button', onclick: async () => { await useAsRef(p, s.id); again(); } }, '把這支設為基準') : null);
    d.addEventListener('toggle', () => { if (d.open) opened.add(s.id); else opened.delete(s.id); });
    return d;
  }
  async function listenRaw(s, at) { const b = await sourceWav(p, s); if (!b) return; stopPlay(); player.hidden = false; const u = URL.createObjectURL(b); urls.push(u); audio = h('audio.player', { controls: true, src: u }); const el = audio; player.replaceChildren(h('b', null, `正在聽：${s.name}`), el); el.addEventListener('loadedmetadata', () => { el.currentTime = at; el.play().catch(() => {}); }, { once: true }); }

  function timeline() {
    const list = usable(m).filter(s => s.segs); if (!m.out || list.length < 2) return null;
    return h('div.mm-line', { role: 'img', 'aria-label': `${list.length} 支錄音的時間範圍，合併後 ${hms(m.out.dur)}` },
      list.map(s => h('div.mm-lane', null, h('span.mm-lab', null, s.name), h('span.mm-track', null, spans(s.segs).map(q => h('i', { style: { left: (q.from - m.out.start) / m.out.dur * 100 + '%', width: (q.to - q.from) / m.out.dur * 100 + '%' } })), h('em', null, `用了 ${Math.round((m.out.share[s.id] || 0) * 100)}%`)))),
      h('div.mm-axis', null, h('span', null, '00:00:00'), h('span', null, hms(m.out.dur))));
  }

  async function start(btn) {
    if (starting) return; starting = true;
    try {
      await withBusy(btn, '正在交給逐字稿流程…', async () => {
        const one = m.sources.length === 1, run = async () => {
          const cur = await projects.get(p.id), key = one ? 'one:' + m.sources[0].id : outKey(m);   // 兩個分頁同時按：只有一個會送出
          if (cur && cur.multi && cur.multi.sent === key) { toast('這份合併錄音已經送出了。'); return; }
          const blob = one ? await sourceBlob(p, m.sources[0]) : await outBlob(p); if (!blob) return toast('找不到合併後的錄音，請按「重新合併」。', 'err');
          const f = new File([blob], one ? m.sources[0].name : mergedName(p), { type: one ? m.sources[0].mime : 'audio/mp4' }); if (m.out && !one) f._duration = m.out.dur;
          m.sent = key; await save(p); stopPlay();
          const ok = await onStart(f, m.sources.length);
          if (!ok) { delete m.sent; await save(p); return; }
          m.open = false; m.sentAt = Date.now(); killWorker();
          await dropMulti(p, { keepSources: true });   // 原始檔留着；可重建的中間檔清掉（合併檔已經是這場的主要錄音）
          await save(p); onLeave();
        };
        if (navigator.locks) await navigator.locks.request('rt-mm:' + p.id, { ifAvailable: true }, l => (l ? run() : toast('另一個分頁正在送出，請稍候。'))); else await run();
      }, { err: '沒有開始：' });
    } finally { starting = false; }
  }

  function draw() {
    if (!m.open) return;
    const busy = isRunning(p.id), lim = limitError(m), ready = outReady(m) && !busy, one = m.sources.length === 1 && !m.sources[0].err, bad = m.sources.some(s => s.err || (!s.ok && s.reason) || s.draft);
    const status = busy ? '處理中' : !m.sources.length ? '還沒有錄音' : ready ? '合併完成，尚未轉寫' : one ? '只有一支錄音，不需要合併' : lim || bad ? '需要你處理' : '尚未完成';
    const gaps = ready ? m.out.gaps : [], canStart = one && !busy ? true : ready && (!gaps.length || m.gapsOk);
    const bar = h('div.mm-bar', null, h('i')), ptxt = h('span', { role: 'status' });
    card._prog = () => { const g = prog.get(p.id); if (!g) return; ptxt.textContent = g.t + (g.v != null ? `　${Math.round(g.v * 100)}%` : ''); bar.firstChild.style.width = g.v == null ? '35%' : Math.max(3, g.v * 100) + '%'; bar.classList.toggle('wait', g.v == null); };
    const go = (one || ready) && !busy ? h('div.mm-go', null,
      gaps.length ? h('label.qopt', null, h('input', { type: 'checkbox', checked: !!m.gapsOk, onchange: e => { m.gapsOk = e.target.checked; save(p); draw(); } }), h('span', null, `有 ${gaps.length} 段所有錄音都沒有錄到，會留成空白：${gaps.slice(0, 5).map(x => `${hms(x.from)}～${hms(x.to)}`).join('、')}${gaps.length > 5 ? '…' : ''}。我知道了。`)) : null,
      h('button.btn.primary.big', { type: 'button', disabled: !canStart, onclick: e => start(e.currentTarget) }, '開始轉成逐字稿'),
      h('p.hint', null, one ? `長度 ${hms(m.sources[0].dur)}，用原本的檔案轉寫。` : `合併後長度 ${hms(m.out.dur)}，只會轉寫這一個檔案。`)) : null;
    body.replaceChildren(...[
      lim ? h('p.mm-msg', { role: 'alert' }, lim) : null, m.failed && !busy ? h('p.mm-msg', { role: 'alert' }, m.failed) : null,
      h('ul.mm-list', null, m.sources.map(row)),
      undo ? h('p.mm-undo', { role: 'status' }, `已移除「${undo.s.name}」`, h('button.btn.sm', { type: 'button', onclick: () => undo.back() }, '復原')) : null,
      m.sources.length > 1 ? h('p.hint', null, '順序只影響顯示，系統會依聲音自動對齊。') : null,
      busy ? h('div.mm-prog', null, ptxt, bar, h('div.row.wrap', null, h('button.btn.sm', { type: 'button', onclick: () => cancelRun(p.id) }, '取消'), h('span.hint', null, '在這台裝置上處理，不用 AI、不花額度；請先不要關閉這一頁。'))) : null,
      ready ? timeline() : null,
      ready ? h('div.mm-listen', null, h('b', null, '合併後錄音'), h('div.row.wrap', null,
        h('button.btn.sm', { type: 'button', onclick: () => play('out', 0) }, icon('headphones'), '播放'),
        [['聽開頭', 0], ['聽中段', m.out.dur / 2], ['聽結尾', Math.max(0, m.out.dur - 10)]].map(([t, at]) => h('button.btn.sm', { type: 'button', onclick: () => play('out', at, { stopAfter: 10 }) }, t)),
        m.out.switches.length ? h('button.btn.sm', { type: 'button', onclick: () => { const w = m.out.switches; m._sw = ((m._sw ?? -1) + 1) % w.length; play('out', Math.max(0, w[m._sw] - 3), { stopAfter: 10 }); } }, '聽切換處') : null)) : null,
      player, go,
      !busy && m.sources.length > 1 && !lim && !ready ? h('div.row.wrap', null, h('button.btn', { type: 'button', disabled: m.sources.some(s => s.err || s.draft), onclick: again }, '重新合併')) : null,
      m.sources.length ? h('div.row.wrap.mm-more', null,
        h('button.btn.sm.quiet', { type: 'button', onclick: async () => { await save(p); toast('已保存在這台裝置，回到這場聚會就能繼續。'); location.hash = '#/'; } }, '先保存'),
        ready ? h('button.btn.sm.quiet', { type: 'button', onclick: async () => { const b = await outBlob(p); if (!b) return; const u = URL.createObjectURL(b), a = h('a', { href: u, download: mergedName(p) }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); } }, '下載合併音檔') : null,
        !busy && m.sources.length > 1 ? h('label.mm-mode', null, h('input', { type: 'checkbox', checked: m.mode === 'mix', onchange: e => { m.mode = e.target.checked ? 'mix' : 'best'; again(); } }), '混合所有錄音（預設是每一段選最清楚的一支）') : null,
        h('button.btn.sm.quiet', { type: 'button', onclick: async () => { if (!await confirmBox('不合併了？', '清單裏的錄音會從這台裝置的網站資料移除，你手機或電腦裏的原始檔案不會動。', '不合併')) return; cancelRun(p.id); stopPlay(); killWorker(); await dropMulti(p); delete p.multi; await save(p); onLeave(); } }, '不合併，改選別的')) : null,
    ].filter(Boolean));
    head.replaceChildren(h('h2', null, `同場錄音（${m.sources.length} 個）`), h('span.chip' + (ready ? '.ok' : ''), null, status), h('label.btn.sm', { htmlFor: pickId }, file, '＋ 加入錄音檔'));
    card._prog();
  }
  const head = h('div.mm-head');
  card.append(head, h('p.hint', null, `同一場會議的錄音會依聲音自動對齊，一次最多 ${LIMITS.files} 個；不必拍手，提早停止的那一支也可以用。`), body);
  card._draw = draw; card._stop = stopPlay;
  bindDropZone(card, { accept: AUDIO_ACCEPT, onFiles: (fs, ev, sk) => add([...fs], sk || []) });
  const prev = live.get(p.id); if (prev && prev._stop) prev._stop();
  live.set(p.id, card); draw();
  if (window.__pendingMulti && window.__pendingMulti.pid === p.id) { const fs = window.__pendingMulti.files; window.__pendingMulti = null; add(fs); }
  else if (!isRunning(p.id) && m.sources.length > 1 && !outReady(m) && !m.failed && m.last !== 'cancelled' && m.last !== 'attention') driveMulti(p);
  return card;
}

/** 轉寫之後：這份錄音是由哪幾支合併的；原始檔還在的可以聽、可以下載，也可以重新合併 */
export function multiHistory(p, { onReopen }) {
  const m = p.multi;
  if (!m || m.open || !m.sources.length) return /_合併錄音\.m4a$/.test((p.audio && p.audio.name) || '') ? h('p.hint', null, '這是多支錄音合併的檔；原始錄音只保存在當初處理的裝置。') : null;
  const box = h('div');
  return h('details.mm-hist', null, h('summary', null, `原始錄音（${m.sources.length} 個）`),
    h('ul.mm-list', null, m.sources.map(s => h('li.mm-row', null, h('div.mm-main', null, h('b.mm-name', null, s.name), h('span.mm-meta', null, `${hms(s.dur)}　${fmtBytes(s.size)}`)),
      h('div.mm-act', null, ...[['試聽', false], ['下載', true]].map(([t, dl]) => h('button.btn.sm.quiet', { type: 'button', 'aria-label': `${t} ${s.name}`, onclick: async () => { const b = await sourceBlob(p, s); if (!b) return toast('這台裝置上已經沒有這個原始檔。', 'err'); const u = URL.createObjectURL(b); if (dl) { const a = h('a', { href: u, download: s.name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); } else box.replaceChildren(h('audio.player', { controls: true, autoplay: true, src: u })); } }, t)))))), box,
    p.pipeline ? null : h('button.btn.sm', { type: 'button', onclick: async () => {
      if (!await confirmBox('更換或重新合併這些錄音？', '會產生一份新的合併錄音。重新轉寫會再用一次額度；按「開始轉成逐字稿」並確認之前，現在的逐字稿和錄音都不會動。', '重新合併')) return;
      m.open = true; m.out = null; delete m.sent; m.rev++; m.last = ''; for (const s of m.sources) s.err = ''; await save(p); onReopen();
    } }, '更換錄音或重新合併'));
}
