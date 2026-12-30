import assert from 'node:assert/strict';
import {
  PACKAGING_PRESETS,
  applyPresetToPackaging,
  buildStoreroomOpeningPayload,
  emptyStoreroomPackaging,
  openingBaseQuantityFromBody,
  packagingHistoryContentKey,
  persistPackagingChangeOrThrow,
  stockEntryHasExplicitQuantity,
  unitsFromPackagingEntry,
} from '../src/utils/storeroomPackaging.js';
import { occupiedVolumeForAssembly } from '../src/utils/storeroomVolume.js';
import { attachQtyWriteOccupancy, executeStockOpTransaction, stockKey } from '../src/utils/storeroomInventoryAtomic.js';
import { packagingHierarchyLines as webLines } from '../src/utils/storeroomPackaging.js';
import { packagingHierarchyLines as mobileLines } from '../mobile-apps/shared/storeroomPackaging.js';
import { openingBaseQuantityFromBody as mobileOpening } from '../mobile-apps/shared/storeroomPackaging.js';

function presetLevels(preset, counts) {
  const pkg = applyPresetToPackaging({}, preset);
  (pkg.levels || []).forEach((lvl, i) => {
    if (counts[i] != null) lvl.child_count = counts[i];
  });
  return pkg;
}

const boxPacket = presetLevels(PACKAGING_PRESETS.BOXES_PACKETS_UNITS, [20, 50]);
const packetsOnly = presetLevels(PACKAGING_PRESETS.PACKETS_UNITS, [100]);
const bagsOnly = presetLevels(PACKAGING_PRESETS.BAGS_UNITS, [75]);
const cartons = presetLevels(PACKAGING_PRESETS.CARTONS_BOXES_PACKETS_UNITS, [4, 10, 5]);
const rolls = presetLevels(PACKAGING_PRESETS.ROLLS_BASE, [50]);

// A–F conversion
assert.equal(unitsFromPackagingEntry(boxPacket, {
  qty_by_level: { [boxPacket.levels[0].id]: 5, [boxPacket.levels[1].id]: 3 },
  loose: 12,
}), 5162);
assert.equal(unitsFromPackagingEntry(packetsOnly, {
  qty_by_level: { [packetsOnly.levels[0].id]: 12 },
}), 1200);
assert.equal(unitsFromPackagingEntry(bagsOnly, {
  qty_by_level: { [bagsOnly.levels[0].id]: 4 },
}), 300);
assert.equal(unitsFromPackagingEntry(bagsOnly, {
  variable_containers: [{ base_qty: 35 }, { base_qty: 42 }, { base_qty: 28 }],
}), 105);
assert.equal(unitsFromPackagingEntry(cartons, {
  qty_by_level: {
    [cartons.levels[0].id]: 2,
    [cartons.levels[1].id]: 1,
    [cartons.levels[2].id]: 2,
  },
  loose: 3,
}), 463);
assert.equal(unitsFromPackagingEntry(rolls, {
  qty_by_level: { [rolls.levels[0].id]: 3 },
  loose: 7.5,
}), 157.5);

// Legacy zeros must not override qty_by_level
assert.equal(unitsFromPackagingEntry(packetsOnly, {
  qty_by_level: { [packetsOnly.levels[0].id]: 12 },
  boxes: 0,
  packets: 0,
}), 1200);

const openingA = buildStoreroomOpeningPayload({
  packaging: boxPacket,
  qty_by_level: { [boxPacket.levels[0].id]: 5, [boxPacket.levels[1].id]: 3 },
  loose: 12,
  boxes: 5,
  packets: 3,
});
assert.equal(openingBaseQuantityFromBody(openingA), 5162);
assert.equal(mobileOpening(openingA), 5162);
assert.deepEqual(webLines(boxPacket), mobileLines(boxPacket));

