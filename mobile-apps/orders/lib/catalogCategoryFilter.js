export const UNCATEGORIZED_FILTER = '__uncategorized__';

export function uniqueCategoriesFromRows(rows) {
  const map = new Map();
  (rows || []).forEach((row) => {
    const id = String(row?.category_id || '').trim();
    if (!id) return;
    const name = String(row?.category_name || '').trim() || id;
    map.set(id, name);
  });
  return [...map.entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function rowMatchesCatalogFilters(row, search, categoryFilter) {
  const id = String(row?.category_id || '').trim();
  if (categoryFilter === UNCATEGORIZED_FILTER && id) return false;
  if (categoryFilter && categoryFilter !== UNCATEGORIZED_FILTER && id !== String(categoryFilter)) return false;
  const q = String(search || '').trim().toLowerCase();
  if (!q) return true;
  const name = String(row?.name || '').toLowerCase();
  const sku = String(row?.family_sku || '').toLowerCase();
  const cat = String(row?.category_name || '').toLowerCase();
  return name.includes(q) || sku.includes(q) || cat.includes(q);
}

export function rowOnHandQty(row) {
  return Math.max(0, Math.floor(Number(row?.farm_qty ?? row?.quantity) || 0));
}
