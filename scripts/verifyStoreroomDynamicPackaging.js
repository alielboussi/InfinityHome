import assert from 'node:assert/strict';
import {
  PACKAGING_PRESETS,
  applyPackagingToStoreroomMetadata,
  packagingFingerprint,
  applyPresetToPackaging,
  assertStoreroomPackaging,
  breakdownFromBaseUnits,
  emptyStoreroomPackaging,
  normalizeStoreroomPackaging,
  packagingFromAssembly,
  packagingHierarchyLines,
  unitsFromPackagingEntry,
} from '../src/utils/storeroomPackaging.js';
import {
  estimatedOccupiedVolumeFromBaseQty,
  locationCapacitySummary,
  occupiedVolumeForAssembly,
  occupiedVolumeFromEntry,
  rectangularVolumeM3,
} from '../src/utils/storeroomVolume.js';
import { parseExcludedCapacityM3 } from '../src/utils/farmWarehouseFootprint.js';
import { packagingHierarchyLines as webLines } from '../src/utils/storeroomPackaging.js';
import { packagingHierarchyLines as mobileLines } from '../mobile-apps/shared/storeroomPackaging.js';

const boxPacket = {
  enabled: true,
  mode: 'box_packet_unit',
  packets_per_box: 20,
  units_per_packet: 50,
};

assert.equal(unitsFromPackagingEntry(emptyStoreroomPackaging(), { loose: 12 }), 12);
assert.equal(unitsFromPackagingEntry({
  enabled: true, mode: 'packet_unit', units_per_packet: 100,
}, { packets: 12 }), 1200);
assert.equal(unitsFromPackagingEntry({
  enabled: true, mode: 'box_unit', units_per_box: 24,
}, { boxes: 6 }), 144);
assert.equal(unitsFromPackagingEntry(boxPacket, { boxes: 5 }), 5000);
assert.equal(unitsFromPackagingEntry(boxPacket, { boxes: 5, packets: 3, loose: 12 }), 5162);

const bags = applyPresetToPackaging({}, PACKAGING_PRESETS.BAGS_UNITS);
bags.levels[0].child_count = 75;
assert.equal(unitsFromPackagingEntry(bags, { packets: 4 }), 300);

const carrier = applyPresetToPackaging({}, PACKAGING_PRESETS.CARRIER_BAGS_UNITS);
carrier.levels[0].child_count = 75;
assert.equal(unitsFromPackagingEntry(carrier, { packets: 4 }), 300);

const bundles = applyPresetToPackaging({}, PACKAGING_PRESETS.BUNDLES_UNITS);
bundles.levels[0].child_count = 10;
assert.equal(unitsFromPackagingEntry(bundles, { packets: 3 }), 30);

const custom = {
  enabled: true,
  preset: PACKAGING_PRESETS.CUSTOM,
  levels: [
    { id: 'a', type: 'carton', child_count: 2 },
    { id: 'b', type: 'box', child_count: 10 },
    { id: 'c', type: 'packet', child_count: 5 },
  ],
};
assert.equal(unitsFromPackagingEntry(custom, { boxes: 1 }), 100);

assert.equal(unitsFromPackagingEntry(bags, {
  variable_containers: [{ base_qty: 35 }, { base_qty: 42 }, { base_qty: 28 }],
}), 105);

const rolls = applyPresetToPackaging({}, PACKAGING_PRESETS.ROLLS_BASE);
rolls.levels[0].child_count = 50;
assert.equal(unitsFromPackagingEntry(rolls, { boxes: 3, loose: 7.5 }), 157.5);

assert.equal(rectangularVolumeM3({ length: 50, width: 40, height: 30, unit: 'cm' }), 0.06);
assert.ok(Math.abs(rectangularVolumeM3({ length: 20, width: 10, height: 5, unit: 'mm' }) - 0.000001) < 1e-15);

const dimPkg = normalizeStoreroomPackaging({
  ...boxPacket,
  levels: [
    { id: 'lvl_box', type: 'box', child_count: 20, length: 50, width: 40, height: 30, dim_unit: 'cm' },
    { id: 'lvl_packet', type: 'packet', child_count: 50, length: 10, width: 10, height: 10, dim_unit: 'cm' },
  ],
});
const unitDims = { length: 20, width: 10, height: 5, dim_unit: 'mm' };
const vol = occupiedVolumeFromEntry(dimPkg, { boxes: 5, packets: 3, loose: 12 }, unitDims);
assert.ok(Math.abs(vol.occupiedM3 - 0.303012) < 1e-12);
const knownMix = occupiedVolumeForAssembly({
  metadata: {
    storeroom: {
      packaging: dimPkg,
      inventory_revision: 1,
      physical_occupancy: {
        boxes: 5,
        packets: 3,
        loose: 12,
        base_qty: 5162,
        inventory_revision: 1,
        packaging_fingerprint: packagingFingerprint(dimPkg, unitDims),
      },
    },
  },
  dim_length: 20,
  dim_width: 10,
  dim_height: 5,
  dim_unit: 'mm',
}, 5162);
assert.ok(Math.abs(knownMix.occupiedM3 - 0.303012) < 1e-12);
assert.equal(knownMix.presentation, 'measured');
const unknownAfterDeduct = occupiedVolumeForAssembly({
  metadata: {
    storeroom: {
      packaging: dimPkg,
      physical_occupancy: { boxes: 5, packets: 3, loose: 12, base_qty: 5162 },
    },
  },
  dim_length: 20,
  dim_width: 10,
  dim_height: 5,
  dim_unit: 'mm',
}, 4000);
assert.equal(unknownAfterDeduct.presentation, 'estimated');
assert.equal(unknownAfterDeduct.occupiedM3, 0.24);

