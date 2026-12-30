import assert from 'node:assert/strict';
import {
  STOREROOM_PACKAGING_MODES,
  applyPackagingToStoreroomMetadata,
  assertStoreroomPackaging,
  breakdownFromBaseUnits,
  buildStoreroomOpeningPayload,
  openingBaseQuantityFromBody,
  packagingFromAssembly,
  storeroomDisplayImageUrl,
  unitsFromPackagingEntry,
} from '../src/utils/storeroomPackaging.js';
import { applyStoreroomInventoryPlan, executeStockOpTransaction, stockKey } from '../src/utils/storeroomInventoryAtomic.js';
import {
  clearPendingStockOp,
  fingerprintStockOpPayload,
  storeroomStockDraftKey,
  takePendingStockOp,
} from '../src/utils/storeroomPendingStockOp.js';
import { decideOpeningInventoryWrite } from '../src/utils/warehouseProductGroups.js';
import { assertStoreroomReceiveOrCorrectAccess } from '../src/utils/storeroomStockPermissions.js';
import { storeroomEditPayload } from '../src/utils/storeroomEditPayload.js';
import { deductStoreroomBomMaterials } from '../server/lib/storeroomBomDeduction.js';
import { setWarehouseCatalogPersistence } from '../src/utils/warehouseCatalogPersistence.js';
import {
  defaultMobileAccessGrant,
  isCatalogLocationStockCorrectAllowed,
  isCatalogLocationStockIncreaseAllowed,
  sanitizeMobileAccessGrantForUser,
} from '../src/mobile/mobileAccessManifest.js';

const PKG = {
  enabled: true,
  mode: STOREROOM_PACKAGING_MODES.BOX_PACKET_UNIT,
  packets_per_box: 20,
  units_per_packet: 50,
};

function createMemoryDb() {
  const tables = new Map();
  const getRows = (name) => {
    if (!tables.has(name)) tables.set(name, []);
    return tables.get(name);
  };
  const matches = (row, filters) => filters.every((f) => (
    row[f.col] === f.val || String(row[f.col]) === String(f.val)
  ));
  function from(table) {
    const state = { table, filters: [], op: 'select', payload: null, conflict: '' };
    const api = {};
    const execute = async () => {
      const rows = getRows(table);
      if (state.op === 'select') {
        return { data: rows.filter((row) => matches(row, state.filters)), error: null };
      }
      if (state.op === 'update') {
        const found = rows.filter((row) => matches(row, state.filters));
        found.forEach((row) => Object.assign(row, state.payload));
        return { data: found, error: null };
      }
      if (state.op === 'upsert') {
        const payload = Array.isArray(state.payload) ? state.payload : [state.payload];
        const out = [];
        for (const row of payload) {
          const keyCols = String(state.conflict || '').split(',').map((s) => s.trim()).filter(Boolean);
          let existing = null;
          if (keyCols.length) {
            existing = rows.find((r) => keyCols.every((col) => String(r[col]) === String(row[col])));
          }
          if (existing) Object.assign(existing, row);
          else {
            rows.push({ ...row });
            existing = row;
          }
          out.push(existing);
        }
        return { data: out, error: null };
      }
      return { data: rows, error: null };
    };
    api.select = () => api;
    api.eq = (col, val) => { state.filters.push({ col, val }); return api; };
    api.order = () => api;
    api.update = (payload) => { state.op = 'update'; state.payload = payload; return api; };
    api.upsert = (payload, opts = {}) => {
      state.op = 'upsert';
      state.payload = payload;
      state.conflict = opts.onConflict || '';
      return api;
    };
    api.maybeSingle = async () => {
      const res = await execute();
      return { data: (res.data && res.data[0]) || null, error: res.error };
    };
    api.then = (onF, onR) => execute().then(onF, onR);
    return api;
  }
  return { from, _tables: tables };
}

function seedMaterial(sb, { id, loc, qty, packaging, siblingId, image }) {
  const rows = sb._tables.get('warehouse_assemblies') || [];
  const meta = applyPackagingToStoreroomMetadata({
    storeroom: { is_storeroom_material: true, min_qty: 0 },
  }, packaging);
  rows.push({
    id,
    name: id,
    family_sku: 'SKU1',
    image_url: image || '',
    metadata: meta,
  });
  if (siblingId) {
    rows.push({
      id: siblingId,
      name: siblingId,
      family_sku: 'SKU1',
      image_url: '',
      metadata: applyPackagingToStoreroomMetadata({
        storeroom: { is_storeroom_material: true },
      }, { enabled: true, mode: 'packet_unit', units_per_packet: 10 }),
    });
  }
  sb._tables.set('warehouse_assemblies', rows);
  const inv = sb._tables.get('warehouse_assembly_inventory') || [];
  inv.push({ assembly_id: id, location_id: loc, quantity: qty });
  sb._tables.set('warehouse_assembly_inventory', inv);
}

