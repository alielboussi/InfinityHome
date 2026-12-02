export const FARM_DELIVERY_ROUTE_KEYS = Object.freeze(['kitwe', 'factory', 'floor2']);

export const FARM_DELIVERY_ROUTE_LABELS = Object.freeze({
  kitwe: 'Kitwe',
  factory: 'Factory',
  floor2: 'Floor 2',
});

export function normalizeFarmDeliveryRouteKey(raw) {
  const d = String(raw || '').trim().toLowerCase();
  if (d === 'kitwe') return 'kitwe';
  if (d === 'warehouse' || d === 'factory') return 'factory';
  if (d === 'floor2' || d === 'floor_2' || d === 'floor 2') return 'floor2';
  return '';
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

export function readFarmDeliveryRoutes(row) {
  const meta = row?.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  return normalizeFarmDeliveryRoutes(
    row?.farm_delivery_routes || meta.farm_delivery_routes,
  );
}

export function farmProductAllowsDeliveryRoute(row, destRaw) {
  const dest = normalizeFarmDeliveryRouteKey(destRaw);
  if (!dest) return false;
  const routes = readFarmDeliveryRoutes(row);
  if (!routes.length) return true;
  return routes.includes(dest);
}

export function farmCartRouteBlockers(products, destRaw) {
  const dest = normalizeFarmDeliveryRouteKey(destRaw);
  const label = FARM_DELIVERY_ROUTE_LABELS[dest] || dest;
  const blocked = [];
  for (const product of products || []) {
    if (!farmProductAllowsDeliveryRoute(product, dest)) {
      blocked.push(String(product?.name || product?.raw_name || product?.assembly_id || 'Product').trim());
    }
  }
  return { dest, label, blocked };
}
