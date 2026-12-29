import { todayLocal } from './ui.js';
import { VERSE_COLOR } from './verse-color.js';
export { VERSE_COLOR };
import { isStorageQuotaError, storageError } from './storage-space.js';
import { resolveSave, keyHashes } from './save-merge.js';
// 設定（localStorage）與聚會專案（IndexedDB）
const DEFAULTS = {
  apiKey: '',
  anthropicKey: '',
  groqKey: '',                     // 選填：Groq 免費語音辨識（Whisper）
  groqModel: 'whisper-large-v3',
  openaiKey: '',                   // 選填：OpenAI 語音辨識（gpt-transcribe）；真正的金鑰只在後端
  openaiModel: 'gpt-transcribe',   // 只是顯示用：實際用哪個模型由後端決定（舊的 gpt-4o-transcribe 系列 2027-02-26 關閉）
  openaiTextModel: 'gpt-6.2-sol',   // OpenAI 文字工作用的模型（後台設定）
  deepseekKey: '',                 // 選填：DeepSeek 文字備援；真正的金鑰只在後端
  xaiKey: '',                      // 選填：Grok（xAI）語音辨識；真正的金鑰只在後端
  geminiTier: '1',                 // Gemini 方案（後台設定）：1＝每段最長 3.5 分鐘並錯開送出；2＝不限速
  claudeModel: 'claude-sonnet-5-5',
  quoteEngine: 'auto',            // auto（有 Claude 金鑰就用 Claude）| claude | gemini
  quoteDomains: 'lsmchinese.org\nbibleread.online\nbibletool.online\nministrybooks.org\nlogos-rhema.com',
  models: {
    ocr: 'gemini-4-neon',          // 綱要 OCR：版面、層級要準
    transcribe: 'gemini-3.5-transcribe', // 專用語音轉文字
    light: 'gemini-4-hydrogen',    // 簡單工作：去贅字、分段
    analyze: 'gemini-4-neon',      // 難的工作：校正、引用核對、翻譯、標註
  },
  engine: 'scribe',                // scribe（0.43.0 預設：經後端 Scribe → Cloudflare Whisper）| transcribe | llm | groq | openai | xai
  geminiAudio: false,              // 後台設定：Gemini 聽音訊要管理者明確打開（scribe 都失敗時才交給 Gemini）
  legacyDirectFallback: false,     // 後台設定：Scribe／Cloudflare 都失敗時是否再試 OpenAI 語音／Grok 語音
  chunkMin: 9,
  paper: 'A4',                     // A4 | Letter
  fontBody: '新細明體',
  fontTitle: '標楷體',
  quoteMark: '『』',               // 『』 | “”
  bookMark: '《》',                // 《》 | none
  wording: true,
  autoQuotes: true,               // 逐字稿做完後自動核對宣讀的書報（吻合度高的直接採用出版原文）
  matchThreshold: 70,
  pdfMode: 'sharp',              // 舊欄位，0.30.35 起 PDF 改走瀏覽器列印，介面已不再顯示
  keepReadingLine: true,
  vocabExtra: '',
  colors: { outline: '#000000', verse: VERSE_COLOR, transcript: '#1F3A68' },
  theme: 'warm',
};

