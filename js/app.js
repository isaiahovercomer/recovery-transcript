// 主恢復信息逐字稿與會議記錄生成器 — 主程式（畫面與流程）
import { h, toast, modal, confirmBox, promptBox, progress, busyStart, busyEnd, fmtBytes, fileToBase64 } from './ui.js';
import { settings, projects, blobs } from './store.js';
import { generateJSON, uploadFile, usage, testGeminiKey } from './gemini.js';
import { P } from './prompts.js';
import { outlineToMarkup, blocksToHtml, parseTranscript, HL } from './doc.js';
import { exportBar } from './export.js';
import { STAGES, STAGE_FN, latestText, latestStage, fullText, prepareAudio, applyCorrections, findQuote,
  rebuildQuoteStage, translateChunk, makeMinutes, applySpeakers } from './audio.js';
import { outlineBlocks, buildMerged, transcriptBlocks, candidates, analyze, sig } from './merge.js';
import { diffHtml, fmtTime, normalizeChinese } from './text.js';
import { setupInstall, installButton } from './install.js';
import { viewTools } from './tools.js';
import { quoteEngine } from './audio.js';

export const VERSION = '0.6.0';
const main = () => document.getElementById('main');
let current = null; // 目前開啟的專案（含 _wholeFile 等執行期資料）

/* ================= 路由 ================= */
async function route() {
  const [, a, b, c] = (location.hash || '#/').split('/');
  window.scrollTo(0, 0);
  document.querySelectorAll('.nav a').forEach(x => x.classList.toggle('on', x.getAttribute('href') === '#/' + (a || '')));
  if (a === 'settings') return viewSettings();
  if (a === 'help') return viewHelp();
  if (a === 'tools') return viewTools(main());
  if (a === 'p' && b) {
    if (!current || current.id !== b) current = await projects.get(b);
    if (!current) { location.hash = '#/'; return; }
    return viewProject(c || 'outline');
  }
  return viewHome();
}
addEventListener('hashchange', route);
const save = () => current && projects.save(current);

/* ================= 首頁 ================= */
async function viewHome() {
  const list = await projects.list();
  const s = settings.get();
  const el = main(); el.replaceChildren();
  // 最上面：開始一場新的整理（名稱、日期、類型、錄音檔）
  const name = h('input.inp', { placeholder: '例：2026 感恩節特會 第一篇' });
  const date = h('input.inp', { type: 'date', value: new Date().toISOString().slice(0, 10) });
  const type = h('select.inp', null, h('option', { value: 'message' }, '聚會信息（一位講者）'), h('option', { value: 'meeting' }, '交通會議（多人發言）'));
  const file = h('input', { type: 'file', accept: AUDIO_ACCEPT, hidden: true, onchange: () => start(file.files[0]) });
  async function start(f) {
    const p = await projects.create({ name: name.value.trim() || (f ? f.name.replace(/\.[^.]+$/, '') : '未命名聚會'), date: date.value, type: type.value });
    if (f) window.__pendingAudio = f;
    location.hash = `#/p/${p.id}/audio`;
  }
  el.append(
    !s.apiKey ? h('div.notice.warn', null, '第一次使用：請先到「設定」貼上 Gemini API 金鑰。', h('a', { href: '#/settings' }, '前往設定 →')) : null,
    h('section.card.startcard', null,
      h('div.startlogo', { 'aria-hidden': 'true' }),
      h('h1.pagetitle.m0', null, '開始整理一場聚會'),
      h('div.startgrid', null,
        h('label.fld', null, h('span', null, '名稱'), name),
        h('label.fld', null, h('span', null, '日期'), date),
        h('label.fld', null, h('span', null, '類型'), type)),
      h('div.row.wrap', null,
        h('button.btn.primary.big', { type: 'button', onclick: () => file.click() }, '🎧 選擇錄音檔，開始'), file,
        h('button.btn', { type: 'button', onclick: () => start(null) }, '先建立，稍後再上傳'),
        installButton()),
      h('p.hint', null, '選好錄音後會自動降噪、壓縮、切段，接著一步步帶你做逐字稿、綱要、合併與標註。')),
    h('h2.sec', null, '我的聚會'),
    list.length ? h('div.plist', null, list.map(projectCard)) : h('p.hint', null, '還沒有聚會。'),
    h('details.howto', null, h('summary', null, '整個流程怎麼走？'),
      h('section.flow', null,
        flowCard('1', '錄音', '自動降噪、加強說話聲、壓成小檔，切在語句停頓處。'),
        flowCard('2', '逐字稿', '逐字辨識→去贅字→用字與恢復本經文校正→分段；可核對宣讀的書報、翻譯。'),
        flowCard('3', '綱要', '上傳綱要 PDF 或照片，辨識後照特會綱目格式排版。'),
        flowCard('4', '合併', '逐字稿放進念到的綱目點之下；綱要黑、經文暗紅、逐字稿深藍。'),
        flowCard('5', '標註與匯出', '透明螢光底色標出重點，匯出 Word／PDF／TXT。')),
      h('p.hint', null, '交通會議只有 錄音 → 逐字稿 → 會議記錄 三步。只想把錄音降噪、不做逐字稿，可用上方的「錄音降噪」。')));
}
const AUDIO_ACCEPT = 'audio/*,video/*,.m4a,.mp3,.wav,.aac,.ogg,.opus,.flac,.wma,.amr';
const flowCard = (n, t, d) => h('div.fcard', null, h('div.fnum', null, n), h('h3', null, t), h('p', null, d));
function projectCard(p) {
  const steps = stepsOf(p);
  const next = steps.find(st => !stepDone(p, st[0])) || steps[steps.length - 1];
  return h('a.pcard', { href: `#/p/${p.id}/${next[0]}` },
    h('div.pc-top', null, h('b', null, p.name), h('span.muted', null, `${p.date}・${p.type === 'meeting' ? '交通會議' : '聚會信息'}`)),
    h('div.chips', null, steps.map(([id, t], k) => h('span.chip' + (stepDone(p, id) ? '.ok' : ''), null, (stepDone(p, id) ? '✓ ' : (k + 1) + ' ') + t))),
    h('div.pc-next', null, '接著做：', next[1], ' ›'));
}

