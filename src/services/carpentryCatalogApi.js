import db from '../dataClient';
import { apiUrl, withApiHeaders } from '../utils/apiUrl';
import { firebaseGetAccessToken } from '../utils/firebaseAuthApi';
import { buildCarpentryCatalogPayload } from '../utils/carpentryCatalogView';
import { listUpholsteryCatalogProducts } from '../utils/upholsteryCatalogView';
import {
  fetchSharedProductionPortalSnapshot,
  invalidateProductionPortalSnapshotCache,
} from '../utils/loadProductionPortalCatalogInputs';
import { canManageCatalog, getCurrentUser } from '../accessControl';
import { isFirebaseEmulatorMode } from '../utils/firebaseEmulatorMode';
import { getPortalAppCheckHeaders } from '../utils/firebaseAppCheck';
import {
  WEB_STOREROOM_SURFACE_HEADER,
  WEB_STOREROOM_SURFACE_VALUE,
} from '../utils/storeroomAccessPolicy';
import {
  saveCarpentryProductMaterials,
  saveCarpentryProductSelection,
  listCarpentryFloorRuns,
  addFloor1ProductToFloor2Local,
  addFloor2ProductToFloor1Local,
  setFloor2ProductStockQtyLocal,
  setFarmProductStockQtyLocal,
} from '../utils/carpentryCatalogMutations';
import {
  receiveStoreroomMaterial,
  createStoreroomMaterial,
  setStoreroomMaterialStockQty,
  removeStoreroomMaterialStockAtLocation,
  updateStoreroomMaterial,
} from '../utils/storeroomStockMutations';
import { cacheClear, cacheGet, cachePeek, cacheSet, PORTAL_SWR_TTL_MS } from '../utils/staleCache';

export { getCachedCarpentryCatalog } from '../utils/productionPortalCatalogCache';

const CANONICAL = (process.env.REACT_APP_CANONICAL_ORIGIN || 'https://www.infinity-home.online').replace(/\/+$/, '');
const FLOOR_RUNS_CACHE_KEY = 'warehouse:floor2Runs:v1';

function uniqueUrls(urls) {
  return [...new Set((urls || []).filter(Boolean))];
}

const PROTECTED_STOREROOM_OPS = new Set([
  'receive-storeroom',
  'create-storeroom-material',
  'set-storeroom-stock',
  'delete-storeroom-stock',
  'update-storeroom-material',
  'upload-storeroom-photo',
  'read-storeroom-photo',
  'edit-storeroom-group',
]);

function emulatorApiBase() {
  return String(process.env.REACT_APP_EMU_API_BASE || '').trim().replace(/\/+$/, '');
}

async function staffAuthHeaders() {
  const token = await firebaseGetAccessToken(false);
  if (!token) throw new Error('Sign in required to load Carpentry catalog');
  const headers = withApiHeaders({
    Authorization: `Bearer ${token}`,
    Accept: 'application/json',
    [WEB_STOREROOM_SURFACE_HEADER]: WEB_STOREROOM_SURFACE_VALUE,
  });
  if (isFirebaseEmulatorMode()) {
    headers['x-ih-portal-proof'] = String(process.env.REACT_APP_EMU_PORTAL_PROOF || 'ih-emu-portal-2746').trim();
    return headers;
  }
  Object.assign(headers, await getPortalAppCheckHeaders());
  return headers;
}

async function parseResponse(resp) {
  const raw = await resp.text().catch(() => '');
  if (!raw) return { payload: {}, raw: '' };
  try {
    return { payload: JSON.parse(raw), raw };
  } catch {
    return { payload: {}, raw };
  }
}

export function getCachedCarpentryFloorRuns() {
  return cacheGet(FLOOR_RUNS_CACHE_KEY);
}

export async function fetchCarpentryCatalog({ forceFresh = false } = {}) {
  const snap = await fetchSharedProductionPortalSnapshot({ forceFresh });
  return {
    ...buildCarpentryCatalogPayload(snap.assemblies, snap.setItems, snap.portalInputs),
    upholsteryProducts: listUpholsteryCatalogProducts(snap.assemblies),
    locations: snap.portalInputs?.locations || [],
  };
}

function shouldFallbackFromAdminError(message, status) {
  const msg = String(message || '').toLowerCase();
  if (status === 404) return true;
  return (
    msg.includes('unknown adminaction')
    || msg.includes('unknown op')
    || msg.includes('network error')
    || msg.includes('failed to fetch')
  );
}

