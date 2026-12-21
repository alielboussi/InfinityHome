import {
  readWarehouseFloor2WipFamilyImageUrl,
  readWarehouseFloor2WipImageUrl,
  warehouseAssemblyFloor2WipImageUrl,
} from './warehouseFloor2WipImage.js';
import { readFarmCatalogNumber } from './farmBoardCatalogNumber.js';
import { readFarmDeliveryRoutes } from './farmDeliveryRoutes.js';
import { buildCarpentryFinishingCandidates } from './carpentryFinishingView.js';
import { isWarehouseSetAssembly } from './warehouseCatalogHierarchy.js';
import { normalizeWarehouseSkuKey } from './warehouseScanResolver.js';
import { warehouseSkuFamilyFloor2ImageUrl } from './warehouseSkuFamilyIdentity.js';
import { resolveFloor1CatalogImageUrlForAssembly } from './warehouseFloor1CatalogImage.js';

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

export const WAREHOUSE_FLOOR2_FARM_MIRROR_META_KEY = 'warehouse_floor2_farm_mirror';

export function isFarmCatalogAssembly(assembly) {
  const meta = assembly?.metadata && typeof assembly.metadata === 'object' ? assembly.metadata : {};
  return meta.farm_catalog === true || meta.farm_warehouse_product === true;
}

export function readWarehouseFloor2FarmMirror(assembly) {
  const meta = assembly?.metadata && typeof assembly.metadata === 'object' ? assembly.metadata : {};
  return meta[WAREHOUSE_FLOOR2_FARM_MIRROR_META_KEY] === true;
}

/** Warehouse row tied to a farm-group catalog product (same SKU) — list on Floor 2 at qty 0. */
export function warehouseSkuHasFarmCatalogPeer(assembly, allAssemblies) {
  if (!assembly?.id || isFarmCatalogAssembly(assembly)) return false;
  const key = normalizeWarehouseSkuKey(assembly.family_sku);
  if (!key) return false;
  return (allAssemblies || []).some((row) => {
    if (!row?.id || !isFarmCatalogAssembly(row)) return false;
    return normalizeWarehouseSkuKey(row.family_sku) === key;
  });
}

export function warehouseProductListedOnFloor2AtZero(assembly, allAssemblies, { skipSetComponentIds } = {}) {
  if (!assembly?.id) return false;
  const skipIds = skipSetComponentIds instanceof Set ? skipSetComponentIds : null;
  if (skipIds?.has(String(assembly.id))) return false;
  if (readWarehouseFloor2FarmMirror(assembly)) return true;
  if (warehouseSkuHasFarmCatalogPeer(assembly, allAssemblies)) {
    const key = normalizeWarehouseSkuKey(assembly.family_sku);
    const farmPeer = (allAssemblies || []).find((row) => (
      isFarmCatalogAssembly(row) && normalizeWarehouseSkuKey(row.family_sku) === key
    ));
    if (farmPeer && readFarmDeliveryRoutes(farmPeer).includes('floor2')) return true;
  }
  if (isFarmCatalogAssembly(assembly)) {
    return readFarmDeliveryRoutes(assembly).includes('floor2');
  }
  return false;
}

export const FARM_HOME_WAREHOUSE_ID_META_KEY = 'farm_home_warehouse_id';
export const FARM_HOME_WAREHOUSE_KEY_META_KEY = 'farm_home_warehouse_key';

export function readFarmHomeWarehouseId(assembly) {
  const meta = assembly?.metadata && typeof assembly.metadata === 'object' ? assembly.metadata : {};
  return String(meta[FARM_HOME_WAREHOUSE_ID_META_KEY] || '').trim();
}

export function farmCatalogMetadata(existing = {}, { farmHomeWarehouseId, farmHomeWarehouseKey } = {}) {
  const meta = existing && typeof existing === 'object' ? { ...existing } : {};
  meta.farm_catalog = true;
  if (farmHomeWarehouseId) {
    meta[FARM_HOME_WAREHOUSE_ID_META_KEY] = String(farmHomeWarehouseId);
  }
  if (farmHomeWarehouseKey) {
    meta[FARM_HOME_WAREHOUSE_KEY_META_KEY] = String(farmHomeWarehouseKey).toLowerCase();
  }
  return meta;
}