/* ================= 專案頁：一步步引導 ================= */
const STEPS_MSG = [['audio', '錄音'], ['transcript', '逐字稿'], ['outline', '綱要'], ['merge', '合併'], ['analyze', '標註匯出']];
const STEPS_MTG = [['audio', '錄音'], ['transcript', '逐字稿'], ['minutes', '會議記錄']];
const stepsOf = p => p.type === 'meeting' ? STEPS_MTG : STEPS_MSG;
function stepDone(p, id) {
  const n = p.audio ? p.audio.chunks.length : 0;
  const all = st => n > 0 && (p.stages[st] || []).filter(x => x != null).length === n;
  return { audio: !!p.audio, transcript: all('para'), outline: !!p.outline.text.trim(), merge: !!p.outline.text.trim() && all('para'),
    analyze: !!p.analysis, minutes: !!(p.minutes && p.minutes.trim()) }[id];
}
function viewProject(tab) {
  const p = current; const el = main(); el.replaceChildren();
  const steps = stepsOf(p);
  if (tab === 'outline' && p.type === 'meeting') tab = 'audio';
  const k = Math.max(0, steps.findIndex(st => st[0] === tab));
  tab = steps[k][0];
  const prev = steps[k - 1], next = steps[k + 1];
  el.append(
    h('div.phead', null,
      h('a.back', { href: '#/' }, '‹ 我的聚會'),
      h('div.row.wrap', null, h('h1.ptitle', null, p.name),
        h('span.pmeta', null, `${p.date}・${p.type === 'meeting' ? '交通會議' : '聚會信息'}　`,
          h('button.link', { type: 'button', onclick: renameProject }, '改名'), '　',
          h('button.link.danger', { type: 'button', onclick: deleteProject }, '刪除')))),
    h('ol.stepbar', null, steps.map(([id, t], n) => h('li' + (n === k ? '.on' : '') + (stepDone(p, id) ? '.done' : ''), null,
      h('a', { href: `#/p/${p.id}/${id}` }, h('span.num', null, stepDone(p, id) && n !== k ? '✓' : n + 1), h('span.lbl', null, t))))),
    h('div.tabbody'),
    h('div.stepnav', null,
      prev ? h('a.btn', { href: `#/p/${p.id}/${prev[0]}` }, '‹ 上一步：' + prev[1]) : h('span'),
      next ? h('a.btn.primary', { href: `#/p/${p.id}/${next[0]}` }, '下一步：' + next[1] + ' ›') : h('a.btn', { href: '#/' }, '完成，回到我的聚會')));
  const body = el.querySelector('.tabbody');
  ({ audio: b => tabAudio(b, 'audio'), transcript: b => tabAudio(b, 'transcript'), outline: tabOutline, merge: tabMerge, analyze: tabAnalyze, minutes: tabMinutes }[tab])(body);
}
/** 每一步最上面的主要操作區 */
const stepCard = (title, lead, ...kids) => h('section.card.stepcard', null, h('h2.steptitle', null, title), lead ? h('p.lead.sm', null, lead) : null, ...kids);
/** 每一步最下面的說明（收合） */
const helpBox = (title, ...kids) => h('details.card.helpbox', null, h('summary', null, h('b', null, title)), ...kids);
const needStep = (msg, id) => h('div.notice', null, msg, ' ', h('a', { href: `#/p/${current.id}/${id}` }, '前往 →'));
async function renameProject() { const n = await promptBox('改名', '名稱', current.name); if (n) { current.name = n; await save(); route(); } }
async function deleteProject() {
  if (!await confirmBox('刪除聚會', `確定刪除「${current.name}」？綱要、逐字稿與存在這台裝置的音訊片段都會刪除。`, '刪除')) return;
  await projects.remove(current.id); current = null; location.hash = '#/';
}

/* ---------- ① 綱要 ---------- */
function tabOutline(body) {
  const p = current;
  const input = h('input', { type: 'file', accept: 'application/pdf,image/*', multiple: true, hidden: true, onchange: () => runOcr([...input.files]) });
  const drop = h('div.drop', { onclick: () => input.click(), ondragover: e => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'),
    ondrop: e => { e.preventDefault(); drop.classList.remove('over'); runOcr([...e.dataTransfer.files]); } },
    h('b', null, '上傳綱要 PDF 或照片'), h('span', null, '可一次選多張（依檔名順序）；手機可直接拍照'), input);
  const ta = h('textarea.editor', { spellcheck: false, value: p.outline.text, placeholder: '辨識完成後會出現在這裏，也可以直接貼上綱要文字。\n\n格式：\n# 文件標題\n總題：…\n第一篇\n## 篇題\n讀經：…\n壹　…\n　一　…\n　　1　…\n　　　a　…' });
  const preview = h('div.doc.paper');
  const withV = h('input', { type: 'checkbox', checked: p.outline.withVerses });
  let t;
  const refresh = async () => { preview.innerHTML = blocksToHtml(await outlineBlocks(ta.value, { withVerses: withV.checked })) || '<p class="hint">（預覽）</p>'; };
  ta.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { p.outline.text = ta.value; save(); refresh(); }, 400); });
  withV.addEventListener('change', () => { p.outline.withVerses = withV.checked; save(); refresh(); });
  const prog = h('div');
  body.append(
    stepCard('上傳綱要', '綱要的 PDF 或照片（可一次選多張）。辨識後在左邊修改，右邊即時照特會綱目排版。', drop, prog,
      h('div.row.wrap', null, h('label.tog', null, withV, ' 附上恢復本經文')),
      h('div.xlabel', null, '匯出綱要'), exportBar(() => cachedOutline, () => p.name + '－綱要')),
    h('div.split', null,
      h('div.col', null, h('div.colhead', null, h('b', null, '可編輯文字')), ta),
      h('div.col', null, h('div.colhead', null, h('b', null, '排版預覽')), preview)),
    helpBox('說明：綱要的格式與注意事項',
      h('ul.tl', null,
        h('li', null, '使用模型：', settings.get().models.ocr, '。辨識後請對照原稿檢查；看不清楚的字會標成〔?〕。'),
        h('li', null, '也可以不上傳，直接把綱要文字貼到左邊。'),
        h('li', null, '每行開頭：「# 」文件標題、「總題：」、「第一篇」、「## 」篇題、「讀經：」；綱目點以 壹／一／1／a／i 開頭（英文 I. A. 1. a.）。'),
        h('li', null, '經節出處（如 弗三16～19）會自動標成暗紅色；勾「附上恢復本經文」會把經文附在該點下面。'))));
  let cachedOutline = [];
  const upd = async () => { cachedOutline = await outlineBlocks(ta.value, { withVerses: withV.checked }); };
  ta.addEventListener('input', () => setTimeout(upd, 450)); withV.addEventListener('change', upd); upd();
  refresh();

  async function runOcr(files) {
    if (!files.length) return;
    files.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant', { numeric: true }));
    const pr = progress(prog); await busyStart();
    try {
      const parts = []; let total = 0;
      for (const f of files) total += f.size;
      for (const [k, f] of files.entries()) {
        pr.set(k / files.length * 0.5, `讀取 ${f.name}`);
        if (total > 14 * 1048576) parts.push({ file: await uploadFile(f, { name: f.name }) });
        else parts.push({ inline: { mime: f.type || 'application/pdf', data: await fileToBase64(f) } });
      }
      pr.set(0.6, '辨識中…（一頁約 10～30 秒）');
      const { data } = await generateJSON([...parts, { text: '請辨識這份綱要。' }], { system: P.ocr, model: settings.get().models.ocr, thinking: 'medium' });
      let md = outlineToMarkup(data);
      if (data.lang !== 'en') md = normalizeChinese(md, { wording: false });
      if (p.outline.text.trim() && !await confirmBox('取代現有綱要？', '已經有綱要文字。要用這次辨識結果取代嗎？（取消＝接在後面）', '取代')) md = p.outline.text.trim() + '\n\n' + md;
      p.outline.text = md; p.outline.lang = data.lang || 'zh'; await save();
      ta.value = md; await upd(); await refresh();
      pr.done('辨識完成，請檢查一次');
    } catch (e) { pr.fail(e.message); }
    finally { busyEnd(); input.value = ''; }
  }
}

