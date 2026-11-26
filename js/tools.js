// 本機工具：降噪＋壓縮（檔案只在這台裝置處理，不上傳）
import { h, toast, progress, busyStart, busyEnd, fmtBytes, modal } from './ui.js';
import { ffmpeg, audioDuration } from './audio.js';
import { projects } from './store.js';
import { fmtTime } from './text.js';

const DENOISE = {
  off: { name: '不降噪', f: [] },
  light: { name: '輕（一般冷氣、風扇聲）', f: ['afftdn=nr=12:nf=-40'] },
  mid: { name: '中（AI 語音降噪，建議）', f: ['arnndn=m=/models/sh.rnnn:mix=0.85'] },
  strong: { name: '強（吵雜環境、遠距收音）', f: ['arnndn=m=/models/sh.rnnn', 'afftdn=nr=12:nf=-35'] },
};
const VOICE = ['highpass=f=70', 'lowpass=f=7600', 'dynaudnorm=f=200:g=11:p=0.9'];
const OUT = {
  m4a: { name: 'M4A（手機、電腦都能播，建議）', ext: 'm4a', mime: 'audio/mp4', args: ['-c:a', 'aac', '-b:a', '48k', '-ac', '1', '-ar', '22050'] },
  mp3: { name: 'MP3（最通用）', ext: 'mp3', mime: 'audio/mpeg', args: ['-c:a', 'libmp3lame', '-b:a', '48k', '-ac', '1', '-ar', '22050'] },
  ogg: { name: 'Opus（最小，2 小時約 20MB）', ext: 'ogg', mime: 'audio/ogg', args: ['-c:a', 'libopus', '-b:a', '20k', '-application', 'voip', '-ac', '1', '-ar', '16000'] },
};

let modelReady = false;
async function prepare(ff) {
  if (modelReady) return;
  const buf = new Uint8Array(await (await fetch('vendor/rnnoise/sh.rnnn')).arrayBuffer());
  try { await ff.createDir('/models'); } catch {}
  await ff.writeFile('/models/sh.rnnn', buf);
  modelReady = true;
}

/** 處理音檔；seconds 有值時只處理開頭那幾秒（試聽） */
export async function processAudio(file, { denoise = 'mid', voice = true, out = 'm4a', seconds = 0, onProgress = () => {} } = {}) {
  const ff = await ffmpeg(t => onProgress(0, t));
  await prepare(ff);
  const total = seconds || (await audioDuration(file)) || 1;
  const onP = ({ time }) => { if (time > 0) onProgress(Math.min(0.99, time / 1e6 / total), `處理中… ${fmtTime(time / 1e6)} / ${fmtTime(total)}`); };
  ff.on('progress', onP);
  const o = OUT[out];
  const name = `/tool_out.${o.ext}`;
  try { await ff.createDir('/tin'); } catch {}
  await ff.mount('WORKERFS', { files: [file] }, '/tin');
  try {
    const filters = [...DENOISE[denoise].f, ...(voice ? VOICE : [])];
    const args = ['-i', `/tin/${file.name}`, '-vn'];
    if (seconds) args.push('-t', String(seconds));
    if (filters.length) args.push('-af', filters.join(','));
    args.push(...o.args, '-y', name);
    const code = await ff.exec(args);
    if (code !== 0) throw new Error('處理失敗（代碼 ' + code + '），檔案格式可能不支援。');
    const data = await ff.readFile(name);
    await ff.deleteFile(name);
    const base = file.name.replace(/\.[^.]+$/, '');
    return new File([data.buffer], `${base}${seconds ? '－試聽' : '－已處理'}.${o.ext}`, { type: o.mime });
  } finally {
    ff.off('progress', onP);
    try { await ff.unmount('/tin'); } catch {}
  }
}

/* ---------- 畫面 ---------- */
export function viewTools(main) {
  let file = null, result = null;
  const pick = h('input', { type: 'file', accept: 'audio/*,video/*,.m4a,.mp3,.wav,.aac,.ogg,.opus,.flac,.wma,.amr', hidden: true, onchange: () => setFile(pick.files[0]) });
  const info = h('div.ainfo');
  const den = h('select.inp', null, Object.entries(DENOISE).map(([k, v]) => h('option', { value: k, selected: k === 'mid' }, v.name)));
  const voice = h('input', { type: 'checkbox', checked: true });
  const out = h('select.inp', null, Object.entries(OUT).map(([k, v]) => h('option', { value: k }, v.name)));
  const prog = h('div'); const res = h('div');
  const opts = () => ({ denoise: den.value, voice: voice.checked, out: out.value });

  async function setFile(f) {
    if (!f) return; file = f; result = null; res.replaceChildren();
    const d = await audioDuration(f);
    info.replaceChildren(h('b', null, f.name), `　${fmtBytes(f.size)}${d ? '・' + fmtTime(d) : ''}`);
  }
  async function run(seconds) {
    if (!file) return toast('請先選擇音檔', 'err');
    const pr = progress(prog); await busyStart();
    try {
      const o = opts();
      if (seconds) {
        const [before, after] = [await processAudio(file, { denoise: 'off', voice: false, out: o.out, seconds }), await processAudio(file, { ...o, seconds, onProgress: (v, t) => pr.set(v, t) })];
        pr.done('試聽檔完成，比較看看');
        res.replaceChildren(h('div.card', null, h('b', null, `前 ${seconds} 秒試聽`),
          h('div.ab', null, h('div', null, h('span.muted', null, '處理前'), h('audio.player', { controls: true, src: URL.createObjectURL(before) })),
            h('div', null, h('span.muted', null, '處理後'), h('audio.player', { controls: true, src: URL.createObjectURL(after) })))));
      } else {
        result = await processAudio(file, { ...o, onProgress: (v, t) => pr.set(v, t) });
        pr.done(`完成：${fmtBytes(file.size)} → ${fmtBytes(result.size)}`);
        showResult();
      }
    } catch (e) { console.error(e); pr.fail(e.message + '（手機記憶體不足時，請改用電腦，或先剪短）'); }
    finally { busyEnd(); }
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
    window.__pendingAudio = result;
    location.hash = `#/p/${id}/audio`;
  }

  main.replaceChildren(
    h('h1.pagetitle', null, '降噪與壓縮'),
    h('p.lead', null, '檔案只在這台手機／平板／電腦上處理，不會上傳到任何地方。適合在做逐字稿之前，先把錄音變乾淨、變小。'),
    h('div.card', null,
      h('div.drop', { onclick: () => pick.click() }, h('b', null, '選擇錄音或影片檔'), h('span', null, 'mp3、m4a、wav、mp4…'), pick),
      info,
      h('label.fld', null, h('span', null, '降噪'), den),
      h('label.tog', null, voice, ' 人聲加強（去低頻嗡嗡聲、高頻嘶聲，音量自動拉平）'),
      h('label.fld', null, h('span', null, '輸出格式'), out),
      h('div.row.wrap', null,
        h('button.btn', { type: 'button', onclick: () => run(60) }, '先試聽前 60 秒'),
        h('button.btn.primary', { type: 'button', onclick: () => run(0) }, '處理整個檔案')),
      prog,
      h('p.hint', null, '第一次使用會下載音訊處理元件（約 31MB）。2 小時的錄音在電腦上約需幾分鐘；手機較慢，處理時請保持畫面開著。')),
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
