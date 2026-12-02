#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import assert from 'assert';

const root = path.resolve(import.meta.dirname, '..');

const mustInclude = [
  ['src/mobile/mobileAccessManifest.js', 'warehouse_farm_1'],
  ['src/mobile/mobileAccessManifest.js', 'delivery_farm'],
  ['src/constants/farmWarehouseLocations.js', 'Farm Warehouse 1'],
  ['src/constants/farmWarehouseLocations.js', 'listFarmWarehouseLocations'],
  ['src/constants/farmWarehouseLocations.js', 'listFarmGroupWarehouseLocations'],
  ['src/constants/farmWarehouseLocations.js', "name: 'PEP'"],
  ['src/constants/farmWarehouseLocations.js', "name: 'Lubambe'"],
  ['src/constants/farmWarehouseLocations.js', "name: 'Factory'"],
  ['mobile-apps/warehouse-catalog/App.js', "title: 'Warehouses'"],
  ['src/mobile/mobileAccessManifest.js', "label: 'Warehouses'"],
  ['server/lib/farmWarehouseDelivery.js', 'farm_locations'],
  ['server/lib/farmWarehouseDelivery.js', 'fetchCatalogForFarmDelivery'],
  ['server/lib/ensureFarmWarehouseLocation.js', 'ensureFarmWarehouseLocation'],
  ['server/lib/warehouseFarmDeliveryNumber.js', 'FRM0000000001'],
  ['server/lib/warehouseFarmReturnNumber.js', 'WFLR0000000001'],
  ['mobile-apps/warehouse-catalog/App.js', 'FarmWarehouse'],
  ['mobile-apps/warehouse-delivery/App.js', 'FarmSendHome'],
  ['mobile-apps/warehouse-delivery/App.js', 'WarehouseFromFarmHome'],
  ['src/mobile/mobileAccessManifest.js', 'delivery_send_warehouse'],
  ['server/lib/farmWarehouseDelivery.js', 'credit_destination'],
  ['server/lib/farmWarehouseDelivery.js', 'KITWE_LOCATION_ID'],
  ['mobile-apps/warehouse-delivery/deliveryKit/screens/WarehouseFromFarmHomeScreen.js', 'deliveryFarmDestKitwe'],
  ['mobile-apps/warehouse-delivery/deliveryKit/screens/WarehouseFromFarmHomeScreen.js', 'DeliveryWarehouseProductGrid'],
  ['mobile-apps/warehouse-delivery/deliveryKit/screens/WarehouseFromFarmHomeScreen.js', 'remainingQty'],
  ['mobile-apps/warehouse-delivery/deliveryKit/components/DeliveryWarehouseProductGrid.js', 'numColumns={2}'],
  ['src/hubs/WarehouseFloorsHubPage.js', 'FARM_GROUP_WAREHOUSE_DEFS'],
  ['src/hubs/WarehouseFloorsHubPage.js', 'warehouseKey'],
  ['mobile-apps/warehouse-catalog/screens/FarmWarehouseScreen.js', 'locationFilterId'],
  ['mobile-apps/warehouse-catalog/screens/FarmWarehouseScreen.js', 'selectedCategoryIds'],
  ['mobile-apps/warehouse-catalog/screens/FarmWarehouseScreen.js', 'Categories in Warehouses'],
  ['mobile-apps/warehouse-catalog/screens/FarmWarehouseScreen.js', 'mergeWarehouseSlots'],
  ['mobile-apps/warehouse-catalog/screens/FarmWarehouseScreen.js', 'roomGrid'],
  ['mobile-apps/warehouse-catalog/screens/FarmWarehouseScreen.js', 'handleSaveInlayQty'],
  ['mobile-apps/warehouse-catalog/screens/FarmWarehouseScreen.js', '!locationFilterId'],
  ['mobile-apps/warehouse-catalog/screens/FarmWarehouseScreen.js', 'catalog-farm-set-catalog-number'],
  ['src/utils/farmBoardCatalogNumber.js', 'Melamine Boards 16mm'],
  ['mobile-apps/warehouse-catalog/shared/CatalogUniformThumb.js', 'Image.getSize'],
  ['mobile-apps/warehouse-catalog/shared/CatalogUniformThumb.js', 'resizeMode="stretch"'],
];

for (const [rel, needle] of mustInclude) {
  const src = fs.readFileSync(path.join(root, rel), 'utf8');
  assert(src.includes(needle), `${rel} must include ${needle}`);
}

const wm = fs.readFileSync(path.join(root, 'server/handlers/warehouse-mobile.js'), 'utf8');
['catalog-farm-list', 'catalog-farm-create', 'catalog-farm-set-catalog-number', 'catalog-farm-set-delivery-routes', 'farm-delivery-submit', 'farm-delivery-catalog', 'farm-return-catalog', 'farm-return-submit', 'catalog-storerooms-list'].forEach((op) => {
  assert(wm.includes(`'${op}'`), `warehouse-mobile missing op ${op}`);
});

const farmView = fs.readFileSync(path.join(root, 'src/utils/farmWarehouseCatalogView.js'), 'utf8');
assert(farmView.includes('isFarmCatalogAssembly'), 'farm catalog must tag farm_catalog assemblies');
assert(farmView.includes('findAssemblyBySkuInScope'), 'farm catalog must match SKUs per farm vs warehouse scope');

