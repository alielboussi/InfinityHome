/**
 * Send Delivery — Warehouse Floor 1 only (`/warehouse-products` + warehouse packets).
 * Floor 2 WIP (including items sent to painting) is not deliverable until credited to Floor 1.
 * See docs/factory-warehouse-flow.md
 */
import { FACTORY_LOCATION_ID } from '../shared/locationIds.js';
import { catalogStockMaps } from '../shared/warehouseCatalogStockMaps.js';
import { buildPacketsByAssembly } from '../shared/warehousePacketGrouping.js';
import {
  assemblyUsesPacketBom,
  isCompleteCatalogProduct,
  isSetAssembly,
} from '../shared/warehouseCatalogProductCompleteness.js';

function isWarehouseProductKind(assembly) {
  return String(assembly?.item_kind || 'product').toLowerCase() === 'product';
}

function isStoreroomMaterial(assembly) {
  return assembly?.metadata?.storeroom?.is_storeroom_material === true;
}

/** True when catalog-list stock maps were bound to Floor 2 WIP instead of Floor 1. */
export function isDeliveryCatalogBoundToFloor2(catalog) {
  const floor2Id = String(catalog?.floor2LocationId || '').trim();
  const locId = String(catalog?.warehouseLocationId || '').trim();
  if (locId && locId === String(FACTORY_LOCATION_ID)) return false;
  if (floor2Id && locId && locId === floor2Id) return true;
  const name = String(catalog?.warehouseLocationName || '').trim().toLowerCase();
  return name === 'warehouse floor 2' || name.includes('floor 2');
}

function warehouseProductsCatalogContext(catalog) {
  const { assemblyWarehouseQty, assemblyWarehouseLeftoverQty } = catalogStockMaps(catalog);
  return { assemblyWarehouseQty, assemblyWarehouseLeftoverQty };
}

function floor1OnHandQty(assembly, ctx, catalog) {
  const id = String(assembly?.id || '');
  const mapped = Math.max(0, Number(ctx.assemblyWarehouseQty?.[id] ?? 0) || 0);
  const locId = String(catalog?.warehouseLocationId || FACTORY_LOCATION_ID).trim();
  let fromInv = 0;
  (catalog?.assemblyInventory || []).forEach((row) => {
    if (String(row.assembly_id) !== id) return;
    if (locId && String(row.location_id) !== locId) return;
    fromInv = Math.max(fromInv, Math.floor(Number(row.quantity) || 0));
  });
  return Math.max(mapped, fromInv);
}

function isWarehouseFloor1DeliveryProduct(assembly, pktList, ctx, catalog) {
  if (!assembly?.id) return false;
  if (isStoreroomMaterial(assembly)) return false;
  if (isDeliveryCatalogBoundToFloor2(catalog)) return false;

  const locId = String(catalog?.warehouseLocationId || '').trim();
  if (locId && locId !== String(FACTORY_LOCATION_ID)) {
    const name = String(catalog?.warehouseLocationName || '').trim().toLowerCase();
    if (name.startsWith('carpentry warehouse') || /^storeroom\s*[123]$/.test(name)) {
      return false;
    }
  }

  const floor1Qty = floor1OnHandQty(assembly, ctx, catalog);
  if (isSetAssembly(assembly)) return floor1Qty > 0;

  // Products: leftover (on-hand minus units in complete sets). Hide qty 0.
  const leftoverRaw = ctx.assemblyWarehouseLeftoverQty?.[String(assembly.id)];
  const productQty = leftoverRaw != null && leftoverRaw !== ''
    ? Math.max(0, Math.floor(Number(leftoverRaw) || 0))
    : floor1Qty;
  if (productQty <= 0) return false;

  // Floor 1 leftover product SKU (including incomplete carton BOM).
  if (isCompleteCatalogProduct(assembly, pktList)) return true;
  if (isWarehouseProductKind(assembly) && assemblyUsesPacketBom(assembly) && (pktList || []).length > 0) {
    return true;
  }
  return true;
}

/**
 * @param {object|null|undefined} catalog catalog-list payload
 * @returns {object[]} assemblies eligible for Send Delivery search / scan / add
 */
export function filterAssembliesForDeliveryWarehouse(catalog) {
  const list = catalog?.assemblies;
  if (!Array.isArray(list) || !list.length) return [];

  const byAssembly = buildPacketsByAssembly(
    catalog.assemblyPackets || [],
    catalog.packets || [],
  );
  const ctx = warehouseProductsCatalogContext(catalog);

  return list.filter((assembly) => {
    if (!assembly?.id) return false;
    const pktList = byAssembly.get(String(assembly.id)) || [];
    return isWarehouseFloor1DeliveryProduct(assembly, pktList, ctx, catalog);
  });
}

/** @param {object|null|undefined} catalog */
export function deliveryWarehouseAssemblyIdSet(catalog) {
  return new Set(filterAssembliesForDeliveryWarehouse(catalog).map((a) => String(a.id)));
}

export function filterAssembliesToDeliveryWarehouse(catalog, assemblies) {
  const allowed = deliveryWarehouseAssemblyIdSet(catalog);
  return (assemblies || []).filter((a) => a?.id && allowed.has(String(a.id)));
}

/** Floor 1 stock only — name used by Kitwe Send hub screen. */
export function filterAssembliesForDeliveryFloor1Only(catalog) {
  return filterAssembliesForDeliveryWarehouse(catalog);
}

/** Floor 2 WIP with on-hand qty — Farm Deliveries send (Floor 2 → farm). */
export function filterAssembliesForDeliveryFloor2Farm(catalog) {
  const list = catalog?.assemblies;
  if (!Array.isArray(list) || !list.length) return [];
  const { assemblyWarehouseQty } = catalogStockMaps(catalog);
  return list.filter((assembly) => {
    if (!assembly?.id) return false;
    if (isStoreroomMaterial(assembly)) return false;
    const farmMeta = assembly?.metadata && typeof assembly.metadata === 'object' ? assembly.metadata : {};
    if (farmMeta.farm_catalog === true || farmMeta.farm_warehouse_product === true) return false;
    const id = String(assembly.id);
    const qty = Number(assemblyWarehouseQty?.[id] ?? catalog?.assemblyWarehouseQty?.[id] ?? 0);
    return Number.isFinite(qty) && Math.trunc(qty) !== 0;
  });
}

export function farmSendFloor2Qty(catalog, assembly) {
  const id = String(assembly?.id || '').trim();
  if (!id) return 0;
  const { assemblyWarehouseQty } = catalogStockMaps(catalog || {});
  const qty = Number(assemblyWarehouseQty?.[id] ?? catalog?.assemblyWarehouseQty?.[id] ?? 0);
  if (!Number.isFinite(qty)) return 0;
  return Math.trunc(qty);
}

export function farmSendFloor2DebitDisabled(catalog, assembly) {
  return farmSendFloor2Qty(catalog, assembly) < 0;
}
