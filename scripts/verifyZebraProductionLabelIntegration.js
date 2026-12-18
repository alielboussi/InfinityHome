/**
 * ZEBRA_PRODUCTION_LABEL_INTEGRATION — regression markers.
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
    console.error('[verifyZebraProductionLabelIntegration]', msg);
    process.exit(1);
  }
}

assert(fs.existsSync(path.join(root, 'ZEBRA_PRODUCTION_LABEL_INTEGRATION_CHECKLIST.md')), 'checklist file');
assert(read('src/utils/productionCompletionLabelKind.js').includes('TEMP_CUSTOMER_FLOOR1'), 'label kind matrix');
assert(read('server/lib/productionCompletionLabelPrint.js').includes('printProductionCompletionLabels'), 'central print entry');
assert(read('server/lib/productionCompletionLabelPrint.js').includes('label_print_ledger'), 'idempotency ledger');
assert(read('server/lib/productionLabelPrint.js').includes('labelKind'), 'enqueue respects label kind');
assert(read('server/lib/customerOrderFloor1Temp.js').includes('creditCustomerOrderTempFloor1'), 'temp Floor 1 credit + reuse');
assert(
  !read('server/lib/customerOrderFloor1Temp.js').includes(".filter('metadata"),
  'Firebase sb has no PostgREST .filter(); match quote_id in JS',
);
assert(read('server/lib/customerOrderFloor1Temp.js').includes('TEMP_CUSTOMER_FLOOR1'), 'temp labels use persisted SKU template');
assert(read('server/lib/customerOrderFloor1Temp.js').includes('warehouse_packet_inventory'), 'temp Floor 1 credits packet stock before recompute');
assert(read('server/lib/paintingProductionJobs.js').includes('carpentry_painting:'), 'carpentry partial → painting auto label');
assert(read('server/lib/paintingProductionJobs.js').includes('ensureActiveQuoteRun'), 'carpentry painting starts quote run if needed');
assert(read('server/lib/paintingProductionJobs.js').includes('ctx.productId || null'), 'catalog quote painting may omit assembly_id');
assert(read('server/lib/quoteProductionPartialComplete.js').includes('creditCustomerOrderTempFloor1'), 'partial customer Floor 1 temp stock');
assert(read('server/lib/customerOrderFloor1Temp.js').includes('shouldCreditCustomerTempStock'), 'catalog quotes credit temp stock without assembly');
assert(!read('server/lib/quoteProductionPartialComplete.js').includes('No assembly linked'), 'quote handoff must not throw assembly-linked errors');
assert(!read('server/lib/quoteProductionRouting.js').includes('no warehouse product to credit'), 'quote complete must mint temp SKU instead of throwing');
assert(read('server/lib/quoteProductionRouting.js').includes('ensureActiveQuoteRun'), 'qty/handoff starts missing quote run');
assert(read('server/lib/quoteProductionPartialComplete.js').includes("destination: 'delivery'"), 'partial delivery destination labels');
assert(read('server/lib/quoteProductionRouting.js').includes('idempotencyKeyPrefix'), 'quote complete labels idempotent');
assert(read('server/lib/zebraProductionLabelZpl.js').includes('destinationBanner'), 'warehouse ZPL destination banner');
assert(read('server/lib/zebraReturnCustomerLabelZpl.js').includes('destinationBanner'), 'customer route ZPL destination banner');
assert(read('server/lib/zebraReturnCustomerLabelZpl.js').includes('barcodeX'), 'customer Code 128 is centred');
assert(read('server/lib/zebraReturnCustomerLabelZpl.js').includes('imageQrLeftMm'), 'QR sits right of customer name');
assert(read('server/lib/productionLabelPrint.js').includes('const labelSku = String(sku || \'\').trim() || quoteNumber'), 'Code 128 uses temp/product SKU not QT#');
assert(read('server/lib/productionCompletionLabelPrint.js').includes('line?.family_sku'), 'quote line labels encode family_sku');
assert(read('server/lib/customerOrderFloor1Temp.js').includes('printLabels'), 'delivery can credit temp SKU without a second warehouse label');
assert(read('server/lib/customerOrderFloor1Temp.js').includes('ASSEMBLIES).delete'), 'empty temp Floor 1 product is deleted after delivery');
assert(read('server/lib/quoteProductionRouting.js').includes("dest === 'delivery' && (isCustomerOrder || needsTempStock)"), 'delivery queue credits temp Floor 1 SKU');

console.log('[verifyZebraProductionLabelIntegration] ok');