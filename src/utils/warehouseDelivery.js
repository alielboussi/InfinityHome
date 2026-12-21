import {
  deliveryFinishedUnitsFromEntryMetadata,
  formatDeliveryPackSummary,
} from './warehouseDeliveryBoxUnits.js';
import { deliverySessionSubmittedByName } from './warehouseMobileDisplayName.js';

export const WAREHOUSE_FROM_LOCATION_ID = '39ffaa82-8aee-4a33-8de8-06584cbaffcf';
export const WAREHOUSE_TO_LOCATION_ID = '454a092c-5b12-441e-b99d-216f6fa72198';
export const WAREHOUSE_ACCEPT_USER_ID = '6b992ac8-8e39-4f31-a323-2271a974da8c';

export const WAREHOUSE_PENDING_STATUSES = ['pending', 'submitted', 'partially_received'];
export const WAREHOUSE_COMPLETED_STATUSES = ['completed', 'accepted'];

/** Hassan receiver page: pending + history for review/PDF. */
export const WAREHOUSE_RECEIVER_LIST_STATUSES = [
  ...WAREHOUSE_PENDING_STATUSES,
  ...WAREHOUSE_COMPLETED_STATUSES,
];

export function isWarehousePending(status) {
  return WAREHOUSE_PENDING_STATUSES.includes(String(status || '').toLowerCase());
}

export function isWarehouseCompleted(status) {
  return WAREHOUSE_COMPLETED_STATUSES.includes(String(status || '').toLowerCase());
}

export function deliveryLineQty(line) {
  const q = Number(line?.edited_quantity ?? line?.quantity ?? 0);
  return Number.isFinite(q) ? q : 0;
}

/** App / display name for PDFs and UI — not email when metadata has dispatched or stored name. */
export function deliverySenderName(session, usersById = null) {
  return deliverySessionSubmittedByName(session, usersById);
}

export function deliveryEntryPacketId(entry) {
  return String(entry?.metadata?.packet_id || '').trim();
}

/** Factory → Kitwe line Hassan can tick and accept (packet cartons or finished units). */
export function deliveryEntryFinishedUnit(entry) {
  return entry?.metadata?.finished_unit === true && !deliveryEntryPacketId(entry);
}

export function deliveryEntryReceivable(entry) {
  return Boolean(deliveryEntryPacketId(entry) || deliveryEntryFinishedUnit(entry));
}

/** Rows the Kitwe receive UI can tick (must match card progress numerator/denominator). */
export function warehouseDeliveryReceiverTickRows(entries) {
  return groupWarehouseDisplayLines(entries).filter(
    (line) => warehouseDeliveryReceiverLineKind(line) === 'receiver-line',
  );
}

export function deliveryEntryReceiverProgress(entries) {
  const lines = warehouseDeliveryReceiverTickRows(entries);
  const total = lines.length;
  const confirmed = lines.filter((e) => Boolean(e?.metadata?.receiver_checked_at)).length;
  return { total, confirmed };
}

export function allDeliveryPacketsReceiverConfirmed(entries) {
  const { total, confirmed } = deliveryEntryReceiverProgress(entries);
  return total > 0 && confirmed === total;
}

export function anyDeliveryPacketsReceiverConfirmed(entries) {
  const { confirmed } = deliveryEntryReceiverProgress(entries);
  return confirmed > 0;
}

export function deliveryEntryReceived(entry) {
  return Boolean(entry?.metadata?.received_at) || deliveryEntryReturnedToSource(entry);
}

export {
  deliveryEntrySkipKitweRetailCatalog,
  deliverySessionQuoteId,
  deliverySessionQuoteNumber,
  isDeliveryCustomerOrderSession,
  isHassanOrderDeliverySession,
  isQuoteCustomerOrder,
  resolveDeliverySessionOrderBadges,
} from './quoteCustomerOrder.js';

export { isDeliveryShowroomOrderSession } from './quoteShowroomOrder.js';

/** Hassan returned this line to the factory location it was deducted from (not Kitwe). */
export function deliveryEntryReturnedToSource(entry) {
  const meta = entry?.metadata && typeof entry.metadata === 'object' ? entry.metadata : {};
  return meta.returned_to_source === true || Boolean(meta.returned_to_source_at);
}

/** Hassan marked this line to go to the customer instead of Kitwe stock. */
export function deliveryEntrySentToCustomer(entry) {
  const meta = entry?.metadata && typeof entry.metadata === 'object' ? entry.metadata : {};
  return meta.sent_to_customer === true || Boolean(meta.sent_to_customer_at);
}

