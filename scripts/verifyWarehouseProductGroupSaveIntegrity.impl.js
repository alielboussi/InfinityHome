import { storeroomEditPayload } from '../src/utils/storeroomEditPayload.js';
import assert from 'node:assert/strict';
import { WAREHOUSE_FACTORY_LOCATION_ID } from '../src/constants/warehouseShowroomLocations.js';
import { WAREHOUSE_FLOOR_2_LOCATION_NAME } from '../src/constants/warehouseFloorLocations.js';
import {
  canonicalVariantAssemblyId,
  decideOpeningInventoryWrite,
  generateProductCreateOperationId,
  generateVariantClientKey,
} from '../src/utils/warehouseProductGroups.js';
import {
  ensureWarehouseFloorInventoryZeros,
  patchWarehouseAssemblyFields,
  saveWarehouseAssembly,
  saveWarehouseProductWithVariants,
  setWarehouseAssemblyQuantity,
  setWarehouseCatalogPersistence as setCatalogDb,
} from '../src/services/warehouseCatalog.js';
import { readCountryOfOrigin } from '../src/utils/countryOfOrigin.js';
import { setWarehouseCatalogPersistence } from '../src/utils/warehouseCatalogPersistence.js';
import { createStoreroomMaterial, updateStoreroomMaterial } from '../src/utils/storeroomStockMutations.js';
import {
  COUNTRY_OF_ORIGIN_REQUIRED_MESSAGE,
  inheritDefaultCountryOfOrigin,
  interactiveCreateDraftReset,
} from '../src/utils/countryOfOrigin.js';
import { saveAssemblyForMobile } from '../server/lib/warehouseCatalogMobile.js';

const FLOOR2_ID = 'loc-floor-2';
const FARM_ID = 'loc-farm';
const STORE_ID = 'loc-storeroom';

