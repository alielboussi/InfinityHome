/**
 * Warehouse catalog mobile lists (keep aligned with web packet_count / qty per product rules).
 *
 * Warehouse Products: finished-only (toggle on) OR packet-BOM with complete cartons.
 * Incomplete Products: packet-BOM only, carton sum ≠ packet_count (never finished-only).
 */

export const WAREHOUSE_INVENTORY_MODE = Object.freeze({
  FINISHED: 'finished',
  PACKETS: 'packets',
});

export function isSetAssembly(assembly) {
  return String(assembly?.item_kind || '').toLowerCase() === 'set';
}

/** Carpentry storeroom BOM row — not a Warehouse Floor 1 finished product. */
export function isStoreroomMaterialAssembly(assembly) {
  return assembly?.metadata?.storeroom?.is_storeroom_material === true;
}

export function assemblyInventoryMode(assembly) {
  return String(assembly?.inventory_mode || WAREHOUSE_INVENTORY_MODE.PACKETS).toLowerCase();
}

/** Product form: toggle off — built from warehouse packets (carton BOM). */
export function assemblyUsesPacketBom(assembly) {
  return assemblyInventoryMode(assembly) === WAREHOUSE_INVENTORY_MODE.PACKETS;
}

/** Product form: "Finished units only — no packet BOM". */
export function assemblyUsesFinishedInventory(assembly) {
  return assemblyInventoryMode(assembly) === WAREHOUSE_INVENTORY_MODE.FINISHED;
}

import { assemblyUsesFinishedBoxReceiving } from './warehouseUnitsPerCarton';

export function analyzeAssemblyPacketBom(packetCount, packets) {
  const required = Math.max(0, Number(packetCount) || 0);
  const list = packets || [];
  const cartonsPerUnit = list.reduce(
    (sum, p) => sum + Math.max(1, Number(p.qty_per_unit) || 1),
    0,
  );
  const isComplete = required > 0 && cartonsPerUnit === required;
  return {
    required,
    linked: list.length,
    cartonsPerUnit,
    isComplete,
  };
}

/** Finished qty from packet on-hand when BOM complete (not single-box finished receiving). */
export function assemblyDerivesWarehouseStockFromPackets(assembly, pktList) {
  if (assemblyUsesFinishedInventory(assembly)) return false;
  const bom = analyzeAssemblyPacketBom(assembly?.packet_count, pktList);
  if (!bom.isComplete || !(pktList || []).length) return false;
  if (assemblyUsesFinishedBoxReceiving(assembly, pktList)) return false;
  return true;
}

/** Packet-BOM product whose linked carton totals do not match packet_count. */
export function hasIncompletePacketCartonBom(assembly, pktList) {
  if (!assembly || isSetAssembly(assembly)) return false;
  if (!assemblyUsesPacketBom(assembly)) return false;
  const required = Math.max(0, Number(assembly.packet_count) || 0);
  if (required <= 0) return false;
  const bom = analyzeAssemblyPacketBom(required, pktList || []);
  return !bom.isComplete;
}

/** Incomplete Products screen. */
export function isIncompletePacketBomProduct(assembly, pktList) {
  return hasIncompletePacketCartonBom(assembly, pktList);
}

/** Warehouse Products screen — finished-only or complete packet BOM (not incomplete BOM). */
export function isCompleteCatalogProduct(assembly, pktList) {
  if (!assembly || isSetAssembly(assembly)) return false;
  if (isStoreroomMaterialAssembly(assembly)) return false;
  if (assemblyUsesFinishedInventory(assembly)) return true;
  if (hasIncompletePacketCartonBom(assembly, pktList)) return false;
  return true;
}

/**
 * Carton/packet checklist is Floor 1 warehouse send only.
 * Quote jobs, repairs, and farm send finished units even if the catalog row has packets.
 */
export function deliveryGroupSkipsFloor1PacketBom(group) {
  if (!group || typeof group !== 'object') return false;
  if (String(group.quote_id || group.quoteId || '').trim()) return true;
  if (String(group.production_job_id || group.productionJobId || '').trim()) return true;
  if (String(group.partial_quote_hold_id || group.partialQuoteHoldId || '').trim()) return true;
  if (String(group.return_order_id || group.returnOrderId || '').trim()) return true;
  return false;
}

export function deliverySessionSkipsFloor1PacketBom({
  documentKind,
  isFarmDelivery,
  returnOrderId,
} = {}) {
  if (isFarmDelivery) return true;
  const dk = String(documentKind || '').trim().toLowerCase();
  if (dk === 'order_delivery' || dk === 'showroom_delivery' || dk === 'repair_delivery') return true;
  if (String(returnOrderId || '').trim()) return true;
  return false;
}

/** Production “Add stock” — finished units only, no carton/packet BOM. */
export function isCustomerOrderTempFloor1Assembly(assembly) {
  const m = assembly?.metadata && typeof assembly.metadata === 'object' ? assembly.metadata : {};
  return m.customer_order_temp_floor1 === true || m.delete_after_floor1_delivery === true;
}

export function isFinishedProductWithoutPacketBom(assembly, pktList) {
  if (!assembly || isSetAssembly(assembly)) return false;
  if (isStoreroomMaterialAssembly(assembly)) return false;
  if (isCustomerOrderTempFloor1Assembly(assembly)) return true;
  if (!assemblyUsesFinishedInventory(assembly)) return false;
  if ((pktList || []).length > 0) return false;
  const packetCount = Number(assembly.packet_count);
  if (Number.isFinite(packetCount) && packetCount > 0) return false;
  return true;
}