export function deliveryCustomerSentLines(entries) {
  return (entries || []).filter(deliveryEntrySentToCustomer);
}

export function deliveryEntryPendingReceive(entry) {
  return deliveryEntryReceivable(entry) && !deliveryEntryReceived(entry);
}

/** Lines Hassan ticked that still need stock move + received_at on accept. */
export function deliveryEntryPendingAcceptCount(entries) {
  return (entries || []).filter(
    (e) => deliveryEntryReceivable(e)
      && Boolean(e?.metadata?.receiver_checked_at)
      && !deliveryEntryReceived(e),
  ).length;
}

/**
 * Stock already moved (received_at) but session still pending — catalog finalize only.
 * Happens when accept crashed after packet move (e.g. server ESM import error).
 */
export function deliverySessionNeedsCatalogFinalize(entries, sessionStatus) {
  if (!isWarehousePending(sessionStatus)) return false;
  const receivable = (entries || []).filter(deliveryEntryReceivable);
  return receivable.length > 0 && receivable.every(deliveryEntryReceived);
}

/** Every Kitwe tick row received but session still pending (stuck after partial accept). */
/** Do not auto-accept on page load — repairs/farm returns need an explicit Hassan Accept click. */
export function deliverySessionSkipAutoFinalize(session) {
  const meta = session?.metadata || {};
  const kind = String(meta.document_kind || '').toLowerCase();
  if (meta.is_return_shipment === true) return true;
  if (kind === 'repair_delivery' || kind === 'farm_return' || kind === 'return_shipment') return true;
  if (String(meta.delivery_flow || '') === 'farm_return') return true;
  if (String(meta.return_order_id || '').trim()) return true;
  return false;
}

export function deliverySessionNeedsTickRowFinalize(entries, sessionStatus) {
  if (!isWarehousePending(sessionStatus)) return false;
  const ticks = warehouseDeliveryReceiverTickRows(entries);
  return ticks.length > 0 && ticks.every((e) => deliveryEntryReceived(e));
}

/** Finished product name stored on packet lines at submit. */
export function warehousePacketProductName(line) {
  const meta = line?.metadata && typeof line.metadata === 'object' ? line.metadata : {};
  return String(
    meta.quote_order_name
    || meta.quote_product_name
    || meta.assembly_name
    || '',
  ).trim();
}

/** Hassan UI: always show product + packet name. */
export function warehousePacketDisplayLabel(line) {
  const product = warehousePacketProductName(line);
  const packet = String(line?.name || 'Packet').trim();
  const qty = deliveryLineQty(line);
  const per = Math.max(0, Math.floor(Number(line?.metadata?.units_per_carton) || 0));
  const trucks = Math.max(0, Math.floor(Number(line?.metadata?.truck_boxes) || 0));
  const assemblyStub = per > 1 ? { units_per_carton: per, inventory_mode: 'finished' } : null;
  const packSummary = assemblyStub && (trucks > 0 || qty > 0)
    ? formatDeliveryPackSummary(assemblyStub, [], qty, trucks)
    : '';

  if (deliveryEntryFinishedUnit(line)) {
    const label = product || packet;
    const finished = deliveryFinishedUnitsFromEntryMetadata(line, [], null) || qty;
    if (packSummary) return `${label} — ${packSummary}`;
    return `${label} × ${finished} (finished units)`;
  }
  if (packSummary && product) {
    return `${product} — ${packet} × ${qty} carton${qty === 1 ? '' : 's'} · ${packSummary}`;
  }
  if (product && product.toLowerCase() !== packet.toLowerCase()) {
    return `${product} — ${packet} × ${qty}`;
  }
  if (product) return `${product} × ${qty}`;
  return `${packet} × ${qty}`;
}

/** Detail panel: packet rows and finished-unit assembly rows get checkboxes. */
export function warehouseDeliveryReceiverLineKind(line) {
  if (line?.kind === 'assembly-header') return 'assembly-header';
  if (line?.kind === 'packet-line') return 'receiver-line';
  if (line?.kind === 'set-parent') return 'assembly-header';
  if (line?.kind === 'set-component') {
    return deliveryEntryReceivable(line) ? 'receiver-line' : 'skip';
  }
  if (deliveryEntryReceivable(line)) return 'receiver-line';
  return 'skip';
}

