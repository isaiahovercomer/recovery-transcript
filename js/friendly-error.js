// 把 API 原始英文錯誤收成一句簡短繁體中文，不把 org、網址或整段原文甩到畫面上。
import { isStorageQuotaError, STORAGE_SHORT } from './storage-space.js';

export function rawErrorText(e) {
  if (e == null) return '';
  if (typeof e === 'string') return e;
  if (e.message) return String(e.message);
  try { return JSON.stringify(e); } catch { return String(e); }
}

const RE_TOO_LARGE = /request too large|tokens per minute|\bTPM\b|context length|maximum context|prompt is too long|too many tokens|reduce the length|input is too long|max.?tokens|token limit/i;
const RE_RATE = /rate limit|頻率限制|冷卻|requests per minute|\bRPM\b|too many requests|resource exhausted.*rate|rate_limit/i;
const RE_QUOTA = /額度不足|額度已用完|quota|RESOURCE_EXHAUSTED|tokens per day|\bTPD\b|\bRPD\b|credit balance|insufficient|billing|spend limit/i;
const RE_TIMEOUT = /逾時|timeout|timed out|等候回應超過|HTTP 524|HTTP 504|HTTP 408|overloaded|524|504/i;
const RE_NETWORK = /網路已中斷|網路斷|連線不穩|Failed to fetch|NetworkError|Load failed|ERR_INTERNET|ERR_NETWORK|offline|The Internet connection appears to be offline|連不上伺服器|連不上後端|網路中斷/i;

export function isNetworkError(e) {
  if (e && typeof e === 'object' && e.network) return true;
  return RE_NETWORK.test(rawErrorText(e));
}
const RE_KEY = /API 金鑰|金鑰無效|invalid api key|api key not valid|incorrect api key|authentication|401|403|PERMISSION_DENIED|UNAUTHENTICATED|invalid.?key/i;
const RE_CANCEL = /已取消|已停止|AbortError|The user aborted/i;
const RE_BUSY = /忙碌|overloaded|529|503|high demand|unavailable/i;
const RE_SERVER = /HTTP 50[0-2]|internal error|server error|unavailable/i;

export function isRequestTooLarge(e) {
  if (e && e.tooLarge) return true;
  return RE_TOO_LARGE.test(rawErrorText(e));
}

function looksShortChinese(s) {
  const t = String(s || '').trim();
  if (!t || t.length > 80) return false;
  if (/org[_-]|https?:\/\/|tokens per minute|Request too large|RESOURCE_EXHAUSTED|API_KEY/i.test(t)) return false;
  const cjk = (t.match(/[\u3400-\u9fff]/g) || []).length;
  return cjk >= Math.max(4, t.length * 0.4);
}

/** 一句簡短清楚的繁體中文錯誤說明，不含技術細節。 */
export function friendlyErrorMessage(e) {
  const raw = rawErrorText(e).trim();
  const status = e && typeof e === 'object' ? e.status : undefined;
  if (e && typeof e === 'object' && (e.cancelled || e.stopped) || RE_CANCEL.test(raw)) return '已取消。';
  if (/^AI 都沒有成功：/.test(raw)) return raw;   // 0.56.1：已經把每一家的原因說清楚了
  if (isStorageQuotaError(e) || /儲存空間不夠|QuotaExceeded|quota exceeded|NS_ERROR_DOM_QUOTA_REACHED/i.test(raw)) {
    return STORAGE_SHORT;
  }
  if (e && typeof e === 'object' && e.tooLarge || RE_TOO_LARGE.test(raw)) {
    return '這段文字太長，超過模型單次上限，會自動再切短或請換模型再試。';
  }
  if (status === 429 || RE_RATE.test(raw)) {
    return '模型冷卻中（頻率限制）。';
  }
  if (e && typeof e === 'object' && e.quota || status === 402 || RE_QUOTA.test(raw)) {
    return '這個模型的額度暫時用完，請稍後再試或改用其他模型。';
  }
  if (e && typeof e === 'object' && (e.timeout || e.network) && RE_NETWORK.test(raw) && !RE_TIMEOUT.test(raw)) {
    return '網路已中斷，恢復連線後可接著處理。';
  }
  if (e && typeof e === 'object' && e.network || RE_NETWORK.test(raw)) {
    return '網路已中斷，恢復連線後可接著處理。';
  }
  if (e && typeof e === 'object' && e.timeout || status === 524 || status === 504 || status === 408 || RE_TIMEOUT.test(raw)) {
    return '模型回應太久逾時，請再試一次。';
  }
  if (status === 401 || status === 403 || RE_KEY.test(raw)) {
    return 'API 金鑰無效，請到設定檢查。';
  }
  if (status === 529 || status === 503 || RE_BUSY.test(raw)) {
    return '模型目前忙碌，請稍後再試或改用其他模型。';
  }
  if ((status >= 500 && status <= 599) || RE_SERVER.test(raw)) {
    return '模型服務暫時出了問題，請稍後再試。';
  }
  if (/location is not supported/i.test(raw)) return 'AI 服務拒絕了這個連線地區（User location is not supported），請稍後再試；若一直如此請通知管理者。';
  if (looksShortChinese(raw)) return raw.replace(/[。．.]*$/, '。');
  return GENERIC_FAIL;
}
export const GENERIC_FAIL = '這次沒有完成，請再試一次。';
/** 看不出原因時，不只說「請再試一次」：把實際的錯誤原因附在後面（去掉網址與金鑰樣式，最多約 140 字）。 */
export function friendlyWithReason(e) {
  const f = friendlyErrorMessage(e);
  if (f !== GENERIC_FAIL) return f;
  const raw = rawErrorText(e).replace(/https?:\/\/\S+/g, '').replace(/\b(AIza[\w-]{10,}|sk-[\w-]{10,}|gsk_[\w-]{10,})\b/g, '').replace(/\s+/g, ' ').trim();
  const code = e && typeof e === 'object' && e.status ? `HTTP ${e.status} ` : '';
  const why = (code + raw).slice(0, 140).trim();
  return why ? `${GENERIC_FAIL}（原因：${why}）` : f;
}

/** 文字類單次請求逾時（毫秒）。已切小段時不必傻等 85 秒。 */
export function textTimeoutMs(chars = 0, kind = 'text') {
  const n = Math.max(0, Number(chars) || 0);
  if (kind === 'extract' || kind === 'short' || kind === 'detect') {
    return Math.min(25000, Math.max(20000, 20000 + Math.floor(n / 800) * 1000));
  }
  if (kind === 'translate') {
    // 閒置無資料才換備援（35–45 秒）；只要串流持續有輸出就不要掐斷
    return Math.min(45000, Math.max(35000, 35000 + Math.min(10000, Math.floor(n / 4000) * 1000)));
  }
  const base = 28000;
  const extra = Math.floor(n / 200) * 1000;
  return Math.min(45000, Math.max(25000, base + Math.min(15000, extra)));
}

/** 整次串流最長等待。翻譯大段給 300 秒；其他工作至少 180 秒。 */
export function textMaxTimeoutMs(chars = 0, kind = 'text') {
  if (kind === 'translate') return 300000;
  return Math.max(180000, textTimeoutMs(chars, kind));
}

export function inputTextLength(parts, system) {
  let n = String(system || '').length;
  for (const p of parts || []) n += String(p && p.text || '').length;
  return n;
}
