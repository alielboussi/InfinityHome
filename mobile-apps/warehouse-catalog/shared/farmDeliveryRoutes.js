export const FARM_DELIVERY_ROUTE_KEYS = Object.freeze(['kitwe', 'factory', 'floor1', 'floor2']);

export const FARM_DELIVERY_ROUTE_LABELS = Object.freeze({
  kitwe: 'Kitwe',
  factory: 'Factory',
  floor1: 'Floor 1',
  floor2: 'Floor 2',
});

export function normalizeFarmDeliveryRouteKey(raw) {
  const d = String(raw || '').trim().toLowerCase();
  if (d === 'kitwe') return 'kitwe';
  if (d === 'warehouse' || d === 'factory') return 'factory';
  if (d === 'floor1' || d === 'floor_1' || d === 'floor 1') return 'floor1';
  if (d === 'floor2' || d === 'floor_2' || d === 'floor 2') return 'floor2';
  return '';
}

export function farmDeliveryRouteDisplayName(destRaw) {
  const dest = normalizeFarmDeliveryRouteKey(destRaw);
  return FARM_DELIVERY_ROUTE_LABELS[dest] || String(destRaw || '').trim();
}

export function normalizeFarmDeliveryRoutes(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const key = normalizeFarmDeliveryRouteKey(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}

export function readFarmDeliveryRoutes(row) {
  const meta = row?.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  return normalizeFarmDeliveryRoutes(row?.farm_delivery_routes || meta.farm_delivery_routes);
}

export function farmProductAllowsDeliveryRoute(row, destRaw) {
  const dest = normalizeFarmDeliveryRouteKey(destRaw);
  if (!dest) return false;
  const routes = readFarmDeliveryRoutes(row);
  if (!routes.length) return true;
  return routes.includes(dest);
}

/** Farm catalog product with Floor 1 checked on its routes — listed on Floor 1 even at qty 0. */
export function farmProductHasFloor1Route(row) {
  const meta = row?.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  const isFarm = meta.farm_catalog === true || meta.farm_warehouse_product === true
    || row?.farm_catalog === true
    || row?.farm_warehouse_product === true;
  if (!isFarm) return false;
  return readFarmDeliveryRoutes(row).includes('floor1');
}
