/**
 * Showroom orders — Kitwe accept mirrors /kitwe-products; factory list excludes them.
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

function assert(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exitCode = 1;
    throw new Error(msg);
  }
}

assert(fs.existsSync(path.join(root, 'server/lib/showroomQuoteOrder.js')), 'showroomQuoteOrder.js required');
assert(read('server/handlers/quote-production.js').includes('create-showroom-order'), 'quote-production must expose create-showroom-order');
assert(read('src/utils/quoteCustomerOrder.js').includes('showroom_order'), 'Kitwe skip must allow showroom orders');
assert(read('src/QuotesBoard.js').includes('boardMode'), 'QuotesBoard must filter factory vs showroom');
const showroomCreateSrc = [
  read('src/components/HassanShowroomOrderForm.js'),
  read('src/ShowroomOrderCreate.js'),
].join('\n');
assert(showroomCreateSrc.includes('createShowroomQuoteAndSend'), 'Showroom create must call API');
assert(read('src/components/HassanShowroomOrderForm.js').includes('send: false'), 'web showroom create must not send until Actions Send Order');
assert(read('server/lib/showroomQuoteOrder.js').includes('body?.send !== false'), 'showroom API must allow save without send');
assert(showroomCreateSrc.includes('if (!q || !workshopRoute) return []'), 'Showroom create must hide products until search and workshop');
assert(showroomCreateSrc.includes('sourceMode'), 'Showroom create must support Floor 2 vs new product source');
assert(showroomCreateSrc.includes("useState('')"), 'Showroom workshop route must start unselected');
assert(showroomCreateSrc.includes('Select Upholstery, Carpentry, or Aluminum before adding products.'), 'Showroom must require workshop before products');
assert(read('mobile-apps/orders/screens/ShowroomOrderCreateScreen.js').includes('showroomSelectWorkshopBody'), 'Orders app must require workshop before products');
assert(read('src/HassanOrderCreatePage.js').includes('showroomSource'), 'Hassan new order must force Floor 2 WIP vs New product');
assert(read('src/Quotationer.js').includes('line_image_urls'), 'Hassan quote lines must support multiple pasted photos');
assert(read('src/Quotationer.js').includes('quotes-line-image-thumb__remove'), 'Hassan quote line photos must have remove control');
assert(read('server/lib/showroomQuoteOrder.js').includes('showroom_new_product'), 'Showroom API must accept photo+description new products');
assert(
  read('src/utils/quoteShowroomOrder.js').includes('quoteLineIsValidShowroomNewProduct')
  && read('src/utils/quoteSendOrderValidate.js').includes('quoteLineIsValidShowroomOrderLine'),
  'showroom send must allow new product lines without Floor 2 id',
);
assert(
  read('server/lib/showroomQuoteOrder.js').includes('debitFloor2ForShowroomOrderCreate'),
  'Showroom Floor 2 create must debit Floor 2 stock',
);
assert(
  read('server/lib/quoteProductionFloor2LineDeduct.js').includes('debitFloor2ForShowroomOrderCreate')
  && read('server/lib/quoteProductionFloor2LineDeduct.js').includes('already_debited'),
  'Floor 2 showroom debit must be idempotent on line ready',
);
assert(
  read('server/lib/quoteProductionRouting.js').includes('floor2_debited_at_order'),
  'workshop start must not require Floor 2 on-hand after showroom create debit',
);
assert(read('src/components/HassanShowroomOrderForm.js').includes('carpentryProducts'), 'Showroom Floor 2 picker must include carpentry catalog at stock 0');
assert(read('src/utils/carpentryFinishingView.js').includes('inUpholstery'), 'Floor 2 WIP list must include upholstery catalog at stock 0');
assert(read('server/lib/showroomQuoteOrder.js').includes('assertFloor2StockForQuoteItems'), 'Floor 2 stock gate required before workshop start');
assert(read('server/lib/showroomQuoteOrder.js').includes('computeFloor2ShortfallForQuoteLines'), 'quote list must compute Floor 2 shortfall');
assert(read('server/lib/paintingProductionJobs.js').includes('Showroom order requires Floor 2 WIP before painting'), 'showroom painting must require Floor 2');
assert(read('mobile-apps/shared/quoteProductionOrderUi.js').includes('QuoteProductionFloor2ShortfallBanner'), 'workshop cards must show Floor 2 shortfall');
assert(read('src/Quotationer.js').includes('addItemFromFloor2'), 'Quotationer must add Floor 2 WIP lines');
assert(read('src/utils/quoteShowroomOrder.js').includes('buildHassanCustomerQuoteRoutingMetadata'), 'Mixed customer + Floor 2 uses customer badge metadata');
assert(
  read('src/mobile/ordersAppDashboardParity.js').includes('orders_showroom_new')
    && read('src/mobile/ordersAppDashboardParity.js').includes('ShowroomOrderCreate'),
  'Hassan parity must include showroom create stack',
);
assert(read('mobile-apps/shared/quoteProductionOrderUi.js').includes('QuoteProductionOrderBadges'), 'workshop shared UI must expose order badges');
assert(read('mobile-apps/shared/quoteProductionOrderUi.js').includes('orderBadgeTextStyle'), 'badge UI must support Arabic layout');
const badgeApps = [
  'mobile-apps/orders/lib/productionKioskI18n.js',
  'mobile-apps/warehouse-upholstery/lib/productionKioskI18n.js',
  'mobile-apps/carpentry-workshop/lib/productionKioskI18n.js',
  'mobile-apps/carpentry-workshop/productionKiosk/lib/productionKioskI18n.js',
  'mobile-apps/warehouse-delivery/deliveryKit/lib/productionKioskI18n.js',
  'mobile-apps/painting-workshop/lib/productionKioskI18n.js',
];
for (const rel of badgeApps) {
  const body = read(rel);
  assert(body.includes('badgeShowroomOrder') && body.includes("ar: 'طلب صالة'"), `${rel} must define Arabic showroom badge`);
  assert(body.includes('badgeCustomerOrder') && body.includes("ar: 'طلب عميل'"), `${rel} must define Arabic customer badge`);
}
assert(read('server/lib/quoteProductionRouting.js').includes('showroom_order:'), 'production quote list must include showroom_order flag');
assert(read('src/utils/quoteProductionItemFields.js').includes('floor2_image_url'), 'production lines must surface Floor 2 images');
assert(read('server/lib/ordersAppMobile.js').includes('opOrdersShowroomFloor2List'), 'Orders app must load Floor 2 for showroom');
assert(read('server/handlers/warehouse-mobile.js').includes('orders-showroom-create'), 'warehouse-mobile must expose orders showroom create');
assert(read('mobile-apps/orders/screens/ShowroomOrderCreateScreen.js').includes('createOrdersShowroomQuote'), 'Orders app native showroom create');
const hassanF2 = read('src/HassanFloor2Page.js');
const floor2Page = read('src/WarehouseFloor2Page.js');
assert(hassanF2.includes('loadFreshOnMount'), 'Hassan Floor 2 must refresh catalog on open');
assert(hassanF2.includes('floor2StockPhysicalOnly'), 'Hassan Floor 2 must show physical Floor 2 stock only');
assert(hassanF2.includes('including qty 0'), 'Hassan Floor 2 must list qty 0 Floor 2 products');
assert(floor2Page.includes('floor2StockPhysicalOnly'), 'Warehouse Floor 2 page must support physical-stock filter');
assert(floor2Page.includes('kitwe-catalog-product-row--floor2-readonly'), 'Hassan Floor 2 read-only table layout');
assert(read('src/utils/carpentryFinishingView.js').includes('hasFloor2InventoryRow'), 'Floor 2 list must include inventoried products');
assert(!fs.existsSync(path.join(root, 'mobile-apps/orders/screens/OrdersWebOnlyScreen.js')), 'remove Orders web-only placeholder');

if (!process.exitCode) console.log('verifyQuoteShowroomOrder: ok');