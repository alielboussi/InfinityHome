import assert from 'node:assert/strict';
import {
  collapseWarehouseAssembliesBySku,
  formatWarehouseDimensionQtyLine,
  warehouseAssemblyDimensionKey,
  warehouseSkuDimensionClash,
  withLabelPrintDimensionOptions,
} from '../src/utils/warehouseSkuDimensionVariants.js';

const a = { id: '1', family_sku: '22ABC', dim_length: 10, dim_width: 20, dim_height: 30 };
const b = { id: '2', family_sku: '22ABC', dim_length: 12, dim_width: 20, dim_height: 30 };
assert.notEqual(warehouseAssemblyDimensionKey(a), warehouseAssemblyDimensionKey(b));
assert.equal(
  warehouseSkuDimensionClash(b, {
    skuKey: '22abc',
    dimKey: warehouseAssemblyDimensionKey(a),
    excludeAssemblyId: '1',
  }),
  false,
);
assert.equal(
  warehouseSkuDimensionClash(a, {
    skuKey: '22abc',
    dimKey: warehouseAssemblyDimensionKey(a),
    excludeAssemblyId: '9',
  }),
  true,
);

const grouped = collapseWarehouseAssembliesBySku([a, b]);
assert.equal(grouped.length, 1);
assert.equal(grouped[0].variants.length, 2);
assert.match(formatWarehouseDimensionQtyLine(a, 3), /Qty - 3/);

const labelItem = withLabelPrintDimensionOptions(
  { name: 'Table', sku: '22ABC', defaultCopies: 1 },
  [a, b],
  (row) => (row.id === '1' ? 2 : 5),
);
assert.equal(labelItem.dimensionOptions.length, 2);
assert.equal(labelItem.defaultCopies, 2);
assert.equal(labelItem.dimensionOptions[1].stockQty, 5);

console.log('verifyWarehouseSkuDimensionVariants: ok');
