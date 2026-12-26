/** 這場聚會已存有一次對齊結果（不論來源是否仍一致） */
export function hasSavedMerge(p) {
  const r = p && p.merge && p.merge.result;
  return !!(r && Array.isArray(r.alignment));
}