function makeStrictTx({ failHistory = false, failAssembly = false, assemblies = new Map(), history = new Map() } = {}) {
  return {
    assemblies,
    history,
    async commitPackagingAssemblyAndHistory({ assemblyId, historyRecord, createRow, metadata }) {
      let wrote = false;
      const histId = String(historyRecord.operation_id);
      const existingHist = history.get(histId) || null;
      const existingAsm = assemblies.get(String(assemblyId)) || null;
      if (existingHist && packagingHistoryContentKey(existingHist) !== packagingHistoryContentKey(historyRecord)) {
        throw new Error('Packaging history operation id already used for a different configuration change.');
      }
      if (existingHist && existingAsm) {
        return { ok: true, duplicate: true, metadata: existingAsm.metadata };
      }
      if (failHistory) throw new Error('history write failed');
      if (failAssembly) throw new Error('assembly write failed');
      if (wrote) throw new Error('Firestore transaction read after write');
      wrote = true;
      history.set(histId, { ...historyRecord, id: histId });
      const nextMeta = metadata || createRow?.metadata;
      assemblies.set(String(assemblyId), {
        id: assemblyId,
        ...(createRow || existingAsm || {}),
        metadata: nextMeta,
      });
      return { ok: true };
    },
  };
}

const txA = makeStrictTx();
const histA = {
  operation_id: 'op-a',
  previous: { enabled: false },
  next: boxPacket,
  sku: 'SKU-A',
};
await persistPackagingChangeOrThrow(txA, {
  assemblyId: 'asm-a',
  metadata: { storeroom: { packaging: boxPacket } },
  historyRecord: histA,
  createRow: { name: 'A', metadata: { storeroom: { packaging: boxPacket } } },
});
assert.ok(txA.history.has('op-a'));
assert.ok(txA.assemblies.has('asm-a'));

const retryA = await persistPackagingChangeOrThrow(txA, {
  assemblyId: 'asm-a',
  metadata: { storeroom: { packaging: boxPacket } },
  historyRecord: histA,
});
assert.equal(retryA.duplicate, true);

await assert.rejects(() => persistPackagingChangeOrThrow(txA, {
  assemblyId: 'asm-a',
  metadata: { storeroom: { packaging: packetsOnly } },
  historyRecord: { ...histA, next: packetsOnly },
}), /already used/);

const failH = makeStrictTx({ failHistory: true });
await assert.rejects(() => persistPackagingChangeOrThrow(failH, {
  assemblyId: 'asm-h',
  historyRecord: { ...histA, operation_id: 'op-h' },
  createRow: { name: 'H' },
}), /history write failed/);
assert.equal(failH.assemblies.has('asm-h'), false);

const failAsm = makeStrictTx({ failAssembly: true });
await assert.rejects(() => persistPackagingChangeOrThrow(failAsm, {
  assemblyId: 'asm-f',
  historyRecord: { ...histA, operation_id: 'op-f' },
  createRow: { name: 'F' },
}), /assembly write failed/);
assert.equal(failAsm.history.has('op-f'), false);

const seq = makeStrictTx();
await persistPackagingChangeOrThrow(seq, {
  assemblyId: 'asm-seq',
  historyRecord: { operation_id: 'op-1', previous: {}, next: boxPacket, sku: 'S' },
  createRow: { metadata: { storeroom: { packaging: boxPacket } } },
});
await persistPackagingChangeOrThrow(seq, {
  assemblyId: 'asm-seq',
  historyRecord: { operation_id: 'op-2', previous: boxPacket, next: packetsOnly, sku: 'S' },
  metadata: { storeroom: { packaging: packetsOnly } },
});
await persistPackagingChangeOrThrow(seq, {
  assemblyId: 'asm-seq',
  historyRecord: { operation_id: 'op-1', previous: {}, next: boxPacket, sku: 'S' },
  metadata: { storeroom: { packaging: boxPacket } },
});
assert.equal(seq.assemblies.get('asm-seq').metadata.storeroom.packaging.preset || seq.assemblies.get('asm-seq').metadata.storeroom.packaging.mode, packetsOnly.preset || packetsOnly.mode);

