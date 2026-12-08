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
assert(read('server/lib/customerOrderFloor1Temp.js').includes('TEMP_CUSTOMER_FLOOR1'), 'temp labels use persisted SKU template');
assert(read('server/lib/customerOrderFloor1Temp.js').includes('warehouse_packet_inventory'), 'temp Floor 1 credits packet stock before recompute');
assert(read('server/lib/paintingProductionJobs.js').includes('carpentry_painting:'), 'carpentry partial → painting auto label');
assert(read('server/lib/quoteProductionPartialComplete.js').includes('creditCustomerOrderTempFloor1'), 'partial customer Floor 1 temp stock');
assert(read('server/lib/quoteProductionPartialComplete.js').includes("destination: 'delivery'"), 'partial delivery destination labels');
assert(read('server/lib/quoteProductionRouting.js').includes('idempotencyKeyPrefix'), 'quote complete labels idempotent');
assert(read('server/lib/zebraProductionLabelZpl.js').includes('destinationBanner'), 'warehouse ZPL destination banner');
assert(read('server/lib/zebraReturnCustomerLabelZpl.js').includes('destinationBanner'), 'customer route ZPL destination banner');

console.log('[verifyZebraProductionLabelIntegration] ok');