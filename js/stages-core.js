// 逐字稿各步驟的核心：去贅字、校正、分段、辨識後整理。前台（audio.js）與後端（worker 背景處理）共用，
// 所以不能用到瀏覽器專屬的東西（settings、IndexedDB、window）。
// ai：{ generate(parts, opts) → { text }, generateJSON(parts, opts) → { data } }
// cfg：{ models: { light, analyze }, wording, glossary: [詞彙] }
import { P } from './prompts.js';
import { loadOpenCC, normalizeChinese, ministryWording, getVerses, formatRefZh, formatRefEn, formatVerseLine, textLang, isCitationSpoken, cleanupVerseArtifacts, findHymn, splitSentences, insertedWords, bookFromAny, corpusStatus } from './text.js';
import { dedupeHead } from './dsp.js';
import { markTranslationStale } from './merge-source.js';
import { sanitizeTranscript } from './transcript-guard.js';

/* ---------- Gemini 請求內容 ---------- */
/** 思考設定：層級用官方小寫（low / medium / high）。附帶 includeThoughts，串流才會在思考期間持續有資料，閒置逾時才不會誤殺。 */
export function thinkingConfigFor(opts) {
  if (!opts || !opts.thinking || opts.thinking === true) return null;
  const level = String(opts.thinking).trim().toLowerCase();
  if (!level || level === 'off' || level === 'none' || level === 'false') return null;
  return { thinkingLevel: level, includeThoughts: true };
}

export function buildBody(parts, opts = {}) {
  const body = {
    contents: [{ role: 'user', parts: parts.map(p => p.text != null ? { text: p.text }
      : p.inline ? { inline_data: { mime_type: p.inline.mime, data: p.inline.data } }
      : { file_data: { mime_type: p.file.mime, file_uri: p.file.uri } }) }],
    generationConfig: { temperature: opts.temperature ?? 0.2, maxOutputTokens: opts.maxTokens || 65536 },
  };
  if (opts.system) body.systemInstruction = { parts: [{ text: opts.system }] };
  if (opts.json && !opts.search) {
    body.generationConfig.responseMimeType = 'application/json';
    if (typeof opts.json === 'object') body.generationConfig.responseSchema = opts.json;
  }
  const think = thinkingConfigFor(opts);
  if (think) body.generationConfig.thinkingConfig = think;
  if (opts.search) body.tools = [{ google_search: {} }];
  return body;
}

export function parseJSONLoose(t) {
  try { return JSON.parse(t); } catch {}
  const m = t.match(/```(?:json)?\s*([\s\S]*?)```/); if (m) { try { return JSON.parse(m[1]); } catch {} }
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  const a2 = t.indexOf('['), b2 = t.lastIndexOf(']');
  const cands = [];
  if (a >= 0 && b > a) cands.push(t.slice(a, b + 1));
  if (a2 >= 0 && b2 > a2) cands.push(t.slice(a2, b2 + 1));
  for (const c of cands) { try { return JSON.parse(c); } catch {} }
  // 0.36.1：不把 AI 的原始回覆整段丟給使用者看；原文留在 e.detail 方便除錯
  const e = new Error('AI 回覆的格式不完整，請再按一次（多半再試就會成功）。');
  e.badJson = true; e.detail = String(t || '').slice(0, 200);
  throw e;
}


export function setStage(p, st, i, text) {
  p.stages[st] = p.stages[st] || [];
  p.stages[st][i] = text;
  // 前面的階段重做時，後面的結果作廢
  const order = ['raw', 'clean', 'correct', 'para', 'quote'];
  for (const later of order.slice(order.indexOf(st) + 1)) if (p.stages[later]) p.stages[later][i] = undefined;
  // 逐字稿變了，已有譯文不再保證對得上（不自動刪除，只標過時）
  markTranslationStale(p);
}