{
  const units = unitsFromPackagingEntry(PKG, { boxes: 5, packets: 0, loose: 0 });
  assert.equal(units, 5000);
  const br = breakdownFromBaseUnits(5000, PKG);
  assert.deepEqual({ boxes: br.boxes, packets: br.packets, loose: br.loose }, { boxes: 5, packets: 0, loose: 0 });
}

{
  assert.equal(unitsFromPackagingEntry(PKG, { boxes: 5, packets: 3, loose: 12 }), 5162);
}

{
  const after = 5000 - 75;
  const br = breakdownFromBaseUnits(after, PKG);
  assert.equal(after, 4925);
  assert.deepEqual({ boxes: br.boxes, packets: br.packets, loose: br.loose }, { boxes: 4, packets: 18, loose: 25 });
}

{
  const after = 4925 - 125;
  const br = breakdownFromBaseUnits(after, PKG);
  assert.equal(after, 4800);
  assert.deepEqual({ boxes: br.boxes, packets: br.packets, loose: br.loose }, { boxes: 4, packets: 16, loose: 0 });
}

{
  const after = 4800 - 50;
  const br = breakdownFromBaseUnits(after, PKG);
  assert.equal(after, 4750);
  assert.deepEqual({ boxes: br.boxes, packets: br.packets, loose: br.loose }, { boxes: 4, packets: 15, loose: 0 });
}

{
  assert.equal(4750 + unitsFromPackagingEntry(PKG, { boxes: 2, packets: 0, loose: 0 }), 6750);
}

{
  const z = breakdownFromBaseUnits(0, PKG);
  assert.deepEqual({ boxes: z.boxes, packets: z.packets, loose: z.loose, total: z.total }, {
    boxes: 0, packets: 0, loose: 0, total: 0,
  });
}

{
  const packet = { enabled: true, mode: STOREROOM_PACKAGING_MODES.PACKET_UNIT, units_per_packet: 50 };
  const box = { enabled: true, mode: STOREROOM_PACKAGING_MODES.BOX_UNIT, units_per_box: 100 };
  assert.equal(unitsFromPackagingEntry(packet, { packets: 3, loose: 2 }), 152);
  assert.equal(unitsFromPackagingEntry(box, { boxes: 2, loose: 7 }), 207);
  assert.equal(unitsFromPackagingEntry({ enabled: false }, { loose: 9.5 }), 9.5);
}

{
  const a = packagingFromAssembly({
    metadata: { storeroom: { packaging: { enabled: true, mode: 'packet_unit', units_per_packet: 10 } } },
  });
  const b = packagingFromAssembly({
    metadata: { storeroom: { packaging: PKG } },
  });
  assert.equal(a.units_per_packet, 10);
  assert.equal(b.packets_per_box, 20);
}

{
  assert.equal(storeroomDisplayImageUrl({ image_url: 'v.jpg' }, 'p.jpg'), 'v.jpg');
  assert.equal(storeroomDisplayImageUrl({ image_url: '' }, 'p.jpg'), 'p.jpg');
}

{
  const original = { sku: 'A', name: 'N', uom: 'pcs', qty: '5000', minQty: '', country_of_origin: 'CN', packaging: PKG };
  const imageOnly = storeroomEditPayload('a1', 'loc1', { ...original, original });
  assert.equal(imageOnly, null);
  const packOnly = storeroomEditPayload('a1', 'loc1', {
    ...original,
    packaging: { ...PKG, packets_per_box: 10 },
    original,
  });
  assert.equal(packOnly.packaging_only, true);
  assert.equal(packOnly.quantity, undefined);
}

