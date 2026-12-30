import assert from 'node:assert/strict';
import {
  PACKAGING_PRESETS,
  applyPresetToPackaging,
  buildPhysicalOccupancyRecord,
  combinePhysicalOccupancy,
  formatOccupancyBreakdown,
  openingBaseQuantityFromBody,
  packagingFingerprint,
  resolveCatalogStoreroomQtyFields,
} from '../src/utils/storeroomPackaging.js';
import { occupiedVolumeFromEntry } from '../src/utils/storeroomVolume.js';
import { executeStockOpTransaction, stockKey } from '../src/utils/storeroomInventoryAtomic.js';
import { setWarehouseCatalogPersistence } from '../src/utils/warehouseCatalogPersistence.js';
import { applyCatalogStoreroomQtyMutation } from '../src/utils/storeroomStockMutations.js';

function preset(id, counts, dims = []) {
  const pkg = applyPresetToPackaging({}, id);
  (pkg.levels || []).forEach((lvl, i) => {
    if (counts[i] != null) lvl.child_count = counts[i];
    if (dims[i]) Object.assign(lvl, dims[i]);
  });
  return pkg;
}

const boxPacket = preset(PACKAGING_PRESETS.BOXES_PACKETS_UNITS, [20, 50], [
  { length: 50, width: 40, height: 30, dim_unit: 'cm' },
  { length: 10, width: 10, height: 10, dim_unit: 'cm' },
]);
const carrier = preset(PACKAGING_PRESETS.CARRIER_BAGS_UNITS, [1]);
const unitDims = { length: 20, width: 10, height: 5, dim_unit: 'mm' };

function makeHarness(initial = {}) {
  const store = new Map();
  const ops = new Map();
  const assemblies = {
    [initial.assemblyId || 'asm-1']: {
      id: initial.assemblyId || 'asm-1',
      metadata: {
        storeroom: {
          is_storeroom_material: true,
          default_uom: initial.uom || 'Pieces',
          packaging: initial.pkg || { enabled: false },
        },
      },
      dim_length: unitDims.length,
      dim_width: unitDims.width,
      dim_height: unitDims.height,
      dim_unit: unitDims.dim_unit,
    },
  };
  const key = stockKey(initial.assemblyId || 'asm-1', initial.locationId || 'loc-1');
  if (initial.quantity != null) {
    store.set(key, {
      quantity: initial.quantity,
      inventory_revision: initial.revision || 0,
      physical_occupancy: initial.occupancy || null,
    });
  }

  const sb = {
    from(table) {
      const state = { table, id: null };
      const chain = {
        select() { return chain; },
        eq(_col, val) { state.id = val; return chain; },
        update() { return chain; },
        delete() { return chain; },
        async maybeSingle() {
          if (state.table === 'warehouse_assemblies') {
            return { data: assemblies[state.id] || Object.values(assemblies)[0], error: null };
          }
          if (state.table === 'locations') return { data: [], error: null };
          return { data: null, error: null };
        },
      };
      return chain;
    },
  };

  setWarehouseCatalogPersistence({
    applyStoreroomStockOpsAtomic: async (args) => {
      const io = {
        inventoryMeta: new Map(),
        async getOp(id) { return ops.get(id) || null; },
        async setOp(id, payload) { ops.set(id, payload); },
        async getQtyMap(keys) {
          const map = new Map();
          for (const k of keys || []) {
            const sk = stockKey(k.assemblyId, k.locationId);
            const row = store.get(sk) || { quantity: 0, inventory_revision: 0, physical_occupancy: null };
            map.set(sk, row.quantity);
            io.inventoryMeta.set(sk, {
              inventory_revision: row.inventory_revision || 0,
              physical_occupancy: row.physical_occupancy,
            });
          }
          return map;
        },
        async setInventory(writes) {
          for (const w of writes || []) {
            store.set(stockKey(w.assemblyId, w.locationId), {
              quantity: w.quantity,
              inventory_revision: w.inventory_revision,
              physical_occupancy: w.physical_occupancy,
            });
          }
        },
        async getRelated() { return {}; },
        async setRelated() {},
      };
      const data = await executeStockOpTransaction(io, args);
      return { data };
    },
  });

  return {
    sb,
    store,
    ops,
    assemblyId: initial.assemblyId || 'asm-1',
    locationId: initial.locationId || 'loc-1',
    pkg: initial.pkg || { enabled: false },
    qty() {
      return store.get(key)?.quantity ?? 0;
    },
    occ() {
      return store.get(key)?.physical_occupancy || null;
    },
  };
}