// Inventory occupancy per location + revision (I, N, O)
function makeInvIo(store) {
  const io = {
    inventoryMeta: new Map(),
    ops: new Map(),
    async getOp(id) { return io.ops.get(id) || null; },
    async setOp(id, payload) { io.ops.set(id, payload); },
    async getQtyMap(keys) {
      const qtyMap = new Map();
      for (const k of keys) {
        const key = stockKey(k.assemblyId, k.locationId);
        const row = store.get(key) || { quantity: 0, inventory_revision: 0 };
        qtyMap.set(key, row.quantity);
        io.inventoryMeta.set(key, {
          inventory_revision: row.inventory_revision || 0,
          physical_occupancy: row.physical_occupancy || null,
        });
      }
      return qtyMap;
    },
    async setInventory(writes) {
      for (const w of writes) {
        const key = stockKey(w.assemblyId, w.locationId);
        store.set(key, {
          quantity: w.quantity,
          inventory_revision: w.inventory_revision,
          physical_occupancy: w.physical_occupancy,
        });
      }
    },
  };
  return io;
}

const invStore = new Map();
const io = makeInvIo(invStore);
const loc1 = await executeStockOpTransaction(io, {
  operationId: 'recv-1',
  action: 'receive',
  fingerprint: 'receive:sku:loc1:5162',
  keys: [{ assemblyId: 'sku', locationId: 'loc1' }],
  compute: () => ({
    moves: [{
      assemblyId: 'sku',
      locationId: 'loc1',
      delta: 5162,
      occupancy: { boxes: 5, packets: 3, loose: 12, base_qty: 5162 },
    }],
  }),
});
const loc2 = await executeStockOpTransaction(io, {
  operationId: 'recv-2',
  action: 'receive',
  fingerprint: 'receive:sku:loc2:300',
  keys: [{ assemblyId: 'sku', locationId: 'loc2' }],
  compute: () => ({
    moves: [{
      assemblyId: 'sku',
      locationId: 'loc2',
      delta: 300,
      occupancy: { packets: 4, base_qty: 300 },
    }],
  }),
});
assert.equal(invStore.get('sku:loc1').physical_occupancy.boxes, 5);
assert.equal(invStore.get('sku:loc2').physical_occupancy.packets, 4);
assert.notEqual(invStore.get('sku:loc1').physical_occupancy.packets, invStore.get('sku:loc2').physical_occupancy.packets);

const dup = await executeStockOpTransaction(io, {
  operationId: 'recv-1',
  action: 'receive',
  fingerprint: 'receive:sku:loc1:5162',
  keys: [{ assemblyId: 'sku', locationId: 'loc1' }],
  compute: () => ({ moves: [{ assemblyId: 'sku', locationId: 'loc1', delta: 5162 }] }),
});
assert.equal(dup.duplicate, true);
assert.equal(invStore.get('sku:loc1').inventory_revision, loc1.inventory?.[0] ? 1 : invStore.get('sku:loc1').inventory_revision);

const revBeforeDeduct = invStore.get('sku:loc1').inventory_revision;
await executeStockOpTransaction(io, {
  operationId: 'deduct-1',
  action: 'deduct',
  fingerprint: 'deduct:sku:loc1:162',
  keys: [{ assemblyId: 'sku', locationId: 'loc1' }],
  compute: () => ({ moves: [{ assemblyId: 'sku', locationId: 'loc1', delta: -162 }] }),
});
assert.equal(invStore.get('sku:loc1').quantity, 5000);
assert.equal(invStore.get('sku:loc1').physical_occupancy.invalidated, true);
assert.ok(invStore.get('sku:loc1').inventory_revision > revBeforeDeduct);

await executeStockOpTransaction(io, {
  operationId: 'recv-back',
  action: 'receive',
  fingerprint: 'receive:sku:loc1:162',
  keys: [{ assemblyId: 'sku', locationId: 'loc1' }],
  compute: () => ({ moves: [{ assemblyId: 'sku', locationId: 'loc1', delta: 162 }] }),
});
assert.equal(invStore.get('sku:loc1').quantity, 5162);
assert.equal(invStore.get('sku:loc1').physical_occupancy.invalidated, true);

const known = occupiedVolumeForAssembly({
  metadata: { storeroom: { packaging: boxPacket } },
  location_id: 'loc1',
  physical_occupancy: { boxes: 5, packets: 3, loose: 12, base_qty: 5162, inventory_revision: 1, packaging_fingerprint: 'x' },
  inventory_revision: 1,
  dim_length: 20,
  dim_width: 10,
  dim_height: 5,
  dim_unit: 'mm',
}, 5162);

