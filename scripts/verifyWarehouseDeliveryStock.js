/**
 * Delivery accept must move BOM packets and refresh derived warehouse + Kitwe POS product qty.
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const root = path.resolve(__dirname, '..');

const accept = fs.readFileSync(path.join(root, 'server/lib/warehouseDeliveryAccept.js'), 'utf8');
const kitweSync = fs.readFileSync(path.join(root, 'server/lib/kitweDeliveryCatalogSync.js'), 'utf8');
const acceptStock = fs.readFileSync(path.join(root, 'server/lib/warehouseDeliveryAcceptStock.js'), 'utf8');
const stock = fs.readFileSync(path.join(root, 'server/lib/warehouseDeliveryStock.js'), 'utf8');

assert(accept.includes('movePacketsForDeliveryReceive'), 'accept must move packets via acceptStock helper');
assert(accept.includes('syncWarehouseStockAfterDeliveryReceive'), 'accept must recompute warehouse product qty after packets move');
assert(accept.includes('syncKitweCatalogForDeliveryAssemblies'), 'accept must sync Kitwe catalog after full assembly receive');
assert(acceptStock.includes('adjustPacketStock'), 'acceptStock must adjust warehouse_packet_inventory');
assert(acceptStock.includes('recomputeWarehouseStockForPacketTouch'), 'acceptStock must touch linked assemblies per packet');
assert(acceptStock.includes('recomputeWarehouseLocationStockServer'), 'acceptStock must full recompute both locations');
assert(kitweSync.includes('addProductInventoryAtKitwe'), 'Kitwe sync must credit POS inventory at Kitwe');
assert(kitweSync.includes('deliveryFinishedUnitsFromEntryMetadata'), 'Hassan accept injects finished pieces (boxes × units/box) into Kitwe');
assert(acceptStock.includes('deliveryFinishedUnitsFromEntryMetadata'), 'warehouse accept credits finished units for every boxed destination');
assert(
  fs.readFileSync(path.join(root, 'server/handlers/warehouse-mobile.js'), 'utf8').includes('deliveryTruckBoxesToFinishedUnits'),
  'Floor 1 delivery submit converts truck boxes to finished pieces',
);
assert(accept.includes('readKitweAssemblyInventoryQtyMap'), 'accept must snapshot Kitwe assembly qty before/after BOM recompute');
assert(accept.includes('kitweQtyBeforeStockAccept'), 'accept must snapshot Kitwe qty before stock move for catalog sync');
assert(kitweSync.includes('catalogDelta - stockGain'), 'Kitwe sync must not double-count BOM recompute with catalog delta');
assert(kitweSync.includes('ensureAssemblyListedAtKitwe'), 'Kitwe sync must list assembly at Kitwe location');
assert(kitweSync.includes('findOrCreateKitweProduct'), 'Kitwe sync must match SKU or create product');
assert(
  fs.readFileSync(path.join(root, 'server/lib/warehouseProductionLabelLayout.js'), 'utf8').includes("color: 'Color:'"),
  'production label layout must include Color row',
);
assert(
  fs.readFileSync(path.join(root, 'server/lib/zebraProductionLabelZpl.js'), 'utf8').includes('FIELD_LABELS.color'),
  'ZPL must print Color before Date',
);
assert(kitweSync.includes('repairKitweCatalogForSession'), 'repair helper must exist for backfill');
assert(kitweSync.includes('assemblyUnitsReadyForKitweCatalog'), 'accept must detect fully received assemblies for Kitwe catalog');
assert(kitweSync.includes('assemblyUnitsFullyReceived'), 'POS mirror only when full BOM received for assembly');
assert(acceptStock.includes('deliveryEntrySentToCustomer'), 'accept stock must skip Kitwe add for Hassan send-to-customer lines');
assert(acceptStock.includes('restoreSourceStockForDeliveryLines'), 'return-to-factory must credit original deduct location');
assert(accept.includes('returnWarehouseDeliveryCheckedLinesToSource'), 'accept lib must expose Hassan return-to-factory');
assert(accept.includes('deliveryEntryReturnedToSource'), 'Kitwe catalog finalize must skip factory-returned lines');
assert(
  fs.readFileSync(path.join(root, 'server/handlers/warehouse-mobile.js'), 'utf8')
    .includes('delivery-receiver-return'),
  'Hassan receiver API must expose return-to-factory op',
);
assert(
  fs.readFileSync(path.join(root, 'server/handlers/warehouse-mobile.js'), 'utf8')
    .includes('orders-delivery-return'),
  'Orders app API must expose delivery return-to-factory op',
);
assert(kitweSync.includes('deliveryEntrySentToCustomer'), 'Kitwe catalog must exclude send-to-customer units');
assert(kitweSync.includes('deliveryEntrySkipKitweRetailCatalog'), 'Kitwe catalog must exclude named customer orders');
assert(
  fs.readFileSync(path.join(root, 'server/lib/warehouseDeliveryAdminQueue.js'), 'utf8')
    .includes('deliveryEntrySentToCustomer'),
  'admin-queue accept must skip Kitwe add for send-to-customer lines',
);
assert(
  fs.readFileSync(path.join(root, 'server/handlers/warehouse-mobile.js'), 'utf8')
    .includes('delivery-receiver-send-to-customer'),
  'Hassan receiver API must expose send-to-customer op',
);
assert(accept.includes('kitwe_from_factory_delivery'), 'accept must mark assemblies for Kitwe products portal list');
assert(stock.includes('Not enough packet stock'), 'packet deduct must fail when factory stock insufficient');

const portal = fs.readFileSync(path.join(root, 'src/utils/kitweProductPortal.js'), 'utf8');
assert(portal.includes('kitwe_portal_listed'), 'portal create must mark assemblies for Kitwe catalog list');
assert(
  /upsertInventoryQuantity\(\s*\{[\s\S]*?\}\s*,\s*db\s*\)/.test(portal),
  'Kitwe portal stock must pass data client to upsertInventoryQuantity',
);
assert(portal.includes('removeFromKitweProductsCatalog'), 'Kitwe portal must support catalog row removal');

const kitweUi = fs.readFileSync(path.join(root, 'src/KitweProductsPage.js'), 'utf8');
assert(kitweUi.includes('removeFromKitweProductsCatalog'), 'Kitwe products page must wire delete');
assert(kitweUi.includes('kitwe-btn-danger'), 'Kitwe products delete must use danger styling');

const kitwePage = fs.readFileSync(path.join(root, 'src/KitweProductsPage.js'), 'utf8');
assert(
  kitwePage.includes('filterKitweCatalogProducts'),
  'Kitwe products page must list deliveries and portal-created products',
);

const productsList = fs.readFileSync(path.join(root, 'src/ProductsListPage.js'), 'utf8');
assert(
  productsList.includes('filterProductsListCatalogProducts'),
  'Products list must hide Kitwe portal catalog products',
);
assert(
  fs.readFileSync(path.join(root, 'src/utils/productsListKitweExclusion.js'), 'utf8')
    .includes('isKitweProductsPortalAssembly'),
  'Kitwe exclusion must match /kitwe-products assembly visibility',
);

console.log('verifyWarehouseDeliveryStock: ok');
