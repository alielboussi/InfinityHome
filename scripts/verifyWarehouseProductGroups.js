import assert from 'node:assert/strict';
import {
  catalogGroupKey,
  catalogGroupMatchesSearch,
  collapseWarehouseCatalogGroups,
  filterCatalogGroupsByQty,
  parentHasNoSku,
  productGroupUpdatePatch,
  readProductGroupId,
  reservationsSafeToRelease,
  resolveLiveInlayGroup,
  shouldDeleteNewParentGroup,
  showViewVariantsControl,
  variantDefinitionKey,
  variantOpeningStockPayload,
  variantPhotoFallback,
  warehouseProductGroupImageFolder,
  warehouseVariantImageFolder,
  reserveSkuIfAbsent,
  releaseUncommittedSku,
} from '../src/utils/warehouseProductGroups.js';
import {
  existingVariantBelongsToGroup,
  groupedCardDisplayQty,
  mapSavedVariantsByClientKey,
  omitUndefinedStockKeys,
  reservationIsConsumable,
  shouldWriteFarmQtyOnAssemblySave,
  variantOpeningQtyForPortal,
} from '../src/utils/warehouseSkuReservation.js';
import {
  generateNumericWarehouseSku16,
  isNumericWarehouseVariantSku,
  VARIANT_NUMERIC_SKU_PATTERN,
} from '../src/utils/warehouseRandomSku.js';
import { collapseWarehouseAssembliesBySku } from '../src/utils/warehouseSkuDimensionVariants.js';

const loc1 = 'loc-1';
const loc2 = 'loc-2';

function variant(id, name, sku, q1, q2, groupId) {
  return {
    id,
    name,
    family_sku: sku,
    metadata: { product_group_id: groupId, variant_name: name, parent_name: 'Parent Product A' },
    qty_by_location: { [loc1]: q1, [loc2]: q2 },
  };
}

const A = variant('a', 'Variant A', '0000000000000001', 10, 5, 'g1');
const B = variant('b', 'Variant B', '0000000000000002', 15, 0, 'g1');
const C = variant('c', 'Variant C', '0000000000000003', 0, 20, 'g1');
const D = variant('d', 'Variant D', '0000000000000004', 0, 0, 'g1');
const simple = {
  id: 's1',
  name: 'Simple Chair',
  family_sku: '22SIMPLECHAIR01',
  qty_by_location: { [loc1]: 3, [loc2]: 1 },
};

const qtyAt = (locId) => (row) => {
  if (!locId) {
    const by = row.qty_by_location || {};
    return Object.values(by).reduce((sum, n) => sum + Math.max(0, Number(n) || 0), 0);
  }
  return Math.max(0, Number(row.qty_by_location?.[locId]) || 0);
};

const collapsed = collapseWarehouseCatalogGroups([A, B, C, D, simple]);
assert.equal(collapsed.length, 2);
const parent = collapsed.find((g) => g.key === 'group:g1');
assert.ok(parent);
assert.equal(parent.variants.length, 4);
assert.equal(parent.displayName, 'Parent Product A');
assert.equal(catalogGroupKey(simple), 'sku:22simplechair01');

function expectFilter(locId, qtyZero, total, names) {
  const groups = filterCatalogGroupsByQty(collapsed, { qtyFor: qtyAt(locId), qtyZero });
  const g = groups.find((row) => row.key === 'group:g1');
  assert.ok(g, `parent visible loc=${locId} qty0=${qtyZero}`);
  assert.equal(g.displayQty, total);
  assert.equal(g.visibleCount, names.length);
  assert.deepEqual(g.variants.map((v) => v.metadata.variant_name).sort(), [...names].sort());
}

expectFilter('', false, 50, ['Variant A', 'Variant B', 'Variant C']);
expectFilter(loc1, false, 25, ['Variant A', 'Variant B']);
expectFilter(loc2, false, 25, ['Variant A', 'Variant C']);
expectFilter('', true, 0, ['Variant D']);
expectFilter(loc1, true, 0, ['Variant C', 'Variant D']);
expectFilter(loc2, true, 0, ['Variant B', 'Variant D']);

const simpleGroups = filterCatalogGroupsByQty(collapsed, { qtyFor: qtyAt(''), qtyZero: false });
assert.ok(simpleGroups.some((g) => g.key.startsWith('sku:') && g.variants.length === 1));