/* ---------- ② 錄音逐字稿 ---------- */
function tabAudio(body, mode = 'audio') {
  const p = current; const s = settings.get();
  let vStage = null, vChunk = 0, vDiff = false;
  const input = h('input', { type: 'file', accept: AUDIO_ACCEPT, hidden: true, onchange: () => pick(input.files[0]) });
  const compress = h('input', { type: 'checkbox', checked: true });
  const enhance = h('input', { type: 'checkbox', checked: true });
  const engine = h('select.inp.sm', { onchange: () => settings.set({ engine: engine.value }) },
    h('option', { value: 'transcribe', selected: s.engine === 'transcribe' }, '專用語音辨識（' + s.models.transcribe + '）'),
    h('option', { value: 'llm', selected: s.engine === 'llm' }, 'Gemini 聽寫（' + s.models.analyze + '）'),
    h('option', { value: 'groq', selected: s.engine === 'groq', disabled: !s.groqKey }, 'Groq 免費辨識（' + (s.groqModel || 'whisper-large-v3') + '）' + (s.groqKey ? '' : '－先到設定貼金鑰')));
  const prog = h('div'); const info = h('div.ainfo');
  const showInfo = () => {
    info.replaceChildren();
    if (!p.audio) return;
    const a = p.audio;
    info.append(h('div', null, h('b', null, a.name), `　${fmtBytes(a.size)}・${fmtTime(a.duration)}・${a.chunks.length} 段`,
      a.mode === 'whole' ? h('span.chip', null, '未壓縮（整檔）') : h('span.chip.ok', null, '已處理並存在這台裝置')),
      a.note ? h('div.muted', null, '🎧 ', a.note) : null,
      a.cutInfo && a.cutInfo.length ? h('div.muted', null, '✂ 切點：', a.cutInfo.join('；')) : null);
  };
  showInfo();
  async function pick(file) {
    if (!file) return;
    if (p.audio && Object.keys(p.stages).length && !await confirmBox('換一個音檔？', '換音檔會清除這場聚會目前的逐字稿結果。', '換')) return;
    const pr = progress(prog); await busyStart();
    try {
      const cleaned = window.__pendingCleaned; window.__pendingCleaned = false;
      await prepareAudio(p, file, { compress: compress.checked, enhance: enhance.checked && !cleaned, onProgress: (v, t) => pr.set(v, t) });
      if (!compress.checked && s.engine !== 'llm') { settings.set({ engine: 'llm' }); toast('未壓縮整檔只能用「Gemini 聽寫」，已自動切換'); }
      pr.done(`完成：${p.audio.chunks.length} 段。請按下面的「下一步：逐字稿」`); showInfo();
      setTimeout(() => route(), 1500);
    } catch (e) {
      console.error(e);
      pr.fail('本機壓縮失敗：' + e.message + '（可取消勾選「本機壓縮」改傳整檔）');
    } finally { busyEnd(); input.value = ''; }
  }

  const stagesBox = h('div.stages'); const viewer = h('div');
  if (mode === 'audio') {
    if (window.__pendingAudio) { const f = window.__pendingAudio; window.__pendingAudio = null; setTimeout(() => pick(f), 50); }
    body.append(
      stepCard('選擇錄音檔', '選好就自動處理：先擷取約 60 秒判斷噪音，再降噪、加強說話聲、壓成小檔，並切在語句停頓處。',
        h('div.drop.big', { onclick: () => input.click() }, h('b', null, p.audio ? '🎧 換一個錄音檔' : '🎧 選擇錄音檔'), h('span', null, 'mp3、m4a、wav、mp4…；2～3 小時、幾百 MB 都可以'), input),
        prog, info),
      helpBox('進階設定與說明',
        h('div.opts', null,
          h('label.tog', null, enhance, ' 自動降噪與人聲加強'),
          h('label.tog', null, compress, ' 本機壓縮、切在語句停頓處'),
          h('label.fld.inline', null, h('span', null, '辨識引擎'), engine)),
        h('ul.tl', null,
          h('li', null, '檔案在你的裝置上處理，2 小時約壓成 20～30MB 再上傳；第一次使用會下載音訊處理元件（約 31MB）。'),
          h('li', null, '每 25 分鐘附近找最長的停頓切開，不會切在講話中間；找不到停頓才硬切，並重疊 3 秒、轉文字後自動去掉重複。'),
          h('li', null, '取消「本機壓縮」會改成整檔上傳，只能用 Gemini 聽寫（手機記憶體不足時才需要）。'),
          h('li', null, 'Groq 免費辨識：在設定貼上 Groq 金鑰後可選；速度快、不用錢，但不分辨發言者（交通會議會自動改用 Gemini），額度用完會停下來，稍後按「繼續」接著做。'))));
    return;
  }
  // mode === 'transcript'
  if (!p.audio) { body.append(needStep('還沒有錄音。請先完成第 1 步。', 'audio')); return; }
  body.append(stagesBox, viewer,
    helpBox('說明：每一步做甚麼、怎麼保護原句',
      h('ul.tl', null, STAGES.map(st => h('li', null, h('b', null, st.name), '：', st.desc)),
        h('li', null, '去贅字會顯示刪了甚麼；校正只列出「哪裏改成甚麼」、每條可取消；分段由程式核對一字不差。'),
        h('li', null, '處理到一半關掉也沒關係，再按一次會從沒做完的段落接續。'))));
  renderStages();
  function renderStages() {
    stagesBox.replaceChildren();
    if (!p.audio) return;
    const n = p.audio.chunks.length;
    const count = st => (p.stages[st] || []).filter(x => x != null).length;
    const allDone = count('para') === n;
    const runAllBtn = h('button.btn.primary.big', { type: 'button', onclick: () => runPipeline(['raw', 'clean', 'correct', 'para']) },
      allDone ? '✓ 已完成（再按一次會補做沒完成的段落）' : count('raw') ? '▶ 繼續轉成逐字稿' : '▶ 開始轉成逐字稿');
    const qn = (p.quotes || []).length;
    stagesBox.append(stepCard('轉成逐字稿', `共 ${n} 段錄音。按下去會依序做：逐字辨識 → 去贅字 → 用字與恢復本經文校正 → 分段。`,
      runAllBtn, h('div.pp', null),
      h('ol.steps.compact', null, STAGES.filter(st => st.id !== 'quote').map(st => {
        const c = count(st.id);
        const ready = st.id === 'raw' || count(prevStage(st.id)) > 0;
        return h('li.step' + (c === n ? '.done' : ''), null,
          h('div.step-main', null, h('b', null, st.name)),
          h('span.step-count', null, `${c}/${n}`),
          c ? h('button.link', { type: 'button', disabled: !ready, onclick: () => runPipeline([st.id]) }, '重做') : null);
      })),
      count('correct') ? h('div.row.wrap', null,
        h('button.btn', { type: 'button', onclick: openQuotes }, `📖 核對宣讀的書報（${qn} 處）`),
        h('span.muted', null, qn ? '換成已出版的原文' : '這次沒有偵測到宣讀書報')) : null,
      count('raw') ? h('div.xlabel', null, '匯出逐字稿（目前最新的版本）') : null,
      count('raw') ? exportBar(() => parseTranscript(fullText(p)), () => p.name + '－逐字稿') : null));
    renderViewer();
  }
  function prevStage(id) { return { clean: 'raw', correct: 'clean', para: 'correct' }[id]; }

  async function runPipeline(list) {
    const box = stagesBox.querySelector('.pp'); const pr = progress(box); await busyStart();
    const n = p.audio.chunks.length;
    try {
      for (const st of list) {
        const name = STAGES.find(x => x.id === st).name;
        for (let i = 0; i < n; i++) {
          if (list.length > 1 && p.stages[st] && p.stages[st][i] != null) continue; // 一鍵跑：已完成的段落略過（可接續）
          pr.set((list.indexOf(st) + i / n) / list.length, `${name}：第 ${i + 1}/${n} 段`);
          await STAGE_FN[st](p, i, { onProgress: (v, t) => pr.set((list.indexOf(st) + (i + v) / n) / list.length, `${name}：第 ${i + 1}/${n} 段 ${t || ''}`) });
          await save();
        }
      }
      pr.done('完成'); toast('處理完成');
    } catch (e) { console.error(e); pr.fail(e.message + '（已完成的部分都已保存，可再按一次接續）'); await save(); }
    finally { busyEnd(); renderStages(); }
  }

  /* ---- 檢視與校對 ---- */
  function renderViewer() {
    viewer.replaceChildren();
    const n = p.audio.chunks.length;
    const avail = [...STAGES.filter(st => st.id !== 'quote' || (p.stages.quote || []).some(x => x != null)).filter(st => (p.stages[st.id] || []).some(x => x != null)).map(st => [st.id, st.name])];
    if (!avail.length) return;
    if (!vStage || !avail.find(a => a[0] === vStage)) vStage = avail[avail.length - 1][0];
    const stageSel = h('select.inp.sm', { onchange: () => { vStage = stageSel.value; renderViewer(); } }, avail.map(([id, nm]) => h('option', { value: id, selected: id === vStage }, nm)));
    const chunkSel = h('select.inp.sm', { onchange: () => { vChunk = +chunkSel.value; renderViewer(); } },
      p.audio.chunks.map(c => h('option', { value: c.i, selected: c.i === vChunk }, `第 ${c.i + 1} 段（${fmtTime(c.start)}–${fmtTime(c.start + c.dur)}）`)));
    const diffT = h('input', { type: 'checkbox', checked: vDiff, onchange: () => { vDiff = diffT.checked; renderViewer(); } });
    const text = (p.stages[vStage] || [])[vChunk] ?? '';
    const prevMap = { clean: 'raw', correct: 'clean', para: 'correct', quote: 'para' };
    const prevText = prevMap[vStage] && (p.stages[prevMap[vStage]] || [])[vChunk];
    const player = h('audio.player', { controls: true, preload: 'none' });
    const c = p.audio.chunks[vChunk];
    if (c.blobKey) blobs.get(c.blobKey).then(b => { if (b) player.src = URL.createObjectURL(b); });
    else if (p._wholeFile) { player.src = URL.createObjectURL(p._wholeFile); player.addEventListener('loadedmetadata', () => { player.currentTime = c.start; }, { once: true }); }
    const ta = h('textarea.editor.tall', { value: text, spellcheck: false });
    ta.addEventListener('change', async () => { p.stages[vStage][vChunk] = ta.value; await save(); toast('已保存修改'); });
    const flag = p.flags && p.flags[vStage + vChunk];
    const card = h('div.card', null,
      h('div.row.wrap', null, h('h2.sec.m0', null, '檢視與校對'), stageSel, chunkSel, prevText ? h('label.tog', null, diffT, ' 顯示和上一步的差異') : null),
      player,
      flag ? h('div.notice.warn', null, flag) : null,
      vDiff && prevText ? h('div.diff', { html: diffHtml(prevText, text) }) : ta,
      vStage === 'correct' ? correctionsList() : null,
      p.type === 'meeting' ? speakersEditor() : null);
    viewer.append(card, translateCard());
  }

  function correctionsList() {
    const c = p.corrections && p.corrections[vChunk];
    if (!c || !c.edits.length) return h('p.hint', null, '這一段沒有校正建議。');
    return h('details.corr', { open: true }, h('summary', null, `校正建議 ${c.edits.length} 條（取消勾選＝不採用）`),
      h('ul', null, c.edits.map(e => h('li' + (e.type === 'verse' ? '.verse' : ''), null,
        h('label', null, h('input', { type: 'checkbox', checked: e.on, onchange: async ev => { e.on = ev.target.checked; applyCorrections(p, vChunk); await save(); renderViewer(); } }),
          h('del', null, e.from.length > 60 ? e.from.slice(0, 60) + '…' : e.from), ' → ', h('ins', null, e.to.replace(/\n/g, ' ').trim().slice(0, 80)),
          h('span.muted', null, '　' + e.why))))));
  }
  function speakersEditor() {
    const ids = [...new Set((fullText({ ...p, speakers: {} }).match(/^@([^：:\n]{1,20})[：:]/gm) || []).map(x => x.slice(1, -1)))];
    if (!ids.length) return null;
    return h('details.corr', null, h('summary', null, '發言者名稱（把 spk_1 改成真實稱呼）'),
      h('div.spk', null, ids.map(id => h('label.fld.inline', null, h('span', null, id),
        h('input.inp.sm', { value: (p.speakers || {})[id] || '', placeholder: '例：王弟兄', onchange: async e => { p.speakers = { ...(p.speakers || {}), [id]: e.target.value.trim() }; await save(); } })))));
  }

  /* ---- 書報引用核對 ---- */
  async function openQuotes() {
    const qs = p.quotes || [];
    if (!qs.length) return modal('書報引用核對', '還沒有偵測到宣讀書報的地方。請先完成「用字與語料校正」（那一步會順便找出宣讀的經文與書報）。');
    const wrap = h('div.qlist');
    const draw = () => { wrap.replaceChildren(...qs.map((q, k) => quoteCard(q, k, draw))); };
    draw();
    await modal(`書報引用核對（${qs.length} 處）`, h('div', null,
      h('p.hint', null, `AI 會在指定網站找已出版的原文（目前用 ${quoteEngine() === 'claude' ? 'Claude，只搜指定網站' : 'Gemini 的 Google 搜尋'}；可在「設定」更換）。找到後請對照，按「採用」才會放進逐字稿（書名用《》、內文『』斜體）。找不到時可以自己貼上原文。`), wrap));
    rebuildQuoteStage(p); await save(); renderStages();
  }
  function quoteCard(q, k, redraw) {
    const r = q.result || {};
    const own = h('textarea.editor.short', { value: q.useText || r.text || '', placeholder: '已出版原文（可自行貼上或修改）' });
    const links = h('div.qlinks', null, '手動查：',
      h('a', { href: `https://www.google.com/search?q=${encodeURIComponent((q.title || '') + ' ' + q.spoken.slice(0, 30))}`, target: '_blank', rel: 'noopener' }, 'Google'), '・',
      h('a', { href: 'https://www.lsmchinese.org/', target: '_blank', rel: 'noopener' }, 'lsmchinese.org'), '・',
      h('a', { href: 'https://bibleread.online/', target: '_blank', rel: 'noopener' }, 'bibleread.online'), '・',
      h('a', { href: 'https://bibletool.online/', target: '_blank', rel: 'noopener' }, 'bibletool.online'));
    return h('div.qcard.' + q.status, null,
      h('div.row', null, h('b', null, `${k + 1}. ${q.title || '（未說書名）'}`), h('span.chip' + (q.status === 'accepted' ? '.ok' : ''), null, { todo: '未查', found: '找到候選', notfound: '沒找到', accepted: '已採用', rejected: '保留口述' }[q.status])),
      h('div.muted', null, '講者念的：', q.spoken.slice(0, 160) + (q.spoken.length > 160 ? '…' : '')),
      r.engine ? h('div.muted', null, '搜尋：', r.engine === 'claude' ? 'Claude（只搜指定網站）' : 'Gemini（Google 搜尋）', r.offsite ? h('b', { style: { color: 'var(--danger)' } }, '　⚠ 來源不在指定網站，請特別核對') : '') : null,
      r.found ? h('div.muted', null, '找到：', r.title || '', r.where ? `（${r.where}）` : '', r.url ? h('a', { href: r.url, target: '_blank', rel: 'noopener' }, ' 來源') : '', r.confidence != null ? `　可信度 ${Math.round(r.confidence * 100)}%` : '') : null,
      r.text ? h('div.diff.small', { html: diffHtml(q.spoken, r.text) }) : null,
      own, links,
      h('div.row', null,
        h('button.btn.sm', { type: 'button', onclick: async e => { e.target.disabled = true; e.target.textContent = '查詢中…'; try { await findQuote(q); } catch (er) { toast(er.message, 'err'); } await save(); redraw(); } }, r.text ? '重新查' : '上網查原文'),
        h('button.btn.sm.primary', { type: 'button', onclick: async () => { if (!own.value.trim()) return toast('請先填入原文', 'err'); q.useText = own.value.trim(); q.status = 'accepted'; await save(); redraw(); } }, '採用'),
        h('button.btn.sm', { type: 'button', onclick: async () => { q.status = 'rejected'; await save(); redraw(); } }, '保留口述')));
  }

  /* ---- 翻譯 ---- */
  function translateCard() {
    const tr = p.translation;
    const dir = h('select.inp.sm', null, h('option', { value: 'zh2en', selected: !tr || tr.dir === 'zh2en' }, '中文 → 英文'), h('option', { value: 'en2zh', selected: tr && tr.dir === 'en2zh' }, '英文 → 中文'));
    const out = h('div.doc.paper.small');
    const getText = () => (p.translation && p.translation.chunks || []).filter(Boolean).join('\n\n');
    const draw = () => { out.innerHTML = getText() ? blocksToHtml(parseTranscript(getText())) : '<p class="hint">（翻譯結果）</p>'; };
    draw();
    const go = async () => {
      const pr = progress(card); await busyStart();
      try {
        const n = p.audio.chunks.length;
        if (p.translation && p.translation.dir !== dir.value) p.translation = null;
        for (let i = 0; i < n; i++) { pr.set(i / n, `翻譯第 ${i + 1}/${n} 段`); await translateChunk(p, i, dir.value); await save(); draw(); }
        pr.done('翻譯完成（經文已換成另一語言的恢復本；書報引文請另行核對）');
      } catch (e) { pr.fail(e.message); } finally { busyEnd(); }
    };
    const card = h('details.card', null, h('summary', null, h('b', null, '翻譯（選用）'), h('span.muted', null, '　依恢復本與職事用語，經文直接換成另一語言的恢復本')),
      h('div.row', null, dir, h('button.btn.sm.primary', { type: 'button', onclick: go }, '開始翻譯')), out,
      exportBar(() => parseTranscript(getText()), () => p.name + '－譯文'));
    return card;
  }
}

