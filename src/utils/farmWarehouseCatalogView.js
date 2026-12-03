import { readWarehouseFloor2WipImageUrl } from './warehouseFloor2WipImage.js';
import { readFarmCatalogNumber } from './farmBoardCatalogNumber.js';
import { readFarmDeliveryRoutes } from './farmDeliveryRoutes.js';
import { buildCarpentryFinishingCandidates } from './carpentryFinishingView.js';
import { normalizeWarehouseSkuKey } from './warehouseScanResolver.js';

/** On-hand at one farm-group warehouse (Farm / PEP / Lubambe / Factory / Exterior Room). */
export function farmGroupQtyAtLocation(row, locationId, farmLocationId = '') {
  const lid = String(locationId || '').trim();
  const by = row?.qty_by_location && typeof row.qty_by_location === 'object' ? row.qty_by_location : {};
  if (!lid) {
    const fromMap = Object.values(by).reduce(
      (sum, n) => sum + Math.max(0, Math.floor(Number(n) || 0)),
      0,
    );
    if (fromMap > 0) return fromMap;
    return Math.max(0, Math.floor(Number(row?.grand_qty ?? row?.farm_qty ?? row?.quantity) || 0));
  }
  const mapped = Math.max(0, Math.floor(Number(by[lid]) || 0));
  if (mapped > 0) return mapped;
  const farmId = String(farmLocationId || '').trim();
  if (lid === 'farm' || (farmId && lid === farmId)) {
    return Math.max(0, Math.floor(Number(row?.farm_qty) || 0));
  }
  return 0;
}

/**
 * Default: only products with qty at the selected warehouse (All = grand > 0).
 * qtyZero: list products with 0 in that scope (including 0 here while other warehouses have stock).
 */
export function isFarmProductListedAtWarehouse(row, locationId, farmLocationId = '', { qtyZero = false } = {}) {
  const lid = String(locationId || '').trim();
  const here = farmGroupQtyAtLocation(row, lid, farmLocationId);
  if (qtyZero) {
    if (!lid) return here <= 0;
    return farmGroupQtyAtLocation(row, lid, farmLocationId) <= 0;
  }
  if (!lid) return here > 0;
  return here > 0;
}

export function isFarmCatalogAssembly(assembly) {
  const meta = assembly?.metadata && typeof assembly.metadata === 'object' ? assembly.metadata : {};
  return meta.farm_catalog === true || meta.farm_warehouse_product === true;
}

export function farmCatalogMetadata(existing = {}) {
  const meta = existing && typeof existing === 'object' ? { ...existing } : {};
  meta.farm_catalog = true;
  return meta;
}

export function farmImageUrl(assembly) {
  const direct = String(assembly?.image_url || assembly?.thumbnail_url || '').trim();
  if (direct) return direct;
  const meta = assembly?.metadata && typeof assembly.metadata === 'object' ? assembly.metadata : {};
  const fromMeta = String(meta.image_url || meta.photo_url || '').trim();
  if (fromMeta) return fromMeta;
  return readWarehouseFloor2WipImageUrl(assembly) || '';
}

function isExcludedFromFarmList(assembly) {
  if (!assembly?.id) return true;
  if (!isFarmCatalogAssembly(assembly)) return true;
  if (assembly?.metadata?.storeroom?.is_storeroom_material === true) return true;
  return false;
}

/**
 * Farm warehouse catalog — only assemblies tagged farm_catalog.
 * Floor 1 / Floor 2 products never appear here, even if they share a SKU or have farm-location qty.
 */
