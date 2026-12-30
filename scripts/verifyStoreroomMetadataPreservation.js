import assert from 'node:assert/strict';
import {
  applyPackagingToStoreroomMetadata,
  mergeAssemblyMetadataPreservingStoreroomPackaging,
  occupancyIsValid,
  PACKAGING_HISTORY_CACHE_LIMIT,
  packagingFingerprint,
  persistPackagingChangeOrThrow,
  persistPackagingHistoryRecord,
  takePendingPackagingHistory,
} from '../src/utils/storeroomPackaging.js';
import {
  occupiedVolumeForAssembly,
  occupiedVolumeFromEntry,
} from '../src/utils/storeroomVolume.js';
import {
  isPhysicalInventoryLocation,
  catalogScreenIdForPhysicalLocation,
} from '../src/utils/physicalInventoryLocations.js';
import { KITWE_LOCATION_ID } from '../src/constants/warehouseShowroomLocations.js';

const v2 = {
  enabled: true,
  mode: 'box_packet_unit',
  packets_per_box: 20,
  units_per_packet: 50,
  levels: [
    { id: 'lvl_box', type: 'box', child_count: 20, length: 50, width: 40, height: 30, dim_unit: 'cm' },
    { id: 'lvl_packet', type: 'packet', child_count: 50, length: 10, width: 10, height: 10, dim_unit: 'cm' },
  ],
  version: 2,
};

const withPkg = applyPackagingToStoreroomMetadata({ storeroom: { is_storeroom_material: true } }, v2);

assert.equal(
  mergeAssemblyMetadataPreservingStoreroomPackaging(withPkg, { name_note: 'legacy product name update' }).storeroom.packaging.levels.length,
  2,
  'legacy product name update must keep v2 packaging',
);
assert.equal(
  mergeAssemblyMetadataPreservingStoreroomPackaging(withPkg, { floor2_wip_image_url: 'https://example/img.png' }).storeroom.packaging.levels.length,
  2,
  'legacy image replacement must keep v2 packaging',
);
assert.equal(
  mergeAssemblyMetadataPreservingStoreroomPackaging(withPkg, { ...withPkg, floor2_set_name: 'Set A' }).storeroom.packaging.levels.length,
  2,
  'Floor 2 product editing must keep v2 packaging',
);
assert.equal(
  mergeAssemblyMetadataPreservingStoreroomPackaging(withPkg, { storeroom: { is_storeroom_material: true, default_uom: 'pcs' } }).storeroom.packaging.levels.length,
  2,
  'stock receiving / metadata patch omitting packaging must keep v2',
);
assert.equal(
  applyPackagingToStoreroomMetadata(withPkg, undefined).storeroom.packaging.levels.length,
  2,
  'packaging fields omitted must keep v2',
);

const legacyPayload = applyPackagingToStoreroomMetadata(withPkg, {
  enabled: true,
  mode: 'box_packet_unit',
  packets_per_box: 20,
  units_per_packet: 50,
});
assert.equal(legacyPayload.storeroom.packaging.levels[0].length, 50, 'legacy packaging payload must overlay ratios only');

let meta = { storeroom: { is_storeroom_material: true } };
for (let i = 0; i < 30; i += 1) {
  meta = applyPackagingToStoreroomMetadata(meta, {
    ...v2,
    packets_per_box: 20 + i,
    levels: [
      { ...v2.levels[0], child_count: 20 + i },
      v2.levels[1],
    ],
  }, { sku: 'SKU-H', actor: 'test@local', assembly_id: 'asm1', operation_id: `op-${i}` });
}
assert.equal(meta.storeroom.packaging_history.length, PACKAGING_HISTORY_CACHE_LIMIT);
assert.equal(meta.storeroom.packaging_history_ids.length, 30);

const retry = applyPackagingToStoreroomMetadata(meta, {
  ...v2,
  packets_per_box: 99,
  levels: [{ ...v2.levels[0], child_count: 99 }, v2.levels[1]],
}, { sku: 'SKU-H', operation_id: 'op-29' });
assert.equal(retry.storeroom.packaging_history_ids.filter((id) => id === 'op-29').length, 1);
assert.equal(retry.storeroom.packaging.packets_per_box, meta.storeroom.packaging.packets_per_box);

const pending = takePendingPackagingHistory(meta);
assert.ok(pending.historyRecord);
assert.equal(pending.historyRecord.sku, 'SKU-H');
assert.ok(!pending.metadata.storeroom.packaging_history_pending);

const historyDocs = new Map();
const assemblies = new Map([['asm1', { metadata: pending.metadata }]]);
function makeSb({ failHistory = false, failAssembly = false } = {}) {
  return {
    async commitPackagingAssemblyAndHistory({ assemblyId, metadata, historyRecord }) {
      if (failHistory) throw new Error('history write failed');
      if (failAssembly) throw new Error('assembly write failed');
      const id = String(historyRecord.operation_id);
      const existing = historyDocs.get(id);
      if (existing && JSON.stringify(existing.next) !== JSON.stringify(historyRecord.next)) {
        throw new Error('Packaging history operation id already used for a different configuration change.');
      }
      historyDocs.set(id, { ...historyRecord, id });
      assemblies.set(String(assemblyId), { metadata });
    },
    from(name) {
      const ctx = { name, filters: {} };
      const api = {
        select() { return api; },
        eq(col, val) { ctx.filters[col] = val; return api; },
        async maybeSingle() {
          if (ctx.name === 'warehouse_packaging_history') {
            return { data: historyDocs.get(String(ctx.filters.id || ctx.filters.operation_id)) || null, error: null };
          }
          return { data: assemblies.get(String(ctx.filters.id)) || null, error: null };
        },
        async insert(row) {
          if (failHistory) return { error: { message: 'history write failed' } };
          const id = String(row.id || row.operation_id);
          if (historyDocs.has(id)) return { error: { message: 'already exists' } };
          historyDocs.set(id, { ...row, id });
          return { error: null };
        },
        update(patch) {
          return {
            async eq(col, val) {
              const cur = assemblies.get(String(val)) || {};
              assemblies.set(String(val), { ...cur, ...patch });
              return { error: null };
            },
          };
        },
      };
      return api;
    },
  };
}