/* ---------- ③ 合併 ---------- */
async function tabMerge(body) {
  const p = current; const s = settings.get();
  if (!p.audio || !fullText(p)) return body.append(needStep('還沒有逐字稿。請先完成第 2 步。', 'transcript'));
  if (!p.outline.text.trim()) return body.append(needStep('還沒有綱要。請先完成第 3 步。', 'outline'));
  const th = h('input', { type: 'range', min: 50, max: 90, step: 5, value: s.matchThreshold });
  const thv = h('b', null, s.matchThreshold + '%');
  th.oninput = () => thv.textContent = th.value + '%';
  th.onchange = () => { settings.set({ matchThreshold: +th.value }); redraw(); };
  const report = h('div.report'); const preview = h('div.doc.paper.narrow');
  let last = null;
  body.append(
    stepCard('合併綱要與逐字稿', '已自動對齊。左邊看每一點對到哪一句，對不準的按「改起點」；確定後匯出。',
      h('div.row.wrap', null, h('span', null, '比對門檻'), th, thv, h('span.legend', null, sw('#000', '綱要'), sw(s.colors.verse, '經文'), sw(s.colors.transcript, '逐字稿'))),
      h('div.xlabel', null, '匯出合併稿（窄邊界）'), exportBar(() => last ? last.blocks : [], () => p.name + '－綱目與逐字稿', { narrow: true })),
    h('div.split', null,
      h('div.col.narrowcol', null, h('div.colhead', null, h('b', null, '對齊結果')), report),
      h('div.col', null, h('div.colhead', null, h('b', null, '合併預覽')), preview)),
    helpBox('說明：怎麼對齊',
      h('ul.tl', null,
        h('li', null, '講者念到某點綱目的句子（相似度達門檻，預設 70%），就把逐字稿從那一句開始放到該點之下，直到念出下一點。'),
        h('li', null, '第一點之前的內容是前言，放在標題、讀經之後。'),
        h('li', null, '對不準時：調低門檻，或在左邊按「改起點」手動指定；也可以設成「這點沒有念到」。'))));
  await redraw();
  async function redraw() {
    last = await buildMerged(p, fullText(p));
    preview.innerHTML = blocksToHtml(last.blocks);
    report.replaceChildren(...last.alignment.map(a => {
      const pt = last.points[a.j];
      const ok = a.unit >= 0;
      return h('div.al' + (ok ? '' : '.miss'), null,
        h('span.al-lab', { style: { paddingLeft: (pt.level - 1) * 10 + 'px' } }, pt.label),
        h('span.al-txt', null, pt.text.slice(0, 26) + (pt.text.length > 26 ? '…' : '')),
        h('span.chip' + (ok ? '.ok' : ''), null, ok ? `${Math.round(a.score * 100)}%${a.manual ? '・手動' : ''}` : '未念到'),
        h('button.link', { type: 'button', onclick: () => pickStart(a.j) }, '改起點'));
    }));
  }
  async function pickStart(j) {
    const cands = candidates(last.points[j], last.units);
    const sel = h('div.cands', null,
      h('label.cand', null, h('input', { type: 'radio', name: 'c', value: 'auto', checked: true }), ' 自動判斷'),
      h('label.cand', null, h('input', { type: 'radio', name: 'c', value: '-1' }), ' 這點沒有念到（不放逐字稿）'),
      cands.map(c => h('label.cand', null, h('input', { type: 'radio', name: 'c', value: c.i }), ` ${Math.round(c.score * 100)}%　${c.t.slice(0, 60)}`)));
    const r = await modal(`「${last.points[j].label}」從哪一句開始？`, sel, [['取消', null], ['確定', 'ok', 'primary']]);
    if (r !== 'ok') return;
    const v = sel.querySelector('input:checked').value;
    p.merge = p.merge || { overrides: {} };
    if (v === 'auto') delete p.merge.overrides[j]; else p.merge.overrides[j] = +v;
    await save(); redraw();
  }
}
const sw = (c, t) => h('span.sw', null, h('i', { style: { background: c } }), t);