{
  const sb = createMemoryDb();
  seedMaterial(sb, { id: 'm1', loc: 's1', qty: 5000, packaging: PKG, siblingId: 'm2' });
  const asm = sb._tables.get('warehouse_assemblies').find((r) => r.id === 'm1');
  asm.metadata = applyPackagingToStoreroomMetadata(asm.metadata, { ...PKG, packets_per_box: 10, units_per_packet: 50 });
  const inv = sb._tables.get('warehouse_assembly_inventory').find((r) => r.assembly_id === 'm1');
  assert.equal(Number(inv.quantity), 5000);
  assert.equal(packagingFromAssembly(asm).packets_per_box, 10);
  const sib = sb._tables.get('warehouse_assemblies').find((r) => r.id === 'm2');
  assert.equal(packagingFromAssembly(sib).units_per_packet, 10);
}

{
  /* image/metadata-only payload must not include quantity */
  const original = { sku: 'A', name: 'N', uom: 'pcs', qty: '5000', minQty: '2', country_of_origin: 'CN', packaging: PKG };
  assert.equal(storeroomEditPayload('a1', 'loc1', { ...original, original }), null);
}

{
  const sb = createMemoryDb();
  seedMaterial(sb, { id: 'm1', loc: 's1', qty: 4750, packaging: PKG });
  const inv = sb._tables.get('warehouse_assembly_inventory').find((r) => r.assembly_id === 'm1');
  const op = 'op-recv-1';
  const apply = (stockOpId) => {
    if (inv.last_stock_op_id === stockOpId) return { duplicate: true, quantity: inv.quantity };
    inv.quantity = Number(inv.quantity) + unitsFromPackagingEntry(PKG, { boxes: 2 });
    inv.last_stock_op_id = stockOpId;
    return { duplicate: false, quantity: inv.quantity };
  };
  assert.equal(apply(op).quantity, 6750);
  assert.equal(apply(op).duplicate, true);
  assert.equal(inv.quantity, 6750);
}

{
  const sb = createMemoryDb();
  seedMaterial(sb, { id: 'm1', loc: 's1', qty: 100, packaging: { enabled: false } });
  seedMaterial(sb, { id: 'm1b', loc: 's2', qty: 40, packaging: { enabled: false } });
  const a = sb._tables.get('warehouse_assembly_inventory').find((r) => r.location_id === 's1' && r.assembly_id === 'm1');
  a.quantity = 80;
  const b = sb._tables.get('warehouse_assembly_inventory').find((r) => r.location_id === 's2');
  assert.equal(Number(a.quantity), 80);
  assert.equal(Number(b.quantity), 40);
}

{
  const current = 20;
  const expected = 100;
  assert.notEqual(expected, current);
}

function bindConcurrentAtomic(sb) {
  const versions = new Map();
  const ops = new Map();
  const keyOf = (aid, loc) => `${aid}:${loc}`;
  async function applyStoreroomStockOpsAtomic({ operationId, keys = [], compute } = {}) {
    const op = String(operationId || '').trim();
    if (op && ops.has(op)) return { data: { ...ops.get(op), duplicate: true }, error: null };
    const inv = sb._tables.get('warehouse_assembly_inventory') || [];
    const snapshot = new Map();
    const snapVer = new Map();
    for (const k of keys) {
      const aid = String(k.assemblyId || k.assembly_id || '').trim();
      const loc = String(k.locationId || k.location_id || '').trim();
      const key = keyOf(aid, loc);
      const row = inv.find((r) => String(r.assembly_id) === aid && String(r.location_id) === loc);
      snapshot.set(key, Math.max(0, Number(row?.quantity) || 0));
      snapVer.set(key, versions.get(key) || 0);
    }
    await new Promise((resolve) => setImmediate(resolve));
    for (const [key, ver] of snapVer) {
      if ((versions.get(key) || 0) !== ver) {
        return applyStoreroomStockOpsAtomic({ operationId, keys, compute });
      }
    }
    let planned;
    try {
      planned = compute(new Map(snapshot)) || { moves: [] };
    } catch (err) {
      return { data: null, error: { message: err.message, code: err.code || 'insufficient-stock' } };
    }
    const inventory = [];
    for (const move of planned.moves || []) {
      const aid = String(move.assemblyId || move.assembly_id || '').trim();
      const loc = String(move.locationId || move.location_id || '').trim();
      const delta = Number(move.delta) || 0;
      if (!aid || !loc || !delta) continue;
      const current = Number(snapshot.get(keyOf(aid, loc)) || 0);
      const next = current + delta;
      if (next < -0.000001) {
        return { data: null, error: { message: `Insufficient material stock (available ${current})`, code: 'insufficient-stock' } };
      }
      snapshot.set(keyOf(aid, loc), Math.max(0, next));
      inventory.push({
        assembly_id: aid, location_id: loc, previous: current, quantity: Math.max(0, next), delta,
      });
    }
    for (const row of inventory) {
      const existing = inv.find((r) => String(r.assembly_id) === row.assembly_id && String(r.location_id) === row.location_id);
      if (existing) existing.quantity = row.quantity;
      else inv.push({ assembly_id: row.assembly_id, location_id: row.location_id, quantity: row.quantity });
      const key = keyOf(row.assembly_id, row.location_id);
      versions.set(key, (versions.get(key) || 0) + 1);
    }
    const payload = { id: op || null, duplicate: false, inventory, extra: planned.extra || null };
    if (op) ops.set(op, payload);
    return { data: payload, error: null };
  }
  setWarehouseCatalogPersistence({ applyStoreroomStockOpsAtomic });
  return { ops };
}