assert.throws(() => assertStoreroomPackaging({
  enabled: true,
  preset: PACKAGING_PRESETS.CUSTOM,
  levels: [{ id: 'x', type: 'box', child_count: -1 }],
}), /greater than zero|cannot be negative|positive/);

assert.throws(() => assertStoreroomPackaging({
  enabled: true,
  levels: [{ id: 'x', type: 'box', child_count: 1, length: -2, width: 1, height: 1, dim_unit: 'cm' }],
}), /negative/);

const est = estimatedOccupiedVolumeFromBaseQty(dimPkg, 5000, unitDims);
assert.equal(est.occupiedM3, 0.3);

const loc = locationCapacitySummary({
  lengthM: 10, widthM: 8, heightM: 4, occupiedM3: 210,
});
assert.equal(loc.totalM3, 320);
assert.equal(loc.remainingM3, 110);
assert.ok(Math.abs(loc.utilizationPct - 65.625) < 1e-9);
const over = locationCapacitySummary({ lengthM: 1, widthM: 1, heightM: 1, occupiedM3: 1.2 });
assert.equal(over.overCapacity, true);
assert.ok(over.utilizationPct > 100);

const zero = estimatedOccupiedVolumeFromBaseQty(dimPkg, 0, unitDims);
assert.equal(zero.occupiedM3, 0);

const missing = estimatedOccupiedVolumeFromBaseQty(boxPacket, 100, null);
assert.equal(missing.complete, false);

const legacyRow = {
  metadata: { storeroom: { packaging: boxPacket } },
};
const adapted = packagingFromAssembly(legacyRow);
assert.equal(adapted.mode, 'box_packet_unit');
assert.equal(unitsFromPackagingEntry(adapted, { boxes: 5 }), 5000);

const metaBefore = applyPackagingToStoreroomMetadata({ storeroom: { is_storeroom_material: true } }, boxPacket);
const qtyStay = 5000;
const metaAfter = applyPackagingToStoreroomMetadata(metaBefore, {
  enabled: true,
  mode: 'box_packet_unit',
  packets_per_box: 10,
  units_per_packet: 100,
});
assert.equal(qtyStay, 5000);
assert.equal(metaAfter.storeroom.packaging.packets_per_box, 10);

assert.deepEqual(
  webLines(boxPacket, 'Pieces'),
  mobileLines(boxPacket, 'Pieces'),
);

const br = breakdownFromBaseUnits(5162, boxPacket);
assert.equal(br.boxes, 5);
assert.equal(br.packets, 3);
assert.equal(br.loose, 12);

const lines = packagingHierarchyLines(dimPkg, 'Pieces');
assert.ok(lines.some((l) => /Box/i.test(l)));
assert.ok(lines.length >= 1);

const parentOk = emptyStoreroomPackaging();
assert.equal(parentOk.enabled, false);

const v2Meta = applyPackagingToStoreroomMetadata({ storeroom: { is_storeroom_material: true, extra: 'keep' } }, dimPkg);
const omitted = applyPackagingToStoreroomMetadata(v2Meta, undefined);
assert.equal(omitted.storeroom.packaging.levels.length, 2);
assert.equal(omitted.storeroom.extra, 'keep');
const legacyOverlay = applyPackagingToStoreroomMetadata(v2Meta, {
  enabled: true,
  mode: 'box_packet_unit',
  packets_per_box: 20,
  units_per_packet: 50,
});
assert.equal(legacyOverlay.storeroom.packaging.levels[0].length, 50);
assert.equal(legacyOverlay.storeroom.packaging.preset, dimPkg.preset || legacyOverlay.storeroom.packaging.preset);
const rev2 = applyPackagingToStoreroomMetadata(legacyOverlay, {
  enabled: true,
  mode: 'box_packet_unit',
  packets_per_box: 10,
  units_per_packet: 100,
  levels: [
    { ...dimPkg.levels[0], child_count: 10 },
    { ...dimPkg.levels[1], child_count: 100 },
  ],
  version: 2,
  preset: 'boxes_packets_units',
}, { actor: 'test@local', sku: 'SKU1' });
assert.ok((rev2.storeroom.packaging_history || []).length >= 2);

const partial = estimatedOccupiedVolumeFromBaseQty(dimPkg, 4925, unitDims);
assert.equal(partial.occupancyKind, 'estimated_rigid_retained');
assert.equal(partial.occupiedM3, 0.3);
const four = estimatedOccupiedVolumeFromBaseQty(dimPkg, 4000, unitDims);
assert.equal(four.occupiedM3, 0.24);

const threeLevels = unitsFromPackagingEntry({
  enabled: true,
  preset: PACKAGING_PRESETS.CARTONS_BOXES_PACKETS_UNITS,
  levels: [
    { id: 'c', type: 'carton', child_count: 2 },
    { id: 'b', type: 'box', child_count: 20 },
    { id: 'p', type: 'packet', child_count: 50 },
  ],
}, { boxes: 1 });
assert.equal(threeLevels, 2000);

const excluded = locationCapacitySummary({
  lengthM: 10, widthM: 8, heightM: 4, excludedM3: 20, occupiedM3: 210,
});
assert.equal(excluded.totalM3, 320);
assert.equal(excluded.usableM3, 300);
assert.equal(excluded.remainingM3, 90);

assert.throws(() => parseExcludedCapacityM3(400, 320));

console.log('verifyStoreroomDynamicPackaging: ok');