/** 辨識結果整理：簡轉繁、發言者標記、去掉和上一段重疊的開頭，存成「逐字辨識」 */
export function finishRaw(p, i, text) {
  text = normalizeChinese(text, { wording: false }).replace(/^@(spk_?\d+|speaker_?\d+)[：:]/gim, (m, k) => `@${k.replace(/speaker_?/i, 'spk_')}：`);
  text = text.trim();
  const c = p.audio && p.audio.chunks && p.audio.chunks[i];
  if (c && c.overlap && i > 0 && p.stages.raw && p.stages.raw[i - 1]) text = dedupeHead(p.stages.raw[i - 1], text);
  const san = sanitizeTranscript(text, c && c.dur);
  text = san.text;
  setStage(p, 'raw', i, text);
  p.flags = p.flags || {};
  if (san.anomaly) p.flags['rawAlert' + i] = san.summary;
  else delete p.flags['rawAlert' + i];
}

/* ---------- ② 去贅字（便宜模型） ---------- */
export async function coreClean(p, i, { ai, cfg }) {
  const src = p.stages.raw[i];
  let res;
  try { res = await ai.generate([{ text: src }], { system: P.clean(p.type), model: cfg.models.light, temperature: 0.1, failOnTruncate: true }); }
  catch (e) {
    // 模型輸出被截斷（超過它一次能輸出的上限）：去贅字只是整理，不能讓逐字稿少掉一截——這一段保留原始逐字稿，並標示
    if (!(e && e.truncated)) throw e;
    setStage(p, 'clean', i, String(src || '').trim());
    p.flags = p.flags || {}; p.flags['clean' + i] = '這一段太長，模型去贅字時輸出被截斷，為了不漏字已保留原始逐字稿（沒有去贅字）';
    return;
  }
  const { text } = res;
  const added = insertedWords(src, text);
  setStage(p, 'clean', i, text.trim());
  p.flags = p.flags || {}; p.flags['clean' + i] = added.length > 8 ? `模型可能加了字：「${added.slice(0, 40)}」請檢查綠色部分` : '';
}