const allZero = collapseWarehouseCatalogGroups([
  { ...D, id: 'z1' },
  { ...D, id: 'z2', family_sku: '0000000000000005' },
]);
assert.equal(filterCatalogGroupsByQty(allZero, { qtyFor: qtyAt(''), qtyZero: false }).length, 0);
assert.equal(filterCatalogGroupsByQty(allZero, { qtyFor: qtyAt(''), qtyZero: true }).length, 1);

const firstZero = collapseWarehouseCatalogGroups([D, A]);
const vis = filterCatalogGroupsByQty(firstZero, { qtyFor: qtyAt(loc1), qtyZero: false });
assert.equal(vis[0].visibleCount, 1);
assert.equal(vis[0].variants[0].id, 'a');

assert.equal(catalogGroupMatchesSearch(parent, 'Parent Product A'), true);
assert.equal(catalogGroupMatchesSearch(parent, '0000000000000002'), true);

const searched = filterCatalogGroupsByQty(
  collapsed.filter((g) => catalogGroupMatchesSearch(g, '0000000000000002')),
  { qtyFor: qtyAt(''), qtyZero: false },
);
assert.equal(searched[0].displayQty, 50);

assert.equal(parentHasNoSku({ name: 'Parent' }), true);
assert.equal(VARIANT_NUMERIC_SKU_PATTERN.test('0000000000000001'), true);
assert.equal(isNumericWarehouseVariantSku('0000000000000001'), true);
assert.equal(isNumericWarehouseVariantSku('22ABC'), false);
const generated = generateNumericWarehouseSku16();
assert.equal(generated.length, 16);
assert.match(generated, VARIANT_NUMERIC_SKU_PATTERN);
assert.equal(String(Number('0000000000000042')) === '0000000000000042', false);

assert.notEqual(
  variantDefinitionKey({ name: 'Brown', dim_length: 1, dim_width: 2, dim_height: 3 }),
  variantDefinitionKey({ name: 'Black', dim_length: 1, dim_width: 2, dim_height: 3 }),
);

const sharedSku = collapseWarehouseAssembliesBySku([
  { id: '1', family_sku: '22ABC', dim_length: 10, dim_width: 20, dim_height: 30 },
  { id: '2', family_sku: '22ABC', dim_length: 12, dim_width: 20, dim_height: 30 },
]);
assert.equal(sharedSku.length, 1);
assert.equal(sharedSku[0].key.startsWith('sku:'), true);

assert.equal(readProductGroupId(A), 'g1');

const fracA = variant('fa', 'Oak', '0000000000000011', 1.5, 0.25, 'g-st');
const fracB = variant('fb', 'Pine', '0000000000000012', 0, 2.75, 'g-st');
const fracC = variant('fc', 'Zero', '0000000000000013', 0, 0, 'g-st');
const storeroomCollapsed = collapseWarehouseCatalogGroups([fracA, fracB, fracC]);
assert.equal(storeroomCollapsed.length, 1);
const stParent = storeroomCollapsed[0];
assert.equal(stParent.displayName, 'Parent Product A');
const stAll = filterCatalogGroupsByQty(storeroomCollapsed, { qtyFor: qtyAt(''), qtyZero: false });
assert.equal(stAll[0].displayQty, 4.5);
assert.equal(stAll[0].visibleCount, 2);
const loc2ZeroParent = filterCatalogGroupsByQty(storeroomCollapsed, { qtyFor: qtyAt(loc1), qtyZero: false });
assert.equal(loc2ZeroParent[0].displayQty, 1.5);
assert.equal(loc2ZeroParent[0].variants.map((v) => v.id).join(), 'fa');
const loc1ZeroOnly = filterCatalogGroupsByQty(storeroomCollapsed, { qtyFor: qtyAt(loc1), qtyZero: true });
assert.deepEqual(loc1ZeroOnly[0].variants.map((v) => v.id).sort(), ['fb', 'fc']);
const mixedZero = filterCatalogGroupsByQty(storeroomCollapsed, { qtyFor: qtyAt(''), qtyZero: true });
assert.equal(mixedZero[0].variants.length, 1);
assert.equal(mixedZero[0].variants[0].id, 'fc');
const allZeroGroup = collapseWarehouseCatalogGroups([fracC]);
assert.equal(filterCatalogGroupsByQty(allZeroGroup, { qtyFor: qtyAt(''), qtyZero: false }).length, 0);
assert.equal(filterCatalogGroupsByQty(allZeroGroup, { qtyFor: qtyAt(''), qtyZero: true }).length, 1);