/** Farm product photo for Floor 2 / farm lists (WIP, or farm image_url — not Floor 1 catalog). */
export function farmCatalogPhotoUrl(assembly) {
  const wip = warehouseAssemblyFloor2WipImageUrl(assembly);
  if (wip) return wip;
  if (!isFarmCatalogAssembly(assembly)) return '';
  return String(assembly?.image_url || '').trim();
}

export function farmImageUrl(assembly, allAssemblies = null) {
  if (allAssemblies?.length) {
    const fromFamily = warehouseSkuFamilyFloor2ImageUrl(assembly, allAssemblies);
    if (fromFamily) return fromFamily;
    const key = normalizeWarehouseSkuKey(assembly?.family_sku);
    if (key) {
      const farmPeer = allAssemblies.find((row) => (
        isFarmCatalogAssembly(row) && normalizeWarehouseSkuKey(row.family_sku) === key
      ));
      const fromFarm = farmCatalogPhotoUrl(farmPeer);
      if (fromFarm) return fromFarm;
    }
  }
  return farmCatalogPhotoUrl(assembly);
}

/** Floor 1 / catalog thumbnails — SKU-family lookup (never Floor 2 WIP metadata on Floor 2 tab). */
export function resolveWarehouseFloor1PortalImageUrl(assembly, allAssemblies = null) {
  return resolveFloor1CatalogImageUrlForAssembly(assembly, allAssemblies || []);
}

/**
 * Floor 2 portal / WIP thumbnails — farm-mirrored SKUs use the same source as the farm list, not Floor 1 image_url.
 */
export function resolveWarehouseFloor2PortalImageUrl(assembly, allAssemblies = null) {
  if (!assembly?.id) return '';
  const peers = allAssemblies || [];
  const fromFarm = farmImageUrl(assembly, peers);
  if (fromFarm) return fromFarm;
  const wip = warehouseAssemblyFloor2WipImageUrl(assembly);
  if (wip) return wip;
  if (
    warehouseProductListedOnFloor2AtZero(assembly, peers)
    || warehouseSkuHasFarmCatalogPeer(assembly, peers)
    || readWarehouseFloor2FarmMirror(assembly)
  ) {
    return '';
  }
  return String(assembly?.image_url || assembly?.thumbnail_url || '').trim();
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
    const image = farmImageUrl(row, assemblies);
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
  const asmById = new Map((assemblies || []).map((row) => [String(row.id), row]));
  return buildFarmWarehouseCandidates(
    assemblies,
    floor2InventoryRows,
    farmInventoryRows,
    floor2LocationId,
    farmLocationId,
  ).filter((row) => {
    if (Math.max(0, Math.floor(Number(row.farm_qty) || 0)) <= 0) return false;
    const asm = asmById.get(String(row.assembly_id || row.id));
    return !isWarehouseSetAssembly(asm || row);
  });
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
  const toCard = (asm, qty) => {
    const aid = String(asm.assembly_id || asm.id);
    const wipImage = String(
      readWarehouseFloor2WipImageUrl(asm)
      || readWarehouseFloor2WipFamilyImageUrl(asm)
      || '',
    ).trim();
    return {
      assembly_id: aid,
      name: asm.name,
      family_sku: asm.family_sku,
      floor2_qty: qty,
      floor2_image_url: wipImage,
      dim_length: asm.dim_length ?? null,
      dim_width: asm.dim_width ?? null,
      dim_height: asm.dim_height ?? null,
      debit_disabled: qty < 0,
    };
  };
  const listed = new Set();
  const out = [];
  for (const row of buildCarpentryFinishingCandidates(warehouseOnly, floor2Inv, floor2)) {
    const aid = String(row.assembly_id || row.id);
    const asm = asmById.get(aid) || row;
    const qty = signedQty.has(aid)
      ? signedQty.get(aid)
      : Math.trunc(Number(row.floor2_qty) || 0);
    if (qty === 0) continue;
    listed.add(aid);
    out.push(toCard(asm, qty));
  }
  for (const [aid, qty] of signedQty) {
    if (qty >= 0 || listed.has(aid)) continue;
    const asm = asmById.get(aid);
    if (!asm?.id) continue;
    if (asm?.metadata?.storeroom?.is_storeroom_material === true) continue;
    listed.add(aid);
    out.push(toCard(asm, qty));
  }
  return out.sort((a, b) => String(a.name).localeCompare(String(b.name)));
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
  const wipImage = warehouseAssemblyFloor2WipImageUrl(floor2Asm);
  const image_url = String(current.image_url || '').trim() || wipImage || null;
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
