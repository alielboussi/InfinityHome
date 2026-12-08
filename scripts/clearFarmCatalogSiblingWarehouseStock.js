#!/usr/bin/env node
/**
 * Removes farm-catalog stock rows at farm-group warehouses other than the product's
 * home warehouse (Farm / PEP / Lubambe / Factory / Exterior Room).
 *
 *   node scripts/clearFarmCatalogSiblingWarehouseStock.js --dry-run
 *   node scripts/clearFarmCatalogSiblingWarehouseStock.js
 */
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '..', '.env.local') });
dotenv.config({ path: path.join(__dirname, '..', '.env') });

import { getDataClient } from '../server/lib/getDataClient.js';
import {
  listFarmGroupWarehouseLocations,
  resolveFarmWarehouse1Location,
} from '../src/constants/farmWarehouseLocations.js';
import {
  isFarmCatalogAssembly,
  readFarmHomeWarehouseId,
} from '../src/utils/farmWarehouseCatalogView.js';

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const db = getDataClient();

  const [{ data: assemblies, error: aErr }, { data: locRows, error: lErr }, { data: invRows, error: iErr }] = await Promise.all([
    db.from('warehouse_assemblies').select('id, name, family_sku, metadata'),
    db.from('locations').select('id, name, metadata'),
    db.from('warehouse_assembly_inventory').select('assembly_id, location_id, quantity'),
  ]);
  if (aErr) throw new Error(aErr.message || 'Failed to load assemblies');
  if (lErr) throw new Error(lErr.message || 'Failed to load locations');
  if (iErr) throw new Error(iErr.message || 'Failed to load inventory');

  const farmLoc = resolveFarmWarehouse1Location(locRows || []);
  const group = listFarmGroupWarehouseLocations(locRows || []);
  const defaultFarmId = String(farmLoc?.id || '');
  const groupIdSet = new Set(group.map((w) => String(w.id)));

  const asmById = new Map((assemblies || []).map((r) => [String(r.id), r]));
  let removed = 0;

  for (const row of invRows || []) {
    const aid = String(row.assembly_id || '');
    const lid = String(row.location_id || '');
    const qty = Math.max(0, Math.floor(Number(row.quantity) || 0));
    if (!aid || !lid || qty <= 0) continue;
    if (!groupIdSet.has(lid)) continue;
    const asm = asmById.get(aid);
    if (!asm || !isFarmCatalogAssembly(asm)) continue;

    const homeId = readFarmHomeWarehouseId(asm) || defaultFarmId;
    if (homeId && lid === homeId) continue;

    const label = group.find((w) => String(w.id) === lid)?.label || lid;
    console.log(
      `${dryRun ? '[dry-run] ' : ''}${asm.name || aid} (${asm.family_sku || '?'}) @ ${label}: remove qty ${qty}`,
    );
    if (dryRun) {
      removed += 1;
      continue;
    }
    const { error: delErr } = await db
      .from('warehouse_assembly_inventory')
      .delete()
      .eq('assembly_id', aid)
      .eq('location_id', lid);
    if (delErr) throw new Error(delErr.message || 'Failed to delete inventory row');
    removed += 1;
  }

  console.log(`Done. ${dryRun ? 'Would remove' : 'Removed'} ${removed} row(s).`);
}

main().catch((err) => {
  console.error('[clearFarmCatalogSiblingWarehouseStock:fail]', err?.message || err);
  process.exit(1);
});