/* ---------- ④ 標註 ---------- */
async function tabAnalyze(body) {
  const p = current;
  if (!p.audio || !fullText(p)) return body.append(needStep('還沒有逐字稿。請先完成第 2 步。', 'transcript'));
  const text = fullText(p);
  const stale = p.analysis && p.analysis.sig !== sig(text);
  const preview = h('div.doc.paper.narrow'); const prog = h('div');
  let blocks = [];
  const draw = async () => {
    blocks = p.outline.text.trim() ? (await buildMerged(p, text)).blocks : transcriptBlocks(text, p);
    preview.innerHTML = blocksToHtml(blocks);
  };
  const go = async () => {
    const pr = progress(prog); await busyStart();
    try { await analyze(p, text, (v, t) => pr.set(v, t)); await save(); pr.done(`完成：標註 ${Object.keys(p.analysis.tags).length} 句`); await draw(); }
    catch (e) { pr.fail(e.message); } finally { busyEnd(); }
  };
  body.append(
    stepCard('標註重點並匯出', '按「開始分析」標出重點段落，再匯出 Word／PDF。不想標註也可以直接匯出。',
      h('div.legend.big', null, Object.values(HL).map(x => h('span.hl', { style: { background: x.css } }, x.name))),
      h('div.row.wrap', null,
        h('button.btn.primary.big', { type: 'button', onclick: go }, p.analysis ? '重新分析' : '✨ 開始分析'),
        p.analysis ? h('button.btn', { type: 'button', onclick: async () => { p.analysis = null; await save(); draw(); } }, '清除標註') : null),
      stale ? h('div.notice.warn', null, '逐字稿在分析後有修改過，標註位置可能錯開，建議重新分析。') : null,
      prog,
      h('div.xlabel', null, '匯出（窄邊界）'), exportBar(() => blocks, () => p.name + '－重點標註', { narrow: true })),
    preview,
    helpBox('說明', h('ul.tl', null,
      h('li', null, 'AI 只回傳「第幾句屬於哪一類」，不會改動任何文字。'),
      h('li', null, '有綱要時標註在合併稿上；沒有綱要時標註在逐字稿上。'))));
  draw();
}

