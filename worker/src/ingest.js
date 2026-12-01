// 由後端抓取使用者貼上的公開網址：YouTube 字幕、PDF、文字檔或網頁。
// 只走 urlguard 允許的公開 http／https，不把內網或中繼資料位址交出去。
import { err, json } from './http.js';
import { decrypt, getSetting } from './secrets.js';
import { assertPublicUrl, isBlockedHost, safeFetch } from './urlguard.js';

const PDF_MAX = 8 * 1024 * 1024;
const TEXT_MAX = 1536 * 1024;
const TEXT_OUT = 200000;

const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };

export function youtubeId(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { return ''; }
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  if (host === 'youtu.be') return cleanId(u.pathname.split('/').filter(Boolean)[0]);
  if (host !== 'youtube.com' && host !== 'm.youtube.com' && host !== 'music.youtube.com' && host !== 'youtube-nocookie.com') return '';
  if (u.pathname === '/watch' || u.pathname === '/watch/') return cleanId(u.searchParams.get('v'));
  const m = u.pathname.match(/^\/(?:live|shorts|embed|v)\/([A-Za-z0-9_-]{11})/);
  return m ? m[1] : '';
}
function cleanId(v) {
  const s = String(v || '').trim();
  return /^[A-Za-z0-9_-]{11}$/.test(s) ? s : '';
}

export function captionScore(track) {
  const lang = String(track?.languageCode || '').toLowerCase().replace(/_/g, '-');
  const asr = track?.kind === 'asr' ? 8 : 0;
  let base = 10;
  if (lang === 'zh-hant' || lang === 'zh-tw' || lang === 'zh-hk' || lang === 'yue-hant' || lang.startsWith('zh-hant')) base = 100;
  else if (lang === 'zh-hans' || lang === 'zh-cn' || lang === 'zh-sg' || lang.startsWith('zh-hans')) base = 70;
  else if (lang === 'zh' || lang.startsWith('zh')) base = 55;
  return base - asr;
}
export function pickCaption(tracks) {
  const list = (tracks || []).filter(t => t && t.baseUrl);
  if (!list.length) return null;
  return [...list].sort((a, b) => captionScore(b) - captionScore(a))[0];
}

function decodeBasic(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/&#(\d+);/g, (_, n) => { const c = Number(n); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ''; })
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => { const c = parseInt(n, 16); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ''; })
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ');
}

export function captionsToText(body) {
  const t = String(body || '').replace(/^\uFEFF/, '').trim();
  if (!t) return '';
  if (t.startsWith('{')) {
    let d;
    try { d = JSON.parse(t); } catch { return ''; }
    const parts = [];
    for (const ev of d.events || []) {
      const s = (ev.segs || []).map(x => x.utf8 || '').join('');
      if (s && s !== '\n') parts.push(s);
    }
    return parts.join('').replace(/[ \t]*\n[ \t]*/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, TEXT_OUT);
  }
  const parts = [];
  const re = /<text\b[^>]*>([\s\S]*?)<\/text>/gi;
  let m;
  while ((m = re.exec(t))) parts.push(decodeBasic(m[1]).replace(/\s+/g, ' ').trim());
  return parts.filter(Boolean).join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, TEXT_OUT);
}

export function htmlTitle(html) {
  const m = String(html || '').match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? decodeBasic(m[1]).replace(/\s+/g, ' ').trim().slice(0, 180) : '';
}
export function htmlToText(html) {
  let s = String(html || '');
  const main = s.match(/<article\b[^>]*>[\s\S]*?<\/article>/i) || s.match(/<main\b[^>]*>[\s\S]*?<\/main>/i);
  if (main) s = main[0];
  s = s.replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/h[1-6]|\/li|\/tr)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  s = decodeBasic(s).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/[ \t]{2,}/g, ' ').trim();
  return s.slice(0, TEXT_OUT);
}