async function postCarpentryCatalogDirect(body) {
  const user = getCurrentUser();
  if (!canManageCatalog(user)) {
    throw new Error('Catalog admin access required');
  }
  const op = String(body?.op || '').trim().toLowerCase();
  if (op === 'save-product') {
    await saveCarpentryProductSelection(
      db,
      body.assembly_id || body.assemblyId,
      body.selected !== false,
    );
    return { ok: true };
  }
  if (op === 'save-materials') {
    await saveCarpentryProductMaterials(
      db,
      body.assembly_id || body.assemblyId,
      body.materials,
    );
    return { ok: true };
  }
  if (op === 'list-floor-runs') {
    const result = await listCarpentryFloorRuns(db, { limit: body.limit });
    return { ok: true, ...result };
  }
  if (op === 'add-floor2-product') {
    const result = await addFloor1ProductToFloor2Local(db, {
      assemblyId: body.assembly_id || body.assemblyId,
      productQty: body.product_qty ?? body.productQty ?? body.quantity ?? 1,
      userId: user?.id || null,
    });
    return { ok: true, ...result };
  }
  if (op === 'add-floor1-product') {
    const result = await addFloor2ProductToFloor1Local(db, {
      assemblyId: body.assembly_id || body.assemblyId,
      productQty: body.product_qty ?? body.productQty ?? body.quantity ?? 1,
      userId: user?.id || null,
      ensureInventoryRow: body.ensure_inventory_row === true,
    });
    return { ok: true, ...result };
  }
  if (op === 'set-floor2-stock') {
    const result = await setFloor2ProductStockQtyLocal(db, {
      assemblyId: body.assembly_id || body.assemblyId,
      quantity: body.quantity ?? body.product_qty ?? body.productQty ?? 0,
    });
    return { ok: true, ...result };
  }
  if (op === 'receive-storeroom') {
    const result = await receiveStoreroomMaterial(db, body);
    return { ok: true, ...result };
  }
  if (op === 'create-storeroom-material') {
    const result = await createStoreroomMaterial(db, body);
    return { ok: true, ...result };
  }
  if (op === 'set-storeroom-stock') {
    const result = await setStoreroomMaterialStockQty(db, body);
    return { ok: true, ...result };
  }
  if (op === 'delete-storeroom-stock') {
    const result = await removeStoreroomMaterialStockAtLocation(db, body);
    return { ok: true, ...result };
  }
  if (op === 'update-storeroom-material') {
    const result = await updateStoreroomMaterial(db, body);
    return { ok: true, ...result };
  }
  throw new Error(`Unknown op: ${op || '(missing)'}`);
}

export async function postCarpentryCatalog(body) {
  const op = String(body?.op || '').trim().toLowerCase();
  if (op !== 'list-floor-runs' && op !== 'list' && op !== 'read-storeroom-photo') {
    invalidateProductionPortalSnapshotCache();
    cacheClear(FLOOR_RUNS_CACHE_KEY);
  }

  const protectedOp = PROTECTED_STOREROOM_OPS.has(op);

  let headers;
  try {
    headers = {
      'Content-Type': 'application/json',
      ...(await staffAuthHeaders()),
    };
  } catch (authErr) {
    if (protectedOp || isFirebaseEmulatorMode()) {
      throw authErr instanceof Error ? authErr : new Error('Sign in required to save storeroom stock');
    }
    return postCarpentryCatalogDirect(body);
  }

  const urls = [];
  if (isFirebaseEmulatorMode()) {
    const emu = emulatorApiBase();
    if (!emu) {
      throw new Error('Emulator API is not running (REACT_APP_EMU_API_BASE). Protected storeroom saves cannot use direct Firestore.');
    }
    urls.push(`${emu}/api/admin?adminAction=carpentry-catalog`);
  } else {
    urls.push(...uniqueUrls([
      apiUrl('/api/admin?adminAction=carpentry-catalog'),
      `${CANONICAL}/api/admin?adminAction=carpentry-catalog`,
    ]));
  }

  let lastErr = 'Save failed';
  for (const url of urls) {
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      });
      const { payload, raw } = await parseResponse(resp);
      if (resp.ok && payload?.ok !== false) return payload;
      lastErr = payload?.error || raw || `Save failed (${resp.status})`;
      if (protectedOp || isFirebaseEmulatorMode() || !shouldFallbackFromAdminError(lastErr, resp.status)) {
        throw new Error(lastErr);
      }
    } catch (netErr) {
      lastErr = netErr?.message || 'Network error';
      if (protectedOp || isFirebaseEmulatorMode() || !shouldFallbackFromAdminError(lastErr, 0)) {
        throw netErr instanceof Error ? netErr : new Error(lastErr);
      }
    }
  }

  if (protectedOp || isFirebaseEmulatorMode()) {
    throw new Error(lastErr || 'carpentry-catalog failed');
  }

  try {
    return await postCarpentryCatalogDirect(body);
  } catch (directErr) {
    throw new Error(directErr?.message || lastErr || 'carpentry-catalog failed');
  }
}