/* ---------- ⑤ 會議記錄（會議模式） ---------- */
function tabMinutes(body) {
  const p = current;
  const ta = h('textarea.editor.tall', { value: p.minutes || '', placeholder: '按「產生會議記錄」後會出現在這裏，可以直接修改。' });
  ta.addEventListener('change', async () => { p.minutes = ta.value; await save(); });
  const prog = h('div');
  const go = async () => {
    if (!fullText(p)) return toast('還沒有逐字稿', 'err');
    const pr = progress(prog); await busyStart();
    try { await makeMinutes(p); ta.value = p.minutes; await save(); pr.done('完成'); } catch (e) { pr.fail(e.message); } finally { busyEnd(); }
  };
  const toBlocks = () => ta.value.split(/\n/).filter(x => x.trim()).map(l => l.startsWith('## ') ? { k: 'heading', runs: [{ t: l.slice(3), bold: true }] } : { k: 'text', runs: [{ t: l }] });
  if (!fullText(p)) return body.append(needStep('還沒有逐字稿。請先完成第 2 步。', 'transcript'));
  body.append(stepCard('產生會議記錄', '依逐字稿整理出交通重點、決議與待辦；可以直接修改後匯出。逐字稿本身不會被改動。',
    h('button.btn.primary.big', { type: 'button', onclick: go }, p.minutes ? '重新產生' : '📝 產生會議記錄'), prog,
    h('div.xlabel', null, '匯出'), exportBar(toBlocks, () => p.name + '－會議記錄')), ta);
}

