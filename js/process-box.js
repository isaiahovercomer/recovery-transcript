// 0.39.0：上傳／錄音時的「整理程度」選項：完整整理（預設）或只轉寫；完整整理時可以關掉去贅字、關掉自動核對書報。
// 選擇存在這台裝置（localStorage），之後每次開新的後端流程都照這個做；自動核對書報同步「設定」裏的同一個開關。
import { h } from './ui.js';
import { settings } from './store.js';
import { readProcessOptions, writeProcessOptions, processSummary } from './flow-ui.js';

export function processBox({ storage = (typeof localStorage !== 'undefined' ? localStorage : null), onChange = null } = {}) {
  let o = readProcessOptions(storage);
  const mk = (value, title, tip) => {
    const r = h('input', { type: 'radio', name: 'proc-mode-' + Math.random().toString(36).slice(2, 7), value, checked: o.mode === value });
    return { r, row: h('label.qopt' + (o.mode === value ? '.on' : ''), null, r, h('span', null, h('span.qopt-title', null, h('b', null, title)), h('small.qtip', null, tip))) };
  };
  const full = mk('full', '完整整理（預設）', '逐字辨識後，自動去贅字、用字與經文校正、分段');
  const only = mk('transcribe', '只轉寫', '辨識完就停：只有最原始的逐字稿，不去贅字、不校正、不分段、不核對書報。省時間也少用 AI；要整理時再按「接著整理」');
  full.r.name = only.r.name;
  const clean = h('input', { type: 'checkbox', checked: o.clean });
  const quotes = h('input', { type: 'checkbox', checked: settings.get().autoQuotes !== false });
  const sum = h('small.qtip.proc-sum');
  const paint = () => {
    full.row.classList.toggle('on', o.mode === 'full'); only.row.classList.toggle('on', o.mode === 'transcribe');
    const off = o.mode === 'transcribe';
    clean.disabled = off; quotes.disabled = off;
    sum.textContent = processSummary(o, quotes.checked);
  };
  const save = () => {
    o = writeProcessOptions({ mode: only.r.checked ? 'transcribe' : 'full', clean: clean.checked }, storage);
    paint(); if (onChange) onChange(o);
  };
  full.r.onchange = only.r.onchange = save;
  clean.onchange = save;
  quotes.onchange = () => { settings.set({ autoQuotes: quotes.checked }); paint(); };
  const box = h('div.qbox.procbox', { 'data-procbox': '' },
    h('div.proc-title', null, h('b', null, '整理程度')),
    full.row, only.row,
    h('div.proc-sub', null,
      h('label.tog', null, clean, ' 去贅字（唔、嗯、重複的字）'),
      h('label.tog', null, quotes, ' 自動核對書報（吻合度高的直接採用出版原文）')),
    sum);
  paint();
  return box;
}
