// 新使用者進入待核准時通知管理者。失敗只記日誌，不能影響登入。
import { getSetting, setSetting, encrypt, decrypt } from './secrets.js';

export const ADMIN_URL = 'https://isaiahovercomer.github.io/recovery-transcript/admin.html';
/** 管理後台網址：環境變數 ADMIN_URL 優先（Cloudflare Pages），否則用上面的預設 */
export function adminUrl(env) {
  const u = env && env.ADMIN_URL && String(env.ADMIN_URL).trim();
  return u || ADMIN_URL;
}
const HOUR = 3600e3;

function clean(v, n) {
  return String(v ?? '').replace(/[\r\n\0]/g, ' ').trim().slice(0, n);
}
export function providerLabel(provider) {
  if (provider === 'line') return 'LINE';
  if (provider === 'google') return 'Google';
  return clean(provider, 40) || '未知';
}
export function pendingNoticeText({ name, email, provider, at, adminUrl: url } = {}) {
  const who = clean(name, 80) || '（未命名）';
  const mail = clean(email, 160) || '未提供';
  const time = new Date(at || Date.now()).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false });
  return `【待核准】有新的使用者申請使用逐字稿生成器\n名稱：${who}\nEmail：${mail}\n登入方式：${providerLabel(provider)}\n時間：${time}（台北時間）\n請到管理後台核准：${url || ADMIN_URL}`;
}
export function testNoticeText({ adminUrl: url } = {}) {
  return `【測試】審核通知已設定完成。\n若你看到這則訊息，表示管理後台的通知管道可以送出。\n管理後台：${url || ADMIN_URL}`;
}
export function maskSecret(v) {
  if (!v) return '';
  return '••••' + String(v).slice(-4);
}
function splitEmails(v) {
  return String(v || '').split(/[,;\s]+/).map(s => s.trim()).filter(s => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));
}
function validFrom(v) {
  const s = String(v || '').trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return true;
  const m = /<([^>]+)>\s*$/.exec(s);
  return !!(m && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m[1]) && !/[\r\n]/.test(s));
}
function blockedHost(host) {
  const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || h === 'metadata.google.internal') return true;
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if (m) {
    const a = Number(m[1]); const b = Number(m[2]);
    if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return true;
  }
  if (h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80')) return true;
  return false;
}
export function assertWebhook(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { throw Object.assign(new Error('Webhook 網址不正確'), { status: 400 }); }
  if (u.protocol !== 'https:' || u.username || u.password || blockedHost(u.hostname)) {
    throw Object.assign(new Error('Webhook 必須是公開的 https 網址'), { status: 400 });
  }
  return u.toString();
}

async function readSecret(env, k) {
  const v = await getSetting(env, k);
  if (!v) return '';
  try { return await decrypt(env, v); } catch { return ''; }
}
async function errorText(r) {
  let msg = 'HTTP ' + r.status;
  try {
    const d = await r.json();
    const m = (d && (d.message || d.error_description)) || (d && d.error && (d.error.message || d.error));
    if (typeof m === 'string' && m.trim()) msg = m.trim().slice(0, 180);
  } catch { /* 保留狀態碼 */ }
  return msg;
}
/** LINE 推播被拒是因為本月額度用完（429 或訊息含 monthly limit）就回中文說明，否則回 null */
export function linePushErrorText(status, msg) {
  if (Number(status) === 429 || /monthly limit/i.test(String(msg || ''))) return 'LINE 本月推播額度已用完（429），需等月初重置或升級方案';
  return null;
}
async function tryChannel(channel, fn) {
  try { await fn(); return { channel, ok: true }; }
  catch (e) { return { channel, ok: false, error: String(e && e.message || e).slice(0, 180) }; }
}

