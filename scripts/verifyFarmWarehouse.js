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
  ['src/constants/farmWarehouseLocations.js', 'resolveFarmGroupWarehouseByKey'],
  ['src/constants/farmWarehouseLocations.js', "name: 'PEP'"],
  ['src/constants/farmWarehouseLocations.js', "name: 'Lubambe'"],
  ['src/constants/farmWarehouseLocations.js', "name: 'Factory'"],
  ['src/constants/farmWarehouseLocations.js', "name: 'Exterior Room'"],
  ['src/constants/farmWarehouseLocations.js', "key: 'aluminium'"],
  ['mobile-apps/warehouse-catalog/vendor/repoSrc/constants/farmWarehouseLocations.js', "name: 'Exterior Room'"],
  ['mobile-apps/warehouse-catalog/screens/CatalogHubScreen.js', "FarmWarehouse: 'Warehouses'"],
  ['src/mobile/mobileAccessManifest.js', "label: 'Warehouses'"],
  ['server/lib/farmWarehouseDelivery.js', 'farm_locations'],
  ['server/lib/farmWarehouseDelivery.js', 'fetchCatalogForFarmDelivery'],
  ['server/lib/ensureFarmWarehouseLocation.js', 'ensureFarmWarehouseLocation'],
  ['server/lib/warehouseFarmDeliveryNumber.js', 'WHFRMD0000000001'],
  ['src/mobile/mobileAccessManifest.js', 'delivery_floor2_to_farm'],
  ['mobile-apps/warehouse-delivery/screens/DashboardScreen.js', 'dashFloor2ToFarm'],
  ['server/lib/warehouseFarmReturnNumber.js', 'WFLR0000000001'],
  ['mobile-apps/warehouse-catalog/screens/CatalogHubScreen.js', 'FarmWarehouse'],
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
  ['mobile-apps/warehouse-catalog/screens/FarmWarehouseScreen.js', 'FarmWarehouseFootprintPanel'],
  ['mobile-apps/warehouse-catalog/screens/FarmWarehouseScreen.js', '!locationFilterId'],
  ['mobile-apps/warehouse-catalog/screens/FarmWarehouseScreen.js', 'catalog-farm-set-catalog-number'],
  ['mobile-apps/warehouse-catalog/screens/FarmWarehouseScreen.js', 'FarmWarehouseFootprintPanel'],
  ['mobile-apps/warehouse-catalog/shared/components/FarmWarehouseFootprintPanel.js', 'Stock on list'],
  ['mobile-apps/warehouse-catalog/shared/components/FarmWarehouseFootprintPanel.js', 'Warehouse capacity'],
  ['mobile-apps/warehouse-catalog/screens/WarehouseProductsScreen.js', 'FarmWarehouseFootprintPanel'],
  ['mobile-apps/warehouse-catalog/screens/WarehouseProductsScreen.js', 'sumFloor1OccupancyExtrasM3'],
  ['src/WarehouseProductsPage.js', 'sumFloor1OccupancyExtrasM3'],
  ['src/WarehouseProductsPage.js', 'FarmWarehouseFootprintPanel'],
  ['server/handlers/warehouse-mobile.js', 'catalog-assembly-update-dimensions'],
  ['src/FarmWarehouse1Page.js', 'FarmWarehouseFootprintPanel'],
  ['src/FarmWarehouse1Page.js', 'FarmWarehouseFootprintAllSummary'],
  ['src/FarmWarehouse1Page.js', 'listFarmGroupWarehouseLocations(locRows'],
  ['src/components/FarmWarehouseFootprintPanel.js', 'postSetFarmWarehouseFootprint'],
  ['src/components/FarmWarehouseFootprintPanel.js', 'farm-warehouse-footprint__edit'],
  ['src/components/FarmWarehouseFootprintPanel.js', 'fieldsLocked'],
  ['src/services/carpentryCatalogApi.js', 'catalog-farm-set-warehouse-footprint'],
  ['src/services/carpentryCatalogApi.js', 'catalog-farm-duplicate'],
  ['server/lib/farmWarehouseDelivery.js', 'setFarmWarehouseFootprint'],
  ['src/utils/farmBoardCatalogNumber.js', 'Melamine Boards 16mm'],
  ['mobile-apps/warehouse-catalog/shared/CatalogUniformThumb.js', 'Image.getSize'],
  ['mobile-apps/warehouse-catalog/shared/CatalogUniformThumb.js', 'resizeMode="stretch"'],
];

for (const [rel, needle] of mustInclude) {
  const src = fs.readFileSync(path.join(root, rel), 'utf8');
  assert(src.includes(needle), `${rel} must include ${needle}`);
}

const wm = fs.readFileSync(path.join(root, 'server/handlers/warehouse-mobile.js'), 'utf8');
['catalog-farm-list', 'catalog-farm-create', 'catalog-farm-duplicate', 'catalog-farm-set-catalog-number', 'catalog-farm-set-delivery-routes', 'catalog-farm-update-name', 'catalog-farm-update-dimensions', 'catalog-farm-set-warehouse-footprint', 'farm-delivery-submit', 'farm-delivery-catalog', 'farm-return-catalog', 'farm-return-submit', 'catalog-storerooms-list'].forEach((op) => {
  assert(wm.includes(`'${op}'`), `warehouse-mobile missing op ${op}`);
});

