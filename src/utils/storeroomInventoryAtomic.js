import {
  getApplyStoreroomStockOpsAtomic,
} from './warehouseCatalogPersistence.js';

function stockKey(assemblyId, locationId) {
  return `${String(assemblyId)}:${String(locationId)}`;
}

export { stockKey };

export async function applyStoreroomInventoryPlan(args) {
  const injected = getApplyStoreroomStockOpsAtomic(null);
  const impl = injected || (await import('../db/firestoreAdapter.js')).applyStoreroomStockOpsAtomic;
  const result = await impl(args);
  if (result?.error) {
    const err = new Error(result.error.message || 'Stock transaction failed');
    err.code = result.error.code;
    throw err;
  }
  return result?.data || result;
}
