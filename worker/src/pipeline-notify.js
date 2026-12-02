// 逐字稿一條龍：什麼時候才算「整篇做完」、LINE 通知說什麼（純函式，方便測試）
// v0.30.12：同一篇可能分成好幾次處理（誤錄的短檔、只重做某一段、補做剩下的段落）。
// 只有「這次處理＋先前已完成的段落」湊滿整篇、每一段都真的有文字，才說「逐字稿完成」；其他情況不發「完成」。
import { clock } from './orig-pipeline.js';

/** 短於這個秒數的錄音不會自動辨識（多半是誤觸錄音） */
export const MIN_AUTO_SEC = 10;
const hasText = x => typeof x === 'string' && x.trim().length > 0;

/** 前台帶來的「整篇資訊」：total＝整篇共幾段，done＝先前已經完成（有分段文字）的段落編號 */
export function normalizePiece(x) {
  if (!x || typeof x !== 'object') return null;
  const total = Math.floor(Number(x.total));
  if (!(total >= 1 && total <= 200)) return null;
  const done = [...new Set((Array.isArray(x.done) ? x.done : []).map(n => Math.floor(Number(n))).filter(n => n >= 0 && n < total))].sort((a, b) => a - b);
  return { total, done };
}

/** 這一次處理加上先前已完成的段落，有沒有湊滿整篇錄音 */
export function coversWholePiece(spec) {
  const o = spec && spec.orig;
  if (!o) return true;   // 舊流程（前台逐段上傳）：維持原本行為
  const chunks = Array.isArray(spec.chunks) ? spec.chunks : [];
  const piece = normalizePiece(o.piece);
  if (piece) {
    const have = new Set([...piece.done, ...chunks.map(c => c.i)]);
    for (let i = 0; i < piece.total; i++) if (!have.has(i)) return false;
    return true;
  }
  // 沒有整篇資訊：用時間範圍判斷（後端自己切的整篇一定湊得滿）
  const D = Number(o.duration) || 0;
  if (!(D > 0)) return true;
  const iv = chunks.map(c => [Number(c.start) || 0, (Number(c.start) || 0) + (Number(c.dur) || 0)]).sort((a, b) => a[0] - b[0]);
  let reach = 0;
  for (const [s, e] of iv) { if (s > reach + 5) break; reach = Math.max(reach, e); }
  return reach >= D - 20;
}

/** 這一段「真的做完」：走到最後一步，而且分段後的文字不是空的 */
export function chunkReallyDone(row, spec = null) {
  if (!row || row.stage !== 'done') return false;
  let d = {};
  try { d = JSON.parse(row.data || '{}'); } catch { return false; }
  // 1.30.0：「只轉寫」的流程辨識完就停，這一段有逐字辨識結果就算做完（沒有分段稿）
  if (transcribeOnly(spec)) return hasText(d.raw);
  return hasText(d.para);
}

/** 1.30.0：整理程度。transcribeOnly＝辨識完就停（不去贅字、校正、分段、核對書報）；skipClean＝完整流程但不做去贅字。 */
export const transcribeOnly = spec => !!(spec && spec.cfg && spec.cfg.transcribeOnly);
export const skipsClean = spec => !!(spec && spec.cfg && spec.cfg.skipClean && !spec.cfg.transcribeOnly);
/** 辨識完（或前台已帶逐字辨識）的段落，下一個階段是什麼 */
export function firstTextStage(spec) {
  return transcribeOnly(spec) ? 'done' : skipsClean(spec) ? 'correct' : 'clean';
}
/** 前台送來的設定整理成存進流程的 cfg（models、職事用字、詞彙、核對書報、整理程度） */
export function pipelineSpecCfg(cfg) {
  const only = !!cfg.transcribeOnly;
  return {
    models: { light: String(cfg.models.light), analyze: String(cfg.models.analyze) },
    wording: !!cfg.wording,
    glossary: (cfg.glossary || []).map(String).slice(0, 600),
    ...(cfg.autoQuotes && !only ? { autoQuotes: true } : {}),
    ...(only ? { transcribeOnly: true } : cfg.skipClean ? { skipClean: true } : {}),
  };
}

/**
 * 全部段落都走完（done 或 error）以後，決定要不要通知、通知什麼。
 * 回傳 { kind: 'complete'|'warn'|'fail'|'partial', badIdx, status }
 */
export function judgeFinish(spec, rows) {
  const badRows = rows.filter(r => !chunkReallyDone(r, spec));
  const badIdx = badRows.map(r => r.i);
  if (badRows.length === rows.length) return { kind: 'fail', badIdx, status: 'error' };
  if (badRows.length) return { kind: 'warn', badIdx, status: 'done' };
  return { kind: coversWholePiece(spec) ? 'complete' : 'partial', badIdx, status: 'done' };
}

