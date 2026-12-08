#!/usr/bin/env node
/**
 * Restore Scarla Floor 1 finished catalog photos from legacy production Storage folders
 * (warehouse-production-products/{legacyAssemblyId}/catalog-*.jpg).
 *
 *   node scripts/restoreScarlaFloor1CatalogImages.js
 */
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '..', '.env.local') });
dotenv.config({ path: path.join(__dirname, '..', '.env') });
process.env.FIREBASE_STORAGE_BUCKET = process.env.FIREBASE_STORAGE_BUCKET
  || process.env.REACT_APP_FIREBASE_STORAGE_BUCKET;

import { getDataClient } from '../server/lib/getDataClient.js';
import { productionCatalogPublicUrl } from '../server/lib/warehouseFloor1LegacyCatalogStorage.js';
import { firebaseStoragePublicUrl } from '../server/lib/firebaseStorage.js';
import { normalizeWarehouseSkuKey } from '../src/utils/warehouseScanResolver.js';
import { syncWarehouseSkuFamilyFloor1CatalogImage } from '../src/utils/warehouseFloor1CatalogImage.js';

const SCARLA_FLOOR1 = [
  {
    sku: 'CKKEXM5T2Z65S33H',
    legacyAssemblyId: '74dcf0d8-8a76-4bfe-8dca-4d8a04d18427',
    catalogFile: 'catalog-1793801747081.jpg',
    wipStoragePath: 'warehouse-assemblies/74dcf0d8-8a76-4bfe-8dca-4d8a04d18427/floor2-wip/main-1796721435622.jpg',
  },
  {
    sku: 'XF8TMYYJORZP4JQW',
    legacyAssemblyId: '60b27cce-a6c6-413d-a737-2ab47058bc6f',
    catalogFile: 'catalog-1793799997048.jpg',
    wipStoragePath: '',
  },
  {
    sku: 'MHLA1RWNPGUWEN83',
    legacyAssemblyId: '3f6e82ff-ed78-4c4c-9dd5-289150d0007f',
    catalogFile: 'catalog-1793801729733.jpg',
    wipStoragePath: 'warehouse-assemblies/3f6e82ff-ed78-4c4c-9dd5-289150d0007f/floor2-wip/main-1796721718938.jpg',
  },
];

function wipPublicUrl(objectPath) {
  return firebaseStoragePublicUrl('productimages', objectPath);
}

async function main() {
  const db = getDataClient();
  const { data: assemblies, error } = await db
    .from('warehouse_assemblies')
    .select('id, name, family_sku, image_url, metadata');
  if (error) throw new Error(error.message || 'Failed to load assemblies');

  for (const def of SCARLA_FLOOR1) {
    const key = normalizeWarehouseSkuKey(def.sku);
    const catalogUrl = await productionCatalogPublicUrl(def.legacyAssemblyId, def.catalogFile);
    if (!catalogUrl) throw new Error(`Missing catalog file for ${def.sku}`);
    const wipUrl = def.wipStoragePath ? wipPublicUrl(def.wipStoragePath) : '';

    const peers = (assemblies || []).filter(
      (row) => row?.id && normalizeWarehouseSkuKey(row.family_sku) === key,
    );
    const warehousePeers = peers.filter((row) => {
      const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
      return meta.farm_catalog !== true && meta.farm_warehouse_product !== true;
    });
    const primary = warehousePeers.find((row) => String(row.id).includes('-'))
      || warehousePeers[0];
    if (!primary) {
      console.warn(`[skip] no warehouse row for ${def.sku}`);
      continue;
    }

    const now = new Date().toISOString();
    for (const row of warehousePeers) {
      const meta = row.metadata && typeof row.metadata === 'object' ? { ...row.metadata } : {};
      meta.floor1_production_catalog_source_id = def.legacyAssemblyId;
      meta.floor1_production_catalog_object_path = `warehouse-production-products/${def.legacyAssemblyId}/${def.catalogFile}`;
      meta.floor1_production_catalog_url = catalogUrl;
      if (wipUrl && !meta.floor2_wip_image_url) {
        meta.floor2_wip_image_url = wipUrl;
      }
      const { error: updErr } = await db.from('warehouse_assemblies').update({
        image_url: catalogUrl,
        metadata: meta,
        updated_at: now,
      }).eq('id', row.id);
      if (updErr) throw new Error(updErr.message || `Failed to update ${row.id}`);
      console.log(`[ok] ${row.name} (${row.id}) catalog <= ${def.catalogFile}`);
    }
    await syncWarehouseSkuFamilyFloor1CatalogImage(db, primary.id, catalogUrl);
  }
  console.log('[done] Scarla Floor 1 catalog images restored');
}

main().catch((err) => {
  console.error('[restoreScarlaFloor1CatalogImages:fail]', err?.message || err);
  process.exit(1);
});