const okSb = makeSb();
await persistPackagingHistoryRecord(okSb, pending.historyRecord);
assert.equal(historyDocs.get(pending.historyRecord.operation_id).operation_id, pending.historyRecord.operation_id);
const retryHist = await persistPackagingHistoryRecord(okSb, pending.historyRecord);
assert.equal(retryHist.duplicate, true);
const clash = await persistPackagingHistoryRecord(okSb, {
  ...pending.historyRecord,
  next: { ...pending.historyRecord.next, packets_per_box: 999 },
});
assert.equal(clash.ok, false);

const failSb = makeSb({ failHistory: true });
await assert.rejects(
  () => persistPackagingChangeOrThrow(failSb, {
    assemblyId: 'asm1',
    metadata: { storeroom: { packaging: { enabled: false } } },
    historyRecord: { ...pending.historyRecord, operation_id: 'op-fail' },
  }),
  /history write failed/,
);
assert.equal(assemblies.get('asm1').metadata.storeroom.packaging_history_ids.length, 30);
assert.equal(historyDocs.has('op-fail'), false);

const failAsm = makeSb({ failAssembly: true });
const beforeMeta = assemblies.get('asm1').metadata;
await assert.rejects(
  () => persistPackagingChangeOrThrow(failAsm, {
    assemblyId: 'asm1',
    metadata: { storeroom: { packaging: { enabled: false } } },
    historyRecord: { ...pending.historyRecord, operation_id: 'op-asm-fail' },
  }),
  /assembly write failed/,
);
assert.equal(historyDocs.has('op-asm-fail'), false);
assert.equal(assemblies.get('asm1').metadata, beforeMeta);

const unitDims = { length: 20, width: 10, height: 5, dim_unit: 'mm' };
const mixedEntry = { boxes: 5, packets: 3, loose: 12 };
const mixedVol = occupiedVolumeFromEntry(v2, mixedEntry, unitDims);
assert.ok(Math.abs(mixedVol.occupiedM3 - 0.303012) < 1e-12);
const fp = packagingFingerprint(v2, unitDims);
const knownRow = {
  metadata: {
    storeroom: {
      packaging: v2,
      inventory_revision: 1,
      physical_occupancy: {
        ...mixedEntry,
        base_qty: 5162,
        inventory_revision: 1,
        packaging_fingerprint: fp,
      },
    },
  },
  dim_length: 20,
  dim_width: 10,
  dim_height: 5,
  dim_unit: 'mm',
};
const known = occupiedVolumeForAssembly(knownRow, 5162);
assert.ok(Math.abs(known.occupiedM3 - 0.303012) < 1e-12);
assert.equal(known.presentation, 'measured');
assert.equal(known.estimated, false);

const afterDeduct = occupiedVolumeForAssembly(knownRow, 5000);
assert.equal(afterDeduct.presentation, 'estimated');

const sameQtyNewRev = occupiedVolumeForAssembly({
  ...knownRow,
  metadata: {
    storeroom: {
      ...knownRow.metadata.storeroom,
      inventory_revision: 3,
    },
  },
}, 5162);
assert.equal(sameQtyNewRev.presentation, 'estimated');
assert.equal(occupancyIsValid(knownRow.metadata.storeroom.physical_occupancy, {
  qty: 5162,
  pkg: v2,
  unitDims,
  inventoryRevision: 3,
}), false);

assert.equal(isPhysicalInventoryLocation({ id: 's1', name: 'Storeroom 1' }), true);
assert.equal(catalogScreenIdForPhysicalLocation({ id: 's1', name: 'Storeroom 1' }), 'warehouse_storerooms');
assert.equal(isPhysicalInventoryLocation({
  id: 'f1',
  name: 'Warehouse Floor 1',
  metadata: { warehouse_floor: 1 },
}), true);
assert.equal(catalogScreenIdForPhysicalLocation({
  id: 'f2',
  name: 'Warehouse Floor 2',
}), 'warehouse_floor_2');
assert.equal(isPhysicalInventoryLocation({ id: KITWE_LOCATION_ID, name: 'Kitwe' }), false);
assert.equal(isPhysicalInventoryLocation({
  id: 'pep-1',
  metadata: { farm_group_warehouse: true, farm_group_key: 'pep' },
}), true);
assert.equal(isPhysicalInventoryLocation({
  id: 'other-wh',
  metadata: { physical_warehouse: true },
}), true);
assert.equal(isPhysicalInventoryLocation({ id: 'nope', name: 'Random office' }), false);

console.log('verifyStoreroomMetadataPreservation: ok');