const addPeerKeys = new Set([variantDefinitionKey(fracA), variantDefinitionKey(fracB)]);
assert.equal(addPeerKeys.has(variantDefinitionKey({ variant_name: 'Oak' })), true);
assert.equal(addPeerKeys.has(variantDefinitionKey({ variant_name: 'Walnut' })), false);

const editSku = String(A.family_sku);
assert.equal(editSku, '0000000000000001');
assert.equal(editSku.length, 16);
assert.equal(typeof editSku, 'string');

const reservedIds = new Set(['0000000000000099']);
assert.equal(reservedIds.has('0000000000000099'), true);
assert.equal(reservedIds.has('0000000000000098'), false);

assert.equal(parentHasNoSku({ name: 'Parent', family_sku: '' }), true);
assert.equal(parentHasNoSku({ family_sku: A.family_sku }), false);

const fallback = variantPhotoFallback(
  { image_url: 'https://cdn/parent.jpg' },
  [{ image_url: 'https://cdn/child.jpg' }],
);
assert.equal(fallback, 'https://cdn/parent.jpg');
const childFallback = variantPhotoFallback({}, [{ image_url: '' }, { image_url: 'https://cdn/child.jpg' }]);
assert.equal(childFallback, 'https://cdn/child.jpg');

assert.equal(warehouseProductGroupImageFolder('g1'), 'warehouse-product-groups/g1');
assert.equal(warehouseVariantImageFolder('a1'), 'warehouse-assemblies/a1');
assert.notEqual(warehouseProductGroupImageFolder('g1'), warehouseVariantImageFolder('a1'));

assert.deepEqual(variantOpeningStockPayload({ id: 'existing', farm_qty: 9, floor1_qty: 4 }), {});
assert.equal(variantOpeningStockPayload({ farm_qty: 3 }).farm_qty, 3);
assert.equal(variantOpeningStockPayload({ floor1_qty: 2 }).floor1_qty, 2);
assert.equal(variantOpeningStockPayload({ floor2_wip_qty: 1 }).floor2_wip_qty, 1);
assert.equal(variantOpeningStockPayload({ quantity: 0.5 }).quantity, 0.5);

const store = new Map();
const first = reserveSkuIfAbsent(store, '0000000000000077');
const second = reserveSkuIfAbsent(store, '0000000000000077');
assert.ok(first.data);
assert.equal(second.error.code, 'already-exists');
store.get('0000000000000077').committed_assembly_id = 'asm-1';
assert.equal(releaseUncommittedSku(store, '0000000000000077'), false);
assert.ok(store.has('0000000000000077'));
const orphan = reserveSkuIfAbsent(store, '0000000000000078');
assert.ok(orphan.data);
assert.equal(releaseUncommittedSku(store, '0000000000000078'), true);
assert.equal(store.has('0000000000000078'), false);

const reservedRow = { id: '0123456789012345', owner_id: 'op-1', committed_assembly_id: null };
assert.equal(reservationIsConsumable(reservedRow, { owner: 'op-1' }), true);
assert.equal(reservationIsConsumable(reservedRow, { owner: '' }), false);
assert.equal(reservationIsConsumable(reservedRow, { owner: 'other-op' }), false);
reservedRow.committed_assembly_id = 'child-1';
assert.equal(reservationIsConsumable(reservedRow, { owner: 'op-1' }), false);
assert.equal(reservationIsConsumable(reservedRow, { owner: 'op-1', excludeAssemblyId: 'child-1' }), true);

const writes = [];
function simulateAssemblySave(payload, { isNew }) {
  if (shouldWriteFarmQtyOnAssemblySave(payload, isNew)) writes.push(payload.farm_qty);
}
const existingPayload = omitUndefinedStockKeys({ name: 'Parent', farm_qty: undefined, floor1_qty: undefined });
assert.equal(Object.prototype.hasOwnProperty.call(existingPayload, 'farm_qty'), false);
simulateAssemblySave(existingPayload, { isNew: false });
assert.equal(writes.length, 0);
simulateAssemblySave({ farm_qty: 10 }, { isNew: true });
assert.deepEqual(writes, [10]);
simulateAssemblySave({ farm_qty: 0 }, { isNew: true });
assert.deepEqual(writes, [10, 0]);

