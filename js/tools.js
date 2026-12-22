import { icon } from './icons.js';
// 本機工具：降噪＋壓縮（檔案只在這台裝置處理，不上傳）
import { h, toast, progress, busyStart, busyEnd, fmtBytes, modal, spinner, withBusy } from './ui.js';
import { ffmpeg, audioDuration } from './audio.js';
import { analyzeAudio, ensureModel } from './dsp.js';
import { dfnRun, dfnSupported } from './dfn.js';
import { projects } from './store.js';
import { fmtTime } from './text.js';
import { bindDropZone } from './drop-zone.js';
import { AUDIO_FILE_ACCEPT, nextFileInputId, pickerAccept, onlyMedia } from './media-accept.js';

const DENOISE = {
  auto: { name: '自動判斷（建議）', f: null },
  off: { name: '不降噪', f: [] },
  light: { name: '輕（一般冷氣、風扇聲）', f: ['afftdn=nr=12:nf=-40'] },
  mid: { name: '中（AI 語音降噪）', f: ['arnndn=m=/models/sh.rnnn:mix=0.85'], dfn: 24 },
  strong: { name: '強（吵雜環境、遠距收音）', f: ['arnndn=m=/models/sh.rnnn', 'afftdn=nr=12:nf=-35'], dfn: 100 },
};
const VOICE = ['highpass=f=75', 'equalizer=f=250:t=q:w=1.2:g=-2', 'equalizer=f=3000:t=q:w=1:g=3', 'lowpass=f=7600', 'dynaudnorm=f=200:g=11:p=0.9'];
const OUT = {
  m4a: { name: 'M4A（手機、電腦都能播，建議）', ext: 'm4a', mime: 'audio/mp4', args: ['-c:a', 'aac', '-b:a', '48k', '-ac', '1', '-ar', '22050'] },
  mp3: { name: 'MP3（最通用）', ext: 'mp3', mime: 'audio/mpeg', args: ['-c:a', 'libmp3lame', '-b:a', '48k', '-ac', '1', '-ar', '22050'] },
  ogg: { name: 'Opus（最小，2 小時約 20MB）', ext: 'ogg', mime: 'audio/ogg', args: ['-c:a', 'libopus', '-b:a', '20k', '-application', 'voip', '-ac', '1', '-ar', '16000'] },
};

/** 處理音檔。spec = {filters, dfn, pre, post}：dfn 有值且裝置支援就用 DeepFilterNet3，否則照 filters（RNNoise）；seconds/start 有值時只處理那一段（試聽） */
async function runFilters(ff, file, spec, { out = 'm4a', start = 0, seconds = 0, total = 1, onProgress = () => {} } = {}) {
  const filters = spec.filters || [];
  const onP = ({ time }) => { if (time > 0) onProgress(Math.min(0.99, time / 1e6 / total), `處理中… ${fmtTime(time / 1e6)} / ${fmtTime(total)}`); };
  const o = OUT[out]; const name = `/tool_out.${o.ext}`;
  try { await ff.createDir('/tin'); } catch {}
  await ff.mount('WORKERFS', { files: [file] }, '/tin');
  const make = data => new File([data.buffer], `${file.name.replace(/\.[^.]+$/, '')}${seconds ? '－試聽' : '－已處理'}.${o.ext}`, { type: o.mime });
  try {
    const len = seconds || (total > 1 ? total : 0);
    if (spec.dfn && dfnSupported() && len) {
      try {
        await dfnRun(ff, `/tin/${file.name}`, name, { start, seconds: len, pre: spec.pre, post: spec.post, atten: spec.dfn, outArgs: o.args, resume: seconds ? '' : `tool|${file.name}|${file.size}|${file.lastModified || 0}`,
          onLog: t => onProgress(0, t), onProgress });
        const data = await ff.readFile(name); await ff.deleteFile(name);
        return make(data);
      } catch (e) { console.warn('DeepFilterNet3 失敗，改用 RNNoise', e); }
    }
    ff.on('progress', onP);
    const args = [];
    if (seconds) args.push('-ss', String(start), '-t', String(seconds));
    args.push('-i', `/tin/${file.name}`, '-vn');
    if (filters.length) args.push('-af', filters.join(','));
    args.push(...o.args, '-y', name);
    const code = await ff.exec(args);
    if (code !== 0) throw new Error('處理失敗（代碼 ' + code + '），檔案格式可能不支援。');
    const data = await ff.readFile(name); await ff.deleteFile(name);
    return make(data);
  } finally { ff.off('progress', onP); try { await ff.unmount('/tin'); } catch {} }
}
async function autoFilters(ff, file, duration) {
  try { await ff.createDir('/tin'); } catch {}
  await ff.mount('WORKERFS', { files: [file] }, '/tin');
  try { return await analyzeAudio(ff, `/tin/${file.name}`, duration); }
  finally { try { await ff.unmount('/tin'); } catch {} }
}