function createMemoryDb(fail = {}) {
  const tables = new Map();
  const stats = { openingWrites: [] };
  let seq = 1;
  let claimChain = Promise.resolve();
  let openingChain = Promise.resolve();
  const getRows = (name) => {
    if (!tables.has(name)) tables.set(name, []);
    return tables.get(name);
  };
  const matches = (row, filters) => filters.every((f) => (
    row[f.col] === f.val || String(row[f.col]) === String(f.val)
  ));
  const throwFail = (message) => {
    const err = new Error(message);
    throw err;
  };

  function from(table) {
    const state = { table, filters: [], op: 'select', payload: null, conflict: '' };
    const api = {};
    const execute = async () => {
      const rows = getRows(table);
      if (state.op === 'select') {
        return { data: rows.filter((row) => matches(row, state.filters)), error: null };
      }
      if (state.op === 'insert') {
        if (table === 'warehouse_assemblies') {
          if (fail.beforeChild) throwFail('injected:before_child_insert');
          if (fail.secondSibling && rows.length >= 1) throwFail('injected:second_sibling');
        }
        const payload = state.payload && !Array.isArray(state.payload) ? [state.payload] : (state.payload || []);
        const created = [];
        for (const row of payload) {
          const id = row.id || `id-${seq++}`;
          const existingById = rows.find((existing) => String(existing.id) === String(id));
          if (existingById) {
            if (fail.replaceOnSet) {
              Object.assign(existingById, row, { id });
              created.push(existingById);
              continue;
            }
            return { data: null, error: { message: 'ALREADY_EXISTS', code: 'already-exists' } };
          }
          const next = { ...row, id };
          rows.push(next);
          created.push(next);
        }
        if (table === 'warehouse_assemblies' && fail.afterChild) {
          fail.afterChildArmed = true;
        }
        return { data: created, error: null };
      }
      if (state.op === 'update') {
        if (fail.afterChildArmed && table === 'warehouse_assembly_locations') {
          fail.afterChildArmed = false;
          throwFail('injected:after_child');
        }
        if (fail.beforeCommit && table === 'warehouse_sku_reservations' && state.payload?.committed_assembly_id) {
          throwFail('injected:before_commit');
        }
        const found = rows.filter((row) => matches(row, state.filters));
        found.forEach((row) => Object.assign(row, state.payload));
        return { data: found, error: null };
      }
      if (state.op === 'delete') {
        if (fail.afterChildArmed && table === 'warehouse_assembly_locations') {
          fail.afterChildArmed = false;
          throwFail('injected:after_child');
        }
        for (let i = rows.length - 1; i >= 0; i -= 1) {
          if (matches(rows[i], state.filters)) rows.splice(i, 1);
        }
        return { data: [], error: null };
      }
      if (state.op === 'upsert') {
        const payload = Array.isArray(state.payload) ? state.payload : [state.payload];
        const out = [];
        for (const row of payload) {
          const qty = Number(row.quantity);
          const existingPreview = (() => {
            const keyCols = String(state.conflict || '').split(',').map((s) => s.trim()).filter(Boolean);
            if (!keyCols.length) return null;
            return rows.find((r) => keyCols.every((col) => String(r[col]) === String(row[col]))) || null;
          })();
          const applyingOpening = table === 'warehouse_assembly_inventory'
            && String(row.opening_create_operation_id || '').trim()
            && (!existingPreview
              || existingPreview.opening_placeholder === true
              || !String(existingPreview.opening_create_operation_id || '').trim());
          if (applyingOpening && Number.isFinite(qty) && qty > 0) {
            if (fail.openingStock) throwFail('injected:opening_stock');
            if (fail.floor2Stock && String(row.location_id) === FLOOR2_ID) throwFail('injected:floor2_stock');
            stats.openingWrites.push({ ...row });
          }
          const keyCols = String(state.conflict || '').split(',').map((s) => s.trim()).filter(Boolean);
          let existing = null;
          if (keyCols.length) {
            existing = rows.find((r) => keyCols.every((col) => String(r[col]) === String(row[col])));
          }
          if (existing) Object.assign(existing, row);
          else {
            const next = { id: row.id || `id-${seq++}`, ...row };
            rows.push(next);
            existing = next;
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
    api.insert = (payload) => { state.op = 'insert'; state.payload = payload; return api; };
    api.update = (payload) => { state.op = 'update'; state.payload = payload; return api; };
    api.delete = () => { state.op = 'delete'; return api; };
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
    api.single = async () => {
      const res = await execute();
      const row = Array.isArray(res.data) ? res.data[0] : res.data;
      return { data: row || null, error: res.error };
    };
    api.then = (onF, onR) => execute().then(onF, onR);
    return api;
  }

  function inventoryRowExists(rows, id, data) {
    if (rows.some((row) => String(row.id) === String(id))) return true;
    if (data?.assembly_id && data?.location_id) {
      return rows.some((row) => (
        String(row.assembly_id) === String(data.assembly_id)
        && String(row.location_id) === String(data.location_id)
      ));
    }
    return false;
  }

  function createDocIfAbsent(table, id, data) {
    const run = async () => {
      if (table === 'warehouse_assemblies') {
        if (fail.beforeChild) throwFail('injected:before_child_insert');
        if (fail.secondSibling && getRows(table).length >= 1) throwFail('injected:second_sibling');
      }
      await Promise.resolve();
      const rows = getRows(table);
      if (inventoryRowExists(rows, id, data) || rows.some((row) => String(row.id) === String(id))) {
        return { data: null, error: { message: 'ALREADY_EXISTS', code: 'already-exists' } };
      }
      if (typeof fail.beforePlaceholderWrite === 'function' && table === 'warehouse_assembly_inventory') {
        await fail.beforePlaceholderWrite({ table, id, data, rows });
      }
      await Promise.resolve();
      if (inventoryRowExists(rows, id, data) || rows.some((row) => String(row.id) === String(id))) {
        return { data: null, error: { message: 'ALREADY_EXISTS', code: 'already-exists' } };
      }
      const row = { id, ...data };
      rows.push(row);
      if (table === 'warehouse_assemblies' && fail.afterChild) {
        fail.afterChildArmed = true;
      }
      return { data: row, error: null };
    };
    const pending = claimChain.then(run, run);
    claimChain = pending.then(() => undefined, () => undefined);
    return pending;
  }

  async function applyOpeningInventoryIfSafe({ assemblyId, locationId, quantity, operationId } = {}) {
    const run = async () => {
      await Promise.resolve();
      const rows = getRows('warehouse_assembly_inventory');
      const findExisting = () => rows.find((row) => (
        String(row.assembly_id) === String(assemblyId)
        && String(row.location_id) === String(locationId)
      )) || null;
      findExisting();
      if (typeof fail.afterOpeningRead === 'function') {
        await fail.afterOpeningRead({ rows, assemblyId, locationId, quantity, operationId });
      }
      await Promise.resolve();
      const existing = findExisting();
      const qty = Math.max(0, Number(quantity) || 0);
      if (qty > 0) {
        if (fail.openingStock) throwFail('injected:opening_stock');
        if (fail.floor2Stock && String(locationId) === FLOOR2_ID) throwFail('injected:floor2_stock');
      }
      const decision = decideOpeningInventoryWrite(existing, {
        assemblyId,
        locationId,
        quantity,
        operationId,
      });
      if (decision.action === 'skip') return { data: { skipped: true }, error: null };
      if (decision.action === 'conflict') {
        return {
          data: null,
          error: { message: decision.message, code: 'opening-stock-conflict', currentQty: decision.currentQty },
        };
      }
      if (qty > 0) stats.openingWrites.push({ ...decision.row });
      if (existing) Object.assign(existing, decision.row);
      else rows.push({ id: `id-${seq++}`, ...decision.row });
      return { data: { wrote: true }, error: null };
    };
    const pending = openingChain.then(run, run);
    openingChain = pending.then(() => undefined, () => undefined);
    return pending;
  }

  getRows('locations').push(
    { id: WAREHOUSE_FACTORY_LOCATION_ID, name: 'Warehouse' },
    { id: FLOOR2_ID, name: WAREHOUSE_FLOOR_2_LOCATION_NAME },
    { id: FARM_ID, name: 'Farm', metadata: { farm_warehouse: true } },
    { id: STORE_ID, name: 'Carpentry storeroom' },
  );

  async function applyStoreroomStockOpsAtomic({ operationId, keys = [], compute } = {}) {
    const op = String(operationId || '').trim();
    const ops = getRows('warehouse_stock_operations');
    if (op) {
      const existing = ops.find((row) => String(row.id) === op);
      if (existing) return { data: { ...existing, duplicate: true }, error: null };
    }
    const inv = getRows('warehouse_assembly_inventory');
    const qtyMap = new Map();
    const keyOf = (aid, loc) => `${aid}:${loc}`;
    for (const k of keys) {
      const aid = String(k.assemblyId || k.assembly_id || '').trim();
      const loc = String(k.locationId || k.location_id || '').trim();
      if (!aid || !loc) continue;
      const row = inv.find((r) => String(r.assembly_id) === aid && String(r.location_id) === loc);
      qtyMap.set(keyOf(aid, loc), Math.max(0, Number(row?.quantity) || 0));
    }
    let planned;
    try {
      planned = compute(qtyMap) || { moves: [] };
    } catch (err) {
      return { data: null, error: { message: err.message, code: err.code || 'firestore' } };
    }
    const inventory = [];
    for (const move of planned.moves || []) {
      const aid = String(move.assemblyId || move.assembly_id || '').trim();
      const loc = String(move.locationId || move.location_id || '').trim();
      const delta = Number(move.delta) || 0;
      if (!aid || !loc || !delta) continue;
      const current = Number(qtyMap.get(keyOf(aid, loc)) || 0);
      if (move.expected != null && String(move.expected).trim() !== ''
        && Number(move.expected) !== current) {
        return { data: null, error: { message: 'Stock changed. Refresh and try again.', code: 'stale' } };
      }
      const next = current + delta;
      if (next < -0.000001) {
        return { data: null, error: { message: `Insufficient material stock (available ${current})`, code: 'insufficient-stock' } };
      }
      qtyMap.set(keyOf(aid, loc), Math.max(0, next));
      inventory.push({
        assembly_id: aid,
        location_id: loc,
        previous: current,
        quantity: Math.max(0, next),
        delta,
      });
    }
    for (const row of inventory) {
      const existing = inv.find((r) => String(r.assembly_id) === row.assembly_id && String(r.location_id) === row.location_id);
      if (existing) existing.quantity = row.quantity;
      else inv.push({ assembly_id: row.assembly_id, location_id: row.location_id, quantity: row.quantity });
    }
    const payload = {
      id: op || null,
      duplicate: false,
      inventory,
      extra: planned.extra || null,
    };
    if (op) ops.push(payload);
    return { data: payload, error: null };
  }

  return {
    from,
    createDocIfAbsent,
    applyOpeningInventoryIfSafe,
    applyStoreroomStockOpsAtomic,
    tables,
    stats,
    fail,
  };
}

function snapshot(db) {
  const groups = db.tables.get('warehouse_product_groups') || [];
  const children = (db.tables.get('warehouse_assemblies') || []).filter((row) => row.metadata?.product_group_id || row.metadata?.create_operation_id);
  const reservations = db.tables.get('warehouse_sku_reservations') || [];
  const committed = reservations.filter((row) => row.committed_assembly_id);
  const uncommitted = reservations.filter((row) => !row.committed_assembly_id);
  const stock = (db.tables.get('warehouse_assembly_inventory') || [])
    .filter((row) => Number(row.quantity) > 0)
    .reduce((sum, row) => sum + Number(row.quantity || 0), 0);
  return {
    parents: groups.length,
    children: children.length,
    committed: committed.length,
    uncommitted: uncommitted.length,
    openingWrites: db.stats.openingWrites.length,
    stock,
  };
}

function basePayload({ operationId, clientKey, portal = 'warehouse-products', qty = 10, extraVariants = [] }) {
  const variants = [
    {
      client_key: clientKey,
      variant_name: 'Brown',
      name: 'Chair Brown',
      floor1_qty: portal === 'warehouse-products' ? qty : undefined,
      floor2_wip_qty: portal === 'warehouse-floor-2' ? qty : undefined,
      farm_qty: portal === 'warehouse-farm-1' ? qty : undefined,
      create_portal: portal,
      warehouse_location_id: portal === 'warehouse-farm-1' ? FARM_ID : WAREHOUSE_FACTORY_LOCATION_ID,
      inventory_mode: 'finished',
    },
    ...extraVariants,
  ];
  return {
    name: 'Chair',
    create_operation_id: operationId,
    create_portal: portal,
    catalog_scope: portal,
    inventory_mode: 'finished',
    warehouse_location_id: portal === 'warehouse-farm-1' ? FARM_ID : WAREHOUSE_FACTORY_LOCATION_ID,
    variants,
  };
}

function bindDb(db) {
  const hooks = {
    db,
    createDocIfAbsent: db.createDocIfAbsent,
    applyOpeningInventoryIfSafe: db.applyOpeningInventoryIfSafe,
    applyStoreroomStockOpsAtomic: db.applyStoreroomStockOpsAtomic,
  };
  setWarehouseCatalogPersistence(hooks);
  setCatalogDb(hooks);
}

async function runSave(db, payload) {
  bindDb(db);
  return saveWarehouseProductWithVariants(payload);
}

function printRow(name, snap, pass) {
  return {
    Scenario: name,
    Parent: snap.parents,
    Child: snap.children,
    Committed: snap.committed,
    Uncommitted: snap.uncommitted,
    OpeningWrites: snap.openingWrites,
    FinalStock: snap.stock,
    Result: pass ? 'pass' : 'fail',
  };
}

export async function runWarehouseProductGroupSaveIntegrity() {
  const rows = [];
  const expectShape = (snap, { parents = 1, children = 1, committed = 1, uncommitted = 0, stock = 10, writes = 1 } = {}) => {
    assert.equal(snap.parents, parents, `parents ${JSON.stringify(snap)}`);
    assert.equal(snap.children, children, `children ${JSON.stringify(snap)}`);
    assert.equal(snap.committed, committed, `committed ${JSON.stringify(snap)}`);
    assert.equal(snap.uncommitted, uncommitted, `uncommitted ${JSON.stringify(snap)}`);
    assert.equal(snap.stock, stock, `stock ${JSON.stringify(snap)}`);
    assert.equal(snap.openingWrites, writes, `writes ${JSON.stringify(snap)}`);
  };

  async function scenario(name, fn) {
    try {
      const snap = await fn();
      rows.push(printRow(name, snap, true));
      return snap;
    } catch (err) {
      rows.push(printRow(name, {
        parents: '?',
        children: '?',
        committed: '?',
        uncommitted: '?',
        openingWrites: '?',
        stock: '?',
      }, false));
      throw err;
    }
  }

  await scenario('A normal qty 10', async () => {
    const db = createMemoryDb();
    const operationId = generateProductCreateOperationId();
    const clientKey = generateVariantClientKey();
    const payload = basePayload({ operationId, clientKey });
    await runSave(db, payload);
    const snap = snapshot(db);
    expectShape(snap);
    return snap;
  });

  const failThenRetry = async (failKey, name) => {
    const db = createMemoryDb({ [failKey]: true });
    const operationId = generateProductCreateOperationId();
    const clientKey = generateVariantClientKey();
    const payload = basePayload({ operationId, clientKey });
    await assert.rejects(() => runSave(db, payload));
    db.fail[failKey] = false;
    db.fail.afterChildArmed = false;
    await runSave(db, payload);
    const snap = snapshot(db);
    assert.equal(snap.parents, 1, `retry parents ${failKey} ${JSON.stringify(snap)}`);
    expectShape(snap);
    return snap;
  };

  await scenario('B fail before child + retry', () => failThenRetry('beforeChild'));
  await scenario('C fail after child + retry', () => failThenRetry('afterChild'));
  await scenario('D fail during stock + retry', () => failThenRetry('openingStock'));
  await scenario('E fail before SKU commit + retry', () => failThenRetry('beforeCommit'));

  await scenario('F fail second sibling + retry', async () => {
    const db = createMemoryDb({ secondSibling: true });
    const operationId = generateProductCreateOperationId();
    const k1 = generateVariantClientKey();
    const k2 = generateVariantClientKey();
    const payload = basePayload({
      operationId,
      clientKey: k1,
      extraVariants: [{
        client_key: k2,
        variant_name: 'Black',
        name: 'Chair Black',
        floor1_qty: 3,
        create_portal: 'warehouse-products',
        warehouse_location_id: WAREHOUSE_FACTORY_LOCATION_ID,
        inventory_mode: 'finished',
      }],
    });
    await assert.rejects(() => runSave(db, payload));
    db.fail.secondSibling = false;
    await runSave(db, payload);
    const snap = snapshot(db);
    expectShape(snap, { children: 2, committed: 2, stock: 13, writes: 2 });
    return snap;
  });

  await scenario('G lost success response retry', async () => {
    const db = createMemoryDb();
    const operationId = generateProductCreateOperationId();
    const clientKey = generateVariantClientKey();
    const payload = basePayload({ operationId, clientKey });
    await runSave(db, payload);
    await runSave(db, payload);
    const snap = snapshot(db);
    expectShape(snap);
    return snap;
  });

  await scenario('H repeated submit same operation', async () => {
    const db = createMemoryDb();
    const operationId = generateProductCreateOperationId();
    const clientKey = generateVariantClientKey();
    const payload = basePayload({ operationId, clientKey });
    await runSave(db, payload);
    await runSave(db, payload);
    await runSave(db, payload);
    const snap = snapshot(db);
    expectShape(snap);
    return snap;
  });

  await scenario('I retry incomplete child', async () => {
    const db = createMemoryDb({ openingStock: true });
    const operationId = generateProductCreateOperationId();
    const clientKey = generateVariantClientKey();
    const payload = basePayload({ operationId, clientKey });
    await assert.rejects(() => runSave(db, payload));
    assert.equal(snapshot(db).children, 1);
    assert.equal(snapshot(db).stock, 0);
    db.fail.openingStock = false;
    await runSave(db, payload);
    const snap = snapshot(db);
    expectShape(snap);
    return snap;
  });

  await scenario('J Floor 2 stock write failure + retry', async () => {
    const db = createMemoryDb({ floor2Stock: true });
    const operationId = generateProductCreateOperationId();
    const clientKey = generateVariantClientKey();
    const payload = basePayload({ operationId, clientKey, portal: 'warehouse-floor-2' });
    await assert.rejects(() => runSave(db, payload));
    db.fail.floor2Stock = false;
    await runSave(db, payload);
    const snap = snapshot(db);
    expectShape(snap);
    return snap;
  });

  await scenario('K independent second product', async () => {
    const db = createMemoryDb();
    await runSave(db, basePayload({
      operationId: generateProductCreateOperationId(),
      clientKey: generateVariantClientKey(),
    }));
    await runSave(db, basePayload({
      operationId: generateProductCreateOperationId(),
      clientKey: generateVariantClientKey(),
    }));
    const snap = snapshot(db);
    expectShape(snap, { parents: 2, children: 2, committed: 2, stock: 20, writes: 2 });
    return snap;
  });

  function storeSnapshot(db) {
    return {
      parents: (db.tables.get('warehouse_product_groups') || []).length,
      children: (db.tables.get('warehouse_assemblies') || []).length,
      committed: (db.tables.get('warehouse_sku_reservations') || []).filter((r) => r.committed_assembly_id).length,
      uncommitted: (db.tables.get('warehouse_sku_reservations') || []).filter((r) => !r.committed_assembly_id).length,
      openingWrites: db.stats.openingWrites.length,
      stock: (db.tables.get('warehouse_assembly_inventory') || []).reduce((s, r) => s + Number(r.quantity || 0), 0),
    };
  }

  const storeDb = createMemoryDb();
  bindDb(storeDb);
  const storeOp = generateProductCreateOperationId();
  const storeKey = generateVariantClientKey();
  const storePayload = {
    name: 'Plywood',
    location_id: STORE_ID,
    quantity: 0,
    default_uom: 'pcs',
    create_operation_id: storeOp,
    variants: [{ client_key: storeKey, variant_name: '18mm', quantity: 10, default_uom: 'pcs' }],
  };
  await createStoreroomMaterial(storeDb, storePayload);
  await createStoreroomMaterial(storeDb, storePayload);
  const storeSnap = storeSnapshot(storeDb);
  assert.equal(storeSnap.parents, 1);
  assert.equal(storeSnap.children, 1);
  assert.equal(storeSnap.committed, 1);
  assert.equal(storeSnap.stock, 10);
  rows.push(printRow('Storeroom grouped retry', storeSnap, true));

  await scenario('L two concurrent identical warehouse saves', async () => {
    const db = createMemoryDb();
    const payload = basePayload({
      operationId: generateProductCreateOperationId(),
      clientKey: generateVariantClientKey(),
    });
    await Promise.allSettled([runSave(db, payload), runSave(db, payload)]);
    const snap = snapshot(db);
    expectShape(snap);
    return snap;
  });

  await scenario('M five concurrent identical warehouse saves', async () => {
    const db = createMemoryDb();
    const payload = basePayload({
      operationId: generateProductCreateOperationId(),
      clientKey: generateVariantClientKey(),
    });
    await Promise.allSettled(Array.from({ length: 5 }, () => runSave(db, payload)));
    const snap = snapshot(db);
    expectShape(snap);
    return snap;
  });

  await scenario('N two concurrent identical storeroom saves', async () => {
    const db = createMemoryDb();
    bindDb(db);
    const payload = {
      name: 'Plywood',
      location_id: STORE_ID,
      quantity: 0,
      default_uom: 'pcs',
      create_operation_id: generateProductCreateOperationId(),
      variants: [{
        client_key: generateVariantClientKey(),
        variant_name: '18mm',
        quantity: 10,
        default_uom: 'pcs',
      }],
    };
    await Promise.allSettled([
      createStoreroomMaterial(db, payload),
      createStoreroomMaterial(db, payload),
    ]);
    const snap = storeSnapshot(db);
    expectShape(snap);
    return snap;
  });

  await scenario('O concurrent creation with multiple siblings', async () => {
    const db = createMemoryDb();
    const k1 = generateVariantClientKey();
    const k2 = generateVariantClientKey();
    const payload = basePayload({
      operationId: generateProductCreateOperationId(),
      clientKey: k1,
      extraVariants: [{
        client_key: k2,
        variant_name: 'Black',
        name: 'Chair Black',
        floor1_qty: 3,
        create_portal: 'warehouse-products',
        warehouse_location_id: WAREHOUSE_FACTORY_LOCATION_ID,
        inventory_mode: 'finished',
      }],
    });
    await Promise.allSettled([runSave(db, payload), runSave(db, payload)]);
    const snap = snapshot(db);
    expectShape(snap, { children: 2, committed: 2, stock: 13, writes: 2 });
    return snap;
  });

  await scenario('P concurrent retry after interrupted child', async () => {
    const db = createMemoryDb({ afterChild: true });
    const payload = basePayload({
      operationId: generateProductCreateOperationId(),
      clientKey: generateVariantClientKey(),
    });
    await assert.rejects(() => runSave(db, payload));
    db.fail.afterChild = false;
    db.fail.afterChildArmed = false;
    await Promise.allSettled([runSave(db, payload), runSave(db, payload)]);
    const snap = snapshot(db);
    expectShape(snap);
    return snap;
  });

  await scenario('Q opening 10 then movement to 6 then retry', async () => {
    const db = createMemoryDb();
    const payload = basePayload({
      operationId: generateProductCreateOperationId(),
      clientKey: generateVariantClientKey(),
    });
    await runSave(db, payload);
    const child = (db.tables.get('warehouse_assemblies') || [])[0];
    bindDb(db);
    await setWarehouseAssemblyQuantity(child.id, WAREHOUSE_FACTORY_LOCATION_ID, 6);
    await runSave(db, payload);
    const snap = snapshot(db);
    expectShape(snap, { stock: 6, writes: 1 });
    return snap;
  });

  await scenario('R unrelated inventory 6 before retry', async () => {
    const db = createMemoryDb({ openingStock: true });
    const payload = basePayload({
      operationId: generateProductCreateOperationId(),
      clientKey: generateVariantClientKey(),
    });
    await assert.rejects(() => runSave(db, payload));
    db.fail.openingStock = false;
    const child = (db.tables.get('warehouse_assemblies') || [])[0];
    assert.ok(child?.id);
    if (!db.tables.has('warehouse_assembly_inventory')) {
      db.tables.set('warehouse_assembly_inventory', []);
    }
    const inv = db.tables.get('warehouse_assembly_inventory');
    const existingInv = inv.find((row) => (
      String(row.assembly_id) === String(child.id)
      && String(row.location_id) === String(WAREHOUSE_FACTORY_LOCATION_ID)
    ));
    if (existingInv) {
      Object.assign(existingInv, {
        quantity: 6,
        opening_placeholder: false,
        opening_create_operation_id: '',
      });
    } else {
      inv.push({
        id: 'inv-unrelated',
        assembly_id: child.id,
        location_id: WAREHOUSE_FACTORY_LOCATION_ID,
        quantity: 6,
        opening_placeholder: false,
      });
    }
    let conflict = false;
    try {
      await runSave(db, payload);
    } catch (err) {
      conflict = String(err?.code || err?.message || '').includes('opening-stock-conflict')
        || /inventory already exists/i.test(String(err?.message || ''));
    }
    const snap = snapshot(db);
    assert.equal(snap.stock, 6);
    assert.equal(snap.openingWrites, 0);
    assert.ok(conflict || snap.stock === 6);
    return snap;
  });

  await scenario('S legitimate zero stock retry', async () => {
    const db = createMemoryDb();
    const payload = basePayload({
      operationId: generateProductCreateOperationId(),
      clientKey: generateVariantClientKey(),
    });
    await runSave(db, payload);
    const child = (db.tables.get('warehouse_assemblies') || [])[0];
    bindDb(db);
    await setWarehouseAssemblyQuantity(child.id, WAREHOUSE_FACTORY_LOCATION_ID, 0);
    await runSave(db, payload);
    const snap = snapshot(db);
    expectShape(snap, { stock: 0, writes: 1 });
    return snap;
  });

  await scenario('T independent operation IDs concurrent', async () => {
    const db = createMemoryDb();
    const a = basePayload({
      operationId: generateProductCreateOperationId(),
      clientKey: generateVariantClientKey(),
    });
    const b = basePayload({
      operationId: generateProductCreateOperationId(),
      clientKey: generateVariantClientKey(),
    });
    await Promise.allSettled([runSave(db, a), runSave(db, b)]);
    const snap = snapshot(db);
    expectShape(snap, { parents: 2, children: 2, committed: 2, stock: 20, writes: 2 });
    return snap;
  });

  function storeVariantsPayload(operationId, keys, names, qtys) {
    return {
      name: 'Wood',
      location_id: STORE_ID,
      quantity: 0,
      default_uom: 'pcs',
      create_operation_id: operationId,
      variants: keys.map((client_key, i) => ({
        client_key,
        variant_name: names[i],
        quantity: qtys[i],
        default_uom: 'pcs',
      })),
    };
  }

  function assertVariantIdentity(result, expected) {
    const byKey = new Map((result.variants || []).map((row) => [String(row.client_key), row]));
    expected.forEach((want) => {
      const got = byKey.get(want.client_key);
      assert.ok(got, `missing client_key ${want.client_key}`);
      assert.equal(String(got.assembly_id), String(want.assembly_id));
      assert.equal(String(got.family_sku), String(want.family_sku));
    });
  }

  await scenario('U three storeroom siblings identity retry', async () => {
    const db = createMemoryDb();
    bindDb(db);
    const operationId = generateProductCreateOperationId();
    const keys = ['v0', 'v1', 'v2'];
    const payload = storeVariantsPayload(operationId, keys, ['Red', 'Blue', 'Green'], [4, 6, 8]);
    const first = await createStoreroomMaterial(db, payload);
    const expected = first.variants.map((row) => ({
      client_key: row.client_key,
      assembly_id: row.assembly_id,
      family_sku: row.family_sku,
    }));
    assert.equal(expected.length, 3);
    assert.equal(new Set(expected.map((row) => row.assembly_id)).size, 3);
    assert.equal(new Set(expected.map((row) => row.family_sku)).size, 3);
    const retry = await createStoreroomMaterial(db, payload);
    assertVariantIdentity(retry, expected);
    expected.forEach((want) => {
      const inv = (db.tables.get('warehouse_assembly_inventory') || []).find((row) => (
        String(row.assembly_id) === String(want.assembly_id)
      ));
      const qty = Number(inv?.quantity || 0);
      const match = payload.variants.find((v) => v.client_key === want.client_key);
      assert.equal(qty, match.quantity);
    });
    return storeSnapshot(db);
  });

  await scenario('V reversed sibling order retry', async () => {
    const db = createMemoryDb();
    bindDb(db);
    const operationId = generateProductCreateOperationId();
    const keys = ['v0', 'v1', 'v2'];
    const names = ['Red', 'Blue', 'Green'];
    const qtys = [4, 6, 8];
    const payload = storeVariantsPayload(operationId, keys, names, qtys);
    const first = await createStoreroomMaterial(db, payload);
    const expected = first.variants.map((row) => ({
      client_key: row.client_key,
      assembly_id: row.assembly_id,
      family_sku: row.family_sku,
    }));
    const reversed = storeVariantsPayload(operationId, [...keys].reverse(), [...names].reverse(), [...qtys].reverse());
    const retry = await createStoreroomMaterial(db, reversed);
    assertVariantIdentity(retry, expected);
    expected.forEach((want) => {
      const inv = (db.tables.get('warehouse_assembly_inventory') || []).find((row) => (
        String(row.assembly_id) === String(want.assembly_id)
      ));
      const match = payload.variants.find((v) => v.client_key === want.client_key);
      assert.equal(Number(inv?.quantity || 0), match.quantity);
    });
    return storeSnapshot(db);
  });

  await scenario('W inventory between placeholder read and write', async () => {
    const db = createMemoryDb();
    bindDb(db);
    const assemblyId = 'asm-placeholder';
    if (!db.tables.has('warehouse_assemblies')) db.tables.set('warehouse_assemblies', []);
    db.tables.get('warehouse_assemblies').push({ id: assemblyId, name: 'Chair', family_sku: '1' });
    db.fail.beforePlaceholderWrite = async ({ data, rows }) => {
      rows.push({
        id: `${data.assembly_id}_${data.location_id}`,
        assembly_id: data.assembly_id,
        location_id: data.location_id,
        quantity: 6,
        opening_placeholder: false,
      });
    };
    await ensureWarehouseFloorInventoryZeros(assemblyId);
    const inv = (db.tables.get('warehouse_assembly_inventory') || []).filter((row) => (
      String(row.assembly_id) === assemblyId
    ));
    const floor1 = inv.find((row) => String(row.location_id) === WAREHOUSE_FACTORY_LOCATION_ID);
    assert.equal(Number(floor1?.quantity), 6);
    assert.equal(floor1?.opening_placeholder, false);
    return snapshot(db);
  });

  await scenario('X storeroom inventory between read and write', async () => {
    const db = createMemoryDb();
    bindDb(db);
    db.fail.afterOpeningRead = async ({ rows, assemblyId, locationId }) => {
      const existing = rows.find((row) => (
        String(row.assembly_id) === String(assemblyId)
        && String(row.location_id) === String(locationId)
      ));
      if (existing) Object.assign(existing, { quantity: 6, opening_placeholder: false, opening_create_operation_id: '' });
      else {
        rows.push({
          assembly_id: assemblyId,
          location_id: locationId,
          quantity: 6,
          opening_placeholder: false,
        });
      }
    };
    const payload = {
      name: 'Plywood',
      location_id: STORE_ID,
      quantity: 0,
      default_uom: 'pcs',
      create_operation_id: generateProductCreateOperationId(),
      variants: [{
        client_key: generateVariantClientKey(),
        variant_name: '18mm',
        quantity: 10,
        default_uom: 'pcs',
      }],
    };
    let conflict = false;
    try {
      await createStoreroomMaterial(db, payload);
    } catch (err) {
      conflict = String(err?.code || '') === 'opening-stock-conflict'
        || /inventory already exists/i.test(String(err?.message || ''));
    }
    const snap = storeSnapshot(db);
    assert.equal(snap.stock, 6);
    assert.ok(conflict);
    return snap;
  });

  await scenario('Y legitimate zero during concurrency', async () => {
    const db = createMemoryDb();
    bindDb(db);
    db.fail.afterOpeningRead = async ({ rows, assemblyId, locationId }) => {
      const existing = rows.find((row) => (
        String(row.assembly_id) === String(assemblyId)
        && String(row.location_id) === String(locationId)
      ));
      if (existing) {
        Object.assign(existing, {
          quantity: 0,
          opening_placeholder: false,
          opening_create_operation_id: '',
        });
      } else {
        rows.push({
          assembly_id: assemblyId,
          location_id: locationId,
          quantity: 0,
          opening_placeholder: false,
        });
      }
    };
    const payload = basePayload({
      operationId: generateProductCreateOperationId(),
      clientKey: generateVariantClientKey(),
    });
    let conflict = false;
    try {
      await runSave(db, payload);
    } catch (err) {
      conflict = String(err?.code || '') === 'opening-stock-conflict'
        || /inventory already exists/i.test(String(err?.message || ''));
    }
    const inv = db.tables.get('warehouse_assembly_inventory') || [];
    const floor1 = inv.find((row) => String(row.location_id) === WAREHOUSE_FACTORY_LOCATION_ID);
    assert.equal(Number(floor1?.quantity || 0), 0);
    assert.ok(conflict);
    const snap = snapshot(db);
    return snap;
  });

  await scenario('Z concurrent warehouse request identities', async () => {
    const db = createMemoryDb({ replaceOnSet: true });
    const operationId = generateProductCreateOperationId();
    const clientKey = generateVariantClientKey();
    const payload = basePayload({ operationId, clientKey });
    const canonicalId = canonicalVariantAssemblyId(operationId, clientKey);
    const settled = await Promise.allSettled([
      runSave(db, payload),
      runSave(db, payload),
      runSave(db, payload),
      runSave(db, payload),
      runSave(db, payload),
    ]);
    settled.forEach((item, i) => {
      assert.equal(item.status, 'fulfilled', `request ${i} ${item.reason?.message || item.reason || ''}`);
      if (item.status === 'fulfilled') {
        const child = item.value.variants[0];
        assert.equal(String(child.id || child.assembly_id), canonicalId);
        assert.ok(child.family_sku);
        settled.forEach((other) => {
          if (other.status !== 'fulfilled') return;
          assert.equal(String(other.value.variants[0].id || other.value.variants[0].assembly_id), canonicalId);
          assert.equal(String(other.value.variants[0].family_sku), String(child.family_sku));
        });
      }
    });
    const snap = snapshot(db);
    expectShape(snap);
    return snap;
  });

  await scenario('AA two siblings different countries', async () => {
    const db = createMemoryDb();
    const operationId = generateProductCreateOperationId();
    const k1 = generateVariantClientKey();
    const k2 = generateVariantClientKey();
    const payload = basePayload({
      operationId,
      clientKey: k1,
      extraVariants: [{
        client_key: k2,
        variant_name: 'Black',
        name: 'Chair Black',
        floor1_qty: 3,
        create_portal: 'warehouse-products',
        warehouse_location_id: WAREHOUSE_FACTORY_LOCATION_ID,
        inventory_mode: 'finished',
        country_of_origin: 'TR',
      }],
    });
    payload.variants[0].country_of_origin = 'CN';
    await runSave(db, payload);
    const kids = db.tables.get('warehouse_assemblies') || [];
    const countries = kids.map((row) => readCountryOfOrigin(row)).sort();
    assert.deepEqual(countries, ['CN', 'TR']);
    return snapshot(db);
  });

  await scenario('AB simple product country persistence', async () => {
    const db = createMemoryDb();
    bindDb(db);
    await saveWarehouseAssembly({
      name: 'Simple Chair',
      family_sku: '22SIMPLECOUNTRY1',
      inventory_mode: 'finished',
      create_portal: 'warehouse-products',
      warehouse_location_id: WAREHOUSE_FACTORY_LOCATION_ID,
      country_of_origin: 'ZA',
      floor1_qty: 2,
    });
    const row = (db.tables.get('warehouse_assemblies') || [])[0];
    assert.equal(readCountryOfOrigin(row), 'ZA');
    return snapshot(db);
  });

  await scenario('AC omitted country preserves existing', async () => {
    const db = createMemoryDb();
    const operationId = generateProductCreateOperationId();
    const clientKey = generateVariantClientKey();
    const payload = basePayload({ operationId, clientKey });
    payload.variants[0].country_of_origin = 'IN';
    await runSave(db, payload);
    const retry = basePayload({ operationId, clientKey });
    await runSave(db, retry);
    const row = (db.tables.get('warehouse_assemblies') || [])[0];
    assert.equal(readCountryOfOrigin(row), 'IN');
    return snapshot(db);
  });

  await scenario('AD invalid country rejected', async () => {
    const db = createMemoryDb();
    const payload = basePayload({
      operationId: generateProductCreateOperationId(),
      clientKey: generateVariantClientKey(),
    });
    payload.variants[0].country_of_origin = 'ZZ';
    await assert.rejects(() => runSave(db, payload));
    return snapshot(db);
  });

  await scenario('AE country-only edit leaves inventory unchanged', async () => {
    const db = createMemoryDb();
    bindDb(db);
    const saved = await saveWarehouseAssembly({
      name: 'Simple Chair',
      family_sku: '22SIMPLECOUNTRY2',
      inventory_mode: 'finished',
      create_portal: 'warehouse-products',
      warehouse_location_id: WAREHOUSE_FACTORY_LOCATION_ID,
      country_of_origin: 'AE',
      floor1_qty: 4,
    });
    const writes = db.stats.openingWrites.length;
    const stock = snapshot(db).stock;
    bindDb(db);
    await patchWarehouseAssemblyFields(saved.id, { country_of_origin: 'CN' });
    assert.equal(db.stats.openingWrites.length, writes);
    assert.equal(snapshot(db).stock, stock);
    const row = (db.tables.get('warehouse_assemblies') || []).find((a) => String(a.id) === String(saved.id));
    assert.equal(readCountryOfOrigin(row), 'CN');
    return snapshot(db);
  });

  await scenario('AF retry preserves country and SKU', async () => {
    const db = createMemoryDb({ openingStock: true });
    const operationId = generateProductCreateOperationId();
    const clientKey = generateVariantClientKey();
    const payload = basePayload({ operationId, clientKey });
    payload.variants[0].country_of_origin = 'ZM';
    await assert.rejects(() => runSave(db, payload));
    const sku = (db.tables.get('warehouse_assemblies') || [])[0]?.family_sku;
    db.fail.openingStock = false;
    await runSave(db, payload);
    const row = (db.tables.get('warehouse_assemblies') || [])[0];
    assert.equal(String(row.family_sku), String(sku));
    assert.equal(readCountryOfOrigin(row), 'ZM');
    return snapshot(db);
  });

  await scenario('AG storeroom country save', async () => {
    const db = createMemoryDb();
    bindDb(db);
    await createStoreroomMaterial(db, {
      name: 'Plywood',
      location_id: STORE_ID,
      quantity: 0,
      default_uom: 'pcs',
      create_operation_id: generateProductCreateOperationId(),
      variants: [{
        client_key: generateVariantClientKey(),
        variant_name: '18mm',
        quantity: 5,
        default_uom: 'pcs',
        country_of_origin: 'CN',
      }],
    });
    const row = (db.tables.get('warehouse_assemblies') || [])[0];
    assert.equal(readCountryOfOrigin(row), 'CN');
    return storeSnapshot(db);
  });

  await scenario('AH clear country', async () => {
    const db = createMemoryDb();
    bindDb(db);
    const saved = await saveWarehouseAssembly({
      name: 'Simple Chair',
      family_sku: '22SIMPLECOUNTRY3',
      inventory_mode: 'finished',
      create_portal: 'warehouse-products',
      warehouse_location_id: WAREHOUSE_FACTORY_LOCATION_ID,
      country_of_origin: 'GB',
      floor1_qty: 1,
    });
    await saveWarehouseAssembly({
      name: 'Simple Chair',
      family_sku: '22SIMPLECOUNTRY3',
      inventory_mode: 'finished',
      create_portal: 'warehouse-products',
      warehouse_location_id: WAREHOUSE_FACTORY_LOCATION_ID,
      country_of_origin: '',
    }, { id: saved.id });
    const row = (db.tables.get('warehouse_assemblies') || []).find((a) => String(a.id) === String(saved.id));
    assert.equal(readCountryOfOrigin(row), '');
    return snapshot(db);
  });

  await scenario('AI Invalid second warehouse child: zero mutations', async () => {
    const db = createMemoryDb();
    const payload = basePayload({
      operationId: generateProductCreateOperationId(),
      clientKey: generateVariantClientKey(),
      extraVariants: [{
        client_key: generateVariantClientKey(),
        variant_name: 'Black',
        name: 'Chair Black',
        floor1_qty: 3,
        create_portal: 'warehouse-products',
        warehouse_location_id: WAREHOUSE_FACTORY_LOCATION_ID,
        inventory_mode: 'finished',
        country_of_origin: 'ZZ',
      }],
    });
    payload.variants[0].country_of_origin = 'CN';
    await assert.rejects(() => runSave(db, payload));
    const snap = snapshot(db);
    expectShape(snap, { parents: 0, children: 0, committed: 0, uncommitted: 0, stock: 0, writes: 0 });
    assert.equal((db.tables.get('warehouse_product_create_children') || []).length, 0);
    return snap;
  });

  await scenario('AJ Invalid second storeroom child: zero mutations', async () => {
    const db = createMemoryDb();
    bindDb(db);
    await assert.rejects(() => createStoreroomMaterial(db, {
      name: 'Plywood',
      location_id: STORE_ID,
      quantity: 0,
      default_uom: 'pcs',
      create_operation_id: generateProductCreateOperationId(),
      variants: [
        {
          client_key: generateVariantClientKey(),
          variant_name: '18mm',
          quantity: 10,
          default_uom: 'pcs',
          country_of_origin: 'CN',
        },
        {
          client_key: generateVariantClientKey(),
          variant_name: '12mm',
          quantity: 3,
          default_uom: 'pcs',
          country_of_origin: 'ZZ',
        },
      ],
    }));
    const snap = storeSnapshot(db);
    expectShape(snap, { parents: 0, children: 0, committed: 0, uncommitted: 0, stock: 0, writes: 0 });
    assert.equal((db.tables.get('warehouse_product_create_children') || []).length, 0);
    return snap;
  });

  await scenario('AK Invalid first child: zero orphan parent', async () => {
    const db = createMemoryDb();
    const payload = basePayload({
      operationId: generateProductCreateOperationId(),
      clientKey: generateVariantClientKey(),
    });
    payload.variants[0].country_of_origin = 'ZZ';
    await assert.rejects(() => runSave(db, payload));
    const snap = snapshot(db);
    expectShape(snap, { parents: 0, children: 0, committed: 0, uncommitted: 0, stock: 0, writes: 0 });
    return snap;
  });

  await scenario('AL Existing storeroom country omitted: preserved', async () => {
    const db = createMemoryDb();
    bindDb(db);
    const first = await createStoreroomMaterial(db, {
      name: 'Plywood',
      location_id: STORE_ID,
      quantity: 0,
      default_uom: 'pcs',
      create_operation_id: generateProductCreateOperationId(),
      variants: [{
        client_key: generateVariantClientKey(),
        variant_name: '18mm',
        quantity: 5,
        default_uom: 'pcs',
        country_of_origin: 'CN',
      }],
    });
    const childId = first.variants[0].assembly_id;
    await createStoreroomMaterial(db, {
      name: 'Plywood',
      location_id: STORE_ID,
      quantity: 0,
      default_uom: 'pcs',
      product_group_id: first.product_group_id,
      variants: [{
        id: childId,
        variant_name: '18mm',
        quantity: 5,
        default_uom: 'pcs',
      }],
    });
    const row = (db.tables.get('warehouse_assemblies') || []).find((a) => String(a.id) === String(childId));
    assert.equal(readCountryOfOrigin(row), 'CN');
    return storeSnapshot(db);
  });

  await scenario('AM Existing storeroom photo, nested and unrelated metadata preserved', async () => {
    const db = createMemoryDb();
    bindDb(db);
    const first = await createStoreroomMaterial(db, {
      name: 'Plywood',
      location_id: STORE_ID,
      quantity: 0,
      default_uom: 'pcs',
      create_operation_id: generateProductCreateOperationId(),
      variants: [{
        client_key: generateVariantClientKey(),
        variant_name: '18mm',
        quantity: 5,
        default_uom: 'pcs',
        country_of_origin: 'CN',
      }],
    });
    const childId = first.variants[0].assembly_id;
    const row = (db.tables.get('warehouse_assemblies') || []).find((a) => String(a.id) === String(childId));
    row.metadata = {
      ...row.metadata,
      custom_flag: 'keep-me',
      storeroom: {
        ...row.metadata.storeroom,
        image_url: 'https://example.test/sheet.jpg',
        min_qty: 2,
      },
    };
    await createStoreroomMaterial(db, {
      name: 'Plywood',
      location_id: STORE_ID,
      quantity: 0,
      default_uom: 'pcs',
      product_group_id: first.product_group_id,
      variants: [{
        id: childId,
        variant_name: '18mm',
        quantity: 5,
        default_uom: 'pcs',
      }],
    });
    const live = (db.tables.get('warehouse_assemblies') || []).find((a) => String(a.id) === String(childId));
    assert.equal(live.metadata.custom_flag, 'keep-me');
    assert.equal(live.metadata.storeroom.image_url, 'https://example.test/sheet.jpg');
    assert.equal(live.metadata.storeroom.min_qty, 2);
    assert.equal(readCountryOfOrigin(live), 'CN');
    return storeSnapshot(db);
  });

  await scenario('AN Country-only edit: zero inventory writes', async () => {
    const db = createMemoryDb();
    bindDb(db);
    const saved = await saveWarehouseAssembly({
      name: 'Simple Chair',
      family_sku: '22SIMPLECOUNTRY4',
      inventory_mode: 'finished',
      create_portal: 'warehouse-products',
      warehouse_location_id: WAREHOUSE_FACTORY_LOCATION_ID,
      country_of_origin: 'AE',
      floor1_qty: 4,
    });
    const writes = db.stats.openingWrites.length;
    const stock = snapshot(db).stock;
    bindDb(db);
    await patchWarehouseAssemblyFields(saved.id, { country_of_origin: 'CN' });
    assert.equal(db.stats.openingWrites.length, writes);
    assert.equal(snapshot(db).stock, stock);
    return snapshot(db);
  });

  await scenario('AO Missing country rejected on interactive new creation', async () => {
    const db = createMemoryDb();
    const payload = basePayload({
      operationId: generateProductCreateOperationId(),
      clientKey: generateVariantClientKey(),
    });
    payload.require_country_of_origin = true;
    await assert.rejects(() => runSave(db, payload), (err) => {
      assert.match(String(err.message), /Country of origin is required/);
      return true;
    });
    const snap = snapshot(db);
    expectShape(snap, { parents: 0, children: 0, committed: 0, uncommitted: 0, stock: 0, writes: 0 });
    assert.equal(COUNTRY_OF_ORIGIN_REQUIRED_MESSAGE.includes('required'), true);
    return snap;
  });

  await scenario('AP Legacy records without country remain operational', async () => {
    const db = createMemoryDb();
    bindDb(db);
    const saved = await saveWarehouseAssembly({
      name: 'Legacy Chair',
      family_sku: '22LEGACYNOCTRY1',
      inventory_mode: 'finished',
      create_portal: 'warehouse-products',
      warehouse_location_id: WAREHOUSE_FACTORY_LOCATION_ID,
      floor1_qty: 7,
    });
    assert.equal(readCountryOfOrigin((db.tables.get('warehouse_assemblies') || [])[0]), '');
    bindDb(db);
    await setWarehouseAssemblyQuantity(saved.id, WAREHOUSE_FACTORY_LOCATION_ID, 7);
    assert.equal(snapshot(db).stock, 7);
    return snapshot(db);
  });

  await scenario('AQ Successful form reset and failed retry retains draft', async () => {
    const db = createMemoryDb({ openingStock: true });
    const operationId = generateProductCreateOperationId();
    const clientKey = generateVariantClientKey();
    const payload = basePayload({ operationId, clientKey });
    payload.variants[0].country_of_origin = 'ZM';
    await assert.rejects(() => runSave(db, payload));
    assert.equal(payload.create_operation_id, operationId);
    assert.equal(payload.variants[0].client_key, clientKey);
    db.fail.openingStock = false;
    await runSave(db, payload);
    const reset = interactiveCreateDraftReset();
    assert.equal(reset.createOperationId, '');
    assert.equal(reset.defaultCountryOfOrigin, '');
    return snapshot(db);
  });

  await scenario('AR Manual country override survives default change', async () => {
    const db = createMemoryDb();
    const next = inheritDefaultCountryOfOrigin([
      { country_of_origin: 'CN', countryManual: true, variant_name: 'Brown' },
      { country_of_origin: 'CN', countryManual: false, variant_name: 'Black' },
    ], 'TR');
    assert.equal(next[0].country_of_origin, 'CN');
    assert.equal(next[1].country_of_origin, 'TR');
    return snapshot(db);
  });

  await scenario('AS Existing mobile country save is authorized and preserves stock and BOM', async () => {
    const db = createMemoryDb();
    bindDb(db);
    const saved = await saveWarehouseAssembly({
      name: 'Simple Chair',
      family_sku: '22SIMPLECOUNTRY5',
      inventory_mode: 'finished',
      create_portal: 'warehouse-products',
      warehouse_location_id: WAREHOUSE_FACTORY_LOCATION_ID,
      country_of_origin: 'IN',
      floor1_qty: 4,
    });
    const writes = db.stats.openingWrites.length;
    const packetsBefore = (db.tables.get('warehouse_assembly_packets') || []).length;
    const mobile = await saveAssemblyForMobile(db, {
      id: saved.id,
      country_of_origin: 'ZA',
      country_only: true,
    });
    assert.equal(readCountryOfOrigin(mobile), 'ZA');
    assert.equal(db.stats.openingWrites.length, writes);
    assert.equal((db.tables.get('warehouse_assembly_packets') || []).length, packetsBefore);
    assert.equal(snapshot(db).stock, 4);
    bindDb(db);
    return snapshot(db);
  });

  await scenario('AT Country edit after stock movement protects peer and live balance', async () => {
    const db = createMemoryDb();
    bindDb(db);
    await createStoreroomMaterial(db, {
      name: 'Plywood', location_id: STORE_ID, quantity: 0, default_uom: 'pcs',
      create_operation_id: generateProductCreateOperationId(),
      variants: [{ client_key: generateVariantClientKey(), variant_name: '18mm',
        quantity: 5, default_uom: 'pcs', country_of_origin: 'CN' }],
    });
    const [row] = db.tables.get('warehouse_assemblies');
    const [inventory] = db.tables.get('warehouse_assembly_inventory');
    row.metadata.storeroom.image_url = 'preserved.jpg';
    const peer = JSON.parse(JSON.stringify(row));
    peer.id = 'legacy-peer';
    peer.metadata.country_of_origin = 'IN';
    db.tables.get('warehouse_assemblies').push(peer);
    const peerBefore = JSON.stringify(peer);
    const original = { name: row.name, sku: row.family_sku, uom: 'pcs', minQty: '',
      qty: '5', country_of_origin: 'CN' };
    const draft = { ...original, original, country_of_origin: 'ZM' };
    inventory.quantity = 3;
    const live = JSON.stringify(inventory);
    const payload = storeroomEditPayload(row.id, STORE_ID, draft);
    assert.equal(payload.country_only, true);
    assert.equal('quantity' in payload, false);
    await updateStoreroomMaterial(db, payload);
    assert.equal(readCountryOfOrigin(row), 'ZM');
    assert.equal(row.metadata.storeroom.image_url, 'preserved.jpg');
    assert.equal(JSON.stringify(peer), peerBefore);
    assert.equal(JSON.stringify(inventory), live);
    await updateStoreroomMaterial(db, { ...payload, country_of_origin: '' });
    assert.equal(readCountryOfOrigin(row), '');
    assert.equal(JSON.stringify(inventory), live);
    const mixed = storeroomEditPayload(row.id, STORE_ID, { ...draft, name: 'New name' });
    assert.equal('quantity' in mixed, false);
    await updateStoreroomMaterial(db, mixed);
    assert.equal(readCountryOfOrigin(peer), 'IN');
    assert.equal(readCountryOfOrigin(row), 'ZM');
    assert.equal(JSON.stringify(inventory), live);
    const explicit = storeroomEditPayload(row.id, STORE_ID, { ...original, original, qty: '7' });
    assert.equal('country_of_origin' in explicit, false);
    let stale = false;
    try {
      await updateStoreroomMaterial(db, {
        ...explicit,
        expected_quantity: 5,
        reason: 'stale-check',
        stock_op_id: 'corr-stale',
      });
    } catch (err) {
      stale = /Stock changed/.test(err.message);
    }
    assert.equal(stale, true);
    assert.equal(JSON.stringify(inventory), live);
    inventory.quantity = 5;
    await updateStoreroomMaterial(db, {
      ...explicit,
      expected_quantity: 5,
      reason: 'count',
      stock_op_id: 'corr-ok',
    });
    assert.equal(snapshot(db).stock, 7);
    assert.equal(readCountryOfOrigin(row), 'ZM');
    return snapshot(db);
  });

  await scenario('AU standalone generated SKU create retry does not duplicate', async () => {
    const db = createMemoryDb();
    bindDb(db);
    const operationId = generateProductCreateOperationId();
    const payload = {
      name: 'Pine board',
      location_id: STORE_ID,
      quantity: 37,
      default_uom: 'pcs',
      generate_sku: true,
      create_operation_id: operationId,
      country_of_origin: 'CN',
    };
    const first = await createStoreroomMaterial(db, payload);
    const retry = await createStoreroomMaterial(db, payload);
    const assemblies = db.tables.get('warehouse_assemblies') || [];
    const inv = (db.tables.get('warehouse_assembly_inventory') || []).filter((row) => (
      String(row.location_id) === STORE_ID
    ));
    assert.equal(assemblies.length, 1);
    assert.equal(String(retry.assembly_id), String(first.assembly_id));
    assert.equal(String(retry.family_sku), String(first.family_sku));
    assert.equal(inv.length, 1);
    assert.equal(Number(inv[0].quantity), 37);
    assert.equal(Number(retry.quantity), 37);
    return storeSnapshot(db);
  });

  console.table(rows);
  return rows;
}
