import { WAREHOUSE_FACTORY_LOCATION_ID } from '../_repoConstants/warehouseShowroomLocations.js';
import { buildWarehouseAssemblyLeftoverQtyMap } from './warehouseSetMath.js';

export function mergeLeftoverQtyMaps(a, b) {
  const out = { ...(a || {}) };
  Object.keys(b || {}).forEach((id) => {
    out[id] = Math.max(0, Math.floor(Number(out[id]) || 0))
      + Math.max(0, Math.floor(Number(b[id]) || 0));
  });
  return out;
}

/**
 * Set-component “extra” for Floors / warehouse catalog: on-hand per floor minus units
 * reserved for buildable sets, using the factory recipe only (not Kitwe/Lusaka showroom rows).
 */
export function buildWarehouseFloorLeftoverByScope({
  floor1QtyMap,
  floor2QtyMap,
  setItems,
  assemblies,
  recipeLocationId = WAREHOUSE_FACTORY_LOCATION_ID,
}) {
  const recipeLoc = String(recipeLocationId || '').trim() || WAREHOUSE_FACTORY_LOCATION_ID;
  const opts = { locationId: recipeLoc };
  const floor1 = buildWarehouseAssemblyLeftoverQtyMap(
    floor1QtyMap || {},
    setItems,
    assemblies,
    opts,
  );
  const floor2 = buildWarehouseAssemblyLeftoverQtyMap(
    floor2QtyMap || {},
    setItems,
    assemblies,
    opts,
  );
  return {
    floor1,
    floor2,
    all: mergeLeftoverQtyMaps(floor1, floor2),
  };
}