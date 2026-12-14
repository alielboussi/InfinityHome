#!/usr/bin/env node
/**
 * Scarla 3+2+1+1 had no factory recipe rows — restore components + Floor 1 set qty.
 *   node scripts/restoreScarla311SetRecipe.js
 */
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '..', '.env.local') });
dotenv.config({ path: path.join(__dirname, '..', '.env') });

import { getDataClient } from '../server/lib/getDataClient.js';
import { WAREHOUSE_FACTORY_LOCATION_ID } from '../src/constants/warehouseShowroomLocations.js';
import { normalizeWarehouseSkuKey } from '../src/utils/warehouseScanResolver.js';

const SCARLA_SET_ID = 'f1538ec0-b067-4578-b3ac-e7531ac3f8e5';
const SKU_3 = 'XF8TMYYJORZP4JQW';
const SKU_2 = 'CKKEXM5T2Z65S33H';
const SKU_1 = 'MHLA1RWNPGUWEN83';

function pickWarehouseRow(rows, sku) {
  const key = normalizeWarehouseSkuKey(sku);
  return (rows || []).find((r) => {
    if (normalizeWarehouseSkuKey(r.family_sku) !== key) return false;
    const meta = r.metadata || {};
    return meta.farm_catalog !== true && meta.farm_warehouse_product !== true;
  });
}

async function main() {
  const db = getDataClient();
  const factoryId = String(WAREHOUSE_FACTORY_LOCATION_ID);
  const { data: rows, error } = await db.from('warehouse_assemblies').select('id, name, family_sku, metadata, category_id, dim_length, dim_width, dim_height, units_per_carton');
  if (error) throw new Error(error.message);

  const setRow = (rows || []).find((r) => String(r.id) === SCARLA_SET_ID);
  if (!setRow) throw new Error('Scarla 3+2+1+1 set not found');

  let three = pickWarehouseRow(rows, SKU_3);
  if (!three?.id) {
    const two = pickWarehouseRow(rows, SKU_2);
    const now = new Date().toISOString();
    const newId = crypto.randomUUID();
    const { error: insErr } = await db.from('warehouse_assemblies').insert({
      id: newId,
      name: 'Scarla 3 Seater',
      family_sku: SKU_3,
      category_id: two?.category_id || setRow.category_id || null,
      item_kind: 'product',
      inventory_mode: 'finished',
      packet_count: null,
      image_url: null,
      dim_length: two?.dim_length ?? null,
      dim_width: two?.dim_width ?? null,
      dim_height: two?.dim_height ?? null,
      units_per_carton: Math.max(1, Math.floor(Number(two?.units_per_carton) || 1)),
      metadata: { carpentry: { selected: true } },
      created_at: now,
      updated_at: now,
    });
    if (insErr) throw new Error(insErr.message || 'Failed to create Scarla 3 Seater');
    three = { id: newId };
    console.log('created warehouse Scarla 3 Seater', newId);
  }

  const two = pickWarehouseRow(rows, SKU_2);
  const single = pickWarehouseRow(rows, SKU_1);
  if (!two?.id || !single?.id) {
    throw new Error('Missing Scarla 2 / Single warehouse mirror rows — run fixFarmSkuFloorStock.js first');
  }

  await db.from('warehouse_set_items').delete().eq('set_assembly_id', SCARLA_SET_ID).eq('location_id', factoryId);

  const recipe = [
    { component_assembly_id: three.id, quantity: 1 },
    { component_assembly_id: two.id, quantity: 1 },
    { component_assembly_id: single.id, quantity: 2 },
  ];
  const now = new Date().toISOString();
  for (const line of recipe) {
    const { error: lineErr } = await db.from('warehouse_set_items').insert({
      set_assembly_id: SCARLA_SET_ID,
      component_assembly_id: line.component_assembly_id,
      location_id: factoryId,
      quantity: line.quantity,
      created_at: now,
      updated_at: now,
    });
    if (lineErr) throw new Error(lineErr.message || 'Failed to insert set recipe line');
  }
  console.log('set recipe restored (1×3, 1×2, 2×1)');

  const { data: inv } = await db
    .from('warehouse_assembly_inventory')
    .select('quantity')
    .eq('assembly_id', SCARLA_SET_ID)
    .eq('location_id', factoryId)
    .maybeSingle();
  const prevQty = Math.max(0, Math.floor(Number(inv?.quantity) || 0));
  if (prevQty < 2) {
    const { error: invErr } = await db.from('warehouse_assembly_inventory').upsert({
      assembly_id: SCARLA_SET_ID,
      location_id: factoryId,
      quantity: 2,
      updated_at: now,
    }, { onConflict: 'assembly_id,location_id' });
    if (invErr) throw new Error(invErr.message || 'Failed to restore set qty');
    console.log('set Floor 1 qty set to 2');
  } else {
    console.log('set Floor 1 qty unchanged', prevQty);
  }
}

main().catch((err) => {
  console.error('[restoreScarla311SetRecipe:fail]', err?.message || err);
  process.exit(1);
});