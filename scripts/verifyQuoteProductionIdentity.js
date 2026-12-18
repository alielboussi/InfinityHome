/**
 * Quote send → workshop → painting/delivery identity (QT#282 / QT#307).
 * Usage: node scripts/verifyQuoteProductionIdentity.js
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const send = read('src/services/sendQuoteOrderFlow.js');
const routing = read('server/lib/quoteProductionRouting.js');
const partial = read('server/lib/quoteProductionPartialComplete.js');
const delivery = read('server/lib/warehouseDeliveryAdminQueue.js');
const painting = read('server/lib/paintingProductionJobs.js');
const carpJobsLib = read('server/lib/carpentryProductionJobs.js');
const uphJobsLib = read('server/lib/upholsteryProductionJobs.js');
const mobile = read('server/handlers/warehouse-mobile.js');
const carpJobs = read('mobile-apps/carpentry-workshop/screens/JobsScreen.js');
const carpDetail = read('mobile-apps/carpentry-workshop/screens/QuoteDetailScreen.js');
const uphJobs = read('mobile-apps/warehouse-upholstery/screens/JobsScreen.js');
const paintJobs = read('mobile-apps/painting-workshop/screens/JobsScreen.js');
const checkEnv = read('scripts/checkEnv.js');
const hassan = read('scripts/verifyHassanOrderCatalog.js');

assert(send.includes('QUOTE_PRODUCTION_IDENTITY_LOCKED'), 'sendQuoteOrderFlow must keep identity lock marker');
{
  const body = send.split('export async function executeSendQuoteOrder')[1] || '';
  assert(body.includes('sendQuoteToWarehouseProduction('), 'Send Order must call workshop send');
  assert(
    body.indexOf('sendQuoteToWarehouseProduction(') < body.indexOf('generateFactoryOrderBilingualPdf('),
    'workshop send must happen before Arabic factory PDF',
  );
}
assert(/already sent to production/i.test(send), 'retry Send Order must treat already-sent as non-duplicate');

assert(
  hassan.includes('stamp workshop production before Arabic factory PDF'),
  'Hassan catalog verify must keep workshop-before-PDF order',
);

assert(routing.includes('.not(\'sent_to_production_at\', \'is\', null)'), 'workshop list requires sent_to_production_at');
assert(routing.includes('Already sent to production'), 'send must refuse duplicates');
assert(routing.includes('assertCarpentryQuoteFinishDestination'), 'carpentry must reject Floor 1 complete');
assert(routing.includes('fillUnspecifiedQuoteLineQtyOnEnd'), 'End without qty must fill remaining line qty');
assert(partial.includes('fillUnspecifiedQuoteLineQtyOnEnd'), 'partial complete fills remaining qty on End');
assert(routing.includes('quote.quote_number'), 'send must stamp quotations.quote_number');
assert(routing.includes('buildProductionLineSummaryRow'), 'send/list must use quotation_items line rows');
assert(routing.includes('contactByCustomerId'), 'workshop list must hydrate customers table');

assert(!delivery.includes('scoreQuoteCandidate'), 'delivery must not score/guess quotes');
assert(!delivery.includes('lookupQuoteIdForAssembly'), 'jobs must not look up quote_id by assembly');
assert(!carpJobsLib.includes('lookupQuoteIdForAssembly'), 'carpentry finish must not guess quote_id');
assert(!uphJobsLib.includes('lookupQuoteIdForAssembly'), 'upholstery finish must not guess quote_id');
assert(!delivery.includes('attachMissingQuoteIds'), 'delivery must not attach missing quote ids');
assert(delivery.includes('catalog_manufacture === true'), 'catalog manufacture must not inherit a QT#');
assert(delivery.includes('registerQuoteOrderAwaitingDriver'), 'quote complete delivery uses quote_id register');
assert(delivery.includes('if (!qid) continue'), 'quote delivery rows require quote_id');

assert(painting.includes('carpentry_quote_id: qid'), 'painting jobs must store carpentry quote_id');
assert(painting.includes('quote_id: qid'), 'painting jobs must store quote_id');
assert(painting.includes('destination = \'delivery\''), 'painting finish default is delivery');
assert(
  painting.includes('creditCustomerOrderTempFloor1') || painting.includes('createAndCreditCustomerOrderTempFloor1'),
  'painting Floor 1 still allowed',
);
assert(
  painting.includes("sb.from('quotations').select('id, quote_number, customer_id')"),
  'painting display must read quotations customer_id',
);

assert(
  routing.includes('Carpentry orders cannot credit Floor 1'),
  'complete must block carpentry Floor 1',
);
assert(
  mobile.includes('assertProductionFinishDestinationAllowed'),
  'mobile complete must validate finish destination',
);

assert(!carpJobs.includes("key: 'floor1'"), 'carpentry Orders UI must not offer Floor 1');
assert(carpJobs.includes("key: 'painting'") && carpJobs.includes("key: 'delivery'"), 'carpentry Orders: painting + delivery');
assert(!carpDetail.includes("key: 'floor1'"), 'carpentry quote detail must not offer Floor 1');
assert(
  uphJobs.includes("destination: 'floor1'") && uphJobs.includes('completeUpholsteryQuote'),
  'upholstery Orders keep Floor 1',
);
assert(paintJobs.includes("onFloor1: () => completePaintingFinish(jobId, 'floor1')"), 'painting finish keeps Floor 1');

assert(
  checkEnv.includes('verifyQuoteProductionIdentity.js'),
  'checkEnv must run quote production identity verify',
);

console.log('verifyQuoteProductionIdentity: ok');