const photoSaved = mapSavedVariantsByClientKey([
  { client_key: 'v2', id: 'id-brown' },
  { client_key: 'v1', id: 'id-black' },
]);
assert.equal(photoSaved.get('v1').id, 'id-black');
assert.equal(photoSaved.get('v2').id, 'id-brown');

assert.deepEqual(variantOpeningQtyForPortal('warehouse-farm-1', 4), { farm_qty: 4 });
assert.deepEqual(variantOpeningQtyForPortal('warehouse-floor-2', 3), { floor2_wip_qty: 3 });
assert.deepEqual(variantOpeningQtyForPortal('warehouse-floor-1', 2), { floor1_qty: 2 });

const qty0Cards = filterCatalogGroupsByQty(collapsed, { qtyFor: qtyAt(''), qtyZero: true });
assert.equal(qty0Cards[0].displayQty, 0);
assert.equal(qty0Cards[0].totalFarm, 0);
assert.equal(qty0Cards[0].visibleCount, 1);
assert.equal(groupedCardDisplayQty(qty0Cards[0], ''), 0);
const loc1Pos = filterCatalogGroupsByQty(collapsed, { qtyFor: qtyAt(loc1), qtyZero: false });
assert.equal(groupedCardDisplayQty(loc1Pos[0], loc1), loc1Pos[0].qtyByLocation[loc1]);
assert.equal(loc1Pos[0].qtyByLocation[loc1], 25);
const loc2Zero = filterCatalogGroupsByQty(collapsed, { qtyFor: qtyAt(loc2), qtyZero: true });
assert.equal(groupedCardDisplayQty(loc2Zero[0], loc2), 0);

const renamePatch = productGroupUpdatePatch({
  id: 'g1',
  name: 'Old',
  image_url: 'https://cdn/parent.jpg',
  description: 'Keep me',
  category_id: 'cat-1',
  active: false,
  catalog_scope: 'warehouse-farm-1',
}, { name: 'Renamed' });
assert.equal(renamePatch.name, 'Renamed');
assert.equal(renamePatch.image_url, 'https://cdn/parent.jpg');
assert.equal(renamePatch.description, 'Keep me');
assert.equal(renamePatch.category_id, 'cat-1');
assert.equal(renamePatch.active, false);
assert.equal(renamePatch.catalog_scope, 'warehouse-farm-1');
assert.equal(productGroupUpdatePatch(renamePatch, { image_url: '' }).image_url, null);

const bothPhotos = variantPhotoFallback(
  { image_url: 'https://cdn/parent.jpg' },
  [{ image_url: 'https://cdn/child.jpg', metadata: { parent_image_url: 'https://cdn/meta.jpg' } }],
);
assert.equal(bothPhotos, 'https://cdn/parent.jpg');
assert.equal(variantPhotoFallback(
  {},
  [{ image_url: 'https://cdn/child.jpg', metadata: { parent_image_url: 'https://cdn/meta.jpg' } }],
), 'https://cdn/meta.jpg');
const collapsedWithRec = collapseWarehouseCatalogGroups(
  [{ ...A, image_url: 'https://cdn/child.jpg' }, B],
  { groupRecords: [{ id: 'g1', name: 'Parent Product A', image_url: 'https://cdn/parent.jpg' }] },
);
assert.equal(collapsedWithRec[0].imageUrl, 'https://cdn/parent.jpg');
assert.equal(collapsedWithRec[0].variants[0].image_url, 'https://cdn/child.jpg');

const loc1OnlyA = filterCatalogGroupsByQty(
  collapseWarehouseCatalogGroups([A, { ...B, qty_by_location: { [loc1]: 0, [loc2]: 0 } }]),
  { qtyFor: qtyAt(loc1), qtyZero: false },
);
assert.equal(loc1OnlyA[0].visibleCount, 1);
assert.equal(showViewVariantsControl(loc1OnlyA[0]), true);
assert.equal(showViewVariantsControl({ isProductGroup: false, visibleCount: 1 }), false);