/* ================= 設定 ================= */
function viewSettings() {
  const s = settings.get(); const el = main(); el.replaceChildren();
  const fld = (label, input, hint) => h('label.fld', null, h('span', null, label), input, hint ? h('small.hint', null, hint) : null);
  const inp = (path, opts = {}) => {
    const get = () => path.split('.').reduce((o, k) => o[k], settings.get());
    const e = opts.options ? h('select.inp', null, opts.options.map(([v, t]) => h('option', { value: v, selected: String(get()) === String(v) }, t)))
      : h('input.inp', { type: opts.type || 'text', value: get(), placeholder: opts.ph || '' });
    e.addEventListener('change', () => {
      const v = opts.type === 'checkbox' ? e.checked : opts.type === 'number' ? +e.value : e.value.trim();
      const patch = {}; let o = patch; const ks = path.split('.');
      ks.slice(0, -1).forEach(k => { o[k] = {}; o = o[k]; }); o[ks[ks.length - 1]] = v;
      settings.set(patch); toast('已儲存');
    });
    if (opts.type === 'checkbox') e.checked = get();
    return e;
  };
  const key = inp('apiKey', { type: 'password', ph: 'AIza…' });
  const u = usage.get();
  el.append(
    h('h1.pagetitle', null, '設定'),
    h('div.card', null, h('h2.sec.m0', null, 'Gemini API 金鑰（必填）'),
      h('ol.keysteps', null,
        h('li', null, '按下面的按鈕，用你的 Google 帳號登入 Google AI Studio。'),
        h('li', null, '在「API 金鑰（API keys）」頁按「建立 API 金鑰（Create API key）」，選一個專案（沒有就讓它自動建立）。'),
        h('li', null, '要用 Gemini 4 Neon，同一頁按「設定帳單（Set up billing）」綁定付款方式。'),
        h('li', null, '在金鑰旁按「複製」，回到這裏貼進下面的欄位，再按「測試」。')),
      h('a.btn.sm', { href: 'https://aistudio.google.com/apikey', target: '_blank', rel: 'noopener' }, '開啟 Google AI Studio 金鑰頁 ↗'),
      fld('金鑰', key, '只存在這台裝置的瀏覽器，不會傳到這個網站或任何人。每台裝置要各貼一次。'),
      h('button.btn.sm', { type: 'button', onclick: async e => { e.target.disabled = true; try { await testGeminiKey(); toast('Gemini 金鑰可以用'); } catch (er) { toast('金鑰有問題：' + er.message, 'err'); } e.target.disabled = false; } }, '測試'),
      h('p.hint', null, '付費方案的資料不會被拿去訓練模型；交通會議等內部錄音請用付費金鑰。')),
    h('div.card', null, h('h2.sec.m0', null, '書報原文搜尋'),
      fld('用哪個模型搜尋', inp('quoteEngine', { options: [['auto', '自動（有 Claude 金鑰就用 Claude）'], ['claude', 'Claude：只在下列網站搜尋並讀整頁（建議）'], ['gemini', 'Gemini：Google 搜尋（無法限定網站）']] })),
      fld('只搜這些網站（每行一個網域）', (() => { const t = h('textarea.inp', { rows: 4, value: s.quoteDomains }); t.onchange = () => { settings.set({ quoteDomains: t.value }); toast('已儲存'); }; return t; })()),
      fld('Claude API 金鑰（選填，sk-ant- 開頭）', inp('anthropicKey', { type: 'password', ph: 'sk-ant-…' }),
        'Claude 網頁版的訂閱不含 API，需要在 Claude Console 另外儲值。'),
      h('div.row.wrap', null,
        h('a.btn.sm', { href: 'https://platform.claude.com/settings/keys', target: '_blank', rel: 'noopener' }, '開啟 Claude Console 金鑰頁 ↗'),
        h('button.btn.sm', { type: 'button', onclick: async e => { e.target.disabled = true; try { const { testClaudeKey } = await import('./claude.js'); await testClaudeKey(); toast('Claude 金鑰可以用'); } catch (er) { toast('金鑰有問題：' + er.message, 'err'); } e.target.disabled = false; } }, '測試')),
      fld('Claude 模型', inp('claudeModel'))),
    h('div.card', null, h('h2.sec.m0', null, 'Groq 免費語音辨識（選填）'),
      h('p.hint', null, '只負責「逐字辨識」這一步（Whisper large-v3），其他步驟仍用 Gemini。免費、速度快，適合聚會信息；交通會議要分辨發言者，會自動改用 Gemini。'),
      h('ol.keysteps', null,
        h('li', null, '按下面的按鈕，用 Google 帳號或 email 登入 GroqCloud（不必綁卡）。'),
        h('li', null, '在「API Keys」頁按「Create API Key」，取個名字後按「Submit」。'),
        h('li', null, '金鑰只會顯示一次：馬上按「Copy」，回到這裏貼進下面的欄位，再按「測試」。'),
        h('li', null, '到「錄音」的進階設定，把辨識引擎選成「Groq 免費辨識」。')),
      h('div.row.wrap', null,
        h('a.btn.sm', { href: 'https://console.groq.com/keys', target: '_blank', rel: 'noopener' }, '開啟 Groq 金鑰頁 ↗'),
        h('button.btn.sm', { type: 'button', onclick: async e => { e.target.disabled = true; try { const { testGroqKey } = await import('./groq.js'); await testGroqKey(); toast('Groq 金鑰可以用'); } catch (er) { toast('金鑰有問題：' + er.message, 'err'); } e.target.disabled = false; } }, '測試')),
      fld('Groq API 金鑰（gsk_ 開頭）', inp('groqKey', { type: 'password', ph: 'gsk_…' }), '只存在這台裝置的瀏覽器。免費方案每小時、每天可辨識的錄音長度有限，長錄音可能要分次做。'),
      fld('Groq 模型', inp('groqModel', { options: [['whisper-large-v3', 'whisper-large-v3（較準，建議）'], ['whisper-large-v3-turbo', 'whisper-large-v3-turbo（較快）']] })),
      fld('逐字辨識引擎', inp('engine', { options: [['transcribe', 'Gemini 專用語音辨識'], ['llm', 'Gemini 聽寫'], ['groq', 'Groq 免費辨識（需上面金鑰）']] }))),
    h('div.card', null, h('h2.sec.m0', null, '模型組合'),
      h('p.hint', null, '一鍵套用；套用後下面的模型名稱也可以個別再改。'),
      h('div.row.wrap', null,
        h('button.btn.sm', { type: 'button', onclick: () => applyPreset('best') }, '品質優先（預設、建議）'),
        h('button.btn.sm', { type: 'button', onclick: () => applyPreset('free') }, '免費試用（Gemini 3.8 Flash）')),
      h('p.hint', null, '免費方案不必綁卡，但每分鐘／每天次數有限，長錄音可能要分幾天做；而且送出的內容可能被 Google 用來改進產品，內部交通會議請用付費方案。')),
    h('div.card', null, h('h2.sec.m0', null, '模型（日後 Google 改版可直接改名稱）'),
      fld('綱要 OCR', inp('models.ocr')), fld('語音辨識', inp('models.transcribe'), '專用轉錄模型：每次最多 1 小時（會議分辨發言者時 30 分鐘）'),
      fld('簡單工作（去贅字、分段）', inp('models.light')), fld('困難工作（校正、引用、翻譯、標註、Gemini 聽寫）', inp('models.analyze')),
      fld('每段長度（分鐘）', inp('chunkMin', { type: 'number' }), '會議模式建議 ≤ 25 分鐘'),
      fld('自訂詞彙（人名、地名、書名，每行一個）', (() => { const t = h('textarea.inp', { rows: 3, value: s.vocabExtra }); t.onchange = () => { settings.set({ vocabExtra: t.value }); toast('已儲存'); }; return t; })())),
    h('div.card', null, h('h2.sec.m0', null, '用字與格式'),
      h('label.tog', null, inp('wording', { type: 'checkbox' }), ' 套用職事用字規則（裏、着、祂、甚麼、召會、喫、作、彀…）'),
      fld('書報引文的引號', inp('quoteMark', { options: [['『』', '『』（台灣雙引號）'], ['“”', '“ ”']] })),
      fld('書名', inp('bookMark', { options: [['《》', '加《》'], ['none', '不加（官方綱目寫法）']] })),
      fld('紙張', inp('paper', { options: [['A4', 'A4'], ['Letter', 'Letter（官方綱目）']] })),
      fld('內文中文字型（Word）', inp('fontBody'), '官方綱目用華康中明體；沒有安裝時 Word 會自動替代'),
      fld('標題字型（Word）', inp('fontTitle')),
      fld('逐字稿顏色', inp('colors.transcript', { type: 'color' })), fld('經文顏色', inp('colors.verse', { type: 'color' }))),
    h('div.card', null, h('h2.sec.m0', null, '這台裝置的用量（估算）'),
      Object.keys(u).length ? h('table.tbl', null, h('tr', null, h('th', null, '模型'), h('th', null, '呼叫'), h('th', null, '輸入 tokens'), h('th', null, '輸出 tokens')),
        Object.entries(u).map(([m, v]) => h('tr', null, h('td', null, m), h('td', null, v.calls), h('td', null, v.in.toLocaleString()), h('td', null, v.out.toLocaleString()))))
        : h('p.hint', null, '還沒有用量。'),
      h('p.hint', null, '參考：音訊約每秒 32 tokens，2 小時錄音約 23 萬 tokens 輸入。實際費用以 Google 帳單為準。'),
      h('button.btn.sm', { type: 'button', onclick: () => { usage.reset(); route(); } }, '歸零')),
  );
}

