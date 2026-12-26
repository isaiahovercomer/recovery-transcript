// 主恢復信息逐字稿與會議記錄生成器：後端（Cloudflare Worker）
// - Google／LINE 登入，同一人可綁定兩種帳號；管理者核准後才能使用
// - 金鑰（Gemini、Groq、OpenAI、Claude）只存在這裏，用 MASTER_KEY 加密；前台拿不到
// - 轉送 API 請求並記錄用量；超過全體每月總上限就暫停
import { json, err } from './http.js';
import { handleLessons, isReviewer } from './lessons.js';
import { encrypt, decrypt, getSetting, setSetting } from './secrets.js';
import { handleMeetings, handleAdminMeetings, cleanupUploads } from './meetings.js';
import { handlePublicPages, handlePageWrite, handleAdminPages } from './pages.js';
import { handleIngest } from './ingest.js';
import { handleQuoteSearch } from './quote-search.js';
import { handleJobs, sweepJobs, makeJobRunner } from './jobs.js';
import { handlePipelines, runPipeline, sweepPipelines } from './pipeline.js';
import { runGeminiIngest, sweepGeminiFiles } from './orig-audio.js';
import { handleAdminLab, runLab, sweepLab } from './lab.js';
import { handleLearnJobs, runLearnJob, sweepLearnJobs } from './learn-job.js';
import { lineOfficial, notifyPublicState, saveNotifySettings, sendTestNotice, schedulePendingNotice, sendAdminNotice, pushLine, adminUrl, lineQuota } from './notify.js';
import { sweepSelfCheck, handleAdminSelfCheck, lastSelfCheck } from './selfcheck.js';
import { proxyTranscribe, STT_NEW } from './openai-stt.js';
import { handleSttTranscribe } from './stt-proxy.js';
import { priceFor } from './pricing.js';
import { wantsStream, withStreamUsage, teeAndBill } from './stream-usage.js';
import { handleTemplates, handleAdminTemplates, injectTemplateExamples } from './templates.js';
import { claudeAcceptsTemperature } from '../../js/ai-chain.js';

export const VERSION = '1.41.0';

const GEMINI = 'https://generativelanguage.googleapis.com';
const GROQ = 'https://api.groq.com/openai/v1';
const OPENAI = 'https://api.openai.com/v1';
const XAI = 'https://api.x.ai/v1';
const DEEPSEEK = 'https://api.deepseek.com';
const CLAUDE = 'https://api.anthropic.com';
const SESSION_DAYS = 60;

const DEFAULT_CONFIG = {
  models: { ocr: 'gemini-4-neon', transcribe: 'gemini-3.5-transcribe', light: 'gemini-4-hydrogen', analyze: 'gemini-4-neon' },
  // 網頁「裝置端」辨識（瀏覽器切好的小段）：scribe（1.32.0 預設：經 POST /stt/transcribe，ElevenLabs Scribe 為主、Cloudflare Whisper 備援）
  // | transcribe | llm（Gemini）| groq | openai | xai（管理者手動選用，照舊）
  engine: 'scribe',
  groqModel: 'whisper-large-v3',
  openaiModel: 'gpt-transcribe',   // 舊路線（裝置上切好的小段）用的 OpenAI 辨識模型；停用中的舊名稱（gpt-4o-transcribe 等）在 openai-stt.js 一律當成 gpt-transcribe
  // 真的切段（後端從雲端原檔無損切出小段再辨識）：scribe（1.31.0 預設：ElevenLabs Scribe 為主、Cloudflare Whisper 備援）
  // | openai（gpt-transcribe 為主、Gemini 備援）| gemini（Gemini 內嵌音訊為主、OpenAI 備援）| off（整個原檔交給 Gemini；Gemini 音訊沒開時照 scribe 做）
  segMode: 'scribe',
  geminiAudio: false,              // 1.31.0：Gemini 聽音訊（每小時約 8 美元）要管理者明確打開；關閉時後端辨識完全不會用 Gemini 聽錄音
  legacyDirectFallback: false,     // 1.32.0：網頁辨識 Scribe／Cloudflare 都失敗時，是否再試 OpenAI 語音／Grok 語音（手動備援，預設關）
  segOpenaiModel: 'gpt-transcribe',
  liveMode: 'off',                 // 邊錄邊傳（錄音每 5 分鐘一小段，錄好就傳、傳到就辨識）：off | admin（只有管理者，實機測試用）| all
  geminiTier: '1',                 // Gemini 方案：'1'（每分鐘 10000 輸入 token：每段最長 3.5 分鐘、錯開送出）| '2'（Tier 2 以上：每段最長 10 分鐘、不事先限速）
  claudeModel: 'claude-sonnet-5-5',
  openaiTextModel: 'gpt-6.2-sol',   // OpenAI 文字工作（校正、翻譯、標註…）用的模型
  textOrder: 'claude,openai,gemini',   // 文字工作（去贅字、校正、分段、歸納…）先用哪一家；額度不足就換下一家
  groqTextModel: 'openai/gpt-oss-120b',
  quoteEngine: 'auto',             // auto | claude | gemini
  quoteDomains: 'lsmchinese.org\nbibleread.online\nbibletool.online\nministrybooks.org\nlogos-rhema.com',
  sharedVocab: '',                 // 管理者共用詞彙（每行一個），套用到所有使用者
  cap: 30,                         // 全體每月總上限（美元）；0 = 不限制
  // 價格：美元／每百萬 tokens；webSearch：美元／每千次搜尋
  prices: {
    'gemini-4-neon': { in: 3, out: 15 },
    'gemini-4-hydrogen': { in: 1.5, out: 7.5 },
    'gemini-3.5-transcribe': { in: 1, out: 4 },
    'gemini-3.8-flash': { in: 0.75, out: 3.75 },
    'gemini-3.5-flash-lite': { in: 0.1, out: 0.4 },
    'claude-sonnet-5-5': { in: 3, out: 15, webSearch: 10 },
    'openai/gpt-oss-120b': { in: 0.15, out: 0.6 },
    'whisper-large-v3': { in: 0, out: 0 },
    'whisper-large-v3-turbo': { in: 0, out: 0 },
    // OpenAI 語音辨識：美元／每百萬 tokens（音訊 token 計價，估計值）
    'gpt-4o-transcribe': { in: 6, out: 10 },
    'gpt-4o-mini-transcribe': { in: 3, out: 5 },
    // gpt-transcribe 依錄音長度計費（每分鐘 0.0045 美元）：用量的 in_tokens 記「秒數」，所以這裏是「每百萬秒」＝ 0.0045 ÷ 60 × 1e6
    'gpt-transcribe': { in: 75, out: 0 },
    // 1.31.0：ElevenLabs Scribe v3 每小時約 0.20 美元 → 每百萬秒 0.20 ÷ 3600 × 1e6（帶 keyterms 會多收 20%，這裏不另加，月底以 ElevenLabs 帳單為準）
    'scribe_v3': { in: 55.56, out: 0 },
    // 1.39.4：Deepgram Nova-3 依秒數記，約每分鐘 0.0077 美元（估計值，以 Deepgram 帳單為準）→ 每百萬秒 0.0077 ÷ 60 × 1e6
    'deepgram-nova-3': { in: 128.3, out: 0 },
    // Cloudflare Workers AI Whisper 每小時約 0.031 美元 → 每百萬秒 0.031 ÷ 3600 × 1e6（和上面 Groq 的 whisper-large-v3-turbo 分開）
    'cf-whisper-large-v3-turbo': { in: 8.61, out: 0 },
    'gpt-6.2-astra': { in: 8, out: 40 },   // OpenAI 文字模型（估計值）
    'gpt-6.2-sol': { in: 2, out: 10 },
    'deepseek-chat': { in: 0.3, out: 1.2 },   // DeepSeek 文字備援（估計值）
    'deepseek-flash': { in: 0.3, out: 1.2 },  // DeepSeek 實際回報的模型名（官方價：輸入未命中快取 0.3、輸出 1.2 USD／百萬 token）
    'grok-voice-transcribe-2.0': { in: 0, out: 0 },   // xAI 語音辨識按錄音時間計價，這裡只記次數與時間，不估費用
  },
};

