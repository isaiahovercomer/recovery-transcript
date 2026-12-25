// 每日自我檢查（1.16.0）：語料、前台網站、各家金鑰、LINE 官方帳號。
// 起因：2026-11-26～28 語料網址回 404，經文三天附不出來，沒有人發現。
// - 每 10 分鐘的排程都會問一次「今天檢查過了嗎」；台北時間早上 8 點以後、當天還沒檢查才做（半夜不吵人，漏一拍也會補）。
// - 有「壞了」的項目 → 用「審核通知設定」裏的管道通知管理者（每天最多一次）；恢復正常時再通知一次。
// - 結果存在 settings 的 selfcheck:last，管理後台看得到；也可以在後台按「現在檢查一次」（不發通知）。
// - 只看「通不通、對不對」：金鑰只檢查是否有效，不檢查額度；不會花 AI 的錢（各家都是列出模型的免費端點）。
import { getSetting, setSetting } from './secrets.js';
import { CORPUS_BASES } from '../../js/text.js';
import { STT_DEPRECATED, STT_SHUTDOWN_MS } from './openai-stt.js';

export const LAST_KEY = 'selfcheck:last';    // 最近一次檢查的結果（JSON）
export const ALERT_KEY = 'selfcheck:alert';  // 已經通知過、還沒恢復的異常（JSON）；恢復後刪掉
export const CHECK_HOUR = 8;                 // 台北時間幾點以後才做每日檢查
const TZ = 'Asia/Taipei';
const KEY_ZH = { gemini: 'Gemini', groq: 'Groq', anthropic: 'Claude', openai: 'OpenAI', xai: 'xAI（Grok）', deepseek: 'DeepSeek', deepgram: 'Deepgram' };

const short = e => String((e && e.message) || e || '').replace(/\s+/g, ' ').slice(0, 140);
/** 台北時間「11/30 08:05」。自己組字串：Intl 直接排出來的會夾特殊空白，而且各執行環境不一樣。 */
function taipeiClock(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return `${Number(p.month)}/${Number(p.day)} ${String(Number(p.hour) % 24).padStart(2, '0')}:${p.minute}`;
}
/** 台北時間的日期（2026-11-30）與幾點 */
export function taipeiDay(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24 };
}