async function run(h, body) {
  return applyCatalogStoreroomQtyMutation(h.sb, {
    body,
    pkg: h.pkg,
    assemblyId: h.assemblyId,
    locationId: h.locationId,
    canReceive: true,
    canCorrect: true,
  });
}

// 1. Receive 5,162 into 100 = 5,262
{
  const h = makeHarness({ quantity: 100, uom: 'Pieces' });
  const out = await run(h, { quantity: 5162, stock_op_id: 'op-1', expected_quantity: 100 });
  assert.equal(out.quantity, 5262);
  assert.equal(h.qty(), 5262);
}

// 2. Receive 1.5 Pieces rejected
{
  const h = makeHarness({ quantity: 100, uom: 'Pieces' });
  await assert.rejects(() => run(h, { quantity: 1.5, expected_quantity: 100 }), /whole-number/i);
  assert.equal(h.qty(), 100);
}

// 3. Receive 1.5 Metres accepted
{
  const h = makeHarness({ quantity: 100, uom: 'Metres' });
  h.sb.from('warehouse_assemblies');
  const out = await run(h, { quantity: 1.5, expected_quantity: 100, stock_op_id: 'op-m' });
  assert.equal(out.quantity, 101.5);
}

// 4. Correct two boxes of 1,000 = 2,000
{
  const h = makeHarness({ quantity: 80, pkg: boxPacket, uom: 'Pieces' });
  const body = {
    correct: true,
    reason: 'Count boxes',
    quantity_entry: 'packaging',
    qty_by_level: { [boxPacket.levels[0].id]: 2 },
    expected_quantity: 80,
    stock_op_id: 'op-c2',
  };
  assert.equal(resolveCatalogStoreroomQtyFields(body, boxPacket).quantity, 2000);
  const out = await run(h, body);
  assert.equal(out.quantity, 2000);
}

// 5. Five boxes + hidden 80 = 5,000
{
  const h = makeHarness({ quantity: 10, pkg: boxPacket, uom: 'Pieces' });
  const body = {
    correct: true,
    reason: 'Full recount',
    quantity_entry: 'packaging',
    quantity: 80,
    qty_by_level: { [boxPacket.levels[0].id]: 5 },
    expected_quantity: 10,
    stock_op_id: 'op-c5',
  };
  assert.equal(resolveCatalogStoreroomQtyFields(body, boxPacket).quantity, 5000);
  const out = await run(h, body);
  assert.equal(out.quantity, 5000);
}

// 6. Direct correction to zero
{
  const h = makeHarness({ quantity: 40, uom: 'Pieces' });
  const out = await run(h, {
    correct: true,
    reason: 'Write off',
    quantity_entry: 'direct',
    quantity: 0,
    expected_quantity: 40,
    stock_op_id: 'op-zero',
  });
  assert.equal(out.quantity, 0);
}

// 7. Blank correction rejected
{
  const h = makeHarness({ quantity: 40, pkg: boxPacket, uom: 'Pieces' });
  await assert.rejects(() => run(h, {
    correct: true,
    reason: 'Oops',
    expected_quantity: 40,
  }), /Correction quantity is required/);
  assert.equal(h.qty(), 40);
}

// 8. Variable carrier bags 35+42+28 = 105
{
  const h = makeHarness({ quantity: 0, pkg: carrier, uom: 'Pieces' });
  const out = await run(h, {
    quantity_entry: 'packaging',
    variable_containers: [{ base_qty: 35 }, { base_qty: 42 }, { base_qty: 28 }],
    expected_quantity: 0,
    stock_op_id: 'op-bags',
  });
  assert.equal(out.quantity, 105);
}

// 9. Fractional variable container for pieces rejected
{
  const h = makeHarness({ quantity: 0, pkg: carrier, uom: 'Pieces' });
  await assert.rejects(() => run(h, {
    quantity_entry: 'packaging',
    variable_containers: [{ base_qty: 1.5 }],
    expected_quantity: 0,
  }), /whole number/i);
}

