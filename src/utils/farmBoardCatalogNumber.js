/** Shared catalog # for Farm / PEP / Lubambe / Factory board products (same SKU). */

export const FARM_BOARD_CATALOG_CATEGORIES = Object.freeze([
  'Melamine Boards 16mm',
  'MDF Boards 16mm',
]);

export function normalizeFarmCategoryKey(name) {
  return String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function isFarmBoardCatalogCategory(name) {
  const key = normalizeFarmCategoryKey(name);
  return FARM_BOARD_CATALOG_CATEGORIES.some((n) => normalizeFarmCategoryKey(n) === key);
}

export function readFarmCatalogNumber(row) {
  const meta = row?.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  const nested = row?.assembly && typeof row.assembly === 'object' ? row.assembly : null;
  const nestedMeta = nested?.metadata && typeof nested.metadata === 'object' ? nested.metadata : {};
  return String(
    row?.catalog_number
    || row?.farm_catalog_number
    || meta.farm_catalog_number
    || nested?.catalog_number
    || nested?.farm_catalog_number
    || nestedMeta.farm_catalog_number
    || '',
  ).trim();
}

export function normalizeFarmCatalogNumber(raw) {
  return String(raw || '').trim().toUpperCase();
}

export function productionLabelIncludesCatalogRow(catalogNumber) {
  return Boolean(normalizeFarmCatalogNumber(catalogNumber));
}

export function productionLabelIncludesCatalogBadge(catalogNumber) {
  return productionLabelIncludesCatalogRow(catalogNumber);
}