const farmView = fs.readFileSync(path.join(root, 'src/utils/farmWarehouseCatalogView.js'), 'utf8');
assert(farmView.includes('isFarmCatalogAssembly'), 'farm catalog must tag farm_catalog assemblies');
assert(
  !farmView.includes('isWarehouseSetAssembly(assembly)'),
  'farm list must keep mattress / high-gloss / set farm products so routes can save',
);
assert(farmView.includes('findAssemblyBySkuInScope'), 'farm catalog must match SKUs per farm vs warehouse scope');
assert(farmView.includes('dim_length'), 'Factory to Farm catalog rows include product dimensions');
assert(farmView.includes('debit_disabled'), 'Factory to Farm marks Floor 2 debit disabled when qty < 0');
assert(farmView.includes('readWarehouseFloor2WipImageUrl'), 'Factory to Farm uses Floor 2 WIP images');
assert(farmView.includes('copyFloor2IdentityForFarmProduct'), 'farm create must copy identity from matching Floor 2 SKU');
assert(farmView.includes('warehouseAssemblyFloor2WipImageUrl'), 'farm images must use Floor 2 WIP only');
assert(
  fs.readFileSync(path.join(root, 'src/utils/carpentryCatalogMutations.js'), 'utf8').includes('ensureWarehouseFloor2FromFarmCatalogCreate'),
  'farm create must seed Floor 2 warehouse row at qty 0',
);
assert(
  fs.readFileSync(path.join(root, 'src/utils/carpentryCatalogMutations.js'), 'utf8').includes('hasFarmCatalogPeer'),
  'farm Floor 2 mirror keeps set components when a farm catalog row shares the SKU',
);
assert(
  fs.readFileSync(path.join(root, 'src/utils/carpentryCatalogMutations.js'), 'utf8').includes('farmCatalogPhotoUrl(farmAsm)'),
  'farm Floor 2 mirror copies farm photo onto Floor 2 WIP',
);
assert(
  fs.readFileSync(path.join(root, 'src/utils/carpentryCatalogMutations.js'), 'utf8').includes('dim_length: farmAsm.dim_length'),
  'farm Floor 2 mirror copies farm dimensions onto the warehouse SKU',
);
assert(
  fs.readFileSync(path.join(root, 'src/WarehouseProductsPage.js'), 'utf8').includes("floorFilter === 'floor2'"),
  'Floor 2 tab shows qty including 0',
);
assert(
  !fs.readFileSync(path.join(root, 'src/WarehouseProductsPage.js'), 'utf8').includes("floorFilter === 'floor1') return false"),
  'Floor 1 must list on-hand set components (same as Upholstery Floor 1)',
);
assert(
  fs.readFileSync(path.join(root, 'src/WarehouseProductsPage.js'), 'utf8').includes('farm-catalog rows live under Warehouses'),
  'Floors hub must not list farm-catalog assembly rows (warehouse Floor 2 mirrors only)',
);
assert(
  fs.readFileSync(path.join(root, 'src/WarehouseProductsPage.js'), 'utf8').includes("floorFilter === 'floor2' && isWarehouseSetAssembly"),
  'Floor 2 catalog must not list factory sets',
);
assert(
  fs.readFileSync(path.join(root, 'src/WarehouseProductsPage.js'), 'utf8').includes('Floor 1 Qty'),
  'Floor 1 product rows must show Floor 1 Qty including set components',
);
assert(
  fs.readFileSync(path.join(root, 'src/WarehouseProductsPage.js'), 'utf8').includes('Sets belong on /kitwe-products only'),
  'Floor 1 / floors must list product SKUs, not warehouse sets',
);
assert(
  fs.readFileSync(path.join(root, 'src/WarehouseProductsPage.js'), 'utf8').includes('componentSearchHits'),
  'All floors search must include factory set components',
);
assert(
  fs.readFileSync(path.join(root, 'src/utils/farmWarehouseCatalogView.js'), 'utf8').includes('farm_home_warehouse_id'),
  'farm catalog records home warehouse on create',
);
assert(farmView.includes('warehouse_floor2_farm_mirror'), 'warehouse Floor 2 mirror flag for farm creates');
assert(farmView.includes('resolveWarehouseFloor2PortalImageUrl'), 'Floor 2 portal must match farm image rules');
assert(farmView.includes('resolveWarehouseFloor1PortalImageUrl'), 'Floor 1 portal must use catalog image_url only');
const floor1Img = fs.readFileSync(path.join(root, 'src/utils/warehouseFloor1CatalogImage.js'), 'utf8');
assert(floor1Img.includes('isFloor2WipStoragePath'), 'Floor 1 must reject WIP paths on catalog image_url');
assert(floor1Img.includes('warehouse-production-products'), 'Floor 1 must recognize production catalog paths');

