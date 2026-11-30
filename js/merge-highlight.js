// 0.30.32：第 4 步合併預覽的色塊。
// 點左邊綱目點 → 右邊把這一點目前對到的段落標上色塊；「改起點」裏滑過或選一個候選 → 右邊標出那一段；
// 「往上一段／往下一段」在前後點之間一段一段移動起點，右邊即時標出。
// 純函式（items、units 都是普通陣列）放前面，方便在 Node 測試；DOM 部分只加減 class。
import { isParagraphStart, candidateWindow } from './align.js';

export const HL_POINT = 'al-hl';        // 這一點目前對到的段落
export const HL_POINT_HEAD = 'al-hl-pt'; // 這一點的標題
export const HL_PICK = 'al-hl-pick';    // 改起點時預覽的目標段落

const norm = s => String(s || '').replace(/[\s　]+/g, '');

/** 預覽元素分類：綱目點、附列經文（綱目帶的，不是逐字稿）、篇首標題（總題、篇數、篇題、讀經）、其他（逐字稿段落、念的經文、引文…）
 *  0.30.36：篇首標題另成 'head'，不再當逐字稿段落，免得佔掉比對範圍、讓逐字稿一句都對不到 */
export function previewKind(className) {
  const c = ' ' + String(className || '') + ' ';
  if (c.includes(' d-pt ')) return 'pt';
  if (c.includes(' d-verses ')) return 'att';
  if (/ d-(doctitle|subject|msgno|msgtitle|reading) /.test(c)) return 'head';
  return 'body';
}

/** 第 j 個綱目點在 items 裏的標題位置與它底下的逐字稿段落（到下一個綱目點為止） */
export function pointBodyRange(items, j) {
  const list = items || [];
  let seen = -1, head = -1;
  for (let i = 0; i < list.length; i++) {
    if (list[i].kind !== 'pt') continue;
    if (++seen === j) { head = i; break; }
  }
  if (head < 0) return { head: -1, body: [] };
  const body = [];
  for (let i = head + 1; i < list.length && list[i].kind !== 'pt'; i++) if (list[i].kind === 'body') body.push(i);
  return { head, body };
}

/**
 * 逐字稿單位 → 預覽裏的段落（items 下標，找不到給 -1）。
 * 合併預覽保留逐字稿原順序，所以由前往後比對；一段可以含好幾句。
 * 只比對逐字稿段落（kind 'body'）；篇首標題、綱目點、附列經文都跳過。
 * 0.30.36：對到第一句之前不限範圍（以前從第 0 個元素起只看 7 個，篇首與綱目附列經文一多就全部對不到）；
 * 對到之後，下一句只往後找 7 個逐字稿段落，避免跳到很後面的同一句。
 */
export function mapUnitsToItems(units, items) {
  const list = items || [];
  const out = new Array((units || []).length).fill(-1);
  const texts = list.map(it => (it.kind === 'body' ? norm(it.text) : null));
  const WINDOW = 7;
  let e = 0, off = 0, matched = false;
  (units || []).forEach((u, k) => {
    const t = norm(u && (u.block ? ((u.block.runs || []).map(r => r.t).join('') || u.t) : u.t));
    if (!t) return;
    const key = t.slice(0, Math.min(10, t.length));
    let seen = 0;
    for (let i = e; i < list.length; i++) {
      if (texts[i] == null) continue;
      if (matched && ++seen > WINDOW) break;
      const at = texts[i].indexOf(key, i === e ? off : 0);
      if (at >= 0) { out[k] = i; e = i; off = at + key.length; matched = true; return; }
    }
  });
  return out;
}

/** 前後點之間可以當起點的位置：段落開頭與經文／引文整塊 */
export function paragraphStops(units, lo, hi) {
  const list = units || [];
  const out = [];
  for (let u = Math.max(0, lo); u < Math.min(list.length, hi); u++) {
    if ((list[u] && list[u].block) || isParagraphStart(list, u)) out.push(u);
  }
  return out;
}

/** 從 cur 往上（dir＝-1）或往下（+1）一段；到頭就停在原位 */
export function stepStop(stops, cur, dir) {
  const s = stops || [];
  if (!s.length) return cur;
  if (dir < 0) {
    for (let i = s.length - 1; i >= 0; i--) if (s[i] < cur) return s[i];
    return s.includes(cur) ? cur : s[0];
  }
  for (let i = 0; i < s.length; i++) if (s[i] > cur) return s[i];
  return s.includes(cur) ? cur : s[s.length - 1];
}

/** 「往上一段／往下一段」的起點與可走範圍：範圍是前後已定點之間，起點用目前對到的那一句 */
export function stepperInit(alignment, j, units) {
  const n = (units || []).length;
  const { lo, hi } = candidateWindow(alignment, j, n);
  const stops = paragraphStops(units, lo, hi);
  const a = alignment && alignment[j];
  let cur = a && a.unit >= 0 ? a.unit : (stops[0] != null ? stops[0] : lo);
  if (stops.length && !stops.includes(cur)) {
    const prev = stops.filter(u => u <= cur);
    cur = prev.length ? prev[prev.length - 1] : stops[0];
  }
  return { lo, hi, stops, cur };
}

/* ---------- DOM ---------- */
function previewItems(preview) {
  return [...((preview && preview.children) || [])].map(el => ({ el, kind: previewKind(el.className), text: el.textContent || '' }));
}

function scrollPreviewTo(preview, el) {
  if (!preview || !el) return;
  if (preview.scrollHeight > preview.clientHeight + 1) {
    const r0 = preview.getBoundingClientRect(), r = el.getBoundingClientRect();
    preview.scrollTo({ top: preview.scrollTop + (r.top - r0.top) - 24, behavior: 'smooth' });
    return;
  }
  if (el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/** 綁在一個合併預覽上；每次預覽重畫後元素會換，所以每次都重新讀 DOM */
export function mergeHighlighter(preview, getUnits) {
  const clear = cls => { for (const el of preview.querySelectorAll('.' + cls)) el.classList.remove(cls); };
  return {
    showPoint(j) {
      clear(HL_POINT); clear(HL_POINT_HEAD);
      const items = previewItems(preview);
      const { head, body } = pointBodyRange(items, j);
      if (head < 0) return;
      items[head].el.classList.add(HL_POINT_HEAD);
      for (const i of body) items[i].el.classList.add(HL_POINT);
    },
    showUnit(u, { scroll = true } = {}) {
      clear(HL_PICK);
      const items = previewItems(preview);
      const map = mapUnitsToItems(getUnits() || [], items);
      const i = u >= 0 ? map[u] : -1;
      if (i < 0) return false;
      items[i].el.classList.add(HL_PICK);
      if (scroll) scrollPreviewTo(preview, items[i].el);
      return true;
    },
    clearPick() { clear(HL_PICK); },
    clearAll() { clear(HL_POINT); clear(HL_POINT_HEAD); clear(HL_PICK); },
  };
}
