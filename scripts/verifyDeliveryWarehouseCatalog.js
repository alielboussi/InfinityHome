/**
 * Send Delivery catalog filter — Warehouse Floor 1 (/warehouse-products) only for truck.
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const root = path.resolve(__dirname, '..');

function firstExistingPath(relativePaths) {
  for (const rel of relativePaths) {
    const full = path.join(root, rel);
    if (fs.existsSync(full)) return full;
  }
  return null;
}

const filterPath = firstExistingPath([
  'mobile-apps/warehouse-delivery/deliveryKit/lib/deliveryWarehouseCatalog.js',
  'mobile-apps/warehouse-upholstery/lib/deliveryWarehouseCatalog.js',
  'mobile-apps/warehouse-production/lib/deliveryWarehouseCatalog.js',
]);
const kitwePath = firstExistingPath([
  'mobile-apps/warehouse-delivery/deliveryKit/screens/KitweSendHomeScreen.js',
  'mobile-apps/warehouse-delivery/deliveryKit/screens/KitweSendHomeScreen.js',
]);
const flowDocPath = path.join(root, 'docs/factory-warehouse-flow.md');
const mobileCatalogPath = path.join(root, 'server/lib/warehouseCatalogMobile.js');
const printPath = firstExistingPath([
  'mobile-apps/warehouse-delivery/deliveryKit/lib/printDeliveryNoteHtml.js',
  'mobile-apps/warehouse-upholstery/lib/printDeliveryNoteHtml.js',
]);
const printModalPath = firstExistingPath([
  'mobile-apps/warehouse-delivery/deliveryKit/components/DeliveryPrintModal.js',
  'mobile-apps/warehouse-delivery/delivery-overlays/components/DeliveryPrintModal.js',
]);

assert(filterPath, 'deliveryWarehouseCatalog.js missing (delivery, upholstery, or production app lib)');
assert(kitwePath, 'KitweSendHomeScreen.js missing under warehouse-delivery');
assert(fs.existsSync(mobileCatalogPath), 'warehouseCatalogMobile.js required');
assert(printPath, 'printDeliveryNoteHtml.js missing');
assert(printModalPath, 'DeliveryPrintModal.js missing');

const filterSrc = fs.readFileSync(filterPath, 'utf8');
const kitweSrc = fs.readFileSync(kitwePath, 'utf8');
const mobileCatalogSrc = fs.readFileSync(mobileCatalogPath, 'utf8');
const printSrc = fs.readFileSync(printPath, 'utf8');
const printModalSrc = fs.readFileSync(printModalPath, 'utf8');

assert(filterSrc.includes('filterAssembliesForDeliveryWarehouse'), 'filter export missing');
assert(filterSrc.includes('isCompleteCatalogProduct'), 'must use complete catalog rule');
assert(filterSrc.includes('if (isSetAssembly(assembly)) return floor1Qty > 0'), 'Floor 1 delivery search must list on-hand sets with SKU/color');
assert(
  kitweSrc.includes('family_sku') && kitweSrc.includes('_colorNames'),
  'Floor 1 send search cards must show SKU and color',
);
assert(filterSrc.includes('assemblyWarehouseLeftoverQty'), 'delivery must hide leftover-0 products');
assert(filterSrc.includes('if (productQty <= 0) return false'), 'delivery products require leftover qty > 0');
assert(filterSrc.includes('floor1OnHandQty'), 'delivery sets still use Floor 1 on-hand qty');
assert(
  kitweSrc.includes('!draftAssemblyId && !draftSetId && !isFarmFlow && filtered.length > 0'),
  'Floor 1 send still renders the idle/search result list',
);
assert(
  kitweSrc.includes('if (!q) return [];'),
  'Floor 1 send hides products and sets until search or scan',
);
const floor1ScanTargetsPath = path.join(
  root,
  'mobile-apps/warehouse-delivery/deliveryKit/lib/deliveryFloor1ScanTargets.js',
);
assert(fs.existsSync(floor1ScanTargetsPath), 'deliveryFloor1ScanTargets.js missing');
const floor1ScanTargetsSrc = fs.readFileSync(floor1ScanTargetsPath, 'utf8');
assert(
  floor1ScanTargetsSrc.includes('warehouseSkuScanMatchesStored'),
  'Floor 1 Code 128 scan must match family SKU without a visible list',
);
assert(
  floor1ScanTargetsSrc.includes('parentSetAssembliesForComponent'),
  'component Code 128 must resolve parent sets',
);
assert(
  floor1ScanTargetsSrc.includes('finishedTargetsFromPacketScan'),
  'packet scan must expand to finished products and sets',
);
assert(
  kitweSrc.includes('finishedTargetsFromMatchedAssemblies'),
  'Floor 1 send must map component SKU scans to finished sets/products',
);
assert(
  kitweSrc.includes('finishedTargetsFromPacketScan'),
  'Floor 1 send must pick a finished product when a packet is shared',
);
const deliveryScanResolverPath = path.join(
  root,
  'mobile-apps/warehouse-delivery/deliveryKit/shared/warehouseScanResolver.js',
);
assert(fs.existsSync(deliveryScanResolverPath), 'deliveryKit warehouseScanResolver missing');
assert(
  fs.readFileSync(deliveryScanResolverPath, 'utf8').includes('export function warehouseSkuScanMatchesStored'),
  'Floor 1 Code 128 must export warehouseSkuScanMatchesStored (scan crash if missing)',
);
assert(
  kitweSrc.includes('floor1CatalogImageUri'),
  'Floor 1 send cards must show catalog photo when present',
);
assert(
  kitweSrc.includes('included_in_delivery'),
  'partial set delivery still leaves unchecked components on Floor 1',
);
assert(
  kitweSrc.includes('_displayName'),
  'Floor 1 send must show product color in the name',
);
const searchPath = firstExistingPath([
  'mobile-apps/warehouse-delivery/deliveryKit/lib/deliveryCatalogSearch.js',
  'mobile-apps/warehouse-upholstery/lib/deliveryCatalogSearch.js',
]);
assert(searchPath, 'deliveryCatalogSearch.js missing');
const searchSrc = fs.readFileSync(searchPath, 'utf8');
assert(searchSrc.includes('_colorNames'), 'delivery search must include product colors');
assert(searchSrc.includes('warehouseSkuScanMatchesStored'), 'delivery search must match Code 128 family SKUs');
assert(filterSrc.includes('assemblyInventory'), 'delivery must fall back to assembly inventory on-hand');

const floor1ScreenPath = path.join(root, 'mobile-apps/warehouse-upholstery/screens/Floor1ProductsScreen.js');
assert(fs.existsSync(floor1ScreenPath), 'upholstery Floor1ProductsScreen required');
const floor1Src = fs.readFileSync(floor1ScreenPath, 'utf8');
assert(
  floor1Src.includes('if (isSetAssembly(a)) return floorQty(assemblyWarehouseQty, id) > 0'),
  'upholstery Floor 1 must list sets with Floor 1 qty > 0',
);
assert(
  floor1Src.includes('assemblyWarehouseLeftoverQty'),
  'upholstery Floor 1 must list leftover products individually when leftover qty > 0',
);
assert(
  floor1Src.includes('return productQty > 0'),
  'upholstery Floor 1 products require leftover qty > 0',
);
assert(filterSrc.includes('assemblyUsesPacketBom'), 'must allow warehouse packet BOM products');
assert(filterSrc.includes('factory-warehouse-flow'), 'must reference flow doc');
assert(filterSrc.includes('FACTORY_LOCATION_ID'), 'delivery filter must pin Floor 1 factory location');
assert(filterSrc.includes('isDeliveryCatalogBoundToFloor2'), 'delivery filter must reject Floor 2-bound catalogs');
const warehouseMobilePath = path.join(root, 'server/handlers/warehouse-mobile.js');
assert(fs.existsSync(warehouseMobilePath), 'warehouse-mobile.js required');
const warehouseMobileSrc = fs.readFileSync(warehouseMobilePath, 'utf8');
assert(
  warehouseMobileSrc.includes('repair_floor2_deliveries'),
  'catalog-list must expose repair admin-queue lines for mobile delivery',
);
assert(
  warehouseMobileSrc.includes('order_floor2_deliveries'),
  'catalog-list must expose production order delivery lines for mobile',
);
assert(
  warehouseMobileSrc.includes('listRepairFloor2DeliveriesForCatalog'),
  'repair delivery list helper required on catalog-list',
);

assert(kitweSrc.includes('filterAssembliesForDeliveryWarehouse'), 'Kitwe send must filter catalog');
assert(kitweSrc.includes('deliveryScanNotInWarehouse'), 'scan must reject off-catalog products');

assert(
  mobileCatalogSrc.includes('WAREHOUSE_FACTORY_LOCATION_ID'),
  'catalog-list must know Floor 1 factory location id',
);
assert(
  mobileCatalogSrc.includes('resolveWarehouseFloor2Location'),
  'catalog-list must identify Floor 2 so it is not used as delivery stock',
);
assert(
  /warehouseLocationId = String\(WAREHOUSE_FACTORY_LOCATION_ID\)/.test(mobileCatalogSrc),
  'catalog-list stock maps must pin Floor 1 factory location (not fuzzy warehouse name)',
);
assert(
  mobileCatalogSrc.includes('floor2LocationId'),
  'catalog-list must expose floor2LocationId for delivery Floor 2 rejection',
);
const stockSrc = fs.readFileSync(path.join(root, 'src/utils/warehouseCatalogStock.js'), 'utf8');
assert(
  !stockSrc.includes('assemblyWarehouseQty[id] = 0'),
  'catalog-list must not zero Floor 1 on-hand for incomplete carton BOMs',
);

assert(printSrc.includes('DELIVERY_PRINT_TIMEOUT_MS = 90_000'), 'print must wait for Epson Email Print');
assert(printSrc.includes('delivery-note-cloud-print'), 'print must send PDF via Epson Email Print');
assert(!printSrc.includes('Print.printAsync'), 'print must not open the Android printer picker');
assert(!printSrc.includes('readAsStringAsync'), 'print must not use deprecated readAsStringAsync');
assert(printSrc.includes('isPrintConnectivityFailure'), 'print must classify connectivity timeouts');
assert(printModalSrc.includes('deliveryPrintTimeoutError'), 'print modal must prompt retry after timeout');
assert(printModalSrc.includes('isPrintConnectivityFailure'), 'print modal must treat connectivity failures as retryable');
assert(printModalSrc.includes('deliveryPrintEpsonSend'), 'print modal must send to Epson without a printer picker');
const cloudPrintSrc = fs.readFileSync(path.join(root, 'server/lib/deliveryNoteCloudPrint.js'), 'utf8');
assert(cloudPrintSrc.includes('EPSON_EMAIL_PRINT_TO'), 'cloud print must use Epson Email Print address');
assert(!cloudPrintSrc.includes("text: '.'"), 'cloud print must not send an email body (Epson prints it as a cover sheet)');
assert(warehouseMobileSrc.includes('delivery-note-cloud-print'), 'warehouse-mobile must expose delivery-note-cloud-print');

assert(fs.existsSync(flowDocPath), 'factory-warehouse-flow doc required');

console.log('verifyDeliveryWarehouseCatalog: ok');
