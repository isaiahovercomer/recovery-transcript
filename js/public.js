// 免登入的公開信息與記錄：列表與閱讀頁。
import { h, toast, loadingEl } from './ui.js';
import { API } from './auth.js';
import { blocksToHtml, blocksToText } from './doc.js';
import { mountOutlineNav } from './outline-nav.js';
import { exportBasename, withExt } from './filenames.js';
import { exportPdf } from './export.js';
import { hideEmptyMinuteMeta } from './minute-meta.js';

const HEX = /^#[0-9a-fA-F]{3,8}$/;
const RGBA = /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(?:,\s*(?:0|1|0?\.\d+))?\s*\)$/;
export const kindLabel = k => k === 'minutes' ? '會議記錄' : '聚會信息逐字稿';

function cleanRun(r) {
  if (!r || typeof r !== 'object') return null;
  const t = String(r.t ?? '').replace(/\0/g, '').slice(0, 8000);
  if (!t) return null;
  const o = { t };
  if (typeof r.color === 'string' && (HEX.test(r.color) || RGBA.test(r.color))) o.color = r.color;
  if (typeof r.bg === 'string' && (HEX.test(r.bg) || RGBA.test(r.bg))) o.bg = r.bg;
  if (r.italic) o.italic = true;
  if (r.bold) o.bold = true;
  if (r.u) o.u = true;
  return o;
}
export function safeBlocks(blocks) {
  if (!Array.isArray(blocks)) return [];
  return blocks.map(b => {
    if (!b || typeof b !== 'object') return null;
    const k = ['doctitle', 'subject', 'msgno', 'msgtitle', 'reading', 'point', 'verses', 'heading', 'verse', 'quote', 'speaker', 'p', 'text', 'table'].includes(b.k) ? b.k : 'text';
    if (k === 'table') {
      const rows = Array.isArray(b.rows) ? b.rows.slice(0, 80).map(row => (Array.isArray(row) ? row.slice(0, 8).map(cell => (Array.isArray(cell) ? cell.map(cleanRun).filter(Boolean) : [])) : [])) : [];
      const head = Array.isArray(b.head) ? b.head.slice(0, 8).map(c => String(c ?? '').slice(0, 200)) : null;
      return { k, cols: b.cols || 0, head, rows, runs: [] };
    }
    const runs = Array.isArray(b.runs) ? b.runs.map(cleanRun).filter(Boolean) : [];
    if (!runs.length) return null;
    const out = { k, runs };
    if (b.level) out.level = Math.max(0, Math.min(5, b.level | 0));
    if (k === 'point') out.label = String(b.label || '').slice(0, 40);
    return out;
  }).filter(Boolean);
}

export function showDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return '未填日期';
  const [y, m, d] = s.split('-');
  return `${y}年${Number(m)}月${Number(d)}日`;
}

export function pageHref(id) {
  return 'page.html?id=' + encodeURIComponent(id);
}
async function getJson(path) {
  const r = await fetch(API + path);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error((d.error && d.error.message) || '無法讀取');
    e.status = r.status;
    throw e;
  }
  return d;
}

export async function viewPublicList(el) {
  el.replaceChildren(loadingEl('正在載入公開列表…'));
  let kind = 'all';
  let q = '';
  const input = h('input.inp', { placeholder: '搜尋標題、日期或內容', 'aria-label': '搜尋公開信息與記錄', value: '' });
  const host = h('div.public-list');
  const filters = h('div.kindbar');
  let seq = 0;
  async function load() {
    const my = ++seq; // 0.34.1：較早送出的搜尋晚回來時不蓋掉新的結果
    host.replaceChildren(loadingEl(q ? '正在搜尋…' : '正在載入公開列表…'));
    try {
      const data = await getJson('/public/pages?kind=' + encodeURIComponent(kind) + '&q=' + encodeURIComponent(q));
      if (my !== seq) return;
      const pages = data.pages || [];
      host.replaceChildren(pages.length ? h('div.plist', null, pages.map(card)) : h('p.hint', null, q ? '沒有符合的公開頁面。' : '目前還沒有公開的聚會信息或會議記錄。'));
    } catch (e) {
      if (my !== seq) return;
      host.replaceChildren(h('div.notice.warn', null, '公開列表暫時讀不到：' + e.message));
    }
  }
  const opts = [['all', '全部'], ['transcript', '聚會信息逐字稿'], ['minutes', '會議記錄']];
  function paintFilters() {
    filters.replaceChildren(...opts.map(([id, label]) => h('button.btn.sm' + (kind === id ? '.primary' : ''), { type: 'button', onclick: () => { kind = id; paintFilters(); load(); } }, label)));
  }
  let timer;
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { q = input.value.trim(); load(); }, 280); });
  paintFilters();
  el.replaceChildren(
    h('h1.pagetitle', null, '公開信息與記錄'),
    h('p.hint', null, '這裏是已發佈的聚會信息逐字稿與會議記錄。不必登入就能依照日期、名稱與類別閱讀。只給自己參看的聚會不會出現在這裏。'),
    h('div.row.wrap.filters', null, input),
    filters,
    host);
  load();
}
function card(p) {
  return h('a.pcard', { href: '#/read/' + encodeURIComponent(p.id) },
    h('div.pc-top', null, h('b', null, p.title || '未命名'), h('span.muted', null, `${showDate(p.date)}・${kindLabel(p.kind)}`)),
    h('div.chips', null, h('span.chip.ok', null, kindLabel(p.kind))),
    h('div.pc-next', null, '閱讀 ›'));
}

