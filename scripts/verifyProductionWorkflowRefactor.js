/**
 * PRODUCTION_WORKFLOW_REFACTOR — regression markers (Massive Changes 1.txt).
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

function assert(cond, msg) {
  if (!cond) {
    console.error('[verifyProductionWorkflowRefactor]', msg);
    process.exit(1);
  }
}

assert(read('src/utils/productionFinishDestination.js').includes('assertProductionHandoffTargetAllowed'), 'destination rules module');
assert(read('server/lib/hassanProductionStartGate.js').includes('assertHassanShowroomMaterialsBeforeStart'), 'Hassan showroom start gate');
assert(read('server/lib/productionCompletionConfirm.js').includes('/^ok$/i'), 'typed OK validation is case-insensitive');
assert(read('server/handlers/warehouse-mobile.js').includes("assertProductionCompletionConfirmText(body, { optional: true })"), 'painting finish must not fail old APKs missing confirm_text');
assert(read('server/lib/paintingProductionJobs.js').includes('dedupeActivePaintingJobsByQuoteProduct'), 'painting inbox hides duplicate QT# cards');
assert(read('server/handlers/warehouse-mobile.js').includes('assertProductionCompletionConfirmText'), 'mobile API enforces OK on complete/handoff');
assert(read('server/lib/quoteProductionRouting.js').includes('assertHassanShowroomMaterialsBeforeStart'), 'accept order uses Hassan gate');
assert(read('server/lib/quoteProductionPartialComplete.js').includes("normalizedRoute === 'carpentry'"), 'carpentry single-unit cap');
assert(read('mobile-apps/carpentry-workshop/shared/quoteProductionPartialUi.js').includes('singleUnitPlusComplete'), 'carpentry + one unit UI');
assert(read('mobile-apps/carpentry-workshop/shared/quoteProductionPartialUi.js').includes('allowDeliveryHandoff = true'), 'carpentry partial: delivery handoff enabled');
assert(read('mobile-apps/carpentry-workshop/shared/quoteProductionPartialUi.js').includes("key: 'delivery'"), 'carpentry partial disposition includes delivery');
assert(!read('server/lib/showroomQuoteOrder.js').includes('warehouse_floor_2_staging'), 'Floor 2 qty uses real location');
assert(read('mobile-apps/carpentry-workshop/screens/QuoteDetailScreen.js').includes('singleUnitPlusComplete'), 'carpentry quote uses + flow');
assert(!read('mobile-apps/carpentry-workshop/screens/QuoteDetailScreen.js').includes("tUi('quoteOrderTimer'"), 'carpentry quote detail hides production timer');
const carpentryJobs = read('mobile-apps/carpentry-workshop/screens/JobsScreen.js');
assert(!carpentryJobs.includes("tUi('quoteOrderTimer'"), 'carpentry jobs hide production timer');
assert(!carpentryJobs.includes('ShowroomFloor2PickModal'), 'carpentry jobs must not open Floor 2 product picker on accept');
assert(!read('mobile-apps/carpentry-workshop/screens/QuoteDetailScreen.js').includes('ShowroomFloor2PickModal'), 'quote detail must not open Floor 2 product picker on accept');
assert(read('mobile-apps/carpentry-workshop/productionKiosk/shared/components/JobCompletedUnitsRow.js').includes('name="minus"'), 'orders qty stepper includes minus');

const upholsteryDetail = read('mobile-apps/warehouse-upholstery/screens/UpholsteryQuoteDetailScreen.js');
assert(!upholsteryDetail.includes("tUi('quoteOrderTimer'"), 'upholstery quote detail hides production timer');
assert(!upholsteryDetail.includes('pauseUpholsteryQuote'), 'upholstery quote detail removed pause API');
assert(upholsteryDetail.includes('confirm_text'), 'upholstery quote complete sends OK');

const upholsteryPartial = read('mobile-apps/warehouse-upholstery/shared/quoteProductionPartialUi.js');
assert(upholsteryPartial.includes('QuoteProductionDispositionModal'), 'upholstery line handoff destination modal');
assert(upholsteryPartial.includes("key: 'floor1'"), 'upholstery partial: Floor 1 handoff');
assert(upholsteryPartial.includes("key: 'delivery'"), 'upholstery partial: delivery handoff');
assert(upholsteryPartial.includes('singleUnitPlusComplete'), 'upholstery + carpentry qty stepper alias');

const upholsteryJobs = read('mobile-apps/warehouse-upholstery/screens/JobsScreen.js');
assert(!upholsteryJobs.includes("tUi('quoteOrderTimer'"), 'upholstery jobs hide production timer');
assert(upholsteryJobs.includes('ConfirmTypeOkModal'), 'upholstery jobs typed OK on finish');

const paintingJobs = read('mobile-apps/painting-workshop/screens/JobsScreen.js');
assert(!paintingJobs.includes("tUi('quoteOrderTimer'"), 'painting jobs hide production timer');
assert(paintingJobs.includes('confirm_text'), 'painting job finish sends OK');
assert(paintingJobs.includes('dedupePaintingJobs'), 'painting jobs list collapses duplicate QT# cards');
assert(!paintingJobs.includes('pausePaintingProductionJob'), 'painting jobs removed pause API calls');

assert(read('server/handlers/warehouse-mobile.js').includes("const destination = 'floor1';"), 'upholstery job finish forces Floor 1');
assert(read('server/lib/customerOrderFloor1Temp.js').includes('retireCustomerOrderTempFloor1IfEmpty'), 'temp Floor 1 retire after delivery');
assert(read('server/lib/warehouseDeliveryAcceptStock.js').includes('retireCustomerOrderTempFloor1IfEmpty'), 'delivery sign-off retires temp SKU');

const webTracking = read('src/components/ProductionJobsTrackingPanel.js');
assert(!webTracking.includes('Time elapsed'), 'web portal hides production elapsed timer');
assert(!webTracking.includes('RunningProductionJobElapsed'), 'web portal removed live timer widget');

const deliveryQueue = read('mobile-apps/warehouse-delivery/deliveryKit/screens/DeliveryOrderQueueScreen.js');
assert(deliveryQueue.includes('removeClippedSubviews'), 'delivery order list scroll optimisation');
assert(!deliveryQueue.includes('useEffect(() => { void load(); }, [load]);'), 'delivery queue does not double-fetch on mount');

const repairCard = read('mobile-apps/shared/components/WorkshopRepairInboxCard.js');
assert(!repairCard.includes('quoteOrderTimer'), 'return repair inbox hides timer');
assert(!repairCard.includes('onPause'), 'return repair inbox removed pause control');
assert(repairCard.includes('returnRepairInProgress'), 'return repair shows workflow status');

console.log('[verifyProductionWorkflowRefactor] ok');