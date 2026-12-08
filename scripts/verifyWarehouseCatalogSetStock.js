import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { WAREHOUSE_FACTORY_LOCATION_ID } from '../src/constants/warehouseShowroomLocations.js';
import { KITWE_LOCATION_ID } from '../src/constants/warehouseShowroomLocations.js';
import { attachWarehouseStockTotals } from '../src/utils/warehouseCatalogStock.js';
import { buildWarehouseFloorLeftoverByScope } from '../src/utils/warehouseFloorLeftoverMaps.js';
import {
  buildWarehouseAssemblyLeftoverQtyMap,
  computeSetComponentUnitsReserved,
  computeWarehouseFactorySetBuildableQty,
  computeWarehouseComponentLeftoverQty,
  formatWarehouseSetStockCount,
} from '../src/utils/warehouseSetMath.js';
import {
  formatWarehouseSetDimensionsLabel,
  warehouseSetUnitVolumeM3,
  warehouseSetStockVolumeM3,
} from '../src/utils/warehouseSetAssemblySpecs.js';

const setId = 'set-1';
const threeSeater = 'prod-3';
const single = 'prod-1';

const setItems = [
  {
    set_assembly_id: setId,
    component_assembly_id: threeSeater,
    quantity: 2,
    location_id: WAREHOUSE_FACTORY_LOCATION_ID,
  },
  {
    set_assembly_id: setId,
    component_assembly_id: single,
    quantity: 2,
    location_id: WAREHOUSE_FACTORY_LOCATION_ID,
  },
];

const buildable = computeWarehouseFactorySetBuildableQty(
  setId,
  setItems,
  (id) => (String(id) === threeSeater || String(id) === single ? 18 : 0),
);

if (buildable !== 9) {
  console.error('[verifyWarehouseCatalogSetStock] expected 9 buildable sets, got', buildable);
  process.exit(1);
}

const catalog = attachWarehouseStockTotals({
  warehouseLocationId: WAREHOUSE_FACTORY_LOCATION_ID,
  setItems,
  assemblies: [
    { id: setId, name: 'Test Set', item_kind: 'set', inventory_mode: 'finished' },
    { id: threeSeater, name: '3 Seater', inventory_mode: 'finished' },
    { id: single, name: 'Single', inventory_mode: 'finished' },
  ],
  packets: [],
  assemblyPackets: [],
  inventory: [],
  assemblyInventory: [
    { assembly_id: threeSeater, location_id: WAREHOUSE_FACTORY_LOCATION_ID, quantity: 18 },
    { assembly_id: single, location_id: WAREHOUSE_FACTORY_LOCATION_ID, quantity: 18 },
  ],
});

if (catalog.assemblyWarehouseQty[setId] !== 9) {
  console.error('[verifyWarehouseCatalogSetStock] attachWarehouseStockTotals set qty wrong');
  process.exit(1);
}

if (formatWarehouseSetStockCount(1) !== '1 Set' || formatWarehouseSetStockCount(4) !== '4 Sets') {
  console.error('[verifyWarehouseCatalogSetStock] formatWarehouseSetStockCount failed');
  process.exit(1);
}

const setA = 'set-a';
const productB = 'prod-b';
const productC = 'prod-c';
const excessSetItems = [
  {
    set_assembly_id: setA,
    component_assembly_id: productB,
    quantity: 2,
    location_id: WAREHOUSE_FACTORY_LOCATION_ID,
  },
  {
    set_assembly_id: setA,
    component_assembly_id: productC,
    quantity: 2,
    location_id: WAREHOUSE_FACTORY_LOCATION_ID,
  },
];

const excessCatalog = attachWarehouseStockTotals({
  warehouseLocationId: WAREHOUSE_FACTORY_LOCATION_ID,
  setItems: excessSetItems,
  assemblies: [
    { id: setA, name: 'Set A', item_kind: 'set', inventory_mode: 'finished' },
    { id: productB, name: 'Product B', inventory_mode: 'finished' },
    { id: productC, name: 'Product C', inventory_mode: 'finished' },
  ],
  packets: [],
  assemblyPackets: [],
  inventory: [],
  assemblyInventory: [
    { assembly_id: productB, location_id: WAREHOUSE_FACTORY_LOCATION_ID, quantity: 3 },
    { assembly_id: productC, location_id: WAREHOUSE_FACTORY_LOCATION_ID, quantity: 2 },
  ],
});