const farmDel = fs.readFileSync(path.join(root, 'server/lib/farmWarehouseDelivery.js'), 'utf8');
assert(farmDel.includes('findOrCreateFloor2AssemblyFromFarm'), 'farm SKU helper remains for warehouse→farm send');
assert(farmDel.includes('findOrCreateFloor1AssemblyFromFarm'), 'farm send to Floor 1 clones warehouse product when SKU is missing');
assert(farmDel.includes('insertWarehouseCloneFromFarm'), 'farm→Floor 1 clone copies name, SKU, photo, dims, colors');
assert(farmDel.includes('floor1Catalog: true'), 'farm→Floor 1 credit uses Floor 1 catalog clone');
assert(farmDel.includes('stockReversals'), 'farm send must restore qty if the delivery note fails to save');
assert(farmDel.includes('farmReturnSubmitUserMessage'), 'farm send must hide Firestore undefined errors');
assert(farmDel.includes('farmFirestoreMetadata'), 'farm send must strip undefined Firestore metadata');
assert(
  fs.readFileSync(path.join(root, 'server/handlers/warehouse-mobile.js'), 'utf8').includes('stripUndefinedMetadata({'),
  'Floor 2→Farm submit must strip undefined session metadata',
);
assert(
  fs.readFileSync(path.join(root, 'server/lib/firebaseAdmin.js'), 'utf8').includes('ignoreUndefinedProperties'),
  'Firestore admin must ignore undefined properties',
);
assert(farmDel.includes('debitMatchingSkuAtLocation'), 'farm send must debit all warehouses sharing the SKU');
assert(farmDel.includes('creditMatchingSkuAtLocation'), 'farm send must credit the matching SKU at the destination warehouse');
assert(farmDel.includes('farm_to_factory'), 'farm warehouse option credits Factory location');
assert(farmDel.includes('enqueueFarmSendWarehouseLabels'), 'farm send must print warehouse labels');
assert(farmDel.includes('farm_to_floor2'), 'farm send to Floor 2 must print Floor 2 labels');
assert(farmDel.includes('toWarehouse || toFloor1 || toFloor2'), 'farm send prints labels for Factory, Floor 1, and Floor 2');
assert(farmDel.includes('findOrCreateKitweProductsAssemblyFromFarm'), 'farm send to Kitwe must match /kitwe-products SKU');
assert(farmDel.includes('kitwe-products'), 'farm send to Kitwe must credit /kitwe-products');
assert(farmDel.includes('farmDeliveryCreditPortal'), 'farm send records credit portal for Factory / Floor 2 / Kitwe');
assert(farmDel.includes('warehouse-floors?floor=factory'), 'farm send to Factory must credit /warehouse-floors?floor=factory');
assert(farmDel.includes('warehouse-floors?floor=1'), 'farm send to Floor 1 must credit /warehouse-floors?floor=1');
assert(farmDel.includes('warehouse-floors?floor=2'), 'farm send to Floor 2 must credit /warehouse-floors?floor=2');
assert(farmDel.includes('isFarmWarehouseDest'), 'farm warehouse dest aliases warehouse/factory');
assert(farmDel.includes('isFarmFloor1Dest'), 'farm Floor 1 dest credits Floor 1');
assert(farmDel.includes('isFarmFloor2Dest'), 'farm Floor 2 dest credits Floor 2');
assert(farmDel.includes('farm_delivery_routes'), 'farm products expose assigned delivery routes');
assert(farmDel.includes('catalog_number'), 'farm return catalog includes Cat. #');
assert(farmDel.includes('setFarmDeliveryRoutes'), 'farm products can save delivery routes');
assert(farmDel.includes('farmCatalogMetadata'), 'saving farm routes must keep farm_catalog on metadata');
assert(farmDel.includes('setFarmProductDimensions'), 'farm products can save L×W×H dimensions');
assert(farmDel.includes('setFarmProductName'), 'farm products can save product name');
assert(farmDel.includes('syncWarehouseSkuFamilyIdentityRows'), 'farm name/dims sync across shared SKU');
assert(farmDel.includes('createFarmCatalogProduct'), 'farm catalog create required');
assert(farmDel.includes('duplicateFarmCatalogProduct'), 'farm catalog duplicate copies details onto a new SKU');
assert(farmDel.includes('farmGroupLocations'), 'catalog farm list must include PEP/Lubambe/Factory/Exterior Room');
assert(farmDel.includes('FARM_GROUP_WAREHOUSE_DEFS.length'), 'farm list ensures all group warehouses including Exterior Room');
assert(farmDel.includes('grand_qty'), 'warehouses page must expose SKU grand total');
assert(farmDel.includes('qty_by_location'), 'warehouses page must expose qty per location');
assert(farmDel.includes('generateRandomWarehouseSku16'), 'farm create must auto-generate SKU when omitted');
assert(!farmDel.includes('bySku.set'), 'farm catalog list must not collapse different plywood/SKU rows into one card');
assert(farmDel.includes('allocateFarmDeliveryNumber'), 'Floor 2 → Farm sessions allocate WHFRMD numbers');
assert(farmDel.includes('WHFRMD'), 'Floor 2 → Farm draft reuse migrates to WHFRMD');

