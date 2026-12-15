/**
 * Hassan Send Order must stamp a complete payload; apps must not list incomplete orders.
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const sendUtil = read('src/utils/hassanOrderProductionSend.js');
const routing = read('server/lib/quoteProductionRouting.js');
const delivery = read('server/lib/warehouseDeliveryAdminQueue.js');
const sendFlow = read('src/services/sendQuoteOrderFlow.js');
const checkEnv = read('scripts/checkEnv.js');

assert(sendUtil.includes('HASSAN_ORDER_SEND_PAYLOAD_LOCKED'), 'marker required');
assert(sendUtil.includes('assertHassanProductionSendPayload'), 'send assert required');
assert(sendUtil.includes('hassanProductionListRowComplete'), 'workshop list filter required');

assert(routing.includes('assertHassanProductionSendPayload'), 'server send must validate payload');
assert(
  /resendQuoteToProduction[\s\S]*assertHassanProductionSendPayload/.test(routing),
  'resend notify must reject incomplete orders',
);
assert(sendUtil.includes('send_order_incomplete'), 'incomplete orders must be blocked at send');
assert(routing.includes('enrichQuotationItemsForProductionSend'), 'server send must enrich lines from quotation products');
assert(
  routing.includes('resolveQuoteOrderCustomerContact'),
  'server Send Order must use the same customer phone resolver as /orders (POS empty phone + quote_customers)',
);
assert(routing.includes('hassanProductionListRowComplete'), 'workshop list must filter incomplete rows');

assert(delivery.includes('hassanDeliveryQuoteOrderRowComplete'), 'delivery must filter incomplete quote orders');
assert(delivery.includes('assertHassanQuoteDeliveryQueueReady'), 'delivery register must refuse incomplete routing');

assert(sendFlow.includes('assertHassanProductionSendPayload'), 'portal Send Order must validate full payload');

assert(
  checkEnv.includes('verifyHassanOrderProductionSend.js'),
  'checkEnv must run Hassan send payload verify',
);

console.log('verifyHassanOrderProductionSend: ok');