/* ---------------- 共用 ---------------- */
const now = () => Date.now();
// 以台北時間計算月份
const monthKey = (t = now()) => new Date(t + 8 * 3600e3).toISOString().slice(0, 7);
const rid = (n = 24) => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');

function cors(env, req) {
  const origin = req.headers.get('Origin') || '';
  const allow = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  const ok = allow.includes(origin);
  return {
    'Access-Control-Allow-Origin': ok ? origin : allow[0] || '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, content-type, x-file-name, x-file-kind, x-goog-upload-protocol, x-goog-upload-command, x-goog-upload-header-content-length, x-goog-upload-header-content-type, x-goog-upload-offset, anthropic-version, anthropic-beta',
    'Access-Control-Expose-Headers': 'x-goog-upload-url, x-goog-upload-status, x-goog-upload-size-received, retry-after, x-ratelimit-reset-tokens, x-ratelimit-reset-requests, anthropic-ratelimit-tokens-reset, anthropic-ratelimit-input-tokens-reset, anthropic-ratelimit-output-tokens-reset, anthropic-ratelimit-requests-reset',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}
/* ---------------- 設定與金鑰 ---------------- */
/** 在既有清單後追加缺少的網域，不刪也不重排已有項目。 */
export function ensureQuoteDomain(list, domain = 'logos-rhema.com') {
  const parts = String(list || '').split(/[\s,，、]+/).map(s => s.trim()).filter(Boolean);
  const host = x => x.replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase();
  if (!parts.some(p => host(p) === domain)) parts.push(domain);
  return parts.join('\n');
}

function configFrom(v) {
  const c = v ? JSON.parse(v) : {};
  const cfg = { ...DEFAULT_CONFIG, ...c, models: { ...DEFAULT_CONFIG.models, ...(c.models || {}) }, prices: { ...DEFAULT_CONFIG.prices, ...(c.prices || {}) } };
  cfg.quoteDomains = ensureQuoteDomain(cfg.quoteDomains);
  return cfg;
}
async function getConfig(env) {
  return configFrom(await getSetting(env, 'config'));
}
const KEY_NAMES = ['gemini', 'groq', 'anthropic', 'openai', 'xai', 'deepseek', 'deepgram'];
async function getKey(env, name) {
  // 1.31.0：ElevenLabs 金鑰只放在 Worker secret（wrangler secret put ELEVENLABS_API_KEY），不存 D1、不回傳給前台
  if (name === 'elevenlabs') return String((env && env.ELEVENLABS_API_KEY) || '').trim();
  if (name === 'deepgram' && env && env.DEEPGRAM_API_KEY) return String(env.DEEPGRAM_API_KEY).trim();   // 1.39.4：Deepgram 金鑰可放 Worker secret，或在後台貼（存 D1）
  const v = await getSetting(env, 'key:' + name);
  return v ? decrypt(env, v) : '';
}

/* ---------------- 使用者與登入 ---------------- */
async function verifyGoogle(env, token) {
  const r = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(token));
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.aud !== env.GOOGLE_CLIENT_ID) throw new Error('Google 登入驗證失敗');
  if (d.email && String(d.email_verified) !== 'true') throw new Error('Google 帳號的 email 尚未驗證');
  return { provider: 'google', sub: d.sub, email: d.email || '', name: d.name || d.email || 'Google 使用者', picture: d.picture || '' };
}
async function verifyLine(env, token) {
  const r = await fetch('https://api.line.me/oauth2/v2.1/verify', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ id_token: token, client_id: env.LINE_CHANNEL_ID }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.sub) throw new Error('LINE 登入驗證失敗：' + (d.error_description || r.status));
  return { provider: 'line', sub: d.sub, email: d.email || '', name: d.name || 'LINE 使用者', picture: d.picture || '' };
}
const isAdminEmail = (env, email) => !!email && (env.ADMIN_EMAILS || '').toLowerCase().split(',').map(s => s.trim()).includes(email.toLowerCase());

async function sessionUser(env, req) {
  const m = (req.headers.get('Authorization') || '').match(/^Bearer\s+(\S+)/);
  if (!m) return null;
  const row = await env.DB.prepare('SELECT u.*, s.expires_at AS s_exp FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > ?').bind(m[1], now()).first();
  if (!row) return null;
  // 有在用就自動延長：剩不到 45 天時延回 60 天（60 天內用過一次就不用重新登入）
  if (row.s_exp - now() < 45 * 864e5) {
    try { await env.DB.prepare('UPDATE sessions SET expires_at = ? WHERE token = ?').bind(now() + SESSION_DAYS * 864e5, m[1]).run(); } catch {}
  }
  delete row.s_exp;
  return row;
}
async function identitiesOf(env, uid) {
  const { results } = await env.DB.prepare('SELECT provider, email, name, picture FROM identities WHERE user_id = ? ORDER BY created_at').bind(uid).all();
  return results;
}

/** 把 from 這個使用者併入 into（帳號綁定時兩邊原本各是一個人） */
async function mergeUsers(env, intoId, fromId) {
  const a = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(intoId).first();
  const b = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(fromId).first();
  if (!a || !b) return;
  const role = a.role === 'admin' || b.role === 'admin' ? 'admin' : 'user';
  const status = a.status === 'disabled' || b.status === 'disabled' ? 'disabled'
    : a.status === 'approved' || b.status === 'approved' ? 'approved' : 'pending';
  const note = [a.note, b.note].filter(Boolean).join('；');
  await env.DB.batch([
    env.DB.prepare('UPDATE identities SET user_id = ? WHERE user_id = ?').bind(intoId, fromId),
    env.DB.prepare('UPDATE usage SET user_id = ? WHERE user_id = ?').bind(intoId, fromId),
    env.DB.prepare('UPDATE sessions SET user_id = ? WHERE user_id = ?').bind(intoId, fromId),
    env.DB.prepare('UPDATE users SET role = ?, status = ?, note = ?, created_at = MIN(created_at, ?) WHERE id = ?').bind(role, status, note, b.created_at || now(), intoId),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(fromId),
  ]);
  for (const sql of [
    'UPDATE meetings SET owner_id = ? WHERE owner_id = ?',
    'UPDATE meeting_files SET uploader_id = ? WHERE uploader_id = ?',
    'UPDATE meeting_uploads SET uploader_id = ? WHERE uploader_id = ?',
    // 1.26.1：會議記錄範本、定稿範例、後端工作（辨識、流程）也一起搬過來；以前合併帳號後這些會變成「找不到」
    'UPDATE minute_templates SET owner_id = ? WHERE owner_id = ?',
    'UPDATE minute_examples SET owner_id = ? WHERE owner_id = ?',
    'UPDATE jobs SET user_id = ? WHERE user_id = ?',
    'UPDATE pipelines SET user_id = ? WHERE user_id = ?',
    'UPDATE gemini_files SET user_id = ? WHERE user_id = ?',   // 1.29.1：原檔交給 Gemini 的紀錄也搬過來
  ]) {
    try { await env.DB.prepare(sql).bind(intoId, fromId).run(); }
    catch (e) { if (!/no such table/i.test(String(e && e.message || e))) throw e; }
  }
}

