/** On-farm stock — separate product list from Floor 1 / Floor 2; SKUs may match. */
export const FARM_WAREHOUSE_1_LOCATION_NAME = 'Farm Warehouse 1';

/** Extra warehouses shown on the Catalog Warehouses (Farm) page with Farm. */
export const FARM_GROUP_WAREHOUSE_DEFS = Object.freeze([
  {
    key: 'farm',
    name: FARM_WAREHOUSE_1_LOCATION_NAME,
    label: 'Farm',
    metadata: { farm_warehouse_1: true, farm_group_warehouse: true },
  },
  {
    key: 'pep',
    name: 'PEP',
    label: 'PEP',
    metadata: { farm_group_warehouse: true, farm_group_key: 'pep' },
  },
  {
    key: 'lubambe',
    name: 'Lubambe',
    label: 'Lubambe',
    metadata: { farm_group_warehouse: true, farm_group_key: 'lubambe' },
  },
  {
    key: 'factory',
    name: 'Factory',
    label: 'Factory',
    metadata: { farm_group_warehouse: true, farm_group_key: 'factory' },
  },
  {
    key: 'aluminium',
    name: 'Aluminium Warehouse',
    label: 'Aluminium Warehouse',
    metadata: { farm_group_warehouse: true, farm_group_key: 'aluminium' },
  },
]);

export function farmGroupWarehouseListLabel() {
  return FARM_GROUP_WAREHOUSE_DEFS.map((d) => d.label).join(', ');
}

export function isFarmWarehouseLocation(location) {
  if (!location) return false;
  const name = String(location.name || '').trim();
  const meta = location.metadata && typeof location.metadata === 'object' ? location.metadata : {};
  if (meta.farm_warehouse === true || meta.farm_warehouse_1 === true) return true;
  return /^farm warehouse(\s+\d+)?$/i.test(name);
}

export function farmGroupWarehouseDefForLocation(location) {
  const name = String(location?.name || '').trim();
  const meta = location?.metadata && typeof location.metadata === 'object' ? location.metadata : {};
  const key = String(meta.farm_group_key || '').trim().toLowerCase();
  if (key) {
    const byKey = FARM_GROUP_WAREHOUSE_DEFS.find((d) => d.key === key);
    if (byKey) return byKey;
  }
  const byName = FARM_GROUP_WAREHOUSE_DEFS.find((d) => d.name.toLowerCase() === name.toLowerCase());
  if (byName) {
    if (byName.key === 'factory' && meta.farm_group_key !== 'factory' && meta.farm_group_warehouse !== true) {
      /* Kitwe / production "Factory" is not the catalog Factory warehouse. */
    } else {
      return byName;
    }
  }
  if (isFarmWarehouseLocation(location)) {
    return FARM_GROUP_WAREHOUSE_DEFS.find((d) => d.key === 'farm') || null;
  }
  if (meta.farm_group_warehouse === true) return FARM_GROUP_WAREHOUSE_DEFS[0] || null;
  return null;
}

export function isFarmGroupWarehouseLocation(location) {
  return Boolean(farmGroupWarehouseDefForLocation(location));
}

export function listFarmWarehouseLocations(allLocations) {
  return (allLocations || [])
    .filter(isFarmWarehouseLocation)
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { numeric: true }));
}

export function listFarmGroupWarehouseLocations(allLocations) {
  const byKey = new Map();
  for (const loc of allLocations || []) {
    const def = farmGroupWarehouseDefForLocation(loc);
    if (!def) continue;
    if (!byKey.has(def.key)) byKey.set(def.key, loc);
  }
  const farmList = listFarmWarehouseLocations(allLocations);
  const farmExact = farmList.find((l) => String(l.name || '').trim() === FARM_WAREHOUSE_1_LOCATION_NAME)
    || farmList[0];
  if (farmExact?.id) byKey.set('farm', farmExact);
  return FARM_GROUP_WAREHOUSE_DEFS
    .map((def) => {
      const loc = byKey.get(def.key);
      if (!loc?.id) return null;
      return {
        ...loc,
        id: String(loc.id),
        name: String(loc.name || def.name).trim() || def.name,
        label: def.label,
        key: def.key,
      };
    })
    .filter(Boolean);
}

/** Default farm location: named Farm Warehouse 1 if present, otherwise the first farm warehouse. */
export function resolveFarmWarehouse1Location(allLocations) {
  const list = listFarmWarehouseLocations(allLocations);
  const exact = list.find((l) => String(l.name || '').trim() === FARM_WAREHOUSE_1_LOCATION_NAME);
  return exact || list[0] || null;
}

/** Stock location among Farm / PEP / Lubambe / Factory / Aluminium Warehouse. Defaults to Farm Warehouse 1. */
export function resolveFarmGroupStockLocation(allLocations, requestedId) {
  const group = listFarmGroupWarehouseLocations(allLocations);
  const want = String(requestedId || '').trim();
  if (want) {
    const hit = group.find((l) => String(l.id) === want);
    if (hit) return hit;
  }
  const farm = resolveFarmWarehouse1Location(allLocations);
  if (farm?.id) {
    const mapped = group.find((l) => String(l.id) === String(farm.id));
    return mapped || { ...farm, label: 'Farm', key: 'farm' };
  }
  return group[0] || null;
}