export function buildFarmWarehouseCandidates(assemblies, floor2InventoryRows, farmInventoryRows, floor2LocationId, farmLocationId) {
  const floor2 = String(floor2LocationId || '');
  const farm = String(farmLocationId || '');
  const farmQtyByAssembly = new Map();
  for (const row of farmInventoryRows || []) {
    if (farm && String(row.location_id) !== farm) continue;
    farmQtyByAssembly.set(String(row.assembly_id || ''), Math.max(0, Math.floor(Number(row.quantity) || 0)));
  }
  const floor2QtyByAssembly = new Map();
  for (const row of floor2InventoryRows || []) {
    if (floor2 && String(row.location_id) !== floor2) continue;
    floor2QtyByAssembly.set(String(row.assembly_id || ''), Math.max(0, Math.floor(Number(row.quantity) || 0)));
  }

  const results = [];
  for (const row of assemblies || []) {
    if (isExcludedFromFarmList(row)) continue;
    const aid = String(row.id);
    const farmQty = farmQtyByAssembly.get(aid) || 0;
    const image = farmImageUrl(row);
    results.push({
      id: aid,
      assembly_id: aid,
      name: String(row.name || aid).trim(),
      family_sku: String(row.family_sku || '').trim(),
      category_id: row.category_id || null,
      floor2_qty: floor2QtyByAssembly.get(aid) || 0,
      farm_qty: farmQty,
      quantity: farmQty,
      floor2_image_url: image,
      image_url: image,
      farm_catalog: isFarmCatalogAssembly(row),
      catalog_number: readFarmCatalogNumber(row),
      farm_delivery_routes: readFarmDeliveryRoutes(row),
      dim_length: row.dim_length ?? null,
      dim_width: row.dim_width ?? null,
      dim_height: row.dim_height ?? null,
      units_per_carton: row.units_per_carton ?? null,
    });
  }
  return results.sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

/** Delivery picker — farm on-hand &gt; 0 (send from farm). */
export function buildFarmReturnSendCatalogRows(
  assemblies,
  floor2InventoryRows,
  farmInventoryRows,
  floor2LocationId,
  farmLocationId,
) {
  return buildFarmWarehouseCandidates(
    assemblies,
    floor2InventoryRows,
    farmInventoryRows,
    floor2LocationId,
    farmLocationId,
  ).filter((row) => Math.max(0, Math.floor(Number(row.farm_qty) || 0)) > 0);
}

/** Floor 2 → Farm picker (Floor 2 WIP with qty); excludes farm-only catalog rows. */
export function buildFarmSendCatalogRows(assemblies, floor2InventoryRows, floor2LocationId) {
  const floor2 = String(floor2LocationId || '');
  const floor2Inv = (floor2InventoryRows || []).map((row) => ({ ...row, location_id: floor2 }));
  const warehouseOnly = (assemblies || []).filter((row) => !isFarmCatalogAssembly(row));
  return buildCarpentryFinishingCandidates(warehouseOnly, floor2Inv, floor2)
    .filter((row) => Math.max(0, Math.floor(Number(row.floor2_qty) || 0)) > 0)
    .map((row) => {
      const aid = String(row.assembly_id || row.id);
      const wipImage = readWarehouseFloor2WipImageUrl(row);
      return {
        assembly_id: aid,
        name: row.name,
        family_sku: row.family_sku,
        floor2_qty: row.floor2_qty,
        floor2_image_url: wipImage,
      };
    });
}

export function findAssemblyBySkuInScope(assemblies, sku, { farmCatalog = false } = {}) {
  const key = normalizeWarehouseSkuKey(sku);
  if (!key) return null;
  return (assemblies || []).find((row) => {
    if (isFarmCatalogAssembly(row) !== Boolean(farmCatalog)) return false;
    return normalizeWarehouseSkuKey(row.family_sku) === key;
  }) || null;
}

/** All catalog rows that share a SKU (farm + Floor 2 / warehouse). */
export function assembliesWithMatchingSku(assemblies, sku) {
  const key = normalizeWarehouseSkuKey(sku);
  if (!key) return [];
  return (assemblies || []).filter((row) => normalizeWarehouseSkuKey(row.family_sku) === key);
}

/** Farm / PEP / Lubambe / Factory / Exterior Room product may reuse a Floor 2 SKU without merging catalogs. */
export function messageForSharedSkuInsertError(error, { farmCatalog = false, floor2Match = false } = {}) {
  const raw = String(error?.message || error || '');
  if (!/duplicate|unique|already exists/i.test(raw)) return raw || 'Failed to create product';
  if (farmCatalog && floor2Match) {
    return 'This SKU matches Floor 2, but the database still treats SKU as globally unique. Run docs/sql/farm-floor2-shared-sku.sql, then save again.';
  }
  if (farmCatalog) {
    return 'This SKU is already used by another farm product. You can use the same SKU as Floor 2.';
  }
  return 'This SKU is already used by a warehouse product. Farm / PEP / Lubambe / Factory / Exterior Room may reuse a Floor 2 SKU.';
}

export function copyFloor2IdentityForFarmProduct(floor2Asm, current = {}) {
  if (!floor2Asm) return current;
  const name = String(current.name || '').trim() || String(floor2Asm.name || '').trim();
  const category_id = current.category_id || floor2Asm.category_id || null;
  const image_url = String(current.image_url || '').trim()
    || String(floor2Asm.image_url || floor2Asm.thumbnail_url || '').trim()
    || null;
  return {
    ...current,
    name,
    category_id,
    image_url,
    dim_length: current.dim_length ?? floor2Asm.dim_length ?? null,
    dim_width: current.dim_width ?? floor2Asm.dim_width ?? null,
    dim_height: current.dim_height ?? floor2Asm.dim_height ?? null,
    units_per_carton: current.units_per_carton > 1
      ? current.units_per_carton
      : (floor2Asm.units_per_carton ?? current.units_per_carton ?? null),
  };
}

export function warehouseSkuInsertErrorMessage(error, opts = {}) {
  return messageForSharedSkuInsertError(error, opts);
}