async function login(env, req, body, ctx) {
  const id = body.provider === 'google' ? await verifyGoogle(env, body.token)
    : body.provider === 'line' ? await verifyLine(env, body.token)
    : (() => { throw new Error('不支援的登入方式'); })();
  const existing = await env.DB.prepare('SELECT user_id FROM identities WHERE provider = ? AND sub = ?').bind(id.provider, id.sub).first();
  const current = body.link ? await sessionUser(env, req) : null;
  let uid;
  let createdPending = null;
  if (current) {
    // 綁定：把這個登入方式接到目前的使用者
    uid = current.id;
    if (!existing) {
      await env.DB.prepare('INSERT INTO identities (provider, sub, user_id, email, name, picture, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(id.provider, id.sub, uid, id.email, id.name, id.picture, now()).run();
    } else if (existing.user_id !== uid) {
      await mergeUsers(env, uid, existing.user_id);
    }
  } else if (existing) {
    uid = existing.user_id;
    await env.DB.prepare('UPDATE identities SET email = ?, name = ?, picture = ? WHERE provider = ? AND sub = ?')
      .bind(id.email, id.name, id.picture, id.provider, id.sub).run();
  } else {
    uid = rid(12);
    const admin = isAdminEmail(env, id.email);
    await env.DB.batch([
      env.DB.prepare('INSERT INTO users (id, name, picture, status, role, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(uid, id.name, id.picture, admin ? 'approved' : 'pending', admin ? 'admin' : 'user', now(), now()),
      env.DB.prepare('INSERT INTO identities (provider, sub, user_id, email, name, picture, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(id.provider, id.sub, uid, id.email, id.name, id.picture, now()),
    ]);
    if (!admin) createdPending = { uid, name: id.name, email: id.email, provider: id.provider, at: now() };
  }
  // 管理者 email 登入時一律確保是管理者
  if (isAdminEmail(env, id.email)) await env.DB.prepare("UPDATE users SET role = 'admin', status = 'approved' WHERE id = ?").bind(uid).run();
  let token = null;
  if (!current) {
    token = rid(32);
    await env.DB.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').bind(token, uid, now() + SESSION_DAYS * 864e5).run();
  }
  const result = { token, me: await meOf(env, uid) };
  if (createdPending) schedulePendingNotice(ctx, env, createdPending);
  return result;
}

async function monthCost(env, month = monthKey()) {
  const r = await env.DB.prepare('SELECT COALESCE(SUM(cost), 0) AS c FROM usage WHERE month = ?').bind(month).first();
  return r ? r.c : 0;
}

async function meOf(env, uid) {
  // 1.30.1：D1 主庫在美東，台灣使用者的 Worker 每次查詢都要跨洋（約 0.2 秒）。以前這裏循序查 13 次；
  // 改成一次 batch 送出（同一趟來回），結果與以前相同。
  const keyNames = KEY_NAMES.map(k => 'key:' + k);
  const [uRes, , idRes, setRes, costRes] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(uid),
    env.DB.prepare('UPDATE users SET last_seen = ? WHERE id = ?').bind(now(), uid),
    env.DB.prepare('SELECT provider, email, name, picture FROM identities WHERE user_id = ? ORDER BY created_at').bind(uid),
    env.DB.prepare(`SELECT k, v FROM settings WHERE k IN ('config', ${keyNames.map(() => '?').join(',')})`).bind(...keyNames),
    env.DB.prepare('SELECT COALESCE(SUM(cost), 0) AS c FROM usage WHERE month = ?').bind(monthKey()),
  ]);
  const u = (uRes.results || [])[0];
  if (!u) return null;
  const out = { id: u.id, name: u.name, picture: u.picture, status: u.status, role: u.role, identities: idRes.results || [] };
  if (u.status === 'approved') {
    const st = new Map((setRes.results || []).map(r => [r.k, r.v]));
    const c = configFrom(st.get('config') || null);
    const have = {};
    for (const k of KEY_NAMES) have[k] = !!st.get('key:' + k);
    const spent = (costRes.results || [])[0] ? costRes.results[0].c : 0;
    out.config = { models: c.models, engine: c.engine, groqModel: c.groqModel, openaiModel: c.openaiModel, openaiTextModel: c.openaiTextModel, geminiTier: c.geminiTier, claudeModel: c.claudeModel, textOrder: c.textOrder, groqTextModel: c.groqTextModel, quoteEngine: c.quoteEngine, quoteDomains: c.quoteDomains, sharedVocab: c.sharedVocab, geminiAudio: c.geminiAudio === true, legacyDirectFallback: c.legacyDirectFallback === true, live: c.liveMode === 'all' || (c.liveMode === 'admin' && u.role === 'admin'), have };
    out.canReview = u.role === 'admin' || await isReviewer(env, u);   // 0.48.4：可以在前台確認翻譯學習的差異
    out.quota = { paused: c.cap > 0 && spent >= c.cap, percent: c.cap > 0 ? Math.min(100, Math.round(spent / c.cap * 100)) : 0 };
  }
  return out;
}

/* ---------------- 用量 ---------------- */
function costOf(prices, model, inTok, outTok, searches = 0) {
  const p = priceFor(prices, model);
  return (inTok * (p.in || 0) + outTok * (p.out || 0)) / 1e6 + searches * (p.webSearch || 0) / 1000;
}
export const USER_HOURLY_CALLS = 600;
/** 這個人最近一小時記了幾筆用量（每次 AI 呼叫成功記一筆） */
export async function userHourCalls(env, userId, now = Date.now()) {   // 用 idx_usage_user（user_id, month）
  try {
    const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM usage WHERE user_id = ? AND month IN (?, ?) AND ts > ?').bind(userId, monthKey(now), monthKey(now - 3600e3), now - 3600e3).first();   // 跨月的那一小時兩個月都算
    return Number((r && r.n) || 0);
  } catch { return 0; }   // 查不到就不擋（不因為統計失敗讓人不能用）
}
async function record(env, user, { ref = null, provider, model, kind, inTok = 0, outTok = 0, extra = 0 }) {
  const c = await getConfig(env);
  const cost = costOf(c.prices, model, inTok, outTok, provider === 'claude' ? extra : 0);
  await env.DB.prepare('INSERT OR IGNORE INTO usage (ref, user_id, month, ts, provider, model, kind, in_tokens, out_tokens, extra, cost) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(ref, user.id, monthKey(), now(), provider, model, kind, inTok, outTok, extra, cost).run();
}
/** 從 Gemini 回應取出 tokens（generateContent 的 usageMetadata，或 Interactions 的 usage） */
function geminiTokens(d) {
  const u = d.usageMetadata || d.usage || d.usage_metadata;
  if (!u) return null;
  const inTok = u.promptTokenCount ?? u.total_input_tokens ?? u.input_tokens ?? u.prompt_token_count ?? 0;
  const outTok = (u.candidatesTokenCount ?? u.total_output_tokens ?? u.output_tokens ?? u.candidates_token_count ?? 0)
    + (u.thoughtsTokenCount ?? u.total_thought_tokens ?? u.thoughts_token_count ?? 0);
  return { inTok, outTok };
}

/* ---------------- 轉送 ---------------- */
function copyHeaders(src, names) {
  const h = new Headers();
  for (const n of names) { const v = src.headers.get(n); if (v != null) h.set(n, v); }
  return h;
}
// 各家「額度重置時間」標頭：429 時前台依此決定要等多久（Retry-After 之外，OpenAI／Groq／Claude 各有自己的）
const RATE_HEADERS = ['content-type', 'retry-after', 'x-ratelimit-reset-tokens', 'x-ratelimit-reset-requests', 'anthropic-ratelimit-tokens-reset', 'anthropic-ratelimit-input-tokens-reset', 'anthropic-ratelimit-output-tokens-reset', 'anthropic-ratelimit-requests-reset'];
const GOOG_HEADERS = ['content-type', 'x-goog-upload-protocol', 'x-goog-upload-command', 'x-goog-upload-header-content-length', 'x-goog-upload-header-content-type', 'x-goog-upload-offset'];

async function proxyGemini(env, req, user, path, url, ctx) {
  const key = await getKey(env, 'gemini');
  if (!key) return err('管理者還沒有設定 Gemini 金鑰。', 503);
  const target = path === '/gupload' ? url.searchParams.get('u') : GEMINI + path.replace(/^\/gemini/, '') + url.search;
  if (!target || !target.startsWith(GEMINI + '/')) return err('不允許的網址', 400);
  const h = copyHeaders(req, GOOG_HEADERS); h.set('x-goog-api-key', key);
  const body = ['GET', 'HEAD'].includes(req.method) ? undefined : await req.arrayBuffer();
  const r = await fetch(target, { method: req.method, headers: h, body });
  const out = new Headers();
  for (const n of ['content-type', 'x-goog-upload-status', 'x-goog-upload-size-received', 'retry-after']) { const v = r.headers.get(n); if (v) out.set(n, v); }
  const up = r.headers.get('x-goog-upload-url');
  if (up) out.set('x-goog-upload-url', `${url.origin}/gupload?u=${encodeURIComponent(up)}`);
  const ct = r.headers.get('content-type') || '';
  // 串流（SSE）：直接轉給前台（不會被 100 秒等待上限切斷），另一份在背景讀用量記帳
  const sm = path.match(/models\/([^:/]+):streamGenerateContent/);
  if (r.ok && sm && r.body) {
    const [a, b] = r.body.tee();
    const bill = (async () => {
      const txt = await new Response(b).text();
      let u = null;
      for (const line of txt.split('\n')) { if (!line.startsWith('data:')) continue; try { const d = JSON.parse(line.slice(5)); if (d.usageMetadata) u = d.usageMetadata; } catch {} }
      const t = u && geminiTokens({ usageMetadata: u });
      if (t) await record(env, user, { provider: 'gemini', model: decodeURIComponent(sm[1]), kind: 'generate', ...t });
    })().catch(() => {});
    if (ctx && ctx.waitUntil) ctx.waitUntil(bill);
    return new Response(a, { status: r.status, headers: out });
  }
  if (!r.ok || !ct.includes('json')) return new Response(r.body, { status: r.status, headers: out });
  const text = await r.text();
  try {
    const d = JSON.parse(text);
    const t = geminiTokens(d);
    const m = path.match(/models\/([^:/]+):generateContent/);
    if (t && m) await record(env, user, { provider: 'gemini', model: decodeURIComponent(m[1]), kind: 'generate', ...t });
    else if (t && (d.status ? /complete|succeed|done/i.test(d.status) : /interactions/.test(path))) {
      const model = d.model || (await getConfig(env)).models.transcribe;
      await record(env, user, { ref: 'ix:' + (d.id || d.name || rid(8)), provider: 'gemini', model: String(model).replace(/^models\//, ''), kind: 'transcribe', ...t });
    }
  } catch {}
  return new Response(text, { status: r.status, headers: out });
}

async function proxyGroq(env, req, user, path, ctx) {
  const key = await getKey(env, 'groq');
  if (!key) return err('管理者還沒有設定 Groq 金鑰。', 503);
  const sub = path.replace(/^\/groq/, '');
  if (!/^\/(audio\/transcriptions|models|chat\/completions)$/.test(sub)) return err('不允許的網址', 400);
  const h = copyHeaders(req, ['content-type']); h.set('Authorization', 'Bearer ' + key);
  const body = req.method === 'GET' ? undefined : await req.arrayBuffer();
  const reqText = sub === '/chat/completions' && body ? new TextDecoder().decode(body) : '';
  const r = await fetch(GROQ + sub, { method: req.method, headers: h, body });
  if (r.ok && r.body && reqText && wantsStream(reqText)) {
    // 1.27.0：串流也記用量（Groq 在最後一個事件的 x_groq.usage）
    return teeAndBill(r, { provider: 'groq', reqText, ctx, headers: copyHeaders(r, [...RATE_HEADERS, 'content-type']),
      bill: u => record(env, user, { provider: 'groq', model: u.model || 'groq', kind: 'text', inTok: u.inTok, outTok: u.outTok }) }).response;
  }
  if (r.ok && sub === '/audio/transcriptions') {
    const c = await getConfig(env);
    await record(env, user, { provider: 'groq', model: c.groqModel, kind: 'transcribe', extra: body ? body.byteLength : 0 });
  }
  const out = copyHeaders(r, RATE_HEADERS);
  if (sub === '/chat/completions') {
    // 文字工作（Claude、Gemini 額度不足時改用）：記錄用量
    const text = await r.text();
    if (r.ok) { try { const d = JSON.parse(text); const u = d.usage || {}; await record(env, user, { provider: 'groq', model: d.model || 'groq', kind: 'text', inTok: u.prompt_tokens || 0, outTok: u.completion_tokens || 0 }); } catch {} }
    return new Response(text, { status: r.status, headers: out });
  }
  return new Response(r.body, { status: r.status, headers: out });
}

/* OpenAI 語音辨識（gpt-transcribe；舊的 gpt-4o-transcribe 系列 2027-02-26 關閉，見 openai-stt.js）：金鑰只在這裏，前台只拿到「有沒有設定」 */
async function proxyOpenai(env, req, user, path, ctx) {
  const key = await getKey(env, 'openai');
  if (!key) return err('管理者還沒有設定 OpenAI 金鑰。', 503);
  const sub = path.replace(/^\/openai/, '');
  if (!/^\/(audio\/transcriptions|models|chat\/completions)$/.test(sub)) return err('不允許的網址', 400);
  if ((sub === '/models') !== (req.method === 'GET')) return err('不允許的方法', 405);
  if (sub === '/audio/transcriptions') {
    // 語音辨識不再原樣轉送：後端自己用 gpt-transcribe 組請求，不收才退回舊模型（openai-stt.js）
    const c = await getConfig(env);
    const body = await req.arrayBuffer();
    const r = await proxyTranscribe({ key, contentType: req.headers.get('content-type') || '', body, claimedSeconds: Number(new URL(req.url).searchParams.get('sec')) || 0, configModel: c.openaiModel });   // 1.27.0：秒數以後端讀到的為準；?sec= 只在讀不出檔頭時用來補高
    if (r.status === 401) return err('OpenAI 金鑰無效或已被撤銷，請管理者重新設定。', 502, { code: 'openai_key' });
    if (r.used) {
      const u = r.used.usage || {};
      const byTokens = !!(u.input_tokens || u.output_tokens);   // 舊模型依 tokens 計費；gpt-transcribe 依秒數（價格表是「每百萬秒」）
      await record(env, user, { provider: 'openai', model: r.used.model, kind: 'transcribe', inTok: byTokens ? (u.input_tokens || 0) : (r.used.model === STT_NEW ? r.used.seconds || 0 : 0), outTok: byTokens ? (u.output_tokens || 0) : 0, extra: body.byteLength });
    }
    return new Response(r.body, { status: r.status, headers: { 'content-type': 'application/json' } });
  }
  const h = copyHeaders(req, ['content-type']); h.set('Authorization', 'Bearer ' + key);
  let body = req.method === 'GET' ? undefined : await req.arrayBuffer();
  const reqText = sub === '/chat/completions' && body ? new TextDecoder().decode(body) : '';
  const streaming = !!reqText && wantsStream(reqText);
  if (streaming) { body = withStreamUsage(reqText); h.delete('content-length'); }   // 1.27.0：要求最後一個事件帶用量
  let r = await fetch(OPENAI + sub, { method: req.method, headers: h, body });
  // 1.41.0：新一代 OpenAI 模型不接受 temperature／top_p（400）：拿掉再送一次（舊版前台可能還送）
  if (r.status === 400 && sub === '/chat/completions' && body) {
    const t = await r.clone().text().catch(() => '');
    if (/temperature|top_p/i.test(t)) {
      try {
        const d = JSON.parse(typeof body === 'string' ? body : new TextDecoder().decode(body));
        if (d && typeof d === 'object' && ('temperature' in d || 'top_p' in d)) { delete d.temperature; delete d.top_p; body = JSON.stringify(d); h.delete('content-length'); r = await fetch(OPENAI + sub, { method: req.method, headers: h, body }); }
      } catch { /* 非 JSON：照原樣回傳錯誤 */ }
    }
  }
  const out = copyHeaders(r, RATE_HEADERS);
  if (r.status === 401) return err('OpenAI 金鑰無效或已被撤銷，請管理者重新設定。', 502, { code: 'openai_key' });
  if (streaming && r.ok && r.body) {
    return teeAndBill(r, { provider: 'openai', reqText, ctx, headers: copyHeaders(r, [...RATE_HEADERS, 'content-type']),
      bill: u => record(env, user, { provider: 'openai', model: u.model || 'openai', kind: 'text', inTok: u.inTok, outTok: u.outTok }) }).response;
  }
  if (sub === '/chat/completions') {
    // 文字工作（Claude 之後、Gemini 之前）：記錄用量
    const text = await r.text();
    if (r.ok) { try { const d = JSON.parse(text); const u = d.usage || {}; await record(env, user, { provider: 'openai', model: d.model || 'openai', kind: 'text', inTok: u.prompt_tokens || 0, outTok: u.completion_tokens || 0 }); } catch {} }
    return new Response(text, { status: r.status, headers: out });
  }
  return new Response(r.body, { status: r.status, headers: out });
}

/* xAI Grok 語音辨識（grok-voice-transcribe-2.0）：POST /v1/stt（multipart，file 必須是最後一個欄位）；金鑰只在這裏 */
async function proxyXai(env, req, user, path) {
  const key = await getKey(env, 'xai');
  if (!key) return err('管理者還沒有設定 Grok（xAI）金鑰。', 503);
  const sub = path.replace(/^\/xai/, '');
  if (!/^\/(stt|models)$/.test(sub)) return err('不允許的網址', 400);
  if ((sub === '/models') !== (req.method === 'GET')) return err('不允許的方法', 405);
  const h = copyHeaders(req, ['content-type']); h.set('Authorization', 'Bearer ' + key);
  const body = req.method === 'GET' ? undefined : await req.arrayBuffer();
  const r = await fetch(XAI + sub, { method: req.method, headers: h, body });
  const out = copyHeaders(r, RATE_HEADERS);
  if (r.status === 401) return err('Grok（xAI）金鑰無效或已被撤銷，請管理者重新設定。', 502, { code: 'xai_key' });
  if (sub === '/stt') {
    const text = await r.text();
    if (r.ok) {
      let dur = 0; try { dur = Number(JSON.parse(text).duration) || 0; } catch {}
      await record(env, user, { provider: 'xai', model: 'grok-voice-transcribe-2.0', kind: 'transcribe', inTok: Math.round(dur), outTok: 0, extra: body ? body.byteLength : 0 });   // inTok 欄位記錄「秒數」
    }
    return new Response(text, { status: r.status, headers: out });
  }
  return new Response(r.body, { status: r.status, headers: out });
}

/* DeepSeek（文字備援，OpenAI 相容）：POST /chat/completions、GET /models；金鑰只在這裏 */
async function proxyDeepseek(env, req, user, path, ctx) {
  const key = await getKey(env, 'deepseek');
  if (!key) return err('管理者還沒有設定 DeepSeek 金鑰。', 503);
  const sub = path.replace(/^\/deepseek/, '');
  if (!/^\/(chat\/completions|models)$/.test(sub)) return err('不允許的網址', 400);
  if ((sub === '/models') !== (req.method === 'GET')) return err('不允許的方法', 405);
  const h = copyHeaders(req, ['content-type']); h.set('Authorization', 'Bearer ' + key);
  let body = req.method === 'GET' ? undefined : await req.arrayBuffer();
  const reqText = sub === '/chat/completions' && body ? new TextDecoder().decode(body) : '';
  const streaming = !!reqText && wantsStream(reqText);
  if (streaming) { body = withStreamUsage(reqText); h.delete('content-length'); }
  const r = await fetch(DEEPSEEK + sub, { method: req.method, headers: h, body });
  const out = copyHeaders(r, RATE_HEADERS);
  if (r.status === 401) return err('DeepSeek 金鑰無效或已被撤銷，請管理者重新設定。', 502, { code: 'deepseek_key' });
  if (streaming && r.ok && r.body) {
    return teeAndBill(r, { provider: 'deepseek', reqText, ctx, headers: copyHeaders(r, [...RATE_HEADERS, 'content-type']),
      bill: u => record(env, user, { provider: 'deepseek', model: u.model || 'deepseek-chat', kind: 'text', inTok: u.inTok, outTok: u.outTok }) }).response;
  }
  const text = await r.text();
  if (r.ok && sub === '/chat/completions') {
    try { const d = JSON.parse(text); const u = d.usage || {}; await record(env, user, { provider: 'deepseek', model: d.model || 'deepseek-chat', kind: 'text', inTok: u.prompt_tokens || 0, outTok: u.completion_tokens || 0 }); } catch {}
  }
  return new Response(text, { status: r.status, headers: out });
}

export function stripClaudeTemperature(body) {
  try {
    const d = JSON.parse(body);
    if (d && typeof d === 'object' && 'temperature' in d && !claudeAcceptsTemperature(d.model)) { delete d.temperature; return JSON.stringify(d); }
  } catch { /* 不是 JSON 就照原樣轉送 */ }
  return body;
}

/** 1.28.1：無條件拿掉 temperature（Claude 回 400 說不接受時用）；沒有就原樣回傳 */
export function dropTemperature(body) {
  try { const d = JSON.parse(body); if (d && typeof d === 'object' && 'temperature' in d) { delete d.temperature; return JSON.stringify(d); } } catch { /* 非 JSON */ }
  return body;
}

async function proxyClaude(env, req, user, path, ctx) {
  const key = await getKey(env, 'anthropic');
  if (!key) return err('管理者還沒有設定 Claude 金鑰。', 503);
  const sub = path.replace(/^\/claude/, '');
  if (!/^\/v1\/(messages|models)$/.test(sub)) return err('不允許的網址', 400);
  const h = copyHeaders(req, ['content-type', 'anthropic-beta']);
  h.set('x-api-key', key); h.set('anthropic-version', req.headers.get('anthropic-version') || '2023-06-01');
  let body = req.method === 'GET' ? undefined : await req.text();
  // 1.28.1：舊版前台（還沒更新的 PWA）可能還送 temperature；新一代 Claude 不接受就在這裏拿掉
  if (body && sub === '/v1/messages') body = stripClaudeTemperature(body);
  let r = await fetch(CLAUDE + sub + (sub === '/v1/models' ? '?limit=1' : ''), { method: req.method, headers: h, body });
  // 1.28.1：還是被 Claude 以 temperature 拒絕（新模型名稱沒認出來）→ 拿掉 temperature 再送一次
  if (r.status === 400 && body && sub === '/v1/messages') {
    const t = await r.clone().text().catch(() => '');
    const nb = /temperature/i.test(t) ? dropTemperature(body) : body;
    if (nb !== body) { body = nb; r = await fetch(CLAUDE + sub, { method: req.method, headers: h, body }); }
  }
  if (r.ok && r.body && sub === '/v1/messages' && wantsStream(body)) {
    // 1.27.0：串流也記用量（message_start 的輸入、message_delta 的累計輸出與搜尋次數）
    let reqModel = 'claude'; try { reqModel = JSON.parse(body).model || reqModel; } catch {}
    return teeAndBill(r, { provider: 'claude', reqText: body, ctx, headers: copyHeaders(r, [...RATE_HEADERS, 'content-type']),
      bill: u => record(env, user, { provider: 'claude', model: u.model || reqModel, kind: /"tools"/.test(body) ? 'search' : 'text', inTok: u.inTok, outTok: u.outTok, extra: u.extra }) }).response;
  }
  const text = await r.text();
  if (r.ok && sub === '/v1/messages') {
    try {
      const d = JSON.parse(text); const u = d.usage || {};
      await record(env, user, { provider: 'claude', model: d.model || JSON.parse(body).model, kind: /"tools"/.test(body) ? 'search' : 'text',
        inTok: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0), outTok: u.output_tokens || 0,
        extra: (u.server_tool_use && u.server_tool_use.web_search_requests) || 0 });
    } catch {}
  }
  return new Response(text, { status: r.status, headers: copyHeaders(r, RATE_HEADERS) });
}

/* ---------------- 管理 ---------------- */
async function adminState(env, url) {
  const month = url.searchParams.get('month') || monthKey();
  const c = await getConfig(env);
  const keys = {};
  for (const k of KEY_NAMES) { const v = await getKey(env, k).catch(() => ''); keys[k] = v ? '••••' + v.slice(-4) : ''; }
  const { results: users } = await env.DB.prepare('SELECT * FROM users ORDER BY (status = \'pending\') DESC, created_at DESC').all();
  const { results: ids } = await env.DB.prepare('SELECT user_id, provider, email, name FROM identities').all();
  const { results: per } = await env.DB.prepare('SELECT user_id, COUNT(*) AS calls, SUM(cost) AS cost FROM usage WHERE month = ? GROUP BY user_id').bind(month).all();
  const { results: byModel } = await env.DB.prepare('SELECT provider, model, COUNT(*) AS calls, SUM(in_tokens) AS in_tokens, SUM(out_tokens) AS out_tokens, SUM(cost) AS cost FROM usage WHERE month = ? GROUP BY provider, model ORDER BY cost DESC').bind(month).all();
  const { results: months } = await env.DB.prepare('SELECT month, SUM(cost) AS cost FROM usage GROUP BY month ORDER BY month DESC LIMIT 12').all();
  const perMap = Object.fromEntries(per.map(p => [p.user_id, p]));
  return {
    version: VERSION, month, config: c, keys, stt: { elevenlabs: !!(env.ELEVENLABS_API_KEY), deepgram: !!(env.DEEPGRAM_API_KEY), workersAi: !!env.AI }, total: await monthCost(env, month), byModel, months,
    notify: await notifyPublicState(env),
    selfcheck: await lastSelfCheck(env),
    users: users.map(u => ({ ...u, identities: ids.filter(i => i.user_id === u.id), usage: perMap[u.id] || { calls: 0, cost: 0 } })),
  };
}
async function testKey(env, name) {
  const key = await getKey(env, name);
  if (!key) throw new Error('還沒有設定');
  const r = name === 'gemini' ? await fetch(GEMINI + '/v1beta/models?pageSize=1', { headers: { 'x-goog-api-key': key } })
    : name === 'groq' ? await fetch(GROQ + '/models', { headers: { Authorization: 'Bearer ' + key } })
    : name === 'openai' ? await fetch(OPENAI + '/models', { headers: { Authorization: 'Bearer ' + key } })
    : name === 'xai' ? await fetch(XAI + '/models', { headers: { Authorization: 'Bearer ' + key } })
    : name === 'deepseek' ? await fetch(DEEPSEEK + '/models', { headers: { Authorization: 'Bearer ' + key } })
    : name === 'deepgram' ? await fetch('https://api.deepgram.com/v1/projects', { headers: { Authorization: 'Token ' + key } })
    : await fetch(CLAUDE + '/v1/models?limit=1', { headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' } });
  if (!r.ok) { const d = await r.json().catch(() => ({})); throw Object.assign(new Error((d.error && d.error.message) || 'HTTP ' + r.status), { status: r.status }); }   // status 給每日自我檢查分辨「被拒絕」和「暫時連不上」
  return true;
}
/** 每日自我檢查要用的東西（worker/src/selfcheck.js） */
const selfDeps = () => ({ keyNames: KEY_NAMES, getKey, testKey, lineOfficial, lineQuota, sendAdminNotice, pushLine, adminUrl });

/* ---------------- 路由 ---------------- */
export async function handle(req, env, ctx) {
  const url = new URL(req.url);
  const path = url.pathname;

  if (path === '/' || path === '/health') return json({ ok: true, service: 'recovery-transcript-api', version: VERSION });
  if (path === '/public-config') return json({ googleClientId: env.GOOGLE_CLIENT_ID || '', liffId: env.LIFF_ID || '', version: VERSION });
  if (path === '/public/pages' || path.startsWith('/public/pages/')) {
    const pub = await handlePublicPages(req, env);
    if (pub) return pub;
  }

  if (path === '/auth/login' && req.method === 'POST') {
    try { return json(await login(env, req, await req.json(), ctx)); }
    catch (e) { return err(e.message, 401); }
  }
  if (path === '/auth/logout' && req.method === 'POST') {
    const m = (req.headers.get('Authorization') || '').match(/^Bearer\s+(\S+)/);
    if (m) await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(m[1]).run();
    return json({ ok: true });
  }

  const user = await sessionUser(env, req);
  if (path === '/me') return user ? json(await meOf(env, user.id)) : err('還沒有登入', 401, { code: 'login' });
  // LINE 官方帳號（給前台顯示「加好友」連結；完成通知要是好友才收得到）
  if (path === '/line/oa' && req.method === 'GET') return json(await lineOfficial(env));
  if (!user) return err('請先登入', 401, { code: 'login' });

  if (path === '/me/unlink' && req.method === 'POST') {
    const { provider } = await req.json();
    const ids = await identitiesOf(env, user.id);
    if (ids.length < 2) return err('至少要保留一種登入方式');
    await env.DB.prepare('DELETE FROM identities WHERE user_id = ? AND provider = ?').bind(user.id, provider).run();
    return json(await meOf(env, user.id));
  }

  const pageWrite = await handlePageWrite(req, env, user);
  if (pageWrite) return pageWrite;
  const meetingRes = await handleMeetings(req, env, user);
  if (meetingRes) return meetingRes;
  const templateRes = await handleTemplates(req, env, user);   // 1.25.0：會議記錄範本
  if (templateRes) return templateRes;
  // 翻譯學習（1.35.0）：送差異／讀規則（登入即可）；管理者確認（/admin/lessons*、/admin/rules*）
  if (user && path.startsWith('/translate/learn-jobs')) {
    const lj = await handleLearnJobs(req, env, user, path, url);
    if (lj) return lj;
  }
  if (user && (path === '/translate/lessons' || path === '/translate/rules' || path.startsWith('/admin/lessons') || path.startsWith('/admin/rules') || path === '/admin/lesson-reviewers' || path === '/admin/review-log')) {
    let lb = {};
    if (req.method === 'POST') { try { lb = await req.json(); } catch { lb = {}; } }
    const lr = await handleLessons(req, env, user, path, url, lb);
    if (lr) return lr;
  }
  if (path === '/quote-search' && req.method === 'POST') return handleQuoteSearch(req, env, user);
  if (path === '/ingest/url' && req.method === 'POST') {
    if (user.status !== 'approved') return err(user.status === 'disabled' ? '你的帳號已被停用' : '等待管理者核准後才能使用', 403, { code: user.status });
    return handleIngest(req, env);
  }

  /* 管理者 */
  if (path.startsWith('/admin/')) {
    // 1.26.1：管理者也要是「已核准」；被改成待核准或停用的管理者，舊的登入不能再管理
    if (user.role !== 'admin' || user.status !== 'approved') return err('只有管理者可以使用', 403);
    if (path === '/admin/state') return json(await adminState(env, url));
    const pageAdmin = await handleAdminPages(req, env);
    if (pageAdmin) return pageAdmin;
    const meetingAdmin = await handleAdminMeetings(req, env, url);
    if (meetingAdmin) return meetingAdmin;
    const templateAdmin = await handleAdminTemplates(req, env, user);
    if (templateAdmin) return templateAdmin;
    const b = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    if (path === '/admin/notify' && req.method === 'POST') {
      try { await saveNotifySettings(env, b); return json(await adminState(env, url)); }
      catch (e) { return err(e.message || '無法儲存', e.status || 400); }
    }
    if (path === '/admin/notify-test' && req.method === 'POST') {
      try { return json(await sendTestNotice(env)); }
      catch (e) { return err(e.message || '無法送出', e.status || 400); }
    }
    if (path === '/admin/keys') {
      for (const k of KEY_NAMES) if (k in b) await setSetting(env, 'key:' + k, b[k] ? await encrypt(env, String(b[k]).trim()) : null);
      return json(await adminState(env, url));
    }
    if (path === '/admin/selfcheck') {   // 每日自我檢查：GET 看最近一次，POST 現在檢查一次（不發通知）
      try { return json(await handleAdminSelfCheck(env, req, selfDeps())); } catch (e) { return err(e.message || '檢查沒有做完', 500); }
    }
    if (path === '/admin/lab') {   // 辨識引擎小實驗（第 0.5 階段）
      try { return json(await handleAdminLab(env, req, b)); } catch (e) { return err(e.message || '實驗無法開始', 400); }
    }
    if (path === '/admin/test') {
      try { await testKey(env, b.name); return json({ ok: true }); } catch (e) { return err(e.message); }
    }
    if (path === '/admin/config') {
      const c = await getConfig(env);
      const allowed = ['models', 'engine', 'groqModel', 'openaiModel', 'segMode', 'geminiAudio', 'legacyDirectFallback', 'segOpenaiModel', 'liveMode', 'openaiTextModel', 'geminiTier', 'claudeModel', 'textOrder', 'groqTextModel', 'quoteEngine', 'quoteDomains', 'sharedVocab', 'cap', 'prices'];
      for (const k of allowed) if (k in b) c[k] = b[k];
      c.cap = Math.max(0, +c.cap || 0);
      if (!/^[A-Za-z0-9._-]{3,60}$/.test(String(c.openaiModel || ''))) c.openaiModel = 'gpt-transcribe';
      if (!/^[A-Za-z0-9._-]{3,60}$/.test(String(c.openaiTextModel || ''))) c.openaiTextModel = 'gpt-6.2-sol';
      if (!['scribe', 'transcribe', 'llm', 'groq', 'openai', 'xai'].includes(c.engine)) c.engine = 'scribe';
      c.geminiTier = String(c.geminiTier) === '2' ? '2' : '1';
      if (!['scribe', 'off', 'openai', 'gemini'].includes(c.segMode)) c.segMode = 'scribe';
      c.geminiAudio = c.geminiAudio === true;
      c.legacyDirectFallback = c.legacyDirectFallback === true;
      if (!['off', 'admin', 'all'].includes(c.liveMode)) c.liveMode = 'off';
      if (!/^[A-Za-z0-9._-]{3,60}$/.test(String(c.segOpenaiModel || ''))) c.segOpenaiModel = 'gpt-transcribe';
      await setSetting(env, 'config', JSON.stringify(c));
      return json(await adminState(env, url));
    }
    if (path === '/admin/user') {
      const sets = [], vals = [];
      if (['pending', 'approved', 'disabled'].includes(b.status)) { sets.push('status = ?'); vals.push(b.status); }
      if (['user', 'admin'].includes(b.role)) { if (b.id === user.id && b.role !== 'admin') return err('不能取消自己的管理者身分'); sets.push('role = ?'); vals.push(b.role); }
      if (typeof b.note === 'string') { sets.push('note = ?'); vals.push(b.note.slice(0, 200)); }
      if (b.id === user.id && b.status === 'disabled') return err('不能停用自己');
      if (b.delete) {
        if (b.id === user.id) return err('不能刪除自己');
        await env.DB.batch(['DELETE FROM sessions WHERE user_id = ?', 'DELETE FROM identities WHERE user_id = ?', 'DELETE FROM users WHERE id = ?'].map(q => env.DB.prepare(q).bind(b.id)));
      } else if (sets.length) {
        await env.DB.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, b.id).run();
        if (b.status === 'disabled') await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(b.id).run();
      }
      return json(await adminState(env, url));
    }
    return err('找不到', 404);
  }

  /* 背景 AI 工作（綱要辨識）：先交辦、後端慢慢做，前台斷線也不影響 */
  if (path === '/jobs' || path.startsWith('/jobs/')) {
    if (user.status !== 'approved') return err(user.status === 'disabled' ? '你的帳號已被停用' : '等待管理者核准後才能使用', 403, { code: user.status });
    if (path === '/jobs' && req.method === 'POST') {
      const c = await getConfig(env);
      if (c.cap > 0 && await monthCost(env) >= c.cap) return err('本月的總額度已用完，請聯絡管理者。', 402, { code: 'quota' });
    }
    return handleJobs(env, req, user, path);
  }

  /* 後端自動處理（逐字稿一條龍）：辨識 → 去贅字 → 校正 → 分段，做完 LINE 通知 */
  if (path === '/pipelines' || path.startsWith('/pipelines/')) {
    if (user.status !== 'approved') return err(user.status === 'disabled' ? '你的帳號已被停用' : '等待管理者核准後才能使用', 403, { code: user.status });
    const c = await getConfig(env);
    if (path === '/pipelines' && req.method === 'POST') {
      if (c.cap > 0 && await monthCost(env) >= c.cap) return err('本月的總額度已用完，請聯絡管理者。', 402, { code: 'quota' });
    }
    return handlePipelines(env, req, user, path, { geminiTier: c.geminiTier, segMode: c.segMode, geminiAudio: c.geminiAudio, segOpenaiModel: c.segOpenaiModel, liveMode: c.liveMode, sharedVocab: c.sharedVocab });
  }

  /* API 轉送：只有核准的使用者，且未超過全體月上限 */
  const isProxy = path === '/stt/transcribe' || path.startsWith('/gemini/') || path === '/gupload' || path.startsWith('/groq/') || path.startsWith('/openai/') || path.startsWith('/xai/') || path.startsWith('/deepseek/') || path.startsWith('/claude/');
  if (!isProxy) return err('找不到', 404);
  if (user.status !== 'approved') return err(user.status === 'disabled' ? '你的帳號已被停用' : '等待管理者核准後才能使用', 403, { code: user.status });
  const c = await getConfig(env);
  if (c.cap > 0 && await monthCost(env) >= c.cap) return err('本月的總額度已用完，請聯絡管理者。', 402, { code: 'quota' });
  // 1.41.0：每人每小時的呼叫上限（管理者不限）：一個帳號（或被盜用的登入）不能在短時間內用光全體的月額度
  if (user.role !== 'admin' && req.method === 'POST' && await userHourCalls(env, user.id) >= USER_HOURLY_CALLS) {
    return err(`這一小時內的 AI 呼叫已達 ${USER_HOURLY_CALLS} 次上限，請稍後再試；如需更多請聯絡管理者。`, 429, { code: 'user_rate', retry: true });
  }
  // 共用範本的定稿範例：前台只送記號，這裏換成範例全文再轉給 AI（1.26.0）
  //（只看 4 MB 以下的 JSON 文字請求；其他請求原封不動轉送）
  const len = Number(req.headers.get('content-length') || 0);
  if (req.method === 'POST' && path !== '/gupload' && /json/i.test(req.headers.get('content-type') || '') && len < 4 * 1024 * 1024) {
    const raw = await req.clone().text();
    if (raw.includes('[[RT_EXAMPLES:')) {
      const hh = new Headers(req.headers); hh.delete('content-length');
      req = new Request(req.url, { method: 'POST', headers: hh, body: await injectTemplateExamples(env, user, raw) });
    }
  }
  // 1.32.0：網頁裝置端辨識（Scribe → Cloudflare Whisper）；這個端點不會自動改用 OpenAI／Gemini
  if (path === '/stt/transcribe') return handleSttTranscribe(env, req, user, { getKey, getConfig, record });
  if (path.startsWith('/gemini/') || path === '/gupload') return proxyGemini(env, req, user, path, url, ctx);
  if (path.startsWith('/groq/')) return proxyGroq(env, req, user, path, ctx);
  if (path.startsWith('/openai/')) return proxyOpenai(env, req, user, path, ctx);
  if (path.startsWith('/xai/')) return proxyXai(env, req, user, path);
  if (path.startsWith('/deepseek/')) return proxyDeepseek(env, req, user, path, ctx);
  return proxyClaude(env, req, user, path, ctx);
}

export default {
  async fetch(req, env, ctx) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env, req) });
    let res;
    try { res = await handle(req, env, ctx); }
    catch (e) { res = err('後端錯誤：' + (e && e.message || e), 500); }
    const h = new Headers(res.headers);
    for (const [k, v] of Object.entries(cors(env, req))) h.set(k, v);
    return new Response(res.body, { status: res.status, headers: h });
  },
  // 每 10 分鐘：叫醒排隊或卡住的背景工作；每天一次：清掉過期的登入，並中止超過兩天的未完成上傳
  async scheduled(e, env) {
    // 每日自我檢查（台北早上 8 點後的第一拍）：那一拍只做它，免得和下面的清掃搶同一次執行的對外請求額度；清掃 10 分鐘後照常
    try { if (await sweepSelfCheck(env, selfDeps())) return; }
    catch (x) { console.log(JSON.stringify({ level: 'error', event: 'selfcheck', error: String(x && x.message || x) })); }
    try { await sweepJobs(env); }
    catch (x) { console.log(JSON.stringify({ level: 'error', event: 'sweep_jobs', error: String(x && x.message || x) })); }
    try { await sweepGeminiFiles(env); }
    catch (x) { console.log(JSON.stringify({ level: 'error', event: 'sweep_gemini_files', error: String(x && x.message || x) })); }
    try { await sweepPipelines(env); }
    catch (x) { console.log(JSON.stringify({ level: 'error', event: 'sweep_pipelines', error: String(x && x.message || x) })); }
    try { await sweepLearnJobs(env); } catch { /* 下一輪再清 */ }
    try { await sweepLab(env); }
    catch (x) { console.log(JSON.stringify({ level: 'error', event: 'sweep_lab', error: String(x && x.message || x) })); }
    if (e && e.cron && e.cron !== '17 19 * * *') return;
    await env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now()).run();
    try { await cleanupUploads(env); }
    catch (x) { console.log(JSON.stringify({ level: 'error', event: 'cleanup_uploads', error: String(x && x.message || x) })); }
  },
};

/** 背景工作的 Durable Object（綱要辨識在這裏跑，不受前台連線影響） */
export const JobRunner = makeJobRunner({ getKey, record, getConfig, monthCost, pipeline: runPipeline, ingest: runGeminiIngest, lab: runLab, learn: runLearnJob });
