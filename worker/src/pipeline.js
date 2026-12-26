// 後端自動處理（逐字稿一條龍）：手機把切好的錄音段落上傳到 Gemini 後，交一個「處理流程」給後端，
// 後端依序做 逐字辨識 → 去贅字 → 用字與語料校正 → 分段，每做完一步就存在 D1。
// 手機離開頁面、關螢幕、斷網都不影響；回來打開會自動取回結果。全部做完用 LINE 通知。
// 去贅字／校正／分段用的是和前台同一份程式（js/stages-core.js），結果和在手機上做的一樣。
import '../../js/opencc-global.js';
import { json, err } from './http.js';
import { createJob, readJob, requeueJob, kick } from './jobs.js';
import { pushLine } from './notify.js';
import { canEditContent } from './meetings.js';
import { startIngest, ingestStatus } from './orig-audio.js';
import { segSecFor, estimateTokens, bodyChars } from '../../js/gemini-tier.js';
import { planSegments, fillTemplate, storedDuration, looksBroken, clock, SEG_MAX_SEC } from './orig-pipeline.js';
import { buildBody, parseJSONLoose, finishRaw, coreClean, coreCorrect, corePara } from '../../js/stages-core.js';
import { textOrder, isQuotaError, isGeminiQuotaMsg, QuotaError, PROVIDER_ZH, claudeRequest, claudeText, groqRequest, groqText, openaiRequest, openaiText, deepseekRequest, deepseekText, textOnly, DEFAULT_GROQ_TEXT_MODEL, DEFAULT_OPENAI_TEXT_MODEL, DEFAULT_DEEPSEEK_MODEL } from '../../js/ai-chain.js';
import { maxTriesFor, retryDelayMs, isRateLimitMsg } from './retry.js';
import { MIN_AUTO_SEC, normalizePiece, judgeFinish, notifyText, translateNotifyText, firstTextStage, pipelineSpecCfg } from './pipeline-notify.js';
import { autoQuoteStep, quoteProgress } from './quote-auto.js';
import { isTruncatedFinish, truncatedError, classifyAiError, waitFromHeaders } from '../../js/ai-limits.js';
import { startTranslatePipeline, runTranslateStep, viewTranslate, listTranslatePipelines, absorbTranslate } from './translate-run.js';
import { probeAudio } from '../../js/audio-slice.js';
import { SEG_SEC, SEG_OVERLAP, SEG_STAGGER_MS, r2Source, segJobSpec, segChain, engineReady, effectiveSegMode, geminiAudioOn, wholeJobSpec } from './seg-audio.js';
import { startLivePipeline, handleLive, liveJobSpec, removeLiveObjects } from './live.js';
import { absorbPipelineRows, captureSlotBase } from './work.js';
import { mergeServerQuotes } from '../../js/quote-auto.js';

const GEMINI = 'https://generativelanguage.googleapis.com';

/** 1.41.0：400 錯誤說 temperature（或 top_p）不支援／已棄用時，把這些取樣參數從請求拿掉；有拿掉才回傳 true（呼叫端再送一次） */
export function dropUnsupportedSampling(req, d) {
  if (!req || typeof req !== 'object') return false;
  const msg = JSON.stringify((d && (d.error || d)) || '');
  if (!/temperature|top_p|sampling/i.test(msg)) return false;
  let dropped = false;
  for (const k of ['temperature', 'top_p', 'top_k']) if (k in req) { delete req[k]; dropped = true; }
  return dropped;
}

export const APP_URL = 'https://isaiahovercomer.github.io/recovery-transcript/';
/** 前台網址：環境變數 APP_URL 優先（Cloudflare Pages），否則用上面的預設 */
export function appUrl(env) {
  const u = (env && env.APP_URL && String(env.APP_URL).trim()) || APP_URL;
  return u.endsWith('/') ? u : u + '/';
}
/**
 * 完成通知裏的連結。聚會資料存在「當初操作的那個瀏覽器」裏，而 LINE 點連結預設用 LINE 內建瀏覽器開（資料和 Safari／Chrome 分開），
 * 會找不到這場聚會。所以：不是在 LINE 內建瀏覽器開始的，就加 openExternalBrowser=1 請 LINE 改用手機預設瀏覽器開；在 LINE 裏開始的照舊。
 */
export function notifyLink(env, spec) {
  const base = appUrl(env);
  if (!spec || !spec.localId) return base;
  // 1.20.0：後面多帶後端的聚會代號。結果已經寫進聚會，換一個瀏覽器開（那裏沒有這個本機代號）也找得到同一場。舊版前台會忽略多出來的這一段。
  const mid = specMeetingId(spec);
  return base + (spec.inLine ? '' : '?openExternalBrowser=1') + `#/p/${spec.localId}/transcript` + (mid ? '/' + mid : '');
}
/** 這條流程是哪一場聚會的（後端的聚會代號）；舊版前台交來、沒有帶的回空字串 */
export function specMeetingId(spec) {
  const v = spec && ((spec.orig && spec.orig.meetingId) || (spec.live && spec.live.meetingId) || spec.meetingId);
  return /^[\w-]{1,64}$/.test(String(v || '')) ? String(v) : '';
}
/**
 * 流程結束（做完、部分完成、出錯停下）：把各段結果寫進這場聚會（見 work.js 的 absorbPipelineRows）。
 * 這一步失敗不影響收尾與通知——pipeline_chunks 裏的結果還在，原來那個瀏覽器照舊取得回來。
 */
export async function absorbPipeline(env, pl, spec) {
  if (spec && spec.translate) return absorbTranslate(env, pl, spec);   // 翻譯流程：寫進譯文那一欄（1.22.0）
  const mid = specMeetingId(spec);
  if (!mid) return null;
  try {
    const m = await env.DB.prepare('SELECT id FROM meetings WHERE id = ?').bind(mid).first();
    if (!m) return null;
    const { results } = await env.DB.prepare('SELECT i, data FROM pipeline_chunks WHERE pid = ? ORDER BY i').bind(pl.id).all();
    // base＝流程建立當下各格的樣子（1.21.0 起建立的流程才有）：之後使用者手改過的那幾格不蓋
    const out = await absorbPipelineRows(env, mid, results, { mergeQuotes: mergeServerQuotes, base: spec.base && typeof spec.base === 'object' ? spec.base : null });
    if (out.changed) await env.DB.prepare('UPDATE meetings SET updated_at = ? WHERE id = ?').bind(out.updatedAt, mid).run();
    return out;
  } catch { return null; }
}
const MAX_SPEC = 1500 * 1024;
const MAX_TRIES = 3;
const KEEP_MS = 7 * 24 * 3600 * 1000;
const STALL_MS = 16 * 60 * 1000;
const NEXT = { clean: 'correct', correct: 'para', para: 'done' };
const now = () => Date.now();
const rid = (n = 12) => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');

const ensured = new WeakSet();
export async function ensurePipelines(env) {
  if (ensured.has(env.DB)) return;
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS pipelines (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, label TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'running',
    spec TEXT NOT NULL, n INTEGER NOT NULL, error TEXT, notify TEXT,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, finished_at INTEGER)`).run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS pipeline_chunks (
    pid TEXT NOT NULL, i INTEGER NOT NULL, stage TEXT NOT NULL DEFAULT 'raw', raw_spec TEXT, raw_job TEXT, raw_mode TEXT,
    data TEXT NOT NULL DEFAULT '{}', error TEXT, attempts INTEGER NOT NULL DEFAULT 0, retry_at INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL, PRIMARY KEY (pid, i))`).run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_pipelines_user ON pipelines(user_id, created_at)').run();
  try { await env.DB.prepare('ALTER TABLE pipelines ADD COLUMN fails INTEGER NOT NULL DEFAULT 0').run(); } catch { /* 已經有這欄 */ }
  ensured.add(env.DB);
}

/* ---------- 路由：/pipelines ---------- */
function viewPipeline(pl, rows, { withData = true } = {}) {
  const t = now();
  return {
    id: pl.id, label: pl.label, status: pl.status, n: pl.n, error: pl.error || '', notify: pl.notify ? JSON.parse(pl.notify) : null,
    ...(String(pl.spec || '').includes('"autoQuotes":true') ? { quoteAuto: quoteProgress(rows) } : {}),
    createdAt: pl.created_at, updatedAt: pl.updated_at, finishedAt: pl.finished_at, now: t,
    chunks: rows.map(r => {
      const d = JSON.parse(r.data || '{}');
      return { i: r.i, stage: r.stage, mode: r.raw_mode || '', error: r.error || '', attempts: r.attempts, updatedAt: r.updated_at,
        ...(withData ? { data: d } : {}) };
    }),
  };
}

