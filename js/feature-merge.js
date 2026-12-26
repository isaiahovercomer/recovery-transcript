// 0.51.0：按需載入的功能模組（merge）
import { current, save } from './app.js';
import { settings } from './store.js';
import { fullText } from './audio.js';
import { needStep, noOutlineCard, mergeSrcPicker, docEditor, stepCard, sw, withPhotos, helpBox, refreshStepbar } from './feature-project.js';
import { h, toast, isBtnBusy, confirmBox, withBusy, progress, modal } from './ui.js';
import { persistEditedDoc, editedDocMatches, hasEditedDoc, resolveDocBlocks } from './doc-edit.js';
import { paintBlocks } from './doc.js';
import { mergeSourceDuplicates, hasTranslation, mergeSourceLabel, mergeSourceText, overridesForMerge } from './merge-source.js';
import { mergeHighlighter, stepperInit, stepStop } from './merge-highlight.js';
import { savedMergeMatches, hasSavedMerge, savedAlignment, persistMergeResult } from './merge-persist.js';
import { exportBar } from './export-lazy.js';
import { exportBasename } from './filenames.js';
import { mergeHitSummary } from './merge-hits.js';
import { alignChip, shouldConfirmDiscardEdited, matchPointInPreviewItems } from './flow-ui.js';
import { buildMerged, candidates } from './merge.js';


