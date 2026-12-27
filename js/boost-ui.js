// 0.54.0：第 2 步「用第二份錄音補強（選用）」。上傳第二份錄音 → 後端辨識、逐段比對（可以離開）→ 有把握的自動採用，其餘列出來確認；每一處可回聽、可還原。
import { h, toast, withBusy, confirmBox } from './ui.js';
import { session, api, apiRaw } from './auth.js';
import { fmtTime, textLang } from './text.js';
import { latestText, fullText, cloudSourceOf, asrGlossary } from './audio.js';
import { hasTranslation, markTranslationStale, translationLang } from './merge-source.js';
import { inspectTranslation } from './translate-units.js';
import { uploadLearnJob, retryLearnJob, deleteLearnJob } from './translate-learn.js';
import { getOriginalFile } from './orig-upload-net.js';
import { BOOST_KINDS, buildBlocks, receiveBoost, setBoostItem, mainTimeOf } from './boost.js';
import { icon } from './icons.js';

const KIND_ZH = { missing: '漏字', misheard: '聽錯', unclear: '不通', tr: '譯文', src: '原稿可能聽錯' };
const on = it => it.state === 'auto' || it.state === 'yes';
const held = new Map();   // 選好還沒上傳的檔（畫面重畫、離開再回來仍在）

/** 要送去比對的文字；不能做時丟出說明 */
export function boostPayload(p, kind) {
  const cs = p.audio.chunks || [], src = cloudSourceOf(p);
  const base = { main: src || {} };
  const L = textLang(fullText(p));
  if (kind === 'same') return { ...base, lang: L, terms: asrGlossary(p, 100), blocks: buildBlocks(cs.map(c => latestText(p, c.i))) };
  if (!hasTranslation(p)) throw new Error('還沒有譯文：請先在下面翻譯，再用口譯錄音補強。');
  const T = translationLang(p) || (L === 'en' ? 'zh' : 'en');
  // 譯文每一段對應的原文：段數對得上才帶（對不上就只改譯文，不提醒原稿）
  const units = (inspectTranslation(p, fullText(p), p.translation.dir || (T === 'zh' ? 'en2zh' : 'zh2en')) || {}).units || [];
  const chunks = p.translation.chunks || [];
  return { ...base, lang: T, terms: T === 'zh' ? asrGlossary(p, 100) : [], blocks: buildBlocks(chunks, units.length === chunks.length ? units : null) };
}
export function jobLine(j) {
  if (j.status === 'error') return '沒做成：' + (j.error || '原因不明');
  if (j.status === 'queued') return '已上傳，排隊等後端處理…';
  if (j.stage === 'judge') return `逐段比對中（${j.judgeI}／${j.judgeN || '…'}）…`;
  return `辨識第二份錄音中（${j.segI}／${j.segN || '…'}）…`;
}

