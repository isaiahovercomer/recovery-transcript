// 邊錄邊加段落（live）：前台每錄好（或在裝置上切好）一小段就傳上來，後端收到一段就辨識一段，
// 不必等整個檔錄完、傳完。段落數不是一開始就固定：流程開著（open）的時候可以一直加，前台說「結束」才收尾、發通知。
//   POST /pipelines { live: { meetingId, sid, llm }, … }      建立（同一個 sid 重送會拿到同一條，不會開兩條）
//   PUT  /pipelines/:id/segments/:i?start=&dur=&overlap=&sha=  傳第 i 段（內容就是那一小段聲音；重送同一段不會重複）
//   GET  /pipelines/:id/segments                              後端已經收到哪幾段（前台斷線後對帳用）
//   POST /pipelines/:id/finish { n, duration }                 錄音結束：不再加段落
// 小段聲音放在 R2 的 live/<流程 id>/<段號>，跟著流程一起刪（整個原檔另外照舊上傳，重做、播放都用那一份）。
import { json, err } from './http.js';
import { kick } from './jobs.js';
import { captureSlotBase } from './work.js';
import { pipelineSpecCfg } from './pipeline-notify.js';
import { canEditContent, sniffKind, acceptBytes } from './meetings.js';
import { cleanKeywords, segPrompt, OPENAI_SEG_MODEL, effectiveSegMode, geminiAudioOn, sttJobSpec } from './seg-audio.js';
import { estimateTokens, bodyChars } from '../../js/gemini-tier.js';

export const LIVE_MAX_BYTES = 24 * 1024 * 1024;   // 一段最大 24MB（OpenAI 語音辨識單檔上限 25MB）
export const LIVE_MAX_SEGS = 150;                 // 5 分鐘一段：12 小時多
export const LIVE_MAX_SEC = 1200;                 // 一段最長 20 分鐘（輪替失敗時的保底；正常是 5 分鐘）
const LIVE_MIME = new Set(['audio/mp4', 'audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/wav', 'audio/aac', 'video/mp4', 'video/webm']);
const MODEL_RE = /^[\w.\-]{2,80}$/;
const SID_RE = /^[\w.\-]{6,64}$/;
const now = () => Date.now();
const rid = (n = 12) => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
export const liveKey = (pid, i) => `live/${pid}/${i}`;

/** 管理後台的開關：off（預設）｜admin（只有管理者，給實機測試用）｜all */
export function liveAllowed(conf, user) {
  const m = conf && conf.liveMode;
  if (m === 'all') return true;
  return m === 'admin' && !!user && user.role === 'admin';
}
/**
 * 這條流程的小段先用哪一家聽。1.31.0：segMode=scribe（Gemini 音訊沒開時 off 也算）→ Scribe（交通會議也是，Scribe 能分辨發言者）；
 * 舊模式：交通會議用 Gemini（Gemini 音訊沒開就改 Scribe）、segMode=gemini 用 Gemini（沒開就用 OpenAI）、其餘以 OpenAI 為主。實際順序見 segChain。
 */
export function liveEngine(type, conf) {
  const m = effectiveSegMode(conf), gem = geminiAudioOn(conf);
  if (m === 'scribe') return 'scribe';
  if (type === 'meeting') return gem ? 'gemini' : 'scribe';
  return m === 'gemini' && gem ? 'gemini' : 'openai';
}
export const cleanMime = m => { const s = String(m || '').toLowerCase().split(';')[0].trim(); return s === 'audio/x-m4a' || s === 'audio/m4a' ? 'audio/mp4' : s === 'audio/mp3' ? 'audio/mpeg' : s; };

export async function startLivePipeline(env, user, b, cfg, conf = {}) {
  if (!liveAllowed(conf, user)) return err('「邊錄邊傳」目前沒有開放（管理者可以在管理後台打開）。', 403, { code: 'live_off' });
  const o = b.live || {};
  if (!cfg.models || !MODEL_RE.test(String(cfg.models.light || '')) || !MODEL_RE.test(String(cfg.models.analyze || ''))) return err('模型設定不正確');
  if (!o.llm || !MODEL_RE.test(String(o.llm.model || '')) || !o.llm.body) return err('辨識設定不正確');
  if (!SID_RE.test(String(o.sid || ''))) return err('錄音工作階段不正確');
  const meeting = await env.DB.prepare('SELECT * FROM meetings WHERE id = ?').bind(String(o.meetingId || '')).first();
  if (!meeting || !canEditContent(user, meeting)) return err('不能處理這場聚會的錄音', 403);
  if (!env.FILES) return err('後端還沒有設定檔案儲存空間', 503);
  // 同一段錄音（sid）重送：回同一條，不開第二條（建立成功但回應沒收到、或重新整理後再送）
  const old = await env.DB.prepare("SELECT id, status, n FROM pipelines WHERE user_id = ? AND json_extract(spec, '$.live.sid') = ? ORDER BY created_at DESC LIMIT 1").bind(user.id, String(o.sid)).first();
  if (old) {
    if (old.status !== 'running') return err('這段錄音的後端處理已經結束了。', 409, { code: 'closed', id: old.id });
    return json({ id: old.id, status: 'running', n: old.n, live: true, dup: true });
  }
  const type = b.type === 'meeting' ? 'meeting' : 'message';
  const id = 'p' + rid(12), t = now();
  const spec = {
    type, name: String(b.name || '').slice(0, 200), localId: String(b.localId || '').slice(0, 80), ...(b._inLine ? { inLine: true } : {}),
    cfg: pipelineSpecCfg(cfg),
    chunks: [],
    live: { meetingId: meeting.id, sid: String(o.sid), open: true, source: o.source === 'file' ? 'file' : 'rec', engine: liveEngine(type, conf), startedAt: t,
      llm: { kind: 'generate', model: String(o.llm.model), body: o.llm.body } },
    base: await captureSlotBase(env, meeting.id, null),   // 1.21.0：這場聚會現有各段的樣子（段落是之後才加的，所以全部記），結束時用來分辨使用者有沒有手改過
  };
  if (JSON.stringify(spec).length > 1400 * 1024) return err('內容太大', 413);
  await env.DB.prepare('INSERT INTO pipelines (id, user_id, label, status, spec, n, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)')
    .bind(id, user.id, String(b.label || spec.name).slice(0, 200), 'running', JSON.stringify(spec), t, t).run();
  return json({ id, status: 'running', n: 0, live: true });
}