const PRESETS = {
  best: { models: { ocr: 'gemini-4-neon', transcribe: 'gemini-3.5-transcribe', light: 'gemini-4-hydrogen', analyze: 'gemini-4-neon' }, engine: 'transcribe' },
  free: { models: { ocr: 'gemini-3.8-flash', transcribe: 'gemini-3.5-transcribe', light: 'gemini-3.5-flash-lite', analyze: 'gemini-3.8-flash' }, engine: 'llm', quoteEngine: 'gemini' },
};
function applyPreset(k) {
  const patch = { ...PRESETS[k] };
  if (k === 'free' && settings.get().groqKey) patch.engine = 'groq'; // 有 Groq 金鑰時，逐字辨識改用免費的 Groq
  settings.set(patch); toast(k === 'free' ? (patch.engine === 'groq' ? '已套用免費組合（逐字辨識用 Groq）' : '已套用免費組合') : '已套用品質優先組合'); route();
}

/* ================= 使用說明 ================= */
function viewHelp() {
  const el = main(); el.replaceChildren();
  el.append(h('h1.pagetitle', null, '使用說明'), h('div.card.prose', { html: HELP }));
}
const HELP = `
<h3>流程</h3>
<ol>
<li><b>新增一場聚會</b>：選「聚會信息」（一位講者）或「交通會議」（多人）。</li>
<li><b>① 綱要</b>：上傳 PDF 或照片 → 辨識成文字 → 檢查修正 → 右邊即時排版（壹、一、1、a、i；經節出處暗紅色）。可勾「附經文」自動附上恢復本經文。</li>
<li><b>② 錄音逐字稿</b>：選音檔（建議勾「本機壓縮切段」）→「一鍵跑完」。每一步都能檢視、對照上一步的差異、邊聽錄音邊修改。</li>
<li><b>③ 合併</b>：自動把逐字稿放到念到的綱目點之下；對不準的點按「改起點」。</li>
<li><b>④ 標註</b>：用透明螢光底色標出不同性質的段落。</li>
</ol>
<h3>為甚麼不會改掉講者的原句</h3>
<ul>
<li>去贅字：會顯示刪了甚麼（紅色刪除線），模型若多加了字會用綠色標出並提醒。</li>
<li>用字與經文校正：AI 只列出「哪裏改成甚麼」，由程式套用，每一條都能取消。</li>
<li>分段：AI 只回答「第幾句開新段」，程式會核對分段前後文字一字不差，不一致就放棄。</li>
<li>重點標註：AI 只回答「第幾句是哪一類」。</li>
</ul>
<h3>長錄音</h3>
<ul>
<li>勾「本機壓縮切段」時，音檔在你的裝置上轉成語音專用格式（2 小時約 20～30MB）並切成每段約 25 分鐘，再上傳。處理到一半關掉也沒關係，再開會從沒做完的段落接續。</li>
<li>處理中請保持畫面開著（程式會盡量讓螢幕不關）。手機記憶體不足時，可改用電腦處理，或取消壓縮改傳整檔。</li>
<li>錄音品質很差時：先用降噪工具處理再上傳，例如 Adobe Podcast「Enhance Speech」（網頁版，免費額度）、ElevenLabs Voice Isolator、開源的 Inworld Voice Isolator 或 ClearerVoice。只要前幾分鐘辨識結果明顯錯很多，就值得先處理。</li>
</ul>
<h3>錄音品質差或檔案太大</h3>
<p>按首頁「🎧 一鍵處理錄音」選檔案就好：程式先擷取約 60 秒（開頭附近與中段）量出背景噪音、人聲大小、低頻嗡嗡聲，自動決定 AI 降噪強度、加強 3kHz 附近的說話頻段、把忽大忽小的音量拉平，再壓成小檔。處理前後各有 30 秒可試聽。全程在你的裝置上，不上傳。</p>
<p>做逐字稿時會自動做同樣的處理，並把長錄音切在語句之間的停頓處（找每 25 分鐘附近最長的停頓），不會切在講話中間，所以不需要重疊。只有在附近完全沒有停頓時才硬切，這時下一段會往前重疊 3 秒，轉成文字後程式會自動去掉重複的字。</p>
<h3>免費語音辨識（Groq）</h3>
<p>在「設定」貼上 Groq API 金鑰（免費、不必綁卡），再把辨識引擎選成「Groq 免費辨識」，逐字辨識這一步就改用 Groq 的 Whisper，不花 Gemini 的費用；去贅字、校正、分段等後面的步驟仍用 Gemini。Groq 不能分辨發言者，所以交通會議會自動改用 Gemini。免費額度用完時會停下來告訴你等多久，之後按「繼續轉成逐字稿」就從沒做完的段落接著做。</p>
<h3>書報原文搜尋</h3>
<p>Gemini 的 Google 搜尋無法限定網站；若在「設定」填上 Claude API 金鑰，會改用 Claude 只在你指定的網站（lsmchinese.org、bibleread.online、bibletool.online…）搜尋並讀取整頁，逐字抄出原文。不論哪一種，都要你按「採用」才會放進逐字稿。</p>
<h3>資料與隱私</h3>
<ul>
<li>所有專案存在這台裝置的瀏覽器裏，不會上傳到這個網站。音訊與文字只送到 Google Gemini 處理（選用 Groq 時，逐字辨識的音訊送到 Groq；選用 Claude 時，書報搜尋送到 Anthropic）。</li>
<li>換手機或清除瀏覽器資料會讓專案消失，重要的稿件請匯出 Word 保存。</li>
<li>職事書報的內容版權屬於水流職事站與台灣福音書房，產生的稿件請作為個人或召會內部使用。</li>
</ul>
<h3>格式依據</h3>
<p>綱目格式、經節寫法（約三16、弗三16～19）、職事用字（裏、着、祂、甚麼、召會…）依「恢復出版品排版與引用標準」與「職事文字用字規則 v1.2」。恢復本經文與詩歌取自「主恢復詩歌翻譯」語料庫。</p>`;

/* ================= 啟動 ================= */
setupInstall();
document.getElementById('ver').textContent = 'v' + VERSION;
route();
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(reg => {
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      nw && nw.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) toast('有新版本，重新整理後生效');
      });
    });
  }).catch(() => {});
}
