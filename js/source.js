// 從網址載入 YouTube、PDF、文字檔或網頁，並在多篇信息時拆成多場聚會。
import { h, toast, modal, fileToBase64, todayLocal, withBusy } from './ui.js';
import { projects } from './store.js';
import { api, currentUser } from './auth.js';
import { generate, generateJSON, uploadFile, currentTextProvider } from './gemini.js';
import { settings } from './store.js';
import { P } from './prompts.js';
import { outlineToMarkup } from './doc.js';
import { normalizeChinese, loadOpenCC } from './text.js';
import { extractPdfText, renderThinPages } from './pdftext.js';
import { needsAiSplit, splitByStarts, splitMessages } from './split.js';
import { applyShareMode } from './collab.js';

export function urlField({ placeholder, onSubmit, hint } = {}) {
  const input = h('input.inp', { type: 'url', placeholder: placeholder || 'https://…', inputmode: 'url', autocomplete: 'off' });
  const btn = h('button.btn', { type: 'button', onclick: () => go() }, '從網址載入');
  // 按下去立刻變成「正在載入網址…」並鎖住（也不能再改網址），載入完或失敗都會還原
  const go = () => {
    const u = input.value.trim();
    if (!u) { toast('請先貼上網址', 'err'); input.focus(); return; }
    return withBusy(btn, '正在載入網址…', async () => {
      input.readOnly = true;
      try { await onSubmit(u); } finally { input.readOnly = false; }
    }, { err: '載入網址失敗：' });
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  return h('div.urlbox', null,
    h('label.fld', null, h('span', null, '網頁連結'), input),
    h('div.row.wrap', null, btn),
    h('small.hint', null, hint || '可貼 YouTube（watch、youtu.be、live、shorts）、PDF、文字檔或網頁網址。由後端抓取公開網址，不接受內網或本機位址。'));
}

export function looksLikeOutline(text) {
  return /(?:^|\n)\s*(?:總題[:：]|讀經[:：]|Scripture Reading:|GENERAL SUBJECT:|第[0-9０-９一二三四五六七八九十]+篇|##\s)/.test(text || '');
}
export function piecesFromOutline(data) {
  const messages = (data && data.messages) || [];
  if (messages.length < 2) return null;
  return messages.map((m, i) => {
    const text = outlineToMarkup({ lang: data.lang, messages: [m] });
    const title = [m.msgno, m.msgtitle].filter(Boolean).join('　') || m.subject || m.doctitle || ('第 ' + (i + 1) + ' 篇');
    return { title: String(title).slice(0, 80), text, chars: text.length, page: 0, line: 0 };
  });
}

async function requireUser() {
  const u = currentUser();
  if (!u) {
    if (await modal('需要先登入', '從網址載入要先用 Google 或 LINE 登入，並等管理者核准。', [['取消', false], ['前往登入', true, 'primary']])) location.hash = '#/settings';
    return false;
  }
  if (u.status !== 'approved') {
    await modal(u.status === 'disabled' ? '帳號已停用' : '等待核准', u.status === 'disabled' ? '你的帳號已被停用，請聯絡管理者。' : '已收到你的申請，管理者核准後才能從網址載入。');
    return false;
  }
  return true;
}

export function b64ToFile(b64, name, mime) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], name || 'download.pdf', { type: mime || 'application/pdf' });
}

