// 綱要編號與內文的間距、懸掛縮排（兩位數國字編號會加寬）
const TEXT_START = { 1: 2.3, 2: 3, 3: 4, 4: 5, 5: 6 };
const BASE_HANG = { 1: 2.3, 2: 2, 3: 2, 4: 2, 5: 2 };

export function labelEmWidth(label) {
  let w = 0;
  for (const ch of String(label || '')) w += (ch.codePointAt(0) > 0x7f ? 1 : 0.55);
  return w;
}

/** 編號與內文的固定間距（em），兩位數國字編號會把懸掛縮排加寬。 */
export function pointLabelIndent(level, label, { gap = 0.45 } = {}) {
  const lv = level || 1;
  const hang0 = BASE_HANG[lv] || 2;
  const start0 = TEXT_START[lv] || 2.3;
  const pad = start0 - hang0;
  const hang = Math.max(hang0, labelEmWidth(label) + gap);
  return { left: pad + hang, hanging: hang, gap, labelW: labelEmWidth(label), start: pad + hang };
}

/** 編號與內文之間的空隙字元：西文／數字用一般空格，中文用全形空格。 */
export function pointLabelGap(label) {
  const lab = String(label || '');
  if (/[A-Za-z.(]/.test(lab) || /^\d/.test(lab)) return ' ';
  return '　';
}
