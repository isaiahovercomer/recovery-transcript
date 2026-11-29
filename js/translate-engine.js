// 翻譯「一小段」的引擎（前台用；純邏輯，模型呼叫與等待都由外面傳進來，所以能在 Node 裏用假資料測）。
//   輸出被截斷／請求太大／逾時 → 自動對半切小，兩半各自重做再接起來（最深切 8 次）
//   429（每分鐘上限）→ 依 Retry-After／額度重置時間等，等完同一段再試
//   其他暫時性錯誤（5xx、連線、空回應）→ 指數退避重試；連續失敗 INLINE_TRIES 次才丟出去（外層還會再接著試）
//   金鑰錯誤、額度全用完 → 立刻丟出去
import { splitInHalf, shouldShrinkPiece, translateRetryDecision } from './translate-units.js';
import { checkTranslated, truncatedError } from './ai-limits.js';

export const INLINE_TRIES = 4;
/**
 * ctx：{ dir, system, model, signal, onProvider, onWait, onStream, index, total, timeoutFor(src.length) }
 * deps：{ generate(parts, opts), wait(ms, signal, tick) }
 */
export async function translateRawPiece(src, ctx, deps, depth = 0) {
  const { dir, system, model, signal, onProvider, onWait, onStream, index, total } = ctx;
  for (let attempt = 0; ; attempt++) {
    try {
      const to = ctx.timeoutFor ? ctx.timeoutFor(src.length) : {};
      const res = await deps.generate([{ text: src }], {
        system, model, thinking: 'low', onProvider, signal, seg: Number.isFinite(index) && total > 0 ? { i: index, n: total } : null,
        timeoutKind: 'translate', ...to, failOnTruncate: true, onWait,
        onText: t => { if (onStream) onStream(t); },
      });
      const text = (res && typeof res.text === 'string') ? res.text.trim() : '';
      const chk = checkTranslated(src, text, dir);
      if (!chk.ok) throw truncatedError('AI', 'incomplete', { message: '譯文不完整（' + chk.reason + '），會自動把這一段切小重做。' });
      return text;
    } catch (e) {
      if ((signal && signal.aborted) || e.cancelled || e.name === 'AbortError') throw e;
      if (shouldShrinkPiece(e, src, depth)) {
        const halves = splitInHalf(src);
        if (halves.length > 1) {
          let head = '';
          const a = await translateRawPiece(halves[0], { ...ctx, onStream: t => { head = t; if (onStream) onStream(t); } }, deps, depth + 1);
          const b = await translateRawPiece(halves[1], { ...ctx, onStream: t => { if (onStream) onStream([a || head, t].filter(Boolean).join('\n\n')); } }, deps, depth + 1);
          return [a, b].filter(x => x && String(x).trim()).join('\n\n').trim();
        }
      }
      const d = translateRetryDecision(e, attempt);
      if (d.stop || (d.kind !== 'rate' && attempt >= INLINE_TRIES - 1)) throw e;
      await deps.wait(d.waitMs, signal, sec => { if (onWait) { try { onWait({ sec, reason: d.kind, error: e }); } catch {} } });
    }
  }
}