/* ---------- ③ 合併 ---------- */
async function tabMerge(body) {
  const p = current; const s = settings.get();
  if (!p.audio || !fullText(p)) return body.append(needStep('還沒有逐字稿。請先完成第 2 步。', 'transcript'));
  if (!p.outline.text.trim()) {
    body.append(needStep('還沒有綱要。請先完成第 3 步。', 'outline'));
    const skip = noOutlineCard(p);
    if (skip) body.append(skip);
    const picker = mergeSrcPicker(p, { onChange: () => { location.hash = `#/p/${p.id}/merge`; window.dispatchEvent(new HashChangeEvent('hashchange')); } });
    if (picker) body.append(h('div.card', null, h('h2.sec', null, '合併來源'), picker));
    return;
  }
  const th = h('input', { type: 'range', min: 50, max: 90, step: 5, value: s.matchThreshold });
  const thv = h('b', null, s.matchThreshold + '%');
  th.oninput = () => thv.textContent = th.value + '%';
  th.onchange = () => { settings.set({ matchThreshold: +th.value }); };
  const report = h('div.report'); const preview = h('div.doc.paper.narrow');
  const previewPane = h('div.split-pane', null, preview);
  const editNotice = h('div.split-slot');
  const editBar = docEditor({
    preview,
    getBlocks: () => (last && last.blocks) || [],
    emptyMsg: '目前沒有可編輯的內容，請先完成對齊。',
    onSave: async blocks => {
      persistEditedDoc(p, orig(), blocks);
      if (last) last.blocks = blocks;
      await paintBlocks(preview, blocks);
      await save();
      updateEditNotice();
    },
  });
  const updateEditNotice = () => {
    if (editedDocMatches(p, orig())) editNotice.replaceChildren(h('div.notice', null, '目前顯示並匯出的是你儲存過的修改。切頁或重整後仍會保留；TXT、Word、PDF、列印與發佈都會用這份內容。'));
    else if (hasEditedDoc(p)) editNotice.replaceChildren(h('div.notice.warn', null, '先前手動修改的合併稿因重新對齊或來源變更已不再套用。若要保留，請再按「編輯」並儲存。'));
    else editNotice.replaceChildren();
  };
  const srcHost = h('div.merge-src-host');
  // 0.48.6：自動去掉重複內容時一定要說，並能一鍵全部保留
  const dupHost = h('div');
  const paintDup = () => {
    const d = mergeSourceDuplicates(p, fullText(p));
    if (!d) return dupHost.replaceChildren();
    const keep = !!p.keepDuplicates;
    dupHost.replaceChildren(h('div.notice.warn', null,
      keep ? `逐字稿有約 ${d.chars} 字重複出現，目前依你的選擇全部保留。` : `逐字稿有約 ${d.chars} 字重複出現（可能是同一段放進來兩次），合併稿只留第一次；原來的逐字稿沒有改動。`, ' ',
      h('button.link', { type: 'button', onclick: async () => { p.keepDuplicates = !keep; await save(); paintDup(); setLeadIdle(); toast('已更改，請按「重新對齊」'); } }, keep ? '只留第一次' : '全部保留')));
  };
  const mergeProg = h('div');
  let last = null;
  const hl = mergeHighlighter(preview, () => last && last.units);
  const orig = () => fullText(p);
  const hasTrans = hasTranslation(p);
  const lead = h('p.lead.sm', null, '');
  const setLeadIdle = () => {
    if (savedMergeMatches(p, orig())) lead.textContent = `已還原先前的對齊（採用${mergeSourceLabel(p, orig())}）。可按下方「下一步：標註匯出」繼續，或按「重新對齊」。`;
    else if (hasSavedMerge(p)) lead.textContent = '綱要或合併來源已變更，先前的對齊結果已保留，請按「重新對齊」更新合併稿。';
    else if (hasTrans) lead.textContent = '請先確認要對齊的是原稿還是翻譯稿，再按「開始對齊」。切換來源後需重新對齊。';
    else lead.textContent = '按「開始對齊」把逐字稿放到念到的綱目點之下。對不準的點可按「改起點」。';
  };
  setLeadIdle();
  paintDup();
  const startBtn = h('button.btn.merge-start', { type: 'button' }, hasSavedMerge(p) ? '重新對齊' : '開始對齊');
  if (!hasSavedMerge(p)) startBtn.classList.add('primary');
  startBtn.onclick = async ev => {
    if (isBtnBusy(ev.currentTarget)) return;
    if (p.analysis) {
      const ok = await confirmBox('重新對齊？', '重新對齊會依目前綱要與合併來源再算一次。第 5 步已有的標註位置可能錯開，建議對齊後再檢查或重新分析。', '重新對齊');
      if (!ok) return;
    }
    await withBusy(startBtn, '正在對齊…', () => redraw({ force: true }));
  };
  body.append(
    stepCard('合併綱要與逐字稿', '',
      lead, srcHost, dupHost, h('div.card-actions', null, startBtn), mergeProg),
    h('div.split', null,
      h('div.col.narrowcol', null, h('div.colhead', null, h('b', null, '對齊結果')), h('div.split-slot'), report),
      h('div.col', null, h('div.colhead', null, h('b', null, '合併預覽'), editBar.el), editNotice, previewPane)),
    h('details.adv-tune', null,
      h('summary', null, '進階微調'),
      h('div.row.wrap', null, h('span', null, '比對門檻（越低越寬鬆）'), th, thv,
        h('button.btn.sm', { type: 'button', onclick: ev => startBtn.click() }, '依新門檻重新對齊')),
      h('div.row.wrap', null, h('span.legend', null, sw('#000', '綱要'), sw(s.colors.verse, '經文'), sw(s.colors.transcript, '逐字稿')))),
    h('div.merge-export', null,
      exportBar(() => withPhotos(last ? last.blocks : []), () => exportBasename(p, 'merged'), { narrow: true, label: '匯出合併稿（不標註）' })),
    helpBox('說明：怎麼對齊',
      h('ul.tl', null,
        h('li', null, '講者只要念到編號就直接對上，不看文字像不像：大點（壹貳叁肆、羅馬數字、第N大點、first main point）、中點（國字一二三、第N中點）、小點（1 2 3、第N小點、point one）、a b c 這一層（第一分點、第二小分點、分點三、lowercase a；a＝第一分點）。編號會依上下文歸給「目前這個大點」底下的點。講者先說「第一分點」再念經文、或沒說編號但接著念的經文就是那一點引的經節，a、b、c 也會插在那裏。'),
        h('li', null, '沒念編號時，比的是「內容詞大致相同」：同義改寫、翻譯用字不同都可以，不必逐字一樣；綱目上的經節出處（歌二8＝Song 2:8）對得上會加分。'),
        h('li', null, '順序一定由前往後。自動對齊不會再標成「未念到」：每一點都放在前後已定點之間；沒有高比例符合時，就放在這個範圍內最相近的段落開頭（不切斷段落）。信心較低會顯示較低百分比，請檢查。若確定沒有念到，按「改起點」選「這點沒有念到」。'),
        h('li', null, '「改起點」只列出上一個點起點之後、下一個點起點之前的句子（含你手動指定的起點）。滑過或選一個候選，右邊預覽會標出那一段；也可以按「往上一段」「往下一段」一段一段挑，再按「確定」。點左邊任一點，右邊會標出它目前對到的段落。'),
        h('li', null, '對齊後，把目前選用的原稿或翻譯稿，從那一句開始放到該點之下，直到念出下一點。'),
        h('li', null, '翻譯時若已上傳綱目，譯文會參照綱目的用字，講者念綱目的句子盡量與綱目一致，對齊也更準。'),
        h('li', null, '已做翻譯時，會依綱要與譯文的語言自動預設來源，也可隨時改回原稿；這場聚會會記住你的選擇。對齊結果會立刻暫存，重開或離開後回來會自動還原，不必重新對齊。'),
        h('li', null, '第一點之前的內容是前言，放在標題、讀經之後。'),
        h('li', null, '對得太少：調低門檻再重新對齊；對錯了：調高門檻，或在「對齊結果」按「改起點」手動指定；也可以設成「這點沒有念到」。'),
        h('li', null, '合併預覽可按「編輯」，直接在文字框裏改錯字、斷句或位置，再按「儲存」。修改會立刻暫存，之後匯出與發佈都用儲存後的內容。'))));
  const auto = window.__mergeAutostart === p.id;
  window.__mergeAutostart = null;
  const mountPicker = onChange => {
    const picker = mergeSrcPicker(p, { onChange });
    srcHost.replaceChildren(...(picker ? [picker] : []));
  };
  const afterSourceSwitch = async () => {
    startBtn.hidden = false;
    startBtn.textContent = '重新對齊';
    await redraw({ force: true });
  };
  mountPicker(afterSourceSwitch);

  async function paintResult(justAligned) {
    const text = orig();
    lead.textContent = `目前採用${mergeSourceLabel(p, text)}。${mergeHitSummary(last.alignment)}。` + (justAligned ? '已暫存對齊結果，重開聚會後會自動還原。' : '已還原先前的對齊結果。') + '在「對齊結果」看每一點對到哪一句，對不準的按「改起點」；確定後按下方「下一步：標註匯出」。';
    mountPicker(afterSourceSwitch);
    if (editBar.isEditing()) editBar.cancel();
    last.generated = last.blocks;
    last.blocks = resolveDocBlocks(p, text, last.generated);
    await paintBlocks(preview, last.blocks);
    updateEditNotice();
    report.replaceChildren(...last.alignment.map(a => {
      const pt = last.points[a.j];
      const ok = a.unit >= 0;
      // 點左邊一點：右邊捲過去，並把這一點目前對到的段落標上色塊（0.30.32）
      const pick = ev => {
        if (ev.target.closest('button')) return;
        for (const el of report.querySelectorAll('.al-cur')) el.classList.remove('al-cur');
        ev.currentTarget.classList.add('al-cur');
        hl.showPoint(a.j);
        scrollToMergePoint(preview, pt);
      };
      return h('div.al' + (ok ? '' : '.miss'), { onclick: pick, tabindex: '0', onkeydown: ev => { if (ev.target !== ev.currentTarget) return; if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); pick(ev); } } },
        h('span.al-lab', { style: { paddingLeft: (pt.level - 1) * 10 + 'px' } }, pt.label),
        h('span.al-txt', null, pt.text.slice(0, 26) + (pt.text.length > 26 ? '…' : '')),
        (() => { const c = alignChip(a); return h('span.chip' + (c.cls ? '.' + c.cls : ''), null, c.text); })(),
        h('button.link', { type: 'button', onclick: () => pickStart(a.j) }, '改起點'));
    }));
    startBtn.hidden = false;
    startBtn.textContent = '重新對齊';
    startBtn.classList.remove('primary');
  }

  async function restoreSaved() {
    if (!savedMergeMatches(p, orig())) return false;
    last = await buildMerged(p, mergeSourceText(p, orig()), { alignment: savedAlignment(p) });
    await paintResult(false);
    return true;
  }

  async function redraw({ force } = {}) {
    const text = orig();
    if (!force && savedMergeMatches(p, text)) {
      last = await buildMerged(p, mergeSourceText(p, text), { alignment: savedAlignment(p) });
      await paintResult(false);
      return;
    }
    mergeProg.replaceChildren();
    const pr = progress(mergeProg, { text: '正在對齊綱要與逐字稿…' });
    const src = mergeSourceText(p, text);
    pr.startEta({ index: 1, total: 1, chars: (src || '').length + ((p.outline && p.outline.text) || '').length, kind: 'merge', text: '正在對齊綱要與逐字稿…' });
    try {
      last = await buildMerged(p, src);
      persistMergeResult(p, text, last.alignment);
      await save();
      refreshStepbar(p, 'merge');
      pr.stopEta();
      const hitText = mergeHitSummary(last.alignment);
      pr.done(hitText);
      setTimeout(() => { if (pr.el && pr.el.isConnected) pr.remove(); }, 2200);
    } catch (e) {
      pr.fail(e.message || '對齊失敗');
      throw e;
    }
    await paintResult(true);
  }

  async function pickStart(j) {
    if (shouldConfirmDiscardEdited(p)) {
      const ok = await confirmBox('改起點會清掉手動修改', '你先前在合併預覽按「編輯」儲存的修改，在改起點並重新對齊後將不再套用。若要保留，請先複製下來。', '仍要改起點');
      if (!ok) return;
    }
    const cands = candidates(last.points[j], last.units, 8, { alignment: last.alignment, index: j });
    // 滑過、點選或用鍵盤選到一個候選：右邊合併預覽標出那一段（0.30.32）
    hl.showPoint(j);
    const preview1 = u => { if (!hl.showUnit(u)) hl.clearPick(); };
    const hover = u => ({ onmouseenter: () => preview1(u), onfocusin: () => preview1(u) });
    const radio = (value, extra) => h('input', { type: 'radio', name: 'c', value, ...(extra || {}) });
    const unitText = u => { const x = last.units[u]; return x ? String(x.t || '').slice(0, 60) : ''; };
    // 往上一段／往下一段：在前後點之間一段一段移動起點
    const st = stepperInit(last.alignment, j, last.units);
    const stepRadio = radio(String(st.cur));
    const stepPos = h('span.pick-step-pos');
    const stepTxt = h('div.pick-step-txt', { 'aria-live': 'polite' });
    const upBtn = h('button.btn.sm', { type: 'button' }, '往上一段');
    const downBtn = h('button.btn.sm', { type: 'button' }, '往下一段');
    const paintStep = (show = true) => {
      stepRadio.value = String(st.cur);
      const k = st.stops.indexOf(st.cur);
      stepPos.textContent = st.stops.length ? `範圍內第 ${k + 1} 段／共 ${st.stops.length} 段` : '範圍內沒有可選的段落';
      stepTxt.textContent = unitText(st.cur) || '（這裏沒有逐字稿）';
      upBtn.disabled = !st.stops.length || st.cur <= st.stops[0];
      downBtn.disabled = !st.stops.length || st.cur >= st.stops[st.stops.length - 1];
      if (show) preview1(st.cur);
    };
    const step = dir => { st.cur = stepStop(st.stops, st.cur, dir); stepRadio.checked = true; paintStep(); };
    upBtn.onclick = () => step(-1);
    downBtn.onclick = () => step(1);
    const stepper = h('div.pick-step', null,
      h('label.cand', { onfocusin: () => paintStep() }, stepRadio, ' 指定段落：', stepPos),
      stepTxt,
      h('div.row.wrap.pick-step-btns', null, upBtn, downBtn));
    stepper.addEventListener('mouseenter', () => preview1(st.cur));
    paintStep(false);
    // 0.36.1：打開時選好目前的設定（以前一律選「自動判斷」，直接按確定會把手動指定的起點清掉）
    const ov0 = overridesForMerge(p, orig());
    const had = Object.prototype.hasOwnProperty.call(ov0, j) ? String(ov0[j]) : 'auto';
    const sel = h('div.cands', null,
      h('label.cand', { onmouseenter: () => hl.clearPick() }, radio('auto', { checked: had === 'auto' }), ' 自動判斷'),
      h('label.cand', { onmouseenter: () => hl.clearPick() }, radio('-1', { checked: had === '-1' }), ' 這點沒有念到（不放逐字稿）'),
      stepper,
      cands.map(c => h('label.cand', hover(c.i), radio(c.i), ` ${Math.round(c.score * 100)}%　${c.t.slice(0, 60)}`)));
    if (had !== 'auto' && had !== '-1' && !sel.querySelector('input:checked')) {
      const c = [...sel.querySelectorAll('input[type=radio]')].find(x => x !== stepRadio && x.value === had);
      if (c) c.checked = true; else { st.cur = +had; stepRadio.checked = true; paintStep(false); }
    }
    sel.addEventListener('change', ev => {
      const v = ev.target && ev.target.value;
      if (ev.target === stepRadio) paintStep();
      else if (v != null && +v >= 0) preview1(+v);
      else hl.clearPick();
    });
    // 0.30.36：一打開就先標出目前的起點（手機沒有滑鼠移過，以前要先點一個選項才看得到色塊）
    const curUnit = last.alignment && last.alignment[j] ? last.alignment[j].unit : -1;
    if (curUnit >= 0) setTimeout(() => preview1(curUnit), 60);
    let r;
    try {
      r = await modal(`「${last.points[j].label}」從哪一句開始？`, sel, [['取消', null], ['確定', 'ok', 'primary']], { cls: 'pick-start' });
    } finally {
      hl.clearPick();
    }
    if (r !== 'ok') return;
    const v = sel.querySelector('input:checked').value;
    if (v === had) return;   // 沒改就不動
    const ov = overridesForMerge(p, orig());
    if (v === 'auto') delete ov[j]; else ov[j] = +v;
    await save(); toast('已更新起點');
    await redraw({ force: true });
  }

  const restored = await restoreSaved();
  if (!restored) {
    setLeadIdle();
    if (auto || !hasTrans) await redraw({ force: true });
  }
}
function scrollToMergePoint(preview, point) {
  if (!preview || !point) return;
  const items = [...preview.querySelectorAll('.d-pt')].map(el => ({
    el,
    label: (el.querySelector('.lab') && el.querySelector('.lab').textContent) || '',
    text: el.textContent || '',
  }));
  const i = matchPointInPreviewItems(items, point);
  const el = i >= 0 ? items[i].el : null;
  if (!el) return;
  // 左右並排時預覽本身是捲動容器，不要連整頁一起捲
  if (preview.scrollHeight > preview.clientHeight + 1) {
    const rootRect = preview.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    preview.scrollTo({ top: preview.scrollTop + (elRect.top - rootRect.top) - 8, behavior: 'smooth' });
    return;
  }
  if (el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
export { tabMerge };
