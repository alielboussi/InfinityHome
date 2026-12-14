import { KITWE_LOCATION_ID } from '../_repoConstants/warehouseShowroomLocations.js';
import { isKitwePortalCreatedSet } from './kitweSetStock.js';
import { assemblableSetUnits } from './warehouseSetMath.js';
import { expandWarehouseSetItemsRows } from './warehouseSetItems.js';

/**
 * When Hassan accepts a Factory→Kitwe delivery of components that already belong to a
 * /kitwe-products set, complete recipes credit the set (not extra component catalog rows).
 * Remainder after complete sets stays on the component.
 */
export function kitweSetRecipeAtLocation(setAssemblyId, setItems, locationId = KITWE_LOCATION_ID) {
  const setId = String(setAssemblyId || '').trim();
  const loc = String(locationId || KITWE_LOCATION_ID);
  return expandWarehouseSetItemsRows(setItems || []).filter(
    (row) => String(row.set_assembly_id) === setId
      && String(row.location_id) === loc,
  );
}

export function planKitwePortalSetAbsorb({
  assemblies = [],
  setItems = [],
  qtyByAssembly = new Map(),
  receivedIds = [],
  locationId = KITWE_LOCATION_ID,
} = {}) {
  const received = new Set([...receivedIds].map((id) => String(id || '').trim()).filter(Boolean));
  const working = new Map();
  qtyByAssembly.forEach((qty, id) => {
    working.set(String(id), Math.max(0, Math.floor(Number(qty) || 0)));
  });

  const plans = [];
  const portalSets = (assemblies || []).filter((a) => isKitwePortalCreatedSet(a));
  for (const setAsm of portalSets) {
    const recipe = kitweSetRecipeAtLocation(setAsm.id, setItems, locationId);
    if (!recipe.length) continue;
    const recipeIds = recipe.map((row) => String(row.component_assembly_id || '').trim()).filter(Boolean);
    if (!recipeIds.some((id) => received.has(id))) continue;

    const addUnits = assemblableSetUnits(recipe, (componentId) => working.get(String(componentId)) || 0);
    const remainder = {};
    recipe.forEach((row) => {
      const cid = String(row.component_assembly_id || '').trim();
      if (!cid) return;
      const perSet = Math.max(1, Number(row.quantity) || 1);
      const onHand = working.get(cid) || 0;
      const next = Math.max(0, onHand - addUnits * perSet);
      remainder[cid] = next;
      working.set(cid, next);
    });
    plans.push({
      set_assembly_id: String(setAsm.id),
      add_units: addUnits,
      remainder,
    });
  }
  return plans;
}

export function isKitwePortalSetRecipeComponent(assemblyId, assemblies, setItems, locationId = KITWE_LOCATION_ID) {
  const aid = String(assemblyId || '').trim();
  if (!aid) return false;
  const portalSetIds = new Set(
    (assemblies || []).filter((a) => isKitwePortalCreatedSet(a)).map((a) => String(a.id)),
  );
  return expandWarehouseSetItemsRows(setItems || []).some((row) => (
    String(row.location_id) === String(locationId)
    && portalSetIds.has(String(row.set_assembly_id))
    && String(row.component_assembly_id) === aid
  ));
}
