/**
 * Hassan Awad Send Order → workshop / delivery payload. HASSAN_ORDER_SEND_PAYLOAD_LOCKED
 * Regression: scripts/verifyHassanOrderProductionSend.js
 */
import {
  assertQuoteReadyForSendOrder,
  assertCustomerOrderCatalogLines,
  assertShowroomOrderFloor2Lines,
  assertCustomerOrderZambiaPhone,
  factoryOrderNamedLines,
} from './quoteSendOrderValidate.js';

export const HASSAN_ORDER_SEND_PAYLOAD_LOCKED = 'HASSAN_ORDER_SEND_PAYLOAD_LOCKED';

export function namedProductionSendLines(lineSummary = []) {
  return (lineSummary || []).filter((line) => {
    const name = String(line?.name || '').trim();
    const qty = Math.max(0, Math.floor(Number(line?.quantity) || 0));
    return name.length > 0 && qty >= 1;
  });
}

export function assertHassanProductionSendPayload({
  quote,
  items,
  routingMeta = {},
  customerName = '',
  customerPhone = '',
  lineSummary = [],
} = {}) {
  const isShowroom = routingMeta?.showroom_order === true;
  assertQuoteReadyForSendOrder(items);
  if (!String(quote?.quote_number || '').trim()) {
    const err = new Error('Quote number is missing. Save the quote before Send Order.');
    err.code = 'send_order_no_quote_number';
    throw err;
  }
  if (!isShowroom) {
    if (!String(quote?.customer_id || '').trim()) {
      const err = new Error('Attach a customer to the quote before Send Order.');
      err.code = 'send_order_no_customer_id';
      throw err;
    }
    assertCustomerOrderCatalogLines(items);
    if (!String(customerName || '').trim()) {
      const err = new Error('Customer name is required before Send Order.');
      err.code = 'send_order_no_customer';
      throw err;
    }
    const phone = assertCustomerOrderZambiaPhone(customerPhone);
    if (!phone) {
      const err = new Error('Customer phone (9-digit Zambia) is required before Send Order.');
      err.code = 'send_order_no_phone';
      throw err;
    }
  } else {
    assertShowroomOrderFloor2Lines(items);
  }
  const expected = factoryOrderNamedLines(items).length;
  const named = namedProductionSendLines(lineSummary);
  if (named.length !== expected) {
    const err = new Error('Every order line needs a product name before Send Order.');
    err.code = 'send_order_line_name';
    throw err;
  }
  const wouldList = hassanProductionListRowComplete({
    sent_to_production_at: 'pending',
    quote_number: quote.quote_number,
    lines: lineSummary,
    showroom_order: isShowroom,
    customer_order: !isShowroom,
    customer_name: customerName,
    customer_phone: customerPhone,
  });
  if (!wouldList) {
    const err = new Error('This order is incomplete. Fix the quote, then Send Order.');
    err.code = 'send_order_incomplete';
    throw err;
  }
}

/** Workshop list: only show orders stamped with full Hassan send payload. */
export function hassanProductionListRowComplete(row) {
  if (!row?.sent_to_production_at) return false;
  if (!String(row.quote_number || '').trim()) return false;
  if (!namedProductionSendLines(row.lines).length) return false;
  if (row.showroom_order === true) return true;
  if (row.customer_order === true || (!row.showroom_order && String(row.customer_name || '').trim())) {
    return Boolean(
      String(row.customer_name || '').trim()
      && String(row.customer_phone || '').trim(),
    );
  }
  return false;
}

/** Delivery Hassan quote rows must carry quote identity + lines + customer contact. */
export function assertHassanQuoteDeliveryQueueReady({
  showroom_order = false,
  customer_order = false,
  quote_number = '',
  customer_name = '',
  customer_phone = '',
  lines = [],
} = {}) {
  if (!String(quote_number || '').trim()) {
    throw new Error('Order is missing QT# on file. Re-send from Hassan /orders.');
  }
  const named = namedProductionSendLines(lines);
  if (!named.length) {
    throw new Error('Order has no product lines on file. Re-send from Hassan /orders.');
  }
  if (showroom_order === true) return;
  if (customer_order === true || String(customer_name || '').trim()) {
    if (!String(customer_name || '').trim() || !String(customer_phone || '').trim()) {
      throw new Error('Customer name and phone must be on the order before delivery. Re-send from Hassan /orders.');
    }
  }
}

export function hassanDeliveryQuoteOrderRowComplete(row) {
  if (!String(row.quote_id || '').trim()) return false;
  if (!String(row.quote_number || '').trim()) return false;
  const lines = namedProductionSendLines(row.lines);
  if (row.showroom_order === true) return lines.length > 0;
  if (row.customer_order === true) {
    return lines.length > 0
      && Boolean(String(row.customer_name || '').trim())
      && Boolean(String(row.customer_phone || '').trim());
  }
  return lines.length > 0;
}