export function createBoostCard({ p, save, flush, onText, onTranslation }) {
  let kind = 'same', timer = null, job = null, busy = false, playing = null;
  const file = h('input', { type: 'file', accept: 'audio/*,video/mp4,.m4a,.mp3,.wav,.mp4', hidden: true });
  const status = h('div.learn-status', { role: 'status', hidden: true });
  const say = t => { status.textContent = t; status.hidden = !t; };
  const form = h('div.boost-form'), list = h('div.boost-list'), badge = h('span.learn-badge');
  const card = h('details.card.learn-card.boost-card', { open: !!(p.boost && (p.boost.job || (p.boost.items || []).some(x => x.state === 'todo'))) || undefined },
    h('summary', null, h('b', null, '用第二份錄音補強（選用）'), badge, h('span.muted', null, '　再上傳一份錄音，補上漏字、聽不清楚的地方，或改善譯文')),
    form, file, status, list);
  file.onchange = () => { const f = file.files && file.files[0]; if (f) held.set(p.id, f); drawForm(); };

  function drawForm() {
    const j = p.boost && p.boost.job;
    if (j) {
      form.replaceChildren(h('p.hint', null, `${j.name || '第二份錄音'}（${BOOST_KINDS[j.kind] || ''}）`),
        h('div.row.wrap', null,
          job && job.status === 'error' ? h('button.btn.sm.primary', { type: 'button', onclick: ev => withBusy(ev.currentTarget, '重試中…', async () => { await retryLearnJob(j.id); job = null; poll(); }, { err: '重試失敗：' }) }, '重試') : null,
          h('button.btn.sm', { type: 'button', onclick: async () => {
            if (!await confirmBox('取消這次比對？', '上傳的第二份錄音會從後端刪掉，逐字稿不變。', '取消比對')) return;
            clearTimeout(timer); try { await deleteLearnJob(j.id); } catch { /* 後端會自己清 */ }
            if (p.boost) delete p.boost.job; job = null; await save(); say(''); draw();
          } }, '取消比對')));
      return;
    }
    const f = held.get(p.id), tr = hasTranslation(p);
    if (kind === 'interp' && !tr) kind = 'same';
    const opt = (v, t, tip, off) => h('label.qopt' + (kind === v ? '.on' : ''), null,
      h('input', { type: 'radio', name: 'boost-kind-' + p.id, value: v, checked: kind === v, disabled: off, onchange: () => { kind = v; drawForm(); } }),
      h('span', null, h('span.qopt-title', null, h('b', null, t)), h('small.qtip', null, tip)));
    form.replaceChildren(
      opt('same', BOOST_KINDS.same, '別人錄的、別的位置錄的。以現在的逐字稿為主，只補漏掉的、聽錯的地方。', false),
      opt('interp', BOOST_KINDS.interp, tr ? '講者的原話永遠為主。口譯只用來改善譯文；原稿可能聽錯的地方只提醒，不自動改。' : '要先有譯文才能用（在下面「翻譯」）。', !tr),
      h('div.row.wrap', { style: { marginTop: '10px' } },
        h('button.btn.sm', { type: 'button', onclick: () => file.click() }, f ? '換一個檔' : '選擇第二份錄音'),
        f ? h('span.muted.boost-name', null, f.name) : null,
        f ? h('button.btn.sm.primary', { type: 'button', onclick: ev => start(ev.currentTarget) }, '上傳並比對') : null),
      h('p.hint', null, '會用一次語音辨識和 AI 比對的費用。m4a、mp3、wav 都可以，上限 300MB。'));
  }

  async function start(btn) {
    const f = held.get(p.id);
    if (!f || busy) return;
    if (!session.get()) return toast('請先登入', 'err');
    if (p.pipeline) return toast('後端還在處理這場的逐字稿，做完再補強。', 'err');
    busy = true;
    try {
      await flush();
      const k = kind, body = boostPayload(p, k);
      if (!body.blocks.length) return toast('還沒有逐字稿可以比對', 'err');
      say('上傳中… 0%（傳完才能離開網頁）');
      const id = await withBusy(btn, '上傳中…', () => uploadLearnJob(f, { dir: k, text: JSON.stringify(body), meetingId: p.id,
        onProgress: x => say(`上傳中… ${Math.floor(x.sent / Math.max(1, x.total) * 100)}%（傳完才能離開網頁）`) }), { rethrow: true });
      p.boost = p.boost || { items: [] };
      p.boost.job = { id, kind: k, name: f.name || '第二份錄音', at: Date.now() };
      held.delete(p.id); file.value = '';
      await save();
      toast('已上傳，可以離開網頁了；回到這裏會自動取回結果');
      draw(); poll();
    } catch (e) { console.error(e); say('沒有開始：' + (e.message || e)); }
    finally { busy = false; }
  }

  async function poll() {
    clearTimeout(timer);
    const j = p.boost && p.boost.job;
    if (!j || !session.get()) return;
    if (!card.isConnected) { if ((poll.n = (poll.n | 0) + 1) < 40) timer = setTimeout(poll, 500); return; }
    poll.n = 0;
    try {
      job = await api('/translate/learn-jobs/' + encodeURIComponent(j.id));
      if (!(p.boost && p.boost.job && p.boost.job.id === j.id)) return;
      if (job.status === 'done') {
        if (p.pipeline) { say('比對好了；等後端處理完逐字稿再套用。'); timer = setTimeout(poll, 15000); return; }
        await flush();
        const r = receiveBoost(p, j, job.items || []);
        const texts = p.boost.items.some(x => x.job === j.id && x.state === 'auto' && x.target === 'text');
        if (texts) markTranslationStale(p);
        job = null; await save();
        say(r.auto + r.todo ? `比對完成：自動採用 ${r.auto} 處，${r.todo} 處等你確認。` : '比對完成：沒有找到需要補的地方。');
        toast('第二份錄音比對完成');
        if (texts) await onText();
        onTranslation(); draw(); return;
      }
      say(jobLine(job)); badge.textContent = job.status === 'error' ? '　【沒做成】' : '　【比對中】';
      drawForm();
      if (job.status !== 'error') timer = setTimeout(poll, document.visibilityState === 'visible' ? 8000 : 30000);
    } catch (e) {
      if (e && e.status === 404) { delete p.boost.job; await save(); say('這次比對的紀錄已經不在後端（超過 7 天或被清除），請重新上傳。'); draw(); return; }
      say('暫時讀不到進度，稍後再試：' + (e && e.message || e)); timer = setTimeout(poll, 20000);
    }
  }

  async function setState(it, state) {
    if (p.pipeline) return toast('後端還在處理這場的逐字稿，做完再改。', 'err');
    const want = state === 'yes';
    await flush();
    if (want !== on(it) && !setBoostItem(p, it, want)) {
      toast(it.target === 'src' || it.target === 'text' ? '這一處的文字後來改過了，找不到原來的位置，請在上面直接修改。' : '這一處的譯文後來改過了，找不到原來的位置，請直接修改譯文。', 'err');
      return;
    }
    const changed = want !== on(it);
    it.state = state;
    if (changed && it.target !== 'tr') markTranslationStale(p);
    await save();
    if (changed) { if (it.target === 'tr') onTranslation(); else { await onText(); onTranslation(); } }
    draw();
  }

  async function play(it, which, box) {
    if (playing) { playing.pause(); playing = null; }
    const el = h('audio.player', { controls: true, autoplay: true }), note = h('span.hint', { role: 'status' }, '正在載入…');
    box.replaceChildren(el, note);
    try {
      let blob = null, seek = 0;
      const t = which === 'main' ? mainTimeOf(p, it) : Number(it.t2) || 0;
      if (which === 'main' && !(cloudSourceOf(p) || {}).fileId) {
        blob = await getOriginalFile(p); seek = Math.max(0, t - 5);
        if (!blob) throw new Error('這台裝置上找不到主錄音');
      } else blob = await (await apiRaw(`/translate/learn-jobs/${encodeURIComponent(it.job)}/clip?which=${which}&t=${Math.round(t)}`)).blob();
      if (!el.isConnected) return;
      const url = URL.createObjectURL(blob);
      el.src = url; el.addEventListener('ended', () => URL.revokeObjectURL(url), { once: true });
      if (seek) el.addEventListener('loadedmetadata', () => { el.currentTime = seek; }, { once: true });
      note.textContent = `${which === 'main' ? '主錄音' : '第二份錄音'}約 ${fmtTime(t)}（位置是估的，可能差幾秒）`;
      playing = el;
    } catch (e) { box.replaceChildren(h('span.hint.err', { role: 'alert' }, e && e.status === 404 ? '後端已經沒有這份錄音了（保留 7 天）。' : '不能播放：' + (e.message || e))); }
  }

  function row(it) {
    const box = h('div.boost-play'), used = on(it);
    const btn = (label, state, main) => h('button.btn.sm' + (main ? '.primary' : ''), { type: 'button', onclick: ev => withBusy(ev.currentTarget, '處理中…', () => setState(it, state), { minMs: 0 }) }, label);
    return h('li.boost-item', { 'data-state': it.state },
      h('div.boost-head', null, h('span.chip', null, KIND_ZH[it.kind] || ''), it.why ? h('span.muted', null, it.why) : null),
      h('div.boost-text', null, h('span.boost-lab', null, '原來'), h('del', null, it.from)),
      h('div.boost-text', null, h('span.boost-lab', null, it.target === 'src' ? '可能是' : '建議'), h('ins', null, it.to)),
      h('div.row.wrap', null,
        ...(it.state === 'todo' ? [btn('採用', 'yes', true), btn('不採用', 'no')] : used ? [btn('還原', 'no')] : [btn('改為採用', 'yes')]),
        h('button.btn.sm.quiet', { type: 'button', onclick: () => play(it, 'main', box) }, icon('headphones'), '主錄音'),
        h('button.btn.sm.quiet', { type: 'button', onclick: () => play(it, 'second', box) }, icon('headphones'), '第二份')),
      box);
  }
  const openSet = new Set();
  function group(key, title, items, extra) {
    if (!items.length) return null;
    const d = h('details.boost-group', { open: key === 'todo' ? !openSet.has('x-todo') : openSet.has(key) }, h('summary', null, `${title}（${items.length}）`), extra || null, h('ul', null, items.map(row)));
    d.addEventListener('toggle', () => { const k = key === 'todo' ? 'x-todo' : key, want = key === 'todo' ? !d.open : d.open; if (want) openSet.add(k); else openSet.delete(k); });
    return d;
  }
  function draw() {
    drawForm();
    const items = (p.boost && p.boost.items) || [], by = f => items.filter(f);
    const todo = by(x => x.state === 'todo'), auto = by(x => x.state === 'auto'), yes = by(x => x.state === 'yes'), no = by(x => x.state === 'no');
    if (!(p.boost && p.boost.job)) badge.textContent = todo.length ? `　【${todo.length} 處待確認】` : items.length ? '　【已補強】' : '';
    const undoAll = h('button.btn.sm', { type: 'button', onclick: async ev => {
      if (!await confirmBox('全部還原？', `把自動採用的 ${auto.length} 處都改回原來的文字。你自己按「採用」的不動。`, '全部還原')) return;
      await withBusy(ev.currentTarget, '還原中…', async () => {
        await flush(); let miss = 0, text = false;
        for (const it of auto) { if (setBoostItem(p, it, false)) { it.state = 'no'; if (it.target === 'text') text = true; } else miss++; }
        if (text) markTranslationStale(p);
        await save(); if (text) await onText(); onTranslation(); draw();
        toast(miss ? `已還原；有 ${miss} 處的文字後來改過，沒有動。` : '已全部還原');
      });
    } }, '全部還原');
    list.replaceChildren(...[
      group('todo', '等你確認', todo), group('auto', '已自動採用', auto, h('div.row.wrap', null, undoAll)), group('yes', '你採用的', yes), group('no', '沒有採用', no),
      items.some(x => on(x) && x.target !== 'tr') && hasTranslation(p) ? h('p.hint', null, '逐字稿改過之後，譯文要再翻一次才會跟上。') : null,
    ].filter(Boolean));
  }
  card._draw = () => { if (!busy && !card.contains(document.activeElement)) draw(); };
  draw();
  if (p.boost && p.boost.job) { say('正在讀取比對進度…'); setTimeout(poll, 300); }
  return card;
}
