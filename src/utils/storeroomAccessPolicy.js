/**
 * Storeroom operating model (Phase 2.7.4.3):
 * - Web portal (canManageCatalog): create/edit products, photos, packaging, dimensions,
 *   opening stock, receive, correct, min qty.
 * - Warehouse Catalog Android: read-only for storeroom materials (server-enforced).
 * - Workshop apps: deduct production usage only; never credit/increase storeroom qty.
 */

export const STOREROOM_CATALOG_CLIENT_MUTATIONS_DENIED = true;

export const STOREROOM_CATALOG_READONLY_MESSAGE =
  'Storeroom materials are managed in the web portal. The Warehouse Catalog app is read-only for storeroom stock, photos, packaging, and product edits.';

export const WORKSHOP_STOCK_CREDIT_DENIED_MESSAGE =
  'Workshop applications cannot increase storeroom stock. Use the web portal for receiving or corrections.';

export function denyWarehouseCatalogStoreroomMutation() {
  const err = new Error(STOREROOM_CATALOG_READONLY_MESSAGE);
  err.status = 403;
  err.code = 'storeroom-catalog-readonly';
  throw err;
}

export function assertWebStoreroomManagementAccess(user, canManageCatalogFn) {
  if (typeof canManageCatalogFn !== 'function' || !canManageCatalogFn(user)) {
    const err = new Error('Catalog admin access required');
    err.status = 403;
    throw err;
  }
}

/**
 * Job-material usage delta: nextQty - prevQty.
 * Positive usage deducts inventory. Negative usage would credit (increase) stock.
 */
export function assertWorkshopCannotCreditStoreroomStock(usageDelta, { finishedFloor = false } = {}) {
  if (finishedFloor) return;
  if (Number(usageDelta) < 0) {
    const err = new Error(WORKSHOP_STOCK_CREDIT_DENIED_MESSAGE);
    err.status = 403;
    throw err;
  }
}