// 10–11 occupancy mismatch estimated fallback
{
  const stale = buildPhysicalOccupancyRecord(
    { qty_by_level: { [boxPacket.levels[0].id]: 1 } },
    1000,
    { pkg: boxPacket, unitDims, inventory_revision: 3 },
  );
  assert.equal(combinePhysicalOccupancy(stale, { qty_by_level: { [boxPacket.levels[0].id]: 1 } }, {
    pkg: boxPacket,
    unitDims,
    nextQty: 2000,
    liveQty: 1500,
    inventoryRevision: 3,
  }), null);
  assert.equal(combinePhysicalOccupancy(stale, { qty_by_level: { [boxPacket.levels[0].id]: 1 } }, {
    pkg: boxPacket,
    unitDims,
    nextQty: 2000,
    liveQty: 1000,
    inventoryRevision: 9,
  }), null);
}

// 12. Compatible mixed receipt accumulation
{
  const first = buildPhysicalOccupancyRecord(
    { qty_by_level: { [boxPacket.levels[0].id]: 2 }, loose: 5 },
    2005,
    { pkg: boxPacket, unitDims, inventory_revision: 1 },
  );
  const mixed = combinePhysicalOccupancy(first, {
    qty_by_level: { [boxPacket.levels[1].id]: 1 },
    loose: 12,
  }, {
    pkg: boxPacket,
    unitDims,
    nextQty: 2067,
    liveQty: 2005,
    inventoryRevision: 1,
  });
  assert.ok(mixed);
  assert.equal(mixed.qty_by_level[boxPacket.levels[0].id], 2);
  assert.equal(mixed.qty_by_level[boxPacket.levels[1].id], 1);
  assert.equal(mixed.loose, 17);
  const vol = occupiedVolumeFromEntry(boxPacket, mixed, unitDims);
  assert.ok(Number.isFinite(vol.occupiedM3));
}

// empty qty_by_level must not discard legacy boxes
{
  assert.equal(openingBaseQuantityFromBody({
    packaging: boxPacket,
    boxes: 2,
    qty_by_level: {},
    default_uom: 'Pieces',
  }), 2000);
}

// 13. Duplicate retry
{
  const h = makeHarness({ quantity: 100, uom: 'Pieces' });
  const body = { quantity: 10, expected_quantity: 100, stock_op_id: 'op-dup' };
  const a = await run(h, body);
  const b = await run(h, body);
  assert.equal(a.quantity, 110);
  assert.equal(b.duplicate, true);
  assert.equal(h.qty(), 110);
}

// 14. Web / Catalog quantity parity
{
  const web = openingBaseQuantityFromBody({
    packaging: boxPacket,
    quantity_entry: 'packaging',
    quantity: 80,
    qty_by_level: { [boxPacket.levels[0].id]: 5 },
    default_uom: 'Pieces',
  });
  const catalog = resolveCatalogStoreroomQtyFields({
    quantity_entry: 'packaging',
    quantity: 80,
    qty_by_level: { [boxPacket.levels[0].id]: 5 },
  }, boxPacket).quantity;
  assert.equal(web, 5000);
  assert.equal(catalog, 5000);
}

// display: invalidated occupancy must not keep old container counts
{
  const stale = {
    invalidated: true,
    base_qty: 2000,
    qty_by_level: { [boxPacket.levels[0].id]: 99 },
    inventory_revision: 1,
    packaging_fingerprint: packagingFingerprint(boxPacket, unitDims),
  };
  const text = formatOccupancyBreakdown(boxPacket, stale, 2000, 'Pieces', {
    unitDims,
    inventoryRevision: 1,
  });
  assert.equal(text.includes('99'), false);
}

// Catalog-shaped direct correction on packaged product (no quantity_entry)
{
  const h = makeHarness({ quantity: 2000, pkg: boxPacket, uom: 'Pieces' });
  const out = await run(h, {
    quantity: 80,
    correct: true,
    reason: 'Shelf count',
    expected_quantity: 2000,
    stock_op_id: 'cat-direct-80',
  });
  assert.equal(out.quantity, 80);
  const zero = await run(h, {
    quantity: 0,
    correct: true,
    reason: 'Write off',
    expected_quantity: 80,
    stock_op_id: 'cat-direct-0',
  });
  assert.equal(zero.quantity, 0);
  await assert.rejects(() => run(h, {
    correct: true,
    reason: 'Blank',
    expected_quantity: 0,
  }), /Correction quantity is required/);
}

