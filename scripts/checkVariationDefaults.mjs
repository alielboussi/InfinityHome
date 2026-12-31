import assert from 'node:assert/strict';
import { variationDefaults, editVariation, prefillVariation } from '../src/utils/storeroomVariationDefaults.js';
import { buildStoreroomOpeningPayload } from '../src/utils/storeroomPackaging.js';
import { labelAllocation } from '../src/utils/storeroomLabelAllocation.js';

const source = {
  family_sku: 'original', quantity: '4500', min_qty: '50', photoFile: {}, variant_name: 'Gold',
  country_of_origin: 'CN', default_uom: 'pcs',
  dim_length: '40', dim_width: '35', dim_height: '2', dim_unit: 'mm',
  packaging: { enabled: true, version: 2, levels: [
    { type: 'box', child_count: 150, length: 50, width: 25, height: 30, dim_unit: 'cm' },
  ] },
};
const defaults = variationDefaults(source);
const rows = Array.from({ length: 100 }, (_, i) => {
  const draft = { key: i, variant_name: 'Colour ' + i, family_sku: 'sku-' + i, quantity: '', photoFile: null };
  assert.equal(prefillVariation(draft, null), draft);
  const row = prefillVariation(draft, defaults);
  assert.deepEqual(row, { ...draft, ...defaults, quantityEntry: 'packaging' });
  assert.deepEqual(buildStoreroomOpeningPayload(row).packaging, source.packaging);
  return row;
});
rows[0].packaging.levels[0].length = 60;
assert.equal(rows[1].packaging.levels[0].length, 50);
assert.equal(source.packaging.levels[0].length, 50);
const changed = { ...defaults, country_of_origin: 'ZM', dim_unit: 'cm',
  packaging: { enabled: true, version: 2, levels: [{ type: 'bag', child_count: 500 }] } };
const custom = editVariation(rows[1], { country_of_origin: 'ZA', dim_length: '55' });
const updated = prefillVariation(custom, changed);
assert.equal(updated.country_of_origin, 'ZA');
assert.equal(updated.dim_length, '55');
assert.equal(updated.dim_unit, 'mm');
assert.equal(labelAllocation(updated, 4500).copies, 9);
assert.equal(prefillVariation(rows[2], changed).country_of_origin, 'ZM');
assert.equal(prefillVariation(editVariation(rows[3], { packaging: source.packaging }), changed).packaging, source.packaging);
for (const entry of [{ quantity: '0' }, { quantity: '10' }, { boxes: '1' }, { loose: '2' },
  { qty_by_level: { outer: '3' } }, { variable_containers: [{ quantity: 20 }] }]) {
  const stocked = { ...rows[4], ...entry };
  const after = prefillVariation(stocked, { ...changed, default_uom: 'kg' });
  assert.deepEqual(buildStoreroomOpeningPayload(after), buildStoreroomOpeningPayload(stocked));
  assert.equal(after.default_uom, 'pcs');
  assert.equal(after.country_of_origin, 'ZM');
}
assert.equal(prefillVariation(rows[5], variationDefaults()).quantityEntry, 'direct');
console.log('100 variations, overrides, stock protection and label allocation passed');