const hub = fs.readFileSync(path.join(root, 'src/hubs/WarehouseFloorsHubPage.js'), 'utf8');
assert(hub.includes('warehouse-farm-1'), 'Farm hub must open Floor 1-style product create');
assert(hub.includes('warehouseKey'), 'Farm create must pass selected warehouse chip to new product form');
assert(hub.includes('productOnly'), 'Farm create is Product only (no set/packet)');
const farmPage = fs.readFileSync(path.join(root, 'src/FarmWarehouse1Page.js'), 'utf8');
const skuFamily = fs.readFileSync(path.join(root, 'src/utils/warehouseSkuFamilyIdentity.js'), 'utf8');
assert(skuFamily.includes('isFarmCatalogAssembly(row)'), 'SKU family identity prefers farm details when SKU is on farm');
assert(skuFamily.includes('syncWarehouseSkuFamilyIdentityRows'), 'SKU family identity sync helper');
assert(skuFamily.includes('warehouseSkuFamilyFloor2ImageUrl'), 'warehouse UIs use Floor 2 image from SKU family');
assert(
  fs.readFileSync(path.join(root, 'src/services/warehouseCatalog.js'), 'utf8').includes('syncWarehouseSkuFamilyIdentityRows'),
  'portal inline edits propagate across SKU family',
);
assert(farmPage.includes('overlaySkuFamilyIdentity'), 'farm warehouse list overlays shared SKU details');
assert(farmPage.includes('resolveSkuFamilyFloor2ImageAssembly'), 'farm warehouse photos target Floor 2 assembly');
assert(farmPage.includes('postSetFarmProductName'), 'web farm page saves name via catalog-farm-update-name');
assert(farmPage.includes('void saveFarmProductName'), 'web farm page saves name on blur, not discard');
assert(farmPage.includes('patchFarmAssemblyLocal'), 'farm name/dims/category patch the list immediately');
assert(farmPage.includes('liveAssemblyPatchRef'), 'farm reloads must not replace live edits with stale catalog');
assert(farmPage.includes('/edit?portal=warehouse-farm-1'), 'Farm list must offer Edit after save');
assert(farmPage.includes('duplicateFarmCatalogAssembly'), 'farm list Duplicate copies product with a new SKU');
assert(farmPage.includes('Duplicate'), 'farm list offers Duplicate next to Edit');
assert(farmPage.includes('kitwe-catalog-product-row__category-link'), 'farm list must assign category');
assert(farmPage.includes('placeholder="Cat. #"'), 'farm list must allow Cat. # on every product');
assert(!farmDel.includes('Catalog numbers are only for Melamine'), 'farm Cat. # is not limited to 16mm boards');
const farmCreatePage = fs.readFileSync(path.join(root, 'src/WarehouseProductEditPage.js'), 'utf8');
assert(farmCreatePage.includes('suggestUnusedProductionBaseName'), 'warehouse/floor/farm product create suggests unused production names');
assert(farmCreatePage.includes('checkProductionProductName'), 'warehouse product save blocks duplicate names like carpentry create');
assert(farmCreatePage.includes('farmCatalog: isFarmPortal'), 'farm product save must scope name clash to farm catalog only');
assert(
  fs.readFileSync(path.join(root, 'server/lib/productionCatalogNameCheck.js'), 'utf8').includes('farmCatalog'),
  'production name clash must separate farm vs warehouse assemblies',
);
assert(farmCreatePage.includes('Suggest a name'), 'warehouse product form offers Suggest a name');
assert(farmCreatePage.includes('wh-farm-dim-l'), 'farm create form includes length cm');
assert(farmCreatePage.includes('wh-farm-catalog-number'), 'farm create form includes Cat. #');
assert(farmCreatePage.includes('wh-farm-wip-photo'), 'farm create form allows optional product photo');
assert(farmCreatePage.includes('wh-farm-qty'), 'farm product form includes stock qty');
assert(farmCreatePage.includes('WarehouseBoxedStockPanel'), 'create stock shows Box Qty / Unit / Box / Total Qty');
assert(
  farmCreatePage.includes('does not change stock on hand'),
  'qty per box must not rewrite stock on hand',
);
assert(farmCreatePage.includes('Save & print labels'), 'farm create can print labels using stock qty');
assert(farmCreatePage.includes('openLabelPrintForSavedProduct'), 'farm create opens label dialog after save');
assert(farmCreatePage.includes('uploadWarehouseFloor2WipImage'), 'farm create uploads WIP photo after save');
assert(farmCreatePage.includes('dim_length'), 'farm create form stores dim_length');
const farmSave = fs.readFileSync(path.join(root, 'src/services/warehouseCatalog.js'), 'utf8');
assert(farmSave.includes('shouldWriteFarmQty'), 'farm save persists stock on create and edit');
assert(farmSave.includes('parseFarmStockQtyFromPayload'), 'farm save parses typed stock qty');
assert(farmSave.includes('farm_stock_location_id'), 'farm save uses explicit stock location');
assert(farmCreatePage.includes('postSetFarmProductStock'), 'farm create re-applies stock after product save');
assert(farmCreatePage.includes('resolveFarmGroupWarehouseByKey'), 'farm create resolves warehouse chip at save time');
assert(farmSave.includes('row.dim_length = dimLength'), 'farm product save persists dimensions');
assert(farmPage.includes('handleDeleteFarmProduct'), 'Farm list must offer Delete');
assert(farmPage.includes('qty_by_location'), 'web farm page must load qty per warehouse location');
assert(farmPage.includes('farm-delivery-route-chip'), 'web farm page must set Kitwe/Factory/Floor 1/Floor 2 routes');
assert(farmPage.includes('unroutedFilter'), 'clicking Routes header filters products with no routes selected');
assert(farmPage.includes('Select all in filter'), 'routes/search/category filter can select all visible products');
assert(
  farmPage.includes('if (!noRoutes) return false;') && farmPage.includes('unroutedFilter'),
  'unrouted filter lists products even when not stocked at the open warehouse',
);
const farmRoutesSrc = fs.readFileSync(path.join(root, 'src/utils/farmDeliveryRoutes.js'), 'utf8');
assert(farmRoutesSrc.includes("'floor1'"), 'farm routes include Floor 1');
assert(farmRoutesSrc.includes('farmProductHasFloor1Route'), 'farm Floor 1 route helper for warehouse list');
assert(
  fs.readFileSync(path.join(root, 'src/WarehouseProductsPage.js'), 'utf8').includes('farmProductHasFloor1Route'),
  'web Floor 1 lists farm products that have a Floor 1 route',
);
assert(farmPage.includes('listFarmGroupWarehouseLocations'), 'web farm page must load farm group warehouses');
assert(farmPage.includes('warehouseKey'), 'web farm page must open one warehouse at a time');
assert(farmPage.includes('farmInventoryBoxCount'), 'farm stock editor uses box qty like Floor 1');
const farmBox = await import('../src/utils/farmBoxStock.js');
assert(farmBox.farmInventoryFinishedUnits(48, 36) === 1728, 'legacy 48 boxes → 1728 pieces');
assert(farmBox.farmInventoryFinishedUnits(1728, 36) === 1728, 'Floor 1-style units stay units');
assert(farmBox.farmInventoryBoxCount(48, 36) === 48);
assert(farmBox.farmInventoryBoxCount(1728, 36) === 48);
assert(farmBox.farmSkuUnitsPerCartonOverride('6973081440031', 'Solar Panels') === 36);
assert(farmBox.resolveFarmUnitsPerCarton({ family_sku: '6973081440031', name: 'Solar Panels' }) === 36);
assert(farmBox.farmDeliveryBoxesAndPieces({ family_sku: '6973081440031', name: 'Solar Panels' }, 2).pieces === 72);
assert(
  farmBox.farmDimensionVolumeQty({ family_sku: '6973081440031', name: 'Solar Panels' }, 48) === 48,
  'farm boxed volume uses box count (48), not 1728 pieces',
);
assert(
  farmBox.farmDimensionVolumeQty({ family_sku: '6973081440031', name: 'Solar Panels' }, 1728) === 48,
  'farm boxed volume converts piece stock to boxes',
);
assert(
  farmBox.farmDimensionVolumeQty({ units_per_carton: 1, name: 'Board' }, 10) === 10,
  'farm products without pcs/box keep piece qty for volume',
);
assert(farmPage.includes('farmDimensionVolumeQty'), 'farm list volume uses box qty when boxed');
const catalogFarmUi = fs.readFileSync(path.join(root, 'mobile-apps/warehouse-catalog/screens/FarmWarehouseScreen.js'), 'utf8');
assert(catalogFarmUi.includes('formatAssemblyVolumeLine'), 'catalog farm cards show m³');
const catalogFloor1Ui = fs.readFileSync(path.join(root, 'mobile-apps/warehouse-catalog/screens/WarehouseProductsScreen.js'), 'utf8');
const floorListFilter = fs.readFileSync(path.join(root, 'src/utils/warehouseFloorListFilter.js'), 'utf8');
assert(floorListFilter.includes('isWarehouseFloorProductListed'), 'floor 1/2 list filter helper');
assert(floorListFilter.includes('listOnFloor1WhenZero'), 'Floor 1 keeps farm-routed products at qty 0');
assert(catalogFloor1Ui.includes('isWarehouseFloorProductListed'), 'catalog floors hide zero-qty on the other floor');
assert(catalogFloor1Ui.includes("label: 'Floor 1'"), 'catalog floors chips include Floor 1');
assert(catalogFloor1Ui.includes("label: 'Floor 2'"), 'catalog floors chips include Floor 2');
assert(
  catalogFloor1Ui.includes('productGridCatalogCardStyle') && catalogFarmUi.includes('productGridCatalogCardStyle'),
  'catalog Floor 1 and Farm product grids share productGridCatalogCardStyle',
);
assert(
  fs.readFileSync(path.join(root, 'mobile-apps/warehouse-catalog/shared/productGridCardLayout.js'), 'utf8')
    .includes('PRODUCT_GRID_CARD_HEIGHT = 348'),
  'catalog product grids lock a shared card height',
);
assert(
  catalogFloor1Ui.includes('PRODUCT_GRID_QTY_FOOTER_MIN_HEIGHT')
  && catalogFarmUi.includes('PRODUCT_GRID_QTY_FOOTER_MIN_HEIGHT'),
  'catalog floor and farm qty footers reserve Box Qty / Unit / Box / Total Qty height',
);
assert(fs.readFileSync(path.join(root, 'src/WarehouseProductsPage.js'), 'utf8').includes('isWarehouseFloorProductListed'), 'web Floor 1 uses floor list filter');
assert(fs.readFileSync(path.join(root, 'src/WarehouseFloor2Page.js'), 'utf8').includes('group.totalQty'), 'web Floor 2 hides zero qty');
assert(catalogFarmUi.includes('warehouseDimensionVolumeQty'), 'catalog farm volume uses box qty');
assert(catalogFarmUi.includes('formatWarehouseLocationBoxQty'), 'catalog farm cards show Box Qty / Unit / Box / Total Qty');
assert(catalogFarmUi.includes('cardVol'), 'catalog farm cards reserve volume line height');
const catalogFloor2Ui = fs.readFileSync(path.join(root, 'mobile-apps/warehouse-catalog/screens/WarehouseFloor2Screen.js'), 'utf8');
assert(catalogFloor2Ui.includes('formatAssemblyVolumeLine'), 'catalog Floor 2 rows show m³');
assert(catalogFloor1Ui.includes('formatAssemblyVolumeLine'), 'catalog Floor 1 cards show m³');
assert(catalogFloor1Ui.includes('cardVol'), 'catalog Floor 1 cards reserve volume line height');
const catalogSpecs = await import('../mobile-apps/warehouse-catalog/shared/warehouseAssemblySpecs.js');
const solar = { family_sku: '6973081440031', name: 'Solar Panels', dim_length: 230, dim_width: 110, dim_height: 113 };
assert(catalogSpecs.warehouseDimensionVolumeQty(solar, 48) === 48);
assert(Math.abs(catalogSpecs.assemblyVolumeM3(solar, 48) - 137.2272) < 0.001);
assert(farmBox.farmDeliveryBoxesAndPieces({ units_per_carton: 36 }, 2).pieces === 72);
assert(farmBox.farmDeliveryBoxesAndPieces({ units_per_carton: 2 }, 2).pieces === 4);
assert(farmBox.farmDeliveryBoxesAndPieces({ units_per_carton: 3 }, 2).pieces === 6);
assert(farmBox.farmDeliveryBoxesAndPieces({ units_per_carton: 3 }, 6).pieces === 18);
assert(farmBox.farmSourceDebitDestinationCredit({ units_per_carton: 2 }, 2, [], 10).creditUnits === 4);
assert(farmBox.farmSourceDebitDestinationCredit({ units_per_carton: 2 }, 2, [], 10).debitQty === 4);
assert(farmBox.farmSourceDebitDestinationCredit({ units_per_carton: 2 }, 2, [], 10).boxes === 2);
assert(farmDel.includes('kitwe_products_credit'), 'farm→Kitwe waits for Hassan accept');
assert(farmDel.includes('units_per_carton: split.unitsPerCarton'), 'farm send stores pieces/box for accept');
assert(farmDel.includes('farmSourceDebitDestinationCredit'), 'farm send debits source boxes and credits dest Box Qty × Unit / Box');
assert((farmDel.match(/farmSourceDebitDestinationCredit/g) || []).length >= 2, 'Floor 2→Farm and Farm→warehouse both use boxed debit/credit');
assert(!farmDel.includes('toKitwe ? split.pieces'), 'farm send must not convert box×units only for Kitwe');
assert(farmBox.farmSourceDebitDestinationCredit({ units_per_carton: 3 }, 2, [], 6).creditUnits === 6);
assert(farmBox.farmSourceDebitDestinationCredit({ units_per_carton: 3 }, 2, [], 6).debitQty === 6);
assert(farmBox.farmSourceDebitDestinationCredit({ units_per_carton: 3 }, 2, [], 2).debitQty === 2);
assert(farmBox.farmSourceDebitDestinationCredit({ units_per_carton: 3 }, 2, [], 2).creditUnits === 6);
const farmSendUi = fs.readFileSync(path.join(root, 'mobile-apps/warehouse-delivery/deliveryKit/screens/WarehouseFromFarmHomeScreen.js'), 'utf8');
assert(farmSendUi.includes('formatWarehouseBoxAndUnitStock'), 'farm delivery shows boxes · pieces');
assert(
  farmSendUi.includes('formatWarehouseBoxAndUnitStock(remainUnits, per)'),
  'farm delivery product grid shows box qty and product qty like catalog floors',
);