export async function ocrImage(blob) {
  await loadOpenCC();   // 這裏面會做簡繁轉換
  const data = await fileToBase64(blob);
  const { text } = await generate([
    { inline: { mime: 'image/jpeg', data } },
    { text: '請把這一頁逐字轉寫成繁體中文，保留段落。不要摘要。看不清楚的字用〔?〕。只輸出文字。' },
  ], { model: settings.get().models.ocr, temperature: 0.1 });
  return normalizeChinese(text || '', { wording: false }).trim();
}
async function ocrPdfFile(file, onProgress) {
  await loadOpenCC();   // 這裏面會做簡繁轉換
  onProgress && onProgress(0.7, '正在用 Gemini 辨識掃描的 PDF（可能要 1～3 分鐘）…');
  const part = file.size > 14 * 1048576
    ? { file: await uploadFile(file, { name: file.name }) }
    : { inline: { mime: 'application/pdf', data: await fileToBase64(file) } };
  const { text } = await generate([
    part,
    { text: '請把這份 PDF 逐頁轉寫成繁體中文純文字。頁與頁之間空一行。不要摘要。看不清楚的字用〔?〕。若有多篇信息，保留「第一篇」「第二篇」或 Message 1 這類標題。只輸出文字。' },
  ], { model: settings.get().models.ocr, temperature: 0.1, thinking: 'medium' });
  return normalizeChinese(text || '', { wording: false }).trim();
}
export async function ocrOutlineFile(file) {
  const part = file.size > 14 * 1048576
    ? { file: await uploadFile(file, { name: file.name }) }
    : { inline: { mime: file.type || 'application/pdf', data: await fileToBase64(file) } };
  const { data } = await generateJSON([part, { text: '請辨識這份綱要。' }], { system: P.ocr, model: settings.get().models.ocr, thinking: 'medium' });
  return data;
}

export async function textFromPdf(file, { prefer, onProgress, ocrFn }) {
  await loadOpenCC();   // 這裏面會做簡繁轉換
  let extracted = null;
  try { extracted = await extractPdfText(file, (v, t) => onProgress && onProgress(0.35 + v * 0.25, t)); }
  catch { extracted = null; }
  if (extracted && !extracted.thin) return { text: normalizeChinese(extracted.text, { wording: false }), pages: extracted.pages };
  if (ocrFn) return { text: '', ocr: await ocrFn(file, onProgress) };   // 0.45.0：由呼叫端指定掃描檔的辨識方式（雙引擎比對）
  if (prefer === 'outline') {
    onProgress && onProgress(0.7, '正在用 Gemini 辨識綱要（可能要 1～3 分鐘）…');
    const data = await ocrOutlineFile(file);
    if (data.lang !== 'en') {
      const md = normalizeChinese(outlineToMarkup(data), { wording: false });
      return { text: md, outline: data };
    }
    return { text: outlineToMarkup(data), outline: data };
  }
  if (extracted && extracted.pages.some(p => p.text.length >= 24)) {
    onProgress && onProgress(0.65, '部分頁是掃描圖片，正在準備逐頁辨識…');
    let images = [];
    try { images = await renderThinPages(file, extracted.pages, (v, t) => onProgress && onProgress(0.65 + v * 0.2, t)); }
    catch { images = []; }
    if (images.length) {
      const byPage = new Map(extracted.pages.map(p => [p.page, p.text]));
      for (const [k, img] of images.entries()) {
        onProgress && onProgress(0.85 + 0.1 * k / images.length, `正在用 Gemini 辨識掃描頁：第 ${k + 1}/${images.length} 頁`);
        const text = await ocrImage(img.blob);
        if (text) byPage.set(img.page, text);
      }
      const text = extracted.pages.map(p => byPage.get(p.page) || '').join('\n\f\n').trim();
      return { text, pages: extracted.pages };
    }
  }
  return { text: await ocrPdfFile(file, onProgress), pages: extracted && extracted.pages };
}

async function maybeAiSplit(text, onProgress) {
  if (!needsAiSplit(text)) return null;
  onProgress && onProgress(0.9, `正在交給 ${currentTextProvider()} 判斷這份文字有幾篇信息…`);
  try {
    const { data } = await generateJSON([{ text: text.slice(0, 30000) }], {
      model: settings.get().models.light,
      system: '你是編輯。下面這份文字若包含兩篇以上獨立的聚會信息，請找出每一篇的標題，以及該篇第一行的原文（必須與原文某一行完全一致）。若只有一篇，messages 給空陣列。只輸出 JSON：{"messages":[{"title":"","start":"該行原文"}]}',
    });
    return splitByStarts(text, data.messages || data.parts || []);
  } catch { return null; }
}

