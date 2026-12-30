import assert from 'node:assert/strict';
import {
  PACKAGING_PRESETS,
  applyPresetToPackaging,
  buildPhysicalOccupancyRecord,
  combinePhysicalOccupancy,
  formatOccupancyBreakdown,
  occupancyIsValid,
  openingBaseQuantityFromBody,
  packagingFingerprint,
  unitsFromPackagingEntry,
  normalizeStoreroomQuantityBody,
  baseUomAllowsFraction,
  applyPackagingToStoreroomMetadata,
} from '../src/utils/storeroomPackaging.js';
import { occupiedVolumeFromEntry } from '../src/utils/storeroomVolume.js';
import { executeStockOpTransaction, stockKey } from '../src/utils/storeroomInventoryAtomic.js';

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
const bags = preset(PACKAGING_PRESETS.BAGS_UNITS, [75]);
const rolls = preset(PACKAGING_PRESETS.ROLLS_BASE, [50]);
const unitDims = { length: 20, width: 10, height: 5, dim_unit: 'mm' };

// 1. Catalog hidden quantity — packaging mode ignores leftover direct 100
const catalogSwitch = {
  packaging: boxPacket,
  quantity_entry: 'packaging',
  quantity: 100,
  qty_by_level: { [boxPacket.levels[0].id]: 5 },
};
assert.equal(openingBaseQuantityFromBody(catalogSwitch), 5000);

// 2. Occupancy fingerprint + volume 5 boxes + 3 packets + 12 pieces
const entry = {
  qty_by_level: { [boxPacket.levels[0].id]: 5, [boxPacket.levels[1].id]: 3 },
  loose: 12,
};
assert.equal(unitsFromPackagingEntry(boxPacket, entry), 5162);
const vol = occupiedVolumeFromEntry(boxPacket, entry, unitDims);
assert.equal(Number(vol.occupiedM3.toFixed(6)), 0.303012);

const occ = buildPhysicalOccupancyRecord(entry, 5162, { pkg: boxPacket, unitDims, inventory_revision: 1 });
assert.ok(occ.packaging_fingerprint);
assert.equal(occ.packaging_fingerprint, packagingFingerprint(boxPacket, unitDims));
assert.equal(occupancyIsValid(occ, {
  qty: 5162,
  pkg: boxPacket,
  unitDims,
  inventoryRevision: 1,
}), true);

