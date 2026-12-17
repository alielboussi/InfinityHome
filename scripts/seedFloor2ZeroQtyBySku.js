/**
 * Ensure Floor 2 inventory rows at qty 0 (no WIP photos) for the given family SKUs.
 *
 * Usage: node scripts/seedFloor2ZeroQtyBySku.js SKU [SKU...]
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env.local') });
require('dotenv').config({ path: path.join(__dirname, '..', 'vercel.env') });

const DEFAULT_SKUS = [
  'PXSCUG9LYGRVMZCC',
  'I3TEVKHFFUOWQQSD',
  'DUO3ZBZX60DSV5OA',
];

async function main() {
  const skus = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const wanted = (skus.length ? skus : DEFAULT_SKUS).map((s) => String(s || '').trim().toUpperCase()).filter(Boolean);
  if (!wanted.length) {
    console.error('Usage: node scripts/seedFloor2ZeroQtyBySku.js SKU [SKU...]');
    process.exit(1);
  }

  const { createFirestoreServerClient } = await import('../server/lib/firestoreServerClient.js');
  const { resolveWarehouseFloor2Location } = await import('../src/constants/warehouseFloorLocations.js');
  const { WAREHOUSE_FACTORY_LOCATION_ID } = await import('../src/constants/warehouseShowroomLocations.js');
  const { recomputeWarehouseLocationStockServer } = await import('../server/lib/warehouseLocationStockRecompute.js');

  const sb = createFirestoreServerClient();
  if (!sb) throw new Error('Database not configured — check .env.local');

  const { data: locRows, error: locErr } = await sb.from('locations').select('id, name');
  if (locErr) throw new Error(locErr.message || 'Failed to load locations');
  const floor2Loc = resolveWarehouseFloor2Location(locRows || []);
  const floor2Id = floor2Loc?.id ? String(floor2Loc.id) : WAREHOUSE_FACTORY_LOCATION_ID;
  const now = new Date().toISOString();
  const results = [];

  for (const sku of wanted) {
    const { data: rows, error } = await sb
      .from('warehouse_assemblies')
      .select('id, name, family_sku, image_url, metadata')
      .eq('family_sku', sku);
    if (error) throw new Error(error.message || `Failed to load ${sku}`);
    const assembly = (rows || [])[0];
    if (!assembly?.id) {
      results.push({ sku, ok: false, error: 'not_found' });
      continue;
    }

    const { data: inv, error: invErr } = await sb
      .from('warehouse_assembly_inventory')
      .select('quantity')
      .eq('assembly_id', assembly.id)
      .eq('location_id', floor2Id)
      .maybeSingle();
    if (invErr) throw new Error(invErr.message || 'Failed to read Floor 2 stock');

    const current = Math.max(0, Math.floor(Number(inv?.quantity) || 0));
    if (!inv) {
      const { error: upsertErr } = await sb.from('warehouse_assembly_inventory').upsert({
        assembly_id: assembly.id,
        location_id: floor2Id,
        quantity: 0,
        updated_at: now,
      }, { onConflict: 'assembly_id,location_id' });
      if (upsertErr) throw new Error(upsertErr.message || 'Failed to upsert Floor 2 qty');
    }

    results.push({
      sku,
      ok: true,
      assembly_id: assembly.id,
      name: assembly.name,
      floor2_qty: inv ? current : 0,
      created_zero_row: !inv,
    });
  }

  await recomputeWarehouseLocationStockServer(sb, floor2Id);
  console.log(JSON.stringify({ ok: true, floor2_location_id: floor2Id, results }, null, 2));
}

main().catch((err) => {
  console.error(err?.message || err);
  process.exit(1);
});
