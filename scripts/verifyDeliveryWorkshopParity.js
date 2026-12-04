/**
 * Delivery app ↔ upholstery / carpentry / painting workshop finish flows:
 * Floor 1 send, virtual admin holds, repair + order queues.
 * Usage: node scripts/verifyDeliveryWorkshopParity.js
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

const mobile = read('server/handlers/warehouse-mobile.js');
const queue = read('server/lib/warehouseDeliveryAdminQueue.js');
const acceptStock = read('server/lib/warehouseDeliveryAcceptStock.js');
const orderQueue = read('mobile-apps/warehouse-delivery/deliveryKit/screens/DeliveryOrderQueueScreen.js');
const repairQueue = read('mobile-apps/warehouse-delivery/deliveryKit/screens/DeliveryRepairQueueScreen.js');
const floor1Catalog = read('mobile-apps/warehouse-delivery/deliveryKit/lib/deliveryWarehouseCatalog.js');
const kitweHome = read('mobile-apps/warehouse-delivery/deliveryKit/screens/KitweSendHomeScreen.js');

assert(queue.includes("PAINTING_JOBS = 'painting_production_jobs'"), 'queue lib must include painting jobs');
assert(queue.includes('listCompletedJobsAwaitingDriver(sb, PAINTING_JOBS'), 'orders queue must list painting finishes');
assert(queue.includes('jobListedOnDeliveryQueue'), 'orders queue must include dest=delivery and awaiting-driver jobs');
assert(queue.includes("status === 'cancelled'"), 'orders queue must skip cancelled production jobs');
assert(queue.includes('COLLECTED_BY_DRIVER'), 'orders queue must skip jobs already with the driver');
assert(queue.includes('if (row.production_job_id) return true'), 'workshop jobs must stay on the queue without a customer name');
assert(queue.includes('listCompletedJobsAwaitingDriver(sb, CARPENTRY_JOBS'), 'orders queue must list carpentry finishes');
assert(queue.includes('listCompletedJobsAwaitingDriver(sb, UPHOLSTERY_JOBS'), 'orders queue must list upholstery finishes');
assert(queue.includes('markRepairWorkCompleteAwaitingDriver'), 'repairs must register virtual delivery hold');
assert(acceptStock.includes('delivery_admin_hold'), 'submit must release virtual hold without Floor 1 deduct');

assert(mobile.includes('delivery-production-queue-list'), 'mobile API must expose delivery queues');
assert(
  /groupJobId|production_job_id/.test(mobile) && mobile.includes('groupJobId'),
  'delivery-submit must pin production_job_id for workshop order virtual holds',
);

assert(orderQueue.includes('delivery-production-queue-list'), 'order queue screen must load API');
assert(orderQueue.includes('production_job_id'), 'order queue submit groups must include production_job_id');
assert(
  orderQueue.includes('../lib/warehouseOrderPrintGroups.js'),
  'order queue must use local quote print groups (standalone)',
);
assert(!orderQueue.includes('/src/utils/warehouseDeliveryPrintGroups'), 'order queue must not import monorepo src');

assert(repairQueue.includes('delivery-production-queue-list'), 'repair queue must load API');
assert(repairQueue.includes("queueKind: 'repair'"), 'repair deliver must tag repair queue');
assert(orderQueue.includes('DeliveryDestinationBadges'), 'order queue must show customer/showroom badges');
assert(repairQueue.includes('DeliveryDestinationBadges'), 'repair queue must show customer/showroom badges');
assert(queue.includes('showroom_order'), 'delivery queue API must expose showroom_order');

assert(floor1Catalog.includes('filterAssembliesForDeliveryFloor1Only'), 'Floor 1 catalog filter required');
assert(kitweHome.includes('filterAssembliesForDeliveryFloor1Only'), 'Kitwe send must use Floor 1-only catalog');

for (const finishOp of ['painting-job-finish', 'carpentry-job-finish', 'upholstery-job-finish']) {
  assert(mobile.includes(`'${finishOp}'`), `warehouse-mobile must route ${finishOp}`);
}
assert(mobile.includes("'painting-job-check-unit'"), 'warehouse-mobile must route painting completed-qty');
assert(mobile.includes("'upholstery-job-check-unit'"), 'warehouse-mobile must route upholstery completed-qty');

const paintingFinish = read('server/lib/paintingProductionJobs.js');
assert(paintingFinish.includes('registerProductionJobAwaitingDriver'), 'painting finish → delivery virtual');
assert(paintingFinish.includes("dest === 'floor1'"), 'painting finish must support Floor 1 storage path');
assert(
  paintingFinish.includes('quoteLineOrderDisplayName'),
  'painting quote titles must use Hassan/quote names, not catalog item.name first',
);
assert(
  !paintingFinish.includes('assemblyName: assemblyRow?.name'),
  'painting → delivery must not register Floor 1/2 catalog assembly names',
);
assert(
  queue.includes('loadQuoteOrderDisplayLines'),
  'delivery queue must resolve order names from quotation items',
);
assert(
  queue.includes('quoteLineOrderDisplayName'),
  'quote routing line names must prefer name_override over catalog name',
);
assert(
  fs.existsSync(path.join(root, 'server/lib/quoteOrderDisplayName.js')),
  'quoteOrderDisplayName.js required so painting/carpentry/upholstery share quote names',
);

const carpentryFinish = read('server/lib/carpentryProductionJobs.js');
assert(carpentryFinish.includes('registerProductionJobAwaitingDriver'), 'carpentry finish → delivery virtual');

const upholsteryFinish = read('server/lib/upholsteryProductionJobs.js');
assert(upholsteryFinish.includes('registerProductionJobAwaitingDriver'), 'upholstery finish → delivery virtual');

const returnFlow = read('server/lib/warehouseReturnOrders.js');
assert(returnFlow.includes('markRepairWorkCompleteAwaitingDriver'), 'repair complete → delivery queue');

assert(
  fs.existsSync(path.join(root, 'mobile-apps/warehouse-delivery/deliveryKit/lib/warehouseOrderPrintGroups.js')),
  'warehouseOrderPrintGroups.js must exist in deliveryKit',
);
assert(
  fs.existsSync(path.join(root, 'mobile-apps/warehouse-delivery/deliveryKit/lib/quoteProductionItemFields.js')),
  'quoteProductionItemFields.js must exist in deliveryKit',
);

const deliverySharedQuoteUi = read('mobile-apps/warehouse-delivery/shared/quoteProductionOrderUi.js');
const deliverySharedArabic = read('mobile-apps/warehouse-delivery/shared/quoteArabicTranslate.js');
const deliveryQuoteFields = read('mobile-apps/warehouse-delivery/deliveryKit/lib/quoteProductionItemFields.js');
const workshopSharedQuoteUi = read('mobile-apps/shared/quoteProductionOrderUi.js');
const dimSetsMarker = 'dimension_sets: Array.isArray(line.dimension_sets)';
const perPieceMarker = 'Supports per-piece `dimension_sets`';

assert(
  workshopSharedQuoteUi.includes(dimSetsMarker),
  'mobile-apps/shared quoteProductionOrderUi must expose dimension_sets',
);
if (!deliverySharedQuoteUi.includes(dimSetsMarker)) {
  console.warn('WARN: warehouse-delivery/shared quoteProductionOrderUi stale — run npm run materialize in warehouse-delivery');
}
if (!deliverySharedArabic.includes(perPieceMarker)) {
  console.warn('WARN: warehouse-delivery/shared quoteArabicTranslate stale — run npm run materialize in warehouse-delivery');
}
assert(
  deliveryQuoteFields.includes('export function readQuoteDimensionSets'),
  'deliveryKit quoteProductionItemFields must include readQuoteDimensionSets (ensureDeliveryQuotePrintUtils)',
);

if (!process.exitCode) console.log('verifyDeliveryWorkshopParity: ok');
