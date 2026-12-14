/**
 * Floor 1 / Floor 2 share SKUs. Default lists only on-hand at the selected floor
 * (All = qty on either floor). qtyZero lists products with 0 on both floors; it
 * applies only on the All tab.
 * listOnFloor1WhenZero: farm products with a Floor 1 route stay on Floor 1 at qty 0.
 * listOnFloor2WhenZero: warehouse rows mirrored from farm create stay on Floor 2 at qty 0.
 */
export function assemblyListsOnFloorsWhenZero(assembly) {
  const meta = assembly?.metadata && typeof assembly.metadata === 'object' ? assembly.metadata : {};
  return meta.list_on_floors_when_zero === true || meta.kitwe_portal_listed === true;
}

export function isWarehouseFloorProductListed(floor1Qty, floor2Qty, floorFilter, {
  qtyZero = false,
  listOnFloor1WhenZero = false,
  listOnFloor2WhenZero = false,
} = {}) {
  const f1 = Math.max(0, Math.floor(Number(floor1Qty) || 0));
  const f2 = Math.max(0, Math.floor(Number(floor2Qty) || 0));
  const filter = String(floorFilter || '').trim().toLowerCase();
  const allTab = !filter || filter === 'all';
  if (listOnFloor2WhenZero && (allTab || filter === 'floor2')) {
    if (qtyZero && allTab) return f1 <= 0 && f2 <= 0;
    return true;
  }
  if (listOnFloor1WhenZero && (allTab || filter === 'floor1')) {
    if (qtyZero && allTab) return f1 <= 0 && f2 <= 0;
    return true;
  }
  if (qtyZero && allTab) {
    return f1 <= 0 && f2 <= 0;
  }
  if (!filter || filter === 'all') return f1 > 0 || f2 > 0;
  if (filter === 'floor1') return f1 > 0;
  if (filter === 'floor2') return f2 > 0;
  return true;
}
