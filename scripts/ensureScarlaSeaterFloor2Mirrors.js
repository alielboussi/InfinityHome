#!/usr/bin/env node
/**
 * Ensure Scarla 1 / 2 / 3 seater farm rows + warehouse Floor 2 mirrors (qty 0, WIP from farm).
 *   node scripts/ensureScarlaSeaterFloor2Mirrors.js
 */
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import crypto from 'crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '..', '.env.local') });
dotenv.config({ path: path.join(__dirname, '..', '.env') });

import { getDataClient } from '../server/lib/getDataClient.js';
import { resolveFarmWarehouse1Location } from '../src/constants/farmWarehouseLocations.js';
import { resolveWarehouseFloor2Location } from '../src/constants/warehouseFloorLocations.js';
import { WAREHOUSE_FACTORY_LOCATION_ID } from '../src/constants/warehouseShowroomLocations.js';
import { normalizeWarehouseSkuKey } from '../src/utils/warehouseScanResolver.js';
import { farmCatalogMetadata, isFarmCatalogAssembly } from '../src/utils/farmWarehouseCatalogView.js';
import { ensureWarehouseFloor2FromFarmCatalogCreate } from '../src/utils/carpentryCatalogMutations.js';
import { mergeWarehouseFloor2WipImageMetadata } from '../src/utils/warehouseFloor2WipImage.js';

const SCARLA_SEATER_SKUS = [
  { sku: 'XF8TMYYJORZP4JQW', name: 'Scarla 3 Seater', dims: [210, 80, 72] },
  { sku: 'CKKEXM5T2Z65S33H', name: 'Scarla 2 Seater', dims: [170, 80, 72] },
  { sku: 'MHLA1RWNPGUWEN83', name: 'Scarla Single Seater', dims: [110, 80, 72] },
];

function pickFarmRow(rows, sku) {
  const key = normalizeWarehouseSkuKey(sku);
  return (rows || []).find((r) => isFarmCatalogAssembly(r) && normalizeWarehouseSkuKey(r.family_sku) === key);
}

function pickWarehouseRow(rows, sku) {
  const key = normalizeWarehouseSkuKey(sku);
  return (rows || []).find((r) => !isFarmCatalogAssembly(r) && normalizeWarehouseSkuKey(r.family_sku) === key);
}

async function main() {
  const db = getDataClient();
  const [{ data: locRows }, { data: assemblies, error }] = await Promise.all([
    db.from('locations').select('id, name, metadata'),
    db.from('warehouse_assemblies').select('*'),
  ]);
  if (error) throw new Error(error.message || 'Failed to load assemblies');

  const farmLoc = resolveFarmWarehouse1Location(locRows || []);
  const farmLocId = String(farmLoc?.id || '');
  const floor2Id = String(resolveWarehouseFloor2Location(locRows || [])?.id || '');
  const factoryId = String(WAREHOUSE_FACTORY_LOCATION_ID);
  const templateFarm = pickFarmRow(assemblies, 'CKKEXM5T2Z65S33H');
  const now = new Date().toISOString();

  for (const def of SCARLA_SEATER_SKUS) {
    let farmAsm = pickFarmRow(assemblies, def.sku);
    if (!farmAsm?.id) {
      const newId = crypto.randomUUID();
      const wip = templateFarm?.metadata?.floor2_wip_image_url || null;
      const meta = farmCatalogMetadata(
        {
          farm_delivery_routes: ['floor2'],
          ...(wip ? { floor2_wip_image_url: wip } : {}),
        },
        { farmHomeWarehouseId: farmLocId, farmHomeWarehouseKey: 'farm' },
      );
      const { error: insErr } = await db.from('warehouse_assemblies').insert({
        id: newId,
        name: def.name,
        family_sku: def.sku,
        category_id: templateFarm?.category_id || null,
        item_kind: 'product',
        inventory_mode: 'finished',
        packet_count: null,
        image_url: null,
        dim_length: def.dims[0],
        dim_width: def.dims[1],
        dim_height: def.dims[2],
        units_per_carton: 1,
        metadata: meta,
        created_at: now,
        updated_at: now,
      });
      if (insErr) throw new Error(insErr.message || `Failed to create farm ${def.name}`);
      farmAsm = { id: newId, family_sku: def.sku, metadata: meta };
      assemblies.push(farmAsm);
      console.log(`created farm ${def.name} ${newId}`);
    } else {
      const meta = farmAsm.metadata && typeof farmAsm.metadata === 'object' ? { ...farmAsm.metadata } : {};
      const routes = Array.isArray(meta.farm_delivery_routes) ? meta.farm_delivery_routes : [];
      if (!routes.includes('floor2')) {
        meta.farm_delivery_routes = [...new Set([...routes, 'floor2'])];
        await db.from('warehouse_assemblies').update({ metadata: meta, updated_at: now }).eq('id', farmAsm.id);
      }
    }

    const mirror = await ensureWarehouseFloor2FromFarmCatalogCreate(db, {
      farmAssemblyId: farmAsm.id,
      familySku: def.sku,
    });
    const warehouseId = String(mirror?.warehouse_assembly_id || pickWarehouseRow(assemblies, def.sku)?.id || '');
    if (!warehouseId) throw new Error(`No warehouse row for ${def.sku}`);
    console.log(`mirror ${def.sku} warehouse_id=${warehouseId}`);

    const farmWip = String(farmAsm?.metadata?.floor2_wip_image_url || '').trim();
    if (farmWip) {
      const { data: wh } = await db.from('warehouse_assemblies').select('metadata').eq('id', warehouseId).maybeSingle();
      const meta = mergeWarehouseFloor2WipImageMetadata(wh?.metadata || {}, farmWip);
      await db.from('warehouse_assemblies').update({ metadata: meta, updated_at: now }).eq('id', warehouseId);
    }

    if (floor2Id) {
      await db.from('warehouse_assembly_inventory').upsert({
        assembly_id: warehouseId,
        location_id: floor2Id,
        quantity: 0,
        updated_at: now,
      }, { onConflict: 'assembly_id,location_id' });
    }
    for (const lid of [factoryId, floor2Id].filter(Boolean)) {
      await db.from('warehouse_assembly_inventory').delete().eq('assembly_id', farmAsm.id).eq('location_id', lid);
    }
    await db.from('warehouse_assembly_inventory').delete().eq('assembly_id', warehouseId).eq('location_id', factoryId);
  }
}

main().catch((err) => {
  console.error('[ensureScarlaSeaterFloor2Mirrors:fail]', err?.message || err);
  process.exit(1);
});