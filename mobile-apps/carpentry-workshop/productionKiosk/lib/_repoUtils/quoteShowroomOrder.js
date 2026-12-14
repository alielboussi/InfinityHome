/**
 * Showroom orders (Floor 2 WIP → production) — Kitwe accept mirrors showroom stock on /kitwe-products.
 */

import { parseUpholsteryMeta } from './upholsteryCatalogView.js';

export function isQuoteShowroomOrderFromRouting(routing) {
  const meta = routing?.metadata || {};
  return meta.showroom_order === true;
}

export function isQuoteShowroomOrder(quoteRow, routing) {
  if (isQuoteShowroomOrderFromRouting(routing)) return true;
  return quoteRow?.showroom_order === true;
}

/** Production tracking row / quote list (align with mobile-apps/shared/quoteShowroomOrder.js). */
export function isProductionQuoteShowroomOrder(quote) {
  return quote?.showroom_order === true;
}

export function isProductionQuoteCustomerOrder(quote) {
  if (isProductionQuoteShowroomOrder(quote)) return false;
  return quote?.customer_order === true;
}

export function isDeliveryShowroomOrderSession(session) {
  const meta = session?.metadata || {};
  if (meta.showroom_order === true) return true;
  const kind = String(meta.document_kind || '').toLowerCase();
  return kind === 'order_delivery' && meta.showroom_order === true;
}

/** Workshop route for a Floor 2 WIP assembly row. */
export function inferShowroomWorkshopRoute(assembly) {
  if (!assembly) return 'carpentry';
  if (parseUpholsteryMeta(assembly).selected) return 'upholstery';
  return 'carpentry';
}

export function readQuoteItemFloor2AssemblyId(line) {
  if (!line) return '';
  let meta = line.metadata;
  if (typeof meta === 'string') {
    try {
      meta = JSON.parse(meta);
    } catch {
      meta = null;
    }
  }
  if (!meta || typeof meta !== 'object') meta = {};
  return String(meta.floor2_assembly_id || line.floor2_assembly_id || '').trim();
}

export function quoteLineHasFloor2Assembly(line) {
  return Boolean(readQuoteItemFloor2AssemblyId(line));
}

function quoteItemMetaObject(line) {
  if (!line) return {};
  let meta = line.metadata;
  if (typeof meta === 'string') {
    try {
      meta = JSON.parse(meta);
    } catch {
      meta = null;
    }
  }
  return meta && typeof meta === 'object' ? meta : {};
}

/** Showroom “New product” line (photo + description), not tied to Floor 2 WIP yet. */
export function readQuoteItemShowroomNewProduct(line) {
  const meta = quoteItemMetaObject(line);
  return meta.showroom_new_product === true || line?.showroom_new_product === true;
}

export function quoteLineShowroomImageUrls(line) {
  const meta = quoteItemMetaObject(line);
  const urls = [];
  const push = (val) => {
    const url = String(val || '').trim();
    if (url && !urls.includes(url)) urls.push(url);
  };
  if (Array.isArray(meta.line_image_urls)) meta.line_image_urls.forEach(push);
  if (Array.isArray(line?.line_image_urls)) line.line_image_urls.forEach(push);
  push(meta.line_image_url || line?.line_image_url);
  push(meta.floor2_image_url || line?.floor2_image_url);
  return urls;
}

/** Valid showroom new-product line: name + (description or reference photo). */
export function quoteLineIsValidShowroomNewProduct(line) {
  if (!readQuoteItemShowroomNewProduct(line)) return false;
  const name = String(line?.name_override || line?.name || '').trim();
  if (!name) return false;
  const meta = quoteItemMetaObject(line);
  const description = String(line?.description || meta.description || '').trim();
  const hasPhoto = quoteLineShowroomImageUrls(line).length > 0;
  return Boolean(description || hasPhoto);
}

/** Showroom send: Floor 2 WIP link or a complete new-product line. */
export function quoteLineIsValidShowroomOrderLine(line) {
  if (quoteLineHasFloor2Assembly(line)) return true;
  return quoteLineIsValidShowroomNewProduct(line);
}

/** Workshop start: showroom + new-product lines must pick Floor 2 WIP first. */
export function quoteShowroomLinesNeedingFloor2Pick(quote) {
  if (!isProductionQuoteShowroomOrder(quote)) return [];
  const lines = Array.isArray(quote?.lines) ? quote.lines : [];
  return lines.filter((line) => !quoteLineHasFloor2Assembly(line));
}

/** Hassan customer quotes (incl. mixed Floor 2 + catalog lines) always use the customer badge — not showroom. */
export function buildHassanCustomerQuoteRoutingMetadata(quote, items = []) {
  const hasCustomer = Boolean(String(quote?.customer_id || '').trim());
  const hasFloor2 = (items || []).some(quoteLineHasFloor2Assembly);
  return {
    showroom_order: false,
    customer_order: hasCustomer,
    floor2_customer_lines: hasFloor2,
  };
}

export function assertSingleShowroomRoute(routes) {
  const set = new Set((routes || []).map((r) => String(r || '').toLowerCase()).filter(Boolean));
  if (set.size > 1) {
    throw new Error('All lines in one showroom order must use the same workshop (Carpentry, Upholstery, or Aluminum).');
  }
  const only = [...set][0];
  if (only !== 'carpentry' && only !== 'upholstery' && only !== 'aluminum') {
    throw new Error('Invalid workshop route.');
  }
  return only;
}