const loc1One = filterCatalogGroupsByQty(collapsed, { qtyFor: qtyAt(loc1), qtyZero: false });
const liveInlay = resolveLiveInlayGroup(
  { id: 'a', _group: parent },
  loc1One.map((g) => ({ id: g.key, group: g, assembly: g.variants[0] })),
);
assert.deepEqual(liveInlay._group.variants.map((v) => v.id).sort(), ['a', 'b']);
const qty0Inlay = resolveLiveInlayGroup(
  { id: 'd', _group: parent },
  filterCatalogGroupsByQty(collapsed, { qtyFor: qtyAt(''), qtyZero: true })
    .map((g) => ({ id: g.key, group: g })),
);
assert.equal(qty0Inlay._group.visibleCount, 1);
assert.equal(qty0Inlay._group.variants[0].id, 'd');

assert.equal(existingVariantBelongsToGroup(A, 'g1'), true);
assert.equal(existingVariantBelongsToGroup(A, 'g-other'), false);
assert.equal(existingVariantBelongsToGroup({ id: 'x' }, 'g1'), false);

function simulateInjectedVariantSave({
  failAt,
  variants,
  priorAssemblies = [],
  priorInventory = [],
  priorReservations = new Map(),
  groupId = 'g-new',
}) {
  const assemblies = [...priorAssemblies];
  const inventory = [...priorInventory];
  const reservations = new Map(priorReservations);
  const groups = new Map([[groupId, { id: groupId, name: 'Parent' }]]);
  const persistedChildren = assemblies
    .filter((row) => String(row.metadata?.product_group_id) === groupId)
    .map((row) => ({ id: row.id, sku: row.family_sku }));
  const reservedSkus = [];
  const existingKeys = new Set(assemblies.map((row) => variantDefinitionKey({
    ...row,
    variant_name: row.metadata?.variant_name,
  })));
  try {
    if (failAt === 'before_child') throw new Error('injected:before_child');
    for (const variant of variants) {
      const defKey = variantDefinitionKey(variant);
      if (existingKeys.has(defKey)) {
        const peer = assemblies.find((row) => variantDefinitionKey({
          ...row,
          variant_name: row.metadata?.variant_name,
        }) === defKey);
        if (peer) {
          const res = reservations.get(peer.family_sku);
          if (res && !res.committed_assembly_id) res.committed_assembly_id = peer.id;
          if (!inventory.some((row) => row.assembly_id === peer.id)) {
            inventory.push({ assembly_id: peer.id, qty: Number(variant.qty) || 0 });
          }
        }
        continue;
      }
      const sku = generateNumericWarehouseSku16();
      const reserved = reserveSkuIfAbsent(reservations, sku);
      if (reserved.error) throw new Error(reserved.error.message);
      reservedSkus.push(sku);
      if (failAt === 'before_child_insert') throw new Error('injected:before_child_insert');
      const id = `asm-${sku}`;
      assemblies.push({
        id,
        family_sku: sku,
        metadata: { product_group_id: groupId, variant_name: variant.variant_name },
      });
      persistedChildren.push({ id, sku });
      if (failAt === 'after_child') throw new Error('injected:after_child');
      if (failAt === 'opening_stock') throw new Error('injected:opening_stock');
      inventory.push({ assembly_id: id, qty: Number(variant.qty) || 0 });
      if (failAt === 'before_commit') throw new Error('injected:before_commit');
      reservations.get(sku).committed_assembly_id = id;
      existingKeys.add(defKey);
      if (failAt === 'second_sibling') throw new Error('injected:second_sibling');
    }
  } catch (err) {
    reservationsSafeToRelease(reservedSkus, persistedChildren).forEach((sku) => {
      releaseUncommittedSku(reservations, sku);
    });
    const queriedChildIds = assemblies
      .filter((row) => String(row.metadata?.product_group_id) === groupId)
      .map((row) => row.id);
    if (shouldDeleteNewParentGroup({
      createdThisCall: priorAssemblies.length === 0,
      persistedChildIds: persistedChildren.map((row) => row.id),
      queriedChildIds,
    })) {
      groups.delete(groupId);
    }
    return { error: err.message, groups, assemblies, inventory, reservations };
  }
  return { error: null, groups, assemblies, inventory, reservations };
}

