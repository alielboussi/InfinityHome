#!/usr/bin/env node
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { deriveLabelPrintRoute, listLabelPrintJobs } from '../src/utils/labelPrintJobs.js';

process.env.LABEL_SETTINGS_MOCK = '1';
process.env.LABEL_PRINT_MOCK = '1';
delete process.env.LABEL_SETTINGS_PERSIST_FILE;

const jobs = listLabelPrintJobs();
assert.ok(jobs.length >= 13, `expected at least 13 destinations, got ${jobs.length}`);

{
  assert.strictEqual(deriveLabelPrintRoute({ handler: 'mystery-unregistered-print' }), null);
  assert.strictEqual(deriveLabelPrintRoute({}), null);
  assert.strictEqual(deriveLabelPrintRoute({ source: 'storeroom_portal' }), 'storeroom.material.print');
  assert.strictEqual(
    deriveLabelPrintRoute({ handler: 'production-label-print', source: 'warehouse_production_kiosk' }),
    'warehouse.catalog.print',
  );
  assert.notStrictEqual(
    deriveLabelPrintRoute({ handler: 'production-label-print' }),
    'workshop.carpentry.catalog.print',
  );
  assert.strictEqual(
    deriveLabelPrintRoute({ handler: 'production-label-print', source: 'painting_workshop_app' }),
    'warehouse.catalog.print',
  );
  assert.strictEqual(
    deriveLabelPrintRoute({
      handler: 'production-label-print',
      source: 'carpentry_partial_to_painting',
      labelKind: 'customer_painting',
    }),
    'production.completion.customer_painting',
  );
  console.log('ok  unregistered/ambiguous routes do not guess carpentry vs upholstery');
}

const routing = await import('../server/lib/labelPrintRouting.js');
for (const job of jobs) {
  try {
    const resolved = await routing.resolveRouteLayout(null, { routeId: job.id, handler: job.handler });
    assert.strictEqual(resolved.routeId, job.id);
    assert.ok(resolved.job, job.id);
    console.log(`ok  ${job.id} → ${resolved.destination?.source} ${resolved.layout?.template_id || 'built-in'}`);
  } catch (err) {
    if (err.code === 'label-incompatible' && job.id === 'retail.price.tag') {
      console.log(`ok  ${job.id} → blocked until a matching roll is loaded (50×30 vs printer roll)`);
      continue;
    }
    throw err;
  }
}

const handler = fs.readFileSync(path.join(process.cwd(), 'server/handlers/warehouse-mobile.js'), 'utf8');
for (const token of [
  'storeroom-label-print',
  'production-label-print',
  'return-order-customer-label-print',
  'orders-storage-label-test',
  'price-label-print',
]) {
  assert.ok(handler.includes(`case '${token}'`), `missing op ${token}`);
}

const requiredResolve = [
  'server/lib/storeroomLabelPrint.js',
  'server/lib/productionLabelPrint.js',
  'server/lib/warehouseStorageSaleLabelPrint.js',
  'server/lib/warehouseReturnCustomerLabelPrint.js',
];
for (const file of requiredResolve) {
  const src = fs.readFileSync(path.join(process.cwd(), file), 'utf8');
  assert.ok(src.includes('resolveRouteLayout') || src.includes('renderAssignedLabel'), `${file} bypasses routing`);
}

console.log(`[label-destinations:ok] ${jobs.length} destinations routed`);
