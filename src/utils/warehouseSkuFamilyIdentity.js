import { isFarmCatalogAssembly } from './farmWarehouseCatalogView.js';
import { normalizeWarehouseProductSku, normalizeWarehouseSkuKey } from './warehouseScanResolver.js';
import { mergeWarehouseFloor2WipImageMetadata } from './warehouseFloor2WipImage.js';
import { warehouseAssemblyFloor2WipImageUrl } from './warehouseFloor2WipImage.js';

/** Fields kept in sync across farm + floor assemblies that share family_sku. */
export const WAREHOUSE_SKU_FAMILY_IDENTITY_KEYS = Object.freeze([
  'name',
  'category_id',
  'units_per_carton',
]);

export function assembliesWithMatchingSkuFromList(assemblies, sku) {
  const key = normalizeWarehouseSkuKey(sku);
  if (!key) return [];
  return (assemblies || []).filter(
    (row) => row?.id && normalizeWarehouseSkuKey(row.family_sku) === key,
  );
}

/** Prefer farm catalog row for name / dims / category when the SKU exists on farm. */
export function pickSkuFamilyIdentitySource(peers) {
  const list = (peers || []).filter((row) => row?.id);
  if (!list.length) return null;
  const farmPeers = list.filter((row) => isFarmCatalogAssembly(row));
  if (farmPeers.length) return farmPeers[0];
  const warehousePeers = list.filter((row) => !isFarmCatalogAssembly(row));
  const pool = warehousePeers.length ? warehousePeers : list;
  const withWip = pool.find((row) => warehouseAssemblyFloor2WipImageUrl(row));
  return withWip || pool[0] || list[0];
}

/** Floor 2 / farm photo source — farm photo first, never Floor 1 catalog image_url. */
export function resolveSkuFamilyFloor2ImageAssembly(assembly, allAssemblies) {
  const peers = assembliesWithMatchingSkuFromList(allAssemblies, assembly?.family_sku);
  if (!peers.length) return assembly || null;
  const farmPeers = peers.filter((row) => isFarmCatalogAssembly(row));
  const farmWithPhoto = farmPeers.find((row) => (
    warehouseAssemblyFloor2WipImageUrl(row) || String(row.image_url || '').trim()
  ));
  if (farmWithPhoto) return farmWithPhoto;
  const warehousePeers = peers.filter((row) => !isFarmCatalogAssembly(row));
  const withWip = warehousePeers.find((row) => warehouseAssemblyFloor2WipImageUrl(row));
  if (withWip) return withWip;
  if (farmPeers.length) return farmPeers[0];
  return warehousePeers[0] || assembly;
}

export function warehouseSkuFamilyFloor2ImageUrl(assembly, allAssemblies) {
  const peers = assembliesWithMatchingSkuFromList(allAssemblies, assembly?.family_sku);
  const source = resolveSkuFamilyFloor2ImageAssembly(assembly, allAssemblies || peers);
  if (!source) return '';
  const wip = warehouseAssemblyFloor2WipImageUrl(source);
  if (wip) return wip;
  if (isFarmCatalogAssembly(source)) return String(source.image_url || '').trim();
  return '';
}

/** Overlay shared identity from SKU family for list display (keeps row id / farm metadata). */
export function overlaySkuFamilyIdentity(assembly, allAssemblies) {
  if (!assembly?.id) return assembly;
  const peers = assembliesWithMatchingSkuFromList(allAssemblies, assembly.family_sku);
  if (peers.length <= 1) return assembly;
  const sameCatalog = peers.filter(
    (row) => isFarmCatalogAssembly(row) === isFarmCatalogAssembly(assembly),
  );
  const source = pickSkuFamilyIdentitySource(sameCatalog.length ? sameCatalog : peers);
  if (!source) return assembly;
  return {
    ...assembly,
    name: source.name ?? assembly.name,
    category_id: source.category_id ?? assembly.category_id,
    units_per_carton: source.units_per_carton ?? assembly.units_per_carton,
    image_url: source.image_url || assembly.image_url,
    thumbnail_url: source.thumbnail_url || assembly.thumbnail_url,
  };
}

export function pickSkuFamilyIdentityPatch(patch) {
  const out = {};
  if (!patch || typeof patch !== 'object') return out;
  WAREHOUSE_SKU_FAMILY_IDENTITY_KEYS.forEach((key) => {
    if (Object.prototype.hasOwnProperty.call(patch, key)) out[key] = patch[key];
  });
  return out;
}

/** Push name/category/dims to every assembly row with the same family_sku. */
export async function syncWarehouseSkuFamilyIdentityRows(sb, originAssemblyId, patch) {
  const identityPatch = pickSkuFamilyIdentityPatch(patch);
  if (!Object.keys(identityPatch).length || !sb) return { synced: 0 };
  const originId = String(originAssemblyId || '').trim();
  if (!originId) return { synced: 0 };

  const { data: origin, error } = await sb
    .from('warehouse_assemblies')
    .select('family_sku')
    .eq('id', originId)
    .maybeSingle();
  if (error) throw new Error(error.message || 'Failed to load product for SKU family sync');
  const familySku = normalizeWarehouseProductSku(origin?.family_sku);
  if (!familySku) return { synced: 0 };

  const { data: peers, error: peerErr } = await sb
    .from('warehouse_assemblies')
    .select('id')
    .eq('family_sku', familySku);
  if (peerErr) throw new Error(peerErr.message || 'Failed to load SKU family peers');
  const peerIds = (peers || [])
    .map((row) => String(row.id || '').trim())
    .filter((id) => id && id !== originId);
  if (!peerIds.length) return { synced: 0 };

  const syncPatch = { ...identityPatch, updated_at: new Date().toISOString() };
  const { error: updErr } = await sb
    .from('warehouse_assemblies')
    .update(syncPatch)
    .in('id', peerIds);
  if (updErr) throw new Error(updErr.message || 'Failed to sync product details across SKU family');
  return { synced: peerIds.length };
}

/** Copy Floor 2 WIP image metadata to all rows sharing family_sku. */
export async function syncWarehouseSkuFamilyFloor2WipImage(sb, originAssemblyId, imageUrl) {
  const originId = String(originAssemblyId || '').trim();
  if (!originId || !sb) return { synced: 0 };
  const { data: origin, error } = await sb
    .from('warehouse_assemblies')
    .select('family_sku, metadata')
    .eq('id', originId)
    .maybeSingle();
  if (error) throw new Error(error.message || 'Failed to load product for image sync');
  const familySku = normalizeWarehouseProductSku(origin?.family_sku);
  if (!familySku) return { synced: 0 };

  const { data: peers, error: peerErr } = await sb
    .from('warehouse_assemblies')
    .select('id, metadata')
    .eq('family_sku', familySku);
  if (peerErr) throw new Error(peerErr.message || 'Failed to load SKU family peers');
  const now = new Date().toISOString();
  let synced = 0;
  for (const row of peers || []) {
    if (String(row.id) === originId) continue;
    const metadata = mergeWarehouseFloor2WipImageMetadata(row.metadata, imageUrl);
    const { error: updErr } = await sb
      .from('warehouse_assemblies')
      .update({ metadata, updated_at: now })
      .eq('id', row.id);
    if (updErr) throw new Error(updErr.message || 'Failed to sync Floor 2 image across SKU family');
    synced += 1;
  }
  return { synced };
}