const segList = idx => idx.map(i => i + 1).join('、');
/** LINE 文字。kind：complete | warn | fail | stop（處理停止） */
/** 自動核對書報的結果一行（沒有宣讀書報就不寫） */
export function quoteSummaryLine(s) {
  if (!s || !s.total) return '';
  const tail = '口述原文都有保留，可以還原。';
  if (!s.checked) return `\n📖 宣讀的書報共 ${s.total} 處：自動核對沒做成，可以在網頁上按「核對宣讀的書報」。`;
  return `\n📖 宣讀的書報共 ${s.total} 處：已自動採用出版原文 ${s.autoAdopted} 處，${s.kept} 處維持口述${s.gray ? `（其中 ${s.gray} 處吻合度中等，可在網頁手動採用）` : ''}${s.pending ? `；${s.pending} 處沒核對到` : ''}。${tail}`;
}
/** 1.21.0：處理期間使用者自己改過的段落沒有被這次的結果換掉——講一聲，免得以為沒做 */
export function keptLine(keptSegs) {
  return keptSegs && keptSegs.length ? `\n✏ 第 ${segList(keptSegs)} 段你在處理期間自己改過，已保留你的修改，沒有換成這次的結果。` : '';
}
export function notifyText({ kind, label, spec, n, badIdx = [], error = '', switched = [], link = '', quote = null, keptSegs = [] }) {
  const len = spec && spec.orig ? `錄音長度 ${clock(spec.orig.duration)}` : `共 ${n} 段`;
  const sw = (switched.length ? `\n（${switched.join('、')} 額度不足，已自動改用下一家 AI）` : '') + keptLine(keptSegs);
  if (kind === 'stop') return `⚠ 逐字稿處理停止：${label}\n原因：${error}\n${link}`;
  if (kind === 'fail') return `⚠ 逐字稿沒有做成：${label}\n${len}；這一次處理的 ${n} 段都失敗了，可以打開網頁重做。${sw}\n${link}`;
  if (kind === 'warn') return `⚠ 逐字稿大部分做好了：${label}\n${len}；第 ${segList(badIdx)} 段沒有成功（可在網頁上重做），其餘都做好了。${sw}\n打開網頁就會自動取回：\n${link}`;
  if (spec && spec.cfg && spec.cfg.transcribeOnly) return `✅ 逐字辨識完成（只轉寫）：${label}\n${len}，每一段都有逐字稿；你選了只轉寫，所以沒有去贅字、校正、分段，也沒有自動核對書報。要整理請打開網頁，在「逐字稿」步驟按「接著整理」。${sw}\n打開網頁就會自動取回：\n${link}`;
  const steps = spec && spec.cfg && spec.cfg.skipClean ? '校正、分段都做好了（你選了不去贅字）' : '去贅字、校正、分段都做好了';
  return `✅ 逐字稿完成：${label}\n${len}，每一段都有逐字稿，${steps}。${sw}${quoteSummaryLine(quote)}\n打開網頁就會自動取回：\n${link}`;
}

/**
 * 翻譯完成／部分失敗／停止的 LINE 文字（寫法和逐字稿通知一致；每條流程只發一封）。
 * inMeeting（1.22.0）＝譯文已經寫進這場聚會：不必回到原來的瀏覽器，換一個瀏覽器或裝置登入也看得到。
 * keptUnits＝處理期間使用者自己改過、沒有被這次結果換掉的段。
 */
export function translateNotifyText({ kind, label, n, badIdx = [], error = '', switched = [], link = '', dir = '', inMeeting = false, keptUnits = [] }) {
  const d = dir === 'zh2en' ? '中文 → 英文' : dir === 'en2zh' ? '英文 → 中文' : '';
  const sw = (switched.length ? `\n（${switched.join('、')} 額度不足或太忙，已自動改用下一家 AI）` : '')
    + (keptUnits.length ? `\n✏ 譯文第 ${segList(keptUnits)} 段你在處理期間自己改過，已保留你的修改，沒有換成這次的結果。` : '');
  const open = inMeeting ? '譯文已經存進這場聚會，換瀏覽器或裝置登入也看得到' : '打開網頁就會自動取回';
  if (kind === 'stop') return `⚠ 翻譯處理停止：${label}\n原因：${error}\n已翻好的段落都有保留${inMeeting ? '（已經存進這場聚會）' : ''}，處理好後打開網頁按「繼續翻譯」會從沒翻的段落接著做。${sw}\n${link}`;
  if (kind === 'fail') return `⚠ 翻譯沒有做成：${label}\n${d ? d + '；' : ''}${n} 段都沒有成功，可以打開網頁重做。${sw}\n${link}`;
  if (kind === 'warn') return `⚠ 翻譯大部分做好了：${label}\n${d ? d + '；' : ''}第 ${segList(badIdx)} 段沒有成功（可在網頁按「繼續翻譯」只補這幾段），其餘都有譯文。${sw}\n${open}：\n${link}`;
  return `✅ 翻譯完成：${label}\n${d ? d + '；' : ''}共 ${n} 段，每一段都有譯文，已逐段檢查過。${sw}\n${open}（經文${inMeeting ? '已' : '會'}換成另一語言的恢復本；書報引文請另行核對）：\n${link}`;
}
