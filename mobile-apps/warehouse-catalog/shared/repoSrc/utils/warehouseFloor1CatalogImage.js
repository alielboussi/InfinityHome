import { firebasePublicUrlForObject, rewriteLegacyStorageUrl } from './storageImageUrl.js';
import {
  expandWarehouseSkuMatchKeys,
  normalizeWarehouseProductSku,
  normalizeWarehouseSkuKey,
} from './warehouseScanResolver.js';
import { readWarehouseFloor2WipImageUrl } from './warehouseFloor2WipImage.js';
import { parseCarpentryMeta } from './carpentryCatalogView.js';

function assembliesWithMatchingSkuFromList(assemblies, sku) {
  const key = normalizeWarehouseSkuKey(sku);
  if (!key) return [];
  return (assemblies || []).filter(
    (row) => row?.id && normalizeWarehouseSkuKey(row.family_sku) === key,
  );
}

function isFarmCatalogRow(assembly) {
  const meta = assembly?.metadata && typeof assembly.metadata === 'object' ? assembly.metadata : {};
  return meta.farm_catalog === true || meta.farm_warehouse_product === true;
}

/** Floor 2 WIP must never render as Floor 1 catalog (including mistaken image_url copies). */
export function isFloor2WipStoragePath(url) {
  return /floor2-wip|floor2_wip/i.test(String(url || ''));
}

/** Finished product photo paths (production catalog or warehouse assembly main-*). */
export function isFloor1CatalogStoragePath(url) {
  const u = String(url || '').trim();
  if (!u || isFloor2WipStoragePath(u)) return false;
  if (u.includes('warehouse-production-products/') && u.includes('/catalog-')) return true;
  if (u.includes('warehouse-assemblies/') && /\/main-\d+\./i.test(u)) return true;
  return false;
}

function rewriteCatalogUrl(url) {
  const trimmed = String(url || '').trim();
  if (!trimmed) return '';
  return rewriteLegacyStorageUrl(trimmed, { bucket: 'productimages' }) || trimmed;
}

const FLOOR1_CATALOG_OBJECT_PATH_META = 'floor1_production_catalog_object_path';
const FLOOR1_CATALOG_URL_META = 'floor1_production_catalog_url';

/** Finished catalog URL stamped on metadata (survives mistaken WIP on image_url). */
export function readFloor1ProductionCatalogUrlFromMetadata(assembly) {
  const meta = assembly?.metadata;
  if (!meta || typeof meta !== 'object') return '';
  const stored = String(meta[FLOOR1_CATALOG_URL_META] || '').trim();
  if (stored && !isFloor2WipStoragePath(stored)) {
    if (isFloor1CatalogStoragePath(stored) || /firebasestorage/i.test(stored)) {
      return rewriteCatalogUrl(stored);
    }
  }
  const objectPath = String(meta[FLOOR1_CATALOG_OBJECT_PATH_META] || '').trim();
  if (objectPath && !isFloor2WipStoragePath(objectPath)) {
    return firebasePublicUrlForObject('productimages', objectPath) || '';
  }
  return '';
}

/** Prefer explicit Floor 1 catalog URLs on image_url (not WIP). */
export function floor1CatalogUrlFromRow(assembly) {
  if (!assembly?.id) return '';
  const fromMeta = readFloor1ProductionCatalogUrlFromMetadata(assembly);
  if (fromMeta) return fromMeta;
  const raw = String(assembly?.image_url || '').trim();
  if (raw && isFloor1CatalogStoragePath(raw)) return rewriteCatalogUrl(raw);
  const catalog = readFloor1CatalogImageUrl(assembly);
  if (catalog) return catalog;
  if (isFarmCatalogRow(assembly)) return '';
  if (raw && !isFloor2WipStoragePath(raw)) return rewriteCatalogUrl(raw);
  return '';
}

/** Floor 1 catalog photo only (assembly.image_url). Never Floor 2 WIP metadata or shared URLs. */
export function readFloor1CatalogImageUrl(assembly) {
  const url = String(assembly?.image_url || '').trim();
  if (!url || isFloor2WipStoragePath(url)) return '';
  const wip = readWarehouseFloor2WipImageUrl(assembly);
  if (wip && String(wip).trim() === url && !parseCarpentryMeta(assembly)?.selected) {
    return '';
  }
  return rewriteLegacyStorageUrl(url, { bucket: 'productimages' }) || url;
}

/**
 * Warehouse Floor 1 list / set components — catalog image_url including rows where
 * image_url was saved before carpentry selection (readFloor1CatalogImageUrl would hide).
 */
export function readWarehouseFloor1DisplayImageUrl(assembly) {
  const fromCatalog = floor1CatalogUrlFromRow(assembly);
  if (fromCatalog) return fromCatalog;
  if (isFarmCatalogRow(assembly)) return '';
  const thumb = String(assembly?.thumbnail_url || '').trim();
  if (thumb && !isFloor2WipStoragePath(thumb)) return rewriteCatalogUrl(thumb);
  return '';
}

