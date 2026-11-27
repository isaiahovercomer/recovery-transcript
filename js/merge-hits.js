/** 合併對齊命中：unit >= 0 視為已對到逐字稿，否則為「未念到」。 */
export function mergeHitCounts(alignment) {
  const items = Array.isArray(alignment) ? alignment : [];
  const total = items.length;
  const hit = items.filter(a => a && typeof a.unit === 'number' && a.unit >= 0).length;
  return { total, hit, miss: total - hit };
}

/** 「已對齊 0 / 5 點」或「已對齊 3 / 5 點（2 點未念到）」；全部未命中時絕不寫「對齊完成 100%」。 */
export function mergeHitSummary(alignment) {
  const { total, hit, miss } = mergeHitCounts(alignment);
  if (!total) return '尚無對齊結果';
  if (miss === 0) return `已對齊 ${hit} / ${total} 點`;
  return `已對齊 ${hit} / ${total} 點（${miss} 點未念到）`;
}