function assertRecovered(state, { allowUncommittedForChildren = false } = {}) {
  const childCount = state.assemblies.length;
  if (childCount === 0) assert.equal(state.groups.size, 0);
  else assert.equal(state.groups.size, 1);
  [...state.reservations.entries()].forEach(([sku, row]) => {
    if (row.committed_assembly_id) return;
    assert.equal(allowUncommittedForChildren, true);
    assert.ok(state.assemblies.some((a) => a.family_sku === sku));
  });
  const bySku = new Set();
  state.assemblies.forEach((row) => {
    assert.equal(bySku.has(row.family_sku), false);
    bySku.add(row.family_sku);
  });
  const stockByAsm = new Map();
  state.inventory.forEach((row) => {
    stockByAsm.set(row.assembly_id, (stockByAsm.get(row.assembly_id) || 0) + 1);
  });
  stockByAsm.forEach((n) => assert.equal(n, 1));
}

const variantPair = [
  { variant_name: 'Brown', qty: 4 },
  { variant_name: 'Black', qty: 2 },
];
['before_child', 'before_child_insert', 'after_child', 'opening_stock', 'before_commit', 'second_sibling'].forEach((failAt) => {
  const failed = simulateInjectedVariantSave({ failAt, variants: variantPair });
  assert.ok(String(failed.error).startsWith('injected:'));
  assertRecovered(failed, {
    allowUncommittedForChildren: ['after_child', 'opening_stock', 'before_commit'].includes(failAt),
  });
  const retried = simulateInjectedVariantSave({
    failAt: '',
    variants: variantPair,
    priorAssemblies: failed.assemblies,
    priorInventory: failed.inventory,
    priorReservations: failed.reservations,
  });
  assert.equal(retried.error, null);
  assertRecovered(retried);
  assert.equal(retried.assemblies.length, 2);
  assert.equal(retried.inventory.length, 2);
});

import {
  applyCountryOfOriginToMetadata,
  assertAllSubmittedCountriesValid,
  assertCountryOfOrigin,
  inheritDefaultCountryOfOrigin,
  interactiveCreateDraftReset,
  normalizeCountryOfOrigin,
  readCountryOfOrigin,
} from '../src/utils/countryOfOrigin.js';

assert.equal(normalizeCountryOfOrigin('cn'), 'CN');
assert.equal(normalizeCountryOfOrigin('ZZ'), '');
assert.equal(assertCountryOfOrigin(''), '');
assert.throws(() => assertCountryOfOrigin('ZZ'));
assert.equal(readCountryOfOrigin({ metadata: { country_of_origin: 'TR' } }), 'TR');
assert.equal(readCountryOfOrigin({ metadata: {} }), '');
const preserved = applyCountryOfOriginToMetadata({ country_of_origin: 'CN', other: 1 }, {});
assert.equal(preserved.country_of_origin, 'CN');
assert.equal(preserved.other, 1);
const cleared = applyCountryOfOriginToMetadata({ country_of_origin: 'CN' }, { country_of_origin: '' });
assert.equal(cleared.country_of_origin, undefined);
const setCn = applyCountryOfOriginToMetadata({}, { country_of_origin: 'cn' });
assert.equal(setCn.country_of_origin, 'CN');
assert.throws(() => assertAllSubmittedCountriesValid({
  variants: [{ country_of_origin: 'CN' }, { country_of_origin: 'ZZ' }],
}));
const inherited = inheritDefaultCountryOfOrigin([
  { country_of_origin: 'CN', countryManual: true },
  { country_of_origin: 'CN', countryManual: false },
], 'TR');
assert.equal(inherited[0].country_of_origin, 'CN');
assert.equal(inherited[1].country_of_origin, 'TR');
assert.equal(interactiveCreateDraftReset().createOperationId, '');

assert.equal(shouldDeleteNewParentGroup({ createdThisCall: true, persistedChildIds: ['c1'], queriedChildIds: [] }), false);
assert.equal(shouldDeleteNewParentGroup({ createdThisCall: true, persistedChildIds: [], queriedChildIds: ['c1'] }), false);
assert.equal(reservationsSafeToRelease(['s1', 's2'], [{ sku: 's1' }]).join(), 's2');

import { register } from 'node:module';

register('./esmResolveJsHook.mjs', import.meta.url);
const { runWarehouseProductGroupSaveIntegrity } = await import('./verifyWarehouseProductGroupSaveIntegrity.js');
await runWarehouseProductGroupSaveIntegrity();

console.log('verifyWarehouseProductGroups: ok');
