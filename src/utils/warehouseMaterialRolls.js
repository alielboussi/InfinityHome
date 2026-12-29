export const MATERIAL_ROLL_CATEGORY_IDS_META_KEY = 'material_roll_category_ids';

export function normalizeMaterialRollCategoryIds(raw) {
  const list = Array.isArray(raw) ? raw : [];
  return [...new Set(list.map((id) => String(id || '').trim()).filter(Boolean))];
}

export function readMaterialRollCategoryIds(source) {
  const meta = source?.metadata && typeof source.metadata === 'object' ? source.metadata : {};
  return normalizeMaterialRollCategoryIds(
    source?.material_roll_category_ids || meta[MATERIAL_ROLL_CATEGORY_IDS_META_KEY],
  );
}

export function withMaterialRollCategoryIds(existingMeta, categoryIds) {
  const prev = existingMeta && typeof existingMeta === 'object' ? { ...existingMeta } : {};
  const ids = normalizeMaterialRollCategoryIds(categoryIds);
  if (ids.length) prev[MATERIAL_ROLL_CATEGORY_IDS_META_KEY] = ids;
  else delete prev[MATERIAL_ROLL_CATEGORY_IDS_META_KEY];
  return prev;
}

export function assemblyIsMaterialRoll(assembly, categoryIds) {
  const ids = new Set(normalizeMaterialRollCategoryIds(categoryIds));
  if (!ids.size) return false;
  return ids.has(String(assembly?.category_id || '').trim());
}
