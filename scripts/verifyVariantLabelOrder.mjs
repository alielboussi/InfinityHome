import assert from 'node:assert/strict';
import { orderLabelBatch } from '../src/utils/warehouseLabelOrder.js';

const items = [
  ['EG', 'Turbo P100 Sanding Paper'], ['CN', 'P120 Sanding Paper'],
  ['EG', 'Turbo P60 Sanding Paper'], ['CN', 'P40 Round Sanding Paper'],
  ['EG', 'Turbo P80 Sanding Paper'], ['CN', 'P60 Sanding Paper'],
  ['', 'A missing origin'],
].map(([country_of_origin, variant_name], i) => Object.freeze({
  assembly_id: String(i), sku: 'SKU' + i, country_of_origin, variant_name,
  name: 'Sanding Paper', copies: i + 1, skip_qr: i === 3,
}));
const expected = [3, 5, 1, 2, 4, 0, 6].map(i => items[i]);
assert.deepEqual(orderLabelBatch(Object.freeze(items)), expected);
assert.deepEqual(orderLabelBatch([...items].reverse()), expected);
const byId = new Map(items.map(item => [item.assembly_id, { metadata: item }]));
const jobs = items.map(item => ({ assemblyId: item.assembly_id, name: item.name, sku: item.sku }));
const lookup = job => byId.get(job.assemblyId);
for (const batch of [orderLabelBatch(jobs, lookup), orderLabelBatch(jobs, () => null, lookup)]) {
  assert.deepEqual(batch.map(job => job.sku), expected.map(item => item.sku));
}
assert.deepEqual(orderLabelBatch([{ country_of_origin: 'DE' }, { country_of_origin: 'EG' }])
  .map(row => row.country_of_origin), ['EG', 'DE']);
assert.deepEqual(orderLabelBatch([{ name: 'Bolt 10' }, { name: 'bolt 2' }])
  .map(row => row.name), ['bolt 2', 'Bolt 10']);
console.log('PASS origin names, numeric variants, copy and QR settings, missing origin, reverse selection, lookup and fallback');
