// Membership also covers existing workshop products without a stock migration.
export function workshopFloorMembership(assembly) {
  return {
    floor1: assembly?.metadata?.upholstery?.selected === true,
    floor2: assembly?.metadata?.carpentry?.selected === true,
  };
}

export function floorHasNoStock(floor1, floor2, filter) {
  if (filter === 'floor1') return floor1 <= 0;
  if (filter === 'floor2') return floor2 <= 0;
  return floor1 <= 0 && floor2 <= 0;
}

export function assemblyListsOnFloorsWhenZero(assembly) {
  const meta = assembly?.metadata && typeof assembly.metadata === 'object' ? assembly.metadata : {};
  return meta.list_on_floors_when_zero === true || meta.kitwe_portal_listed === true;
}

export function isWarehouseFloorProductListed(floor1Qty, floor2Qty, floorFilter, {
  qtyZero = false,
  searching = false,
  listOnFloor1WhenZero = false,
  listOnFloor2WhenZero = false,
} = {}) {
  const f1 = Math.max(0, Math.floor(Number(floor1Qty) || 0));
  const f2 = Math.max(0, Math.floor(Number(floor2Qty) || 0));
  const filter = String(floorFilter || '').trim().toLowerCase();
  const allTab = !filter || filter === 'all';
  if (qtyZero && allTab) return f1 <= 0 && f2 <= 0;
  if (searching && f1 === 0 && f2 === 0) return true;
  if (listOnFloor2WhenZero && (allTab || filter === 'floor2')) {
    return true;
  }
  if (listOnFloor1WhenZero && (allTab || filter === 'floor1')) {
    return true;
  }
  if (!filter || filter === 'all') return f1 > 0 || f2 > 0;
  if (filter === 'floor1') return f1 > 0;
  if (filter === 'floor2') return f2 > 0;
  return true;
}
