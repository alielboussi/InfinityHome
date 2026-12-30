const assert = require('assert');
const {
  parseWarehouseFootprintMeters,
  warehouseFootprintCapacityM3,
  warehouseUtilizationPercent,
  readWarehouseFootprintM,
  mergeWarehouseFootprintMetadata,
  sumFarmProductsStockVolumeM3,
} = require('../src/utils/farmWarehouseFootprint.js');

const fp = parseWarehouseFootprintMeters('10', '5', '3');
assert.deepStrictEqual(fp, { length_m: 10, width_m: 5, height_m: 3 });
assert.strictEqual(warehouseFootprintCapacityM3(fp), 150);
assert.strictEqual(warehouseUtilizationPercent(75, 150), 50);
assert.strictEqual(parseWarehouseFootprintMeters('0', '5', '3'), null);

const loc = { metadata: { warehouse_footprint: { length_m: 2, width_m: 4, height_m: 1 } } };
assert.deepStrictEqual(readWarehouseFootprintM(loc), { lengthM: '2', widthM: '4', heightM: '1', excludedM3: '' });

const merged = mergeWarehouseFootprintMetadata({ a: 1 }, fp);
assert.deepStrictEqual(merged.warehouse_footprint, fp);
assert.strictEqual(merged.a, 1);

const vol = sumFarmProductsStockVolumeM3(
  [{ dim_length: 100, dim_width: 50, dim_height: 40, quantity: 2 }],
  { resolveLocQty: () => 2 },
);
assert(vol.stockM3 > 0, 'sumFarmProductsStockVolumeM3 should count volume');

const areaOnly = sumFarmProductsStockVolumeM3(
  [{ dim_length: 100, dim_width: 50, quantity: 2 }],
  { resolveLocQty: () => 2 },
);
assert(Math.abs(areaOnly.stockM3 - 1) < 0.0001, 'L×W only should sum m³ (100×50 cm × 2 ÷ 10000 = 1 m³ at 1 m height)');
assert.strictEqual(areaOnly.linesWithVolume, 1);

console.log('verifyFarmWarehouseFootprint: OK');