async function confirmSplit(pieces) {
  const list = h('div.qlist', null, pieces.map((p, i) => h('div.qcard', null,
    h('b', null, p.title || ('第 ' + (i + 1) + ' 篇')),
    h('div.muted', null, [p.page ? '約第 ' + p.page + ' 頁起' : '', (p.chars || (p.text || '').length) + ' 字'].filter(Boolean).join(' · ')),
    h('p.hint', null, String(p.text || '').replace(/\s+/g, ' ').slice(0, 90)))));
  return modal('這份檔案有多篇信息', h('div', null,
    h('p', null, `偵測到 ${pieces.length} 篇。可以一鍵建立成多場「我的聚會」，並沿用目前的公開或私密設定。`),
    list), [['取消', null], ['全部留在同一篇', 'one'], ['一鍵建立多個聚會', 'many', 'primary']]);
}

function fillTranscript(p, text, meta) {
  p.audio = {
    name: (meta.title || p.name || '逐字稿') + (meta.youtube ? '（YouTube）' : '（文字）'),
    size: 0, duration: 0, mode: 'text', sourceUrl: meta.sourceUrl || '',
    chunks: [{ i: 0, start: 0, dur: 0 }],
  };
  const t = String(text || '').trim();
  p.stages = { raw: [t], clean: [t], correct: [t], para: [t] };
}
export function shareOf(p) {
  if (!p) return { mode: 'private', alsoCollab: false };
  if (p.webPublished || p.webIntent) return { mode: 'web', alsoCollab: !!p.collab };
  if (p.collab) return { mode: 'collab', alsoCollab: true };
  return { mode: 'private', alsoCollab: false };
}

export async function createProjectsFromPieces(pieces, { current, target, share, name, date, type, meta, onProgress, prepare }) {
  const made = [];
  const empty = current && target === 'outline' ? !(current.outline && current.outline.text.trim()) : current && target === 'transcript' ? !current.audio : false;
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i];
    onProgress && onProgress(0.9 + 0.1 * i / pieces.length, `正在建立第 ${i + 1}/${pieces.length} 場聚會：${String(piece.title || '').slice(0, 20)}`);
    const useCurrent = i === 0 && empty;
    const p = useCurrent ? current : await projects.create({
      name: piece.title || ((name || '未命名聚會') + '（' + (i + 1) + '）'),
      date: (current && current.date) || date || todayLocal(),
      type: (current && current.type) || type || 'message',
    });
    if (!useCurrent) p.name = piece.title || p.name;
    else if (!p.name || p.name === '未命名聚會') p.name = piece.title || p.name;
    if (target === 'transcript') fillTranscript(p, piece.text, meta || {});
    else {
      p.outline = p.outline || { text: '', lang: 'zh', withVerses: false };
      p.outline.text = piece.text;
      p.outline.lang = 'zh';
    }
    if (!useCurrent && typeof prepare === 'function') prepare(p);
    await projects.save(p);
    const chosen = share || shareOf(current);
    await applyShareMode(p, chosen);
    if (chosen.mode === 'web') await publishText(p, piece.text, target);
    made.push(p);
  }
  return made;
}

