// 聚會步驟進度：完成條件與「前一步未完成則鎖定後續」。
export const STEPS_MSG = [['audio', '錄音'], ['transcript', '逐字稿'], ['outline', '綱要'], ['merge', '合併'], ['analyze', '標註匯出']];
export const STEPS_MTG = [['audio', '錄音'], ['transcript', '逐字稿'], ['minutes', '歸納總結']];

export function stepsOf(p) {
  return p?.type === 'meeting' ? STEPS_MTG : STEPS_MSG;
}

export function stepDone(p, id) {
  if (!p) return false;
  const n = p.audio ? (p.audio.chunks || []).length : 0;
  const all = st => n > 0 && (p.stages?.[st] || []).filter(x => x != null).length === n;
  const outline = !!(p.outline && String(p.outline.text || '').trim());
  return {
    audio: !!p.audio,
    transcript: all('para'),
    outline,
    merge: outline && all('para'),
    analyze: !!p.analysis,
    minutes: !!(p.minutes && String(p.minutes).trim()),
  }[id];
}

/** 第 1 步永遠可進；其後須前一步已完成才解鎖。 */
export function stepUnlocked(p, id) {
  const steps = stepsOf(p);
  const i = steps.findIndex(st => st[0] === id);
  if (i <= 0) return true;
  return stepDone(p, steps[i - 1][0]);
}

export function firstOpenStep(p) {
  const steps = stepsOf(p);
  const open = steps.find(st => !stepDone(p, st[0]));
  return (open || steps[steps.length - 1])[0];
}
