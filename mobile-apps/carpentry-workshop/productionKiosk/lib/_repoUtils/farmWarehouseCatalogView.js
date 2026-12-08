import { isWarehouseSetAssembly } from './warehouseCatalogHierarchy.js';
import { readWarehouseFloor2WipImageUrl } from './warehouseFloor2WipImage.js';
import { buildCarpentryFinishingCandidates } from './carpentryFinishingView.js';
import { normalizeWarehouseSkuKey } from './warehouseScanResolver.js';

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
  if (isWarehouseSetAssembly(assembly)) return true;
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

function signedFloor2QtyByAssembly(floor2InventoryRows, floor2LocationId) {
  const floor2 = String(floor2LocationId || '');
  const qtyBy = new Map();
  for (const row of floor2InventoryRows || []) {
    if (floor2 && String(row.location_id || '') && String(row.location_id) !== floor2) continue;
    const aid = String(row.assembly_id || '').trim();
    if (!aid) continue;
    const n = Number(row.quantity);
    qtyBy.set(aid, Number.isFinite(n) ? Math.trunc(n) : 0);
  }
  return qtyBy;
}

/** Floor 2 → Farm picker (Floor 2 WIP); signed qty, Floor 2 photos + dimensions. */
export function buildFarmSendCatalogRows(assemblies, floor2InventoryRows, floor2LocationId) {
  const floor2 = String(floor2LocationId || '');
  const floor2Inv = (floor2InventoryRows || []).map((row) => ({
    ...row,
    location_id: String(row.location_id || floor2),
  }));
  const warehouseOnly = (assemblies || []).filter((row) => !isFarmCatalogAssembly(row));
  const asmById = new Map(warehouseOnly.map((row) => [String(row.id), row]));
  const signedQty = signedFloor2QtyByAssembly(floor2Inv, floor2);
  return buildCarpentryFinishingCandidates(warehouseOnly, floor2Inv, floor2)
    .map((row) => {
      const aid = String(row.assembly_id || row.id);
      const asm = asmById.get(aid) || row;
      const qty = signedQty.has(aid)
        ? signedQty.get(aid)
        : Math.trunc(Number(row.floor2_qty) || 0);
      const wipImage = String(
        readWarehouseFloor2WipImageUrl(asm)
        || '',
      ).trim();
      return {
        assembly_id: aid,
        name: row.name || asm.name,
        family_sku: row.family_sku || asm.family_sku,
        floor2_qty: qty,
        floor2_image_url: wipImage,
        dim_length: asm.dim_length ?? null,
        dim_width: asm.dim_width ?? null,
        dim_height: asm.dim_height ?? null,
        debit_disabled: qty < 0,
      };
    })
    .filter((row) => Number(row.floor2_qty) !== 0);
}

export function findAssemblyBySkuInScope(assemblies, sku, { farmCatalog = false } = {}) {
  const key = normalizeWarehouseSkuKey(sku);
  if (!key) return null;
  return (assemblies || []).find((row) => {
    if (isFarmCatalogAssembly(row) !== Boolean(farmCatalog)) return false;
    return normalizeWarehouseSkuKey(row.family_sku) === key;
  }) || null;
}
