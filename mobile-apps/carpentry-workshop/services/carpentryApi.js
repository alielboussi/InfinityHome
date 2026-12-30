import { warehouseMobileRequest } from '../shared/warehouseMobileApi';

export async function fetchCarpentryAccess() {
  const payload = await warehouseMobileRequest('carpentry-access-self');
  return {
    allowed: Boolean(payload?.allowed),
    displayName: payload?.display_name || null,
    grant: payload?.grant || null,
  };
}

export async function fetchCarpentryCatalog() {
  const payload = await warehouseMobileRequest('carpentry-catalog-list');
  return payload?.carpentryProducts || [];
}

export async function runCarpentryManufacture({ assemblyId, productQty = 1 }) {
  return warehouseMobileRequest('carpentry-manufacture', {
    assembly_id: assemblyId,
    product_qty: productQty,
  });
}

export async function fetchCarpentryManufactureProducts() {
  const payload = await warehouseMobileRequest('carpentry-manufacture-list');
  return payload?.products || [];
}

/** Warehouse Floor 2 WIP catalog (create / manufacture / painting). */
export async function fetchCarpentryFloor2Products() {
  const payload = await warehouseMobileRequest('carpentry-floor2-list', {});
  return payload?.products || [];
}

export async function increaseCarpentryFloor2Stock({ assemblyId, delta, quantity } = {}) {
  const deltaNum = Math.floor(Number(delta ?? quantity ?? 0));
  if (!Number.isFinite(deltaNum) || deltaNum === 0) {
    throw new Error('Enter a non-zero quantity.');
  }
  return warehouseMobileRequest('carpentry-floor2-stock-increase', {
    assembly_id: assemblyId,
    delta: deltaNum,
  });
}

export async function startCarpentryProductionJob({ assemblyId, productQty = 1 }) {
  return warehouseMobileRequest('carpentry-job-start', {
    assembly_id: assemblyId,
    product_qty: productQty,
  });
}

export async function fetchCarpentryProductionJobs({ activeOnly = true } = {}) {
  const payload = await warehouseMobileRequest('carpentry-job-list', { active_only: activeOnly });
  return {
    jobs: payload?.jobs || [],
    quoteOrders: payload?.quote_orders || [],
  };
}

export async function pauseCarpentryProductionJob(jobId) {
  return warehouseMobileRequest('carpentry-job-pause', { job_id: jobId });
}

export async function resumeCarpentryProductionJob(jobId) {
  return warehouseMobileRequest('carpentry-job-resume', { job_id: jobId });
}

export async function finishCarpentryProductionJob(jobId, { preferredStoreroomLocationId, destination = 'delivery', stockOpId } = {}) {
  const raw = String(destination || 'delivery').trim().toLowerCase();
  const dest = (raw === 'floor2' || raw === 'painting' || raw === 'delivery' || raw === 'floor1')
    ? raw
    : 'delivery';
  return warehouseMobileRequest('carpentry-job-finish', {
    job_id: jobId,
    preferred_storeroom_location_id: preferredStoreroomLocationId || undefined,
    destination: dest,
    stock_op_id: stockOpId || undefined,
  });
}

export async function sendCarpentryProductToPainting({ assemblyId, productQty = 1 }) {
  return warehouseMobileRequest('painting-send-from-floor2', {
    assembly_id: assemblyId,
    product_qty: productQty,
  });
}

const CARPENTRY_ROUTE = 'carpentry';

export async function fetchCarpentryProductionQuotes() {
  try {
    const payload = await warehouseMobileRequest('production-quotes-list', {
      route: CARPENTRY_ROUTE,
      limit: 300,
    });
    return payload?.rows || [];
  } catch (err) {
    if (/unknown op/i.test(String(err?.message || ''))) {
      return [];
    }
    throw err;
  }
}

export async function fetchProductionQuoteArabicTranslations(texts = []) {
  try {
    const payload = await warehouseMobileRequest('production-quote-translate-arabic', { texts });
    return payload?.translations || {};
  } catch {
    return {};
  }
}

function quoteCardPayload(productionLineSet) {
  const set = String(productionLineSet || '').trim();
  return set ? { production_line_set: set } : {};
}

export async function bindCarpentryQuoteLineFloor2(quoteId, itemId, assemblyId) {
  return warehouseMobileRequest('production-quote-bind-floor2', {
    route: CARPENTRY_ROUTE,
    quote_id: quoteId,
    item_id: itemId,
    assembly_id: assemblyId,
  });
}

export async function acceptCarpentryQuote(quoteId, { productionLineSet = null } = {}) {
  return warehouseMobileRequest('production-quote-accept', {
    route: CARPENTRY_ROUTE,
    quote_id: quoteId,
    ...quoteCardPayload(productionLineSet),
  });
}