const store = new Map();
function makeIo() {
  const io = {
    inventoryMeta: new Map(),
    async getOp() { return null; },
    async setOp() {},
    async getQtyMap(keys) {
      const map = new Map();
      for (const k of keys || []) {
        const key = stockKey(k.assemblyId, k.locationId);
        const row = store.get(key) || { quantity: 0, inventory_revision: 0, physical_occupancy: null };
        map.set(key, row.quantity);
        io.inventoryMeta.set(key, {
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
  return io;
}

const io = makeIo();
await executeStockOpTransaction(io, {
  operationId: 'open-1',
  action: 'receive',
  fingerprint: 'open',
  keys: [{ assemblyId: 'mat1', locationId: 'locA' }],
  compute: (qtyMap) => {
    const prev = Number(qtyMap.get(stockKey('mat1', 'locA')) || 0);
    const delta = 5162;
    return {
      moves: [{
        assemblyId: 'mat1',
        locationId: 'locA',
        delta,
        occupancy: buildPhysicalOccupancyRecord(entry, prev + delta, { pkg: boxPacket, unitDims }),
      }],
    };
  },
});
const afterOpen = store.get(stockKey('mat1', 'locA'));
assert.equal(afterOpen.quantity, 5162);
assert.equal(occupancyIsValid(afterOpen.physical_occupancy, {
  qty: 5162,
  pkg: boxPacket,
  unitDims,
  inventoryRevision: afterOpen.inventory_revision,
}), true);
assert.equal(Number(occupiedVolumeFromEntry(boxPacket, afterOpen.physical_occupancy, unitDims).occupiedM3.toFixed(6)), 0.303012);

await executeStockOpTransaction(io, {
  operationId: 'recv-2',
  action: 'receive',
  fingerprint: 'recv2',
  keys: [{ assemblyId: 'mat1', locationId: 'locA' }],
  compute: (qtyMap, related) => {
    const prev = Number(qtyMap.get(stockKey('mat1', 'locA')) || 0);
    const addEntry = { qty_by_level: { [boxPacket.levels[0].id]: 1 } };
    const delta = 1000;
    const prevMeta = related.inventoryMeta.get(stockKey('mat1', 'locA')) || {};
    const occupancy = combinePhysicalOccupancy(prevMeta.physical_occupancy, addEntry, {
      pkg: boxPacket,
      unitDims,
      nextQty: prev + delta,
      liveQty: prev,
      inventoryRevision: prevMeta.inventory_revision,
    });
    return {
      moves: [{
        assemblyId: 'mat1',
        locationId: 'locA',
        delta,
        occupancy,
      }],
    };
  },
});
const afterRecv = store.get(stockKey('mat1', 'locA'));
assert.equal(afterRecv.quantity, 6162);
assert.equal(occupancyIsValid(afterRecv.physical_occupancy, {
  qty: 6162,
  pkg: boxPacket,
  unitDims,
  inventoryRevision: afterRecv.inventory_revision,
}), true);
assert.equal(Number(afterRecv.physical_occupancy.qty_by_level[boxPacket.levels[0].id]), 6);

await executeStockOpTransaction(io, {
  operationId: 'corr-1',
  action: 'correct',
  fingerprint: 'corr',
  keys: [{ assemblyId: 'mat1', locationId: 'locA' }],
  compute: (qtyMap) => {
    const current = Number(qtyMap.get(stockKey('mat1', 'locA')) || 0);
    return {
      moves: [{
        assemblyId: 'mat1',
        locationId: 'locA',
        delta: 5000 - current,
        occupancy: undefined,
      }],
    };
  },
});
const afterCorr = store.get(stockKey('mat1', 'locA'));
assert.equal(afterCorr.quantity, 5000);
assert.equal(afterCorr.physical_occupancy.invalidated, true);
assert.equal(occupancyIsValid(afterCorr.physical_occupancy, {
  qty: 5000,
  pkg: boxPacket,
  unitDims,
  inventoryRevision: afterCorr.inventory_revision,
}), false);

const dimChanged = { ...boxPacket, levels: boxPacket.levels.map((l, i) => (i === 0 ? { ...l, length: 99 } : l)) };
assert.equal(occupancyIsValid(occ, {
  qty: 5162,
  pkg: dimChanged,
  unitDims,
  inventoryRevision: 1,
}), false);

assert.equal(unitsFromPackagingEntry(bags, {
  variable_containers: [{ base_qty: 35 }, { base_qty: 42 }, { base_qty: 28 }],
}), 105);

assert.ok(/box/i.test(formatOccupancyBreakdown(boxPacket, occ, 5162, 'Pieces')));
assert.ok(!formatOccupancyBreakdown(preset(PACKAGING_PRESETS.CARRIER_BAGS_UNITS, [12]), null, 36, 'Pieces').toLowerCase().includes('boxes'));

assert.equal(unitsFromPackagingEntry(rolls, {
  qty_by_level: { [rolls.levels[0].id]: 3 },
  loose: 7.5,
}), 157.5);
assert.equal(baseUomAllowsFraction('metres'), true);
assert.equal(baseUomAllowsFraction('pieces'), false);

const legacy = normalizeStoreroomQuantityBody({ quantity: 40 }, boxPacket);
assert.equal(legacy.quantity_entry, 'direct');
assert.equal(openingBaseQuantityFromBody({ packaging: boxPacket, ...legacy }), 40);

assert.throws(() => normalizeStoreroomQuantityBody({
  quantity: 40,
  boxes: 1,
}, boxPacket));

const merged = applyPackagingToStoreroomMetadata({
  country_of_origin: 'EG',
  storeroom: { default_uom: 'metres', min_qty: 2, packaging: { enabled: false } },
}, boxPacket);
assert.equal(merged.country_of_origin, 'EG');
assert.equal(merged.storeroom.default_uom, 'metres');
assert.equal(merged.storeroom.min_qty, 2);
assert.equal(merged.storeroom.packaging.enabled, true);

console.log('verifyStoreroom2732: ok');
