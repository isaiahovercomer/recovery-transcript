// 「讓範本學習」卡片（0.33.0）：定稿存成範例、比對 AI 初稿與定稿找出新規則、名單與詞彙建議；產生紀要時取範例。範例全文只有範本擁有者與管理者看得到；共用範本給別人用時由後端放進提示詞。
import { copyTemplate } from './template-copy.js';
import { exampleSources } from './manual-notes.js';
import { h, toast, modal, confirmBox, withBusy } from './ui.js';
import { api, currentUser } from './auth.js';
import { settings } from './store.js';
import { generateJSON } from './gemini.js';
import { normalizeChinese, loadOpenCC } from './text.js';
import { templateFor, applyTemplate, clearTemplateCache } from './template-ui.js';
import { canStartAi, isQuotaStop } from './template-builder-logic.js';
import { rosterSuggestions, glossarySuggestions, learnPrompt, normalizeLearned, applyLearning, examplesMarker } from './template-examples.js';

/** 產生紀要要用的範例。自己的範本（或管理者）：拿到全文，在前台挑；別人的共用／官方範本：只拿到份數，
 *  回 { marker, count }，提示詞裏放記號，由後端換成範例（使用者看不到原文）。 */
export async function examplesForGeneration(p) {
  try {
    const tpl = templateFor(p); if (!tpl) return { list: [] };
    const d = await api('/templates/' + encodeURIComponent(tpl.id) + '/examples');
    // 1.27.0：擁有者沒打開「共用時也參考範例」時 shared 為 false、份數 0，就不送記號
    if (d && d.hidden) return d.count > 0 && d.shared !== false ? { marker: examplesMarker(tpl.id), count: d.count } : { list: [] };
    return { list: (d && d.examples) || [] };
  } catch { return { list: [] }; }
}
/** 0.37.0：「存成範例」可以選來源——歸納總結（定稿）或人工記錄；兩份各存一份，互不覆蓋 */
async function saveExample(p, tpl) {
  const srcs = exampleSources(p);
  if (!srcs.length) return toast('還沒有可以存的內容', 'err');
  const radios = srcs.map((x, i) => ({ x, el: h('input', { type: 'radio', name: 'ex-src', value: x.key, checked: i === 0 }) }));
  const body = h('div', null,
    srcs.length > 1 ? h('fieldset.ex-src', null, h('legend', null, '要存哪一份？'), ...radios.map(r => h('label.chk', null, r.el, ` ${r.x.label}（${r.x.text.length.toLocaleString()} 字）`))) : null,
    h('p', null, '將儲存完整內容，包括健康與私事。全文只有你和管理者看得到；只供此範本的 AI 參考（範本共用後，別人用它產生記錄時 AI 也會參考，但他們看不到原文）。'));
  if (!await modal('存成範例？', body, [['取消', false], ['儲存', true, 'primary']])) return;
  const pick = (radios.find(r => r.el.checked) || radios[0]).x;
  try {
    const d = await api('/templates/' + encodeURIComponent(tpl.id) + '/examples', { method: 'POST', body: { meetingId: pick.meetingId, source: pick.key, title: (p.meeting?.name || p.name || '') + (pick.key === 'manual' ? '（人工記錄）' : ''), meetDate: p.date || '', text: pick.text } });
    toast((d.replaced ? '已更新範例' : '已存成範例') + (pick.key === 'manual' ? '（人工記錄）' : ''));
  } catch (e) { toast(e.message, 'err'); }
}
export function learnCard(p, { save, onTemplateChanged } = {}) {
  const box = h('div.learn-card', null, h('p.hint', null, '正在讀取範本…'));
  let tpl, rules = [], stopMsg = '';
  const draw = () => {
    if (!tpl.editable) { box.replaceChildren(h('p.hint', null, '只有範本擁有者或管理者可以儲存範例。'), h('button.btn.sm', {type:'button', onclick: async () => { try { const d = await copyTemplate(tpl); applyTemplate(p,d.template); clearTemplateCache(); await save(); onTemplateChanged(); } catch(e) { toast(e.message, 'err'); } }}, '複製成我的範本')); return; }
    const selected = {rules:[], roster:[], glossary:[]};
    const group = (title, items, key) => items.length ? h('div.learn-group', null, h('b', null, title), items.map(item => { const cb = h('input', {type:'checkbox', checked:true}); selected[key].push({cb,item}); return h('label.learn-item', null, cb, h('span', null, typeof item === 'string' ? item : item.text, item.why ? h('small', null, item.why) : null)); })) : null;
    const roster = rosterSuggestions(p.minutes, tpl.body.roster || []), glossary = glossarySuggestions(p.corrections, tpl.body.glossary || []);
    box.replaceChildren(h('div.row.wrap', null,
      h('button.btn.sm', {type:'button', onclick: () => saveExample(p, tpl)}, '存成範例'),
      h('button.btn.sm', {type:'button', disabled:!p.minutesDraft || !String(p.minutes || '').trim() || p.minutesDraft === p.minutes, onclick: async ev => { const gate = canStartAi(currentUser()); if (gate) return modal('不能使用 AI', gate); stopMsg = ''; await withBusy(ev.currentTarget, '正在比對…', async () => { try { await loadOpenCC(); const {data} = await generateJSON([{text:'【AI 初稿】\n' + p.minutesDraft + '\n\n【定稿】\n' + p.minutes}], {system:learnPrompt({draft:p.minutesDraft, final:p.minutes, template:tpl}), model:settings.get().models.analyze, thinking:'low'}); rules = normalizeLearned(data, tpl.body.learnedRules, normalizeChinese); draw(); } catch(e) { if (isQuotaStop(e)) { stopMsg = 'AI 額度已用完（花費上限），已經停止，不會自動重試。請管理者調高上限或等額度重置後再按一次。'; draw(); return; } throw e; } }, {err:'比對失敗：'}); }}, '比對初稿，找出新規則')),
      stopMsg ? h('p.err.learn-stop', { role: 'status' }, stopMsg) : null, group('建議規則', rules, 'rules'), group('加進常出席名單', roster, 'roster'), group('加進範本詞彙', glossary, 'glossary'),
      h('button.btn.sm', {type:'button', disabled:!rules.length && !roster.length && !glossary.length, onclick: async () => { const chosen = Object.fromEntries(Object.entries(selected).map(([k,v]) => [k,v.filter(x => x.cb.checked).map(x => x.item)])); const n = chosen.rules.length + chosen.roster.length + chosen.glossary.length; if (!n) return toast('請先勾選要加入的項目', 'err'); try { const body = applyLearning(tpl.body, {...chosen, label:p.date || ''}); const d = await api('/templates/' + encodeURIComponent(tpl.id), {method:'PUT', body:{body, rev:tpl.rev, note:`從定稿學到 ${chosen.rules.length} 條規則，加入 ${chosen.roster.length} 個名單和 ${chosen.glossary.length} 個詞彙`}}); applyTemplate(p,d.template); clearTemplateCache(); await save(); toast(`已存成第 ${d.template.rev} 版`); onTemplateChanged(); } catch(e) { toast(e.message, 'err'); } }}, '把勾選的寫進範本'));
  };
  // 0.34.1：記錄改過後由呼叫端叫 refresh()，「比對初稿」按鈕與名單建議跟着更新（以前要重開頁面才會亮）
  box.refresh = () => { if (tpl) draw(); };
  const snap = templateFor(p);
  api('/templates/' + encodeURIComponent(snap.id)).then(d => {tpl=d.template; draw();}).catch(e => box.replaceChildren(h('p.hint', null, '無法讀取範本：' + e.message)));
  return box;
}
