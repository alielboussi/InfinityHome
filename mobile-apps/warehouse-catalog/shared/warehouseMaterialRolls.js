export function normalizeMaterialRollCategoryIds(raw) {
  const list = Array.isArray(raw) ? raw : [];
  return [...new Set(list.map((id) => String(id || '').trim()).filter(Boolean))];
}

export function assemblyIsMaterialRoll(assembly, categoryIds) {
  const ids = new Set(normalizeMaterialRollCategoryIds(categoryIds));
  if (!ids.size) return false;
  return ids.has(String(assembly?.category_id || '').trim());
}