/* ---------- ③ 用字與語料校正（AI 只提出替換清單，程式套用） ---------- */
export async function coreCorrect(p, i, { ai, cfg, attempt = null }) {
  await loadOpenCC();   // 這裏面會做簡繁轉換
  const s = cfg;
  // 1.30.0：去贅字可以關掉（沒做這一步＝clean 沒有文字），這時直接用逐字辨識的原文
  let src = p.stages.clean && hasStageText(p.stages.clean[i]) ? p.stages.clean[i] : p.stages.raw[i];
  src = normalizeChinese(src, { wording: s.wording });
  // a. 偵測經文、詩歌、書報。語言以講者正文為準（略過已有的經文行），英文信息只用英文恢復本。
  const lang = textLang(src);
  const { data: det } = await ai.generateJSON([{ text: src }], { system: P.detect, model: s.models.analyze, thinking: 'low' });
  const corpusFails0 = corpusStatus().fails;
  const verses = [];
  for (const v of (det.verses || []).slice(0, 40)) {
    const b = bookFromAny(v.osis); if (!b) continue;
    const ref = { osis: b.osis, ch: +v.ch || 1, from: +v.from || 1, to: +v.to || +v.from || 1 };
    const vs = await getVerses(ref); if (!vs.length) continue;
    verses.push({ ref, spoken: v.spoken || '', zh: vs.map(x => x.zh).join(''), en: vs.map(x => x.en).join(' ') });
  }
  const hymns = [];
  for (const hm of (det.hymns || []).slice(0, 6)) {
    const hy = await findHymn(hm.kind === 'ts' ? 'ts' : 'ch', hm.num); if (hy) hymns.push(hy);
  }
  // 語料（恢復本經文、詩歌）連不上：不能悄悄當成「沒有經文」。後端背景處理先丟錯讓它稍後自動重試（attempt 是已失敗次數）；
  // 試過兩次還是連不上，或是在網頁上手動做，就照樣校正但把原因標在這一段，之後可按「重做」補上經文。
  p.flags = p.flags || {};
  const wantCorpus = (det.verses || []).some(v => bookFromAny(v.osis)) || (det.hymns || []).length > 0;
  if (wantCorpus && !verses.length && !hymns.length && corpusStatus().fails > corpusFails0) {
    if (attempt != null && attempt < 2) throw new Error('恢復本經文語料暫時連不上，稍後自動重試');
    p.flags['correct' + i] = '恢復本經文語料連不上：這一段宣讀的經文沒有換成恢復本原文，校正也沒有經文可對照。之後重做這一段的「校正」就會補上。';
  } else delete p.flags['correct' + i];
  let ctx = '';
  if (verses.length) {
    ctx += '\n【恢復本經文】\n' + verses.map(v => lang === 'en'
      ? `${formatRefEn(v.ref)}  ${v.en || '（語料沒有英文經文，請不要改寫或插入中文經文）'}`
      : `${formatRefZh(v.ref)}　${v.zh}`).join('\n');
  }
  if (hymns.length) ctx += '\n【詩歌原文】\n' + hymns.map(hy => `${hy.zhTitle}\n` + hy.stanzas.map(st => st.zh.join('')).join('\n')).join('\n');
  ctx += '\n【職事常用詞】' + (cfg.glossary || []).join('、');
  // b. 取得更正清單（經文整段改寫交給下面程式處理，避免模型再插一次）
  const { data } = await ai.generateJSON([{ text: src }], { system: P.correct(ctx, lang), model: s.models.analyze, thinking: 'low' });
  const edits = (data.edits || []).filter(e => e.from && e.to != null && e.from !== e.to && src.includes(e.from))
    .map(e => ({ type: 'word', from: e.from, to: s.wording ? ministryWording(e.to).text : e.to, why: e.why || '', on: true }))
    .filter(e => !(lang === 'en' && /[\u4e00-\u9fff]{8,}/.test(e.to)));
  // c. 宣讀的經文：依逐字稿語言換成對應恢復本，同一處只插一次；只提到出處、沒念內文的不換
  const byRef = new Map();
  for (const v of verses) {
    const k = `${v.ref.osis}.${v.ref.ch}.${v.ref.from}-${v.ref.to}`;
    if (!byRef.has(k)) byRef.set(k, { ref: v.ref, zh: v.zh, en: v.en, spokens: [] });
    const rec = byRef.get(k);
    if (v.spoken && src.includes(v.spoken) && !isCitationSpoken(v.spoken)) rec.spokens.push(v.spoken);
  }
  const usedFrom = new Set();
  // 0.48.4：宣讀的經文預設「照講者原話」，不補滿整節、也不另起一行（cfg.verseFill 打開才換成恢復本整段）
  for (const rec of (cfg.verseFill ? byRef.values() : [])) {
    const line = formatVerseLine(rec.ref, rec, lang);
    if (!line) continue; // 沒有該語言正文就不動原稿
    const to = `\n\n${line}\n\n`;
    const why = lang === 'en'
      ? `宣讀 ${formatRefEn(rec.ref)}，改用英文恢復本原文`
      : `宣讀 ${formatRefZh(rec.ref)}，改用恢復本原文`;
    for (const from of mergeSpokenSpans(src, rec.spokens)) {
      if (from.length < 8 || usedFrom.has(from)) continue;
      if (edits.some(e => e.from.includes(from) || from.includes(e.from))) {
        // 若模型已對重疊片段做了用字修正，仍用程式的經文段覆蓋該宣讀範圍
      }
      usedFrom.add(from);
      edits.push({ type: 'verse', from, to, why, on: true, ref: rec.ref });
    }
  }
  // 0.48.4：書報原文、詩歌原文用「」括起來，字與後面的（出處）用斜體標記；出處之後的括號也是斜體
  for (const hm of (det.hymns || []).slice(0, 6)) {
    const sp = String(hm.spoken || '').trim();
    if (sp.length < 8 || !src.includes(sp) || edits.some(e => e.from.includes(sp) || sp.includes(e.from))) continue;
    const say = explicitCue(src, sp, ['詩歌', '詩', '唱', hm.num ? `${hm.num}首` : '', hm.num ? `第${hm.num}` : '']);
    if (!say && sp.length < 30) continue;
    edits.push({ type: 'mark', from: sp, to: markQuote(sp, say ? `${hm.kind === 'ts' ? '補充本' : '大本'}詩歌${hm.num}首` : ''), why: say ? '詩歌原文：加「」並用斜體標出處' : '詩歌原文：加「」並用斜體（講者沒說出處，不補）', on: true });
  }
  for (const b of (det.books || []).slice(0, 20)) {
    const sp = String(b.spoken || '').trim();
    if (sp.length < 10 || !src.includes(sp) || edits.some(e => e.from.includes(sp) || sp.includes(e.from))) continue;
    const nameKeys = [String(b.title || '').replace(/[《》]/g, ''), ...(String(b.title || '').match(/第?[\d一二三四五六七八九十百]+篇/g) || []), ...(String(b.hint || '').match(/第?[\d一二三四五六七八九十百]+[篇冊章]/g) || [])].filter(k => k && k.length >= 2);
    const say = explicitCue(src, sp, nameKeys);
    if (!say && sp.length < 30) continue;
    edits.push({ type: 'mark', from: sp, to: markQuote(sp, say ? [b.title, b.hint].filter(Boolean).join('，') : ''), why: say ? '書報原文：加「」並用斜體標出處' : '書報原文：加「」並用斜體（講者沒說書名或篇次，不補出處）', on: true });
  }
  p.corrections[i] = { base: src, edits };
  p.quotes = (p.quotes || []).filter(q => q.chunk !== i).concat((det.books || []).filter(b => b.spoken && b.spoken.length > 10)
    .map(b => ({ chunk: i, title: b.title || '', hint: b.hint || '', spoken: b.spoken, status: 'todo' })));
  applyCorrections(p, i);
}
/**
 * 講者有沒有「明確說」要讀／引用這一段：引文前 90 字內有「讀一段、念、宣讀、引用、來看」之類的話，
 * 或引文前 120 字、後 40 字內說出書名／篇次／詩歌首數（keys）。沒有就不替他放出處。
 */