export async function completeCarpentryQuote(quoteId, {
  deferDeliveryQueue = false,
  destination = 'delivery',
  sendToPainting = false,
  productQty = 1,
  productionLineSet = null,
  confirm_text: confirmText = 'OK',
} = {}) {
  const dest = String(destination || 'delivery').toLowerCase() === 'floor1' ? 'floor1' : 'delivery';
  return warehouseMobileRequest('production-quote-complete', {
    route: CARPENTRY_ROUTE,
    quote_id: quoteId,
    defer_delivery_queue: Boolean(deferDeliveryQueue) || Boolean(sendToPainting),
    destination: deferDeliveryQueue || sendToPainting ? 'delivery' : dest,
    send_to_painting: Boolean(sendToPainting),
    product_qty: Math.max(1, Math.floor(Number(productQty) || 1)),
    confirm_text: String(confirmText || 'OK').trim(),
    ...quoteCardPayload(productionLineSet),
  });
}

export async function pauseCarpentryQuote(quoteId, { productionLineSet = null } = {}) {
  return warehouseMobileRequest('production-quote-pause', {
    route: CARPENTRY_ROUTE,
    quote_id: quoteId,
    ...quoteCardPayload(productionLineSet),
  });
}

export async function resumeCarpentryQuote(quoteId, { productionLineSet = null } = {}) {
  return warehouseMobileRequest('production-quote-resume', {
    route: CARPENTRY_ROUTE,
    quote_id: quoteId,
    ...quoteCardPayload(productionLineSet),
  });
}

export async function sendCarpentryQuoteToPainting(quoteId, { productQty = 1 } = {}) {
  return warehouseMobileRequest('painting-from-carpentry-quote', {
    quote_id: quoteId,
    product_qty: productQty,
  });
}

export async function markCarpentryQuoteLineReady(quoteId, itemId, readyQty, { productionLineSet = null } = {}) {
  return warehouseMobileRequest('production-quote-line-ready', {
    route: CARPENTRY_ROUTE,
    quote_id: quoteId,
    item_id: itemId,
    ready_qty: readyQty,
    ...quoteCardPayload(productionLineSet),
  });
}

export async function setCarpentryQuoteLineCompletedCount(quoteId, itemId, completedQty, { productionLineSet = null } = {}) {
  return warehouseMobileRequest('production-quote-line-set-completed', {
    route: CARPENTRY_ROUTE,
    quote_id: quoteId,
    item_id: itemId,
    completed_qty: completedQty,
    ...quoteCardPayload(productionLineSet),
  });
}

export async function handoffCarpentryQuoteLine(quoteId, itemId, handoff, qty, {
  confirm_text: confirmText = 'OK',
  productionLineSet = null,
} = {}) {
  return warehouseMobileRequest('production-quote-line-handoff', {
    route: CARPENTRY_ROUTE,
    quote_id: quoteId,
    item_id: itemId,
    handoff,
    qty,
    confirm_text: String(confirmText || 'OK').trim(),
    ...quoteCardPayload(productionLineSet),
  });
}

export async function scanCarpentryQuoteMaterial(quoteId, scan, quantity = 1) {
  return warehouseMobileRequest('production-quote-material-scan', {
    route: CARPENTRY_ROUTE,
    quote_id: quoteId,
    scan,
    quantity,
  });
}

let floor2ListCache = { at: 0, rows: [], floor2LocationId: '' };
const FLOOR2_LIST_TTL_MS = 90_000;

export async function fetchProductionFloor2CatalogMeta({ forceRefresh = false } = {}) {
  const now = Date.now();
  if (!forceRefresh && floor2ListCache.rows.length && now - floor2ListCache.at < FLOOR2_LIST_TTL_MS) {
    return { products: floor2ListCache.rows, floor2LocationId: floor2ListCache.floor2LocationId };
  }
  const payload = await warehouseMobileRequest('production-floor2-list', {});
  const rows = payload?.products || [];
  const floor2LocationId = String(payload?.floor2_location_id || '').trim();
  floor2ListCache = { at: now, rows, floor2LocationId };
  return { products: rows, floor2LocationId };
}

export async function fetchProductionFloor2Products({ forceRefresh = false } = {}) {
  const { products } = await fetchProductionFloor2CatalogMeta({ forceRefresh });
  return products;
}

export async function pushProductionFloor2Manufacture({ assemblyId, productQty = 1, channel = 'carpentry' } = {}) {
  return warehouseMobileRequest('production-floor2-manufacture-push', {
    assembly_id: assemblyId,
    product_qty: productQty,
    channel,
  });
}

export async function fetchProductionStoreroomMaterials() {
  const payload = await warehouseMobileRequest('production-storeroom-materials-list', {});
  if (Array.isArray(payload)) {
    return { materials: payload, storerooms: [], storeroom_labels: [], uom_options: [] };
  }
  return {
    materials: payload?.materials || [],
    storerooms: payload?.storerooms || [],
    storeroom_labels: payload?.storeroom_labels || [],
    uom_options: payload?.uom_options || [],
  };
}

export async function saveProductionJobMaterials({
  jobKind,
  jobId,
  returnOrderId,
  productionRoute,
  materialLines,
  preferredStoreroomLocationId,
  stockOpId,
} = {}) {
  return warehouseMobileRequest('production-job-materials-save', {
    job_kind: jobKind,
    job_id: jobId,
    return_order_id: returnOrderId,
    production_route: productionRoute,
    material_lines: materialLines,
    preferred_storeroom_location_id: preferredStoreroomLocationId || undefined,
    stock_op_id: stockOpId || undefined,
  });
}
