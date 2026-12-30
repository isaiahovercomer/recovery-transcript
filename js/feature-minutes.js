// 0.51.0：按需載入的功能模組（minutes）
import { current, save, route, canRun } from './app.js';
import { h, textFieldTools, toast, confirmBox, progress, withBusy, busyStart, busyEnd } from './ui.js';
import { refreshStepbar, stepCard, sharePublisher, set_sharePublisher, withPhotos, pubStatusLabel, needStep, collabSection } from './feature-project.js';
import { paintBlocks, minutesBlocks } from './doc.js';
import { bindAutosave } from './autosave.js';
import { cleanManualNotes, MANUAL_NOTES_MAX, readManualNotesFile } from './manual-notes.js';
import { docxText } from './docx-read.js';
import { templateFor, templateHint, templatePicker, applyTemplate } from './template-ui.js';
import { PRELOAD_KEY, preloadFromMeeting } from './template-builder-logic.js';
import { fullText, makeMinutes } from './audio.js';
import { REGEN_CONFIRM, minutesGenView } from './flow-ui.js';
import { currentTextProvider } from './gemini.js';
import { examplesForGeneration, learnCard } from './template-learn.js';
import { pickExamples } from './template-examples.js';
import { publishBlocks } from './publish.js';
import { exportBasename } from './filenames.js';
import { exportBar } from './export-lazy.js';