const READ_CUE = /(讀(?:一|這|下|那)?[段節句篇]|念(?:一|這|下)?[段節句]|唸|宣讀|來讀|讀到|讀出來|引用|引述|引了|來看這一?段|看這一?段|這樣說|如此說|寫道|說到)/;
export function explicitCue(src, spoken, keys = []) {
  const i = String(src || '').indexOf(spoken);
  if (i < 0) return false;
  const before = src.slice(Math.max(0, i - 120), i), after = src.slice(i + spoken.length, i + spoken.length + 40);
  if (READ_CUE.test(before.slice(-90))) return true;
  return (keys || []).some(k => k && (before.includes(k) || after.includes(k)));
}
/** 引文標記：「引文」（出處），引文與出處都用斜體記號（\uE010 \uE011，顯示與匯出時變成斜體） */
export function markQuote(spoken, cite) {
  const body = String(spoken).replace(/^[「『"“]+|[」』"”]+$/g, '');
  return `「\uE010${body}\uE011」` + (cite ? `\uE010（${cite}）\uE011` : '');
}
/** 把同一處經文、位置靠近的 spoken 片段合成一段，並把兩側殘留引號一併納入，免得留下孤立的 " */
export function mergeSpokenSpans(src, spokens, gap = 16) {
  const spans = (spokens || []).map(s => {
    const i = src.indexOf(s);
    return i < 0 ? null : { i, j: i + s.length };
  }).filter(Boolean).sort((a, b) => a.i - b.i);
  if (!spans.length) return [];
  const clusters = [];
  let cur = { ...spans[0] };
  for (const sp of spans.slice(1)) {
    if (sp.i <= cur.j + gap) cur.j = Math.max(cur.j, sp.j);
    else { clusters.push(cur); cur = { ...sp }; }
  }
  clusters.push(cur);
  const q = /["“”'‘’「」『』]/;
  return clusters.map(({ i, j }) => {
    while (i > 0 && q.test(src[i - 1])) i--;
    while (j < src.length && q.test(src[j])) j++;
    return src.slice(i, j);
  });
}

export function applyCorrections(p, i) {
  const c = p.corrections[i]; if (!c || !Array.isArray(c.edits) || typeof c.base !== 'string') return;   // 別台載回來的舊資料可能不完整
  let t = c.base;
  // 長的先換（避免短字串先吃掉長字串的一部分）
  for (const e of [...c.edits].filter(e => e.on).sort((a, b) => b.from.length - a.from.length)) t = t.split(e.from).join(e.to);
  setStage(p, 'correct', i, cleanupVerseArtifacts(t.replace(/\n{3,}/g, '\n\n').trim()));
}

/**
 * 0.53.0：語氣標點。模型只回答「第幾句是問句、第幾句語氣強烈」，這裏只把那一句「句尾的句號」換成問號或驚歎號，一個字都不動。
 * 語音辨識自己聽出來的？！不動。經文、引文整段（block）不碰；一格裏有好幾個英文句子的也不碰。
 * 驚歎號太多（超過一成五）表示模型沒有照規則挑，整批不用，只留問號。
 */
export function applyTone(sents, { ask = [], exclaim = [] } = {}) {
  const nums = l => new Set((Array.isArray(l) ? l : []).map(n => Number(n) - 1).filter(k => Number.isInteger(k) && k >= 0 && k < sents.length));
  const q = nums(ask), ex = nums(exclaim);
  const real = sents.filter(s => !s.block).length;
  if (ex.size > Math.max(3, real * 0.15)) ex.clear();
  return sents.map((s, k) => {
    if (s.block || (!q.has(k) && !ex.has(k))) return s;
    const mark = q.has(k) ? '？' : '！';
    let t = s.t.replace(/。([」』”]*\s*)$/, mark + '$1');
    if (t === s.t && !/[.!?]\s+\S/.test(s.t) && !/\.\.\s*["”’']*\s*$/.test(s.t)) t = s.t.replace(/([A-Za-z]{2,})\.(["”’']*\s*)$/, `$1${mark === '？' ? '?' : '!'}$2`);
    return t === s.t ? s : { ...s, t };
  });
}

/* ---------- ④ 分段（模型只回答「哪幾句開新段」，文字由程式保留） ---------- */
export async function corePara(p, i, { ai, cfg }) {
  const src = p.stages.correct && hasStageText(p.stages.correct[i]) ? p.stages.correct[i] : (p.stages.clean && hasStageText(p.stages.clean[i]) ? p.stages.clean[i] : p.stages.raw[i]);
  const segs = src.split(/\n\s*\n/);
  const sents = []; const forced = new Set();
  segs.forEach(seg => {
    if (/^(~ |> |## )/.test(seg.trim())) { forced.add(sents.length); sents.push({ t: seg.trim(), block: true }); forced.add(sents.length); return; }
    forced.add(sents.length);
    const lines = p.type === 'meeting' ? seg.split('\n') : [seg.replace(/\n/g, '')];
    for (const ln of lines) {
      if (p.type === 'meeting' && /^@/.test(ln)) forced.add(sents.length);
      for (const s of splitSentences(ln)) sents.push({ t: s });
    }
  });
  const numbered = sents.map((s, k) => s.block ? `[${k + 1}]（經文或引文，略）` : `[${k + 1}] ${s.t}`).join('\n');
  const { data } = await ai.generateJSON([{ text: numbered }], { system: P.paragraph(p.type), model: cfg.models.light, thinking: 'low' });
  const starts = new Set([...(data.starts || []).map(n => n - 1), ...forced]);
  const toned = applyTone(sents, data);
  let out = '', plain = '';
  sents.forEach(s => { plain += s.t; });
  toned.forEach((s, k) => { out += (k && starts.has(k) ? '\n\n' : '') + s.t; });
  // 核對：去掉空白後必須和原文一字不差
  const strip = x => x.replace(/\s+/g, '');
  const same = x => strip(x).replace(/[。.？?！!]/g, '。');   // 句尾的句號可以換成？！（applyTone），其他一個字都不能差
  if (strip(plain) !== strip(src) || same(out) !== same(src)) throw new Error('分段核對失敗：文字有變動，已放棄這次分段。');
  setStage(p, 'para', i, out.trim());
}

const STAGE_ORDER = ['raw', 'clean', 'correct', 'para', 'quote'];

/** 某一步已完成的段數：後一步已有文字時，前一步也視為完成（匯入／只存分段稿時不再顯示 0/1）。 */
/** 這一段這一步「真的有結果」：空字串（辨識結果是空的）不算完成 */
export function hasStageText(x) { return x != null && !(typeof x === 'string' && !x.trim()); }
export function stageDoneCount(p, st, n) {
  const total = Math.max(0, Number(n) || 0);
  const idx = STAGE_ORDER.indexOf(st);
  if (idx < 0) return ((p && p.stages && p.stages[st]) || []).filter(hasStageText).length;
  let c = 0;
  for (let i = 0; i < total; i++) {
    if (STAGE_ORDER.slice(idx).some(s => hasStageText(((p && p.stages && p.stages[s]) || [])[i]))) c++;
  }
  return c;
}