function bytesToText(bytes) {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes).replace(/\0/g, '').slice(0, TEXT_OUT);
}
function isPdf(bytes, type, url) {
  const path = (() => { try { return new URL(url).pathname.toLowerCase(); } catch { return ''; } })();
  if (type.includes('application/pdf') || path.endsWith('.pdf')) return true;
  return bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
}
function fileTitle(url, typeName) {
  try {
    const u = new URL(url);
    const base = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '');
    if (base && base !== '/' && !/^index\./i.test(base)) return base.slice(0, 180);
  } catch { /* 使用類型名稱 */ }
  return typeName;
}
function b64(bytes) {
  let s = '';
  const chunk = 0x2000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + chunk, bytes.length)));
  return btoa(s);
}

function assertCaptionUrl(raw) {
  const u = assertPublicUrl(raw);
  const h = u.hostname.toLowerCase();
  if (h === 'youtube.com' || h === 'www.youtube.com' || h === 'm.youtube.com' || h.endsWith('.googlevideo.com')) return u;
  fail('字幕位址不在允許的範圍', 502);
}

async function geminiKey(env) {
  const v = await getSetting(env, 'key:gemini');
  if (!v) return '';
  try { return await decrypt(env, v); } catch { return ''; }
}
async function analyzeModel(env) {
  try {
    const raw = await getSetting(env, 'config');
    const c = raw ? JSON.parse(raw) : {};
    return (c.models && c.models.analyze) || 'gemini-4-neon';
  } catch { return 'gemini-4-neon'; }
}
function geminiFail(message) {
  const m = String(message || '');
  if (/age|private|sign in|login|unavailable|permission|not found|forbidden|unplayable/i.test(m)) {
    return '這部影片可能是私人影片、已下架，或設有年齡限制，無法產生逐字稿。';
  }
  return '無法從這部 YouTube 影片取得逐字稿。' + (m ? '（' + m.slice(0, 120) + '）' : '');
}
async function geminiTranscript(env, watchUrl, fetchImpl) {
  const key = await geminiKey(env);
  if (!key) fail('這部影片沒有公開字幕，且管理後台尚未設定 Gemini，無法產生逐字稿。', 422);
  const model = await analyzeModel(env);
  let res;
  try {
    res = await fetchImpl('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [
          { file_data: { file_uri: watchUrl } },
          { text: '請把這部影片的口語內容整理成繁體中文逐字稿。保留講者原意與段落，不要摘要，不要加標題說明。中文用繁體，並使用「藉着」。只輸出逐字稿本文。' },
        ] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 65536 },
      }),
      signal: AbortSignal.timeout(90000),
    });
  } catch { fail('Gemini 產生逐字稿逾時或連不上，請稍後再試。', 504); }
  const d = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = d.error && d.error.message || ('HTTP ' + res.status);
    fail(geminiFail(msg), 422);
  }
  const c = d.candidates && d.candidates[0];
  const text = ((c && c.content && c.content.parts) || []).filter(p => p.text && !p.thought).map(p => p.text).join('').trim();
  if (!text) fail(geminiFail((c && c.finishReason) || (d.promptFeedback && JSON.stringify(d.promptFeedback)) || '沒有內容'), 422);
  try {
    const usage = d.usageMetadata || {};
    await env.DB.prepare('INSERT INTO usage (ref, user_id, month, ts, provider, model, kind, in_tokens, out_tokens, extra, cost) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(null, null, new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 7), Date.now(), 'gemini', model, 'youtube', usage.promptTokenCount || 0, usage.candidatesTokenCount || 0, 0, 0).run();
  } catch { /* 用量沒記到不影響逐字稿 */ }
  return text.slice(0, TEXT_OUT);
}

