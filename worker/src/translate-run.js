// 後端翻譯（第 3 步）：前台把「分好的翻譯單位」交給後端，後端在背景逐段翻、逐段存在 D1，
// 離開網頁、關螢幕都會繼續翻完；回來打開網頁會自動取回已翻好的段落。
// 一個翻譯單位＝pipeline_chunks 的一列（stage：trans → done／error）。
// 每次請求的大小依這一家模型的限制算（js/ai-limits.js）；輸出被截斷／太大／逾時 → 自動切小重做；
// 429 → 依 Retry-After／額度重置時間等；暫時性錯誤 → 指數退避；只有真的無法完成才停，已完成的段落一律保留。
// 這個檔案是新增的：舊的辨識流程（clean/correct/para）完全不經過這裏。
import { json, err } from './http.js';
import { kick } from './jobs.js';
import { P } from '../../js/prompts.js';
import { textOrder, DEFAULT_GROQ_TEXT_MODEL, DEFAULT_OPENAI_TEXT_MODEL, DEFAULT_DEEPSEEK_MODEL } from '../../js/ai-chain.js';
import { splitTranslateUnits, splitInHalf, translateGlossary, translateUnitLimit, shouldShrinkPiece } from '../../js/translate-units.js';
import { planTranslate, estTokens, checkTranslated, truncatedError, classifyAiError, backoffMs, MIN_SPLIT_CHARS, MAX_WAIT_MS } from '../../js/ai-limits.js';
import { finishTranslationText, prepTranslateSrc } from '../../js/translate-finish.js';
import { corpusStatus } from '../../js/text.js';

const now = () => Date.now();
const rid = (n = 12) => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
const MODEL_RE = /^[\w.\-]{2,80}$/;
export const TRANSLATE_LIMITS = {
  units: 80,                 // 最多幾個單位
  unitChars: 60000,          // 單一單位最多幾字
  totalChars: 600000,        // 全部最多幾字
  innerTries: 6,             // 同一小段暫時性錯誤最多連續重試幾次（之後切小，切不動才放棄）
  rateWaits: 80,             // 同一個單位最多連續等幾次額度重置
  maxSplits: 60,             // 同一個單位最多切幾次
};

/** 前台帶來的「這份翻譯對應哪一份原稿、怎麼切的」：前台重開（或換裝置）時靠它接上，不重翻。只收固定欄位 */
function cleanMeta(m) {
  if (!m || typeof m !== 'object') return null;
  const sig = x => String(x == null ? '' : x).slice(0, 80);
  const unitSigs = Array.isArray(m.unitSigs) ? m.unitSigs.slice(0, TRANSLATE_LIMITS.units).map(sig) : [];
  if (!m.sourceHash || !unitSigs.length) return null;
  return { sourceHash: sig(m.sourceHash), unitSigs, maxChars: Math.max(0, Math.min(100000, Number(m.maxChars) || 0)), total: unitSigs.length };
}

/** GET /pipelines?localId=… ：這位使用者在這場聚會最近的幾條翻譯流程（不含原文）；前台重開時用它接上後端的進度 */
export async function listTranslatePipelines(env, req, user) {
  const localId = String(new URL(req.url).searchParams.get('localId') || '').slice(0, 80);
  if (!localId) return json({ pipelines: [] });
  const { results } = await env.DB.prepare("SELECT id, status, n, error, spec, created_at, updated_at, finished_at FROM pipelines WHERE user_id = ? AND spec LIKE '%\"translate\":%' AND json_extract(spec, '$.localId') = ? ORDER BY created_at DESC LIMIT 5").bind(user.id, localId).all();
  const out = [];
  for (const r of results || []) {
    let spec = {}; try { spec = JSON.parse(r.spec); } catch { /* 略過 */ }
    const { results: rows } = await env.DB.prepare('SELECT stage FROM pipeline_chunks WHERE pid = ?').bind(r.id).all();
    out.push({ id: r.id, status: r.status, n: r.n, done: (rows || []).filter(x => x.stage === 'done').length, bad: (rows || []).filter(x => x.stage === 'error').length,
      error: r.error || '', dir: spec.translate && spec.translate.dir, meta: (spec.translate && spec.translate.meta) || null, createdAt: r.created_at, updatedAt: r.updated_at, finishedAt: r.finished_at });
  }
  return json({ pipelines: out });
}