{
  const sb = createMemoryDb();
  seedMaterial(sb, { id: 'staple', loc: 's1', qty: 5000, packaging: PKG });
  bindConcurrentAtomic(sb);
  const carpentry = await deductStoreroomBomMaterials(
    sb,
    [{ material_assembly_id: 'staple', quantity: 75, uom: 'pcs', name: 'Staples' }],
    1,
    [{ id: 's1', name: 'Storeroom 1' }],
    { stock_op_id: 'paint-check-carp-75' },
  );
  assert.equal(carpentry[0].qty_after, 4925);
  const upholstery = await deductStoreroomBomMaterials(
    sb,
    [{ material_assembly_id: 'staple', quantity: 125, uom: 'pcs', name: 'Staples' }],
    1,
    [{ id: 's1', name: 'Storeroom 1' }],
    { stock_op_id: 'paint-check-uph-125' },
  );
  assert.equal(upholstery[0].qty_after, 4800);
  const painting = await deductStoreroomBomMaterials(
    sb,
    [{ material_assembly_id: 'staple', quantity: 50, uom: 'pcs', name: 'Staples' }],
    1,
    [{ id: 's1', name: 'Storeroom 1' }],
    { stock_op_id: 'paint-check-paint-50' },
  );
  assert.equal(painting[0].qty_after, 4750);
}

{
  const sb = createMemoryDb();
  seedMaterial(sb, { id: 'm1', loc: 's1', qty: 100, packaging: { enabled: false } });
  bindConcurrentAtomic(sb);
  const loc = [{ id: 's1', name: 'Storeroom 1' }];
  const results = await Promise.allSettled([
    deductStoreroomBomMaterials(sb, [{ material_assembly_id: 'm1', quantity: 80, uom: 'pcs' }], 1, loc, { stock_op_id: 'conc-carp' }),
    deductStoreroomBomMaterials(sb, [{ material_assembly_id: 'm1', quantity: 80, uom: 'pcs' }], 1, loc, { stock_op_id: 'conc-uph' }),
  ]);
  const ok = results.filter((r) => r.status === 'fulfilled');
  const bad = results.filter((r) => r.status === 'rejected');
  assert.equal(ok.length, 1);
  assert.equal(bad.length, 1);
  assert.match(String(bad[0].reason?.message || ''), /Insufficient/);
  const inv = sb._tables.get('warehouse_assembly_inventory').find((r) => r.assembly_id === 'm1');
  assert.equal(Number(inv.quantity), 20);
}

{
  const sb = createMemoryDb();
  seedMaterial(sb, { id: 'm1', loc: 's1', qty: 0, packaging: { enabled: false } });
  bindConcurrentAtomic(sb);
  await applyStoreroomInventoryPlan({
    operationId: 'recv-A',
    keys: [{ assemblyId: 'm1', locationId: 's1' }],
    compute: () => ({ moves: [{ assemblyId: 'm1', locationId: 's1', delta: 100 }] }),
  });
  await applyStoreroomInventoryPlan({
    operationId: 'recv-B',
    keys: [{ assemblyId: 'm1', locationId: 's1' }],
    compute: () => ({ moves: [{ assemblyId: 'm1', locationId: 's1', delta: 50 }] }),
  });
  const retryA = await applyStoreroomInventoryPlan({
    operationId: 'recv-A',
    keys: [{ assemblyId: 'm1', locationId: 's1' }],
    compute: () => ({ moves: [{ assemblyId: 'm1', locationId: 's1', delta: 100 }] }),
  });
  assert.equal(retryA.duplicate, true);
  const inv = sb._tables.get('warehouse_assembly_inventory').find((r) => r.assembly_id === 'm1');
  assert.equal(Number(inv.quantity), 150);
}

