/** Finished warehouse catalog (Floor 1) — row in `locations`. */
export const WAREHOUSE_FLOOR_1_LOCATION_NAME = 'Warehouse Floor 1';

/** WIP after carpentry (before upholstery / painting) — row in `locations`. */
export const WAREHOUSE_FLOOR_2_LOCATION_NAME = 'Warehouse Floor 2';

function findLocationByName(allLocations, target) {
  const want = String(target || '').trim();
  return (allLocations || []).find((l) => String(l.name || '').trim() === want) || null;
}

export function resolveWarehouseFloor1Location(allLocations) {
  return findLocationByName(allLocations, WAREHOUSE_FLOOR_1_LOCATION_NAME);
}

export function resolveWarehouseFloor2Location(allLocations) {
  return findLocationByName(allLocations, WAREHOUSE_FLOOR_2_LOCATION_NAME);
}
