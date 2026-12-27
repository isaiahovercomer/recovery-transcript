// 0.47.0：翻譯學習。拿「目標語言的現場口譯錄音」辨識成逐字稿，和 AI 譯文逐段比對，
// 只挑「口譯明顯說得更好」的地方（較自然、較達意、術語較對）交給後端放進「待確認」；
// 管理者在後台一筆一筆選哪個版本好，確認後才變成規則。這裏不會直接改任何譯文或規則。
import { contentFeatures, fuzzyCoverage, featureWeight } from './align-fuzzy.js';

export const CHUNK_CHARS = 1100;      // 每一次比對最多帶多少字的 AI 譯文
export const MIN_SCORE = 0.32;        // 對得上的最低分（低於這個就當作這一段口譯沒講到、略過）
export const MAX_LESSONS_PER_CHUNK = 6;

/** 把譯文切成幾塊（照段落，每塊不超過 CHUNK_CHARS；太長的段落照句子再切） */
export function chunkTranslation(text, max = CHUNK_CHARS) {
  const paras = String(text || '').split(/\n{1,}/).map(s => s.trim()).filter(Boolean);
  const pieces = [];
  for (const p of paras) {
    if (p.length <= max) { pieces.push(p); continue; }
    const sents = p.match(/[^。！？!?.]+[。！？!?.]*["”」』）)]*\s*/g) || [p];
    let cur = '';
    for (const s of sents) { if (cur && (cur + s).length > max) { pieces.push(cur.trim()); cur = ''; } cur += s; }
    if (cur.trim()) pieces.push(cur.trim());
  }
  const out = [];
  let cur = '';
  for (const p of pieces) {
    if (cur && (cur.length + p.length + 1) > max) { out.push(cur); cur = ''; }
    cur += (cur ? '\n' : '') + p;
  }
  if (cur) out.push(cur);
  return out;
}

/** 把口譯逐字稿切成小單位（句子），每個單位附上特徵 */
export function interpUnits(text) {
  const raw = String(text || '').split(/\n+/).flatMap(l => l.match(/[^。！？!?.]+[。！？!?.]*["”」』）)]*\s*/g) || []).map(s => s.trim()).filter(Boolean);
  return raw.map(t => ({ t, f: contentFeatures(t) }));
}

const joinUnits = arr => (/[A-Za-z]/.test(arr.join('')) ? arr.join(' ') : arr.join(''));

/** 每一塊 AI 譯文，在口譯逐字稿裏找最像的一段（往後找，不倒退）。回傳 [{ai, interp, score}]；對不上的 interp 是 '' */
export function pairChunks(aiText, interpText, { max = CHUNK_CHARS } = {}) { return pairBlocks(chunkTranslation(aiText, max), interpText); }
/** 同上，但塊已經切好（chunks＝字串陣列，回傳的順序和它一致） */
export function pairBlocks(chunks, interpText) {
  const units = interpUnits(interpText);
  const N = units.length;
  const df = new Map();
  for (const u of units) { for (const g of u.f.bi) df.set('b' + g, (df.get('b' + g) || 0) + 1); for (const c of u.f.uni) df.set('u' + c, (df.get('u' + c) || 0) + 1); }
  const weightOf = (g, isUni) => featureWeight(df.get((isUni ? 'u' : 'b') + g) || 0, N, isUni);
  const out = [];
  let from = 0;
  for (const ai of chunks) {
    if (!N) { out.push({ ai, interp: '', score: 0 }); continue; }
    const pf = contentFeatures(ai);
    const want = ai.length * 1.25;
    const ahead = Math.max(120, Math.ceil(N * 0.25));
    let best = { score: 0, s: -1, e: -1 };
    for (let s = from; s < Math.min(N, from + ahead); s += 2) {
      let e = s, len = 0;
      while (e < N && len < want) { len += units[e].t.length; e++; }
      const r = fuzzyCoverage(pf, units.slice(s, e).map(u => u.f), weightOf);
      if (r.score > best.score) best = { score: r.score, s, e };
    }
    if (best.s < 0 || best.score < MIN_SCORE) { out.push({ ai, interp: '', score: best.score }); continue; }
    // 前後各放寬一句，避免切在句子中間
    const s2 = Math.max(0, best.s - 1), e2 = Math.min(N, best.e + 1);
    out.push({ ai, interp: joinUnits(units.slice(s2, e2).map(u => u.t)), score: best.score });
    from = Math.max(from, best.s);
  }
  return out;
}

export function judgePrompt(dir) {
  const [from, to] = dir === 'zh2en' ? ['中文', '英文'] : ['英文', '中文'];
  return `你是${from}到${to}的職事信息翻譯審稿人。下面有兩份同一段內容的${to}：
A＝AI 翻譯；B＝現場口譯員的逐字稿（語音辨識來的，可能有錯字、漏字、口語贅詞）。

任務：找出「B 明顯比 A 好」的地方——A 太生硬、冰冷、直譯、不達意，或術語／用語不是職事信息慣用的說法，而 B 說得更自然、更貼近原意或更合職事用語。
規則：
1. 只列 B 明顯較好的地方，最多 ${MAX_LESSONS_PER_CHUNK} 筆；沒有就回空陣列。
2. 口譯是即時的，常有漏譯、簡化、說錯、改口：這些一律不要列。只是換個說法、意思一樣、難分好壞的，也不要列。
3. 語音辨識的錯字（同音字、斷句怪）不是口譯員的問題，要自己判斷，別拿來當 B 的寫法。
4. 若只是一個詞的差別，填 term_from（A 的用詞）和 term_to（B 的用詞，要是通用的說法）；若是整句語氣、句型的差別，填 style（一句通用的寫法規則，不要提到這一段的具體內容）。
5. ai 和 interp 各摘出有差異的那一小句（原文照抄，不要改寫，各不超過 150 字）。
只回 JSON：{"lessons":[{"ai":"…","interp":"…","better":"interp","reason":"一句話說明為什麼 B 好","term_from":"","term_to":"","style":""}]}`;
}

/** 整理 AI 回傳：只收有 ai、interp、且確實出現在對應文字裡的 */
export function cleanLessons(data, pair) {
  const list = data && Array.isArray(data.lessons) ? data.lessons : [];
  const norm = s => String(s || '').replace(/\s+/g, '');
  const out = [];
  for (const x of list.slice(0, MAX_LESSONS_PER_CHUNK)) {
    const ai = String(x && x.ai || '').trim(), interp = String(x && x.interp || '').trim();
    if (!ai || !interp || norm(ai) === norm(interp)) continue;
    if (!norm(pair.ai).includes(norm(ai).slice(0, 12)) || !norm(pair.interp).includes(norm(interp).slice(0, 12))) continue;   // 不是從原文摘的，丟掉
    out.push({ ai: ai.slice(0, 600), interp: interp.slice(0, 600), better: 'interp', reason: String(x.reason || '').slice(0, 300),
      term_from: String(x.term_from || '').trim().slice(0, 80), term_to: String(x.term_to || '').trim().slice(0, 80), style: String(x.style || '').trim().slice(0, 200) });
  }
  return out;
}

const SEG_SEC = 600;   // 口譯錄音每 10 分鐘切一段送辨識

/** 把口譯錄音辨識成逐字稿（能切的格式切成 10 分鐘一段；不能切的整檔送，最多 100MB） */
export async function transcribeRecording(file, { terms = [], onProgress = () => {}, signal } = {}) {
  const { scribeTranscribe } = await import('./stt.js');
  const { probeAudio, sliceAudio, blobSource } = await import('./audio-slice.js');
  const src = blobSource(file);
  const info = await probeAudio(src);
  if (!info || !info.sliceable || !(info.duration > SEG_SEC * 1.2)) {
    onProgress({ text: '辨識口譯錄音…', pct: 0 });
    const r = await scribeTranscribe(file, { name: file.name || 'audio.m4a', terms, durSec: info && info.duration || 0, signal });
    return String(r.text || '').trim();
  }
  const parts = [];
  const n = Math.ceil(info.duration / SEG_SEC);
  for (let i = 0; i < n; i++) {
    if (signal && signal.aborted) throw new Error('已取消');
    onProgress({ text: `辨識口譯錄音（${i + 1}／${n}）…`, pct: i / n });
    const sl = await sliceAudio(src, info, i * SEG_SEC, SEG_SEC);
    const blob = new Blob([sl.bytes], { type: sl.mime });
    const r = await scribeTranscribe(blob, { name: 'seg' + i + '.' + sl.ext, terms, durSec: sl.dur, signal });
    parts.push(String(r.text || '').trim());
  }
  return parts.filter(Boolean).join('\n');
}

/** 逐塊請 AI 比對；回傳全部待送的差異 */
export async function findLessons(dir, aiText, interpText, { onProgress = () => {}, signal, model } = {}) {
  const { generateJSON } = await import('./gemini.js');
  const pairs = pairChunks(aiText, interpText).filter(x => x.interp);
  const all = [];
  for (let i = 0; i < pairs.length; i++) {
    if (signal && signal.aborted) throw new Error('已取消');
    onProgress({ text: `比對譯文與口譯（${i + 1}／${pairs.length}）…`, pct: i / Math.max(1, pairs.length) });
    try {
      const { data } = await generateJSON([{ text: `A（AI 翻譯）：\n${pairs[i].ai}\n\nB（現場口譯逐字稿）：\n${pairs[i].interp}` }],
        { system: judgePrompt(dir), model, thinking: 'low', signal });
      all.push(...cleanLessons(data, pairs[i]));
    } catch (e) { if (signal && signal.aborted) throw e; /* 這一塊失敗就略過，不影響其他塊 */ }
  }
  return { lessons: all, matched: pairs.length };
}

/** 送到後端「待確認」 */
export async function submitLessons(dir, lessons, meetingId) {
  if (!lessons.length) return { added: 0, duplicate: 0 };
  const { api } = await import('./auth.js');
  let added = 0, duplicate = 0;
  for (let i = 0; i < lessons.length; i += 50) {
    const r = await api('/translate/lessons', { method: 'POST', body: { dir, meetingId: meetingId || '', lessons: lessons.slice(i, i + 50) } });
    added += r.added | 0; duplicate += r.duplicate | 0;
  }
  return { added, duplicate };
}

/** 附在翻譯提示後面的文字（沒有規則就是空字串）；前台本機翻譯和後端翻譯共用 */
export function rulesNotes(rules) {
  if (!rules || (!(rules.glossary || []).length && !(rules.style || []).length)) return '';
  const parts = ['\n\n【管理者確認過的翻譯偏好（優先於一般用法；與上面的規則衝突時以這裡為準）】'];
  if (rules.glossary.length) parts.push('術語：' + rules.glossary.join('；'));
  if (rules.style.length) parts.push('寫法：\n' + rules.style.map((t, i) => `${i + 1}）${t}`).join('\n'));
  return parts.join('\n');
}

const rulesCache = new Map();
/** 前台本機翻譯用：向後端取管理者確認過的規則（快取 5 分鐘；取不到就當沒有） */
export async function rulesNotesFor(dir) {
  const hit = rulesCache.get(dir);
  if (hit && Date.now() - hit.t < 300000) return hit.v;
  let v = '';
  try { const { api } = await import('./auth.js'); v = rulesNotes(await api('/translate/rules?dir=' + dir)); } catch { v = ''; }
  rulesCache.set(dir, { t: Date.now(), v });
  return v;
}

/* ---------- 0.47.7：先上傳、後端慢慢辨識與比對 ---------- */
export const LEARN_PART = 8 * 1024 * 1024;

/** 登記工作、分段上傳錄音、通知後端開始。回傳工作 id；上傳完手機就可以離開網頁 */
export async function uploadLearnJob(file, { dir, text, meetingId, onProgress = () => {}, signal } = {}) {
  const { api, apiRaw } = await import('./auth.js');
  const job = await api('/translate/learn-jobs', { method: 'POST', body: { dir, text, name: file.name || '口譯錄音', mime: file.type || 'audio/mpeg', size: file.size, meetingId: meetingId || '' } });
  const part = job.partSize || LEARN_PART;
  const total = Math.ceil(file.size / part);
  try {
    for (let n = 1; n <= total; n++) {
      if (signal && signal.aborted) throw new Error('已取消');
      onProgress({ sent: (n - 1) * part, total: file.size });
      let lastErr;
      for (let k = 0; k < 4; k++) {   // 每一段最多試 4 次（手機網路不穩時）
        try {
          await apiRaw(`/translate/learn-jobs/${encodeURIComponent(job.id)}/part?part=${n}`, { method: 'PUT', body: file.slice((n - 1) * part, n * part), headers: { 'Content-Type': 'application/octet-stream' } });
          lastErr = null; break;
        } catch (e) { lastErr = e; if (e && e.status && e.status < 500 && e.status !== 429) break; await new Promise(r => setTimeout(r, 1500 * (k + 1))); }
      }
      if (lastErr) throw lastErr;
    }
    onProgress({ sent: file.size, total: file.size });
    await api(`/translate/learn-jobs/${encodeURIComponent(job.id)}/complete`, { method: 'POST', body: {} });
  } catch (e) {
    try { const { apiRaw: raw } = await import('./auth.js'); await raw(`/translate/learn-jobs/${encodeURIComponent(job.id)}`, { method: 'DELETE' }); } catch { /* 清不掉就留給後端 12 小時後自動清 */ }
    throw e;
  }
  return job.id;
}

export async function listLearnJobs(meetingId) {
  const { api } = await import('./auth.js');
  return (await api('/translate/learn-jobs' + (meetingId ? '?meeting=' + encodeURIComponent(meetingId) : ''))).jobs || [];
}
export async function retryLearnJob(id) {
  const { api } = await import('./auth.js');
  return api(`/translate/learn-jobs/${encodeURIComponent(id)}/retry`, { method: 'POST', body: {} });
}
export async function deleteLearnJob(id) {
  const { apiRaw } = await import('./auth.js');
  return apiRaw(`/translate/learn-jobs/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** 一個工作現在的說明文字 */
export function learnJobText(j) {
  if (j.status === 'done') return j.found ? `完成：找到 ${j.found} 處口譯較好的地方，已送到後台待確認（新增 ${j.added}）。` : '完成：沒有找到口譯明顯比較好的地方。';
  if (j.status === 'error') return '沒做成：' + (j.error || '原因不明');
  if (j.status === 'queued') return '已上傳，排隊等後端處理…';
  if (j.stage === 'judge') return `比對譯文與口譯（${j.judgeI}／${j.judgeN || '…'}）…`;
  return `辨識口譯錄音（${j.segI}／${j.segN || '…'}）…`;
}
