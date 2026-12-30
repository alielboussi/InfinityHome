let catalogDb = null;
let createDocIfAbsentImpl = null;
let applyOpeningInventoryImpl = null;
let applyStoreroomStockOpsImpl = null;

export function setWarehouseCatalogPersistence(opts = {}) {
  if (Object.prototype.hasOwnProperty.call(opts, 'db')) {
    catalogDb = opts.db || null;
  }
  if (Object.prototype.hasOwnProperty.call(opts, 'createDocIfAbsent')) {
    createDocIfAbsentImpl = opts.createDocIfAbsent || null;
  }
  if (Object.prototype.hasOwnProperty.call(opts, 'applyOpeningInventoryIfSafe')) {
    applyOpeningInventoryImpl = opts.applyOpeningInventoryIfSafe || null;
  }
  if (Object.prototype.hasOwnProperty.call(opts, 'applyStoreroomStockOpsAtomic')) {
    applyStoreroomStockOpsImpl = opts.applyStoreroomStockOpsAtomic || null;
  }
}

export function getWarehouseCatalogDb(fallback) {
  return catalogDb || fallback;
}

export function getCreateDocIfAbsent(fallback) {
  return createDocIfAbsentImpl || fallback;
}

export function getApplyOpeningInventoryIfSafe(fallback) {
  return applyOpeningInventoryImpl || fallback;
}

export function getApplyStoreroomStockOpsAtomic(fallback) {
  return applyStoreroomStockOpsImpl || fallback;
}