const {
  overlaySkuFamilyIdentity,
  pickSkuFamilyIdentitySource,
} = await import('../src/utils/warehouseSkuFamilyIdentity.js');
const {
  assembliesWithMatchingSku,
  buildFarmWarehouseCandidates,
  copyFloor2IdentityForFarmProduct,
  farmImageUrl,
  findAssemblyBySkuInScope,
  readWarehouseFloor2FarmMirror,
  resolveWarehouseFloor1PortalImageUrl,
  resolveWarehouseFloor2PortalImageUrl,
  isFarmCatalogAssembly,
  isFarmProductListedAtWarehouse,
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
const { farmProductHasFloor1Route } = await import('../src/utils/farmDeliveryRoutes.js');
const { isWarehouseFloorProductListed } = await import('../src/utils/warehouseFloorListFilter.js');
const farmFloor1 = {
  ...farmOnly,
  metadata: { farm_catalog: true, farm_delivery_routes: ['floor1', 'kitwe'] },
};
assert(farmProductHasFloor1Route(farmFloor1), 'explicit Floor 1 route');
assert(!farmProductHasFloor1Route(farmOnly), 'legacy empty routes do not dump all farm products onto Floor 1');
assert(
  isWarehouseFloorProductListed(0, 0, 'floor1', { listOnFloor1WhenZero: true }),
  'farm Floor 1 route products stay listed at qty 0',
);
assert(!isWarehouseFloorProductListed(0, 4, 'floor1'), 'other products still hide on Floor 1 at qty 0');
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
const floor1Photo = {
  id: 'w-photo',
  family_sku: 'SKU-P',
  image_url: 'https://example.com/floor1.jpg',
  metadata: {},
};
const floor2Wip = {
  ...floor1Photo,
  metadata: { floor2_wip_image_url: 'https://example.com/wip.jpg' },
};
assert(!copyFloor2IdentityForFarmProduct(floor1Photo).image_url, 'farm create must not copy Floor 1 catalog photo');
assert(
  copyFloor2IdentityForFarmProduct(floor2Wip).image_url === 'https://example.com/wip.jpg',
  'farm create copies Floor 2 WIP when present',
);
assert(!farmImageUrl(floor1Photo, []), 'farm list must not show Floor 1 photo without WIP');
assert(farmImageUrl(floor2Wip, []) === 'https://example.com/wip.jpg', 'farm list shows Floor 2 WIP');
const mirroredWarehouse = {
  ...floor1Photo,
  id: 'w-mirror',
  metadata: { warehouse_floor2_farm_mirror: true },
};
assert(
  !resolveWarehouseFloor2PortalImageUrl(mirroredWarehouse, []),
  'mirrored Floor 2 must not use Floor 1 catalog photo',
);
const farmPeerP = {
  id: 'f-p',
  name: 'Farm Scarla',
  family_sku: 'SKU-P',
  metadata: { farm_catalog: true },
};
assert(
  resolveWarehouseFloor2PortalImageUrl(mirroredWarehouse, [floor2Wip, farmPeerP]) === 'https://example.com/wip.jpg',
  'mirrored Floor 2 uses same WIP as farm SKU family',
);
const farmPeerWithPhoto = {
  ...farmPeerP,
  id: 'f-photo',
  image_url: 'https://example.com/farm.jpg',
  dim_length: 141,
  dim_width: 85,
  dim_height: 80,
  name: 'Farm Rosalina',
};
assert(
  pickSkuFamilyIdentitySource([floor1Photo, farmPeerWithPhoto])?.id === 'f-photo',
  'shared SKU identity prefers farm details',
);
assert(
  overlaySkuFamilyIdentity(floor1Photo, [floor1Photo, farmPeerWithPhoto]).dim_length === 141,
  'warehouse/Kitwe SKU overlays farm dimensions',
);
assert(
  resolveWarehouseFloor2PortalImageUrl(floor1Photo, [floor1Photo, farmPeerWithPhoto]) === 'https://example.com/farm.jpg',
  'Floor 2 uses farm photo, not Floor 1 catalog image',
);
assert(
  resolveWarehouseFloor1PortalImageUrl(floor1Photo, [floor1Photo, farmPeerWithPhoto]) === 'https://example.com/floor1.jpg',
  'Kitwe / Floor 1 keeps Floor 1 catalog image when farm shares the SKU',
);
assert(readWarehouseFloor2FarmMirror(mirroredWarehouse), 'mirror flag readable');
assert(assembliesWithMatchingSku([floor2, farmOnly], 'SKU-1').length === 2, 'same SKU must match farm and Floor 2 products');
const sharedSkuStock = {
  assembly_id: 'f1',
  qty_by_location: { loc1: 4, loc2: 2, loc3: 0 },
  grand_qty: 6,
};
assert(isFarmProductListedAtWarehouse(sharedSkuStock, 'loc1'), 'show product where location has qty');
assert(isFarmProductListedAtWarehouse(sharedSkuStock, 'loc2'), 'show product on second location with qty');
assert(!isFarmProductListedAtWarehouse(sharedSkuStock, 'loc3'), 'hide product where location qty is 0 if other warehouses have stock');
assert(isFarmProductListedAtWarehouse(sharedSkuStock, ''), 'all-locations view still lists the product');
assert(
  !isFarmProductListedAtWarehouse({ qty_by_location: { loc1: 0, loc3: 0 }, grand_qty: 0 }, 'loc3'),
  'zero-qty product is hidden until Qty 0 filter',
);
assert(
  isFarmProductListedAtWarehouse(sharedSkuStock, 'loc3', '', { qtyZero: true }),
  'Qty 0 filter lists products with no stock at that warehouse',
);
assert(farmPage.includes('isFarmProductListedAtWarehouse'), 'web farm warehouse lists only on-hand at that location');
assert(catalogFarmUi.includes('locationFilterId'), 'catalog farm chips filter by warehouse');
assert(catalogFarmUi.includes('qtyZeroFilter'), 'catalog warehouses can list qty 0 products');
assert(catalogFarmUi.includes('farmGroupScopeQty'), 'catalog warehouses hide empty locations unless Qty 0 is on');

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

const { sumFloor1OccupancyExtrasM3 } = await import('../src/utils/warehouseFloor1OccupancyVolume.js');
const incompleteAsm = {
  id: 'inc1',
  name: 'Incomplete Sofa',
  inventory_mode: 'packets',
  packet_count: 3,
  dim_length: 100,
  dim_width: 50,
  dim_height: 40,
};
const pkt = {
  id: 'p1',
  assembly_id: 'inc1',
  qty_per_unit: 1,
  dim_length: 100,
  dim_width: 50,
  dim_height: 40,
};
const extraVol = sumFloor1OccupancyExtrasM3({
  assemblies: [incompleteAsm],
  packets: [pkt],
  assemblyPackets: [{ assembly_id: 'inc1', packet_id: 'p1', qty_per_unit: 1 }],
  assemblyWarehouseQty: { inc1: 0 },
  floor1ListedQtyById: { inc1: 0 },
  packetWarehouseQty: { p1: 2 },
  hassanLines: [{
    product_name: 'Hassan Chair',
    quantity: 1,
    dim_l_cm: 80,
    dim_w_cm: 40,
    dim_h_cm: 30,
  }],
});
assert(extraVol.stockM3 > 0, 'Floor 1 occupancy must include unused packets with packet dims');
assert(extraVol.linesWithVolume >= 2, 'Hassan inbound must use order-line dimensions for volume');

const farmReturnView = fs.readFileSync(path.join(root, 'src/utils/farmWarehouseCatalogView.js'), 'utf8');
assert(
  farmReturnView.includes('!isWarehouseSetAssembly(asm || row)'),
  'Farm → delivery catalog lists components only (no sets)',
);
assert(
  fs.readFileSync(path.join(root, 'server/lib/farmWarehouseDelivery.js'), 'utf8')
    .includes('cannot be sent from Farm — send the individual products'),
  'Farm delivery submit must reject set rows',
);
const { buildFarmWarehouseSetStockMaps, shouldShowFarmWarehouseSetAwareRow } = await import(
  '../src/utils/farmWarehouseSetDisplay.js'
);
const setAsm = { id: 'set1', item_kind: 'set', name: 'Layla Set' };
const three = { id: 'c3', item_kind: 'product', name: '3 Seater' };
const two = { id: 'c2', item_kind: 'product', name: '2 Seater' };
const loc = 'farm-loc';
const setItems = [
  { set_assembly_id: 'set1', component_assembly_id: 'c3', quantity: 1, location_id: loc },
  { set_assembly_id: 'set1', component_assembly_id: 'c2', quantity: 1, location_id: loc },
];
const qtyFull = { c3: 1, c2: 1 };
const before = buildFarmWarehouseSetStockMaps({
  assemblies: [setAsm, three, two],
  setItems,
  recipeLocationId: loc,
  qtyAt: (id, lid) => (lid === loc ? (qtyFull[id] || 0) : 0),
  locationIds: [loc],
});
assert(before.setQtyByLocation[loc].set1 === 1, 'complete farm set is 1');
assert(before.leftoverByLocation[loc].c3 === 0, 'complete set has no leftover 3-seater');
const qtyAfterShip = { c3: 0, c2: 1 };
const after = buildFarmWarehouseSetStockMaps({
  assemblies: [setAsm, three, two],
  setItems,
  recipeLocationId: loc,
  qtyAt: (id, lid) => (lid === loc ? (qtyAfterShip[id] || 0) : 0),
  locationIds: [loc],
});
assert(after.setQtyByLocation[loc].set1 === 0, 'shipping a set component breaks the set');
assert(after.leftoverByLocation[loc].c2 === 1, 'remaining 2-seater is leftover after break');
assert(
  !shouldShowFarmWarehouseSetAwareRow(setAsm, { setQty: 0, leftoverQty: 0 }),
  'catalog hides the broken set',
);
assert(
  shouldShowFarmWarehouseSetAwareRow(two, { setComponentIds: after.setComponentIds, leftoverQty: 1 }),
  'catalog shows leftover components after the set breaks',
);

console.log('verifyFarmWarehouse: ok');