function merge(a, b) {
  const o = { ...a };
  for (const k in b) o[k] = (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object') ? merge(a[k], b[k]) : b[k];
  return o;
}

// 金鑰與模型由管理者在後台設定；登入後從後端取得，蓋過本機設定（不存進 localStorage）
const SERVER_KEYS = ['models', 'engine', 'groqModel', 'openaiModel', 'openaiTextModel', 'geminiTier', 'claudeModel', 'quoteEngine', 'quoteDomains', 'sharedVocab', 'textOrder', 'groqTextModel', 'live', 'geminiAudio', 'legacyDirectFallback'];
export const settings = {
  _c: null, _srv: null,
  _local() {
    if (!this._c) {
      try { this._c = merge(DEFAULTS, JSON.parse(localStorage.getItem('rt.settings') || '{}')); }
      catch { this._c = merge(DEFAULTS, {}); }
      // 舊預設 25 分鐘一段過長，長錄音容易出現重複幻覺；未自行改成其他值的改為 9 分鐘
      if (this._c.chunkMin === 25) {
        this._c.chunkMin = 9;
        try { localStorage.setItem('rt.settings', JSON.stringify(this._c)); } catch {}
      }
    }
    return this._c;
  },
  get() {
    const c = this._local();
    if (!this._srv) return { ...c, apiKey: '', anthropicKey: '', groqKey: '', openaiKey: '', xaiKey: '', deepseekKey: '' };
    const o = { ...c };
    for (const k of SERVER_KEYS) if (this._srv[k] != null) o[k] = this._srv[k];
    const have = this._srv.have || {};
    // 這三個欄位只表示「後端有沒有設定」，真正的金鑰不會到前台
    o.apiKey = have.gemini ? 'server' : ''; o.anthropicKey = have.anthropic ? 'server' : ''; o.groqKey = have.groq ? 'server' : ''; o.openaiKey = have.openai ? 'server' : ''; o.xaiKey = have.xai ? 'server' : ''; o.deepseekKey = have.deepseek ? 'server' : '';
    // scribe 不看 have.*：金鑰在後端（Worker secret），後端沒設 ElevenLabs 金鑰時會直接改用 Cloudflare Whisper
    if (o.engine === 'groq' && !have.groq) o.engine = 'transcribe';
    if (o.engine === 'openai' && !have.openai) o.engine = 'transcribe';
    if (o.engine === 'xai' && !have.xai) o.engine = 'transcribe';
    return o;
  },
  applyServer(cfg) { this._srv = cfg || null; },
  set(patch) {
    const p = { ...patch }; for (const k of SERVER_KEYS) delete p[k];
    this._c = merge(this._local(), p); try { localStorage.setItem('rt.settings', JSON.stringify(this._c)); } catch {} return this.get();
  },
  defaults: DEFAULTS,
};

/* ---------- IndexedDB ---------- */
let _db;
function db() {
  if (_db) return _db;
  _db = new Promise((res, rej) => {
    const r = indexedDB.open('recovery-transcript', 2);
    r.onupgradeneeded = () => {
      const d = r.result;
      // 只加新表，不刪、不改既有的聚會與檔案資料
      if (!d.objectStoreNames.contains('projects')) d.createObjectStore('projects', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('blobs')) d.createObjectStore('blobs');
      if (!d.objectStoreNames.contains('syncQueue')) d.createObjectStore('syncQueue', { keyPath: 'id' });
    };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  return _db;
}
async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode); const s = t.objectStore(store);
    const req = fn(s);
    t.oncomplete = () => res(req && req.result); t.onerror = () => rej(isStorageQuotaError(t.error) ? storageError(t.error) : t.error);
  });
}

/** 同一個交易裏做好幾步：fn(store, done)；交易完成後回傳 done(value) 給的值 */
async function txSteps(store, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, 'readwrite'); const s = t.objectStore(store);
    let out;
    fn(s, v => { out = v; });
    t.oncomplete = () => res(out);
    t.onerror = () => rej(isStorageQuotaError(t.error) ? storageError(t.error) : t.error);
    t.onabort = () => rej(t.error || new Error('佇列寫入中止'));
  });
}

/* 0.36.0：刪除紀錄（localStorage，所有分頁共用、同步讀得到）。每場一個鍵（rt.del.<id>），
   兩個分頁同時刪不同聚會也不會互相蓋掉；只留 60 天、最多 300 筆 */
