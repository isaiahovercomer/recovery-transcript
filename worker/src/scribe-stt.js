// 1.31.0：ElevenLabs Scribe v3 語音辨識（長錄音的主力引擎，每小時約 0.2 美元）。
// multipart POST https://api.elevenlabs.io/v1/speech-to-text，標頭 xi-api-key；金鑰只放在 Worker secret（ELEVENLABS_API_KEY），不進 D1、不出現在回應或記錄。
// 交通會議要分辨發言者：diarize=true，回來的 words[] 依 speaker_id 連續合併成「@spk_1：…」一行一位（和 Gemini 交通會議的格式一樣）。
// 聚會信息輸出純文字，依停頓或句號適度換行。輸出是簡體：先用 s2t 轉繁體（和 cf-whisper.js 一樣），再交給文字鏈（Claude → OpenAI → …）校正。
import { s2t } from '../../js/text.js';
import { s2tChanged } from './cf-whisper.js';   // 也會載入 opencc-global.js

export const SCRIBE_URL = 'https://api.elevenlabs.io/v1/speech-to-text';
export const SCRIBE_MODEL = 'scribe_v3';
// 帶 keyterms 會多收 20%，而且超過 100 個詞每次請求至少算 20 秒：預設最多帶 100 個
export const KEYTERMS_MAX = 100;
export const KEYTERM_LEN = 50;
export const SCRIBE_TIMEOUT_MS = 5 * 60 * 1000;         // 一小段（5 分鐘）最多等 5 分鐘
export const SCRIBE_WHOLE_TIMEOUT_MS = 13 * 60 * 1000;  // 整檔（切不了的格式）：Durable Object 的 alarm 最長 15 分鐘，留一點收尾時間

// 主恢復常用詞彙：沒有個人詞彙時也帶著，Scribe 比較不會把專有名詞聽錯
export const RECOVERY_TERMS = [
  '召會', '職事', '生命讀經', '恢復本', '神聖', '經綸', '神聖的經綸', '三一神', '基督的身體', '新耶路撒冷',
  '地方召會', '召會生活', '晨興聖言', '李常受', '倪柝聲', '經營', '分賜', '調和', '性情', '生機',
  '神人', '高峰真理', '禱讀', '申言', '主恢復', '全時間訓練', '聖徒', '同工', '長老', '職事信息',
  '話語服事', '屬靈', '復活', '變化', '模成', '榮化', '那靈', '賜生命的靈', '人的靈', '神的國',
  '國度', '團體', '基督徒', '主的恢復', '時代職事', '神的經綸', '新約職事', '主日聚會', '擘餅聚會', '小排',
];

/** 不允許的字元（ElevenLabs 規定）：< > { } [ ] \ ；換行也不要 */
const BAD_TERM = /[<>{}[\]\\\r\n]/;
/** keyterms：個人詞彙 → 管理者共用詞彙 → 內建主恢復詞彙；去重、限長、過濾不允許的字元，最多 max 個 */
export function scribeKeyterms(lists, max = KEYTERMS_MAX) {
  const out = [], seen = new Set();
  for (const list of lists || []) {
    const arr = Array.isArray(list) ? list : String(list || '').split(/[\r\n,，、]+/);
    for (const raw of arr) {
      const w = String(raw == null ? '' : raw).trim();
      if (!w || w.length > KEYTERM_LEN || BAD_TERM.test(w) || w.split(/\s+/).length > 5 || seen.has(w)) continue;
      seen.add(w); out.push(w);
      if (out.length >= max) return out;
    }
  }
  return out;
}

const E = (msg, o = {}) => Object.assign(new Error(msg), o);
const now = () => Date.now();

