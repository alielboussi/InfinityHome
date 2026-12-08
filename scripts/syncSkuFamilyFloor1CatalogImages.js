#!/usr/bin/env node
/**
 * Copy existing Floor 1 catalog photos to every warehouse row with the same SKU (never WIP).
 *   node scripts/syncSkuFamilyFloor1CatalogImages.js CKKEXM5T2Z65S33H XF8TMYYJORZP4JQW
 *   node scripts/syncSkuFamilyFloor1CatalogImages.js --all-missing
 */
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '..', '.env.local') });
dotenv.config({ path: path.join(__dirname, '..', '.env') });

import { getDataClient } from '../server/lib/getDataClient.js';
import { normalizeWarehouseProductSku, normalizeWarehouseSkuKey } from '../src/utils/warehouseScanResolver.js';
import { isFarmCatalogAssembly } from '../src/utils/farmWarehouseCatalogView.js';
import {
  pickSkuFamilyFloor1CatalogImageSource,
  readWarehouseFloor1DisplayImageUrl,
} from '../src/utils/warehouseFloor1CatalogImage.js';

async function backfillSku(sb, skuKey, assemblies) {
  const peers = (assemblies || []).filter(
    (row) => row?.id && normalizeWarehouseSkuKey(row.family_sku) === skuKey,
  );
  if (!peers.length) {
    console.log(`[skip] no rows for SKU key ${skuKey}`);
    return 0;
  }
  const pick = pickSkuFamilyFloor1CatalogImageSource(peers);
  if (!pick?.url) {
    console.log(`[skip] no catalog/WIP image for SKU key ${skuKey}`);
    return 0;
  }
  const now = new Date().toISOString();
  let updated = 0;
  for (const row of peers) {
    if (isFarmCatalogAssembly(row)) continue;
    if (readWarehouseFloor1DisplayImageUrl(row)) continue;
    const { error } = await sb.from('warehouse_assemblies').update({
      image_url: pick.url,
      updated_at: now,
    }).eq('id', row.id);
    if (error) throw new Error(error.message || `Failed to update ${row.id}`);
    console.log(`[ok] ${row.id} ${row.name} <= ${pick.sourceId}`);
    updated += 1;
  }
  return updated;
}

async function main() {
  const args = process.argv.slice(2);
  const allMissing = args.includes('--all-missing');
  const skus = args.filter((a) => !a.startsWith('--')).map((s) => normalizeWarehouseProductSku(s)).filter(Boolean);
  const db = getDataClient();
  const { data: assemblies, error } = await db
    .from('warehouse_assemblies')
    .select('id, name, family_sku, image_url, thumbnail_url, metadata');
  if (error) throw new Error(error.message || 'Failed to load assemblies');

  let keys = skus.map((s) => normalizeWarehouseSkuKey(s)).filter(Boolean);
  if (allMissing) {
    const seen = new Set();
    (assemblies || []).forEach((row) => {
      const k = normalizeWarehouseSkuKey(row.family_sku);
      if (k) seen.add(k);
    });
    keys = [...seen];
  }
  if (!keys.length) {
    console.error('Usage: node scripts/syncSkuFamilyFloor1CatalogImages.js <SKU>... | --all-missing');
    process.exit(1);
  }

  let total = 0;
  for (const key of keys) {
    total += await backfillSku(db, key, assemblies);
  }
  console.log(`[done] updated ${total} row(s)`);
}

main().catch((err) => {
  console.error('[syncSkuFamilyFloor1CatalogImages:fail]', err?.message || err);
  process.exit(1);
});