/** 做一次；失敗就等一下再試一次（半夜偶發的連線失敗不算壞）。fn 丟例外＝失敗。 */
async function twice(fn, wait) {
  try { return await fn(); }
  catch { await wait(); return fn(); }
}
async function getJson(fetchFn, url) {
  const r = await fetchFn(url, { signal: AbortSignal.timeout(10000), headers: { 'cache-control': 'no-cache' } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  try { return await r.json(); } catch { throw new Error('回來的不是 JSON'); }
}

/** 一個語料來源：約三16 讀得到「神愛世人」（語料裏寫成「神愛世[人]」，方括號是補字記號）、詩歌目錄有東西。 */
async function probeCorpus(base, fetchFn) {
  const book = await getJson(fetchFn, base + 'bible/John.json');
  const v = book && book.c && book.c['3'] && book.c['3'].find(x => x[0] === 16);
  if (!v || !/神愛世人/.test(String(v[2] || '').replace(/[\[\]［］]/g, ''))) throw new Error('經文檔讀得到，但約三16 的內容不對');
  const hymns = await getJson(fetchFn, base + 'hymns.json');   // { fields: […], rows: […] }
  const rows = Array.isArray(hymns) ? hymns : (hymns && hymns.rows);
  if (!Array.isArray(rows) || !rows.length) throw new Error('詩歌目錄是空的');
}

/**
 * 檢查一次，不發通知、不存檔。回 { at, items: [{ id, label, level, detail }], bad, warn }
 * level：ok 正常｜bad 壞了（會通知）｜warn 要留意（不通知：這次沒連上、或備援不能用）｜skip 沒有設定
 * deps：{ keyNames, getKey, testKey, lineOfficial, lineQuota?, fetch?, wait? }；nowMs 是「現在」（測試可以指定）
 */
export async function runSelfCheck(env, deps, nowMs = Date.now()) {
  const fetchFn = deps.fetch || fetch;
  const wait = deps.wait || (() => new Promise(r => setTimeout(r, 3000)));
  const items = [];
  const add = (id, label, level, detail = '') => items.push({ id, label, level, detail });

  // 1. 語料（js/text.js 的 CORPUS_BASES，前後端查經文、詩歌都照這個順序一個一個試）
  //    主要來源壞了＝要通知（即使備援還在）；每個都壞＝經文、詩歌整個查不到。
  //    主要來源正常、只有備援不能用＝不影響使用，只標「要留意」不通知（2026-11 起舊的 github.io 來源就是這樣）。
  const corpus = await Promise.all(CORPUS_BASES.map(b => twice(() => probeCorpus(b, fetchFn), wait).then(() => '', e => short(e))));
  const allDown = corpus.every(Boolean);
  corpus.forEach((e, i) => {
    const label = i === 0 ? '經文與詩歌語料（主要來源）' : `經文與詩歌語料（備援 ${i}）`;
    if (!e) add('corpus:' + i, label, 'ok');
    else if (allDown) add('corpus:' + i, label, 'bad', e + '；每個來源都拿不到，經文與詩歌現在查不到');
    else if (i === 0) add('corpus:' + i, label, 'bad', e + '；目前靠備援，經文還查得到');
    else add('corpus:' + i, label, 'warn', e + '；主要來源正常，不影響使用，但這個備援現在不能用');
  });

  // 2. 前台網站
  const app = String(env.APP_URL || '').trim();
  if (app) {
    await twice(async () => { const d = await getJson(fetchFn, app.replace(/\/?$/, '/') + 'version.json'); if (!d || !d.version) throw new Error('version.json 裏沒有版本號'); return d.version; }, wait)
      .then(v => add('site', '前台網站', 'ok', 'v' + v), e => add('site', '前台網站', 'bad', short(e)));
  }

  // 3. 各家金鑰：沒設定的略過；被拒絕（401／403／金鑰無效）＝壞了；其餘（限速、對方當機、連不上）只當這次沒連上
  await Promise.all(deps.keyNames.map(async name => {
    const label = (KEY_ZH[name] || name) + ' 金鑰';
    let key = '';
    try { key = await deps.getKey(env, name); } catch (e) { return add('key:' + name, label, 'bad', '金鑰解不開：' + short(e)); }
    if (!key) return add('key:' + name, label, 'skip', '沒有設定');
    try { await twice(() => deps.testKey(env, name), wait); add('key:' + name, label, 'ok'); }
    catch (e) {
      const st = Number(e && e.status) || 0;
      const denied = st === 401 || st === 403 || (st === 400 && /api.?key|credential|unauthori/i.test(short(e)));
      add('key:' + name, label, denied ? 'bad' : 'warn', denied ? '被拒絕：' + short(e) : '這次沒連上（可能是暫時的）：' + short(e));
    }
  }));
  items.sort((a, b) => (a.id.startsWith('key:') ? deps.keyNames.indexOf(a.id.slice(4)) + 10 : 0) - (b.id.startsWith('key:') ? deps.keyNames.indexOf(b.id.slice(4)) + 10 : 0));

  // 4. LINE 官方帳號（完成通知、這個自我檢查的通知都靠它）
  try {
    const oa = await deps.lineOfficial(env);
    if (oa && oa.basicId) add('line', 'LINE 官方帳號', 'ok', oa.name || oa.basicId);
    else if (oa && oa.error) add('line', 'LINE 官方帳號', /401|403/.test(oa.error) ? 'bad' : 'warn', (/401|403/.test(oa.error) ? 'Channel Access Token 被拒絕：' : '這次沒連上：') + oa.error);
    else add('line', 'LINE 官方帳號', 'skip', '沒有設定 Channel Access Token，完成時不會有 LINE 通知');
  } catch (e) { add('line', 'LINE 官方帳號', 'warn', '這次沒連上：' + short(e)); }

  // 4b. LINE 本月推播額度（用完的話完成通知、自我檢查通知都送不出去；2026-12 遇過 429）
  try {
    const q = deps.lineQuota ? await deps.lineQuota(env) : null;
    const L = 'LINE 本月推播額度';
    if (!q) add('line-quota', L, 'skip', '沒有設定 Channel Access Token');
    else if (q.error) add('line-quota', L, 'warn', '這次沒查到：' + q.error);
    else if (q.type === 'none') add('line-quota', L, 'ok', `無上限方案，本月已用 ${q.totalUsage} 則`);
    else {
      const used = Number(q.totalUsage) || 0, max = Number(q.value) || 0;
      if (used >= max) add('line-quota', L, 'bad', `LINE 本月推播額度已用完（${used} / ${max}），需等月初重置或升級方案`);
      else if (used / max >= 0.8) add('line-quota', L, 'warn', `LINE 本月推播額度即將用完（${used} / ${max}，剩餘 ${max - used} 則）`);
      else add('line-quota', L, 'ok', `本月推播額度：${used} / ${max}（剩餘 ${max - used} 則）`);
    }
  } catch (e) { add('line-quota', 'LINE 本月推播額度', 'warn', '這次沒查到：' + short(e)); }

  // 5. OpenAI 舊辨識模型（2027-02-26 關閉）：過去 24 小時有沒有哪一段是「gpt-transcribe 不收、退回舊模型」才做出來的。
  //    有才列出來；離關閉日 60 天內算壞了（要通知），更早只標要留意。
  try {
    const marks = STT_DEPRECATED.map(() => '?').join(', ');
    const mk = t => new Date(t + 8 * 3600e3).toISOString().slice(0, 7);   // 和 index.js 的 monthKey 同一個算法；先用 month 縮小範圍（有索引）
    const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM usage WHERE month IN (?, ?) AND provider = 'openai' AND kind = 'transcribe' AND ts > ? AND model IN (${marks})`).bind(mk(nowMs), mk(nowMs - 86400e3), nowMs - 86400e3, ...STT_DEPRECATED).first();
    const n = (row && row.n) || 0;
    if (n) add('stt-legacy', 'OpenAI 舊辨識模型', STT_SHUTDOWN_MS - nowMs < 60 * 86400e3 ? 'bad' : 'warn', `過去 24 小時有 ${n} 段是 gpt-transcribe 不收、退回舊模型才聽出來的；舊模型 2027-02-26 關閉，之後這些段落會失敗`);
  } catch { /* 用量表讀不到就不列這一項 */ }

  // 6. 最大的一場聚會佔多少（資料庫一列上限 2MB；超過就存不進去，要早一點知道）
  try {
    const cols = ['outline_json', 'stages_json', 'translation_json', 'merge_json', 'analysis_json', 'minutes', 'extras_json'];
    const row = await env.DB.prepare(`SELECT MAX(${cols.map(c => `LENGTH(CAST(${c} AS BLOB))`).join(' + ')}) AS n FROM meeting_work`).first();
    const mb = (Number(row && row.n) || 0) / 1e6;
    if (mb) add('work-size', '最大一場聚會的文字資料', mb >= 1.7 ? 'bad' : mb >= 1.2 ? 'warn' : 'ok', `${mb.toFixed(2)} MB（上限 2 MB）${mb >= 1.2 ? '，快到上限，請通知開發者拆分儲存' : ''}`);
  } catch { /* 表還沒建立就不列這一項 */ }

  return { at: nowMs, items, bad: items.filter(x => x.level === 'bad').length, warn: items.filter(x => x.level === 'warn').length };
}

/** 通知文字（LINE／Email 共用）。recovered＝之前通知過的異常現在都好了。 */
export function selfCheckText(res, { adminUrl = '', recovered = false } = {}) {
  const when = taipeiClock(res.at);
  const tail = adminUrl ? `\n管理後台：${adminUrl}` : '';
  if (recovered) return `【逐字稿生成器】之前異常的項目都恢復正常了（${when} 檢查，${res.items.filter(x => x.level === 'ok').length} 項正常）。${tail}`;
  const bad = res.items.filter(x => x.level === 'bad'), warn = res.items.filter(x => x.level === 'warn'), ok = res.items.filter(x => x.level === 'ok');
  return [`【逐字稿生成器】每日自我檢查：${bad.length} 項壞了（${when}）`,
    ...bad.map(x => `✗ ${x.label}：${x.detail}`),
    ...warn.map(x => `△ ${x.label}：${x.detail}`),
    `其餘 ${ok.length} 項正常。修好之後會再通知一次。`].join('\n') + tail;
}

export async function lastSelfCheck(env) {
  try { return JSON.parse(await getSetting(env, LAST_KEY) || 'null'); } catch { return null; }
}

/** 通知管理者：先走「審核通知設定」的管道；那裏沒有設 LINE 時，推給有綁 LINE 的管理者本人。 */
async function notifyAdmins(env, deps, note) {
  let results = [];
  try { results = [...((await deps.sendAdminNotice(env, note)).results || [])]; }
  catch (e) { results.push({ channel: '通知管道', ok: false, error: short(e) }); }
  if (!results.some(x => x.channel === 'LINE 推播')) {
    try {
      const { results: ids } = await env.DB.prepare("SELECT i.sub FROM identities i JOIN users u ON u.id = i.user_id WHERE i.provider = 'line' AND u.role = 'admin' AND u.status = 'approved' LIMIT 5").all();
      for (const row of ids || []) { const r = await deps.pushLine(env, row.sub, note.message); results.push({ channel: 'LINE（管理者本人）', ok: !!r.ok, ...(r.ok ? {} : { error: r.error }) }); }
    } catch (e) { results.push({ channel: 'LINE（管理者本人）', ok: false, error: short(e) }); }
  }
  return results;
}

/**
 * 檢查、存檔、該通知就通知。notify=false（後台手動按）只檢查與存檔。
 * 通知規則：有 bad → 通知（呼叫端一天只叫一次）；沒有 bad 但上次通知過的異常還掛著 → 通知「恢復了」並清掉。
 */
export async function selfCheckAndNotify(env, deps, { notify = true, by = 'auto', now = Date.now() } = {}) {
  const res = await runSelfCheck(env, deps, now);
  res.by = by;
  if (by === 'auto') res.day = taipeiDay(res.at).day;
  if (notify) {
    let alert = null;
    try { alert = JSON.parse(await getSetting(env, ALERT_KEY) || 'null'); } catch { /* 壞掉的紀錄當作沒有 */ }
    const url = deps.adminUrl ? deps.adminUrl(env) : '';
    if (res.bad) {
      const message = selfCheckText(res, { adminUrl: url });
      res.notify = await notifyAdmins(env, deps, { subject: `【逐字稿生成器】自我檢查：${res.bad} 項壞了`, message, payload: { type: 'selfcheck', bad: res.items.filter(x => x.level === 'bad'), at: res.at, adminUrl: url } });
      await setSetting(env, ALERT_KEY, JSON.stringify({ at: res.at, ids: res.items.filter(x => x.level === 'bad').map(x => x.id) }));
    } else if (alert) {
      const message = selfCheckText(res, { adminUrl: url, recovered: true });
      res.notify = await notifyAdmins(env, deps, { subject: '【逐字稿生成器】自我檢查：已恢復正常', message, payload: { type: 'selfcheck', recovered: true, at: res.at, adminUrl: url } });
      await setSetting(env, ALERT_KEY, null);
    }
  }
  // 手動檢查不蓋掉「今天自動檢查過了」的記號
  if (by !== 'auto') { const prev = await lastSelfCheck(env); if (prev && prev.day) res.day = prev.day; }
  await setSetting(env, LAST_KEY, JSON.stringify(res));
  return res;
}

/** 排程每 10 分鐘叫一次：台北時間 CHECK_HOUR 點以後、今天還沒自動檢查過才做。回 true＝這次有做。 */
export async function sweepSelfCheck(env, deps, nowMs = Date.now()) {
  const { day, hour } = taipeiDay(nowMs);
  if (hour < CHECK_HOUR) return false;
  const last = await lastSelfCheck(env);
  if (last && last.day === day) return false;
  // 先記下「今天做過了」再開始：就算檢查到一半逾時，也不會每 10 分鐘重來、重複通知
  await setSetting(env, LAST_KEY, JSON.stringify({ ...(last || { at: 0, items: [], bad: 0, warn: 0 }), day }));
  await selfCheckAndNotify(env, deps, { notify: true, by: 'auto', now: nowMs });
  return true;
}

/** 管理後台：GET 看最近一次；POST 現在檢查一次（不發通知）。 */
export async function handleAdminSelfCheck(env, req, deps) {
  if (req.method === 'POST') return { last: await selfCheckAndNotify(env, deps, { notify: false, by: 'manual' }) };
  return { last: await lastSelfCheck(env) };
}
