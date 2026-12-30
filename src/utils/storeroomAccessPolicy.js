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

export const WEB_STOREROOM_SURFACE_HEADER = 'x-ih-client-surface';
export const WEB_STOREROOM_SURFACE_VALUE = 'infinity-web-portal';
export const WEB_STOREROOM_SURFACE_REQUIRED_MESSAGE =
  'Storeroom management is available on the web portal only.';

export function denyWarehouseCatalogStoreroomMutation() {
  const err = new Error(STOREROOM_CATALOG_READONLY_MESSAGE);
  err.status = 403;
  err.code = 'storeroom-catalog-readonly';
  throw err;
}

function headerLookup(headers, name) {
  if (!headers || typeof headers !== 'object') return '';
  const want = String(name).toLowerCase();
  if (typeof headers.get === 'function') {
    return String(headers.get(name) || headers.get(want) || '').trim();
  }
  const match = Object.keys(headers).find((key) => String(key).toLowerCase() === want);
  return String(match ? headers[match] : '').trim();
}

export function assertWebStoreroomManagementAccess(user, canManageCatalogFn, headers) {
  if (typeof canManageCatalogFn !== 'function' || !canManageCatalogFn(user)) {
    const err = new Error('Catalog admin access required');
    err.status = 403;
    throw err;
  }
  if (headers) {
    const surface = headerLookup(headers, WEB_STOREROOM_SURFACE_HEADER);
    if (surface !== WEB_STOREROOM_SURFACE_VALUE) {
      const err = new Error(WEB_STOREROOM_SURFACE_REQUIRED_MESSAGE);
      err.status = 403;
      err.code = 'storeroom-web-only';
      throw err;
    }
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