export async function fetchCarpentryProductionJobs({ activeOnly = false, limit = 150 } = {}) {
  try {
    return await postCarpentryCatalog({
      op: 'list-carpentry-jobs',
      active_only: activeOnly,
      limit,
    });
  } catch {
    return { ok: true, jobs: [], quote_orders: [] };
  }
}

export async function fetchProductionQuoteOrdersForRoute(route) {
  try {
    const headers = {
      'Content-Type': 'application/json',
      ...(await staffAuthHeaders()),
    };
    const resp = await fetch(apiUrl('/api/warehouse-mobile'), {
      method: 'POST',
      headers,
      body: JSON.stringify({ op: 'production-quotes-list', route }),
    });
    const { payload } = await parseResponse(resp);
    if (resp.ok && payload?.ok !== false) {
      return Array.isArray(payload?.rows) ? payload.rows : [];
    }
  } catch {
    // ignore
  }
  return [];
}

export async function fetchPaintingProductionJobs({ activeOnly = false, limit = 150 } = {}) {
  try {
    return await postCarpentryCatalog({
      op: 'list-painting-jobs',
      active_only: activeOnly,
      limit,
    });
  } catch {
    return { ok: true, jobs: [] };
  }
}

export async function fetchCarpentryFloorRuns({ forceFresh = false } = {}) {
  if (forceFresh) {
    cacheClear(FLOOR_RUNS_CACHE_KEY);
  }
  try {
    const result = await listCarpentryFloorRuns(db, { limit: 200 });
    const payload = { ok: true, ...result };
    cacheSet(FLOOR_RUNS_CACHE_KEY, payload, 60 * 1000);
    return payload;
  } catch {
    const payload = await postCarpentryCatalog({ op: 'list-floor-runs' });
    cacheSet(FLOOR_RUNS_CACHE_KEY, payload, 60 * 1000);
    return payload;
  }
}

export async function postAddFloor1ProductFromFloor2(assemblyId, productQty = 1) {
  invalidateProductionPortalSnapshotCache();
  cacheClear(FLOOR_RUNS_CACHE_KEY);
  try {
    const user = getCurrentUser();
    if (canManageCatalog(user)) {
      const result = await addFloor2ProductToFloor1Local(db, {
        assemblyId,
        productQty,
        userId: user?.id || null,
      });
      return { ok: true, ...result };
    }
  } catch {
    /* fallback to API */
  }
  return postCarpentryCatalog({
    op: 'add-floor1-product',
    assembly_id: assemblyId,
    product_qty: productQty,
  });
}

export async function postAddFloor2Product(assemblyId, productQty = 1) {
  invalidateProductionPortalSnapshotCache();
  cacheClear(FLOOR_RUNS_CACHE_KEY);
  try {
    const user = getCurrentUser();
    if (canManageCatalog(user)) {
      const result = await addFloor1ProductToFloor2Local(db, {
        assemblyId,
        productQty,
        userId: user?.id || null,
      });
      return { ok: true, ...result };
    }
  } catch {
    /* fallback to API */
  }
  return postCarpentryCatalog({
    op: 'add-floor2-product',
    assembly_id: assemblyId,
    product_qty: productQty,
  });
}