async function dispatch(env, { subject, message, payload }) {
  const results = [];
  const lineToken = await readSecret(env, 'notify:lineToken');
  const lineTo = clean(await getSetting(env, 'notify:lineUserId'), 80);
  if (lineToken && lineTo) {
    results.push(await tryChannel('LINE 推播', async () => {
      const r = await fetch('https://api.line.me/v2/bot/message/push', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + lineToken, 'content-type': 'application/json' },
        body: JSON.stringify({ to: lineTo, messages: [{ type: 'text', text: message.slice(0, 4900) }] }),
        signal: AbortSignal.timeout(8000),
      });
      if (!r.ok) { const e = await errorText(r); throw new Error(linePushErrorText(r.status, e) || e); }
    }));
  } else if (lineToken || lineTo) {
    results.push({ channel: 'LINE 推播', ok: false, error: '請同時填寫 Channel Access Token 與管理者 LINE User ID' });
  }

  const resendKey = await readSecret(env, 'notify:resendKey');
  const from = clean(await getSetting(env, 'notify:from'), 200);
  const to = clean(await getSetting(env, 'notify:to'), 400);
  if (resendKey && from && to) {
    results.push(await tryChannel('Email', async () => {
      const list = splitEmails(to);
      if (!list.length || !validFrom(from)) throw new Error('寄件人或收件人格式不正確');
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + resendKey, 'content-type': 'application/json' },
        body: JSON.stringify({ from, to: list, subject, text: message }),
        signal: AbortSignal.timeout(8000),
      });
      if (!r.ok) throw new Error(await errorText(r));
    }));
  } else if (resendKey || from || to) {
    results.push({ channel: 'Email', ok: false, error: '請同時填寫 Resend API Key、寄件人與收件人' });
  }

  const webhookUrl = clean(await getSetting(env, 'notify:webhookUrl'), 500);
  const webhookSecret = await readSecret(env, 'notify:webhookSecret');
  if (webhookUrl) {
    results.push(await tryChannel('Webhook', async () => {
      const url = assertWebhook(webhookUrl);
      const headers = { 'content-type': 'application/json' };
      if (webhookSecret) headers.authorization = 'Bearer ' + webhookSecret;
      const r = await fetch(url, { method: 'POST', headers, body: JSON.stringify(payload), signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error(await errorText(r));
    }));
  }
  return { ok: results.some(x => x.ok), empty: results.length === 0, results };
}

export async function notifyPublicState(env) {
  const [lineToken, resendKey, webhookSecret, lineUserId, from, to, webhookUrl] = await Promise.all([
    readSecret(env, 'notify:lineToken'),
    readSecret(env, 'notify:resendKey'),
    readSecret(env, 'notify:webhookSecret'),
    getSetting(env, 'notify:lineUserId'),
    getSetting(env, 'notify:from'),
    getSetting(env, 'notify:to'),
    getSetting(env, 'notify:webhookUrl'),
  ]);
  return {
    lineToken: maskSecret(lineToken),
    lineUserId: lineUserId || '',
    resendKey: maskSecret(resendKey),
    from: from || '',
    to: to || '',
    webhookUrl: webhookUrl || '',
    webhookSecret: maskSecret(webhookSecret),
  };
}
async function saveSecret(env, body, field, key) {
  if (!(field in body)) return;
  const v = String(body[field] ?? '').trim();
  if (v.startsWith('••••')) return;
  if (!v) { await setSetting(env, key, null); return; }
  if (v.length > 500) throw Object.assign(new Error('金鑰太長'), { status: 400 });
  await setSetting(env, key, await encrypt(env, v));
}
export async function saveNotifySettings(env, body) {
  if ('lineUserId' in body) await setSetting(env, 'notify:lineUserId', clean(body.lineUserId, 80) || null);
  if ('from' in body) {
    const from = clean(body.from, 200);
    if (from && !validFrom(from)) throw Object.assign(new Error('寄件人格式不正確'), { status: 400 });
    await setSetting(env, 'notify:from', from || null);
  }
  if ('to' in body) {
    const to = clean(body.to, 400);
    if (to && !splitEmails(to).length) throw Object.assign(new Error('收件人格式不正確'), { status: 400 });
    await setSetting(env, 'notify:to', to || null);
  }
  if ('webhookUrl' in body) {
    const url = String(body.webhookUrl || '').trim();
    await setSetting(env, 'notify:webhookUrl', url ? assertWebhook(url) : null);
  }
  await saveSecret(env, body, 'lineToken', 'notify:lineToken');
  await saveSecret(env, body, 'resendKey', 'notify:resendKey');
  await saveSecret(env, body, 'webhookSecret', 'notify:webhookSecret');
  return notifyPublicState(env);
}

export async function sendPendingNotice(env, info) {
  const key = 'notify:pending:' + clean(info.uid, 80);
  const prev = await getSetting(env, key);
  if (prev && Date.now() - Number(prev) < HOUR) return { skipped: true, ok: true, results: [] };
  await setSetting(env, key, String(Date.now()));
  const url = adminUrl(env);
  const message = pendingNoticeText({ ...info, adminUrl: url });
  const payload = {
    type: 'pending_user',
    applicant: {
      name: clean(info.name, 80) || '（未命名）',
      email: clean(info.email, 160),
      provider: info.provider || '',
      providerLabel: providerLabel(info.provider),
      time: new Date(info.at || Date.now()).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false }),
    },
    message,
    adminUrl: url,
  };
  return dispatch(env, { subject: '【待核准】有新的使用者申請', message, payload });
}
/** 給管理者的一般通知（每日自我檢查用）：走上面設定好的每一個管道。回 { ok, empty, results } */
export async function sendAdminNotice(env, { subject, message, payload }) {
  return dispatch(env, { subject, message, payload: payload || { type: 'notice', message } });
}
export async function sendTestNotice(env) {
  const url = adminUrl(env);
  const message = testNoticeText({ adminUrl: url });
  const out = await dispatch(env, {
    subject: '【測試】審核通知',
    message,
    payload: { type: 'test', message, adminUrl: url },
  });
  if (out.empty) throw Object.assign(new Error('還沒有設定任何通知管道'), { status: 400 });
  return out;
}
export function schedulePendingNotice(ctx, env, info) {
  try {
    const job = sendPendingNotice(env, info).catch(e => {
      console.log(JSON.stringify({ level: 'error', event: 'pending_notice', error: String(e && e.message || e) }));
    });
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(job);
  } catch (e) {
    console.log(JSON.stringify({ level: 'error', event: 'pending_notice', error: String(e && e.message || e) }));
  }
}