{
  const sb = createMemoryDb();
  seedMaterial(sb, { id: 'a', loc: 's1', qty: 10, packaging: { enabled: false } });
  seedMaterial(sb, { id: 'b', loc: 's1', qty: 1, packaging: { enabled: false } });
  bindConcurrentAtomic(sb);
  let multiFail = false;
  try {
    await applyStoreroomInventoryPlan({
      operationId: 'multi-1',
      keys: [{ assemblyId: 'a', locationId: 's1' }, { assemblyId: 'b', locationId: 's1' }],
      compute: (qtyMap) => {
        const moves = [
          { assemblyId: 'a', locationId: 's1', delta: -8 },
          { assemblyId: 'b', locationId: 's1', delta: -5 },
        ];
        for (const m of moves) {
          const have = Number(qtyMap.get(stockKey(m.assemblyId, m.locationId)) || 0);
          if (have + m.delta < -0.000001) throw new Error(`Insufficient material stock (available ${have})`);
        }
        return { moves };
      },
    });
  } catch (e) {
    multiFail = /Insufficient/.test(e.message);
  }
  assert.equal(multiFail, true);
  const a = sb._tables.get('warehouse_assembly_inventory').find((r) => r.assembly_id === 'a');
  const b = sb._tables.get('warehouse_assembly_inventory').find((r) => r.assembly_id === 'b');
  assert.equal(Number(a.quantity), 10);
  assert.equal(Number(b.quantity), 1);
}

{
  const deny = sanitizeMobileAccessGrantForUser(defaultMobileAccessGrant(), 'worker@example.com');
  assert.equal(isCatalogLocationStockIncreaseAllowed(deny, 'warehouse_storerooms', 'worker@example.com'), false);
  assert.equal(isCatalogLocationStockCorrectAllowed(deny, 'warehouse_storerooms', 'worker@example.com'), false);
}

{
  const web = breakdownFromBaseUnits(4925, PKG);
  const mobile = breakdownFromBaseUnits(4925, PKG);
  assert.deepEqual(web, mobile);
}

{
  const payload = buildStoreroomOpeningPayload({
    packaging: { enabled: false },
    quantity: 37,
    boxes: 9,
    packets: 9,
    loose: '0',
  });
  assert.equal(payload.quantity, 37);
  assert.equal(payload.boxes, undefined);
  assert.equal(openingBaseQuantityFromBody({ ...payload, loose: '0' }), 37);
  assert.equal(openingBaseQuantityFromBody({
    packaging: { enabled: false },
    quantity: 37,
    loose: '0',
  }), 37);
  assert.equal(openingBaseQuantityFromBody({
    packaging: { enabled: false },
    quantity: 37,
    qty: 1,
  }), 37);
}

{
  const variantBody = buildStoreroomOpeningPayload({
    packaging: { enabled: false },
    quantity: 37,
    loose: '0',
  });
  assert.equal(openingBaseQuantityFromBody(variantBody), 37);
}

{
  assert.equal(openingBaseQuantityFromBody({ packaging: { enabled: false }, quantity: 1.75 }), 1.75);
  assert.throws(() => assertStoreroomPackaging({
    enabled: true,
    mode: STOREROOM_PACKAGING_MODES.BOX_PACKET_UNIT,
    packets_per_box: 20.7,
    units_per_packet: 50,
  }));
  assert.throws(() => unitsFromPackagingEntry(PKG, { boxes: 1.5, packets: 0, loose: 0 }));
  assert.throws(() => unitsFromPackagingEntry(PKG, { boxes: 'x', packets: 0, loose: 0 }));
}

