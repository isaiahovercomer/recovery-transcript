// 0.51.0：按需載入的功能模組（help）
import { main } from './app.js';
import { h } from './ui.js';
import { withHelpHeadingIds, helpTocHtml } from './help-toc.js';


/* ================= 使用說明 ================= */
async function viewHelp() {
  const el = main(); el.replaceChildren(h('p.hint.loading', { role: 'status' }, h('i.spin.sm', { 'aria-hidden': 'true' }), h('span', null, '載入中…')));
  let HELP;
  try { ({ HELP } = await import('./help-content.js')); }
  catch { el.replaceChildren(h('p.notice.warn', null, '說明載入失敗，請確認網路後重新整理。')); return; }
  if (!/^#\/help/.test(location.hash)) return;   // 載入期間已換頁
  el.replaceChildren();
  const { html, sections } = withHelpHeadingIds(HELP);
  el.append(h('h1.pagetitle', null, '使用說明'), h('div.card.prose', { html: helpTocHtml(sections) + html }));
  el.querySelectorAll('.help-toc a[data-help-id]').forEach(a => {
    a.addEventListener('click', ev => {
      ev.preventDefault();
      const target = document.getElementById(a.getAttribute('data-help-id'));
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
}
export { viewHelp };
