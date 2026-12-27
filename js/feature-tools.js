// 0.51.0：按需載入的功能模組（tools）
import { current, set_current, main, route } from './app.js';
import { h, confirmBox } from './ui.js';
import { icon } from './icons.js';
import { loadFeature } from './feature-loader.js';


/* ---------- 工具：錄音降噪、生成綱目附經文、職事文字校對 ---------- */
const TOOL_OUTLINE = 'rt-tool-outline';
async function viewToolsHub(sub) {
  set_current(null);
  const el = main();
  const tool = sub === 'outline' || sub === 'proofread' ? sub : '';
  const card = (key, href, ic, title, desc) => h('a.tool-hub-card' + (tool === key ? '.on' : ''), { href, 'aria-current': tool === key ? 'page' : null }, icon(ic), h('span', null, h('b', null, title), h('small', null, desc)), h('span.tool-action', null, '開啟工具 ›'));
  const tabs = h('div.tool-hub', { 'aria-label': '工具' },
    card('', '#/tools', 'headphones', '錄音降噪', '在裝置上處理錄音與壓縮檔案'),
    card('outline', '#/tools/outline', 'book', '生成綱目附經文', '為綱目查找並列出引用經節'),
    card('proofread', '#/tools/proofread', 'search', '職事文字校對', '用字、綱目格式與經文出處查核'));
  const box = h('div');
  el.replaceChildren(tabs, box);
  if (tool === 'proofread') {
    // 0.52.0：校對引擎與畫面按需載入，不拖慢首頁
    import('./proofread.js').then(({ viewProofread }) => { if (box.isConnected) viewProofread(box); })
      .catch(() => { if (box.isConnected) box.replaceChildren(h('p.muted', null, '工具載入失敗，請確認網路後重新整理。')); });
    return;
  }
  if (tool !== 'outline') {
    import('./tools.js').then(({ viewTools }) => { if (box.isConnected) viewTools(box); })
      .catch(() => { if (box.isConnected) box.replaceChildren(h('p.muted', null, '工具載入失敗，請確認網路後重新整理。')); });
    return;
  }
  let st; try { st = JSON.parse(localStorage.getItem(TOOL_OUTLINE)) || {}; } catch { st = {}; }
  // 0.30.36：名稱留空就是空的（以前預設「綱要」會跑進檔名，變成「綱要 第一篇信息綱目附經文」）；檔名改用綱要裏的總題
  const host = { name: st.name && st.name !== '綱要' ? st.name : '', outline: st.outline || { text: '', lang: 'zh', withVerses: true } };
  const keep = () => { try { localStorage.setItem(TOOL_OUTLINE, JSON.stringify({ name: host.name, outline: host.outline })); } catch {} };
  const nm = h('input.inp', { value: host.name, placeholder: '檔名（例：2026 秋季長老同工訓練 第一篇；留空就用綱要的總題）', oninput: () => { host.name = nm.value.trim(); keep(); } });
  box.append(
    h('h1.pagetitle', null, '生成綱目附經文'),
    h('p.hint', null, '只有綱目、還沒附經文的綱要：上傳或貼上，就會把每一點引用的經節查恢復本，逐節列在該點下面，可匯出 Word、PDF。不用建立聚會；內容存在這台裝置。'),
    h('label.fld', null, h('span', null, '名稱'), nm),
    h('div.row.wrap', null, h('button.btn.sm', { type: 'button', onclick: async () => {
      if (!host.outline.text.trim() || await confirmBox('清除綱要？', '清掉目前的綱要文字，重新開始。', '清除')) { host.outline.text = ''; host.name = ''; keep(); route(); }
    } }, '清除，重新開始')));
  const { outlineEditor } = await loadFeature('outline');
  if (!box.isConnected) return;
  outlineEditor(box, host, { save: keep, standalone: true, title: '上傳綱要' });
}
export { viewToolsHub };