/** Set delivery grouping: parent uses combo_id; components use parent_combo_id / delivery_set_group_id. */
export function deliverySetGroupKey(line) {
  const meta = line?.metadata && typeof line.metadata === 'object' ? line.metadata : {};
  return String(
    line?.combo_id || line?.parent_combo_id || meta.delivery_set_group_id || '',
  ).trim();
}

export function setComponentMatchesParent(component, parent) {
  const parentKey = deliverySetGroupKey(parent);
  const componentKey = deliverySetGroupKey(component);
  return Boolean(parentKey && componentKey && parentKey === componentKey);
}

export function groupWarehouseDisplayLines(entries) {
  const parents = (entries || []).filter((e) => e.kind === 'set-parent');
  const components = (entries || []).filter((e) => e.kind === 'set-component');
  const packets = (entries || []).filter((e) => e.kind === 'packet');
  const products = (entries || []).filter(
    (e) => e.kind !== 'set-parent' && e.kind !== 'set-component' && e.kind !== 'packet',
  );
  const output = [];
  const matchedComponentIds = new Set();
  parents.forEach((parent) => {
    output.push(parent);
    const children = components.filter((c) => setComponentMatchesParent(c, parent));
    children.forEach((c) => {
      if (c?.id != null) matchedComponentIds.add(String(c.id));
      output.push(c);
    });
  });
  components.forEach((c) => {
    if (c?.id != null && matchedComponentIds.has(String(c.id))) return;
    output.push(c);
  });
  output.push(...groupWarehousePacketLinesByAssembly(packets));
  output.push(...products);
  return output;
}

/** Mobile deliveries: bold group headers per finished product (metadata.assembly_name). */
export function groupWarehousePacketLinesByAssembly(packetEntries) {
  const list = packetEntries || [];
  if (!list.length) return [];
  const order = [];
  const byKey = new Map();
  list.forEach((line) => {
    const key = String(line?.metadata?.assembly_name || line?.metadata?.assembly_id || '_packets');
    if (!byKey.has(key)) {
      byKey.set(key, []);
      order.push(key);
    }
    byKey.get(key).push(line);
  });
  const out = [];
  order.forEach((key) => {
    const rows = byKey.get(key) || [];
    const label = key === '_packets' ? 'Packets' : key;
    out.push({
      id: `asm-header-${key}`,
      kind: 'assembly-header',
      name: label,
    });
    rows.forEach((row) => {
      out.push({ ...row, kind: 'packet-line' });
    });
  });
  return out;
}

export const WAREHOUSE_RETURN_DELIVERY_SOURCES = [
  'warehouse_return_shipment',
  'warehouse_return_customer_delivery',
];

export function warehouseDeliverySessionKind(session) {
  const src = String(session?.metadata?.source || '').trim();
  if (src === 'warehouse_return_shipment') return 'return_shipment';
  if (src === 'warehouse_return_customer_delivery') return 'return_customer';
  return 'factory_transfer';
}

/** Hassan receiver list — factory→Kitwe plus return WHR/CR sessions (any route). */
export function warehouseDeliverySessionRouteLabel(session, { fromName = 'Factory', toName = 'Kitwe' } = {}) {
  const kind = warehouseDeliverySessionKind(session);
  const note = String(session?.delivery_number || '').trim();
  const flow = String(session?.metadata?.delivery_flow || '').trim();
  if (flow === 'farm_return' || String(session?.metadata?.document_kind || '') === 'farm_return') {
    const destRaw = String(session?.metadata?.credit_destination || '').toLowerCase();
    const dest = destRaw === 'kitwe' ? 'Kitwe'
      : destRaw === 'floor1' ? 'Floor 1'
        : destRaw === 'floor2' ? 'Floor 2'
          : 'Factory';
    return `Farm → ${dest}${note ? ` · ${note}` : ''}`;
  }
  if (kind === 'return_shipment') {
    const ret = String(session?.metadata?.return_number || '').trim();
    return `Return to Kitwe (WHR)${ret ? ` · ${ret}` : ''}${note ? ` · ${note}` : ''}`;
  }
  if (kind === 'return_customer') {
    const customer = String(session?.metadata?.customer_name || '').trim();
    return `Customer return delivery (CR)${customer ? ` · ${customer}` : ''}${note ? ` · ${note}` : ''}`;
  }
  return `${fromName} → ${toName}`;
}