async function fromYoutube(env, raw, fetchImpl) {
  const id = youtubeId(raw);
  if (!id) fail('這不是支援的 YouTube 連結。請貼上 watch、youtu.be、live 或 shorts 網址。');
  if (isBlockedHost('www.youtube.com')) fail('不允許連到這個位址', 400);
  const watch = 'https://www.youtube.com/watch?v=' + id;
  const player = await safeFetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
    fetchImpl, method: 'POST', maxBytes: TEXT_MAX, timeoutMs: 20000,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      context: { client: { clientName: 'WEB', clientVersion: '2.20241126.01.00', hl: 'zh-TW' } },
      videoId: id,
    }),
  });
  let data;
  try { data = JSON.parse(bytesToText(player.bytes)); } catch { fail('無法讀取這部影片的資料。', 502); }
  const title = String(data.videoDetails && data.videoDetails.title || 'YouTube 影片').replace(/[\r\n\0]/g, ' ').trim().slice(0, 180);
  const status = data.playabilityStatus && data.playabilityStatus.status;
  const tracks = data.captions && data.captions.playerCaptionsTracklistRenderer && data.captions.playerCaptionsTracklistRenderer.captionTracks;
  const track = pickCaption(tracks);
  if (track) {
    const base = assertCaptionUrl(track.baseUrl);
    if (!base.searchParams.get('fmt')) base.searchParams.set('fmt', 'json3');
    const cap = await safeFetch(base.toString(), { fetchImpl, maxBytes: TEXT_MAX, timeoutMs: 20000, accept: 'application/json,text/xml,*/*' });
    const text = captionsToText(bytesToText(cap.bytes));
    if (text) {
      return { kind: 'youtube', title, text, lang: track.languageCode || '', videoId: id, sourceUrl: watch, via: 'captions' };
    }
  }
  if (status && status !== 'OK' && status !== 'LIVE_STREAM') {
    fail('這部影片可能是私人影片、已下架，或設有年齡限制，無法取得字幕或產生逐字稿。', 422);
  }
  const text = await geminiTranscript(env, watch, fetchImpl);
  return { kind: 'youtube', title, text, lang: 'zh-Hant', videoId: id, sourceUrl: watch, via: 'gemini' };
}

export async function ingestUrl(env, raw, fetchImpl = fetch) {
  const id = youtubeId(raw);
  if (id) return fromYoutube(env, raw, fetchImpl);
  const got = await safeFetch(raw, { fetchImpl, maxBytes: PDF_MAX, timeoutMs: 20000 });
  const type = got.type;
  if (isPdf(got.bytes, type, got.finalUrl)) {
    if (got.bytes.byteLength > PDF_MAX) fail('PDF 超過 8MB，請改下載後再上傳。', 413);
    const filename = fileTitle(got.finalUrl, '文件.pdf');
    const name = /\.pdf$/i.test(filename) ? filename : filename + '.pdf';
    return { kind: 'pdf', title: name.replace(/\.pdf$/i, ''), filename: name, size: got.bytes.byteLength, bytes: b64(got.bytes), sourceUrl: got.finalUrl };
  }
  if (got.bytes.byteLength > TEXT_MAX) fail('網頁或文字檔超過大小上限', 413);
  const textRaw = bytesToText(got.bytes);
  const path = (() => { try { return new URL(got.finalUrl).pathname.toLowerCase(); } catch { return ''; } })();
  const asText = type.startsWith('text/plain') || type.includes('markdown') || path.endsWith('.txt') || path.endsWith('.md') || path.endsWith('.markdown');
  if (asText && !type.includes('html')) {
    const text = textRaw.trim().slice(0, TEXT_OUT);
    if (!text) fail('這個網址沒有可讀的文字');
    return { kind: 'text', title: fileTitle(got.finalUrl, '文字'), text, sourceUrl: got.finalUrl };
  }
  if (type.includes('html') || /<html|<body|<p[\s>]/i.test(textRaw.slice(0, 2000))) {
    const text = htmlToText(textRaw);
    if (!text) fail('這個網頁沒有可擷取的主要文字');
    return { kind: 'html', title: htmlTitle(textRaw) || fileTitle(got.finalUrl, '網頁'), text, sourceUrl: got.finalUrl };
  }
  fail('這個網址不是 YouTube、PDF、文字檔或網頁，無法載入。');
}

export async function handleIngest(req, env) {
  if (new URL(req.url).pathname !== '/ingest/url' || req.method !== 'POST') return null;
  let body = {};
  try { body = await req.json(); } catch { body = {}; }
  const url = String(body.url || '').trim();
  if (!url) return err('請貼上網址');
  try { return json(await ingestUrl(env, url)); }
  catch (e) { return err(e.message || '無法載入這個網址', e.status || 400); }
}
