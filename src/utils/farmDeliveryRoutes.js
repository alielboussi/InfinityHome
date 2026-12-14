/** Destinations a farm-group product (Farm / PEP / Lubambe / Factory) may be sent to. */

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
  const list = Array.isArray(raw)
    ? raw
    : (raw && typeof raw === 'object' && Array.isArray(raw.routes) ? raw.routes : []);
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

/** True when no Kitwe/Factory/Floor chips are checked (legacy “all destinations”). */
export function farmProductHasNoDeliveryRoutes(row) {
  return readFarmDeliveryRoutes(row).length === 0;
}

export function readFarmDeliveryRoutes(row) {
  const meta = row?.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  const nested = row?.assembly && typeof row.assembly === 'object' ? row.assembly : null;
  const nestedMeta = nested?.metadata && typeof nested.metadata === 'object' ? nested.metadata : {};
  const direct = normalizeFarmDeliveryRoutes(
    row?.farm_delivery_routes
    || meta.farm_delivery_routes
    || nested?.farm_delivery_routes
    || nestedMeta.farm_delivery_routes,
  );
  return direct;
}

/** Empty list = all destinations allowed (legacy products). */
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

/** Farm catalog product with Floor 2 route — may appear on Floor 2 lists at qty 0. */
export function farmProductHasFloor2Route(row) {
  const meta = row?.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  const isFarm = meta.farm_catalog === true || meta.farm_warehouse_product === true
    || row?.farm_catalog === true
    || row?.farm_warehouse_product === true;
  if (!isFarm) return false;
  return readFarmDeliveryRoutes(row).includes('floor2');
}

export function farmProductDisplayName(product) {
  return String(
    product?.name
    || product?.product_name
    || product?.raw_name
    || product?.family_sku
    || product?.sku
    || '',
  ).trim();
}

export function formatFarmBlockedProductNames(names) {
  const quoted = (names || [])
    .map((n) => String(n || '').trim())
    .filter(Boolean)
    .map((n) => `"${n.replace(/"/g, '')}"`);
  if (!quoted.length) return '';
  if (quoted.length === 1) return quoted[0];
  if (quoted.length === 2) return `${quoted[0]} & ${quoted[1]}`;
  return `${quoted.slice(0, -1).join(', ')} & ${quoted[quoted.length - 1]}`;
}

export function farmCartRouteBlockers(products, destRaw) {
  const dest = normalizeFarmDeliveryRouteKey(destRaw);
  const label = FARM_DELIVERY_ROUTE_LABELS[dest] || dest;
  const blocked = [];
  for (const product of products || []) {
    if (!farmProductAllowsDeliveryRoute(product, dest)) {
      blocked.push(farmProductDisplayName(product) || 'Product');
    }
  }
  return { dest, label, blocked, names: formatFarmBlockedProductNames(blocked) };
}
