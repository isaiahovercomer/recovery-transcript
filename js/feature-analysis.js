// 0.51.0：按需載入的功能模組（analysis）
import { current, save, canRun } from './app.js';
import { fullText } from './audio.js';
import { needStep, mergeText, docEditor, sharePublisher, set_sharePublisher, withPhotos, stepCard, mergeSrcPicker, helpBox, collabSection } from './feature-project.js';
import { analysisText, persistEditedDoc, editedDocMatches, hasEditedDoc, applyAnalysisToEdited, stripHighlights } from './doc-edit.js';
import { h, progress, withBusy, busyStart, busyEnd } from './ui.js';
import { sig, transcriptBlocks, buildMerged, analyze } from './merge.js';
import { paintBlocks, HL } from './doc.js';
import { savedMergeMatches, savedAlignment } from './merge-persist.js';
import { analysisRerunIsPrimary, analyzeLead } from './flow-ui.js';
import { publishBlocks } from './publish.js';
import { exportBasename } from './filenames.js';
import { exportBar } from './export-lazy.js';
import { hasTranslation, mergeSourceLabel } from './merge-source.js';



/* ---------- ④ 標註 ---------- */

async function tabAnalyze(body) {
  const p = current;
  if (!p.audio || !fullText(p)) return body.append(needStep('還沒有逐字稿。請先完成第 2 步。', 'transcript'));
  const mergeSrc = () => mergeText(p);
  const srcForAnalysis = () => analysisText(p, fullText(p), mergeSrc());
  const preview = h('div.doc.paper.narrow'); const prog = h('div');
  const editNotice = h('div');
  const staleBox = h('div');
  let blocks = [];
  const updateStale = () => {
    const stale = p.analysis && p.analysis.sig !== sig(srcForAnalysis());
    if (stale) staleBox.replaceChildren(h('div.notice.warn', null, '文件在分析後有修改過，標註位置可能錯開，建議重新分析。'));
    else staleBox.replaceChildren();
  };
  const editBar = docEditor({
    preview,
    getBlocks: () => blocks || [],
    emptyMsg: '目前沒有可編輯的內容。',
    onSave: async next => {
      persistEditedDoc(p, fullText(p), next);
      blocks = next;
      await paintBlocks(preview, next);
      await save();
      updateEditNotice();
      updateStale();
    },
  });
  const updateEditNotice = () => {
    if (editedDocMatches(p, fullText(p))) editNotice.replaceChildren(h('div.notice', null, '目前顯示並匯出的是你儲存過的修改。切頁或重整後仍會保留；TXT、Word、PDF、列印與發佈都會用這份內容。'));
    else if (hasEditedDoc(p)) editNotice.replaceChildren(h('div.notice.warn', null, '先前手動修改的合併稿因重新對齊或來源變更已不再套用。若要保留，請再按「編輯」並儲存。'));
    else editNotice.replaceChildren();
  };
  const draw = async () => {
    if (editBar.isEditing()) editBar.cancel();
    const orig = fullText(p);
    const corpus = srcForAnalysis();
    const alignOpt = savedMergeMatches(p, orig) ? { alignment: savedAlignment(p) } : {};
    if (editedDocMatches(p, orig)) {
      const tagged = transcriptBlocks(corpus, p);
      blocks = applyAnalysisToEdited(tagged, p.merge.edited.blocks, !!p.analysis);
    } else {
      blocks = p.outline.text.trim() ? (await buildMerged(p, mergeSrc(), alignOpt)).blocks : transcriptBlocks(mergeSrc(), p);
    }
    await paintBlocks(preview, blocks);
    updateEditNotice();
    updateStale();
    paintAnalyzeChrome();
  };
  const go = async ev => {
    if (!await canRun()) return;
    const pr = progress(prog, { text: '準備分析…' });
    await withBusy(ev.currentTarget, '正在分析標註…', async () => {
      await busyStart();
      try {
        await analyze(p, srcForAnalysis(), (v, t, meta) => {
          if (meta && meta.waiting) {
            pr.startEta({ index: meta.index, total: meta.total, chars: meta.chars, kind: 'analyze', text: t || '正在分析標註…' });
          } else pr.set(v, t || '正在分析標註…');
        });
        pr.stopEta();
        await save();
        pr.done(`完成：標註 ${Object.keys(p.analysis.tags).length} 句`);
        await draw();
        if (editedDocMatches(p, fullText(p))) {
          persistEditedDoc(p, fullText(p), blocks);
          await save();
        }
      } catch (e) { pr.fail(e.message); throw e; }
      finally { pr.stopEta(); busyEnd(); }
    }, { err: '分析失敗：' });
  };
  const analyzeActions = h('div.row.wrap.card-actions.analyze-actions');
  const exportHost = h('div.analyze-export');
  const paintAnalyzeChrome = () => {
    const stale = !!(p.analysis && p.analysis.sig !== sig(srcForAnalysis()));
    const primary = analysisRerunIsPrimary(p, stale);
    const goCls = 'button.btn' + (primary ? (p.analysis ? '.primary' : '.primary.big') : '');
    analyzeActions.replaceChildren(
      h(goCls, { type: 'button', onclick: go }, p.analysis ? '重新分析' : '開始分析'),
      p.analysis ? h('button.btn', { type: 'button', onclick: async () => {
        p.analysis = null;
        if (editedDocMatches(p, fullText(p))) persistEditedDoc(p, fullText(p), stripHighlights(p.merge.edited.blocks));
        await save();
        await draw();
      } }, '清除標註') : null);
    set_sharePublisher(() => publishBlocks(withPhotos(blocks), exportBasename(p, 'analysis'), { narrow: true }));   // 0.39.0：最上面分享列的「發佈為網頁」
    exportHost.replaceChildren(
      exportBar(() => withPhotos(blocks), () => exportBasename(p, 'analysis'), { narrow: true, lead: !primary }));
  };
  body.append(
    stepCard('標註重點並匯出', analyzeLead(p) + (hasTranslation(p) ? `目前與第 4 步相同，使用${mergeSourceLabel(p, fullText(p))}。` : ''),
      hasTranslation(p) ? mergeSrcPicker(p, { onChange: () => { location.hash = `#/p/${p.id}/analyze`; window.dispatchEvent(new HashChangeEvent('hashchange')); } }) : null,
      h('div.legend.big', null, Object.values(HL).map(x => h('span.hl', { style: { background: x.css } }, x.name))),
      analyzeActions,
      staleBox,
      prog,
      exportHost),
    h('div.row.wrap.doc-edit-bar', null, h('b', null, '文件內容'), editBar.el),
    editNotice,
    preview,
    helpBox('說明', h('ul.tl', null,
      h('li', null, 'AI 只回傳「第幾句屬於哪一類」，不會改動任何文字。'),
      h('li', null, '有綱要時標註在合併稿上；沒有綱要時標註在逐字稿上。'),
      h('li', null, '可按「編輯」直接在文字框裏改錯字、斷句或位置，再按「儲存」。修改會立刻暫存，之後匯出與發佈都用儲存後的內容。'))),
    p.sample ? null : collabSection(p));
  paintAnalyzeChrome();
  draw();
}
export { tabAnalyze };
