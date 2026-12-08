#!/usr/bin/env node
/**
 * Ensure a farm catalog product has a matching Floor 2 warehouse row at qty 0.
 * Run: node scripts/ensureFarmProductFloor2Mirror.js XF8TMYYJORZP4JQW
 * Or:  node scripts/ensureFarmProductFloor2Mirror.js --all-farm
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
import { ensureWarehouseFloor2FromFarmCatalogCreate } from '../src/utils/carpentryCatalogMutations.js';

async function mirrorForFarmAssembly(db, farmAsm) {
  const result = await ensureWarehouseFloor2FromFarmCatalogCreate(db, {
    farmAssemblyId: farmAsm.id,
    familySku: farmAsm.family_sku,
  });
  if (result?.skipped === 'factory_set_component') {
    console.log(
      `skip sku=${farmAsm.family_sku} (factory set component — no Floor 2 mirror) warehouse_id=${result?.warehouse_assembly_id}`,
    );
    return result;
  }
  console.log(
    `ok sku=${farmAsm.family_sku} farm_id=${farmAsm.id} warehouse_id=${result?.warehouse_assembly_id} floor2_loc=${result?.floor2_location_id}`,
  );
  return result;
}

async function main() {
  const arg = String(process.argv[2] || '').trim();
  if (!arg) {
    console.error('Usage: node scripts/ensureFarmProductFloor2Mirror.js <SKU> | --all-farm');
    process.exit(1);
  }
  const db = getDataClient();
  const { data: rows, error } = await db.from('warehouse_assemblies').select('id, name, family_sku, metadata');
  if (error) throw new Error(error.message || 'Failed to load assemblies');

  if (arg === '--all-farm') {
    const farmRows = (rows || []).filter((r) => isFarmCatalogAssembly(r));
    if (!farmRows.length) {
      console.log('No farm catalog products found.');
      return;
    }
    for (const farmAsm of farmRows) {
      await mirrorForFarmAssembly(db, farmAsm);
    }
    return;
  }

  const sku = normalizeWarehouseProductSku(arg);
  const key = normalizeWarehouseSkuKey(sku);
  const farmAsm = (rows || []).find((r) => {
    if (!isFarmCatalogAssembly(r)) return false;
    return normalizeWarehouseSkuKey(r.family_sku) === key;
  });
  if (!farmAsm) {
  const near = (rows || []).find((r) => {
    if (!isFarmCatalogAssembly(r)) return false;
    return String(r.family_sku || '').toUpperCase().includes(key.slice(0, 8));
  });
    throw new Error(
      near
        ? `No farm product for SKU ${sku}. Did you mean ${near.family_sku}?`
        : `No farm catalog product found for SKU ${sku}.`,
    );
  }
  await mirrorForFarmAssembly(db, farmAsm);
}

main().catch((err) => {
  console.error('[ensureFarmProductFloor2Mirror:fail]', err?.message || err);
  process.exit(1);
});