export async function postSetFloor2ProductStock(assemblyId, quantity) {
  invalidateProductionPortalSnapshotCache();
  cacheClear(FLOOR_RUNS_CACHE_KEY);
  try {
    const user = getCurrentUser();
    if (canManageCatalog(user)) {
      const result = await setFloor2ProductStockQtyLocal(db, {
        assemblyId,
        quantity,
      });
      return { ok: true, ...result };
    }
  } catch {
    /* fallback to API */
  }
  return postCarpentryCatalog({
    op: 'set-floor2-stock',
    assembly_id: assemblyId,
    quantity,
  });
}

const FARM_LIST_CACHE_KEY = 'farm:catalog-list:v2';
let farmListInFlight = null;

async function fetchFarmCatalogListFresh() {
  const headers = {
    'Content-Type': 'application/json',
    ...(await staffAuthHeaders()),
  };
  const resp = await fetch(apiUrl('/api/warehouse-mobile'), {
    method: 'POST',
    headers,
    body: JSON.stringify({ op: 'catalog-farm-list' }),
  });
  const { payload } = await parseResponse(resp);
  if (!resp.ok || payload?.ok === false) {
    throw new Error(payload?.error || `Farm catalog failed (${resp.status})`);
  }
  cacheSet(FARM_LIST_CACHE_KEY, payload, PORTAL_SWR_TTL_MS);
  return payload;
}

export function getCachedFarmCatalogList() {
  return cachePeek(FARM_LIST_CACHE_KEY);
}

export function invalidateFarmCatalogList() {
  farmListInFlight = null;
  cacheClear(FARM_LIST_CACHE_KEY);
}

export async function fetchFarmCatalogList({ forceFresh = false } = {}) {
  const peek = cachePeek(FARM_LIST_CACHE_KEY);
  if (!forceFresh && peek && cacheGet(FARM_LIST_CACHE_KEY)) return peek;
  if (farmListInFlight && !forceFresh) return farmListInFlight;
  farmListInFlight = fetchFarmCatalogListFresh().finally(() => {
    farmListInFlight = null;
  });
  if (!forceFresh && peek) {
    const raced = await Promise.race([
      farmListInFlight,
      new Promise((resolve) => { setTimeout(() => resolve(peek), 1600); }),
    ]);
    return raced || peek;
  }
  return farmListInFlight;
}

export async function postCreateFarmProduct({ name, sku, quantity, dim_length, dim_width, dim_height }) {
  invalidateProductionPortalSnapshotCache();
  return postCarpentryCatalog({
    op: 'create-farm-product',
    name,
    sku,
    quantity,
    dim_length,
    dim_width,
    dim_height,
  });
}

export async function postDuplicateFarmProduct(assemblyId) {
  const id = String(assemblyId || '').trim();
  if (!id) throw new Error('assembly_id is required.');
  invalidateProductionPortalSnapshotCache();
  cacheClear(FARM_LIST_CACHE_KEY);
  const headers = {
    'Content-Type': 'application/json',
    ...(await staffAuthHeaders()),
  };
  const resp = await fetch(apiUrl('/api/warehouse-mobile'), {
    method: 'POST',
    headers,
    body: JSON.stringify({
      op: 'catalog-farm-duplicate',
      assembly_id: id,
    }),
  });
  const { payload } = await parseResponse(resp);
  if (resp.ok && payload?.ok !== false) {
    return {
      ok: true,
      assembly_id: payload?.assembly_id,
      family_sku: payload?.family_sku,
      assembly: payload?.assembly || null,
    };
  }
  throw new Error(payload?.error || `Duplicate farm product failed (${resp.status})`);
}

export async function postSetFarmDeliveryRoutes(assemblyId, routes) {
  const id = String(assemblyId || '').trim();
  if (!id) throw new Error('assembly_id is required.');
  const headers = {
    'Content-Type': 'application/json',
    ...(await staffAuthHeaders()),
  };
  const resp = await fetch(apiUrl('/api/warehouse-mobile'), {
    method: 'POST',
    headers,
    body: JSON.stringify({
      op: 'catalog-farm-set-delivery-routes',
      assembly_id: id,
      farm_delivery_routes: routes,
    }),
  });
  const { payload } = await parseResponse(resp);
  if (resp.ok && payload?.ok !== false) {
    cacheClear(FARM_LIST_CACHE_KEY);
    return {
      ok: true,
      assembly_id: id,
      farm_delivery_routes: payload?.farm_delivery_routes || routes,
      metadata: payload?.metadata || null,
    };
  }
  throw new Error(payload?.error || `Farm routes save failed (${resp.status})`);
}