/** 載入網址。回傳 { cancelled, many, count, opened, target }。 */
export async function importUrlInto({ url, prefer = 'auto', current = null, share = null, name = '', date = '', type = 'message', onProgress, onDistributeOutline, prepare } = {}) {
  await loadOpenCC();   // 這裏面會做簡繁轉換
  if (!url) { toast('請貼上網址', 'err'); return { cancelled: true }; }
  if (!await requireUser()) return { cancelled: true };
  onProgress && onProgress(0.1, '正在由後端抓取網址（YouTube 字幕、PDF 或網頁，通常幾秒到半分鐘）…');
  const got = await api('/ingest/url', { method: 'POST', body: { url } });
  let text = '';
  let outline = null;
  let target = prefer === 'transcript' ? 'transcript' : prefer === 'outline' ? 'outline' : 'auto';
  const meta = { title: got.title || '', sourceUrl: got.sourceUrl || url, youtube: got.kind === 'youtube' };
  onProgress && onProgress(0.3, got.kind === 'youtube' ? '已取得 YouTube 逐字稿，正在整理文字…' : got.kind === 'pdf' ? '已下載 PDF，正在讀取文字…' : '已取得網頁內容，正在整理文字…');
  if (got.kind === 'youtube') {
    text = normalizeChinese(got.text || '');
    target = 'transcript';
    if (!text) throw new Error('這部影片沒有取得逐字稿');
  } else if (got.kind === 'pdf') {
    const file = b64ToFile(got.bytes, got.filename || '文件.pdf', 'application/pdf');
    const loaded = await textFromPdf(file, { prefer: prefer === 'outline' ? 'outline' : 'text', onProgress });
    text = loaded.text || '';
    outline = loaded.outline || null;
  } else {
    text = normalizeChinese(got.text || '', { wording: false });
  }
  if (!text.trim()) throw new Error('沒有取得可載入的文字');
  if (target === 'auto') target = looksLikeOutline(text) ? 'outline' : 'transcript';
  // 0.34.1：交通會議沒有綱要這一步，載入的內容一律放進逐字稿（以前可能被當成綱要，放進去就找不到）
  if (type === 'meeting' || (current && current.type === 'meeting')) target = 'transcript';
  let pieces = (outline && piecesFromOutline(outline)) || splitMessages(text) || await maybeAiSplit(text, onProgress);
  if (!pieces || pieces.length < 2) pieces = [{ title: got.title || name || '', text, chars: text.length, page: 0, line: 0 }];
  if (pieces.length > 1) {
    if (target === 'outline' && typeof onDistributeOutline === 'function') {
      const distributed = await onDistributeOutline(pieces);
      if (distributed === 'cancel') return { cancelled: true };
      if (distributed === 'done') return { distributed: true, many: true, opened: current, target };
      text = pieces.map(p => p.text).join('\n\n');
    } else {
      const choice = await confirmSplit(pieces);
      if (!choice) return { cancelled: true };
      if (choice === 'many') {
        const made = await createProjectsFromPieces(pieces, { current, target, share, name, date, type, meta, onProgress, prepare });
        toast('已建立 ' + made.length + ' 場聚會');
        return { many: true, count: made.length, opened: made[0], target };
      }
      text = pieces.map(p => p.text).join('\n\n');
    }
  }
  const host = current || await projects.create({ name: pieces[0].title || name || got.title || '未命名聚會', date: date || todayLocal(), type });
  if (!current && typeof prepare === 'function') prepare(host);
  if (target === 'transcript') {
    if (host.audio && Object.keys(host.stages || {}).length && host.audio.mode !== 'text') {
      if (!await modal('換掉目前的逐字稿？', '從網址載入會取代這場聚會目前的逐字稿。', [['取消', false], ['取代', true, 'primary']])) return { cancelled: true };
    }
    fillTranscript(host, text, meta);
  } else {
    const choice = host.outline && host.outline.text.trim()
      ? await modal('取代現有綱要？', '已經有綱要文字。要用這次載入的內容取代嗎？', [['取消', null], ['接在後面', 'append'], ['取代', 'replace', 'primary']])
      : 'replace';
    if (!choice) return { cancelled: true };
    host.outline = host.outline || { text: '', lang: 'zh', withVerses: false };
    host.outline.text = choice === 'append' ? host.outline.text.trim() + '\n\n' + text : text;
  }
  if (!host.name || host.name === '未命名聚會') host.name = got.title || name || host.name;
  onProgress && onProgress(0.95, '正在儲存，並套用分享方式…');
  await projects.save(host);
  const chosen = share || shareOf(host);
  await applyShareMode(host, chosen);
  if (chosen.mode === 'web') await publishText(host, target === 'transcript' ? text : (host.outline && host.outline.text), target);
  return { many: false, opened: host, target };
}

async function publishText(p, text, target) {
  if (!p.serverId) return;
  const blocks = String(text || '').split(/\n{2,}/).map(t => t.trim()).filter(Boolean).slice(0, 400)
    .map(t => ({ k: 'text', runs: [{ t }] }));
  if (!blocks.length) return;
  await api('/meetings/' + encodeURIComponent(p.serverId) + '/page', {
    method: 'PUT',
    body: {
      title: p.name, date: p.date || '', showPhotos: false, blocks,
      kind: p.type === 'meeting' ? 'minutes' : 'transcript',
    },
  });
  p.webPublished = true;
  p.webIntent = true;
  await projects.save(p);
}
