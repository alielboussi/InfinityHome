/**
 * Floor 1 / Floor 2 share SKUs. Default lists only on-hand at the selected floor
 * (All = qty on either floor). qtyZero lists products with 0 in that scope.
 */
export function isWarehouseFloorProductListed(floor1Qty, floor2Qty, floorFilter, { qtyZero = false } = {}) {
  const f1 = Math.max(0, Math.floor(Number(floor1Qty) || 0));
  const f2 = Math.max(0, Math.floor(Number(floor2Qty) || 0));
  const filter = String(floorFilter || '').trim().toLowerCase();
  if (qtyZero) {
    if (!filter || filter === 'all') return f1 <= 0 && f2 <= 0;
    if (filter === 'floor1') return f1 <= 0;
    if (filter === 'floor2') return f2 <= 0;
    return true;
  }
  if (!filter || filter === 'all') return f1 > 0 || f2 > 0;
  if (filter === 'floor1') return f1 > 0;
  if (filter === 'floor2') return f2 > 0;
  return true;
}