/* ---------- 畫面 ---------- */
export function viewTools(main) {
  let file = null, result = null, duration = 0, running = false;
  const toolsPickId = nextFileInputId('tools-audio');
  const pick = h('input.file-inv', { type: 'file', accept: pickerAccept(), id: toolsPickId, onchange: () => { const { ok, skipped } = onlyMedia(pick.files); pick.value = ''; if (!ok[0] && skipped.length) { toast(`「${skipped[0].name}」不是錄音或影片檔，沒有處理。`, 'err'); return; } setFile(ok[0]); } });
  const info = h('div.ainfo');
  const den = h('select.inp', null, Object.entries(DENOISE).map(([k, v]) => h('option', { value: k, selected: k === 'auto' }, v.name)));
  const voice = h('input', { type: 'checkbox', checked: true });
  const out = h('select.inp', null, Object.entries(OUT).map(([k, v]) => h('option', { value: k }, v.name)));
  const prog = h('div'); const judge = h('div'); const res = h('div');

  async function setFile(f) {
    if (!f) return; file = f; result = null; res.replaceChildren(); judge.replaceChildren();
    info.replaceChildren(h('b', null, f.name), `　${fmtBytes(f.size)}　`, spinner('sm'), ' 正在讀取長度…');
    duration = await audioDuration(f);
    info.replaceChildren(h('b', null, f.name), `　${fmtBytes(f.size)}${duration ? '・' + fmtTime(duration) : ''}`);
    run();
  }
  async function run() {
    if (!file) { toast('請先把錄音檔拖到上面，或按上面的框選擇。'); return; }
    if (running) { toast('正在處理中，請稍候'); return; }
    running = true;
    const pr = progress(prog, { text: '準備處理錄音…' }); await busyStart();
    try {
      const ff = await ffmpeg(t => pr.set(0, t));
      await ensureModel(ff);
      let spec;
      if (den.value === 'auto') {
        pr.set(0.01, '擷取約 60 秒，判斷要怎麼處理…');
        const an = await autoFilters(ff, file, duration);
        spec = { filters: an.filters, dfn: an.dfn, pre: an.pre, post: an.post };
        judge.replaceChildren(h('div.notice', null, icon('headphones'), an.text, an.dfn ? (dfnSupported() ? '（AI 降噪：DeepFilterNet3）' : '（這個瀏覽器不支援新版 AI 降噪，改用 RNNoise）') : ''));
      } else {
        const d = DENOISE[den.value];
        spec = { filters: [...d.f, ...(voice.checked ? VOICE : [])], dfn: d.dfn, pre: voice.checked ? VOICE.slice(0, 1) : [], post: voice.checked ? VOICE.slice(1) : [] };
        judge.replaceChildren();
      }
      // 試聽：同一段 30 秒，處理前後各一份
      const ps = duration > 120 ? 30 : 0, pl = Math.min(30, duration || 30);
      const before = await runFilters(ff, file, { filters: [] }, { out: out.value, start: ps, seconds: pl });
      const after = await runFilters(ff, file, spec, { out: out.value, start: ps, seconds: pl });
      judge.append(h('div.ab', null,
        h('div', null, h('span.muted', null, '處理前（試聽 30 秒）'), h('audio.player', { controls: true, src: URL.createObjectURL(before) })),
        h('div', null, h('span.muted', null, '處理後'), h('audio.player', { controls: true, src: URL.createObjectURL(after) }))));
      result = await runFilters(ff, file, spec, { out: out.value, total: duration || 1, onProgress: (v, t) => pr.set(v, t) });
      pr.done(`完成：${fmtBytes(file.size)} → ${fmtBytes(result.size)}`);
      showResult();
    } catch (e) { console.error(e); pr.fail(e.message + '（手機記憶體不足時，請改用電腦，或先剪短）'); }
    finally { busyEnd(); running = false; }
  }
  function showResult() {
    const url = URL.createObjectURL(result);
    res.replaceChildren(h('div.card', null,
      h('b', null, result.name), h('span.muted', null, '　' + fmtBytes(result.size)),
      h('audio.player', { controls: true, src: url }),
      h('div.row.wrap', null,
        h('a.btn.primary', { href: url, download: result.name }, '下載到這台裝置'),
        navigator.canShare && navigator.canShare({ files: [result] }) ? h('button.btn', { type: 'button', onclick: () => navigator.share({ files: [result], title: result.name }).catch(() => {}) }, '分享／存到檔案') : null,
        h('button.btn', { type: 'button', onclick: toTranscript }, '直接拿去做逐字稿'))));
  }
  async function toTranscript() {
    const list = await projects.list();
    const sel = h('select.inp', null, h('option', { value: '' }, '＋ 新增一場聚會'), list.map(p => h('option', { value: p.id }, `${p.name}（${p.date}）`)));
    const r = await modal('要用在哪一場聚會？', h('label.fld', null, h('span', null, '聚會'), sel), [['取消', null], ['確定', 'ok', 'primary']]);
    if (r !== 'ok') return;
    let id = sel.value;
    if (!id) id = (await projects.create({ name: result.name.replace(/\.[^.]+$/, ''), type: 'message' })).id;
    toast('已準備好，正在帶你到處理畫面');
    window.__pendingAudio = result; window.__pendingCleaned = true;
    location.hash = `#/p/${id}/audio`;
  }

  main.replaceChildren(
    h('h1.pagetitle', null, '錄音降噪（只處理錄音）'),
    h('p.lead', null, '選用工具：想要一份乾淨、較小的音檔時才用。要轉逐字稿請直接回「聚會」第 1 步上傳原始錄音，不必先在這裏降噪。'),
    h('p.hint', null, '選好檔案就自動處理：先擷取約 60 秒判斷噪音和人聲大小，再決定降噪強度、加強說話頻段、把音量拉平，最後壓成小檔。檔案只在這台裝置處理，不會上傳。'),
    h('div.card', null,
      (() => { const zone = h('label.drop.big', { htmlFor: toolsPickId, 'data-drop': 'tools-audio', 'data-pick': 'tools-audio' }, pick, h('b', null, icon('headphones'), '一鍵處理錄音'), h('span', null, '把檔案拖到這裏，或按此選擇錄音或影片檔（mp3、m4a、wav、mp4…）'));
        bindDropZone(zone, { accept: AUDIO_FILE_ACCEPT, onFiles: (fs, ev, sk) => { if (fs[0]) setFile(fs[0]); else if (sk && sk.length) toast(`「${sk[0].name}」不是錄音或影片檔，沒有處理。`, 'err'); } });
        return zone; })(),
      info, judge, prog,
      h('details.adv', null, h('summary', null, '進階（想自己調再打開）'),
        h('label.fld', null, h('span', null, '降噪'), den),
        h('label.tog', null, voice, ' 人聲加強（選「自動判斷」時一律會做）'),
        h('label.fld', null, h('span', null, '輸出格式'), out),
        h('button.btn.sm', { type: 'button', onclick: e => withBusy(e.currentTarget, '正在處理…', run) }, '用這些設定重新處理')),
      h('p.hint', null, '第一次使用會下載音訊處理元件（約 31MB）。2 小時的錄音在電腦上約需幾分鐘；手機較慢，處理時請保持畫面開著。處理好後也可以按「直接拿去做逐字稿」。在「我的聚會」裏上傳錄音時，會自動做同樣的處理。')),
    res,
    h('h2.sec', null, '其他也不用上傳的工具'),
    localToolList());
}