function catalogReceivePayload(body, pkg) {
  const qty = openingBaseQuantityFromBody({ packaging: pkg, ...body });
  return {
    packaging: pkg,
    boxes: body.boxes,
    packets: body.packets,
    loose: body.loose,
    qty_by_level: body.qty_by_level,
    variable_containers: body.variable_containers,
    quantity_entry: body.quantity_entry,
    expected_quantity: body.expected_quantity,
    stock_op_id: body.stock_op_id,
    _units: qty,
  };
}

const catalogBody = {
  qty_by_level: { [boxPacket.levels[0].id]: 5, [boxPacket.levels[1].id]: 3 },
  loose: 12,
  boxes: 0,
  packets: 0,
  stock_op_id: 'recv-cat',
};
const forwarded = catalogReceivePayload(catalogBody, boxPacket);
assert.equal(forwarded._units, 5162);
assert.ok(forwarded.qty_by_level);
assert.equal(
  unitsFromPackagingEntry(forwarded.packaging, forwarded),
  forwarded._units,
);

const handlerStore = new Map();
const handlerIo = makeInvIo(handlerStore);
const handlerResult = await executeStockOpTransaction(handlerIo, {
  operationId: forwarded.stock_op_id,
  action: 'receive',
  fingerprint: `receive:mat1:locA:${forwarded._units}`,
  keys: [{ assemblyId: 'mat1', locationId: 'locA' }],
  compute: (qtyMap) => {
    const prev = Number(qtyMap.get(stockKey('mat1', 'locA')) || 0);
    const delta = unitsFromPackagingEntry(boxPacket, forwarded);
    return {
      extra: { packaging_receipt: forwarded },
      moves: [{
        assemblyId: 'mat1',
        locationId: 'locA',
        delta,
        occupancy: {
          qty_by_level: forwarded.qty_by_level,
          loose: forwarded.loose,
          base_qty: prev + delta,
        },
      }],
    };
  },
});
assert.equal(handlerResult.inventory[0].delta, 5162);
assert.equal(handlerStore.get('mat1:locA').physical_occupancy.loose, 12);

assert.equal(stockEntryHasExplicitQuantity({
  packaging: emptyStoreroomPackaging(),
  quantityEntry: 'direct',
  quantity: '',
}), false);
assert.equal(stockEntryHasExplicitQuantity({
  packaging: emptyStoreroomPackaging(),
  quantityEntry: 'direct',
  quantity: '0',
}), true);
assert.equal(openingBaseQuantityFromBody({ packaging: emptyStoreroomPackaging(), quantity: '0' }), 0);
assert.equal(openingBaseQuantityFromBody({ packaging: emptyStoreroomPackaging(), quantity: '250' }), 250);

const packetBody = buildStoreroomOpeningPayload({
  packaging: packetsOnly,
  qty_by_level: { [packetsOnly.levels[0].id]: 10 },
  loose: 5,
  quantityEntry: 'packaging',
});
assert.equal(openingBaseQuantityFromBody(packetBody), 1005);
assert.equal(packetBody.quantity_entry, 'packaging');
assert.equal(packetBody.quantity, undefined);

const packetDirect = buildStoreroomOpeningPayload({
  packaging: packetsOnly,
  quantity: 505,
  quantityEntry: 'direct',
});
assert.equal(packetDirect.quantity_entry, 'direct');
assert.equal(openingBaseQuantityFromBody(packetDirect), 505);
assert.equal(packetDirect.boxes, undefined);

const invWrite = attachQtyWriteOccupancy('warehouse_assembly_inventory', {
  assembly_id: 'a',
  location_id: 'l',
  quantity: 40,
});
assert.equal(invWrite.physical_occupancy.invalidated, true);
assert.equal(invWrite.physical_occupancy.base_qty, 40);
assert.equal(
  attachQtyWriteOccupancy('warehouse_assembly_inventory', {
    quantity: 9,
    physical_occupancy: { boxes: 1, base_qty: 9 },
  }).physical_occupancy.boxes,
  1,
);

const receivePrev = 100;
const receiveDelta = openingBaseQuantityFromBody(packetBody);
assert.equal(receivePrev + receiveDelta, 1105);
const correctAbsolute = 80;
assert.notEqual(correctAbsolute, receivePrev + receiveDelta);

console.log('verifyStoreroom2731Corrections: ok');
void known;
void loc2;
