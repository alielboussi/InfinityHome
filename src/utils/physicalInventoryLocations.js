import { parseStoreroomIndexFromLocationName } from '../constants/carpentryWarehouses.js';
import {
  isFarmGroupWarehouseLocation,
} from '../constants/farmWarehouseLocations.js';
import {
  WAREHOUSE_FLOOR_1_LOCATION_NAME,
  WAREHOUSE_FLOOR_2_LOCATION_NAME,
} from '../constants/warehouseFloorLocations.js';
import {
  KITWE_LOCATION_ID,
  LUSAKA_LOCATION_ID,
  WAREHOUSE_FACTORY_LOCATION_ID,
} from '../constants/warehouseShowroomLocations.js';

/** Showrooms are not physical bulk warehouses for footprint settings. */
const NON_PHYSICAL_LOCATION_IDS = new Set([
  String(KITWE_LOCATION_ID),
  String(LUSAKA_LOCATION_ID),
]);

function locationMeta(location) {
  return location?.metadata && typeof location.metadata === 'object' && !Array.isArray(location.metadata)
    ? location.metadata
    : {};
}

/**
 * Physical inventory locations that may store independent footprint / excluded volume.
 * Uses location ids, metadata flags, farm-group membership, and storeroom index —
 * not a hardcoded display-name allow-list.
 */
export function isPhysicalInventoryLocation(location) {
  if (!location?.id) return false;
  const id = String(location.id);
  if (NON_PHYSICAL_LOCATION_IDS.has(id)) return false;
  const meta = locationMeta(location);
  if (meta.physical_inventory === false || meta.physical_warehouse === false) return false;
  if (meta.physical_inventory === true || meta.physical_warehouse === true) return true;
  if (meta.warehouse_footprint && typeof meta.warehouse_footprint === 'object') return true;
  if (Number(meta.warehouse_floor) === 1 || Number(meta.warehouse_floor) === 2) return true;
  if (isFarmGroupWarehouseLocation(location)) return true;
  if (parseStoreroomIndexFromLocationName(location.name) >= 1) return true;
  if (id === String(WAREHOUSE_FACTORY_LOCATION_ID)) return true;
  const name = String(location.name || '').trim();
  if (name === WAREHOUSE_FLOOR_1_LOCATION_NAME || name === WAREHOUSE_FLOOR_2_LOCATION_NAME) return true;
  return false;
}

/** User Access screen that already authorizes edits for this location. */
export function catalogScreenIdForPhysicalLocation(location) {
  if (parseStoreroomIndexFromLocationName(location?.name) >= 1) return 'warehouse_storerooms';
  const meta = locationMeta(location);
  if (Number(meta.warehouse_floor) === 2) return 'warehouse_floor_2';
  if (Number(meta.warehouse_floor) === 1) return 'warehouse_products';
  const name = String(location?.name || '').trim();
  if (name === WAREHOUSE_FLOOR_2_LOCATION_NAME) return 'warehouse_floor_2';
  if (name === WAREHOUSE_FLOOR_1_LOCATION_NAME) return 'warehouse_products';
  if (isFarmGroupWarehouseLocation(location)) return 'warehouse_farm_1';
  if (String(location?.id) === String(WAREHOUSE_FACTORY_LOCATION_ID)) return 'warehouse_products';
  return 'warehouse_farm_1';
}