/* ---------- words → 文字 ---------- */
const isWord = w => w && w.type !== 'audio_event' && typeof w.text === 'string';
// 1.31.1：英文語境保留一個空格（前一個字以英數字或英文標點 , . ; : ! ? ' " ) 結尾、下一個字以英數字開頭）；中文之間、中英交界不加
const joinTxt = (a, b) => (/[A-Za-z0-9,.;:!?'")]$/.test(a) && /^[A-Za-z0-9]/.test(b) ? a + ' ' + b : a + b);
/** 一串字接成文字：停頓 1.2 秒以上而且這行已經有一些字、或句號結尾而且這行夠長，就換行 */
export function wordsToText(words) {
  const lines = []; let cur = '', lastEnd = null;
  for (const w of words || []) {
    if (!isWord(w)) continue;
    const t = w.type === 'spacing' ? (/^\s+$/.test(w.text) ? '' : w.text) : w.text;
    const gap = lastEnd != null && Number.isFinite(+w.start) ? +w.start - lastEnd : 0;
    if (cur && ((gap >= 1.2 && cur.length >= 20) || (/[。！？!?]$/.test(cur) && cur.length >= 120))) { lines.push(cur.trim()); cur = ''; }
    if (t) cur = joinTxt(cur, t.trim() || t);
    if (Number.isFinite(+w.end) && w.type !== 'spacing') lastEnd = +w.end;
  }
  if (cur.trim()) lines.push(cur.trim());
  return lines.join('\n');
}
/** 發言者代號：speaker_0 → spk_1…（照第一次出現的順序；names 可共用，整檔分段時各段代號一致） */
export function speakerNamer(names = new Map()) {
  return id => { const k = String(id == null ? '?' : id); if (!names.has(k)) names.set(k, 'spk_' + (names.size + 1)); return names.get(k); };
}
/** 交通會議：words 依 speaker_id 連續合併成發言段 [{ speaker, start, text }] */
export function wordsToSegments(words, name = speakerNamer()) {
  const segs = []; let buf = [];
  const flush = () => { if (!buf.length) return; const text = wordsToText(buf).replace(/\n+/g, ''); if (text) segs.push({ speaker: name(buf[0].speaker_id), start: +buf[0].start || 0, text }); buf = []; };
  for (const w of words || []) {
    if (!isWord(w)) continue;
    if (w.type !== 'spacing' && buf.length && buf[0].speaker_id !== w.speaker_id) flush();
    if (!buf.length && w.type === 'spacing') continue;
    buf.push(w);
  }
  flush();
  return segs;
}
export const segmentsText = segs => segs.map(s => `@${s.speaker}：${s.text}`).join('\n');
/**
 * 從 Scribe 回應整理出這一段的文字（交通會議：一行一位發言者）。
 * language_code=zh 時 Scribe 回的是簡體：和 Cloudflare Whisper 一樣先用 s2t 轉繁體（白名單照舊保護），再交給文字鏈。
 * rawSimplified＝原始輸出有幾個字要轉繁（實驗用；runSegJob 不存）
 */
export function scribeOutput(d, { meeting = false, words = null, name } = {}) {
  const ws = words || (Array.isArray(d && d.words) ? d.words : []);
  if (meeting && ws.some(w => w && w.speaker_id != null)) {
    const raw = wordsToSegments(ws, name);
    if (raw.length) {
      const segments = raw.map(s => ({ ...s, text: s2t(s.text) }));
      return { text: segmentsText(segments), segments, rawSimplified: raw.reduce((n, s, i) => n + s2tChanged(s.text, segments[i].text), 0) };
    }
  }
  const raw = ws.length ? wordsToText(ws) : String((d && d.text) || '').trim();
  const text = s2t(raw);
  return { text, rawSimplified: s2tChanged(raw, text) };
}
/** 整檔辨識：words 依各段的 start／dur 分到各段（字的開始時間落在哪一段就算哪一段） */
export function splitWords(words, ranges) {
  const out = new Map(ranges.map(r => [r.i, []]));
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  for (const w of words || []) {
    const s = Number(w && w.start);
    if (!Number.isFinite(s)) continue;
    let hit = null;
    for (const r of sorted) if (s >= r.start - 0.05 && s < r.start + r.dur) { hit = r; break; }
    if (!hit && sorted.length && s >= sorted[sorted.length - 1].start) hit = sorted[sorted.length - 1];   // 最後一段之後（長度量得稍短）算最後一段
    if (hit) out.get(hit.i).push(w);
  }
  return out;
}

/** 回應標頭裏和額度、字元數有關的值（名稱含 cost／credit／character）：記下來給管理者對帳 */
function creditHeaders(h) {
  const o = {};
  try { for (const [k, v] of h.entries()) if (/cost|credit|character/i.test(k)) o[k] = String(v).slice(0, 60); } catch { /* 沒有就算了 */ }
  return Object.keys(o).length ? o : null;
}

/** 組 multipart 的欄位（file 另外加） */
export function scribeFields({ languageCode = 'zh', diarize = true, numSpeakers = 0, keyterms = [] } = {}) {
  const f = [['model_id', SCRIBE_MODEL], ['language_code', languageCode], ['diarize', diarize ? 'true' : 'false'], ['tag_audio_events', 'false'], ['timestamps_granularity', 'word']];
  const n = Math.floor(Number(numSpeakers) || 0);
  if (diarize && n >= 1 && n <= 32) f.push(['num_speakers', String(n)]);
  for (const k of scribeKeyterms([keyterms])) f.push(['keyterms', k]);
  return f;
}

/**
 * Scribe 辨識。bytes 是整個聲音檔；或給 stream（R2 物件的 body）＋ size，整檔路線用，不必把整個檔讀進記憶體。
 * 回傳 { text, segments?, words, ms, audioSec, keytermsUsed, credits? }；錯誤帶 status／retry／quota。
 */
export async function scribeTranscribe(key, { bytes, stream, size = 0, mime = 'audio/mp4', ext = 'm4a', keyterms = [], languageCode = 'zh', diarize = true, numSpeakers = 0, meeting = false, timeoutMs = SCRIBE_TIMEOUT_MS, raw = false } = {}) {
  const fields = scribeFields({ languageCode, diarize, numSpeakers, keyterms });
  const kt = fields.filter(f => f[0] === 'keyterms').length;
  const t0 = now();
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  let r;
  try {
    const init = { method: 'POST', headers: { 'xi-api-key': key }, signal: ac.signal };
    if (stream) { const m = await multipartStream(fields, stream, size, mime, ext); init.body = m.body; Object.assign(init.headers, m.headers); }
    else {
      const fd = new FormData();
      for (const [k, v] of fields) fd.append(k, v);
      fd.append('file', new Blob([bytes], { type: mime }), 'audio.' + ext);
      init.body = fd;
    }
    r = await fetch(SCRIBE_URL, init);
  } catch (e) {
    clearTimeout(timer);
    if (ac.signal.aborted || (e && e.name === 'AbortError')) throw E(`ElevenLabs Scribe 逾時（超過 ${Math.round(timeoutMs / 60000)} 分鐘沒有回應）`, { retry: true, timeout: true });
    throw E('連不上 ElevenLabs：' + (e && e.message || e), { retry: true });
  }
  let txt = '';
  try { txt = await r.text(); }
  catch (e) { clearTimeout(timer); throw E(ac.signal.aborted ? 'ElevenLabs Scribe 逾時（回應沒有收完）' : 'ElevenLabs 回應中斷：' + (e && e.message || e), { retry: true, timeout: ac.signal.aborted }); }
  clearTimeout(timer);
  let d = {}; try { d = JSON.parse(txt); } catch { /* 不是 JSON */ }
  if (!r.ok) {
    const det = d && d.detail;
    const code = String((det && (det.status || det.code)) || '');
    const msg = String((det && (det.message || (typeof det === 'string' ? det : ''))) || (d && d.message) || txt || ('HTTP ' + r.status)).slice(0, 300);
    if (r.status === 401 && !/quota|credit/i.test(code + msg)) throw E('ElevenLabs 金鑰無效或已被撤銷，請管理者重新設定（Worker secret ELEVENLABS_API_KEY）。', { status: 401 });
    if (r.status === 402 || /quota_exceeded|insufficient_(credits|funds|balance|quota)|not enough credits|credits? (exhausted|used up)|payment_required/i.test(code + ' ' + msg)) throw E('ElevenLabs 額度不足（credits 用完，請到 elevenlabs.io 加值）：' + msg.slice(0, 160), { status: r.status, quota: true });
    throw E(`ElevenLabs ${r.status}：${msg}`, { status: r.status, retry: r.status === 429 || r.status >= 500 });
  }
  const words = Array.isArray(d.words) ? d.words : [];
  const out = scribeOutput(d, { meeting: meeting && diarize, words });
  const last = words.reduce((m, w) => Math.max(m, Number(w && w.end) || 0), 0);
  const credits = creditHeaders(r.headers);
  return { ...out, ...(raw ? { words } : {}), language: d.language_code || '', ms: now() - t0, audioSec: last, keytermsUsed: kt, ...(credits ? { credits } : {}) };
}

/** 整檔路線：multipart 用串流組（前段欄位 + R2 的檔案內容 + 結尾），整個檔不必放進 Worker 記憶體 */
async function multipartStream(fields, stream, size, mime, ext) {
  const boundary = '----rtScribe' + [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');
  const enc = new TextEncoder();
  let head = '';
  for (const [k, v] of fields) head += `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`;
  head += `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="audio.${ext}"\r\nContent-Type: ${mime}\r\n\r\n`;
  const pre = enc.encode(head), post = enc.encode(`\r\n--${boundary}--\r\n`);
  const total = pre.length + size + post.length;
  const headers = { 'content-type': 'multipart/form-data; boundary=' + boundary };
  // Workers 有 FixedLengthStream：帶 content-length 串流送出；本機測試（Node）沒有，就整個接起來
  if (typeof globalThis.FixedLengthStream === 'function') {
    const { readable, writable } = new globalThis.FixedLengthStream(total);
    (async () => {
      const w = writable.getWriter();
      try {
        await w.write(pre);
        const rd = stream.getReader();
        for (;;) { const { value, done } = await rd.read(); if (done) break; await w.write(value); }
        await w.write(post); await w.close();
      } catch (e) { try { await w.abort(e); } catch { /* 已經關了 */ } }
    })();
    return { body: readable, headers };
  }
  const parts = [pre]; const rd = stream.getReader();
  for (;;) { const { value, done } = await rd.read(); if (done) break; parts.push(value); }
  parts.push(post);
  return { body: new Blob(parts), headers };
}