/** Best Floor 1 photo for one assembly: row, SKU family, then legacy cover fields. */
export function resolveFloor1CatalogImageUrlForAssembly(assembly, allAssemblies = []) {
  if (!assembly?.id) return '';
  const direct = readWarehouseFloor1DisplayImageUrl(assembly);
  if (direct) return direct;
  const peers = assembliesWithMatchingSkuFromList(allAssemblies || [], assembly.family_sku);
  for (const row of peers) {
    const url = readWarehouseFloor1DisplayImageUrl(row);
    if (url) return url;
  }
  const bySku = buildWarehouseFloor1DisplayImageLookupBySku(allAssemblies || []);
  const sku = normalizeWarehouseProductSku(assembly.family_sku);
  for (const key of expandWarehouseSkuMatchKeys(sku)) {
    const hit = bySku.get(String(key).trim());
    if (hit) return hit;
  }
  if (sku) {
    const hit = bySku.get(sku);
    if (hit) return hit;
  }
  for (const field of ['cover_image_url', 'photo_url']) {
    for (const row of peers.length ? peers : [assembly]) {
      const url = String(row?.[field] || '').trim();
      if (url) return rewriteLegacyStorageUrl(url, { bucket: 'productimages' }) || url;
    }
  }
  return '';
}

export function buildWarehouseFloor1DisplayImageLookupBySku(assemblies = []) {
  const bySku = new Map();
  (assemblies || []).forEach((row) => {
    const url = readWarehouseFloor1DisplayImageUrl(row);
    if (!url) return;
    const keys = expandWarehouseSkuMatchKeys(row?.family_sku || '');
    if (keys.size === 0) {
      const k = normalizeWarehouseSkuKey(normalizeWarehouseProductSku(row?.family_sku || ''));
      if (k) keys.add(k);
    }
    keys.forEach((key) => {
      const k = String(key || '').trim();
      if (k && !bySku.has(k)) bySku.set(k, url);
    });
  });
  return bySku;
}

/** Pick a catalog image_url from any same-SKU warehouse row (for upload sync + backfill). */
export function pickSkuFamilyFloor1CatalogImageSource(peers = []) {
  const list = (peers || []).filter((row) => row?.id);
  for (const row of list) {
    if (isFarmCatalogRow(row)) continue;
    const url = floor1CatalogUrlFromRow(row);
    if (url) return { url, sourceId: row.id };
  }
  for (const row of list) {
    const url = readWarehouseFloor1DisplayImageUrl(row);
    if (url) return { url, sourceId: row.id };
  }
  return null;
}

const ASSEMBLIES_TABLE = 'warehouse_assemblies';

/** After a Floor 1 upload, copy catalog image_url to every warehouse row with the same SKU. */
export async function syncWarehouseSkuFamilyFloor1CatalogImage(sb, originAssemblyId, imageUrl) {
  const id = String(originAssemblyId || '').trim();
  const url = String(imageUrl || '').trim();
  if (!id || !url || !sb) return { updated: 0 };
  const { data: origin, error } = await sb
    .from(ASSEMBLIES_TABLE)
    .select('id, family_sku')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(error.message || 'Failed to load product for image sync');
  const skuKey = normalizeWarehouseSkuKey(origin?.family_sku);
  if (!skuKey) return { updated: 0 };
  const { data: rows, error: listErr } = await sb
    .from(ASSEMBLIES_TABLE)
    .select('id, family_sku, metadata, image_url');
  if (listErr) throw new Error(listErr.message || 'Failed to list catalog for image sync');
  const peers = (rows || []).filter(
    (row) => row?.id && normalizeWarehouseSkuKey(row.family_sku) === skuKey,
  );
  const now = new Date().toISOString();
  let updated = 0;
  for (const row of peers) {
    if (isFarmCatalogRow(row)) continue;
    if (String(row.id) === id) continue;
    if (String(row.image_url || '').trim()) continue;
    const { error: updErr } = await sb.from(ASSEMBLIES_TABLE).update({
      image_url: url,
      updated_at: now,
    }).eq('id', row.id);
    if (updErr) throw new Error(updErr.message || 'Failed to sync catalog image across SKU');
    updated += 1;
  }
  return { updated };
}

export function buildFloor1CatalogImageLookupBySku(assemblies = []) {
  const bySku = new Map();
  (assemblies || []).forEach((row) => {
    const url = readFloor1CatalogImageUrl(row);
    if (!url) return;
    const keys = expandWarehouseSkuMatchKeys(row?.family_sku || '');
    if (keys.size === 0) {
      const k = normalizeWarehouseSkuKey(normalizeWarehouseProductSku(row?.family_sku || ''));
      if (k) keys.add(k);
    }
    keys.forEach((key) => {
      const k = String(key || '').trim();
      if (k && !bySku.has(k)) bySku.set(k, url);
    });
  });
  return bySku;
}

/** Kitwe / retail display — same SKU uses Floor 1 catalog image when the row has no image_url. */
export function resolveKitweFloor1CatalogImageUrl(row, floor1BySku = null) {
  const direct = readFloor1CatalogImageUrl(row);
  if (direct) return direct;
  const sku = normalizeWarehouseProductSku(row?.family_sku || '');
  if (!sku || !floor1BySku) return '';
  for (const key of expandWarehouseSkuMatchKeys(sku)) {
    const hit = floor1BySku.get(String(key).trim());
    if (hit) return hit;
  }
  return floor1BySku.get(sku) || '';
}