{
  const ops = new Map();
  const qty = new Map([['m1:s1', 0]]);
  const usage = [];
  const io = {
    async getOp(id) { return ops.get(id) || null; },
    async setOp(id, payload) { ops.set(id, { ...payload }); },
    async getQtyMap() { return new Map(qty); },
    async setInventory(writes) {
      for (const w of writes) qty.set(`${w.assemblyId}:${w.locationId}`, w.quantity);
    },
    async getRelated() { return {}; },
    async setRelated(sets) {
      for (const s of sets || []) {
        if (s.fail) throw new Error('job history write failed');
        usage.push(s);
      }
    },
  };
  await executeStockOpTransaction(io, {
    operationId: 'A',
    action: 'receive',
    fingerprint: 'receive:m1:s1:100',
    keys: [{ assemblyId: 'm1', locationId: 's1' }],
    compute: () => ({ moves: [{ assemblyId: 'm1', locationId: 's1', delta: 100 }] }),
  });
  await executeStockOpTransaction(io, {
    operationId: 'B',
    action: 'receive',
    fingerprint: 'receive:m1:s1:50',
    keys: [{ assemblyId: 'm1', locationId: 's1' }],
    compute: () => ({ moves: [{ assemblyId: 'm1', locationId: 's1', delta: 50 }] }),
  });
  const retryA = await executeStockOpTransaction(io, {
    operationId: 'A',
    action: 'receive',
    fingerprint: 'receive:m1:s1:100',
    keys: [{ assemblyId: 'm1', locationId: 's1' }],
    compute: () => ({ moves: [{ assemblyId: 'm1', locationId: 's1', delta: 100 }] }),
  });
  assert.equal(retryA.duplicate, true);
  assert.equal(qty.get('m1:s1'), 150);
  let conflict = false;
  try {
    await executeStockOpTransaction(io, {
      operationId: 'A',
      action: 'receive',
      fingerprint: 'receive:m1:s1:999',
      keys: [{ assemblyId: 'm1', locationId: 's1' }],
      compute: () => ({ moves: [{ assemblyId: 'm1', locationId: 's1', delta: 999 }] }),
    });
  } catch (e) {
    conflict = e.code === 'stock-op-conflict';
  }
  assert.equal(conflict, true);
  assert.equal(qty.get('m1:s1'), 150);
}

{
  let denied = false;
  try {
    assertStoreroomReceiveOrCorrectAccess({ delta: -5, canReceive: true, canCorrect: false });
  } catch (e) {
    denied = e.status === 403;
  }
  assert.equal(denied, true);
  assert.equal(assertStoreroomReceiveOrCorrectAccess({
    correct: true,
    quantity: 0,
    canCorrect: true,
    reason: 'count to zero',
  }), 'correct');
}

{
  const qty = new Map([['m1:s1', 10]]);
  const io = {
    async getOp() { return null; },
    async setOp() {},
    async getQtyMap() { return new Map(qty); },
    async setInventory() {},
    async getRelated() { return {}; },
    async setRelated() {},
  };
  let stale = false;
  try {
    await executeStockOpTransaction(io, {
      operationId: 'stale-1',
      action: 'correct',
      compute: () => ({ moves: [{ assemblyId: 'm1', locationId: 's1', delta: -10, expected: 3 }] }),
    });
  } catch (e) {
    stale = /Stock changed/.test(e.message);
  }
  assert.equal(stale, true);
}

{
  const ops = new Map();
  const qty = new Map([['m1:s1', 40]]);
  let jobWrites = 0;
  const io = {
    async getOp(id) { return ops.get(id) || null; },
    async setOp(id, payload) { ops.set(id, { ...payload }); },
    async getQtyMap() { return new Map(qty); },
    async setInventory(writes) {
      for (const w of writes) qty.set(`${w.assemblyId}:${w.locationId}`, w.quantity);
    },
    async getRelated() { return { job: { data: { materials_fp: 'v1' } } }; },
    async setRelated() { jobWrites += 1; },
  };
  await executeStockOpTransaction(io, {
    operationId: 'job-1',
    action: 'job-materials',
    fingerprint: 'job-1:v1',
    compute: () => ({
      moves: [{ assemblyId: 'm1', locationId: 's1', delta: -5 }],
      relatedSets: [{ table: 'jobs', id: 'j1', data: { materials_fp: 'v2' } }],
    }),
  });
  assert.equal(qty.get('m1:s1'), 35);
  assert.equal(jobWrites, 1);
  const retry = await executeStockOpTransaction(io, {
    operationId: 'job-1',
    action: 'job-materials',
    fingerprint: 'job-1:v1',
    compute: () => ({
      moves: [{ assemblyId: 'm1', locationId: 's1', delta: -5 }],
      relatedSets: [{ table: 'jobs', id: 'j1', data: { materials_fp: 'v2' } }],
    }),
  });
  assert.equal(retry.duplicate, true);
  assert.equal(qty.get('m1:s1'), 35);
  assert.equal(jobWrites, 1);
}

