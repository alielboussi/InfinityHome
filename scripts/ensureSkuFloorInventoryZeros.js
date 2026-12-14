#!/usr/bin/env node
/**
 * Ensure Floor 1 + Floor 2 inventory rows exist at qty 0 for warehouse SKUs (does not reduce stock).
 *   node scripts/ensureSkuFloorInventoryZeros.js AVLHVYQZK1ZGQPB4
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
import { isFarmCatalogAssembly } from '../src/utils/farmWarehouseCatalogView.js';
import { isWarehouseSetAssembly } from '../src/utils/warehouseSetMath.js';
import { normalizeWarehouseProductSku, normalizeWarehouseSkuKey } from '../src/utils/warehouseScanResolver.js';

async function ensureLocQtyZero(db, assemblyId, locationId) {
  const { data: inv } = await db
    .from('warehouse_assembly_inventory')
    .select('quantity')
    .eq('assembly_id', assemblyId)
    .eq('location_id', locationId)
    .maybeSingle();
  if (inv) {
    return { created: false, quantity: Math.max(0, Math.floor(Number(inv.quantity) || 0)) };
  }
  const now = new Date().toISOString();
  const { error } = await db.from('warehouse_assembly_inventory').upsert({
    assembly_id: assemblyId,
    location_id: locationId,
    quantity: 0,
    updated_at: now,
  }, { onConflict: 'assembly_id,location_id' });
  if (error) throw new Error(error.message || `Failed to seed inventory at ${locationId}`);
  return { created: true, quantity: 0 };
}

async function main() {
  const skuArg = normalizeWarehouseProductSku(process.argv[2] || '');
  if (!skuArg) {
    console.error('Usage: node scripts/ensureSkuFloorInventoryZeros.js <SKU>');
    process.exit(1);
  }
  const skuKey = normalizeWarehouseSkuKey(skuArg);
  const db = getDataClient();
  const [{ data: assemblies, error: aErr }, { data: locRows, error: locErr }] = await Promise.all([
    db.from('warehouse_assemblies').select('id, name, family_sku, metadata'),
    db.from('locations').select('id, name'),
  ]);
  if (aErr) throw new Error(aErr.message || 'Failed to load assemblies');
  if (locErr) throw new Error(locErr.message || 'Failed to load locations');

  const floor1Id = WAREHOUSE_FACTORY_LOCATION_ID;
  const floor2Id = resolveWarehouseFloor2Location(locRows || [])?.id;
  if (!floor2Id) throw new Error('Warehouse Floor 2 location is not configured');

  const matches = (assemblies || []).filter((row) => (
    !isFarmCatalogAssembly(row)
    && !isWarehouseSetAssembly(row)
    && normalizeWarehouseSkuKey(row.family_sku) === skuKey
  ));
  if (!matches.length) {
    console.error(`[missing] no warehouse product with SKU ${skuArg}`);
    process.exit(1);
  }

  for (const asm of matches) {
    const f1 = await ensureLocQtyZero(db, asm.id, floor1Id);
    const f2 = await ensureLocQtyZero(db, asm.id, floor2Id);
    const meta = asm.metadata && typeof asm.metadata === 'object' ? asm.metadata : {};
    if (meta.list_on_floors_when_zero !== true) {
      const { error: metaErr } = await db.from('warehouse_assemblies').update({
        metadata: { ...meta, list_on_floors_when_zero: true },
        updated_at: new Date().toISOString(),
      }).eq('id', asm.id);
      if (metaErr) throw new Error(metaErr.message || 'Failed to flag floor listing');
    }
    console.log(
      `ok ${asm.id} ${asm.name} sku=${asm.family_sku} floor1=${f1.created ? 'created 0' : `kept ${f1.quantity}`} floor2=${f2.created ? 'created 0' : `kept ${f2.quantity}`}`,
    );
  }
}

main().catch((err) => {
  console.error(err?.message || err);
  process.exit(1);
});