export function localToolList() {
  const A = (href, t) => h('a', { href, target: '_blank', rel: 'noopener' }, t);
  const card = (title, items) => h('div.fcard.tool', null, h('h3', null, title), h('ul.tl', null, items.map(i => h('li', null, ...i))));
  return h('div.flow', null,
    card('iPhone／iPad', [
      [h('b', null, '內建「語音備忘錄」'), '：打開錄音 →「⋯」→「編輯錄音」→ 左上角魔術棒「增強錄音」，一鍵降低背景噪音和回音。'],
      [h('b', null, '以後錄音就省空間'), '：設定 →「語音備忘錄」→「音訊品質」選「已壓縮」。'],
      [A('https://apps.apple.com/us/app/id6757186839', 'Denoiser'), '、', A('https://apps.apple.com/app/id6748527663', 'PureVoice'), '：在手機上用 AI 降噪，可離線。'],
    ]),
    card('Android', [
      [A('https://play.google.com/store/search?q=Lexis%20Audio%20Editor&c=apps', 'Lexis Audio Editor'), '：可降噪、剪輯，存成 MP3／M4A，在手機上處理。'],
      [h('b', null, '手機內建錄音機'), '：部分品牌錄音時可選「訪談／語音」等模式，收音較乾淨。'],
      ['也可以直接用上面的「降噪與壓縮」（Chrome 開啟本網站）。'],
    ]),
    card('Windows／Mac 電腦', [
      [A('https://www.audacityteam.org/download/', 'Audacity'), '（免費）：效果 → 雜訊移除與修復 → 降噪；匯出成 MP3 或 OGG 就是壓縮。'],
      [A('https://www.ocenaudio.com/', 'ocenaudio'), '（免費）：介面簡單，有降噪與轉檔。'],
      [A('https://www.videolan.org/vlc/', 'VLC'), '（免費）：媒體 →「轉換／儲存」，可把大檔轉成小的 MP3。'],
    ]));
}
