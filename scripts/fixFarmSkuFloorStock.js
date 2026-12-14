#!/usr/bin/env node
/**
 * Farm-catalog rows must not hold stock on Factory Floor 1 / Floor 2 — only at farm-group homes.
 * Ensures floor2 delivery route + warehouse Floor 2 mirror for listed SKUs.
 *
 *   node scripts/fixFarmSkuFloorStock.js CKKEXM5T2Z65S33H MHLA1RWNPGUWEN83
 */
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '..', '.env.local') });
dotenv.config({ path: path.join(__dirname, '..', '.env') });

import { getDataClient } from '../server/lib/getDataClient.js';
import { WAREHOUSE_FACTORY_LOCATION_ID } from '../src/constants/warehouseShowroomLocations.js';
import { resolveWarehouseFloor2Location } from '../src/constants/warehouseFloorLocations.js';
import { normalizeWarehouseProductSku, normalizeWarehouseSkuKey } from '../src/utils/warehouseScanResolver.js';
import { isFarmCatalogAssembly } from '../src/utils/farmWarehouseCatalogView.js';
import { readFarmDeliveryRoutes } from '../src/utils/farmDeliveryRoutes.js';
import { ensureWarehouseFloor2FromFarmCatalogCreate } from '../src/utils/carpentryCatalogMutations.js';

async function main() {
  const skus = process.argv.slice(2).map((s) => normalizeWarehouseProductSku(s)).filter(Boolean);
  if (!skus.length) {
    console.error('Usage: node scripts/fixFarmSkuFloorStock.js <SKU> [SKU...]');
    process.exit(1);
  }
  const db = getDataClient();
  const { data: locRows } = await db.from('locations').select('id, name');
  const floor2Id = String(resolveWarehouseFloor2Location(locRows || [])?.id || '');
  const factoryId = String(WAREHOUSE_FACTORY_LOCATION_ID);
  const floorIds = new Set([factoryId, floor2Id].filter(Boolean));

  const { data: assemblies, error } = await db.from('warehouse_assemblies').select('id, name, family_sku, metadata');
  if (error) throw new Error(error.message || 'Failed to load assemblies');

  for (const sku of skus) {
    const key = normalizeWarehouseSkuKey(sku);
    const farmAsm = (assemblies || []).find((r) => {
      if (!isFarmCatalogAssembly(r)) return false;
      return normalizeWarehouseSkuKey(r.family_sku) === key;
    });
    if (!farmAsm?.id) {
      console.warn(`skip ${sku}: no farm catalog row`);
      continue;
    }

    const routes = readFarmDeliveryRoutes(farmAsm);
    if (!routes.includes('floor2')) {
      const meta = farmAsm.metadata && typeof farmAsm.metadata === 'object' ? { ...farmAsm.metadata } : {};
      meta.farm_delivery_routes = [...new Set([...routes, 'floor2'])];
      const { error: upErr } = await db.from('warehouse_assemblies').update({
        metadata: meta,
        updated_at: new Date().toISOString(),
      }).eq('id', farmAsm.id);
      if (upErr) throw new Error(upErr.message || 'Failed to set floor2 route');
      console.log(`route ${sku}: added floor2`);
    }

    for (const lid of floorIds) {
      const { data: inv } = await db
        .from('warehouse_assembly_inventory')
        .select('quantity')
        .eq('assembly_id', farmAsm.id)
        .eq('location_id', lid)
        .maybeSingle();
      const qty = Math.max(0, Math.floor(Number(inv?.quantity) || 0));
      if (!qty) continue;
      const { error: delErr } = await db
        .from('warehouse_assembly_inventory')
        .delete()
        .eq('assembly_id', farmAsm.id)
        .eq('location_id', lid);
      if (delErr) throw new Error(delErr.message || 'Failed to clear misplaced floor stock');
      const locLabel = (locRows || []).find((l) => String(l.id) === lid)?.name || lid;
      console.log(`cleared ${sku} farm row @ ${locLabel}: qty ${qty}`);
    }

    const mirror = await ensureWarehouseFloor2FromFarmCatalogCreate(db, {
      farmAssemblyId: farmAsm.id,
      familySku: farmAsm.family_sku,
    });
    if (mirror?.skipped === 'factory_set_component') {
      console.warn(`mirror ${sku}: skipped factory_set_component warehouse_id=${mirror.warehouse_assembly_id}`);
    } else {
      console.log(`mirror ${sku}: warehouse_id=${mirror?.warehouse_assembly_id} floor2=${mirror?.floor2_location_id}`);
    }
  }
}

main().catch((err) => {
  console.error('[fixFarmSkuFloorStock:fail]', err?.message || err);
  process.exit(1);
});