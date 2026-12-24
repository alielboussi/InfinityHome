const assert = require('assert');
const path = require('path');

const {
  deliveryGroupSkipsFloor1PacketBom,
  deliverySessionSkipsFloor1PacketBom,
  isCompleteCatalogProduct,
  isCustomerOrderTempFloor1Assembly,
  isFinishedProductWithoutPacketBom,
  isIncompletePacketBomProduct,
  isStoreroomMaterialAssembly,
  WAREHOUSE_INVENTORY_MODE,
} = require(path.join(__dirname, '../src/utils/warehouseCatalogProductCompleteness.js'));

const finishedOnly = {
  id: '1',
  item_kind: 'product',
  inventory_mode: WAREHOUSE_INVENTORY_MODE.FINISHED,
  packet_count: 14,
  units_per_carton: 2,
};
const stalePacketLinks = [{ id: 'p1', qty_per_unit: 2 }];

assert.strictEqual(isIncompletePacketBomProduct(finishedOnly, stalePacketLinks), false);
assert.strictEqual(isCompleteCatalogProduct(finishedOnly, stalePacketLinks), true);

const packetBom = {
  id: '2',
  item_kind: 'product',
  inventory_mode: WAREHOUSE_INVENTORY_MODE.PACKETS,
  packet_count: 14,
};
const badLinks = [{ id: 'a', qty_per_unit: 4 }, { id: 'b', qty_per_unit: 4 }];
assert.strictEqual(isIncompletePacketBomProduct(packetBom, badLinks), true);
assert.strictEqual(isCompleteCatalogProduct(packetBom, badLinks), false);

const goodLinks = [{ id: 'a', qty_per_unit: 7 }, { id: 'b', qty_per_unit: 7 }];
assert.strictEqual(isIncompletePacketBomProduct(packetBom, goodLinks), false);
assert.strictEqual(isCompleteCatalogProduct(packetBom, goodLinks), true);

assert.strictEqual(isIncompletePacketBomProduct(packetBom, []), true);
assert.strictEqual(isCompleteCatalogProduct(packetBom, []), false);

const storeroomMaterial = {
  id: 'sr',
  item_kind: 'product',
  inventory_mode: WAREHOUSE_INVENTORY_MODE.FINISHED,
  metadata: { storeroom: { is_storeroom_material: true } },
};
assert.strictEqual(isStoreroomMaterialAssembly(storeroomMaterial), true);
assert.strictEqual(isCompleteCatalogProduct(storeroomMaterial, []), false);

const quoteTemp = {
  id: 'qt',
  item_kind: 'product',
  inventory_mode: WAREHOUSE_INVENTORY_MODE.FINISHED,
  packet_count: 1,
  metadata: { customer_order_temp_floor1: true, quote_number: 'QT#372' },
};
const quoteTempPacket = [{ id: 'pkt1', packet_number: 1, qty_per_unit: 1 }];
assert.strictEqual(isCustomerOrderTempFloor1Assembly(quoteTemp), true);
assert.strictEqual(isFinishedProductWithoutPacketBom(quoteTemp, quoteTempPacket), true);

assert.strictEqual(deliveryGroupSkipsFloor1PacketBom({ quote_id: 'qt-1' }), true);
assert.strictEqual(deliveryGroupSkipsFloor1PacketBom({ production_job_id: 'job-1' }), true);
assert.strictEqual(deliveryGroupSkipsFloor1PacketBom({ assembly_id: 'a1' }), false);
assert.strictEqual(deliverySessionSkipsFloor1PacketBom({ documentKind: 'order_delivery' }), true);
assert.strictEqual(deliverySessionSkipsFloor1PacketBom({ isFarmDelivery: true }), true);
assert.strictEqual(deliverySessionSkipsFloor1PacketBom({ documentKind: 'delivery' }), false);

console.log('verifyWarehouseCatalogProductCompleteness: ok');
