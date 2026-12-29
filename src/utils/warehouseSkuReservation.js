import { newUuid } from './uuid.js';

const STOCK_KEYS = [
  'farm_qty',
  'stock_qty',
  'quantity',
  'floor1_qty',
  'floor1_product_qty',
  'floor2_wip_qty',
  'floor2_product_qty',
];

export function generateSkuReservationOwner() {
  return `resown_${newUuid()}`;
}

export function hasExplicitStockField(payload, key) {
  if (!payload || typeof payload !== 'object') return false;
  if (!Object.prototype.hasOwnProperty.call(payload, key)) return false;
  return payload[key] !== undefined;
}

export function omitUndefinedStockKeys(payload) {
  const next = { ...(payload && typeof payload === 'object' ? payload : {}) };
  STOCK_KEYS.forEach((key) => {
    if (next[key] === undefined) delete next[key];
  });
  delete next.sku_reservation_owner;
  delete next.allowReservedSku;
  delete next.allow_reserved_sku;
  return next;
}

export function shouldWriteFarmQtyOnAssemblySave(payload, isNew) {
  if (isNew) return true;
  return hasExplicitStockField(payload, 'farm_qty')
    || hasExplicitStockField(payload, 'stock_qty')
    || hasExplicitStockField(payload, 'quantity');
}

export function existingVariantBelongsToGroup(row, groupId) {
  const gid = String(
    row?.metadata?.product_group_id || row?.product_group_id || '',
  ).trim();
  const want = String(groupId || '').trim();
  if (!want || !row?.id) return false;
  return gid === want;
}

export function reservationIsConsumable(row, { owner = '', excludeAssemblyId = '' } = {}) {
  if (!row?.id) return true;
  const committed = String(row.committed_assembly_id || '').trim();
  if (committed) {
    return committed === String(excludeAssemblyId || '');
  }
  const owned = String(row.owner_id || row.reservation_owner || '').trim();
  const token = String(owner || '').trim();
  return Boolean(token) && owned === token;
}

export function mapSavedVariantsByClientKey(savedVariants) {
  const map = new Map();
  (savedVariants || []).forEach((row) => {
    const key = String(row?.client_key || '').trim();
    if (key) map.set(key, row);
  });
  return map;
}

export function variantOpeningQtyForPortal(createPortal, rawQty) {
  const portal = String(createPortal || '');
  const value = rawQty;
  if (portal === 'warehouse-farm-1') return { farm_qty: value };
  if (portal === 'warehouse-floor-2') return { floor2_wip_qty: value };
  if (
    portal === 'warehouse-floor-1'
    || portal === 'warehouse-products'
    || portal === 'kitwe-products'
  ) {
    return { floor1_qty: value };
  }
  return { floor1_qty: value };
}

export function sumVisibleQtyByLocation(variants) {
  const qtyByLocation = {};
  (variants || []).forEach((item) => {
    const by = item?.qty_by_location || {};
    Object.keys(by).forEach((lid) => {
      const n = Number(by[lid]);
      qtyByLocation[lid] = (qtyByLocation[lid] || 0) + (Number.isFinite(n) ? n : 0);
    });
  });
  return qtyByLocation;
}

export function groupedCardDisplayQty(group, locationId) {
  if (locationId) {
    const n = Number(group?.qtyByLocation?.[locationId]);
    return Number.isFinite(n) ? n : 0;
  }
  if (group?.displayQty != null) return Number(group.displayQty) || 0;
  return 0;
}