export const DELETED_KEY = 'rt.del.';
const hasLS = () => typeof localStorage !== 'undefined' && localStorage;
export function isDeletedId(id) {
  try { return !!(hasLS() && id && localStorage.getItem(DELETED_KEY + id)); } catch { return false; }
}
export function markDeleted(id, now = Date.now()) {
  if (!hasLS() || !id) return;
  try { localStorage.setItem(DELETED_KEY + id, String(now)); } catch { /* 存不下就算了 */ }
  try {
    const all = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(DELETED_KEY)) all.push([k, Number(localStorage.getItem(k)) || 0]);
    }
    all.sort((x, y) => y[1] - x[1]);
    all.forEach(([k, t], n) => { if (n >= 300 || now - t >= 60 * 864e5) localStorage.removeItem(k); });
  } catch { /* 清不掉就算了 */ }
}

const afterSaveHooks = [];
/** 本機存檔成功後的輕量回呼（例如公開協作同步）。不可丟例外擋住存檔。 */
export function onProjectSave(fn) { if (typeof fn === 'function') afterSaveHooks.push(fn); }

/* 0.34.1：每場聚會最近幾個版本的欄位雜湊（只記這個分頁讀過或存過的），存檔時用來判斷手上那份改了哪些欄位 */
const revHashes = new Map(); // id -> Map(localRev -> {key: hash})
function rememberHashes(rec) {
  if (!rec || !rec.id) return;
  let m = revHashes.get(rec.id);
  if (!m) { m = new Map(); revHashes.set(rec.id, m); }
  const rev = Number(rec.localRev) || 0;
  if (m.has(rev)) return;
  m.set(rev, keyHashes(rec));
  while (m.size > 12) m.delete(m.keys().next().value);
}
function baseHashes(id, rev) { const m = revHashes.get(id); return (m && m.get(Number(rev) || 0)) || null; }

export const projects = {
  async list() {
    const a = await tx('projects', 'readonly', s => s.getAll());
    // 背景同步多半拿 list() 的那份去存：記下雜湊，存檔時才知道它改了什麼（只記已經有版本號的，避免每次列清單都算一大堆）
    for (const r of a || []) if (r && r.localRev && revHashes.has(r.id)) rememberHashes(r);
    return (a || []).sort((x, y) => y.updated - x.updated);
  },
  async get(id) { const r = await tx('projects', 'readonly', s => s.get(id)); if (r) rememberHashes(r); return r; },
  /**
   * 存一場聚會。0.34.1 起在同一個交易裏先讀出目前那一份：手上這份比較舊（別的物件剛存過）時，
   * 只寫入手上這份改過的欄位，不會把別人剛存的內容（例如背景同步剛拿到的 serverId，或畫面上剛打的字）蓋回去；
   * 存完把最新內容同步回手上的物件。
   */
  async save(p) {
    const d = await db();
    const result = await new Promise((res, rej) => {
      const t = d.transaction('projects', 'readwrite'); const s = t.objectStore('projects');
      let out = null;
      const g = s.get(p.id);
      g.onsuccess = () => {
        const cur = g.result || null;
        // 0.36.0：別的分頁已經刪掉這場（留有刪除紀錄）：不要用手上這份舊物件把它存回來
        if (!cur && isDeletedId(p.id)) { out = { deleted: true }; try { t.abort(); } catch {} return; }
        out = resolveSave(p, cur, cur ? baseHashes(p.id, p.localRev) : null);
        s.put(out.record);
      };
      t.oncomplete = () => res(out);
      t.onerror = () => rej(isStorageQuotaError(t.error) ? storageError(t.error) : t.error);
      t.onabort = () => {
        if (out && out.deleted) return rej(Object.assign(new Error('這場聚會已經在別的分頁或視窗刪除了，沒有再存回來。'), { code: 'deleted' }));
        rej(isStorageQuotaError(t.error) ? storageError(t.error) : (t.error || new Error('存檔中止')));
      };
    });
    const rec = result.record;
    // 手上的物件變成最新：版本號、時間，以及從目前那份帶進來的欄位
    p.updated = rec.updated; p.localRev = rec.localRev;
    for (const k of result.adopted) { if (k in rec) p[k] = rec[k]; else delete p[k]; }
    rememberHashes(rec);
    for (const fn of afterSaveHooks) try { fn(p); } catch { /* 同步失敗不擋本機存檔 */ }
    return p;
  },
  async remove(id) {
    const p = await this.get(id);
    markDeleted(id);   // 0.36.0：先記下刪除，別的分頁晚到的存檔就不會把它存回來
    await tx('projects', 'readwrite', s => s.delete(id));
    markDeleted(id, Date.now() + 1);   // 刪完再寫一次：別的分頁會再收到通知，這時清單裏已經沒有它
    for (const k of (p && p.blobKeys) || []) await blobs.remove(k);
    if (p && p.recording) await blobs.remove(p.recording.key); // 網頁錄的原始錄音
    for (const ph of (p && p.photos) || []) await blobs.remove(ph.key); // 黑板、圖表照片
    if (p && p.multi) for (const k of await blobs.keys()) if (String(k).startsWith(id + ':mm:')) await blobs.remove(k); // 同場多錄音的原始檔與合併檔
  },
  create({ name, type = 'message', date = todayLocal(), note = '', content = '' }) {
    return this.save({
      id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name, type, date, created: Date.now(), blobKeys: [],
      note, content, collab: false, serverId: null,
      outline: { text: '', lang: 'zh', withVerses: false },
      audio: null,          // {name, size, duration, mode, chunks:[{i,start,dur,blobKey,file,status}]}
      stages: {},           // raw/clean/correct/para/quote/final: string[] 每段（chunk）一份
      corrections: [],      // 語料校正建議
      quotes: [],           // 書報引用核對
      translation: null,    // {dir, chunks:[]}
      merge: null,          // {overrides:{pointIdx: sentenceIdx}}
      analysis: null,       // {tags:{sentenceKey:cat}}
      speakers: {},         // spk_1 → 名字
      minutes: '',          // 會議記錄（會議模式）
    });
  },
};

