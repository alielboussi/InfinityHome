/** Guards before Hassan Send Order (web board + factory PDF). */

import {
  quoteLineHasFloor2Assembly,
  quoteLineIsValidShowroomOrderLine,
} from './quoteShowroomOrder.js';
import { coerceZambiaNationalPhone } from './zambiaPhoneDigits.js';

export function factoryOrderNamedLines(items = []) {
  return (items || []).filter((line) => {
    const name = String(
      line?.name_override || line?.name || line?.product_name || line?.quote_product_name || '',
    ).trim();
    return name.length > 0 && name !== '-';
  });
}

export function quoteLineHasFloor2Link(line) {
  return quoteLineHasFloor2Assembly(line);
}

export function assertQuoteReadyForSendOrder(items = []) {
  const named = factoryOrderNamedLines(items);
  if (!named.length) {
    const err = new Error(
      'This order has no product lines. Open the quote, add at least one catalog product or Floor 2 WIP line, save, then Send Order.',
    );
    err.code = 'send_order_no_lines';
    throw err;
  }
  const totalQty = named.reduce((sum, line) => sum + Math.max(0, Number(line?.quantity) || 0), 0);
  if (totalQty < 1) {
    const err = new Error('Each order line needs quantity at least 1 before Send Order.');
    err.code = 'send_order_qty';
    throw err;
  }
}

export function assertCustomerOrderCatalogLines(items = []) {
  const named = factoryOrderNamedLines(items);
  for (const line of named) {
    if (quoteLineHasFloor2Link(line) || line.floor2_wip_line) {
      const err = new Error('Customer orders can only use products from Quotationer → Products.');
      err.code = 'customer_order_catalog_only';
      throw err;
    }
    if (!String(line.quote_product_id || '').trim()) {
      const err = new Error('Customer orders can only use products from Quotationer → Products.');
      err.code = 'customer_order_catalog_only';
      throw err;
    }
  }
}

export function assertShowroomOrderFloor2Lines(items = []) {
  const named = factoryOrderNamedLines(items);
  for (const line of named) {
    if (quoteLineIsValidShowroomOrderLine(line)) continue;
    const err = new Error(
      'Showroom orders need a Floor 2 product or a new product with a name plus photo or description.',
    );
    err.code = 'showroom_order_incomplete_line';
    throw err;
  }
}

export function assertCustomerOrderZambiaPhone(phone, prefix = '+260') {
  const raw = String(phone || '').trim();
  if (!raw) return '';
  return coerceZambiaNationalPhone(raw, prefix);
}