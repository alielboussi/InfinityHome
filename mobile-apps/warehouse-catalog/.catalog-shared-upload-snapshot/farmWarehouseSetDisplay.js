function isSetRow(row) {
  return String(row?.item_kind || '').toLowerCase() === 'set';
}

export function leftoverQtyForFarmProduct(product, locationId) {
  const by = product?.leftover_by_location && typeof product.leftover_by_location === 'object'
    ? product.leftover_by_location
    : {};
  const lid = String(locationId || '').trim();
  if (!lid) {
    return Object.values(by).reduce((sum, n) => sum + Math.max(0, Math.floor(Number(n) || 0)), 0);
  }
  return Math.max(0, Math.floor(Number(by[lid]) || 0));
}

export function setQtyForFarmProduct(product, locationId) {
  const by = product?.set_qty_by_location && typeof product.set_qty_by_location === 'object'
    ? product.set_qty_by_location
    : (product?.qty_by_location && typeof product.qty_by_location === 'object' ? product.qty_by_location : {});
  const lid = String(locationId || '').trim();
  if (!lid) {
    return Object.values(by).reduce((sum, n) => sum + Math.max(0, Math.floor(Number(n) || 0)), 0);
  }
  return Math.max(0, Math.floor(Number(by[lid]) || 0));
}

export function shouldShowFarmWarehouseSetAwareRow(product, {
  leftoverQty = 0,
  setQty = 0,
  searchActive = false,
} = {}) {
  if (!product) return false;
  if (isSetRow(product)) {
    if (searchActive) return true;
    return Math.max(0, Math.floor(Number(setQty) || 0)) > 0;
  }
  if (product.set_component !== true) return true;
  if (searchActive) return true;
  return Math.max(0, Math.floor(Number(leftoverQty) || 0)) > 0;
}