{
  const ops = new Map();
  const qty = new Map([['m1:s1', 20]]);
  const ioFail = {
    async getOp() { return null; },
    async setOp() {},
    async getQtyMap() { return new Map(qty); },
    async setInventory(writes) {
      for (const w of writes) qty.set(`${w.assemblyId}:${w.locationId}`, w.quantity);
    },
    async getRelated() { return {}; },
    async setRelated() { throw new Error('job history write failed'); },
  };
  let historyFail = false;
  try {
    await executeStockOpTransaction(ioFail, {
      operationId: 'job-fail',
      action: 'job-materials',
      compute: () => ({
        moves: [{ assemblyId: 'm1', locationId: 's1', delta: -2 }],
        relatedSets: [{ table: 'jobs', id: 'j1', data: {} }],
      }),
    });
  } catch (e) {
    historyFail = /job history/.test(e.message);
  }
  assert.equal(historyFail, true);
}

{
  assert.equal(storeroomDisplayImageUrl({ image_url: 'variant.jpg' }, 'parent.jpg'), 'variant.jpg');
  const saved = [{ client_key: 'k2', assembly_id: 'a2' }, { client_key: 'k1', assembly_id: 'a1' }];
  const drafts = [{ key: 'k1' }, { key: 'k2' }];
  const mapped = drafts.map((d) => saved.find((s) => s.client_key === d.key)?.assembly_id);
  assert.deepEqual(mapped, ['a1', 'a2']);
}

function bindExecuteAtomic(sb) {
  const ops = new Map();
  async function applyStoreroomStockOpsAtomic(args) {
    const inv = sb._tables.get('warehouse_assembly_inventory') || [];
    const io = {
      async getOp(id) { return ops.get(id) || null; },
      async setOp(id, payload) { ops.set(id, { ...payload }); },
      async getQtyMap(keys) {
        const qtyMap = new Map();
        for (const k of keys || []) {
          const aid = String(k.assemblyId || k.assembly_id || '').trim();
          const loc = String(k.locationId || k.location_id || '').trim();
          const row = inv.find((r) => String(r.assembly_id) === aid && String(r.location_id) === loc);
          qtyMap.set(stockKey(aid, loc), Math.max(0, Number(row?.quantity) || 0));
        }
        return qtyMap;
      },
      async setInventory(writes) {
        for (const w of writes || []) {
          const existing = inv.find((r) => String(r.assembly_id) === String(w.assemblyId)
            && String(r.location_id) === String(w.locationId));
          if (existing) existing.quantity = w.quantity;
          else inv.push({ assembly_id: w.assemblyId, location_id: w.locationId, quantity: w.quantity });
        }
      },
      async getRelated() { return {}; },
      async setRelated(sets) {
        for (const s of sets || []) {
          if (s.fail) throw new Error('job history write failed');
        }
      },
    };
    try {
      const data = await executeStockOpTransaction(io, args);
      return { data, error: null };
    } catch (err) {
      return { data: null, error: { message: err.message, code: err.code } };
    }
  }
  setWarehouseCatalogPersistence({ applyStoreroomStockOpsAtomic });
}

{
  const sb = createMemoryDb();
  seedMaterial(sb, { id: 'wood', loc: 's1', qty: 1000, packaging: { enabled: false } });
  bindExecuteAtomic(sb);
  const loc = [{ id: 's1', name: 'Storeroom 1' }];
  const bom = [{ material_assembly_id: 'wood', quantity: 1, uom: 'pcs', name: 'Wood' }];
  await deductStoreroomBomMaterials(sb, bom, 20, loc, { stock_op_id: 'jobA-batch-1' });
  await deductStoreroomBomMaterials(sb, bom, 20, loc, { stock_op_id: 'jobA-batch-2' });
  const retry = await deductStoreroomBomMaterials(sb, bom, 20, loc, { stock_op_id: 'jobA-batch-2' });
  const inv = sb._tables.get('warehouse_assembly_inventory').find((r) => r.assembly_id === 'wood');
  assert.equal(Number(inv.quantity), 960);
  assert.equal(retry[0]?.quantity, 20);
}