/* ---------- ⑤ 歸納總結（會議模式） ---------- */
function tabMinutes(body) {
  const p = current;
  p.meeting = p.meeting || {};
  const ta = h('textarea.editor.tall', { value: p.minutes || '', placeholder: '按「產生歸納總結」後會出現在這裏，可以直接修改。' });
  const clearMin = textFieldTools({
    getValue: () => ta.value,
    // 0.37.1：清空／貼上後一併更新「這次有參考人工記錄」、讓範本學習的按鈕與上方步驟列（以前要重開頁面）
    setValue: async v => { ta.value = v; p.minutes = v; await save(); drawMin(); manualHint.hidden = !(String(v || '').trim() && p.minutesManualUsed); if (learnEl && learnEl.refresh) learnEl.refresh(); refreshStepbar(p, 'minutes'); },
    focus: () => ta.focus(),
    confirmTitle: '清空歸納總結？',
    confirmBody: '會清掉目前的歸納總結（包含你手動改過的地方）。之後可再按「產生歸納總結」。',
  });
  ta.addEventListener('input', () => { if (clearMin.sync) clearMin.sync(); });
  const preview = h('div.doc.paper.narrow');
  const minEditBtn = h('button.btn.sm', { type: 'button', id: 'min-edit-open', hidden: !String(p.minutes || '').trim(), onclick: () => {
    const box = minEditBtn.closest('#main') && document.querySelector('#main details.min-edit');
    if (!box) return;
    box.open = true; try { ta.focus({ preventScroll: true }); } catch {} box.scrollIntoView({ block: 'start', behavior: 'smooth' });
  } }, '核對並修改記錄');
  const drawMin = () => { minEditBtn.hidden = !ta.value.trim(); paintBlocks(preview, ta.value.trim() ? minutesBlocks(ta.value) : [], '<p class="hint">（產生後會在這裏照紀要格式排版）</p>'); };
  let tmr = 0;
  ta.addEventListener('input', () => { clearTimeout(tmr); tmr = setTimeout(drawMin, 400); });
  let learnEl = null;
  bindAutosave(ta, { write: v => { p.minutes = v; }, save: async () => { await save(); drawMin(); if (learnEl && learnEl.refresh) learnEl.refresh(); }, delay: 700 });
  const prog = h('div');
  const manualHint = h('p.hint.manual-used', { hidden: !(p.minutes && p.minutesManualUsed) }, '這次有參考人工記錄');
  const f = (key, label, ph, wide, rows = 2) => {
    const i = h(wide ? 'textarea.inp' : 'input.inp', { value: p.meeting[key] || '', placeholder: ph, rows: wide ? rows : undefined });
    bindAutosave(i, { write: v => { p.meeting[key] = v.trim(); }, save, delay: 700 });
    return h('label.fld' + (wide ? '.wide' : ''), null, h('span', null, label), i);
  };
  // 0.37.0：人工記錄——記錄弟兄自己記的筆記，可以貼上或上傳 .txt／.docx；產生歸納總結時一起參考，人名、決議等事實以它為準
  function manualNotesCard() {
    const ta = h('textarea.inp.manual-notes', { rows: 8, value: p.meeting.manualNotes || '', 'aria-label': '人工記錄',
      placeholder: '例：\n出席：王、李、陳弟兄（林弟兄請假）\n一、壯年班：12/20 開始報名，負責人張弟兄\n二、決議：感恩節特會由三大區輪流服事' });
    const info = h('small.hint.manual-count', { role: 'status' });
    const paint = () => { const n = cleanManualNotes(ta.value).length; info.textContent = n ? `共 ${n.toLocaleString()} 字${n > MANUAL_NOTES_MAX ? `，超過 ${MANUAL_NOTES_MAX.toLocaleString()} 字的部分不會送給 AI` : ''}` : '還沒有人工記錄'; };
    const write = async v => { ta.value = v; p.meeting.manualNotes = cleanManualNotes(v); await save(); paint(); };
    bindAutosave(ta, { write: v => { p.meeting.manualNotes = cleanManualNotes(v); }, save: async () => { await save(); paint(); }, delay: 700 });
    ta.addEventListener('input', paint);
    const file = h('input', { type: 'file', accept: '.txt,.docx,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document', hidden: true, onchange: async () => {
      const fl = file.files && file.files[0]; file.value = '';
      if (!fl) return;
      try {
        const text = await readManualNotesFile(fl, { docxText });
        if (!text) return toast('這個檔案沒有可讀的文字', 'err');
        if (cleanManualNotes(ta.value) && !await confirmBox('換成檔案的內容？', '目前的人工記錄會被這個檔案的內容取代。', '取代')) return;
        await write(text); toast(`已讀入「${fl.name}」`);
      } catch (e) { toast(e.message, 'err'); }
    } });
    const clear = h('button.btn.sm.danger', { type: 'button', onclick: async () => {
      if (!cleanManualNotes(ta.value)) return;
      if (!await confirmBox('清空人工記錄？', '會清掉這場會議的人工記錄。已產生的歸納總結不會變。', '清空', { danger: true })) return;
      await write(''); toast('已清空人工記錄');
    } }, '清空');
    paint();
    return stepCard('人工記錄（選填）', '有自己在會中記的筆記，可以貼在這裏或上傳 .txt、.docx。產生歸納總結時會和逐字稿一起參考；人名、職稱、數字、日期、決議與待辦，兩邊不一樣時以人工記錄為準。只存在這台裝置的這場會議裏。',
      ta, h('div.card-actions', null, h('button.btn.sm', { type: 'button', onclick: () => file.click() }, '上傳 .txt 或 .docx'), clear, info), file);
  }
  // 0.31.0：會議記錄範本（換範本只影響之後按「產生」的結果，已產生的紀要不會自動改）
  function tplRow() {
    const cur = templateFor(p);
    const hint = h('small.hint.tpl-hint', null, templateHint(cur));
    const pick = templatePicker({ value: (p.meeting && p.meeting.templateId) || '', onChange: async t => {
      applyTemplate(p, t);
      await save();
      toast(t ? `已套用「${t.name}」範本` : '已改回通用交通會議');
      route();
    } });
    // 0.32.0：用這場的歸納總結當樣本，帶到「會議範本」頁建立新範本
    const fromThis = h('button.btn.sm', { type: 'button', id: 'tpl-from-meeting', onclick: async () => {
      if (!String(p.minutes || '').trim()) return toast('這場還沒有歸納總結：請先按下面的「產生歸納總結」，或在會議範本頁貼上記錄', 'err');
      try { sessionStorage.setItem(PRELOAD_KEY, JSON.stringify(preloadFromMeeting(p, fullText))); } catch {}
      location.hash = '#/templates/new';
    } }, '用這場的記錄建立新範本');
    return h('div.tpl-row', null, h('label.fld.wide', null, h('span', null, '會議記錄範本'), pick), hint,
      h('div.row.wrap', null, fromThis, h('a.btn.sm', { href: '#/templates' }, '管理會議範本')));
  }
  const go = async ev => {
    if (!fullText(p)) return toast('還沒有逐字稿', 'err');
    if (!await canRun()) return;
    if (p.minutes && !await confirmBox(REGEN_CONFIRM.title, REGEN_CONFIRM.body, REGEN_CONFIRM.ok, { danger: true })) return;
    const pr = progress(prog, { text: '準備整理歸納總結…' });
    const genBtn = ev.currentTarget;
    await withBusy(genBtn, '正在整理歸納總結…', async ctl => {
      await busyStart();
      try {
        let who = currentTextProvider();
        const label = () => `正在用 ${who} 整理歸納總結（長的會議約 1～3 分鐘）…`;
        pr.startEta({ index: 1, total: 1, chars: fullText(p).length, kind: 'minutes', textFn: label });
        const tpl = templateFor(p);
        const ex = tpl ? await examplesForGeneration(p) : { list: [] };
        const examples = ex.marker || pickExamples(ex.list || [], fullText(p), { sections: tpl ? tpl.body.standingSections || [] : [] });
        p.minutesExamplesUsed = ex.marker ? Math.min(3, ex.count) : examples.length;
        p.minutesExamplesHidden = !!ex.marker;
        // 0.34.1：整理期間記錄先設成唯讀；萬一還是改過了（例如別的分頁），回來時先問，不直接蓋掉
        const before = ta.value;
        ta.readOnly = true;
        let out;
        try { out = await makeMinutes(p, { examples, apply: false, onProvider: w => { who = w || who; ctl.label(`正在用 ${who} 整理…`); }, onText: t => ctl.label(`${who} 已寫 ${t.length} 字…`) }); }
        finally { ta.readOnly = false; }
        pr.stopEta();
        const edited = (p.minutes || '') !== before || ta.value !== before;
        if (edited && !await confirmBox('要用新的初稿取代嗎？', 'AI 已經整理好新的歸納總結，但你在整理期間改過目前的記錄。取代的話，你剛才的修改會不見；保留的話，新的初稿不會放進來。', '用新的初稿取代')) {
          p.minutesDraft = out; await save(); pr.done('已保留你的修改（新的初稿沒有放進來）'); return;
        }
        p.minutes = out; p.minutesDraft = out;
        manualHint.hidden = !p.minutesManualUsed;
        ta.value = p.minutes; await save(); drawMin();
        pr.done('完成，請核對後再發佈');
        if (templateFor(p)) route();
      } catch (e) { pr.fail(e.message); throw e; }
      finally { pr.stopEta(); busyEnd(); }
    }, { err: '產生歸納總結失敗：' });
    // 0.36.1：產生完按鈕改成「重新產生歸納總結」（以前要重開頁面才會變）
    if (p.minutes && genBtn && genBtn.isConnected) { const gv = minutesGenView(true); genBtn.className = 'btn ' + gv.cls.split('.').filter(x => x !== 'btn').join(' '); genBtn.textContent = gv.label; }
  };
  const toBlocks = () => minutesBlocks(ta.value);
  set_sharePublisher(() => publishBlocks(withPhotos(toBlocks()), exportBasename(p, 'summary'), { pubStatus: pubStatusLabel(p) }));   // 0.39.0：最上面分享列的「發佈為網頁」
  if (!fullText(p)) return body.append(needStep('還沒有逐字稿。請先完成第 2 步。', 'transcript'));
  const minEditBox = h('details.card.helpbox.min-edit', null, h('summary', null, h('b', null, '修改文字（改完會自動更新預覽與匯出）')),
    h('div.row.wrap', null, h('p.hint', null, '「## 」開頭是小標；行首全形空白代表層級；表格的欄用「｜」分開。'), clearMin), ta);
  body.append(
    stepCard('會議資料', '已知的先填，標頭會直接用；沒填的會從逐字稿判斷。日期用這場聚會的日期，會自動加上星期。貼上預定議程的話，會照議程的架構與標題填入紀要，沒交通到的點標「未交通」。',
      tplRow(),
      h('div.mtgrid', null,
        f('name', '會議名稱', '例：照顧者事奉交通'), f('time', '時間', '例：09:30～12:30'), f('place', '地點', '例：中調、信基大樓五樓'),
        f('chair', '主席', '可空白'), f('recorder', '記錄', '例：○○大區 ○○○'),
        f('attend', '出席', '可空白，會列出發言者', true), f('absent', '請假／休養', '例：○○○弟兄休養', true),
        f('agenda', '預定議程（選填，貼上純文字）', '例：\n壹 訓練中心\n貳 壯年班\n叁 感恩節特會豫備\n肆 2027國際華語特會豫備\n伍 其他', true, 8))),
    manualNotesCard(),
    stepCard('產生歸納總結', '用最簡要的文字整理所有該記錄的項目：照會議進行順序分 壹、一、1.、a. 各層；決定的事標【決議】、交辦的事標【待辦：負責人／期限】；長篇交通保留較完整的段落。最後附待辦事項總表、重要日程、下次會議、數字摘要。逐字稿本身不會被改動。',
      h('div.card-actions', null, h('button.' + minutesGenView(!!p.minutes).cls, { type: 'button', onclick: go }, minutesGenView(!!p.minutes).label)), prog,
      manualHint,
      p.minutesExamplesUsed ? h('p.hint', null, p.minutesExamplesHidden ? `這次參考範本裏最多 ${p.minutesExamplesUsed} 份過去的定稿範例（由範本擁有者提供，原文不公開）` : `這次參考 ${p.minutesExamplesUsed} 份過去的定稿範例`) : null,
      exportBar(() => withPhotos(toBlocks()), () => exportBasename(p, 'summary'), { lead: !!String(p.minutes || '').trim() })),
    templateFor(p) && String(p.minutes || '').trim() ? stepCard('讓範本學習', '定稿後按「存成範例」，之後用這個範本產生紀要時會參考最像的 1～3 份；也可以比對 AI 初稿和定稿，把你一貫的修改寫成範本規則（勾選才寫入，範本頁的版本紀錄可以退回）。', (learnEl = learnCard(p, { save, onTemplateChanged: route }))) : null,
    // 0.34.1：預覽標題旁直接放「核對並修改記錄」，不用找到最下面收起來的「修改文字」
    h('div.row.wrap.sechead', null, h('h3.sec', null, '排版預覽'), minEditBtn),
    preview,
    minEditBox,
    p.sample ? null : collabSection(p));
  drawMin();
}
export { tabMinutes };