async function readBody(req, cap) {
  const len = Number(req.headers.get('content-length'));
  if (Number.isFinite(len) && len > cap) return { error: err('這一段太大了', 413) };
  const buf = new Uint8Array(await req.arrayBuffer());
  if (buf.byteLength > cap) return { error: err('這一段太大了', 413) };
  return { bytes: buf };
}

/** /pipelines/:id/segments…、/pipelines/:id/finish（pl 已核對過是本人或管理者的） */
export async function handleLive(env, req, pl, sub, url) {
  let spec; try { spec = JSON.parse(pl.spec); } catch { spec = {}; }
  if (!spec.live) return err('這條流程不是邊錄邊傳的', 400);
  if (sub === 'segments' && req.method === 'GET') {
    const { results } = await env.DB.prepare('SELECT i, stage FROM pipeline_chunks WHERE pid = ? ORDER BY i').bind(pl.id).all();
    return json({ id: pl.id, status: pl.status, n: pl.n, open: !!spec.live.open, have: (results || []).map(r => r.i) });
  }
  if (pl.status !== 'running') return err('這條流程已經結束，不能再加段落。', 409, { code: 'closed' });

  if (sub === 'finish' && req.method === 'POST') {
    let b = {}; try { b = await req.json(); } catch { b = {}; }
    const n = Math.floor(num(b.n, -1));
    if (n !== pl.n) return err(`後端收到 ${pl.n} 段，和前台說的 ${n} 段不一樣。`, 409, { code: 'incomplete', have: pl.n });
    const t = now();
    if (n === 0) {   // 一段都沒有（例如誤按錄音）：直接收掉，不通知
      await env.DB.prepare("UPDATE pipelines SET status = 'stopped', updated_at = ?, finished_at = ? WHERE id = ?").bind(t, t, pl.id).run();
      return json({ ok: true, n: 0, status: 'stopped' });
    }
    if (spec.live.open) {
      await env.DB.prepare("UPDATE pipelines SET spec = json_set(spec, '$.live.open', json('false'), '$.live.duration', ?), updated_at = ? WHERE id = ?")
        .bind(Math.max(0, num(b.duration)), t, pl.id).run();
    }
    await kick(env, pl.id);
    return json({ ok: true, n, status: 'running' });
  }

  const m = /^segments\/(\d{1,3})$/.exec(sub);
  if (!m || req.method !== 'PUT') return err('找不到', 404);
  if (!spec.live.open) return err('這段錄音已經按過結束，不能再加段落。', 409, { code: 'closed' });
  const i = Number(m[1]);
  if (i >= LIVE_MAX_SEGS) return err('段落太多了', 413);
  const have = await env.DB.prepare('SELECT i FROM pipeline_chunks WHERE pid = ? AND i = ?').bind(pl.id, i).first();
  if (have) return json({ ok: true, i, n: pl.n, dup: true });           // 這一段已經收過（回應沒傳回去、前台重送）
  if (i > pl.n) return err(`請先傳第 ${pl.n + 1} 段`, 409, { code: 'out_of_order', expect: pl.n });
  const q = url.searchParams;
  const start = num(q.get('start'), -1), dur = num(q.get('dur'), -1), overlap = Math.max(0, Math.min(15, num(q.get('overlap'))));
  if (!(start >= 0) || !(dur > 0) || dur > LIVE_MAX_SEC) return err(`這一段的時間不正確（${Math.round(start)} 秒起、${Math.round(dur)} 秒）`);
  const ch = { i, start: Math.round(start * 1000) / 1000, dur: Math.round(dur * 1000) / 1000, overlap: i > 0 ? Math.round(overlap * 1000) / 1000 : 0 };
  const t = now();
  let stage = 'raw', rawSpec = null, error = null, size = 0;
  if (q.get('missing') === '1') {
    // 手機上的暫存不見了（被系統清掉）：照樣佔一個位置，後面的段落才接得下去；這一段之後用整個原檔重做
    stage = 'error'; error = '逐字辨識失敗：這一段錄音沒有傳到雲端（手機上的暫存不見了）。等整個錄音檔上傳完，可以在網頁上重做這一段。';
  } else {
    const mime = cleanMime(req.headers.get('content-type'));
    if (!LIVE_MIME.has(mime)) return err('不支援的錄音格式：' + (mime || '未知'));
    const read = await readBody(req, LIVE_MAX_BYTES);
    if (read.error) return read.error;
    if (read.bytes.byteLength < 64) return err('這一段是空的');
    if (!acceptBytes('audio', sniffKind(read.bytes))) return err('檔案內容與類型不符');
    const sha = hex(await crypto.subtle.digest('SHA-256', read.bytes));
    const want = String(q.get('sha') || '').toLowerCase();   // 放在網址參數（不另外加自訂標頭，免得多一道跨網域預檢設定）
    if (/^[0-9a-f]{64}$/.test(want) && want !== sha) return err('這一段傳到後端的內容和手機上的不一樣，請重傳。', 422, { code: 'sha_mismatch' });
    size = read.bytes.byteLength;
    await env.FILES.put(liveKey(pl.id, i), read.bytes, { httpMetadata: { contentType: mime } });
    rawSpec = JSON.stringify({ live: 1, key: liveKey(pl.id, i), mime, size, sha });
  }
  // 「加一列」和「段落數加一」綁在一起：只有後端目前剛好是 i 段時才加（同時重送、亂序都不會加錯）
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO pipeline_chunks (pid, i, stage, raw_spec, data, error, updated_at)
      SELECT ?, ?, ?, ?, '{}', ?, ? WHERE (SELECT n FROM pipelines WHERE id = ? AND status = 'running') = ?`).bind(pl.id, i, stage, rawSpec, error, t, pl.id, i),
    env.DB.prepare(`UPDATE pipelines SET spec = json_insert(spec, '$.chunks[#]', json(?)), n = n + 1, updated_at = ?
      WHERE id = ? AND n = ? AND status = 'running' AND EXISTS (SELECT 1 FROM pipeline_chunks WHERE pid = ? AND i = ?)`).bind(JSON.stringify(ch), t, pl.id, i, pl.id, i),
  ]);
  const after = await env.DB.prepare('SELECT n FROM pipelines WHERE id = ?').bind(pl.id).first();
  const row = await env.DB.prepare('SELECT i FROM pipeline_chunks WHERE pid = ? AND i = ?').bind(pl.id, i).first();
  if (!row || !after || after.n <= i) return err('這一段暫時沒有加進去，請再傳一次。', 409, { code: 'retry', expect: after ? after.n : 0 });
  try { await kick(env, pl.id); } catch { /* 排程稍後會叫醒 */ }
  return json({ ok: true, i, n: after.n, size }, 201);
}

/** 交給 createJob 的內容：這一小段整段送去辨識（不必再切） */
export function liveJobSpec(spec, ch, rs, provider, conf = {}) {
  const base = { whole: 1, key: rs.key, mime: rs.mime, dur: (Number(ch.dur) || 0) + (Number(ch.overlap) || 0), provider };
  const stt = sttJobSpec(spec, base, provider, conf);   // Scribe／Cloudflare Whisper
  if (stt) return stt;
  if (provider === 'gemini') {
    return { kind: 'seg', model: String(spec.live.llm.model), body: { ...base, tpl: spec.live.llm },
      est: estimateTokens({ audioSec: base.dur, chars: bodyChars(spec.live.llm.body) }) };
  }
  return { kind: 'seg', model: String(conf.segOpenaiModel || OPENAI_SEG_MODEL),
    body: { ...base, prompt: segPrompt(spec.type, spec.name), keywords: cleanKeywords((spec.cfg && spec.cfg.glossary) || []), languages: ['zh-tw'] } };
}

/** 刪掉這條流程放在 R2 的小段（流程刪除、過期清理時） */
export async function removeLiveObjects(env, pid, n = LIVE_MAX_SEGS) {
  if (!env.FILES) return;
  try {
    if (typeof env.FILES.list === 'function') {
      for (let cursor, k = 0; k < 10; k++) {
        const l = await env.FILES.list({ prefix: `live/${pid}/`, ...(cursor ? { cursor } : {}) });
        const keys = ((l && l.objects) || []).map(o => o.key);
        if (keys.length) await env.FILES.delete(keys);
        if (!l || !l.truncated) break;
        cursor = l.cursor;
      }
      return;
    }
    const keys = Array.from({ length: Math.min(LIVE_MAX_SEGS, Math.max(0, n)) }, (_, i) => liveKey(pid, i));
    if (keys.length) await env.FILES.delete(keys);
  } catch { /* 清不掉就留給下一次排程 */ }
}