/** 推一則 LINE 訊息給某個使用者（用管理後台設定的官方帳號 Channel Access Token）。回傳 { ok, error } */
export async function pushLine(env, to, text) {
  const token = await readSecret(env, 'notify:lineToken');
  if (!token) return { ok: false, error: '管理者還沒有設定 LINE 官方帳號（Channel Access Token）' };
  try {
    const r = await fetch('https://api.line.me/v2/bot/message/push', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ to, messages: [{ type: 'text', text: String(text).slice(0, 4900) }] }),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) {
      const e = await errorText(r);
      const quota = linePushErrorText(r.status, e);
      if (quota) return { ok: false, error: quota, status: 429 };
      // 不是好友或已封鎖官方帳號：LINE 不讓推播，說清楚怎麼辦
      if (r.status === 400 || r.status === 403 || r.status === 404) return { ok: false, error: '還不是 LINE 官方帳號好友（或已封鎖），收不到通知；請在 LINE 加官方帳號為好友（' + e + '）' };
      return { ok: false, error: e };
    }
    return { ok: true };
  } catch (e) { return { ok: false, error: String(e && e.message || e).slice(0, 180) }; }
}

/** 官方帳號的 LINE ID（例如 @123abcd）與名稱，給前台做「加好友」連結；抓不到就回空的 */
let _oa = null;
export async function lineOfficial(env) {
  if (_oa && Date.now() - _oa.at < 3600e3) return _oa.v;
  const token = await readSecret(env, 'notify:lineToken');
  if (!token) return { basicId: '', name: '', addUrl: '' };
  try {
    const r = await fetch('https://api.line.me/v2/bot/info', { headers: { authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(6000) });
    if (!r.ok) return { basicId: '', name: '', addUrl: '', error: 'HTTP ' + r.status };
    const d = await r.json();
    const basicId = String(d.basicId || '');
    const v = { basicId, name: String(d.displayName || ''), addUrl: basicId ? 'https://line.me/R/ti/p/' + encodeURIComponent(basicId) : '' };
    _oa = { at: Date.now(), v };
    return v;
  } catch (e) { return { basicId: '', name: '', addUrl: '', error: String(e && e.message || e).slice(0, 120) }; }
}

/** 本月推播額度與已用則數（都是唯讀端點，不扣額度；不快取）。沒設 token 回 null；失敗回 { error }，不含 token */
export async function lineQuota(env, fetchFn = fetch) {
  const token = await readSecret(env, 'notify:lineToken');
  if (!token) return null;
  const get = async url => {
    const r = await fetchFn(url, { headers: { authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(6000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    try { return await r.json(); } catch { throw new Error('回來的不是 JSON'); }
  };
  try {
    const [q, c] = await Promise.all([get('https://api.line.me/v2/bot/message/quota'), get('https://api.line.me/v2/bot/message/quota/consumption')]);
    return { type: String((q && q.type) || ''), value: q && q.value, totalUsage: Number((c && c.totalUsage) || 0) };
  } catch (e) { return { error: String(e && e.message || e).split(token).join('••••').slice(0, 120) }; }
}