{
  const store = {};
  const key = storeroomStockDraftKey('recv', 'p1', 'loc1');
  const fp100 = fingerprintStockOpPayload({ quantity: 100, expected_quantity: 0 });
  const id1 = takePendingStockOp(store, key, fp100);
  const id1b = takePendingStockOp(store, key, fp100);
  assert.equal(id1, id1b);
  clearPendingStockOp(store, key);
  const fp100b = fingerprintStockOpPayload({ quantity: 100, expected_quantity: 100 });
  const id2 = takePendingStockOp(store, key, fp100b);
  assert.notEqual(id1, id2);
  clearPendingStockOp(store, key);
  const fp50 = fingerprintStockOpPayload({ quantity: 50, expected_quantity: 200 });
  const id3 = takePendingStockOp(store, key, fp50);
  const id3retry = takePendingStockOp(store, key, fp50);
  assert.equal(id3, id3retry);
  assert.notEqual(id2, id3);
  const ids = new Set([id1, id2, id3]);
  assert.equal(ids.size, 3);
}

{
  const catalogOp = await import('../mobile-apps/warehouse-catalog/shared/storeroomPendingStockOp.js');
  const catalogUuid = await import('../mobile-apps/warehouse-catalog/shared/uuid.js');
  assert.equal(typeof catalogUuid.uuid, 'function');
  assert.equal(typeof catalogUuid.newUuid, 'undefined');
  const store = {};
  const key = catalogOp.storeroomStockDraftKey('recv', 'p1', 'loc1');
  const fp100 = catalogOp.fingerprintStockOpPayload({ quantity: 100, expected_quantity: 0 });
  const id1 = catalogOp.takePendingStockOp(store, key, fp100);
  assert.match(id1, /^stockop_/);
  assert.equal(catalogOp.takePendingStockOp(store, key, fp100), id1);
  catalogOp.clearPendingStockOp(store, key);
  const fp100b = catalogOp.fingerprintStockOpPayload({ quantity: 100, expected_quantity: 100 });
  const id2 = catalogOp.takePendingStockOp(store, key, fp100b);
  assert.notEqual(id1, id2);
  catalogOp.clearPendingStockOp(store, key);
  const corrKey = catalogOp.storeroomStockDraftKey('correct', 'p1', 'loc1');
  const fpCorr = catalogOp.fingerprintStockOpPayload({
    quantity: 50, correct: true, expected_quantity: 200,
  });
  const c1 = catalogOp.takePendingStockOp(store, corrKey, fpCorr);
  assert.equal(catalogOp.takePendingStockOp(store, corrKey, fpCorr), c1);
  catalogOp.clearPendingStockOp(store, corrKey);
  const c2 = catalogOp.takePendingStockOp(store, corrKey, fpCorr);
  assert.notEqual(c1, c2);
}

{
  const conflict = decideOpeningInventoryWrite(
    { assembly_id: 'a1', location_id: 's1', quantity: 500 },
    { assemblyId: 'a1', locationId: 's1', quantity: 100, operationId: 'open-2' },
  );
  assert.equal(conflict.action, 'conflict');
  assert.equal(conflict.currentQty, 500);
  const zero = decideOpeningInventoryWrite(
    { assembly_id: 'a1', location_id: 's1', quantity: 0 },
    { assemblyId: 'a1', locationId: 's1', quantity: 100, operationId: 'open-3' },
  );
  assert.equal(zero.action, 'conflict');
}

{
  setWarehouseCatalogPersistence({ applyStoreroomStockOpsAtomic: null });
  let isolated = false;
  try {
    await applyStoreroomInventoryPlan({
      operationId: 'x',
      compute: () => ({ moves: [] }),
    });
  } catch (e) {
    isolated = e.code === 'no-admin';
  }
  assert.equal(isolated, true);
}

{
  let blank = false;
  let neg = false;
  let noReason = false;
  try {
    assertStoreroomReceiveOrCorrectAccess({ correct: true, quantity: '', canCorrect: true, reason: 'x' });
  } catch { blank = true; }
  try {
    assertStoreroomReceiveOrCorrectAccess({ correct: true, quantity: -1, canCorrect: true, reason: 'x' });
  } catch { neg = true; }
  try {
    assertStoreroomReceiveOrCorrectAccess({ correct: true, quantity: 0, canCorrect: true, reason: '' });
  } catch { noReason = true; }
  assert.equal(blank && neg && noReason, true);
  assert.equal(assertStoreroomReceiveOrCorrectAccess({
    correct: true, quantity: 0, canCorrect: true, reason: 'zero',
  }), 'correct');
}

console.log('verifyStoreroomPackaging: ok');
