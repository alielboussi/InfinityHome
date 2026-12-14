import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildStoreroomLowStockMessage,
  isWhatsAppPersonalRecipient,
  parseStoreroomMinQty,
  parseStoreroomMinQtyFromAssembly,
  storeroomLowStockShouldAlert,
  storeroomLowStockShouldClear,
} from '../src/utils/storeroomMinQty.js';

assert.equal(parseStoreroomMinQty(''), 0);
assert.equal(parseStoreroomMinQty(0), 0);
assert.equal(parseStoreroomMinQty(-3), 0);
assert.equal(parseStoreroomMinQty('12.9'), 12);

assert.equal(
  parseStoreroomMinQtyFromAssembly({ metadata: { storeroom: { min_qty: 8 } } }),
  8,
);

assert.equal(storeroomLowStockShouldAlert({ minQty: 0, onHand: 0, alreadyAlerted: false }), false);
assert.equal(storeroomLowStockShouldAlert({ minQty: 10, onHand: 11, alreadyAlerted: false }), false);
assert.equal(storeroomLowStockShouldAlert({ minQty: 10, onHand: 10, alreadyAlerted: false }), true);
assert.equal(storeroomLowStockShouldAlert({ minQty: 10, onHand: 4, alreadyAlerted: false }), true);
assert.equal(storeroomLowStockShouldAlert({ minQty: 10, onHand: 4, alreadyAlerted: true }), false);
assert.equal(storeroomLowStockShouldClear({ minQty: 10, onHand: 11, alreadyAlerted: true }), true);
assert.equal(storeroomLowStockShouldClear({ minQty: 10, onHand: 10, alreadyAlerted: true }), false);

assert.equal(isWhatsAppPersonalRecipient(''), false);
assert.equal(isWhatsAppPersonalRecipient('120363410583418058@g.us'), false);
assert.equal(isWhatsAppPersonalRecipient('260971234567'), true);

const msg = buildStoreroomLowStockMessage({
  name: 'Plywood',
  sku: 'ABC',
  onHand: 3,
  minQty: 10,
  uom: 'sheet',
});
assert.match(msg, /Storeroom low stock/);
assert.match(msg, /On hand: 3 \(min 10\)/);
assert.doesNotMatch(msg, /@g\.us/);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const portal = fs.readFileSync(path.join(root, 'src/CarpentryWarehouseStockPage.js'), 'utf8');
assert.match(portal, /min_qty/, 'portal must save min qty');
assert.match(portal, /Min qty/, 'portal table must show Min qty');

const notify = fs.readFileSync(path.join(root, 'api/notify.js'), 'utf8');
assert.match(notify, /whatsapp-storeroom-low-stock/);
assert.match(notify, /WHATSAPP_STOREROOM_LOW_STOCK_TO/);
assert.match(notify, /@g\.us/);
assert.match(notify, /mode: 'dm'/);

const mutations = fs.readFileSync(path.join(root, 'src/utils/storeroomStockMutations.js'), 'utf8');
assert.match(mutations, /maybeNotifyStoreroomLowStock/);

const deduct = fs.readFileSync(path.join(root, 'server/lib/storeroomBomDeduction.js'), 'utf8');
assert.match(deduct, /maybeNotifyStoreroomLowStock/);

console.log('verifyStoreroomLowStockAlert: ok');
