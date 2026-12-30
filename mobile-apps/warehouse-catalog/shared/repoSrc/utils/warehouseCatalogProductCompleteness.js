/**
 * Warehouse catalog list filters (keep aligned with mobile-apps/shared/warehouseCatalogProductCompleteness.js).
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

export function assemblyUsesPacketBom(assembly) {
  return assemblyInventoryMode(assembly) === WAREHOUSE_INVENTORY_MODE.PACKETS;
}

export function assemblyUsesFinishedInventory(assembly) {
  return assemblyInventoryMode(assembly) === WAREHOUSE_INVENTORY_MODE.FINISHED;
}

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

export function hasIncompletePacketCartonBom(assembly, pktList) {
  if (!assembly || isSetAssembly(assembly)) return false;
  if (!assemblyUsesPacketBom(assembly)) return false;
  const required = Math.max(0, Number(assembly.packet_count) || 0);
  if (required <= 0) return false;
  const bom = analyzeAssemblyPacketBom(required, pktList || []);
  return !bom.isComplete;
}

export function isIncompletePacketBomProduct(assembly, pktList) {
  return hasIncompletePacketCartonBom(assembly, pktList);
}

export function isCompleteCatalogProduct(assembly, pktList) {
  if (!assembly || isSetAssembly(assembly)) return false;
  if (isStoreroomMaterialAssembly(assembly)) return false;
  if (assemblyUsesFinishedInventory(assembly)) return true;
  if (hasIncompletePacketCartonBom(assembly, pktList)) return false;
  return true;
}

/** Product has no category or category id does not resolve in the categories list. */
export function isUncategorizedWarehouseProduct(assembly, categories) {
  if (!assembly || isSetAssembly(assembly)) return false;
  const cid = assembly?.category_id;
  if (cid == null || cid === '') return true;
  const key = String(cid).trim();
  if (!key) return true;
  const known = (categories || []).some((c) => String(c?.id) === key);
  return !known;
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

/** Quote customer-order Floor 1 holding SKU (synthetic packet #1 is not a carton BOM). */
export function isCustomerOrderTempFloor1Assembly(assembly) {
  const m = assembly?.metadata && typeof assembly.metadata === 'object' ? assembly.metadata : {};
  return m.customer_order_temp_floor1 === true || m.delete_after_floor1_delivery === true;
}

/** Production “Add stock” — finished units only, no carton/packet BOM. */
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