if (excessCatalog.assemblyWarehouseQty[setA] !== 1) {
  console.error('[verifyWarehouseCatalogSetStock] expected 1 buildable set, got', excessCatalog.assemblyWarehouseQty[setA]);
  process.exit(1);
}

const leftoverB = excessCatalog.assemblyWarehouseLeftoverQty?.[productB];
const leftoverC = excessCatalog.assemblyWarehouseLeftoverQty?.[productC];
if (leftoverB !== 1 || leftoverC !== 0) {
  console.error('[verifyWarehouseCatalogSetStock] leftover wrong', { leftoverB, leftoverC });
  process.exit(1);
}

const reserved = computeSetComponentUnitsReserved(excessSetItems, () => 1);
if (computeWarehouseComponentLeftoverQty(3, reserved.get(productB)) !== 1) {
  console.error('[verifyWarehouseCatalogSetStock] reservation math failed for B');
  process.exit(1);
}

const leftoverMap = buildWarehouseAssemblyLeftoverQtyMap(
  excessCatalog.assemblyWarehouseQty,
  excessSetItems,
  excessCatalog.assemblies,
);
if (leftoverMap[productB] !== 1) {
  console.error('[verifyWarehouseCatalogSetStock] buildWarehouseAssemblyLeftoverQtyMap failed');
  process.exit(1);
}

const { collectFactorySetComponentAssemblyIds } = await import('../src/utils/warehouseSetItems.js');
const kitweOnlyItems = [
  {
    set_assembly_id: 'set-kitwe',
    component_assembly_id: 'butterfly-chair',
    quantity: 1,
    location_id: KITWE_LOCATION_ID,
  },
];
if (collectFactorySetComponentAssemblyIds(kitweOnlyItems).has('butterfly-chair')) {
  console.error('[verifyWarehouseCatalogSetStock] kitwe-only components must not be factory extras');
  process.exit(1);
}
const dualRecipeItems = [
  ...excessSetItems,
  {
    set_assembly_id: setA,
    component_assembly_id: productB,
    quantity: 2,
    location_id: KITWE_LOCATION_ID,
  },
];
const scopedLeftover = buildWarehouseFloorLeftoverByScope({
  floor1QtyMap: excessCatalog.assemblyWarehouseQty,
  floor2QtyMap: {},
  setItems: dualRecipeItems,
  assemblies: excessCatalog.assemblies,
  recipeLocationId: WAREHOUSE_FACTORY_LOCATION_ID,
});
if (scopedLeftover.floor1[productB] !== 1 || scopedLeftover.all[productB] !== 1) {
  console.error('[verifyWarehouseCatalogSetStock] factory leftover scope must ignore kitwe recipe rows');
  process.exit(1);
}

console.log('[verifyWarehouseCatalogSetStock] ok');

const portalPage = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/WarehouseProductsPage.js'), 'utf8');
if (!portalPage.includes('buildWarehouseFloorLeftoverByScope')) {
  console.error('[verifyWarehouseCatalogSetStock] web portal must scope floor leftovers to factory recipe');
  process.exit(1);
}
if (!portalPage.includes('buildWarehouseAssemblyLeftoverQtyMap')) {
  console.error('[verifyWarehouseCatalogSetStock] web portal must compute set component leftovers');
  process.exit(1);
}
if (!portalPage.includes('catalogDisplayStockByAssembly')) {
  console.error('[verifyWarehouseCatalogSetStock] web portal must map catalog display stock');
  process.exit(1);
}
if (!portalPage.includes('isWarehouseSetAssembly(a)')) {
  console.error('[verifyWarehouseCatalogSetStock] Sets view must list set assemblies only');
  process.exit(1);
}
if (portalPage.includes('factorySetComponentIds') || portalPage.includes('Set component')) {
  console.error('[verifyWarehouseCatalogSetStock] Sets view must not merge or badge set components');
  process.exit(1);
}
console.log('[verifyWarehouseCatalogSetStock] web portal parity ok');