/** POST /pipelines {translate:{dir, units:[{i,text}], outline}, cfg:{models}, label, localId, type, name} */
export async function startTranslatePipeline(env, user, b, cfg) {
  const t = b.translate || {};
  const dir = t.dir === 'zh2en' ? 'zh2en' : t.dir === 'en2zh' ? 'en2zh' : '';
  if (!dir) return err('翻譯方向不正確');
  if (!cfg || !cfg.models || !MODEL_RE.test(String(cfg.models.light || '')) || !MODEL_RE.test(String(cfg.models.analyze || ''))) return err('模型設定不正確');
  const units = Array.isArray(t.units) ? t.units : [];
  if (!units.length || units.length > TRANSLATE_LIMITS.units) return err('翻譯段落數不正確');
  let total = 0; const seen = new Set();
  for (const u of units) {
    const i = u && u.i | 0, text = String((u && u.text) || '').trim();
    if (!text || text.length > TRANSLATE_LIMITS.unitChars || seen.has(i) || i < 0 || i > 500) return err(`第 ${i + 1} 段內容不正確`);
    seen.add(i); total += text.length;
  }
  if (total > TRANSLATE_LIMITS.totalChars) return err('要翻譯的文字太長（超過 60 萬字）', 413);
  const id = 'p' + rid(12), tt = now();
  const spec = {
    type: 'translate', name: String(b.name || '').slice(0, 200), localId: String(b.localId || '').slice(0, 80), ...(b._inLine ? { inLine: true } : {}),
    translate: { dir, outline: String(t.outline || '').slice(0, 20000), ...(t.wording === false ? { wording: false } : {}), ...(cleanMeta(t.meta) ? { meta: cleanMeta(t.meta) } : {}) },   // wording：使用者關掉「職事用字」時前台會帶 false（收尾時用）
    cfg: { models: { light: String(cfg.models.light), analyze: String(cfg.models.analyze) }, wording: false, glossary: [] },
    chunks: [],
  };
  const stmts = [env.DB.prepare('INSERT INTO pipelines (id, user_id, label, status, spec, n, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, user.id, String(b.label || spec.name || '翻譯').slice(0, 200), 'running', JSON.stringify(spec), units.length, tt, tt)];
  for (const u of units) stmts.push(env.DB.prepare('INSERT INTO pipeline_chunks (pid, i, stage, raw_spec, data, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, u.i | 0, 'trans', null, JSON.stringify({ src: String(u.text).trim() }), tt));
  await env.DB.batch(stmts);
  await kick(env, id);
  return json({ id, status: 'running', n: units.length });
}

/**
 * 後端自己收尾（1.18.0）：經文段換成另一語言的恢復本、用字統一，和前台用同一支（js/translate-finish.js）。
 * 收尾期間語料有任何一次讀不到，或收尾本身出錯 → 回 ''（不存 fin），前台取回時照舊自己收尾，不會拿到「經文沒換到」的半成品。
 */
export async function finishOnBackend(src, out, dir, wording = true) {
  const before = corpusStatus().fails;
  try {
    const fin = await finishTranslationText(prepTranslateSrc(src), String(out || '').trim(), dir, { wording });
    return corpusStatus().fails === before ? fin : '';
  } catch { return ''; }
}

/** GET 的翻譯專屬欄位：每個單位的進度（不把原文回傳，只回譯文與進度） */
export function viewTranslate(pl, rows) {
  const spec = JSON.parse(pl.spec || '{}');
  const t = now();
  return {
    translate: { dir: spec.translate && spec.translate.dir },
    chunks: rows.map(r => {
      const d = JSON.parse(r.data || '{}');
      return {
        i: r.i, stage: r.stage, error: r.error || '', attempts: r.attempts, updatedAt: r.updated_at,
        ...(r.retry_at > t ? { retryAt: r.retry_at } : {}),
        data: {
          ...(d.out != null ? { out: d.out } : {}),
          ...(d.fin ? { fin: d.fin } : {}),   // 後端已經收尾好的譯文（經文換成恢復本）；沒有就由前台收尾
          ...(d.note ? { note: d.note } : {}),
          pieces: { done: (d.done || []).length, left: (d.todo || []).length, splits: d.splits || 0 },
          ...(d.provider ? { provider: d.provider } : {}),
        },
      };
    }),
    now: t,
  };
}

/** 現在文字工作實際會先用哪一家（照管理者設定的順序、有金鑰的第一家）與它的模型 */
async function firstProvider(env, deps, conf) {
  const has = async n => !!(await deps.getKey(env, n).catch(() => ''));
  const keys = { claude: await has('anthropic'), openai: await has('openai'), deepseek: await has('deepseek'), gemini: await has('gemini'), groq: await has('groq') };
  const prov = textOrder(conf.textOrder).filter(x => keys[x])[0] || 'gemini';
  const model = prov === 'claude' ? (conf.claudeModel || 'claude-sonnet-5-5') : prov === 'openai' ? (conf.openaiTextModel || DEFAULT_OPENAI_TEXT_MODEL) : prov === 'deepseek' ? DEFAULT_DEEPSEEK_MODEL : prov === 'groq' ? (conf.groqTextModel || DEFAULT_GROQ_TEXT_MODEL) : '';
  return { prov, model, tier: conf.geminiTier };
}

/** 每次做一小段（一個單位的下一個小片段）；做完存起來，回傳 { retryIn } 讓背景排下一次 */
export async function runTranslateStep(env, pl, spec, { deps, conf, makeAI, saveChunk, stop, notify }) {
  const id = pl.id;
  const dir = spec.translate.dir;
  const { results: rows } = await env.DB.prepare('SELECT * FROM pipeline_chunks WHERE pid = ? ORDER BY i').bind(id).all();
  const t = now();
  const todo = rows.find(r => r.stage === 'trans' && r.retry_at <= t);
  if (!todo) {
    const waiting = rows.filter(r => r.stage === 'trans');
    if (waiting.length) return { retryIn: Math.min(60000, Math.max(500, Math.min(...waiting.map(r => r.retry_at)) - t)) };
    // 全部做完（或失敗）：逐段檢查「每一段都有譯文」才算完成；收尾後發唯一一封 LINE（完成／大部分做好了／沒做成）
    const okRows = rows.filter(r => { if (r.stage !== 'done') return false; try { return String(JSON.parse(r.data || '{}').out || '').trim().length > 0; } catch { return false; } });
    const badIdx = rows.filter(r => !okRows.includes(r)).map(r => r.i);
    const kind = !badIdx.length ? 'complete' : okRows.length ? 'warn' : 'fail';
    const firstErr = (rows.find(r => badIdx.includes(r.i)) || {}).error || '原因不明';
    const msg = badIdx.length ? `有 ${badIdx.length} 段沒有翻完（第 ${badIdx.map(i => i + 1).join('、')} 段）：${String(firstErr).slice(0, 200)}。已翻好的 ${okRows.length} 段都已保留。` : null;
    await env.DB.prepare('UPDATE pipelines SET status = ?, error = ?, updated_at = ?, finished_at = ? WHERE id = ?').bind(badIdx.length ? 'error' : 'done', msg, now(), now(), id).run();
    await notify(env, pl, spec, { kind, badIdx, n: rows.length });
    return {};
  }
  const d = JSON.parse(todo.data || '{}');
  const first = await firstProvider(env, deps, conf);
  const system = P.translate(dir, translateGlossary(dir), spec.translate.outline || '');
  const plan = planTranslate(first.prov, first.model, dir, { sysTokens: estTokens(system), capChars: translateUnitLimit(d.src || ''), tier: first.tier });
  if (!Array.isArray(d.todo)) {   // 第一次輪到這個單位：依這一家的限制切成小片段
    d.todo = (d.src || '').length > plan.maxChars ? splitTranslateUnits(d.src, plan.maxChars) : [d.src];
    d.done = []; d.splits = 0; d.attempt = 0; d.rateWaits = 0;
  }
  const piece = d.todo[0];
  const notes = [];
  const ai = makeAI(env, deps, pl, `${todo.i}:trans`, conf, notes);
  const model = spec.cfg.models.light || spec.cfg.models.analyze;
  try {
    const res = await ai.generate([{ text: piece }], { system, model, thinking: 'low', failOnTruncate: true, rateAware: true });
    const text = String((res && res.text) || '').trim();
    const chk = checkTranslated(piece, text, dir);
    if (!chk.ok) throw truncatedError('AI', 'incomplete', { message: '譯文不完整（' + chk.reason + '），自動切小重做。' });
    d.done.push(text); d.todo.shift(); d.attempt = 0; d.rateWaits = 0; delete d.note;
    if (notes.length) { d.provider = notes[notes.length - 1]; d.aiNote = [...new Set([...(d.aiNote || []), ...notes])]; }
    if (!d.todo.length) {
      const out = d.done.join('\n\n');
      const fin = await finishOnBackend(d.src, out, dir, spec.translate.wording !== false);
      await saveChunk(env, id, todo.i, { stage: 'done', data: { out, ...(fin ? { fin } : {}), ...(d.aiNote ? { aiNote: d.aiNote } : {}), ...(d.provider ? { provider: d.provider } : {}) }, error: null, attempts: 0, retry_at: 0 });
      return { retryIn: plan.gapMs };
    }
    await saveChunk(env, id, todo.i, { data: d, error: null, attempts: 0, retry_at: 0 });
    return { retryIn: plan.gapMs };
  } catch (e) {
    const cls = classifyAiError(e, { attempt: d.attempt | 0 });
    const reason = String((e && (e.rawMessage || e.message)) || e).slice(0, 240);
    const fail = async (why) => { await saveChunk(env, id, todo.i, { stage: 'error', data: { ...d, note: undefined }, error: String(why).slice(0, 300), attempts: (d.attempt | 0) + 1, retry_at: 0 }); return { retryIn: 300 }; };
    // 金鑰錯誤、所有 AI 額度都用完：停整條流程（已翻好的保留；使用者處理好再按繼續）
    if (cls.kind === 'fatal' || (cls.kind === 'quota' && e && e.fatal)) return stop(`翻譯停止：${reason}（已翻好的段落都已保留，處理好後在網頁按「繼續翻譯」會從沒翻的段落接著做）`);
    // 輸出被截斷、請求太大、逾時：把這一小片段對半切小重做
    if (shouldShrinkPiece(e, piece, 0) || ((cls.kind === 'truncated' || cls.kind === 'tooLarge') && piece.length > MIN_SPLIT_CHARS * 2)) {
      if ((d.splits | 0) >= TRANSLATE_LIMITS.maxSplits) return fail('切了太多次仍然翻不完：' + reason);
      const halves = splitInHalf(piece);
      if (halves.length > 1) {
        d.todo.splice(0, 1, ...halves); d.splits = (d.splits | 0) + 1; d.attempt = 0;
        d.note = `輸出被截斷或逾時，已把這一小段切成兩半重做（共切 ${d.splits} 次）`;
        await saveChunk(env, id, todo.i, { data: d, error: reason, retry_at: 0 });
        return { retryIn: 500 };
      }
    }
    if (cls.kind === 'truncated' || cls.kind === 'tooLarge') return fail('這一段切到最小，模型輸出仍被截斷或太大：' + reason);
    // 每分鐘上限：等到重置時間（Retry-After／重置標頭）再試，不算失敗
    if (cls.kind === 'rate') {
      d.rateWaits = (d.rateWaits | 0) + 1;
      if (d.rateWaits > TRANSLATE_LIMITS.rateWaits) return fail('連續被限速太久：' + reason);
      const wait = Math.min(MAX_WAIT_MS, cls.waitMs);
      d.note = `${e.provider ? e.provider + ' ' : ''}每分鐘上限，約 ${Math.ceil(wait / 1000)} 秒後（額度重置）自動續翻`;
      await saveChunk(env, id, todo.i, { data: d, error: reason.slice(0, 200), retry_at: now() + wait });
      return { retryIn: Math.min(wait, 60000) };
    }
    // 額度用完但只是這一家（其他家可能還有）已在 makeAI 換過了；走到這裏代表每家都不行：當暫時性處理，過一陣再試
    // 暫時性錯誤（逾時、5xx、連線、空回應）：指數退避；同一小段連續失敗太多次就先切小，切不動才放棄
    d.attempt = (d.attempt | 0) + 1;
    if (d.attempt >= TRANSLATE_LIMITS.innerTries) {
      if (piece.length > MIN_SPLIT_CHARS * 2 && (d.splits | 0) < TRANSLATE_LIMITS.maxSplits) {
        const halves = splitInHalf(piece);
        if (halves.length > 1) { d.todo.splice(0, 1, ...halves); d.splits = (d.splits | 0) + 1; d.attempt = 0; await saveChunk(env, id, todo.i, { data: d, error: reason, retry_at: now() + 5000 }); return { retryIn: 5000 }; }
      }
      return fail('連續失敗：' + reason);
    }
    const wait = Math.max(cls.waitMs || 0, backoffMs(d.attempt - 1, { base: 3000, cap: 60000 }));
    d.note = `暫時中斷（${reason.slice(0, 80)}），${Math.ceil(wait / 1000)} 秒後自動重試（第 ${d.attempt} 次）`;
    await saveChunk(env, id, todo.i, { data: d, error: reason, attempts: d.attempt, retry_at: now() + wait });
    return { retryIn: Math.min(wait, 60000) };
  }
}
