// 長時間 AI 等待的估計進度：依字數估基準時間，再以漸近曲線隨已經過秒數推進（不倒退、不先到 100%）。

export const ETA_START = 0.05;
export const ETA_CAP = 0.93;

const KIND = {
  translate: { per: 15, min: 12, max: 240 },
  clean: { per: 8, min: 8, max: 120 },
  correct: { per: 12, min: 15, max: 180 },
  para: { per: 8, min: 8, max: 120 },
  minutes: { per: 18, min: 30, max: 240 },
  analyze: { per: 10, min: 12, max: 180 },
  merge: { per: 3, min: 2, max: 30 },
  quote: { per: 20, min: 20, max: 90 },
  raw: { per: 10, min: 15, max: 240 },
  generate: { per: 12, min: 10, max: 180 },
};

/** 依字數與步驟種類估一個基準秒數（有上下限，避免過短或過長） */
export function workSeconds(chars, kind = 'generate') {
  const n = Math.max(0, Number(chars) || 0);
  const c = KIND[kind] || KIND.generate;
  return Math.max(c.min, Math.min(c.max, (n / 1000) * c.per + c.min * 0.4));
}

/**
 * 單段內的平滑進度：約 start（5%）漸近到 cap（92–95%），不倒退、不到 100%。
 * tau 取基準時間的 0.55 倍，讓過了基準時間時大約走到 cap 的八成，之後慢慢接近。
 */
export function smoothEta(elapsed, expected, { start = ETA_START, cap = ETA_CAP } = {}) {
  const t = Math.max(0, Number(elapsed) || 0);
  const lo = Math.max(0, Math.min(0.2, Number(start) || 0));
  const hi = Math.max(lo + 0.05, Math.min(0.99, Number(cap) || ETA_CAP));
  if (t <= 0) return lo;
  const tau = Math.max(6, (Number(expected) || 20) * 0.55);
  const u = 1 - Math.exp(-t / tau);
  return lo + (hi - lo) * u;
}

/** 多段：已完成 (k-1)/N，加上本段內的漸近估算（本段最高約 cap） */
export function chunkEta({ index = 1, total = 1, elapsed = 0, chars = 0, kind, expected, start = ETA_START, cap = ETA_CAP } = {}) {
  const n = Math.max(1, Math.round(Number(total) || 1));
  const k = Math.min(n, Math.max(1, Math.round(Number(index) || 1)));
  const exp = expected != null ? expected : workSeconds(chars, kind);
  const inner = smoothEta(elapsed, exp, { start, cap });
  return (k - 1) / n + inner / n;
}

/** 多個大步驟（如去贅字→校正→分段）再套一層：第 s 步的 chunkEta */
export function stagedEta({ stageIndex = 0, stageTotal = 1, ...rest } = {}) {
  const sn = Math.max(1, Math.round(Number(stageTotal) || 1));
  const s = Math.min(sn - 1, Math.max(0, Math.round(Number(stageIndex) || 0)));
  return (s + chunkEta(rest)) / sn;
}

export function formatPct(v) {
  if (!Number.isFinite(v)) return '';
  return Math.max(0, Math.min(100, Math.round(v * 100))) + '%';
}

/* ---------- 後端一條龍：預估還要多久 ---------- */
// 每一段依「走到哪一步」算完成比例（辨識最久，所以辨識完就算走了四成）
const PIPE_W = { raw: 0, rawwait: 0.4, clean: 0.45, correct: 0.6, para: 0.85, done: 1, error: 1 };
/** 整條流程的完成比例（0～1） */
export function pipelineFraction(chunks) {
  const ch = Array.isArray(chunks) ? chunks : [];
  if (!ch.length) return 0;
  return ch.reduce((a, c) => a + (PIPE_W[c && c.stage] ?? 0), 0) / ch.length;
}
/**
 * 預估還要幾秒：用到目前為止的平均速度外推（已用時間 ×（還沒做的／已做的））。
 * 等冷卻、排隊的時間本來就算在已用時間裏，所以限速時估計會自動拉長。
 * 開始不到 1 分鐘、或做完不到 8% 時回傳 null（太早估不準，寧可不顯示）。
 */
export function pipelineEtaSec(view) {
  const v = view || {};
  const f = pipelineFraction(v.chunks);
  const t0 = Number(v.createdAt) || 0, t1 = Number(v.now) || Date.now();
  const elapsed = (t1 - t0) / 1000;
  if (!(t0 > 0) || !(elapsed >= 60) || f < 0.08 || f >= 1) return null;
  return Math.min(6 * 3600, elapsed * (1 - f) / f);
}
/** 「大約還要 12 分鐘」「大約還要 1 小時 20 分」；沒有估計值回空字串 */
export function etaText(sec) {
  if (!(sec > 0)) return '';
  const m = Math.max(1, Math.round(sec / 60));
  if (m < 60) return `大約還要 ${m} 分鐘`;
  let hh = Math.floor(m / 60), r = Math.round((m % 60) / 5) * 5;
  if (r === 60) { hh += 1; r = 0; }
  return `大約還要 ${hh} 小時${r ? ` ${r} 分` : ''}`;
}
