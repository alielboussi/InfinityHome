/** Display names — must match rows in `locations` (see seed script). Extra `Carpentry Warehouse N` / `Storeroom N` rows are picked up automatically. */
export const CARPENTRY_WAREHOUSE_NAMES = [
  'Carpentry Warehouse 1',
  'Carpentry Warehouse 2',
  'Carpentry Warehouse 3',
];

/** Portal / nav labels for the seeded three locations (DB names unchanged). */
export const CARPENTRY_STOREROOM_LABELS = ['Storeroom 1', 'Storeroom 2', 'Storeroom 3'];

const STOREROOM_LOCATION_NAME_RE = /^(?:Carpentry\s+Warehouse|Storeroom)\s+(\d+)$/i;

export function storeroomLabelForWarehouseIndex(index) {
  const i = Math.floor(Number(index) || 0);
  if (!Number.isFinite(i) || i < 1) return '';
  return CARPENTRY_STOREROOM_LABELS[i - 1] || `Storeroom ${i}`;
}

export function parseStoreroomIndexFromLocationName(name) {
  const trimmed = String(name || '').trim();
  if (!trimmed) return 0;
  const seeded = CARPENTRY_WAREHOUSE_NAMES.indexOf(trimmed);
  if (seeded >= 0) return seeded + 1;
  const match = trimmed.match(STOREROOM_LOCATION_NAME_RE);
  if (!match) return 0;
  return Math.floor(Number(match[1]) || 0);
}

/** All carpentry storeroom locations, including rooms added later without an app rebuild. */
export function listStoreroomLocations(allLocations) {
  const byIndex = new Map();
  for (const row of allLocations || []) {
    const id = String(row?.id || '').trim();
    const name = String(row?.name || '').trim();
    const index = parseStoreroomIndexFromLocationName(name);
    if (!id || index < 1 || byIndex.has(index)) continue;
    byIndex.set(index, {
      id,
      name,
      storeroom_index: index,
      label: storeroomLabelForWarehouseIndex(index),
      metadata: row.metadata && typeof row.metadata === 'object' ? row.metadata : {},
    });
  }
  return [...byIndex.values()].sort((a, b) => a.storeroom_index - b.storeroom_index);
}

export function resolveCarpentryWarehouseLocations(allLocations) {
  return listStoreroomLocations(allLocations).map((row) => ({
    id: row.id,
    name: row.name,
  }));
}

export function isCarpentryWarehouseLocationId(locationId, allLocations) {
  const ids = new Set(
    resolveCarpentryWarehouseLocations(allLocations).map((l) => String(l.id)),
  );
  return ids.has(String(locationId || ''));
}
