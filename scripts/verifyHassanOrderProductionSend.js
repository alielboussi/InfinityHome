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
const quotesBoard = read('src/QuotesBoard.js');
assert(
  quotesBoard.includes('canSendOrder ?') && !quotesBoard.includes('hideSendOrder'),
  'Hassan Orders Actions must include Send Order on showroom rows',
);

assert(
  checkEnv.includes('verifyHassanOrderProductionSend.js'),
  'checkEnv must run Hassan send payload verify',
);

const dropdown = read('src/components/QuoteRowActionsDropdown.js');
assert(dropdown.includes('createPortal'), 'Hassan Actions menu must portal so iPhone Safari cannot overlap table cells');
assert(dropdown.includes('visualViewport'), 'Hassan Actions menu must follow iOS Safari visualViewport');
assert(dropdown.includes('setTimeout'), 'Hassan Actions must attach outside-click after the opening click on PC and phone');
const portalCss = read('src/portal-global-theme.css');
assert(portalCss.includes('@media (max-width: 768px)'), 'Hassan iPhone layout must not apply on PC');
assert(portalCss.includes('quotationer-route .quotes-table-wrap'), 'Hassan dashboard must scroll tables on iPhone Safari');
assert(portalCss.includes('-webkit-text-size-adjust: 100%'), 'Hassan dashboard must pin Safari text size');
assert(read('src/QuotesBoard.js').includes('width: boardMode === \'showroom\''), 'PC Orders search width must stay 420/340');
assert(read('src/accessControl.js').includes('sentToProduction'), 'Hassan quotes lock after Send Order');
assert(quotesBoard.includes('sentToProduction'), 'Orders board Edit must hide after production send');
assert(read('src/components/HassanShowroomOrderForm.js').includes('send: false'), 'Showroom create must save without sending');

console.log('verifyHassanOrderProductionSend: ok');