const farmDel = fs.readFileSync(path.join(root, 'server/lib/farmWarehouseDelivery.js'), 'utf8');
assert(farmDel.includes('findOrCreateFloor2AssemblyFromFarm'), 'farm SKU helper remains for warehouse→farm send');
assert(farmDel.includes('farm_to_factory'), 'farm warehouse option credits Factory location');
assert(farmDel.includes('isFarmWarehouseDest'), 'farm warehouse dest aliases warehouse/factory');
assert(farmDel.includes('isFarmFloor2Dest'), 'farm Floor 2 dest credits Floor 2');
assert(farmDel.includes('farm_delivery_routes'), 'farm products expose assigned delivery routes');
assert(farmDel.includes('catalog_number'), 'farm return catalog includes Cat. #');
assert(farmDel.includes('setFarmDeliveryRoutes'), 'farm products can save delivery routes');
assert(farmDel.includes('createFarmCatalogProduct'), 'farm catalog create required');
assert(farmDel.includes('farmGroupLocations'), 'catalog farm list must include PEP/Lubambe/Factory');
assert(farmDel.includes('grand_qty'), 'warehouses page must expose SKU grand total');
assert(farmDel.includes('qty_by_location'), 'warehouses page must expose qty per location');
assert(farmDel.includes('generateRandomWarehouseSku16'), 'farm create must auto-generate SKU when omitted');

const hub = fs.readFileSync(path.join(root, 'src/hubs/WarehouseFloorsHubPage.js'), 'utf8');
assert(hub.includes('warehouse-farm-1'), 'Farm hub must open Floor 1-style product create');
assert(hub.includes('productOnly'), 'Farm create is Product only (no set/packet)');
const farmPage = fs.readFileSync(path.join(root, 'src/FarmWarehouse1Page.js'), 'utf8');
assert(farmPage.includes('/edit?portal=warehouse-farm-1'), 'Farm list must offer Edit after save');
assert(farmPage.includes('handleDeleteFarmProduct'), 'Farm list must offer Delete');
assert(farmPage.includes('qty_by_location'), 'web farm page must load qty per warehouse location');
assert(farmPage.includes('farm-delivery-route-chip'), 'web farm page must set Kitwe/Factory/Floor 2 routes');
assert(farmPage.includes('listFarmGroupWarehouseLocations'), 'web farm page must load farm group warehouses');
assert(farmPage.includes('warehouseKey'), 'web farm page must open one warehouse at a time');

const {
  buildFarmWarehouseCandidates,
  findAssemblyBySkuInScope,
  isFarmCatalogAssembly,
} = await import('../src/utils/farmWarehouseCatalogView.js');

const floor2 = { id: 'w1', name: 'Chair', family_sku: 'SKU-1', item_kind: 'product', metadata: {} };
const farmOnly = {
  id: 'f1',
  name: 'Farm Chair',
  family_sku: 'SKU-1',
  item_kind: 'product',
  metadata: { farm_catalog: true },
};
assert(isFarmCatalogAssembly(farmOnly));
assert(!isFarmCatalogAssembly(floor2));
const farmRows = buildFarmWarehouseCandidates(
  [floor2, farmOnly],
  [{ assembly_id: 'w1', location_id: 'L2', quantity: 9 }],
  [{ assembly_id: 'f1', location_id: 'LF', quantity: 2 }],
  'L2',
  'LF',
);
assert(farmRows.length === 1 && farmRows[0].assembly_id === 'f1', 'farm list must not include Floor 2-only products');
const farmRowsWithFloorStockOnFarm = buildFarmWarehouseCandidates(
  [floor2, farmOnly],
  [{ assembly_id: 'w1', location_id: 'L2', quantity: 9 }],
  [
    { assembly_id: 'w1', location_id: 'LF', quantity: 5 },
    { assembly_id: 'f1', location_id: 'LF', quantity: 2 },
  ],
  'L2',
  'LF',
);
assert(
  farmRowsWithFloorStockOnFarm.length === 1 && farmRowsWithFloorStockOnFarm[0].assembly_id === 'f1',
  'farm list must never include Floor 1 / Floor 2 products even if they have farm-location qty',
);
assert(farmRows[0].quantity === 2 && farmRows[0].farm_qty === 2, 'farm list must expose on-hand qty');
assert(findAssemblyBySkuInScope([floor2, farmOnly], 'SKU-1', { farmCatalog: false })?.id === 'w1');
assert(findAssemblyBySkuInScope([floor2, farmOnly], 'SKU-1', { farmCatalog: true })?.id === 'f1');

const { listStoreroomLocations } = await import('../src/constants/carpentryWarehouses.js');
const rooms = listStoreroomLocations([
  { id: 'a', name: 'Carpentry Warehouse 1' },
  { id: 'b', name: 'Carpentry Warehouse 2' },
  { id: 'c', name: 'Carpentry Warehouse 3' },
  { id: 'd', name: 'Carpentry Warehouse 4' },
  { id: 'e', name: 'Showroom' },
]);
assert(rooms.map((r) => r.storeroom_index).join(',') === '1,2,3,4', 'new Carpentry Warehouse N locations must appear without a rebuild');
assert(rooms[3].label === 'Storeroom 4');

console.log('verifyFarmWarehouse: ok');
