import { isWarehouseProductAssembly } from './warehouseCatalogHierarchy.js';
import { isWarehouseSetAssembly } from './warehouseSetMath.js';
import { parseCarpentryMeta } from './carpentryCatalogView.js';
import { findUpholsteryFinishedForRawAssembly, parseUpholsteryMeta } from './upholsteryCatalogView.js';
import { readWarehouseFloor2WipImageUrl } from './warehouseFloor2WipImage.js';
import { readWarehouseFloor2FarmMirror, warehouseSkuHasFarmCatalogPeer } from './farmWarehouseCatalogView.js';
import { assemblyUsesPacketBom } from './warehouseCatalogProductCompleteness.js';

/** Unfinished WIP on Floor 2 for carpentry / Floor 2 products. */
export function buildCarpentryFinishingCandidates(assemblies, inventoryRows, floor2LocationId) {
  const floor2 = String(floor2LocationId || '');
  if (!floor2) return [];
  const qtyByAssembly = new Map();
  for (const row of inventoryRows || []) {
    if (String(row.location_id) !== floor2) continue;
    const q = Math.max(0, Math.floor(Number(row.quantity) || 0));
    qtyByAssembly.set(String(row.assembly_id || ''), q);
  }
  const allRows = assemblies || [];
  const results = [];
  for (const row of allRows) {
    if (!row?.id || !isWarehouseProductAssembly(row) || isWarehouseSetAssembly(row)) continue;
    if (row?.metadata?.storeroom?.is_storeroom_material === true) continue;
    const farmMeta = row?.metadata && typeof row.metadata === 'object' ? row.metadata : {};
    if (farmMeta.farm_catalog === true || farmMeta.farm_warehouse_product === true) continue;
    const aid = String(row.id);
    const qty = qtyByAssembly.get(aid) || 0;
    const hasFloor2InventoryRow = qtyByAssembly.has(aid);
    const carpentryMeta = parseCarpentryMeta(row);
    const inCarpentry = carpentryMeta.selected;
    const inUpholstery = parseUpholsteryMeta(row).selected === true;
    const linkedUpholstery = Boolean(findUpholsteryFinishedForRawAssembly(allRows, aid));
    const hasFloor2WipPhoto = Boolean(readWarehouseFloor2WipImageUrl(row));
    const farmMirror = readWarehouseFloor2FarmMirror(row)
      || warehouseSkuHasFarmCatalogPeer(row, allRows);
    const floor2Wip = qty > 0 || inCarpentry || inUpholstery || linkedUpholstery || hasFloor2WipPhoto
      || farmMirror || hasFloor2InventoryRow;
    // Floor 1 packet-BOM catalog products are searchable on Floor 1; do not list them on Floor 2
    // just because they were seeded with a 0-qty Floor 2 inventory row.
    if (assemblyUsesPacketBom(row) && !floor2Wip) continue;
    if (qty <= 0 && !inCarpentry && !inUpholstery && !linkedUpholstery && !hasFloor2WipPhoto
      && !hasFloor2InventoryRow && !farmMirror) continue;
    const wipImage = readWarehouseFloor2WipImageUrl(row);
    results.push({
      id: aid,
      assembly_id: aid,
      name: String(row.name || aid).trim(),
      family_sku: String(row.family_sku || '').trim(),
      material_count: (carpentryMeta.materials || []).length,
      floor2_qty: qty,
      floor2_image_url: wipImage,
      image_url: wipImage,
    });
  }
  return results.sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

/** Stock rows for Floor 2 portal grid (includes qty 0 when WIP is visible in catalog). */
export function buildFloor2StockRows(assemblies, inventoryRows, floor2LocationId) {
  return buildCarpentryFinishingCandidates(assemblies, inventoryRows, floor2LocationId).map((row) => ({
    assembly_id: String(row.assembly_id || row.id),
    quantity: Math.max(0, Math.floor(Number(row.floor2_qty) || 0)),
  }));
}
