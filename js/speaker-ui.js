// 「認出發言者」（0.34.0）：第 2 步交通會議的發言者對應表；AI 建議、人工確認後套用到逐字稿與會議記錄，並可記在範本裏當下次的提示。
import { h, toast, modal, withBusy } from './ui.js';
import { api, currentUser } from './auth.js';
import { settings } from './store.js';
import { generateJSON } from './gemini.js';
import { normalizeChinese, loadOpenCC } from './text.js';
import { templateFor, applyTemplate, clearTemplateCache } from './template-ui.js';
import { canStartAi, isQuotaStop } from './template-builder-logic.js';
import { segmentSpeakers, nameFor, speakerPrompt, speakerInput, normalizeMapping, unifyNames, mappingToSpeakers, minutesReplacements, applyToMinutes, mergeHints } from './speaker-map.js';

export function speakerEditor(p, { save, refresh, legacy }) {
  const segments = segmentSpeakers(p); if (!segments.length) return null;
  const snap = templateFor(p), body = snap?.body || {}, roster = body.roster || [];
  const names = roster.map(r => typeof r === 'string' ? r.split(/[｜|]/)[0].trim() : r?.name).filter(Boolean);
  let rows = [], hints = [], template = null;
  const review = h('div.spk-review'), option = h('div'), stop = h('p.err.spk-stop', { role: 'status', hidden: true });
  const box = h('details.corr', {open: segments.some(s => !nameFor(p,s.i,s.spk))}, h('summary', null, '認出發言者'));
  const draw = () => {
    const unified = unifyNames(rows); rows = unified.rows;
    const listId = 'spk-names';
    const available = [...new Set([...names, ...rows.map(r => r.name).filter(Boolean), ...Object.values(p.speakers || {}).filter(Boolean)])];
    const summary = h('p.hint', null, `認出 ${unified.summary.people.length} 位，${unified.summary.unknown} 個標記還沒有名字`);
    const table = h('div.spk-table', null, rows.map((row, index) => {
      const sample = segments.find(s => s.i === row.i && s.spk === row.spk)?.lines[0] || '';
      const input = h('input.inp.sm', {value:row.name, list:listId, placeholder:'輸入名字', 'aria-label':`第 ${row.i + 1} 段 ${row.spk} 的名字`, oninput: ev => { rows[index].name = ev.target.value; }});
      return h('div.spk-row' + (row.confidence === 'low' ? '.spk-low' : ''), null,
        h('span', {'data-label':'段落'}, `第 ${row.i + 1} 段`), h('span', {'data-label':'標記'}, row.spk),
        h('small', {'data-label':'說過的話'}, sample), h('label', {'data-label':'名字'}, input),
        h('span', {'data-label':'把握度', title:row.why}, {high:'高',medium:'中',low:'低'}[row.confidence]));
    }));
    review.replaceChildren(summary, h('datalist', {id:listId}, available.map(n => h('option', {value:n}))),
      h('div.spk-head', null, ...['段落','標記','說過的話','名字','把握度'].map(x => h('b', null, x))), table, option,
      h('button.btn.primary.sm', {type:'button', onclick: async () => {
        await loadOpenCC();
        rows = unifyNames(rows.map(r => ({...r, name:normalizeChinese(r.name.trim())}))).rows;
        const result = minutesReplacements(rows, p.speakers || {});
        p.speakers = mappingToSpeakers(rows, p.speakers || {});
        if (p.minutes) p.minutes = applyToMinutes(p.minutes, result.replacements);
        await save(); toast('已套用發言者名稱');
        // 先把提示記進範本、重畫畫面，再告知未改的標記（提示視窗不擋後續動作）
        if (template?.editable && option.querySelector('input')?.checked) {
          try { const d = await api('/templates/' + encodeURIComponent(template.id), {method:'PUT', body:{body:mergeHints(template.body, hints, rows), rev:template.rev, note:'記下發言者提示'}}); template = d.template; applyTemplate(p,d.template); clearTemplateCache(); await save(); }
          catch(e) { toast('範本提示儲存失敗：' + e.message, 'err'); }
        }
        refresh();
        const keep = [...result.ambiguous.map(x => `${x}（不同段落是不同的人）`), ...(result.unresolved || []).map(x => `${x}（有段落還沒填名字）`)];
        if (keep.length && p.minutes) modal('部分標記未更改', `以下標記在會議記錄裏保留原樣，請核對後自行改：${keep.join('、')}`);
      }}, '套用到逐字稿和會議記錄'));
  };
  box.append(h('div.row.wrap', null,
    h('button.btn.sm', {type:'button', onclick: async ev => {
      const gate = canStartAi(currentUser()); if (gate) return modal('不能使用 AI', gate);
      stop.hidden = true; await withBusy(ev.currentTarget, '正在辨認…', async () => { try {
        await loadOpenCC(); const {data} = await generateJSON([{text:speakerInput(segments)}], {system:speakerPrompt({roster,hints:body.speakerHints,templateName:snap?.name}), model:settings.get().models.analyze, thinking:'low'});
        rows = normalizeMapping(data, segments, {roster,toTrad:normalizeChinese}); hints = (Array.isArray(data?.hints) ? data.hints : []).map(x => ({name:normalizeChinese(String(x.name || '')).trim(),topics:(Array.isArray(x.topics) ? x.topics : []).map(v => normalizeChinese(String(v))),cues:(Array.isArray(x.cues) ? x.cues : []).map(v => normalizeChinese(String(v)))})); draw();
      } catch(e) { if (isQuotaStop(e)) { stop.textContent = 'AI 額度已用完（花費上限），已經停止，不會自動重試。可以先按「手動對應」自己填。'; stop.hidden = false; return; } throw e; } }, {err:'辨認失敗：'});
    }}, '由 AI 認出發言者'),
    h('button.btn.sm', {type:'button', onclick: () => { rows = segments.map(s => ({i:s.i,spk:s.spk,name:nameFor(p,s.i,s.spk),confidence:'low',why:''})); hints = []; draw(); }}, '手動對應')), stop, h('small.hint', null, '每段的 spk 標記各自獨立，同一位在不同段可能是不同標記；AI 依稱呼、報告主題和前後段推測，請核對後再套用。不使用聲紋。'), review, legacy);
  if (snap) api('/templates/' + encodeURIComponent(snap.id)).then(d => { template = d.template; if (template.editable) option.replaceChildren(h('label', null, h('input', {type:'checkbox',checked:true}), ' 記在範本裏，下次認得更準')); }).catch(() => {});
  return box;
}