export const blobs = {
  put(key, blob) { return tx('blobs', 'readwrite', s => s.put(blob, key)); },
  get(key) { return tx('blobs', 'readonly', s => s.get(key)); },
  remove(key) { return tx('blobs', 'readwrite', s => s.delete(key)); },
  keys() { return tx('blobs', 'readonly', s => s.getAllKeys()); },
};

/** 離線同步佇列（加法表；既有 projects／blobs 不動）。 */
export const syncQueue = {
  list() { return tx('syncQueue', 'readonly', s => s.getAll()).then(a => a || []); },
  put(item) { return tx('syncQueue', 'readwrite', s => s.put(item)); },
  remove(id) { return tx('syncQueue', 'readwrite', s => s.delete(id)); },
  // 0.36.0：以下三個都在同一個交易裏先讀再寫，好幾個分頁同時動佇列也不會互相刪掉
  /** 依 key 合併：已有同 key 未完成的就更新內容與 gen（保留原本的 id、順序），沒有就新增；回傳存下的那筆 */
  upsert(item) {
    return txSteps('syncQueue', (s, done) => {
      const all = s.getAll();
      all.onsuccess = () => {
        const prev = (all.result || []).find(x => x.key === item.key && x.status !== 'done');
        const rec = prev ? { ...prev, payload: item.payload, gen: item.gen, updatedAt: item.updatedAt || item.createdAt || Date.now(), status: 'pending', lastError: '' } : item;
        s.put(rec); done(rec);
      };
    });
  },
  /** 只有 gen 沒變才刪（送完這一筆的期間沒有人更新它） */
  removeIf(id, gen) {
    return txSteps('syncQueue', (s, done) => {
      const g = s.get(id);
      g.onsuccess = () => { const cur = g.result; if (cur && cur.gen === gen) { s.delete(id); done(true); } else done(false); };
    });
  },
  /** 只有 gen 沒變才寫入（更新重試次數、狀態） */
  putIf(item, gen) {
    return txSteps('syncQueue', (s, done) => {
      const g = s.get(item.id);
      g.onsuccess = () => { const cur = g.result; if (cur && cur.gen === gen) { s.put(item); done(true); } else done(false); };
    });
  },
};