async function receiveBox(h, body) {
  return run(h, { quantity_entry: 'packaging', ...body });
}

function boxVol(occ, qty) {
  const text = formatOccupancyBreakdown(boxPacket, occ, qty, 'Pieces', {
    unitDims,
    inventoryRevision: occ?.inventory_revision,
  });
  const vol = occupiedVolumeFromEntry(boxPacket, occ, unitDims);
  return { text, vol: Number(vol.occupiedM3.toFixed(6)) };
}

// Mixed occupancy: legacy → dynamic
{
  const h = makeHarness({ quantity: 0, pkg: boxPacket, uom: 'Pieces' });
  await receiveBox(h, { boxes: 1, expected_quantity: 0, stock_op_id: 'mix-ld-1' });
  await receiveBox(h, {
    qty_by_level: { [boxPacket.levels[0].id]: 1 },
    expected_quantity: 1000,
    stock_op_id: 'mix-ld-2',
  });
  assert.equal(h.qty(), 2000);
  const { text, vol } = boxVol(h.occ(), 2000);
  assert.match(text, /2 boxes/i);
  assert.equal(vol, 0.12);
}

// Mixed occupancy: dynamic → legacy
{
  const h = makeHarness({ quantity: 0, pkg: boxPacket, uom: 'Pieces' });
  await receiveBox(h, {
    qty_by_level: { [boxPacket.levels[0].id]: 1 },
    expected_quantity: 0,
    stock_op_id: 'mix-dl-1',
  });
  await receiveBox(h, { boxes: 1, expected_quantity: 1000, stock_op_id: 'mix-dl-2' });
  assert.equal(h.qty(), 2000);
  const { text, vol } = boxVol(h.occ(), 2000);
  assert.match(text, /2 boxes/i);
  assert.equal(vol, 0.12);
}

// Mixed occupancy: legacy → legacy and dynamic → dynamic
{
  const a = makeHarness({ quantity: 0, pkg: boxPacket, uom: 'Pieces' });
  await receiveBox(a, { boxes: 1, expected_quantity: 0, stock_op_id: 'll-1' });
  await receiveBox(a, { boxes: 1, expected_quantity: 1000, stock_op_id: 'll-2' });
  assert.match(boxVol(a.occ(), 2000).text, /2 boxes/i);
  assert.equal(boxVol(a.occ(), 2000).vol, 0.12);
  const b = makeHarness({ quantity: 0, pkg: boxPacket, uom: 'Pieces' });
  await receiveBox(b, {
    qty_by_level: { [boxPacket.levels[0].id]: 1 },
    expected_quantity: 0,
    stock_op_id: 'dd-1',
  });
  await receiveBox(b, {
    qty_by_level: { [boxPacket.levels[0].id]: 1 },
    expected_quantity: 1000,
    stock_op_id: 'dd-2',
  });
  assert.match(boxVol(b.occ(), 2000).text, /2 boxes/i);
  assert.equal(boxVol(b.occ(), 2000).vol, 0.12);
}

// Direct units after packaged receipt invalidates recorded packs
{
  const h = makeHarness({ quantity: 0, pkg: boxPacket, uom: 'Pieces' });
  await receiveBox(h, { boxes: 1, expected_quantity: 0, stock_op_id: 'dir-after-1' });
  await run(h, {
    quantity: 50,
    quantity_entry: 'direct',
    boxes: 9,
    expected_quantity: 1000,
    stock_op_id: 'dir-after-2',
  });
  assert.equal(h.qty(), 1050);
  assert.equal(h.occ()?.invalidated, true);
}

// Variable bags after fixed packaging → estimated fallback
{
  const h = makeHarness({ quantity: 0, pkg: boxPacket, uom: 'Pieces' });
  await receiveBox(h, { boxes: 1, expected_quantity: 0, stock_op_id: 'var-after-1' });
  await receiveBox(h, {
    variable_containers: [{ base_qty: 35 }],
    expected_quantity: 1000,
    stock_op_id: 'var-after-2',
  });
  assert.equal(h.qty(), 1035);
  assert.equal(h.occ()?.invalidated, true);
}

console.log('verifyStoreroom2733: ok');
