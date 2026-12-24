// 管理後台「翻譯學習」：列出從口譯錄音比對出來的差異，管理者一筆一筆選哪個版本好；
// 要加規則時選「加到術語表」或「加成寫法規則」（兩種每筆自己選）。確認前不影響任何翻譯。
import { h, toast, withBusy, loadingEl } from './ui.js';
import { api } from './auth.js';

const DIR_ZH = { en2zh: '英文→中文', zh2en: '中文→英文' };
let state = { status: 'pending', dir: '' };

export function lessonsPanel() {
  const box = h('div', null);
  const list = h('div', null, loadingEl ? loadingEl('讀取中…') : '讀取中…');
  const rulesBox = h('div', null);
  const head = h('div.row.wrap', null);
  const draw = async () => {
    list.replaceChildren(loadingEl ? loadingEl('讀取中…') : '讀取中…');
    let r;
    try { r = await api(`/admin/lessons?status=${state.status}${state.dir ? '&dir=' + state.dir : ''}`); }
    catch (e) { list.replaceChildren(h('div.notice.warn', null, '讀取失敗：' + e.message)); return; }
    const c = r.counts || {};
    head.replaceChildren(
      ...[['pending', `待確認（${c.pending || 0}）`], ['approved', `已確認（${c.approved || 0}）`], ['rejected', `已略過（${c.rejected || 0}）`]].map(([k, t]) =>
        h('button.btn.sm' + (state.status === k ? '.primary' : ''), { type: 'button', onclick: () => { state.status = k; draw(); } }, t)),
      h('select.inp.sm', { onchange: e => { state.dir = e.target.value; draw(); } },
        h('option', { value: '', selected: !state.dir }, '兩個方向'), h('option', { value: 'en2zh', selected: state.dir === 'en2zh' }, DIR_ZH.en2zh), h('option', { value: 'zh2en', selected: state.dir === 'zh2en' }, DIR_ZH.zh2en)));
    list.replaceChildren(...(r.lessons.length ? r.lessons.map(l => row(l, draw)) : [h('p.hint', null, state.status === 'pending' ? '目前沒有待確認的差異。' : '這裡還沒有項目。')]));
  };
  const drawRules = async () => {
    let r;
    try { r = await api('/admin/rules'); } catch (e) { rulesBox.replaceChildren(h('div.notice.warn', null, e.message)); return; }
    rulesBox.replaceChildren(h('h3.sec', null, `已加入的規則（${r.rules.length}）`),
      h('p.hint', null, '術語表最多帶 80 筆、寫法規則最多帶 25 條給翻譯，較新的優先；不要的可以關掉或刪除。'),
      ...(r.rules.length ? r.rules.map(x => h('div.row.wrap', { style: { opacity: x.enabled ? 1 : .5 } },
        h('span.chip', null, DIR_ZH[x.dir] + '・' + (x.kind === 'glossary' ? '術語' : '寫法')), h('span', { style: { flex: 1 } }, x.text),
        h('button.btn.sm', { type: 'button', onclick: async e => { await withBusy(e.currentTarget, '…', async () => { await api('/admin/rules', { method: 'POST', body: { id: x.id, enabled: !x.enabled } }); }); drawRules(); } }, x.enabled ? '關閉' : '開啟'),
        h('button.btn.sm', { type: 'button', onclick: async e => { await withBusy(e.currentTarget, '…', async () => { await api('/admin/rules', { method: 'POST', body: { id: x.id, remove: true } }); }); drawRules(); } }, '刪除'))) : [h('p.hint', null, '還沒有規則。')]));
  };
  box.append(h('h1.pagetitle', null, '翻譯學習'),
    h('p.hint', null, '使用者上傳現場口譯錄音後，系統比對出「口譯說得比 AI 譯文好」的地方，放在這裡。每一筆你選：採用哪個版本、要不要加成規則（術語或寫法）。你確認之前，不會影響任何翻譯。'),
    head, list, rulesBox);
  draw(); drawRules();
  box._refreshRules = drawRules;
  return box;
}

function row(l, redraw) {
  const pending = l.status === 'pending';
  const termFrom = h('input.inp.sm', { value: l.term_from || '', placeholder: '原詞（AI 用的）' });
  const termTo = h('input.inp.sm', { value: l.term_to || '', placeholder: '採用的譯法' });
  const style = h('input.inp.sm', { value: l.style_text || '', placeholder: '一句通用的寫法規則', style: { width: '100%' } });
  const custom = h('textarea.inp', { rows: 2, placeholder: '自己改：填你要採用的寫法', style: { width: '100%' } });
  const addAs = h('select.inp.sm', null,
    h('option', { value: 'glossary' }, '加到術語表'), h('option', { value: 'style' }, '加成寫法規則'), h('option', { value: 'none' }, '不加規則'));
  addAs.value = l.term_from && l.term_to ? 'glossary' : (l.style_text ? 'style' : 'none');
  const decide = async (choice, btn) => {
    const body = { id: l.id, choice, addAs: choice === 'skip' || choice === 'ai' ? 'none' : addAs.value, term_from: termFrom.value, term_to: termTo.value, text: style.value, final_text: custom.value };
    if (choice === 'ai' && addAs.value !== 'none') body.addAs = 'none';
    await withBusy(btn, '儲存中…', async () => { await api('/admin/lessons/decide', { method: 'POST', body }); toast('已記錄'); }, { err: '儲存失敗：' });
    redraw();
  };
  return h('div.card', null,
    h('div.hint', null, `${DIR_ZH[l.dir]}${l.status !== 'pending' ? '・' + ({ ai: '採用 AI 譯文', interp: '採用口譯', custom: '自己改的', skip: '略過' }[l.choice] || '') : ''}`),
    h('div', null, h('b', null, 'AI 譯文：'), l.ai_text),
    h('div', null, h('b', null, '口譯：'), l.interp_text),
    ...(l.reason ? [h('div.hint', null, '為什麼口譯較好：' + l.reason)] : []),
    ...(l.final_text && l.status !== 'pending' ? [h('div', null, h('b', null, '最後採用：'), l.final_text)] : []),
    ...(pending ? [
      h('div.row.wrap', null, h('span', null, '術語：'), termFrom, h('span', null, '＝'), termTo),
      h('div', null, h('span', null, '寫法規則：'), style),
      custom,
      h('div.row.wrap', null, h('span', null, '要加成：'), addAs),
      h('div.row.wrap', null,
        h('button.btn.sm', { type: 'button', onclick: e => decide('ai', e.currentTarget) }, '採用 AI 譯文（不加規則）'),
        h('button.btn.sm.primary', { type: 'button', onclick: e => decide('interp', e.currentTarget) }, '採用口譯（加入規則）'),
        h('button.btn.sm', { type: 'button', onclick: e => { if (!custom.value.trim()) { toast('請先在上面框填你要採用的寫法'); return; } decide('custom', e.currentTarget); } }, '採用我改的（加入規則）'),
        h('button.btn.sm', { type: 'button', onclick: e => decide('skip', e.currentTarget) }, '略過'))] : []));
}