export async function postSetFarmWarehouseFootprint({ locationId, lengthM, widthM, heightM, excludedM3 }) {
  const id = String(locationId || '').trim();
  if (!id) throw new Error('location_id is required.');
  const headers = {
    'Content-Type': 'application/json',
    ...(await staffAuthHeaders()),
  };
  const resp = await fetch(apiUrl('/api/warehouse-mobile'), {
    method: 'POST',
    headers,
    body: JSON.stringify({
      op: 'catalog-farm-set-warehouse-footprint',
      location_id: id,
      length_m: lengthM,
      width_m: widthM,
      height_m: heightM,
      excluded_m3: excludedM3,
    }),
  });
  const { payload } = await parseResponse(resp);
  if (resp.ok && payload?.ok !== false) {
    cacheClear(FARM_LIST_CACHE_KEY);
    return {
      ok: true,
      location_id: id,
      metadata: payload?.metadata || null,
    };
  }
  throw new Error(payload?.error || `Warehouse size save failed (${resp.status})`);
}

export async function postSetFarmProductName(assemblyId, name) {
  const trimmed = String(name || '').trim();
  if (!trimmed) throw new Error('Product name cannot be empty.');
  const id = String(assemblyId || '').trim();
  if (!id) throw new Error('assembly_id is required.');
  try {
    const { patchWarehouseAssemblyFields } = await import('./warehouseCatalog.js');
    const patch = await patchWarehouseAssemblyFields(id, { name: trimmed });
    return { ok: true, assembly_id: id, name: patch.name || trimmed };
  } catch (localErr) {
    const headers = {
      'Content-Type': 'application/json',
      ...(await staffAuthHeaders()),
    };
    const resp = await fetch(apiUrl('/api/warehouse-mobile'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        op: 'catalog-farm-update-name',
        assembly_id: id,
        name: trimmed,
      }),
    });
    const { payload } = await parseResponse(resp);
    const apiErr = String(payload?.error || '');
    if (resp.ok && payload?.ok !== false) {
      return { ok: true, assembly_id: id, name: payload?.name || trimmed, ...payload };
    }
    if (/unknown op/i.test(apiErr)) {
      throw new Error(localErr?.message || 'Failed to save product name');
    }
    throw new Error(apiErr || localErr?.message || `Farm name save failed (${resp.status})`);
  }
}

export async function postSetFarmProductStock(assemblyId, quantity, locationId) {
  invalidateProductionPortalSnapshotCache();
  try {
    const user = getCurrentUser();
    if (canManageCatalog(user)) {
      const result = await setFarmProductStockQtyLocal(db, {
        assemblyId,
        quantity,
        locationId,
      });
      return { ok: true, ...result };
    }
  } catch {
    /* fallback to API */
  }
  return postCarpentryCatalog({
    op: 'set-farm-stock',
    assembly_id: assemblyId,
    quantity,
    location_id: locationId,
  });
}

export async function postStoreroomLookupSku(familySku) {
  const sku = String(familySku || '').trim();
  if (!sku) return { ok: true, found: false };
  return postCarpentryCatalog({ op: 'lookup-storeroom-sku', family_sku: sku });
}

export async function postStoreroomCreate(body) {
  try {
    return await postCarpentryCatalog({ op: 'create-storeroom-material', ...body });
  } catch (err) {
    const msg = String(err?.message || '');
    if (/already used/i.test(msg) && canManageCatalog(getCurrentUser())) {
      try {
        return await postCarpentryCatalogDirect({ op: 'create-storeroom-material', ...body });
      } catch (directErr) {
        throw new Error(directErr?.message || msg);
      }
    }
    throw err;
  }
}

export async function postStoreroomSetStock(body) {
  return postCarpentryCatalog({ op: 'set-storeroom-stock', ...body });
}

export async function postStoreroomDeleteStock(body) {
  invalidateProductionPortalSnapshotCache();
  return postCarpentryCatalog({ op: 'delete-storeroom-stock', ...body });
}

export async function postStoreroomUpdateMaterial(body) {
  invalidateProductionPortalSnapshotCache();
  return postCarpentryCatalog({ op: 'update-storeroom-material', ...body });
}

/** @deprecated Prefer postStoreroomCreate */
export async function postStoreroomReceive(body) {
  return postCarpentryCatalog({ op: 'receive-storeroom', ...body });
}