export async function handlePipelines(env, req, user, path, conf = {}) {
  await ensurePipelines(env);
  if (path === '/pipelines' && req.method === 'POST') {
    const raw = await req.text();
    if (raw.length > MAX_SPEC) return err('內容太大', 413);
    let b; try { b = JSON.parse(raw); } catch { return err('格式錯誤'); }
    const cfg = b.cfg || {};
    // 是不是在 LINE 內建瀏覽器裏開始的：完成通知的連結要回到「同一個瀏覽器」才找得到這場聚會（各瀏覽器的資料是分開的）
    b._inLine = /\bLine\//i.test((req.headers && typeof req.headers.get === 'function' && req.headers.get('user-agent')) || '');
    if (b.live) return startLivePipeline(env, user, b, cfg, conf);   // 邊錄邊傳（新增）：段落一段一段加進來，不是一開始就固定
    if (b.orig) return startOrigPipeline(env, user, b, cfg, conf);
    if (b.translate) return startTranslatePipeline(env, user, b, cfg, conf);   // 後端翻譯（新增）：一個單位一列，逐段翻、逐段存
    const chunks = Array.isArray(b.chunks) ? b.chunks : [];
    if (!chunks.length || chunks.length > 60) return err('段落數不正確');
    if (!cfg.models || !/^[\w.\-]{2,80}$/.test(String(cfg.models.light || '')) || !/^[\w.\-]{2,80}$/.test(String(cfg.models.analyze || ''))) return err('模型設定不正確');
    for (const c of chunks) {
      if (c.raw == null && !(c.tx || c.llm)) return err(`第 ${(c.i | 0) + 1} 段缺少辨識內容`);
      for (const k of ['tx', 'llm']) if (c[k] && (!/^[\w.\-]{2,80}$/.test(String(c[k].model || '')) || !c[k].body)) return err('辨識設定不正確');
    }
    const id = 'p' + rid(12), t = now();
    // 這條流程是哪一場聚會的：前台有帶、而且這個人改得了那場才記（做完要把結果寫進那場聚會）
    let meetingId = '';
    if (/^[\w-]{1,64}$/.test(String(b.meetingId || ''))) {
      const mt = await env.DB.prepare('SELECT * FROM meetings WHERE id = ?').bind(String(b.meetingId)).first();
      if (mt && canEditContent(user, mt)) meetingId = mt.id;
    }
    const spec = {
      type: b.type === 'meeting' ? 'meeting' : 'message', name: String(b.name || '').slice(0, 200), localId: String(b.localId || '').slice(0, 80), ...(b._inLine ? { inLine: true } : {}),
      ...(meetingId ? { meetingId, base: await captureSlotBase(env, meetingId, chunks.map(c => c.i | 0)) } : {}),
      cfg: pipelineSpecCfg(cfg),
      chunks: chunks.map(c => ({ i: c.i | 0, start: +c.start || 0, dur: +c.dur || 0, overlap: +c.overlap || 0 })),
    };
    const stmts = [env.DB.prepare('INSERT INTO pipelines (id, user_id, label, status, spec, n, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, user.id, String(b.label || spec.name).slice(0, 200), 'running', JSON.stringify(spec), chunks.length, t, t)];
    for (const c of chunks) {
      const has = c.raw != null && String(c.raw).trim();
      const data = has ? { raw: String(c.raw) } : { flags: c.rawFlag ? { ['raw' + (c.i | 0)]: String(c.rawFlag).slice(0, 300) } : {} };
      stmts.push(env.DB.prepare('INSERT INTO pipeline_chunks (pid, i, stage, raw_spec, data, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(id, c.i | 0, has ? firstTextStage(spec) : 'raw', has ? null : JSON.stringify({ tx: c.tx || null, llm: c.llm || null }), JSON.stringify(data), t));
    }
    await env.DB.batch(stmts);
    await kick(env, id);
    return json({ id, status: 'running' });
  }
  if (path === '/pipelines' && req.method === 'GET') return listTranslatePipelines(env, req, user);   // 前台重開時找「這場聚會還有沒有後端翻譯」（新增）
  const lm = path.match(/^\/pipelines\/(p[0-9a-f]{24})\/(segments(?:\/\d{1,3})?|finish)$/);
  if (lm) {   // 邊錄邊傳：加一段、對帳、結束
    const lp = await env.DB.prepare('SELECT * FROM pipelines WHERE id = ?').bind(lm[1]).first();
    if (!lp || (lp.user_id !== user.id && user.role !== 'admin')) return err('找不到這個處理流程（可能已超過 7 天被清除）', 404);
    return handleLive(env, req, lp, lm[2], new URL(req.url));
  }
  const m = path.match(/^\/pipelines\/(p[0-9a-f]{24})$/);
  if (!m) return err('找不到', 404);
  const pl = await env.DB.prepare('SELECT * FROM pipelines WHERE id = ?').bind(m[1]).first();
  if (!pl || (pl.user_id !== user.id && user.role !== 'admin')) return err('找不到這個處理流程（可能已超過 7 天被清除）', 404);
  if (req.method === 'DELETE') {
    // 停止：還在跑就標成已停止（已完成的段落保留，前台取回後再刪）；已結束就直接刪掉
    if (pl.status === 'running') {
      await env.DB.prepare("UPDATE pipelines SET status = 'stopped', updated_at = ?, finished_at = ? WHERE id = ?").bind(now(), now(), pl.id).run();
    } else {
      if (String(pl.spec || '').includes('"live":')) await removeLiveObjects(env, pl.id, pl.n);   // 邊錄邊傳的小段跟著流程一起刪
      await env.DB.batch([env.DB.prepare('DELETE FROM pipeline_chunks WHERE pid = ?').bind(pl.id), env.DB.prepare('DELETE FROM pipelines WHERE id = ?').bind(pl.id)]);
    }
    return json({ ok: true });
  }
  // 太久沒動（Durable Object 沒被叫醒）就再叫一次
  if (pl.status === 'running' && now() - pl.updated_at > 60 * 1000) { try { await kick(env, pl.id); } catch {} }
  const { results } = await env.DB.prepare('SELECT * FROM pipeline_chunks WHERE pid = ? ORDER BY i').bind(pl.id).all();
  const v = viewPipeline(pl, results);
  if (String(pl.spec || '').includes('"translate":')) { try { Object.assign(v, viewTranslate(pl, results)); } catch { /* 看不懂就用一般的 */ } }
  try {   // 各段辨識工作若在等 Google 冷卻或排隊領號，把「幾點再送」帶給前台顯示倒數
    const ids = results.filter(r => r.stage === 'raw' && r.raw_job).map(r => r.raw_job);
    if (ids.length) {
      const { results: js } = await env.DB.prepare(`SELECT id, status, error, wait_until FROM jobs WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all();
      const byId = new Map((js || []).map(x => [x.id, x]));
      for (const c of v.chunks) {
        const r = results.find(x => x.i === c.i); const j = r && byId.get(r.raw_job);
        if (j && j.status === 'queued' && j.wait_until && j.wait_until > v.now) { c.waitUntil = j.wait_until; c.waitKind = j.error ? 'cooldown' : 'pace'; }
      }
    }
  } catch { /* 沒有冷卻資訊就算了 */ }
  try {
    const spec = JSON.parse(pl.spec);
    if (spec.live) { v.live = { open: !!spec.live.open, engine: spec.live.engine, source: spec.live.source || 'rec' }; v.segments = spec.chunks; }
    if (spec.orig) {
      v.orig = { duration: spec.orig.duration, durationSource: spec.orig.durationSource, enhance: !!spec.orig.enhance, ...(spec.orig.seg ? { seg: spec.orig.seg.engine } : {}) };
      v.prep = await ingestStatus(env, spec.orig.fileId);
      if (spec.orig.seg && v.prep.status === 'none') v.prep = { status: 'done', seg: true };   // 真的切段：不必先把整個原檔交給 Gemini
      v.segments = spec.chunks;
    }
  } catch { /* 舊格式 */ }
  return json(v);
}

/* ---------- 原檔一條龍：後端用雲端原檔做逐字稿（前台只送一次範本，不再上傳錄音） ---------- */
const MODEL_RE = /^[\w.\-]{2,80}$/;
async function startOrigPipeline(env, user, b, cfg, conf = {}) {
  const o = b.orig || {};
  if (!cfg.models || !MODEL_RE.test(String(cfg.models.light || '')) || !MODEL_RE.test(String(cfg.models.analyze || ''))) return err('模型設定不正確');
  if (!o.llm || !MODEL_RE.test(String(o.llm.model || '')) || !o.llm.body) return err('辨識設定不正確');
  if (!/^[0-9a-f]{8,64}$/i.test(String(o.fileId || '')) || !String(o.meetingId || '')) return err('找不到雲端原檔');
  const meeting = await env.DB.prepare('SELECT * FROM meetings WHERE id = ?').bind(String(o.meetingId)).first();
  if (!meeting || !canEditContent(user, meeting)) return err('不能處理這場聚會的錄音', 403);
  const file = await env.DB.prepare('SELECT * FROM meeting_files WHERE meeting_id = ? AND id = ?').bind(meeting.id, String(o.fileId)).first();
  if (!file || file.kind !== 'audio') return err('找不到雲端原檔', 404);
  // 真的切段（管理後台開了才用）：這個檔能不能由後端直接無損切成小段？不能（WebM、分段式 MP4、影片…）就照舊走整檔路線
  // 1.23.0：使用者在畫面上選「改用 OpenAI 接著做」（Gemini 額度用完時）→ engine: 'openai'，這一次不管後台開關都用 OpenAI 切段辨識，
  // 而且只用 OpenAI（forced，不再退回 Gemini）；交通會議也照使用者的選擇（畫面上已說明 OpenAI 不分辨發言者）。
  const want = o.engine === 'openai' ? 'openai' : '';
  // 1.31.0：segMode=scribe（預設）＝ElevenLabs Scribe 為主、Cloudflare Whisper 備援；Gemini 音訊（geminiAudio）沒開時，segMode=off 也照 scribe 做
  const mode = effectiveSegMode(conf), gem = geminiAudioOn(conf);
  let seg = null, probe = null;
  if ((want || mode !== 'off') && env.FILES) {
    try { probe = await probeAudio(r2Source(env, file.r2_key, Number(file.size) || 0)); } catch { probe = null; }
    if (probe && probe.sliceable) {
      if (want) seg = { engine: want, kind: probe.kind, forced: true };
      else {
        // 舊模式（openai／gemini）：交通會議要分辨發言者，用 Gemini 聽；Gemini 音訊沒開就改用 Scribe（segChain 決定實際順序，這裏記第一家）
        const first = mode === 'scribe' ? 'scribe' : b.type === 'meeting' || mode === 'gemini' ? 'gemini' : 'openai';
        seg = { engine: segChain({ engine: first }, b.type, conf)[0] || first, kind: probe.kind };
      }
    } else if (!want && (mode === 'scribe' || !gem)) {
      // 切不了的格式（WebM、分段式 MP4、影片…）：不退回 Gemini 整檔路線，整個檔送 Scribe，回來再依各段時間分開
      seg = { engine: 'scribe', kind: (probe && probe.kind) || '', whole: true };
    }
  }
  if (want && !seg) return err(`這個錄音檔的格式不能由後端切成小段（${String((probe && probe.why) || '讀不到檔頭').slice(0, 80)}），所以沒辦法改用 OpenAI 辨識。請等 Gemini 額度恢復後再按「再試一次」。`, 400, { code: 'no_seg' });
  // 長度：後端自己從 R2 讀檔頭；讀不到才用前台量到的
  const server = env.FILES ? ((await storedDuration(env, file)) || (seg && !seg.whole && probe ? probe.duration : 0)) : 0;
  const client = Number(o.duration) || 0;
  const duration = server > 0 ? server : client;
  if (!(duration > 0)) return err('讀不到錄音的長度，無法切時間區段');
  if (duration > 6 * 3600) return err('錄音超過 6 小時，請先分成兩個檔');
  // 自動開始的辨識：太短的錄音（多半是誤觸錄音）不處理，請使用者確認後在第 2 步手動開始
  if (o.auto && duration < MIN_AUTO_SEC) return err(`這段錄音只有 ${Math.max(1, Math.round(duration))} 秒（不到 ${MIN_AUTO_SEC} 秒），不會自動辨識。如果是誤錄的，可以刪除；真的要辨識請到第 2 步手動開始。`, 400, { code: 'too_short' });
  // 前台可指定要做哪些時間區段（例如既有聚會只重做空白的那一段；已有逐字稿的帶 raw 直接從去贅字接著做）；沒指定就由後端依長度切
  let segs;
  if (Array.isArray(o.chunks) && o.chunks.length) {
    segs = [];
    for (const c of o.chunks) {
      const start = Number(c.start), dur = Number(c.dur);
      if (!(start >= 0) || !(dur > 0) || dur > SEG_MAX_SEC + 120 || start + dur > duration + 10) return err(`時間區段不正確（${Math.round(start)} 秒起、${Math.round(dur)} 秒）`);
      const raw = typeof c.raw === 'string' && c.raw.trim() ? c.raw : null;
      segs.push({ i: c.i | 0, start, dur, overlap: +c.overlap || 0, ...(raw ? { raw } : {}) });
    }
  } else if (seg && seg.whole) segs = planSegments(duration, SEG_SEC);   // 整檔 Scribe：每段 5 分鐘，依字的時間分段，不必多帶
  else if (seg) segs = planSegments(duration, segChain(seg, b.type, conf).includes('gemini') ? segSecFor(conf.geminiTier, SEG_SEC) : SEG_SEC).map(c => (c.i > 0 ? { ...c, overlap: SEG_OVERLAP } : c));   // 真的切段：每段 5 分鐘（會用到 Gemini 而且是 Tier 1 時為 3.5 分鐘），多帶前 2 秒
  else segs = planSegments(duration, segSecFor(conf.geminiTier, Math.min(SEG_MAX_SEC, Number(o.segSec) || SEG_MAX_SEC)));   // Tier 1：每段最長 3.5 分鐘（每分鐘 token 上限）
  if (!segs.length || segs.length > 120) return err('段落數不正確');
  // 真的切段、只重做其中幾段時：前一段不在這次的流程裏就不多帶前 2 秒（沒有上一段的文字可以去重，多帶反而會重複幾個字）
  if (seg && seg.whole) for (const c of segs) c.overlap = 0;   // 整檔：各段的字由時間戳分開，不會重複
  else if (seg && Array.isArray(o.chunks) && o.chunks.length) { const have = new Set(segs.map(c => c.i)); for (const c of segs) if (c.overlap && !have.has(c.i - 1)) c.overlap = 0; }
  // 同一段錄音已經有後端在處理、而且時間區段重疊：不再開第二條（避免重複辨識、重複通知）
  {
    const { results: busy } = await env.DB.prepare("SELECT id, json_extract(spec, '$.chunks') AS ch FROM pipelines WHERE user_id = ? AND status = 'running' AND json_extract(spec, '$.orig.fileId') = ?").bind(user.id, file.id).all();
    for (const b0 of busy || []) {
      let old = []; try { old = JSON.parse(b0.ch || '[]'); } catch { /* 略過 */ }
      if (old.some(a => segs.some(c => a.start < c.start + c.dur - 1 && c.start < a.start + a.dur - 1))) return err('這段錄音已經有後端在辨識了，不會重複開始；請看進度。', 409, { code: 'already_running', id: b0.id });
    }
  }
  const piece = normalizePiece(o.piece);
  const id = 'p' + rid(12), t = now();
  const spec = {
    type: b.type === 'meeting' ? 'meeting' : 'message', name: String(b.name || '').slice(0, 200), localId: String(b.localId || '').slice(0, 80), ...(b._inLine ? { inLine: true } : {}),
    cfg: pipelineSpecCfg(cfg),
    chunks: segs.map(({ raw, ...c }) => c),
    orig: { meetingId: meeting.id, fileId: file.id, duration, durationSource: server > 0 ? 'server' : 'client', clientDuration: client, enhance: !!o.enhance, ...(piece ? { piece } : {}), ...(seg ? { seg } : {}),
      llm: { kind: 'generate', model: String(o.llm.model), body: o.llm.body } },
    base: await captureSlotBase(env, meeting.id, segs.map(c => c.i)),   // 1.21.0：這幾段現在的樣子，結束時用來分辨使用者有沒有手改過
  };
  if (JSON.stringify(spec).length > MAX_SPEC) return err('內容太大', 413);
  const stmts = [env.DB.prepare('INSERT INTO pipelines (id, user_id, label, status, spec, n, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, user.id, String(b.label || spec.name).slice(0, 200), 'running', JSON.stringify(spec), segs.length, t, t)];
  for (const c of segs) stmts.push(env.DB.prepare('INSERT INTO pipeline_chunks (pid, i, stage, raw_spec, data, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, c.i, c.raw ? firstTextStage(spec) : 'raw', c.raw ? null : JSON.stringify({ orig: 1 }), JSON.stringify(c.raw ? { raw: c.raw } : {}), t));
  await env.DB.batch(stmts);
  if (!seg && segs.some(c => !c.raw)) { try { await startIngest(env, user, file); } catch { /* 流程裏會再叫一次 */ } }
  await kick(env, id);
  return json({ id, status: 'running', duration, durationSource: spec.orig.durationSource, chunks: spec.chunks });
}

/* ---------- 後端呼叫 Gemini（串流，不會被 100 秒上限切斷） ---------- */
export function makeAI(env, deps, pl, tag, conf = {}, notes = []) {
  let k = 0;
  const rec = (provider, model, inTok, outTok) => deps.record(env, { id: pl.user_id }, { ref: `pl:${pl.id}:${tag}:${k++}:${rid(4)}`, provider, model, kind: 'pipeline', inTok, outTok }).catch(() => {});
  const gemini = async (parts, opts = {}) => {
    const key = await deps.getKey(env, 'gemini');
    if (!key) throw Object.assign(new Error('管理者還沒有設定 Gemini 金鑰。'), { fatal: true });
    const model = opts.model;
    const body = buildBody(parts, opts);
    let r;
    try {
      r = await fetch(`${GEMINI}/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body) });
    } catch (e) { throw new Error('連不上 Gemini：' + (e && e.message || e)); }
    if (!r.ok) {
      const t = await r.text().catch(() => '');
      let d = {}; try { d = JSON.parse(t); if (Array.isArray(d)) d = d[0] || {}; } catch {}
      const msg = ((d.error && d.error.message) || t).slice(0, 300);
      if (isQuotaError('gemini', r.status, msg) && (r.status !== 429 || /quota|RESOURCE_EXHAUSTED|billing/i.test(msg))) throw new QuotaError('gemini', msg);
      throw Object.assign(new Error(`Gemini ${r.status}：${msg}`), { status: r.status });
    }
    let out = '', finish = '', u = {}, streamErr = '';
    const txt = await r.text();
    for (const line of txt.split('\n')) {
      if (!line.startsWith('data:')) continue;
      let d; try { d = JSON.parse(line.slice(5).trim()); } catch { continue; }
      if (d.error) { streamErr = d.error.message || JSON.stringify(d.error); continue; }
      const c = d.candidates && d.candidates[0];
      if (c) {
        out += (c.content && c.content.parts || []).filter(p => !p.thought && p.text).map(p => p.text).join('');
        if (c.finishReason) finish = c.finishReason;
      }
      if (d.usageMetadata) u = d.usageMetadata;
    }
    await rec('gemini', model, u.promptTokenCount || 0, (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0));
    if (streamErr) throw new Error('Gemini：' + streamErr.slice(0, 300));
    if (opts.failOnTruncate && isTruncatedFinish(finish)) throw truncatedError('Gemini', finish, { provider: 'gemini' });   // 翻譯：輸出被截斷就算失敗，讓呼叫端把這段切小重做
    if (!out && finish) throw new Error('模型停止：' + finish);
    if (!out) throw new Error('模型沒有回應');
    return { text: out, finish };
  };
  const other = async (prov, parts, opts) => {
    const key = await deps.getKey(env, prov === 'claude' ? 'anthropic' : prov === 'openai' ? 'openai' : prov === 'deepseek' ? 'deepseek' : 'groq');
    const model = prov === 'claude' ? (conf.claudeModel || 'claude-sonnet-5-5') : prov === 'openai' ? (conf.openaiTextModel || DEFAULT_OPENAI_TEXT_MODEL) : prov === 'deepseek' ? DEFAULT_DEEPSEEK_MODEL : (conf.groqTextModel || DEFAULT_GROQ_TEXT_MODEL);
    const req = prov === 'claude' ? claudeRequest(parts, opts, model) : prov === 'openai' ? openaiRequest(parts, opts, model) : prov === 'deepseek' ? deepseekRequest(parts, opts, model) : groqRequest(parts, opts, model);
    const send = async () => {
      try {
        return prov === 'claude'
          ? await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' }, body: JSON.stringify(req) })
          : await fetch(prov === 'openai' ? 'https://api.openai.com/v1/chat/completions' : prov === 'deepseek' ? 'https://api.deepseek.com/chat/completions' : 'https://api.groq.com/openai/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key }, body: JSON.stringify(req) });
      } catch (e) { throw new Error(`連不上 ${PROVIDER_ZH[prov]}：` + (e && e.message || e)); }
    };
    let r = await send();
    let d = await r.json().catch(() => ({}));
    // 1.28.1／1.41.0：模型不接受 temperature（新一代模型已棄用，回 400）——不論哪一家，拿掉再送一次
    if (r.status === 400 && dropUnsupportedSampling(req, d)) {
      r = await send();
      d = await r.json().catch(() => ({}));
    }
    if (!r.ok) {
      const msg = String((d.error && (d.error.message || d.error)) || ('HTTP ' + r.status));
      const retryAfterMs = waitFromHeaders(r.headers);   // Retry-After／額度重置時間（新增：給翻譯的等待用，其他流程照舊）
      if (isQuotaError(prov, r.status, msg)) throw Object.assign(new QuotaError(prov, msg), { status: r.status, retryAfterMs, rawMessage: msg });
      throw Object.assign(new Error(`${PROVIDER_ZH[prov]} ${r.status}：${msg.slice(0, 300)}`), { status: r.status, retryAfterMs });
    }
    const o = prov === 'claude' ? claudeText(d) : prov === 'openai' ? openaiText(d) : prov === 'deepseek' ? deepseekText(d) : groqText(d);
    await rec(prov, d.model || model, o.inTok, o.outTok);
    if (opts.failOnTruncate && isTruncatedFinish(o.finish)) throw truncatedError(PROVIDER_ZH[prov], o.finish, { provider: prov });
    if (!o.text) throw new Error(`${PROVIDER_ZH[prov]} 沒有回應` + (o.finish ? `（${o.finish}）` : ''));
    return { text: o.text, finish: o.finish };
  };
  // 文字工作照管理者設定的順序（預設 Claude → OpenAI → DeepSeek → Gemini → Groq）；額度不足就自動換下一家（背景處理沒人可問）
  const generate = async (parts, opts = {}) => {
    if (!textOnly(parts, opts)) return gemini(parts, opts);
    const keys = { claude: !!(await deps.getKey(env, 'anthropic').catch(() => '')), openai: !!(await deps.getKey(env, 'openai').catch(() => '')), deepseek: !!(await deps.getKey(env, 'deepseek').catch(() => '')), gemini: !!(await deps.getKey(env, 'gemini').catch(() => '')), groq: !!(await deps.getKey(env, 'groq').catch(() => '')) };
    const list = textOrder(conf.textOrder).filter(x => keys[x]);
    if (!list.length) return gemini(parts, opts);
    let lastQuota = null, lastRate = null;
    for (const prov of list) {
      try { return prov === 'gemini' ? await gemini(parts, opts) : await other(prov, parts, opts); }
      catch (e) {
        if (e && e.truncated) throw e;   // 輸出被截斷（只有 failOnTruncate 的翻譯會到這）：換家沒有用，交給呼叫端切小重做
        if (opts.rateAware) {   // 翻譯：每分鐘上限不是「額度用完」——先試下一家，全都在等就把「要等多久」交出去，不要停整條流程
          const cls = classifyAiError(e);
          if (cls.kind === 'rate') { if (!lastRate || cls.waitMs < lastRate.retryAfterMs) lastRate = Object.assign(new Error(`${String(e.rawMessage || e.message).slice(0, 200)}`), { rate: true, status: 429, retryAfterMs: cls.waitMs, provider: prov }); continue; }
        }
        // 額度不足、太忙（429）、伺服器錯誤（5xx）或連不上：換下一家；其他錯誤（例如請求格式）照舊丟出去
        const switchable = e.quota || e.status === 429 || e.status >= 500 || (!e.status && /連不上|逾時|timeout/i.test(e.message || ''));
        if (!switchable || e.fatal) throw e;
        lastQuota = e;
        if (!notes.includes(prov)) notes.push(prov);
      }
    }
    if (lastRate) throw lastRate;   // （只有 rateAware 的翻譯）全都在限速：等重置時間再試
    if (!lastQuota.quota) throw lastQuota;   // 每一家都只是暫時出錯：照一般錯誤處理（會自動重試）
    throw Object.assign(new Error(`${lastQuota.message}；其他 AI 也都額度不足`), { fatal: true });
  };
  return { generate, generateJSON: async (parts, opts = {}) => { const { text } = await generate(parts, { ...opts, json: opts.json || true }); return { data: parseJSONLoose(text) }; } };
}

/* ---------- 用 D1 的段落資料組出共用核心要的「聚會」物件 ---------- */
function buildProject(spec, rows) {
  const p = { type: spec.type, name: spec.name, audio: { chunks: spec.chunks.map(c => ({ ...c })) },
    stages: { raw: [], clean: [], correct: [], para: [] }, corrections: [], quotes: [], flags: {} };
  for (const r of rows) {
    const d = JSON.parse(r.data || '{}');
    for (const st of ['raw', 'clean', 'correct', 'para']) if (d[st] != null) p.stages[st][r.i] = d[st];
    if (d.correction) p.corrections[r.i] = d.correction;
    if (d.quotes) p.quotes.push(...d.quotes);
    Object.assign(p.flags, d.flags || {});
  }
  return p;
}
function chunkData(p, i, keep = {}) {
  const pick = st => (p.stages[st] || [])[i];
  const flags = {};
  for (const k of ['raw' + i, 'clean' + i, 'correct' + i]) if (p.flags[k]) flags[k] = p.flags[k];
  const d = { ...keep, raw: pick('raw'), clean: pick('clean'), correct: pick('correct'), para: pick('para'), flags };
  if (p.corrections[i]) d.correction = p.corrections[i];
  const q = p.quotes.filter(x => x.chunk === i); if (q.length) d.quotes = q;
  for (const k of Object.keys(d)) if (d[k] == null) delete d[k];
  return d;
}
async function saveChunk(env, pid, i, fields) {
  const sets = [], vals = [];
  for (const [k, v] of Object.entries(fields)) { sets.push(`${k} = ?`); vals.push(v != null && typeof v === 'object' ? JSON.stringify(v) : v); }
  sets.push('updated_at = ?'); vals.push(now());
  await env.DB.prepare(`UPDATE pipeline_chunks SET ${sets.join(', ')} WHERE pid = ? AND i = ?`).bind(...vals, pid, i).run();
}
const fatalErr = e => e && (e.fatal || e.status === 401 || e.status === 403 || /金鑰|額度/.test(e.message || ''));
/** 文字整理（去贅字／校正／分段）一次同時做幾段：預設 3（可用環境變數 TEXT_PARALLEL 調 1～6）；有段落在等每分鐘上限冷卻時只做 1 段 */
export const TEXT_PARALLEL = 3;
export function textParallel(env, rows, t) {
  const want = Math.max(1, Math.min(6, Math.floor(Number(env && env.TEXT_PARALLEL)) || TEXT_PARALLEL));
  const cooling = (rows || []).some(r => NEXT[r.stage] && r.retry_at > t && isRateLimitMsg(r.error));
  return cooling ? 1 : want;
}

/* ---------- 一步一步做（在 Durable Object 的 alarm 裏；每次只做一小步，做完存起來再排下一次） ---------- */
export async function runPipeline(env, id, deps) {
  try { return await runPipelineStep(env, id, deps); }
  catch (e) {
    // 沒預料到的錯誤：不要讓背景一直默默重試；連續 3 次就停下來，把真正的原因寫進流程，畫面和 LINE 都看得到
    const msg = String((e && e.message) || e).slice(0, 300);
    try {
      await ensurePipelines(env);
      const pl = await env.DB.prepare('SELECT * FROM pipelines WHERE id = ?').bind(id).first();
      if (!pl || pl.status !== 'running') return {};
      const fails = (Number(pl.fails) || 0) + 1;
      if (fails >= 3) {
        await env.DB.prepare("UPDATE pipelines SET status = 'error', error = ?, fails = ?, updated_at = ?, finished_at = ? WHERE id = ?").bind('後端處理出錯：' + msg, fails, now(), now(), id).run();
        let ab = null;
        try { ab = await absorbPipeline(env, pl, JSON.parse(pl.spec)); } catch { /* 已做好的段落還在流程裏，不影響 */ }
        try { await notify(env, pl, JSON.parse(pl.spec), { kind: 'stop', error: '後端處理出錯：' + msg, tr: ab }); } catch { /* 通知失敗不影響 */ }
        return {};
      }
      await env.DB.prepare('UPDATE pipelines SET fails = ?, error = ?, updated_at = ? WHERE id = ?').bind(fails, '暫時出錯，稍後自動重試：' + msg, now(), id).run();
    } catch { /* D1 也不通：稍後再試 */ }
    return { retryIn: 15000 };
  }
}
async function runPipelineStep(env, id, deps) {
  await ensurePipelines(env);
  const pl = await env.DB.prepare('SELECT * FROM pipelines WHERE id = ?').bind(id).first();
  if (!pl || pl.status !== 'running') return {};
  await env.DB.prepare('UPDATE pipelines SET updated_at = ? WHERE id = ?').bind(now(), id).run();
  const spec = JSON.parse(pl.spec);
  const stop = async msg => {
    await env.DB.prepare("UPDATE pipelines SET status = 'error', error = ?, updated_at = ?, finished_at = ? WHERE id = ?").bind(msg, now(), now(), id).run();
    const ab = await absorbPipeline(env, pl, spec);   // 停下來之前已經做好的段落先寫進聚會
    await notify(env, pl, spec, { kind: 'stop', error: msg, tr: ab });
    return {};
  };
  const c = await deps.getConfig(env);
  if (c.cap > 0 && await deps.monthCost(env) >= c.cap) return stop('本月的總額度已用完，請聯絡管理者。');
  if (spec.translate) return runTranslateStep(env, pl, spec, { deps, conf: c, makeAI, saveChunk, stop, notify });   // 後端翻譯（新增；舊的辨識流程完全不經過這裡）

  let { results: rows } = await env.DB.prepare('SELECT * FROM pipeline_chunks WHERE pid = ? ORDER BY i').bind(id).all();
  let waiting = false;
  // 原檔一條龍：先確定雲端原檔已交給 Gemini（後端自己做），拿到檔案網址才開始各段辨識
  // 真的切段的段落不需要這一步；只有「切不了、兩家都失敗」而退回整檔路線的段落（_noseg）才需要
  const segOn = !!(spec.orig && spec.orig.seg);
  const usesOrig = r => { if (!segOn) return true; try { return !!JSON.parse(r.data || '{}')._noseg; } catch { return false; } };
  // 這一段接下來用哪一家聽：照 segChain 的順序（1.31.0：Scribe → Cloudflare Whisper；Gemini 音訊沒開就不會選 Gemini），
  // 試過的不再試，沒有金鑰（或沒有 Workers AI）的跳過；forced＝使用者自己選的（Gemini 額度用完時改用 OpenAI）只用這一家
  const segProvider = async d => {
    const sg = spec.live || (spec.orig && spec.orig.seg);
    if (!sg) return '';   // Gemini 額度用完而自動改用 OpenAI 的段落（_qfb）：不換第二家
    for (const prov of segChain(sg, spec.type, c)) {
      if ((d._segTried || []).includes(prov)) continue;
      if (await engineReady(env, deps, prov)) return prov;
    }
    return '';
  };
  const gemOn = geminiAudioOn(c);
  let origFile = null;
  if (spec.orig && rows.some(r => r.stage === 'raw' && !r.raw_job && usesOrig(r))) {
    let st = await ingestStatus(env, spec.orig.fileId);
    if (st.status === 'none' || (st.status === 'done' && (!st.file || !st.file.uri))) {
      const file = await env.DB.prepare('SELECT * FROM meeting_files WHERE id = ?').bind(spec.orig.fileId).first();
      if (!file) return stop('雲端原檔不見了（可能已被刪除）');
      st = await startIngest(env, { id: pl.user_id }, file);
    }
    if (st.status === 'error') return stop('把原檔交給 AI 失敗：' + (st.error || '原因不明'));
    if (st.status === 'done' && st.file && st.file.uri) origFile = st.file;
    else waiting = true;
  }

  // 1. 逐字辨識：還沒交辦的交給後端工作（各段同時辨識），已交辦的查結果
  let segN = 0;
  for (const r of rows) {
    if (r.stage !== 'raw' && r.stage !== 'rawwait') continue;
    const d = JSON.parse(r.data || '{}');
    if (r.stage === 'raw') {
      const rs = JSON.parse(r.raw_spec || '{}');
      if (!r.raw_job) {
        if (rs.live) {
          // 邊錄邊傳的小段：這一段本身就是完整的小檔，整段送去辨識；兩家都失敗就標成失敗（整個原檔傳完後可以在網頁上重做）
          const prov = d._noseg ? '' : await segProvider(d);
          if (!prov) {
            const why = (d.flags && d.flags['raw' + r.i]) || '';
            await saveChunk(env, id, r.i, { stage: 'error', error: '逐字辨識失敗：' + (d._segTried && d._segTried.length ? `這一小段兩個辨識引擎都沒有成功${why ? '（' + String(why).slice(0, 120) + '）' : ''}。` : '管理者還沒有設定語音辨識的金鑰。') + '等整個錄音檔上傳完，可以在網頁上重做這一段。' });
            continue;
          }
          const ch = spec.chunks.find(x => x.i === r.i) || {};
          const jid = await createJob(env, pl.user_id, { ...liveJobSpec(spec, ch, rs, prov, c), label: `${pl.label}：${Math.round((ch.start || 0) / 60)} 分起（小段）` });
          d._segTried = [...(d._segTried || []), prov];
          await saveChunk(env, id, r.i, { raw_job: jid, raw_mode: 'seg', data: d });
          waiting = true; continue;
        }
        if (rs.orig) {
          if (segOn && spec.orig.seg.whole) {
            // 整檔 Scribe：還沒交辦的段落一起交一個工作（整個檔只送一次）
            const todo = rows.filter(x => x.stage === 'raw' && !x.raw_job && /"orig"/.test(x.raw_spec || ''));
            const jid = await createJob(env, pl.user_id, { ...wholeJobSpec(spec, todo.map(x => spec.chunks.find(ch => ch.i === x.i) || { i: x.i }), c), label: `${pl.label}：整個檔（Scribe）` });
            for (const x of todo) { await saveChunk(env, id, x.i, { raw_job: jid, raw_mode: 'whole' }); x.raw_job = jid; x.raw_mode = 'whole'; }
            waiting = true; continue;
          }
          if (segOn && !d._noseg) {
            const prov = await segProvider(d);
            if (prov) {
              const ch = spec.chunks.find(x => x.i === r.i) || {};
              const jid = await createJob(env, pl.user_id, { ...segJobSpec(spec, ch, prov, c), label: `${pl.label}：${Math.round((ch.start || 0) / 60)} 分起（切段）`, delay: (segN++) * SEG_STAGGER_MS });
              d._segTried = [...(d._segTried || []), prov];
              await saveChunk(env, id, r.i, { raw_job: jid, raw_mode: 'seg', data: d });
              waiting = true; continue;
            }
            if (spec.orig.seg.forced) return stop('管理者還沒有設定 OpenAI 金鑰，沒辦法改用 OpenAI 辨識。');
            if (!gemOn) {   // Gemini 音訊沒開：不退回整檔路線（那是 Gemini），這一段標成失敗
              await saveChunk(env, id, r.i, { stage: 'error', error: '逐字辨識失敗：管理者還沒有設定語音辨識（ElevenLabs 金鑰或 Cloudflare Workers AI），也沒有開啟 Gemini 音訊。設定好之後可以在網頁上重做這一段。' });
              continue;
            }
            d._noseg = 1;   // 沒有可用的辨識金鑰：這一段改走整檔路線
            await saveChunk(env, id, r.i, { data: d });
          }
          if (!origFile) { waiting = true; continue; }
          const ch = spec.chunks.find(x => x.i === r.i) || {};
          const job = fillTemplate(spec.orig.llm, { uri: origFile.uri, mime: origFile.mime, start: ch.start || 0, dur: ch.dur || 0, clip: !d._noclip });
          const jid = await createJob(env, pl.user_id, { ...job, est: estimateTokens({ audioSec: ch.dur || 0, chars: bodyChars(job.body) }), label: `${pl.label}：${Math.round((ch.start || 0) / 60)} 分起` });
          await saveChunk(env, id, r.i, { raw_job: jid, raw_mode: 'orig' });
          waiting = true; continue;
        }
        if (!(rs.tx || rs.llm)) {
          // 舊版前台送來的空段落（逐字稿是空字串）：直接說清楚，不要讓背景一直出錯
          await saveChunk(env, id, r.i, { stage: 'error', error: '逐字辨識失敗：這一段沒有可辨識的錄音設定（上次的結果是空的）。請在網頁上按「重做」這一段。' });
          continue;
        }
        const mode = rs.tx ? 'tx' : 'llm';
        const jid = await createJob(env, pl.user_id, { ...rs[mode], label: `${pl.label}：第 ${r.i + 1} 段` });
        await saveChunk(env, id, r.i, { raw_job: jid, raw_mode: mode });
        waiting = true; continue;
      }
      const j = await readJob(env, r.raw_job);
      let text = null, failMsg = '', segFlag = '';
      if (!j) failMsg = '後端找不到這段的辨識工作';
      else if (j.status === 'done') {
        if (r.raw_mode === 'tx') {
          try {
            const o = JSON.parse(j.result || '{}');
            text = spec.type === 'meeting' && o.segments && o.segments.length ? o.segments.map(sg => `@${sg.speaker}：${sg.text}`).join('\n') : o.text;
          } catch { text = null; }
          if (!text || !text.trim()) { text = null; failMsg = '專用辨識沒有回傳文字'; }
        } else if (r.raw_mode === 'seg') {
          try { const o = JSON.parse(j.result || '{}'); text = o.text; segFlag = o.flag ? String(o.flag) : ''; } catch { text = null; }   // flag：例如交通會議用備援引擎時「無法分辨發言者」
          if (!text || !String(text).trim()) { text = null; failMsg = '這一段沒有辨識出文字'; }
        } else if (r.raw_mode === 'whole') {
          try { const p = (JSON.parse(j.result || '{}').parts || []).find(x => x.i === r.i); text = p ? p.text : null; } catch { text = null; }
          if (!text || !String(text).trim()) { text = null; failMsg = '這一段沒有辨識出文字（可能是靜音）'; }
        } else text = j.result || '';
      } else if (j.status === 'error') failMsg = j.error || '辨識失敗';
      else if (j.status === 'stalled') {
        if (!d._kicked) { await requeueJob(env, r.raw_job); d._kicked = 1; await saveChunk(env, id, r.i, { data: d }); waiting = true; continue; }
        failMsg = '後端辨識卡住了';
      } else { waiting = true; continue; }

      if (r.raw_mode === 'seg' && d._qfb) {
        // Gemini 額度用完、自動改用 OpenAI 的段落：不再退回 Gemini（退回也是額度不足）
        const ch = spec.chunks.find(x => x.i === r.i) || {};
        const why = text == null ? failMsg : looksBroken(text, ch.dur);
        if (text == null) {
          if (/金鑰|額度/.test(failMsg)) return stop('Gemini 額度已用完，自動改用 OpenAI 也不行：' + failMsg.slice(0, 200));
          if (/^切段失敗/.test(failMsg)) return stop('Gemini 額度已用完；這個錄音檔不能由後端切成小段，沒辦法自動改用 OpenAI（' + failMsg.slice(0, 120) + '）。請等 Gemini 額度恢復後再試。');
          await saveChunk(env, id, r.i, { stage: 'error', error: '逐字辨識失敗（Gemini 額度用完，改用 OpenAI 也沒有成功）：' + failMsg.slice(0, 240) });
          continue;
        }
        if (why) d.flags = { ...(d.flags || {}), ['raw' + r.i]: `這一段改用 OpenAI 辨識後${why}，請在網頁上聽一下這段` };
      } else if (r.raw_mode === 'seg') {
        const ch = spec.chunks.find(x => x.i === r.i) || {};
        const why = text == null ? failMsg : looksBroken(text, ch.dur);
        // 使用者選了只用 OpenAI：金鑰或額度問題換段也沒用，停下來說清楚
        if (text == null && spec.orig && spec.orig.seg && spec.orig.seg.forced && /金鑰|額度/.test(failMsg)) return stop(failMsg);
        if (why) {
          // 失敗或結果異常：換另一家再聽一次；兩家都失敗（或這個檔根本切不了）就退回原本的整檔路線
          const next = text == null && /^切段失敗/.test(failMsg) ? '' : await segProvider(d);
          if (next || text == null) {
            if (!next && !rs.live && !gemOn) {
              // 1.31.0：Gemini 音訊沒開，不能退回整檔路線（那是 Gemini 聽整個檔）：這一段標成失敗，可以在網頁上重做
              await saveChunk(env, id, r.i, { stage: 'error', error: `逐字辨識失敗：這一小段兩個辨識引擎都沒有成功（${String(why).slice(0, 120)}）。可以在網頁上重做這一段。`, data: d });
              continue;
            }
            if (!next) d._noseg = 1;
            delete d._kicked;
            d.flags = { ...(d.flags || {}), ['raw' + r.i]: next ? `這一段第一次辨識${text == null ? '失敗' : '結果異常'}（${String(why).slice(0, 80)}），已自動換另一個辨識引擎重聽` : rs.live ? `這一小段辨識失敗（${String(why).slice(0, 80)}）` : `這一段切段辨識失敗（${String(why).slice(0, 80)}），已改用整檔方式重聽` };
            await saveChunk(env, id, r.i, { raw_job: null, raw_mode: null, data: d });
            waiting = true; continue;
          }
          d.flags = { ...(d.flags || {}), ['raw' + r.i]: `這一段換過辨識引擎後仍${why}，請在網頁上聽一下這段` };
        }
      }
      if (r.raw_mode === 'whole') {
        // 整檔 Scribe：沒有別家可以換（Cloudflare Whisper 一次只收 25MB），失敗就標這一段，可以在網頁上重做
        const ch = spec.chunks.find(x => x.i === r.i) || {};
        if (text == null) { await saveChunk(env, id, r.i, { stage: 'error', error: '逐字辨識失敗（整個檔送 ElevenLabs Scribe）：' + failMsg.slice(0, 240) + '。可以在網頁上重做這一段。' }); continue; }
        const why = looksBroken(text, ch.dur);
        if (why) d.flags = { ...(d.flags || {}), ['raw' + r.i]: `這一段${why}，請在網頁上聽一下這段` };
      }
      if (r.raw_mode === 'orig') {
        const ch = spec.chunks.find(x => x.i === r.i) || {};
        const why = text == null ? failMsg : looksBroken(text, ch.dur);
        if (why && !/金鑰|額度/.test(why) && !d._retried) {
          // 第一次結果不好（失敗、幾乎沒字或重複迴圈）：換另一種方式再聽一次（有剪輯 ↔ 只用提示詞限定時間）
          d._retried = 1; d._noclip = d._noclip ? 0 : 1; delete d._kicked;
          d.flags = { ...(d.flags || {}), ['raw' + r.i]: `這一段第一次辨識${text == null ? '失敗' : '結果異常'}（${String(why).slice(0, 80)}），已自動重聽一次` };
          await saveChunk(env, id, r.i, { raw_job: null, data: d });
          waiting = true; continue;
        }
        if (why && text != null) d.flags = { ...(d.flags || {}), ['raw' + r.i]: `這一段重聽後仍${why}，請在網頁上聽一下這段` };
      }
      if (text == null) {
        // 1.23.0：整檔路線的 Gemini 額度用完（例如 Google 的每月花費上限）→ 有 OpenAI 金鑰就這一段自動改用 OpenAI 切段辨識，
        // 不必整條停下來。交通會議不自動換（OpenAI 不分辨發言者），停下來讓使用者在畫面上自己選。
        if (r.raw_mode === 'orig' && isGeminiQuotaMsg(failMsg) && !d._qfb && !(d._segTried || []).includes('openai') && spec.type !== 'meeting' && env.FILES && await deps.getKey(env, 'openai').catch(() => '')) {
          const ch = spec.chunks.find(x => x.i === r.i) || {};
          const jid = await createJob(env, pl.user_id, { ...segJobSpec(spec, ch, 'openai', c), label: `${pl.label}：${Math.round((ch.start || 0) / 60)} 分起（改用 OpenAI）` });
          d._qfb = 1; delete d._kicked;
          d.flags = { ...(d.flags || {}), ['raw' + r.i]: 'Gemini 額度已用完，這一段已自動改用 OpenAI（gpt-transcribe）辨識' };
          await saveChunk(env, id, r.i, { raw_job: jid, raw_mode: 'seg', data: d });
          waiting = true; continue;
        }
        if (/金鑰|額度/.test(failMsg)) return stop(failMsg);
        if (r.raw_mode === 'tx' && rs.llm) {
          // 專用辨識失敗：這一段改用 Gemini 聽寫（和前台一樣）
          const why = /token count exceeds|too (long|large)|exceeds the maximum/i.test(failMsg) ? '這一段錄音太長，超過專用辨識一次能聽的長度' : failMsg.slice(0, 80);
          d.flags = { ...(d.flags || {}), ['raw' + r.i]: `這一段改用 ${rs.llm.model} 聽寫（專用辨識失敗：${why}）` };
          delete d._kicked;
          const jid = await createJob(env, pl.user_id, { ...rs.llm, label: `${pl.label}：第 ${r.i + 1} 段（聽寫）` });
          await saveChunk(env, id, r.i, { raw_job: jid, raw_mode: 'llm', data: d });
          waiting = true; continue;
        }
        await saveChunk(env, id, r.i, { stage: 'error', error: '逐字辨識失敗：' + failMsg.slice(0, 300) });
        continue;
      }
      if (segFlag) { const k = 'raw' + r.i, old = (d.flags || {})[k]; d.flags = { ...(d.flags || {}), [k]: old && !old.includes(segFlag) ? `${old}；${segFlag}` : old || segFlag }; }
      delete d._kicked; delete d._retried; delete d._noclip; delete d._segTried; delete d._noseg; delete d._qfb;
      d._rawText = text;
      await saveChunk(env, id, r.i, { stage: 'rawwait', data: d });
    }
  }
  // 辨識好的段落：上一段也好了才整理（要去掉和上一段重疊的開頭）
  ({ results: rows } = await env.DB.prepare('SELECT * FROM pipeline_chunks WHERE pid = ? ORDER BY i').bind(id).all());
  {
    const p = buildProject(spec, rows);
    for (const r of rows) {
      if (r.stage !== 'rawwait') continue;
      const ch = spec.chunks.find(x => x.i === r.i) || {};
      const prev = rows.find(x => x.i === r.i - 1);
      if (ch.overlap && prev && (prev.stage === 'raw' || prev.stage === 'rawwait')) continue; // 等上一段
      const d = JSON.parse(r.data || '{}');
      finishRaw(p, r.i, d._rawText || '');
      delete d._rawText;
      await saveChunk(env, id, r.i, { stage: firstTextStage(spec), data: chunkData(p, r.i, { flags: d.flags }) });   // 1.30.0：只轉寫＝辨識完這段就算做完；不去贅字＝直接進校正
    }
  }

  // 2. 去贅字 → 校正 → 分段：各段互不相干，所以一次同時做幾段（每段做它的下一步），不再一段一段排隊。
  //    每段 4 次 AI 呼叫（去贅字、找經文、校正、分段）。原本全部排成一條，辨識一次回來很多段時（Tier 2、重做多段、
  //    已有逐字稿只重做整理）文字整理就落後很多；同時做 3 段，這部分約剩三分之一。Tier 1 下瓶頸仍是「每分鐘聽 1 段」。
  //    有段落正在等「每分鐘上限」冷卻時退回一次一段，避免一起衝又一起被擋。
  ({ results: rows } = await env.DB.prepare('SELECT * FROM pipeline_chunks WHERE pid = ? ORDER BY i').bind(id).all());
  const ready = rows.filter(r => NEXT[r.stage] && r.retry_at <= now());
  if (ready.length) {
    const batch = ready.slice(0, textParallel(env, rows, now()));
    const runOne = async todo => {
      const p = buildProject(spec, rows);   // 每段各用一份（校正會改寫 p.quotes，不能共用）
      const quotaNotes = [];
      const ai = makeAI(env, deps, pl, `${todo.i}:${todo.stage}`, c, quotaNotes);
      const fn = { clean: coreClean, correct: coreCorrect, para: corePara }[todo.stage];
      try {
        await fn(p, todo.i, { ai, cfg: spec.cfg, attempt: todo.attempts });
        const prevNote = JSON.parse(todo.data || '{}').aiNote || [];
        const aiNote = [...new Set([...prevNote, ...quotaNotes])];
        await saveChunk(env, id, todo.i, { stage: NEXT[todo.stage], data: { ...chunkData(p, todo.i), ...(aiNote.length ? { aiNote } : {}) }, attempts: 0, error: null, retry_at: 0 });
      } catch (e) {
        if (fatalErr(e)) return String(e.message || e);
        const attempts = todo.attempts + 1;
        if (attempts >= maxTriesFor(e && e.message)) await saveChunk(env, id, todo.i, { stage: 'error', error: `${{ clean: '去贅字', correct: '校正', para: '分段' }[todo.stage]}失敗：${String(e.message || e).slice(0, 300)}`, attempts });
        else await saveChunk(env, id, todo.i, { attempts, error: String(e.message || e).slice(0, 300), retry_at: now() + retryDelayMs(e && e.message, attempts) });
      }
      return '';
    };
    const fatal = (await Promise.all(batch.map(runOne))).find(Boolean);
    if (fatal) return stop(fatal);   // 金鑰錯誤、所有 AI 額度都用完：停整條（已做好的段落都已存檔）
    return { retryIn: 300 };
  }
  if (rows.some(r => NEXT[r.stage])) return { retryIn: 5000 }; // 有段落在等重試

  // 邊錄邊傳、還在錄：目前收到的都做完了就先睡，下一段傳到（或按結束）時會再被叫醒；不收尾、不通知
  if (spec.live && spec.live.open && rows.every(r => r.stage === 'done' || r.stage === 'error')) return {};
  // 3. 全部做完（或失敗）：收尾、通知。「真的有文字」才算做完；只處理了整篇的一部分時不發「完成」
  if (rows.every(r => r.stage === 'done' || r.stage === 'error')) {
    const fin = judgeFinish(spec, rows);
    // 整篇每一段都有文字：接著自動核對宣讀的書報（前台勾了才做；一次一處，做完才收尾、發 LINE，所以只會有一封通知）
    let quote = null;
    if (fin.kind === 'complete' && spec.cfg && spec.cfg.autoQuotes) {
      const qa = await autoQuoteStep(env, id, spec, rows, deps);
      if (qa.more) return { retryIn: 600 };
      quote = qa.summary;
    }
    // 先把結果寫進聚會，再發通知：收到 LINE 時，不管用哪個瀏覽器開都已經看得到
    const ab = await absorbPipeline(env, pl, spec);
    const keptSegs = ab && Array.isArray(ab.kept) ? [...new Set(ab.kept.map(k => k.i))].sort((x, y) => x - y) : [];   // 使用者手改過、沒有被這次結果換掉的段落
    await env.DB.prepare('UPDATE pipelines SET status = ?, error = ?, updated_at = ?, finished_at = ? WHERE id = ?')
      .bind(fin.status, fin.badIdx.length ? `${fin.badIdx.length} 段失敗` : null, now(), now(), id).run();
    await notify(env, pl, spec, { kind: fin.kind, badIdx: fin.badIdx, n: rows.length, quote, keptSegs });
    return {};
  }
  return { retryIn: waiting ? 8000 : 2000 };
}

/** 做完用 LINE 通知（用 LINE 登入過的人才有；官方帳號要先加好友） */
async function notify(env, pl, spec, { kind = 'complete', badIdx = [], n = pl.n, error = '', quote = null, keptSegs = [], tr = null } = {}) {
  // 每條流程只通知一次：先搶到「通知權」（notify 還是空的才搶得到），搶不到代表已經通知過
  const claim = await env.DB.prepare("UPDATE pipelines SET notify = ? WHERE id = ? AND notify IS NULL").bind(JSON.stringify({ pending: true, kind, at: now() }), pl.id).run();
  if (claim && claim.meta && claim.meta.changes === 0) return;
  // 只處理了整篇的一部分（例如誤錄的短檔、只重做某一段）：不發「逐字稿完成」，只記錄
  if (kind === 'partial' && !(spec && spec.translate)) {
    await env.DB.prepare('UPDATE pipelines SET notify = ? WHERE id = ?').bind(JSON.stringify({ ok: false, skipped: 'partial', kind, at: now() }), pl.id).run();
    return;
  }
  let res;
  let switched = [];
  try {
    const { results } = await env.DB.prepare('SELECT data FROM pipeline_chunks WHERE pid = ?').bind(pl.id).all();
    for (const r of results) { try { switched.push(...(JSON.parse(r.data || '{}').aiNote || [])); } catch {} }
    switched = [...new Set(switched)].map(x => PROVIDER_ZH[x] || x);
  } catch {}
  try {
    const idn = await env.DB.prepare("SELECT sub FROM identities WHERE user_id = ? AND provider = 'line' LIMIT 1").bind(pl.user_id).first();
    if (!idn) res = { ok: false, error: '沒有用 LINE 登入過，無法用 LINE 通知' };
    else {
      const link = notifyLink(env, spec);
      const text = spec && spec.translate
        ? translateNotifyText({ kind, label: pl.label, n, badIdx, error, switched, link, dir: spec.translate.dir, inMeeting: !!(tr && tr.inMeeting), keptUnits: (tr && tr.kept) || [] })   // 後端翻譯：寫法和逐字稿通知一致
        : notifyText({ kind, label: pl.label, spec, n, badIdx, error, switched, link, quote, keptSegs });
      res = await pushLine(env, idn.sub, text);
    }
  } catch (e) { res = { ok: false, error: String(e && e.message || e).slice(0, 180) }; }
  await env.DB.prepare('UPDATE pipelines SET notify = ? WHERE id = ?').bind(JSON.stringify({ ...res, kind, at: now(), ...(quote ? { quote } : {}) }), pl.id).run();
}

/** 排程：清掉 7 天前的流程；太久沒動的叫醒 */
export async function sweepPipelines(env) {
  await ensurePipelines(env);
  const old = now() - KEEP_MS;
  try {   // 邊錄邊傳的小段放在 R2，跟著過期的流程一起清
    const { results: lv } = await env.DB.prepare("SELECT id, n FROM pipelines WHERE created_at < ? AND spec LIKE '%\"live\":%' LIMIT 50").bind(old).all();
    for (const r of lv || []) await removeLiveObjects(env, r.id, r.n);
  } catch { /* 下次排程再清 */ }
  await env.DB.batch([
    env.DB.prepare('DELETE FROM pipeline_chunks WHERE pid IN (SELECT id FROM pipelines WHERE created_at < ?)').bind(old),
    env.DB.prepare('DELETE FROM pipelines WHERE created_at < ?').bind(old),
  ]);
  const { results } = await env.DB.prepare("SELECT id FROM pipelines WHERE status = 'running' AND updated_at < ? LIMIT 50").bind(now() - 2 * 60 * 1000).all();
  for (const r of results) { try { await kick(env, r.id); } catch {} }
}
export { STALL_MS };
