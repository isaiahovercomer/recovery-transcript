// 1.36.0：Deepgram 語音辨識——錄音辨識的第二備援（Scribe → Deepgram → Cloudflare Whisper）。
// POST https://api.deepgram.com/v1/listen?model=nova-3&language=zh-TW，標頭 Authorization: Token <金鑰>，body 直接放聲音檔。
// 金鑰：Worker secret DEEPGRAM_API_KEY，或管理後台「金鑰」頁貼（加密存 D1）。回應與錯誤訊息都不含金鑰。
// 輸出轉成繁體（OpenCC）；交通會議（meeting）用 diarize 分辨發言者，輸出和 Scribe 同一個格式「@spk_1：…」。
import '../../js/opencc-global.js';
import { s2t } from '../../js/text.js';

export const DG_MODEL = 'deepgram-nova-3';          // 記帳用的名稱
export const DG_URL = 'https://api.deepgram.com/v1/listen';
const E = (msg, o = {}) => Object.assign(new Error(msg), o);

/** 組查詢參數：先用 nova-3＋zh-TW；model 可換成 nova-2（舊款，也支援 zh-TW） */
export function dgQuery({ meeting = false, model = 'nova-3', language = 'zh-TW' } = {}) {
  const q = new URLSearchParams({ model, language, punctuate: 'true', smart_format: 'true', utterances: 'true' });
  if (meeting) q.set('diarize', 'true');
  return q.toString();
}

/** 把回應整理成 { text, segments?, audioSec }；meeting 時依發言者一行一位 */
export function dgParse(d, { meeting = false } = {}) {
  const alt = d && d.results && d.results.channels && d.results.channels[0] && d.results.channels[0].alternatives && d.results.channels[0].alternatives[0];
  const audioSec = Number(d && d.metadata && d.metadata.duration) || 0;
  const utts = Array.isArray(d && d.results && d.results.utterances) ? d.results.utterances : [];
  if (meeting && utts.length) {
    const segs = [];
    for (const u of utts) {
      const t = s2t(String(u.transcript || '').trim());
      if (!t) continue;
      const sp = 'spk_' + (((u.speaker | 0) || 0) + 1);
      const last = segs[segs.length - 1];
      if (last && last.speaker === sp) last.text += t; else segs.push({ speaker: sp, start: Number(u.start) || 0, text: t });
    }
    return { text: segs.map(s => `@${s.speaker}：${s.text}`).join('\n'), segments: segs, audioSec };
  }
  const lines = utts.length ? utts.map(u => String(u.transcript || '').trim()).filter(Boolean) : [String((alt && alt.transcript) || '').trim()].filter(Boolean);
  return { text: s2t(lines.join('\n')), audioSec };
}

/** 呼叫 Deepgram。錯誤帶 status／retry／quota（餘額不足）／badKey（金鑰無效） */
export async function deepgramTranscribe(key, { bytes, mime = 'audio/ogg', meeting = false, lang = 'zh' } = {}, fetchFn = fetch) {
  if (!key) throw E('Deepgram 金鑰還沒設定');
  if (!bytes || !bytes.length) throw E('這一段是空的');
  const t0 = Date.now();
  let lastErr;
  for (const [model, language] of (lang === 'en' ? [['nova-3', 'en'], ['nova-2', 'en']] : [['nova-3', 'zh-TW'], ['nova-2', 'zh-TW']])) {
    let r;
    try {
      r = await fetchFn(`${DG_URL}?${dgQuery({ meeting, model, language })}`, { method: 'POST', headers: { Authorization: 'Token ' + key, 'Content-Type': mime || 'audio/ogg' }, body: bytes });
    } catch (e) { throw E('Deepgram 連不上：' + String(e && e.message || e).slice(0, 120), { retry: true }); }
    if (r.ok) {
      const d = await r.json().catch(() => null);
      const out = dgParse(d, { meeting });
      if (!out.text) throw E('Deepgram 沒有辨識出文字');
      return { ...out, ms: Date.now() - t0, model };
    }
    const body = await r.json().catch(() => ({}));
    const msg = String(body.err_msg || body.error || body.message || ('HTTP ' + r.status)).slice(0, 200);
    if (r.status === 401 || r.status === 403) throw E('Deepgram 金鑰無效或沒有權限，請管理者重新設定', { status: r.status, badKey: true });
    if (r.status === 402) throw E('Deepgram 餘額不足', { status: 402, quota: true });
    if (r.status === 429 || r.status >= 500) throw E('Deepgram：' + msg, { status: r.status, retry: true });
    lastErr = E('Deepgram：' + msg, { status: r.status });   // 400：多半是這個模型不支援這個設定，換 nova-2 再試一次
  }
  throw lastErr;
}