const setQtyJs = fs.readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/utils/warehouseSetAssemblyQty.js'),
  'utf8',
);
if (!setQtyJs.includes('applyWarehouseSetQuantityFromRecipe')) {
  console.error('[verifyWarehouseCatalogSetStock] sets must consume components when qty increases');
  process.exit(1);
}
if (!setQtyJs.includes('setCatalogScopeIdsAtLocation')) {
  console.error('[verifyWarehouseCatalogSetStock] set qty save must scope catalog reads');
  process.exit(1);
}
console.log('[verifyWarehouseCatalogSetStock] set recipe qty ok');

const specLines = [
  { component_assembly_id: threeSeater, quantity: 2 },
  { component_assembly_id: single, quantity: 1 },
];
const asmById = (id) => {
  if (String(id) === threeSeater) return { dim_length: 100, dim_width: 50, dim_height: 40 };
  if (String(id) === single) return { dim_length: 80, dim_width: 40, dim_height: 35 };
  return null;
};
const perSetM3 = warehouseSetUnitVolumeM3(specLines, asmById);
const threeSetsM3 = warehouseSetStockVolumeM3(specLines, asmById, 3);
if (perSetM3 == null || threeSetsM3 == null || threeSetsM3 !== perSetM3 * 3) {
  console.error('[verifyWarehouseCatalogSetStock] set component volume rollup failed', { perSetM3, threeSetsM3 });
  process.exit(1);
}
if (!formatWarehouseSetDimensionsLabel(specLines, asmById).includes('cm')) {
  console.error('[verifyWarehouseCatalogSetStock] set summed dimensions label missing');
  process.exit(1);
}
if (!portalPage.includes('WarehouseSetRecipeExpandPanel')) {
  console.error('[verifyWarehouseCatalogSetStock] web portal must expand set components in floor list');
  process.exit(1);
}
const setPanel = fs.readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/components/WarehouseSetRecipeExpandPanel.js'),
  'utf8',
);
if (!setPanel.includes('warehouse-set-recipe-table')) {
  console.error('[verifyWarehouseCatalogSetStock] set expand must use recipe table layout');
  process.exit(1);
}
if (!setPanel.includes('warehouse-set-recipe-table__sku')) {
  console.error('[verifyWarehouseCatalogSetStock] set expand must show component SKU');
  process.exit(1);
}
if (!setPanel.includes('resolveFloor1CatalogImageUrlForAssembly')) {
  console.error('[verifyWarehouseCatalogSetStock] set components must resolve Floor 1 catalog photos');
  process.exit(1);
}
const floor1Img = fs.readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/utils/warehouseFloor1CatalogImage.js'),
  'utf8',
);
if (!floor1Img.includes('resolveFloor1CatalogImageUrlForAssembly')) {
  console.error('[verifyWarehouseCatalogSetStock] Floor 1 images must use SKU-family catalog resolver');
  process.exit(1);
}
if (!setPanel.includes('resolveWarehouseFloor2PortalImageUrl')) {
  console.error('[verifyWarehouseCatalogSetStock] set components must show Floor 2 WIP on Floor 2 list');
  process.exit(1);
}
if (!setPanel.includes('listFloor')) {
  console.error('[verifyWarehouseCatalogSetStock] set expand must choose photo floor');
  process.exit(1);
}
if (!portalPage.includes('listFloor={floorFilter')) {
  console.error('[verifyWarehouseCatalogSetStock] warehouse list must pass floor for set component photos');
  process.exit(1);
}
if (!portalPage.includes('isWarehouseSetAssembly(item)) return 0')) {
  console.error('[verifyWarehouseCatalogSetStock] stock m³ must skip set assembly rows');
  process.exit(1);
}
console.log('[verifyWarehouseCatalogSetStock] set volume ok');
