// 0.51.0：匯出列先畫出同樣的按鈕，使用者按下去才載入 Word／PDF／TXT 匯出功能。
import { h, toast } from './ui.js';

let loaded = null, pending = null;
export function loadExport() {
  if (loaded) return Promise.resolve(loaded);
  if (!pending) pending = import('./export.js').then(m => (loaded = m)).catch(e => { pending = null; throw e; });
  return pending;
}

export function exportBar(getBlocks, getName, opts = {}) {
  if (loaded) return loaded.exportBar(getBlocks, getName, opts);
  const lead = 'btn' + (opts.lead ? ' primary' : '');
  const bar = h('div.xbar', { 'data-export-lazy': '' }, h('span.xbar-label', null, opts.label || '匯出'));
  let busy = false;
  const activate = async index => {
    if (busy) return;
    busy = true;
    try {
      const m = await loadExport();
      if (!bar.isConnected) return;
      const real = m.exportBar(getBlocks, getName, opts);
      bar.replaceWith(real);
      const target = index === 0 ? [...real.querySelectorAll(':scope > button')][0]
        : index === 1 ? [...real.querySelectorAll(':scope > button')][1]
        : real.querySelector('.pmore-btn');
      if (target) target.click();
    } catch {
      toast('匯出功能載入失敗，請確認網路後再試一次。', 'err');
    } finally { busy = false; }
  };
  bar.append(
    h('button.' + lead.replace(' ', '.'), { type: 'button', onclick: () => activate(0) }, 'Word'),
    h('button.' + lead.replace(' ', '.'), { type: 'button', onclick: () => activate(1) }, 'PDF'),
    h('div.pmore', null, h('button.btn.pmore-btn', { type: 'button', 'aria-expanded': 'false', 'aria-haspopup': 'true', 'aria-label': '更多匯出方式', onclick: () => activate(2) }, '更多 ▾'))
  );
  return bar;
}