export async function viewPublicRead(el, id, { standalone = false } = {}) {
  el.replaceChildren(loadingEl('正在載入這篇公開頁面…'));
  let page;
  try { page = await getJson('/public/pages/' + encodeURIComponent(id)); }
  catch (e) {
    el.replaceChildren(
      h('a.back', { href: standalone ? 'index.html#/pages' : '#/pages' }, '‹ 公開信息與記錄'),
      h('div.notice.warn', null, e.status === 404 ? '找不到這篇公開頁面，或是已經下架。' : e.message));
    return;
  }
  const blocks = hideEmptyMinuteMeta(safeBlocks(page.blocks));
  const link = new URL(pageHref(page.id), location.href).href;
  document.title = (page.title || '公開頁面') + '｜主恢復信息逐字稿與會議記錄生成器';
  const article = h('article.reader-article.doc');
  article.innerHTML = blocksToHtml(blocks) || '<p class="hint">（這篇沒有正文）</p>';
  const photos = (page.showPhotos && page.photos || []).map(f => h('figure', null,
    h('img', { src: API + '/public/pages/' + encodeURIComponent(page.id) + '/photos/' + encodeURIComponent(f.id), alt: f.name || '照片' }),
    h('figcaption', null, f.name || '照片')));
  const nodes = [
    h('a.back', { href: standalone ? 'index.html#/pages' : '#/pages' }, '‹ 公開信息與記錄'),
    h('header.reader-head', null,
      h('div.reader-meta', null, h('span.chip.ok', null, kindLabel(page.kind)), h('span', null, showDate(page.date))),
      h('h1.reader-title', null, page.title || '未命名')),
    h('div.reader-tools.xbar', null,
      h('div.xgrp.xgrp-file', null,
        h('button.xbtn.xbtn-file', { type: 'button', onclick: () => { downloadText(page, blocks); toast('已產生 TXT，開始下載'); } }, 'TXT'),
        h('button.xbtn.xbtn-file', { type: 'button', onclick: async ev => {
          const btn = ev.currentTarget;
          btn.disabled = true;
          const old = btn.textContent; btn.textContent = '正在準備 PDF…';
          try { await exportPdf(blocks, exportBasename({ name: page && page.title, type: page && page.kind === 'minutes' ? 'meeting' : 'message' }, page && page.kind === 'minutes' ? 'minutes' : 'transcript')); }
          finally { btn.disabled = false; btn.textContent = old; }
        } }, 'PDF'),
        h('button.xbtn.xbtn-file', { type: 'button', onclick: () => { toast('即將開啟列印預覽（連接印表機時使用）'); setTimeout(() => window.print(), 80); } }, '列印')),
      h('div.xgrp.xgrp-send', null,
        h('button.xbtn.xbtn-send', { type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(link); toast('已複製連結'); } catch { toast('無法複製，請自行選取連結', 'err'); } } }, '複製連結'),
        h('a.xbtn.xbtn-send', { href: link, target: '_blank', rel: 'noopener' }, standalone ? '在新分頁開啟' : '開啟公開閱讀頁'))),
    article,
  ];
  if (photos.length) nodes.push(h('section.reader-photos', null, h('h2.sec', null, '聚會照片'), h('div.gallery', null, photos)));
  el.replaceChildren(h('div.reader-column', null, ...nodes));
  mountOutlineNav(article, { blocks, root: el });
}

function downloadText(page, blocks) {
  const blob = new Blob(['\uFEFF' + blocksToText(blocks)], { type: 'text/plain;charset=utf-8' });
  const kind = page && page.kind === 'minutes' ? 'minutes' : 'transcript';
  const stem = exportBasename({ name: page && page.title, type: kind === 'minutes' ? 'meeting' : 'message' }, kind);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = withExt(stem, 'txt');
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
