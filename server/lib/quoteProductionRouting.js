import { WAREHOUSE_FACTORY_LOCATION_ID } from '../../src/constants/warehouseShowroomLocations.js';
import { CARPENTRY_WAREHOUSE_NAMES } from '../../src/constants/carpentryWarehouses.js';
import { normalizeCarpentryUom } from '../../src/constants/carpentryUom.js';
import { recomputeWarehouseLocationStockServer } from './warehouseLocationStockRecompute.js';
import { newUuid } from './uuid.js';
import { HANDOFF_EVENT, stampHandoffForUser } from './jobHandoffTrailWrite.js';
import {
  expandWarehouseSkuMatchKeys,
  normalizeWarehouseProductSku,
  resolvePacketFromScan,
} from '../../src/utils/warehouseScanResolver.js';
import { productionScanResolveCandidates } from '../../src/utils/productionLabelQrScan.js';
import {
  buildProductionLineSummaryRow,
  quoteLineOrderDisplayName,
} from '../../src/utils/quoteProductionItemFields.js';
import {
  QUOTE_LINE_SET_CATALOG,
  QUOTE_LINE_SET_FLOOR2,
  customerQuoteNeedsSplitCards,
  filterLinesForProductionLineSet,
  normalizeProductionLineSet,
  productionCardListKey,
} from '../../src/utils/quoteProductionLineSet.js';
import { readQuoteItemFloor2AssemblyId } from '../../src/utils/quoteShowroomOrder.js';
import { quoteLineOrderedQty, quoteLineUnlabeledQty } from '../../src/utils/quoteProductionLineProgress.js';
import { assertCustomerOrderZambiaPhone } from '../../src/utils/quoteSendOrderValidate.js';
import { resolveQuoteOrderCustomerContact } from '../../src/utils/quoteOrderCustomerContact.js';
import {
  assertHassanProductionSendPayload,
  hassanProductionListRowComplete,
} from '../../src/utils/hassanOrderProductionSend.js';

const ROUTING = 'quote_production_routing';
const RUNS = 'carpentry_production_runs';
const USAGE = 'carpentry_production_material_usage';
const ASSEMBLY_INVENTORY = 'warehouse_assembly_inventory';
const LOCATIONS = 'locations';

export function normalizeProductionRoute(raw) {
  const v = String(raw || '').trim().toLowerCase();
  if (v === 'carpentry' || v === 'upholstery' || v === 'aluminum') return v;
  return null;
}

export function normalizeQuoteFinishDestination(raw) {
  const v = String(raw || 'delivery').trim().toLowerCase();
  if (v === 'floor1') return 'floor1';
  if (v === 'labels' || v === 'label' || v === 'print_labels' || v === 'print-label') return 'labels';
  return 'delivery';
}

/** Carpentry Orders: Delivery or Painting only. Floor 1 is upholstery + painting. QUOTE_PRODUCTION_IDENTITY_LOCKED */
export function assertCarpentryQuoteFinishDestination(route, dest) {
  if (normalizeProductionRoute(route) !== 'carpentry') return dest;
  if (dest === 'floor1') {
    throw new Error('Carpentry orders cannot credit Floor 1. Send to Delivery or Painting.');
  }
  return dest;
}

async function attachQuoteProductNames(sb, lines = []) {
  const ids = [...new Set(
    (lines || []).map((line) => String(line?.quote_product_id || '').trim()).filter(Boolean),
  )];
  if (!ids.length) {
    return (lines || []).map((line) => ({
      ...line,
      name: quoteLineOrderDisplayName(line),
    }));
  }
  const { data } = await sb.from('quotation_products').select('id, name').in('id', ids);
  const byId = new Map((data || []).map((row) => [String(row.id), row]));
  return (lines || []).map((line) => ({
    ...line,
    name: quoteLineOrderDisplayName(line, byId.get(String(line?.quote_product_id || ''))),
  }));
}

export async function printQuoteOrderLineLabels(sb, {
  lines,
  quoteNumber,
  customerName,
  customerPhone,
  qtyFallback = 1,
  printedBy = 'Floor 1 stock',
  destination = 'delivery',
  customerOrder = true,
  showroomOrder = false,
  tempFloor1 = false,
  quoteId = '',
  originDepartment = '',
  idempotencyKeyPrefix = '',
  routingMetadata = null,
} = {}) {
  const { printQuoteLineCompletionLabels } = await import('./productionCompletionLabelPrint.js');
  const quoteNo = String(quoteNumber || '').trim();
  const enriched = await attachQuoteProductNames(sb, lines);
  const named = enriched.filter((line) => String(line?.name || '').trim());
  const jobs = named.length
    ? named.map((line) => ({
      ...line,
      name: String(line.name).trim(),
      qty: Math.max(1, Math.floor(Number(line.quantity ?? line.qty) || qtyFallback || 1)),
    }))
    : [];
  const printJobs = jobs.length
    ? jobs
    : (enriched || []).map((line) => ({
      ...line,
      name: String(line?.name || line?.sku || quoteNo || 'Product').trim() || 'Product',
      qty: Math.max(1, Math.floor(Number(line?.quantity ?? line?.qty) || qtyFallback || 1)),
    }));
  const result = await printQuoteLineCompletionLabels(sb, {
    lines: printJobs.map((job) => ({ ...job, quantity: job.qty })),
    quoteNumber: quoteNo,
    customerName,
    customerPhone,
    qtyFallback,
    printedBy,
    destination,
    customerOrder,
    showroomOrder,
    tempFloor1,
    quoteId,
    originDepartment,
    idempotencyKey: idempotencyKeyPrefix,
    routingMetadata,
  });
  return {
    label_job_id: result.label_job_id,
    ledger_metadata: result.ledger_metadata,
  };
}

export async function printQuoteOrderLabelsForQuote(sb, {
  quoteId,
  printedBy = 'Floor 1 stock',
  qtyFallback = 1,
} = {}) {
  const qid = String(quoteId || '').trim();
  if (!qid) return null;
  const { quote, items, routing } = await loadQuoteBundle(sb, qid);
  const meta = routing?.metadata && typeof routing.metadata === 'object' ? routing.metadata : {};
  const lines = (items || []).map((it) => buildProductionLineSummaryRow(it, meta));
  const printed = await printQuoteOrderLineLabels(sb, {
    lines: lines.map((line) => ({
      ...line,
      sku: line.family_sku || line.sku || meta.floor1_temp_family_sku,
      family_sku: line.family_sku || meta.floor1_temp_family_sku,
    })),
    quoteNumber: quote?.quote_number || meta.quote_number,
    customerName: meta.customer_name,
    customerPhone: meta.customer_phone,
    qtyFallback,
    printedBy,
    destination: meta.finish_destination || 'delivery',
    customerOrder: meta.customer_order === true,
    showroomOrder: meta.showroom_order === true,
    quoteId: qid,
    routingMetadata: meta,
  });
  return printed?.label_job_id ?? printed;
}

async function loadAssemblyInventoryQty(sb, assemblyId, locationId) {
  const { data } = await sb
    .from(ASSEMBLY_INVENTORY)
    .select('quantity')
    .eq('assembly_id', assemblyId)
    .eq('location_id', locationId)
    .maybeSingle();
  return Number(data?.quantity) || 0;
}

async function adjustAssemblyInventory(sb, assemblyId, locationId, delta) {
  const aid = String(assemblyId || '').trim();
  const loc = String(locationId || '').trim();
  const d = Number(delta) || 0;
  if (!aid || !loc || !d) return;
  const current = await loadAssemblyInventoryQty(sb, aid, loc);
  const next = Math.max(0, current + d);
  const now = new Date().toISOString();
  await sb.from(ASSEMBLY_INVENTORY).upsert({
    assembly_id: aid,
    location_id: loc,
    quantity: next,
    updated_at: now,
  }, { onConflict: 'assembly_id,location_id' });
}

async function resolveCarpentryWarehouseLocations(sb) {
  const { data, error } = await sb.from(LOCATIONS).select('id, name').order('name');
  if (error) throw new Error(error.message || 'Failed to load locations');
  const byName = new Map((data || []).map((r) => [String(r.name || '').trim(), r]));
  return CARPENTRY_WAREHOUSE_NAMES.map((name) => byName.get(name)).filter(Boolean);
}

function allocateAcrossWarehouses(needQty, qtyByLocationId, locationOrder) {
  const moves = [];
  let remaining = needQty;
  for (const locId of locationOrder) {
    if (remaining <= 0) break;
    const have = Number(qtyByLocationId.get(locId) ?? 0);
    if (have <= 0) continue;
    const take = Math.min(have, remaining);
    moves.push({ warehouse_location_id: locId, quantity: take });
    remaining -= take;
  }
  if (remaining > 0.000001) {
    throw new Error(`Insufficient stock (short ${remaining})`);
  }
  return moves;
}

export async function upsertQuoteProductionRoute(sb, quoteId, route, { metadata = {} } = {}) {
  const qid = String(quoteId || '').trim();
  const normalized = normalizeProductionRoute(route);
  if (!qid || !normalized) throw new Error('quote_id and production route (carpentry|upholstery|aluminum) required');

  const { data: existing } = await sb.from(ROUTING).select('*').eq('quote_id', qid).maybeSingle();
  if (existing?.sent_to_production_at) {
    throw new Error('Production route is locked after send to warehouse');
  }

  const row = {
    quote_id: qid,
    route: normalized,
    metadata: { ...(existing?.metadata || {}), ...(metadata || {}) },
  };
  if (!existing) {
    row.sent_to_production_at = null;
    row.sent_by = null;
    row.accepted_at = null;
    row.completed_at = null;
  }

  const { error } = await sb.from(ROUTING).upsert(row, { onConflict: 'quote_id' });
  if (error) throw new Error(error.message || 'Failed to save production route');
  return row;
}

export async function getQuoteProductionRouting(sb, quoteId) {
  const qid = String(quoteId || '').trim();
  if (!qid) return null;
  const { data, error } = await sb.from(ROUTING).select('*').eq('quote_id', qid).maybeSingle();
  if (error) throw new Error(error.message || 'Failed to load routing');
  return data || null;
}

async function loadQuoteBundle(sb, quoteId) {
  const qid = String(quoteId || '').trim();
  const [{ data: quote, error: qErr }, { data: items, error: iErr }, routing] = await Promise.all([
    sb.from('quotations').select('*').eq('id', qid).maybeSingle(),
    sb.from('quotation_items').select('*').eq('quotation_id', qid).order('sort_order'),
    getQuoteProductionRouting(sb, qid),
  ]);
  if (qErr) throw new Error(qErr.message || 'Quote load failed');
  if (iErr) throw new Error(iErr.message || 'Quote items load failed');
  if (!quote) throw new Error('Quote not found');
  return { quote, items: items || [], routing };
}

async function resolveCustomerContact(sb, quote, routingMeta = {}) {
  return resolveQuoteOrderCustomerContact(sb, quote, routingMeta);
}

async function resolvePrimaryAssemblyId(sb, items, routingMeta = null) {
  void sb;
  const fromRouting = String(routingMeta?.primary_assembly_id || '').trim();
  if (fromRouting) return fromRouting;
  for (const line of items || []) {
    const floor2Id = readQuoteItemFloor2AssemblyId(line);
    if (floor2Id) return floor2Id;
    const explicit = String(
      line?.assembly_id
      || line?.metadata?.assembly_id
      || line?.metadata?.floor2_assembly_id
      || '',
    ).trim();
    if (explicit) return explicit;
  }
  return null;
}

/** HASSAN_ORDER_SEND_PAYLOAD_LOCKED — names from quotation_products + line rows. */
export async function enrichQuotationItemsForProductionSend(sb, items = []) {
  const qpIds = [...new Set((items || []).map((i) => i.quote_product_id).filter(Boolean))];
  const productMap = new Map();
  if (qpIds.length) {
    const { data: qps } = await sb
      .from('quotation_products')
      .select('id, name, description, unit_id')
      .in('id', qpIds);
    (qps || []).forEach((p) => productMap.set(String(p.id), p));
  }
  return (items || []).map((raw) => {
    const qp = productMap.get(String(raw.quote_product_id || ''));
    return {
      ...raw,
      name: String(raw.name_override || raw.name || qp?.name || '').trim() || raw.name,
      quote_product_name: qp?.name || raw.quote_product_name || '',
      description: raw.description || qp?.description || '',
    };
  });
}

export async function sendQuoteToProduction(sb, quoteId, userId) {
  const { quote, items, routing } = await loadQuoteBundle(sb, quoteId);
  if (!routing?.route) throw new Error('Choose Carpentry, Upholstery, or Aluminum before sending to production');
  if (routing.sent_to_production_at) throw new Error('Already sent to production');

  const enrichedItems = await enrichQuotationItemsForProductionSend(sb, items);
  const lineSummary = enrichedItems.map((it) => buildProductionLineSummaryRow(it));
  const isShowroom = routing.metadata?.showroom_order === true;
  const customer = await resolveCustomerContact(sb, quote, routing.metadata);
  const customerName = isShowroom ? '' : String(customer.name || '').trim();
  const customerPhone = isShowroom ? '' : assertCustomerOrderZambiaPhone(customer.phone);

  assertHassanProductionSendPayload({
    quote,
    items: enrichedItems,
    routingMeta: routing.metadata,
    customerName,
    customerPhone,
    lineSummary,
  });

  const primary_assembly_id = await resolvePrimaryAssemblyId(sb, enrichedItems, {
    ...(routing.metadata || {}),
    route: routing.route,
  }) || null;
  const now = new Date().toISOString();

  const sendMeta = await stampHandoffForUser({
    ...(routing.metadata || {}),
    quote_id: String(quoteId),
    primary_assembly_id,
    customer_name: customerName,
    customer_phone: customerPhone,
    customer_order: Boolean(customerName) && !isShowroom,
    showroom_order: isShowroom,
    showroom_new_product: isShowroom && enrichedItems.some((line) => {
      const meta = line?.metadata && typeof line.metadata === 'object' ? line.metadata : {};
      return meta.showroom_new_product === true;
    }),
    quote_number: quote.quote_number || null,
    lines: lineSummary,
    send_payload_version: 1,
    last_workshop_notify_at: now,
  }, HANDOFF_EVENT.RECEIVED_ACCEPTED, userId, now);
  const { error } = await sb.from(ROUTING).update({
    sent_to_production_at: now,
    sent_by: userId || null,
    metadata: sendMeta,
  }).eq('quote_id', String(quoteId));
  if (error) throw new Error(error.message || 'Failed to send to production');

  try {
    const { notifyProductionQuoteOrderSent } = await import('./productionExpoPush.js');
    await notifyProductionQuoteOrderSent({
      route: routing.route,
      quoteNumber: quote.quote_number || routing.metadata?.quote_number,
      customerName: customer.name,
      quoteId,
    });
  } catch (pushErr) {
    console.warn('[sendQuoteToProduction] push notify failed:', pushErr?.message || pushErr);
  }

  return { quote_id: quoteId, route: routing.route, sent_to_production_at: now };
}

async function pushProductionQuoteNotification(sb, quoteId, quote, routing) {
  const customer = await resolveCustomerContact(sb, quote, routing?.metadata);
  const { notifyProductionQuoteOrderSent } = await import('./productionExpoPush.js');
  await notifyProductionQuoteOrderSent({
    route: routing.route,
    quoteNumber: quote.quote_number || routing.metadata?.quote_number,
    customerName: customer.name,
    quoteId,
  });
}

export async function resendQuoteToProduction(sb, quoteId, userId) {
  void userId;
  const { quote, items, routing } = await loadQuoteBundle(sb, quoteId);
  if (!routing?.route) throw new Error('Choose Carpentry, Upholstery, or Aluminum before sending to production');
  if (!routing.sent_to_production_at) {
    return sendQuoteToProduction(sb, quoteId, userId);
  }
  const now = new Date().toISOString();
  const wasCompleted = Boolean(routing.completed_at);
  const enrichedItems = await enrichQuotationItemsForProductionSend(sb, items);
  const lineSummary = enrichedItems.map((it) => buildProductionLineSummaryRow(it));
  const isShowroom = routing.metadata?.showroom_order === true;
  const customer = await resolveCustomerContact(sb, quote, routing.metadata);
  const customerName = isShowroom ? '' : String(customer.name || '').trim();
  const customerPhone = isShowroom ? '' : assertCustomerOrderZambiaPhone(customer.phone);
  assertHassanProductionSendPayload({
    quote,
    items: enrichedItems,
    routingMeta: routing.metadata,
    customerName,
    customerPhone,
    lineSummary,
  });
  const meta = {
    ...(routing.metadata || {}),
    quote_number: quote.quote_number || routing.metadata?.quote_number || null,
    customer_name: customerName,
    customer_phone: customerPhone,
    lines: lineSummary,
    send_payload_version: 1,
    last_workshop_notify_at: now,
  };
  const patch = { metadata: meta };
  if (wasCompleted) {
    patch.completed_at = null;
    meta.production_reopened_at = now;
  }
  const { error: routeErr } = await sb.from(ROUTING).update(patch).eq('quote_id', String(quoteId));
  if (routeErr) throw new Error(routeErr.message || 'Failed to update routing for resend');

  try {
    await pushProductionQuoteNotification(sb, quoteId, quote, routing);
  } catch (pushErr) {
    throw new Error(pushErr?.message || 'Failed to resend order notification');
  }
  return {
    quote_id: quoteId,
    route: routing.route,
    sent_to_production_at: routing.sent_to_production_at,
    last_workshop_notify_at: now,
    reopened: wasCompleted,
    resent: true,
  };
}

export async function sendOrResendQuoteToProduction(sb, quoteId, userId) {
  const routing = await getQuoteProductionRouting(sb, quoteId);
  if (routing?.sent_to_production_at) {
    return resendQuoteToProduction(sb, quoteId, userId);
  }
  return sendQuoteToProduction(sb, quoteId, userId);
}

function workshopNotifySortKey(row) {
  const meta = row?.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  return String(meta.last_workshop_notify_at || row.sent_to_production_at || '');
}

export async function listProductionQuotesForRoute(sb, route, { limit = 100 } = {}) {
  const normalized = normalizeProductionRoute(route);
  if (!normalized) throw new Error('route required');

  const cap = Math.min(500, Math.max(1, Number(limit) || 100));
  const { data: routes, error } = await sb
    .from(ROUTING)
    .select('*')
    .eq('route', normalized)
    .not('sent_to_production_at', 'is', null)
    .order('sent_to_production_at', { ascending: false })
    .limit(cap);
  if (error) throw new Error(error.message || 'Failed to list production quotes');

  const sent = [...(routes || [])].sort(
    (a, b) => workshopNotifySortKey(b).localeCompare(workshopNotifySortKey(a)),
  );
  const quoteIds = sent.map((r) => r.quote_id).filter(Boolean);
  let quotes = [];
  if (quoteIds.length) {
    const { data, error: qErr } = await sb.from('quotations').select('id, quote_number, customer_id, total, currency, created_at').in('id', quoteIds);
    if (qErr) throw new Error(qErr.message || 'Failed to load quotes');
    quotes = data || [];
  }
  const quoteById = new Map(quotes.map((q) => [String(q.id), q]));
  const contactByCustomerId = new Map();
  const customerIds = [...new Set(quotes.map((q) => String(q.customer_id || '').trim()).filter(Boolean))];
  if (customerIds.length) {
    const { data: customers } = await sb.from('customers').select('id, name, phone').in('id', customerIds);
    (customers || []).forEach((c) => contactByCustomerId.set(String(c.id), c));
    const missing = customerIds.filter((id) => !contactByCustomerId.get(id)?.name);
    if (missing.length) {
      const { data: qc } = await sb.from('quote_customers').select('id, name, phone').in('id', missing);
      (qc || []).forEach((c) => {
        if (!contactByCustomerId.get(String(c.id))?.name) contactByCustomerId.set(String(c.id), c);
      });
    }
  }
  const routingMetaByQuoteId = new Map(
    sent.map((r) => [
      String(r.quote_id),
      r.metadata && typeof r.metadata === 'object' ? r.metadata : {},
    ]),
  );

  const itemsByQuoteId = new Map();
  if (quoteIds.length) {
    const { data: allItems, error: itemsErr } = await sb
      .from('quotation_items')
      .select('*')
      .in('quotation_id', quoteIds)
      .order('sort_order');
    if (itemsErr) throw new Error(itemsErr.message || 'Failed to load quote items');
    for (const it of allItems || []) {
      const qid = String(it.quotation_id);
      if (!itemsByQuoteId.has(qid)) itemsByQuoteId.set(qid, []);
      const routeMeta = routingMetaByQuoteId.get(qid) || {};
      itemsByQuoteId.get(qid).push(buildProductionLineSummaryRow(it, routeMeta));
    }
  }

  const { data: runs } = quoteIds.length
    ? await sb.from(RUNS).select('*').in('quote_id', quoteIds).eq('source', 'quote_order')
    : { data: [] };
  const runsByQuoteId = new Map();
  for (const r of runs || []) {
    const qid = String(r.quote_id);
    if (!runsByQuoteId.has(qid)) runsByQuoteId.set(qid, []);
    runsByQuoteId.get(qid).push(r);
  }

  const { computeFloor2ShortfallForQuoteLines } = await import('./showroomQuoteOrder.js');
  const rows = [];
  const pickRunForLineSet = (quoteRuns, lineSet) => {
    const list = Array.isArray(quoteRuns) ? quoteRuns : [];
  const active = list.filter((row) => !row.completed_at);
    if (!lineSet) return active[0] || list[0] || null;
    const match = active.find((row) => runMatchesProductionLineSet(row, lineSet));
    return match || null;
  };

  const segmentCompletedAt = (cardMeta, lineSet) => {
    const cards = cardMeta?.segment_cards && typeof cardMeta.segment_cards === 'object'
      ? cardMeta.segment_cards
      : {};
    const row = cards[lineSet];
    return row?.completed_at || null;
  };

  const pushListRow = (base) => {
    rows.push(base);
  };

  for (const r of sent) {
    const qid = String(r.quote_id);
    const q = quoteById.get(qid);
    const meta = r.metadata && typeof r.metadata === 'object' ? r.metadata : {};
    const rawItems = itemsByQuoteId.get(qid) || [];
    const quoteRuns = runsByQuoteId.get(qid) || [];
    const split = meta.customer_order === true && customerQuoteNeedsSplitCards(rawItems);
    const sets = split ? [QUOTE_LINE_SET_FLOOR2, QUOTE_LINE_SET_CATALOG] : [null];

    for (const lineSet of sets) {
      const cardLines = lineSet ? filterLinesForProductionLineSet(rawItems, lineSet) : rawItems;
      const run = pickRunForLineSet(quoteRuns, lineSet);
      const timerFields = quoteRunListFields(run);
      const floor2Gate = lineSet === QUOTE_LINE_SET_CATALOG
        ? { floor2_wip_required: false, floor2_ready: true, floor2_shortfalls: [] }
        : await computeFloor2ShortfallForQuoteLines(sb, cardLines);
      const segmentDone = lineSet ? segmentCompletedAt(meta, lineSet) : null;
      const completedAt = segmentDone || (!split && r.completed_at) || null;
      const acceptedAt = run?.started_at || (!split ? r.accepted_at : null) || null;
      const isShowroom = meta.showroom_order === true;
      const contact = q?.customer_id ? contactByCustomerId.get(String(q.customer_id)) : null;
      pushListRow({
        quote_id: r.quote_id,
        production_line_set: lineSet || null,
        production_card_id: productionCardListKey(qid, lineSet || ''),
        route: r.route,
        quote_number: q?.quote_number || meta.quote_number || qid,
        customer_name: isShowroom ? '' : (String(meta.customer_name || contact?.name || '').trim()),
        customer_phone: isShowroom ? '' : (String(meta.customer_phone || contact?.phone || '').trim()),
        customer_order: isShowroom ? false : (meta.customer_order === true || Boolean(String(meta.customer_name || contact?.name || '').trim())),
        showroom_order: isShowroom,
        split_production_card: Boolean(lineSet),
        total: q?.total ?? null,
        currency: q?.currency ?? null,
        sent_to_production_at: r.sent_to_production_at,
        sent_to_production: Boolean(r.sent_to_production_at),
        accepted_at: acceptedAt,
        completed_at: completedAt,
        run_id: run?.id || null,
        run_started_at: run?.started_at || null,
        run_completed_at: run?.completed_at || null,
        ...timerFields,
        lines: cardLines.length ? cardLines : (lineSet ? [] : (meta.lines || [])),
        floor2_wip_required: floor2Gate.floor2_wip_required,
        floor2_ready: floor2Gate.floor2_ready,
        floor2_shortfalls: floor2Gate.floor2_shortfalls,
        drawing_url: meta.drawing_url || null,
        manual_material_lines: Array.isArray(meta.manual_material_lines)
          ? meta.manual_material_lines
          : [],
        floor1_order_fulfillment: meta.floor1_order_fulfillment === true,
        quotation_missing: !q,
        last_workshop_notify_at: meta.last_workshop_notify_at || r.sent_to_production_at,
      });
    }
  }
  const complete = rows.filter((row) => hassanProductionListRowComplete(row));
  return { rows: complete };
}

function runMatchesProductionLineSet(run, lineSet) {
  const normalized = normalizeProductionLineSet(lineSet);
  if (!normalized) return true;
  const meta = quoteRunMeta(run);
  const onRun = normalizeProductionLineSet(meta.production_line_set);
  if (!onRun) return normalized === QUOTE_LINE_SET_CATALOG;
  return onRun === normalized;
}

export async function findActiveQuoteRun(sb, quoteId, productionLineSet = null) {
  const lineSet = normalizeProductionLineSet(productionLineSet);
  const { data, error } = await sb
    .from(RUNS)
    .select('*')
    .eq('quote_id', String(quoteId))
    .eq('source', 'quote_order')
    .is('completed_at', null)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message || 'Failed to load production run');
  const runs = data || [];
  if (!lineSet) return runs[0] || null;
  return runs.find((row) => runMatchesProductionLineSet(row, lineSet)) || null;
}

/** Start the workshop timer if Hassan already sent the quote but nobody pressed Play. */
export async function ensureActiveQuoteRun(sb, { quoteId, route, userId = null, productionLineSet = null } = {}) {
  const existing = await findActiveQuoteRun(sb, quoteId, productionLineSet);
  if (existing && !existing.completed_at) return existing;
  await acceptQuoteProductionOrder(sb, { quoteId, route, userId, productionLineSet });
  const started = await findActiveQuoteRun(sb, quoteId, productionLineSet);
  if (!started || started.completed_at) throw new Error('No active production run for this quote');
  return started;
}

/** Latest quote_order run whether or not it is still open (for reopen after mistaken complete). */
export async function findLatestQuoteOrderRun(sb, quoteId, productionLineSet = null) {
  const lineSet = normalizeProductionLineSet(productionLineSet);
  const { data, error } = await sb
    .from(RUNS)
    .select('*')
    .eq('quote_id', String(quoteId))
    .eq('source', 'quote_order')
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message || 'Failed to load production run');
  const runs = data || [];
  if (!lineSet) return runs[0] || null;
  return runs.find((row) => runMatchesProductionLineSet(row, lineSet)) || runs[0] || null;
}

function quoteRunMeta(run) {
  return run?.metadata && typeof run.metadata === 'object' ? run.metadata : {};
}

function computeQuoteRunElapsedMs(run, nowMs = Date.now()) {
  if (!run || run.completed_at) return 0;
  const meta = quoteRunMeta(run);
  let ms = Math.max(0, Number(meta.accumulated_ms) || 0);
  const paused = String(meta.timer_status || '').toLowerCase() === 'paused' || Boolean(meta.paused_at);
  if (!paused && run.started_at) {
    const started = new Date(run.started_at).getTime();
    if (Number.isFinite(started)) ms += Math.max(0, nowMs - started);
  }
  return ms;
}

function quoteRunListFields(run) {
  if (!run) {
    return {
      timer_status: null,
      run_paused_at: null,
      accumulated_ms: 0,
    };
  }
  const meta = quoteRunMeta(run);
  const paused = String(meta.timer_status || '').toLowerCase() === 'paused' || Boolean(meta.paused_at);
  return {
    timer_status: paused ? 'paused' : (run.completed_at ? 'completed' : 'running'),
    run_paused_at: meta.paused_at || null,
    accumulated_ms: Math.max(0, Number(meta.accumulated_ms) || 0),
  };
}

export async function acceptQuoteProductionOrder(sb, { quoteId, route, userId, productionLineSet = null } = {}) {
  const normalized = normalizeProductionRoute(route);
  const qid = String(quoteId || '').trim();
  const lineSet = normalizeProductionLineSet(productionLineSet);
  if (!qid || !normalized) throw new Error('quote_id and route required');

  const { routing, items } = await loadQuoteBundle(sb, qid);
  if (!routing?.sent_to_production_at) throw new Error('Quote has not been sent to production yet');
  if (routing.route !== normalized) throw new Error('Quote route mismatch');

  const meta = routing.metadata && typeof routing.metadata === 'object' ? routing.metadata : {};
  const summaryLines = (items || []).map((it) => buildProductionLineSummaryRow(it, meta));
  const split = meta.customer_order === true && customerQuoteNeedsSplitCards(summaryLines);
  const scopedLines = lineSet ? filterLinesForProductionLineSet(summaryLines, lineSet) : summaryLines;
  if (lineSet && !scopedLines.length) throw new Error('This production card has no lines.');
  if (split && lineSet) {
    const done = meta.segment_cards?.[lineSet]?.completed_at;
    if (done) throw new Error('This production card is already completed.');
  } else if (routing.completed_at) {
    throw new Error('Quote production already completed');
  }

  const isFloor2Card = lineSet === QUOTE_LINE_SET_FLOOR2 || (
    !split && scopedLines.every((l) => {
      const m = l?.metadata && typeof l.metadata === 'object' ? l.metadata : {};
      return m.floor2_wip_line || l.floor2_wip_line || m.floor2_assembly_id || l.floor2_assembly_id;
    })
  );

  const routingRow = { ...routing, quote_id: qid };
  const { assertHassanShowroomMaterialsBeforeStart } = await import('./hassanProductionStartGate.js');
  await assertHassanShowroomMaterialsBeforeStart(sb, routingRow);

  if (isFloor2Card) {
    if (meta.floor2_debited_at_order !== true) {
      const { assertFloor2CardCanStartTimer } = await import('./quoteProductionFloor2LineDeduct.js');
      await assertFloor2CardCanStartTimer(sb, scopedLines);
    }
  } else if (!split && meta.showroom_order !== true) {
    const { assertFloor2StockForQuoteItems } = await import('./showroomQuoteOrder.js');
    await assertFloor2StockForQuoteItems(sb, items);
  }

  const existingRun = await findActiveQuoteRun(sb, qid, lineSet);
  if (existingRun && !existingRun.completed_at) {
    if (!split && !routing.accepted_at) {
      await sb.from(ROUTING).update({ accepted_at: existingRun.started_at || new Date().toISOString() }).eq('quote_id', qid);
    }
    return { run_id: existingRun.id, already_active: true, production_line_set: lineSet || null };
  }

  const primaryAssemblyId = routing.metadata?.primary_assembly_id
    || await resolvePrimaryAssemblyId(sb, items, {
      ...(routing.metadata || {}),
      route: routing.route,
    })
    || null;
  const now = new Date().toISOString();
  const runId = newUuid();
  const runMeta = await stampHandoffForUser({
    route: normalized,
    production_line_set: lineSet || null,
    channel: normalized === 'carpentry'
      ? 'carpentry_workshop_app'
      : (normalized === 'aluminum' ? 'aluminum_workshop' : 'warehouse_production_app'),
    ...(primaryAssemblyId ? {} : { catalog_only_quote_lines: true }),
  }, HANDOFF_EVENT.RECEIVED_ACCEPTED, userId, now);
  const runRow = {
    id: runId,
    source: 'quote_order',
    quote_id: qid,
    product_qty: 1,
    started_at: now,
    completed_at: null,
    accepted_by: userId || null,
    metadata: runMeta,
    created_at: now,
  };
  if (primaryAssemblyId) runRow.assembly_id = primaryAssemblyId;
  const { error: runErr } = await sb.from(RUNS).insert(runRow);
  if (runErr) throw new Error(runErr.message || 'Failed to start production run');

  const routeMeta = await stampHandoffForUser(meta, HANDOFF_EVENT.RECEIVED_ACCEPTED, userId, now);
  const routePatch = { updated_at: now, metadata: routeMeta };
  if (!split) {
    routePatch.accepted_at = now;
  } else if (!routing.accepted_at) {
    routePatch.accepted_at = now;
  }
  const { error: routeErr } = await sb.from(ROUTING).update(routePatch).eq('quote_id', qid);
  if (routeErr) throw new Error(routeErr.message || 'Failed to update routing');

  return { run_id: runId, started_at: now, production_line_set: lineSet || null };
}

export async function pauseQuoteProductionOrder(sb, { quoteId, route, userId, productionLineSet = null } = {}) {
  const qid = String(quoteId || '').trim();
  if (!qid) throw new Error('quote_id required');
  const run = await ensureActiveQuoteRun(sb, { quoteId: qid, route, userId, productionLineSet });
  const meta = { ...quoteRunMeta(run) };
  if (String(meta.timer_status || '').toLowerCase() === 'paused') {
    return { run_id: run.id, already_paused: true, accumulated_ms: computeQuoteRunElapsedMs(run) };
  }
  const accumulated = computeQuoteRunElapsedMs(run);
  const pausedAt = new Date().toISOString();
  const { error } = await sb.from(RUNS).update({
    metadata: {
      ...meta,
      timer_status: 'paused',
      paused_at: pausedAt,
      accumulated_ms: accumulated,
    },
  }).eq('id', run.id);
  if (error) throw new Error(error.message || 'Failed to pause order');
  return { run_id: run.id, paused_at: pausedAt, accumulated_ms: accumulated };
}

export async function resumeQuoteProductionOrder(sb, { quoteId, route, userId, productionLineSet = null } = {}) {
  const qid = String(quoteId || '').trim();
  if (!qid) throw new Error('quote_id required');
  const run = await ensureActiveQuoteRun(sb, { quoteId: qid, route, userId, productionLineSet });
  const meta = { ...quoteRunMeta(run) };
  if (String(meta.timer_status || '').toLowerCase() !== 'paused') {
    return { run_id: run.id, already_running: true };
  }
  const accumulated = Math.max(0, Number(meta.accumulated_ms) || 0);
  const resumedAt = new Date().toISOString();
  const { error } = await sb.from(RUNS).update({
    started_at: resumedAt,
    metadata: {
      ...meta,
      timer_status: 'running',
      paused_at: null,
      accumulated_ms: accumulated,
    },
  }).eq('id', run.id);
  if (error) throw new Error(error.message || 'Failed to resume order');
  return { run_id: run.id, resumed_at: resumedAt, accumulated_ms: accumulated };
}

/** Credit finished quote units to Warehouse Floor 1 (/warehouse-products). */
export async function creditQuoteAssemblyUnitsToFloor1(sb, { assemblyId, qty } = {}) {
  const aid = String(assemblyId || '').trim();
  const n = Math.max(1, Math.floor(Number(qty) || 1));
  if (!aid) return { assembly_id: '', qty: 0, skipped: true };
  await adjustAssemblyInventory(sb, aid, WAREHOUSE_FACTORY_LOCATION_ID, n);
  await recomputeWarehouseLocationStockServer(sb, WAREHOUSE_FACTORY_LOCATION_ID);
  return { assembly_id: aid, qty: n, floor1_location_id: WAREHOUSE_FACTORY_LOCATION_ID };
}

export async function completeQuoteProductionOrder(sb, {
  quoteId,
  userId,
  producedBy = '',
  deferDeliveryQueue = false,
  destination = 'delivery',
  productionLineSet = null,
} = {}) {
  const qid = String(quoteId || '').trim();
  const lineSet = normalizeProductionLineSet(productionLineSet);
  if (!qid) throw new Error('quote_id required');
  const dest = normalizeQuoteFinishDestination(destination);
  const { data: routingForDest } = await sb.from(ROUTING).select('route').eq('quote_id', qid).maybeSingle();
  assertCarpentryQuoteFinishDestination(routingForDest?.route, dest);
  const skipDeliveryQueue = Boolean(deferDeliveryQueue)
    || dest === 'floor1'
    || dest === 'labels'
    || dest === 'painting';
  const { assertQuoteReadyForFullComplete, fillUnspecifiedQuoteLineQtyOnEnd } = await import('./quoteProductionPartialComplete.js');
  await fillUnspecifiedQuoteLineQtyOnEnd(sb, qid, {
    productionLineSet: lineSet,
    userId,
    destination: dest,
  });
  await assertQuoteReadyForFullComplete(sb, qid, { productionLineSet: lineSet });
  let run = await findActiveQuoteRun(sb, qid, lineSet);
  if (!run) {
    const latest = await findLatestQuoteOrderRun(sb, qid, lineSet);
    if (latest?.completed_at) {
      run = latest;
    } else {
      run = await ensureActiveQuoteRun(sb, {
        quoteId: qid,
        route: routingForDest?.route,
        userId,
        productionLineSet: lineSet,
      });
    }
  }
  if (!run) throw new Error('No active production run for this quote');
  if (run.completed_at) {
    if (!skipDeliveryQueue) {
      const { data: quoteRow } = await sb.from('quotations').select('id, quote_number').eq('id', qid).maybeSingle();
      const { data: routingRow } = await sb.from(ROUTING).select('route, metadata').eq('quote_id', qid).maybeSingle();
      const alreadyQueued = routingRow?.metadata?.delivery_admin?.stage;
      if (!alreadyQueued) {
        const { registerQuoteOrderAwaitingDriver } = await import('./warehouseDeliveryAdminQueue.js');
        await registerQuoteOrderAwaitingDriver(sb, {
          quoteId: qid,
          assemblyId: run.assembly_id,
          qty: Math.max(1, Number(run.product_qty) || 1),
          route: routingRow?.route || run.metadata?.route || 'upholstery',
          quoteNumber: quoteRow?.quote_number || null,
          userId,
          queuedByAlias: producedBy,
        });
      }
    }
    return { run_id: run.id, already_completed: true };
  }

  const now = new Date().toISOString();
  const { error: runErr } = await sb.from(RUNS).update({ completed_at: now }).eq('id', run.id);
  if (runErr) throw new Error(runErr.message || 'Failed to complete run');

  const { data: quoteRow } = await sb.from('quotations').select('id, quote_number').eq('id', qid).maybeSingle();
  const { data: routingRow } = await sb.from(ROUTING).select('route, metadata, quote_id').eq('quote_id', qid).maybeSingle();
  assertCarpentryQuoteFinishDestination(routingRow?.route || run.metadata?.route, dest);
  const routeMeta = routingRow?.metadata && typeof routingRow.metadata === 'object'
    ? { ...routingRow.metadata }
    : {};
  const { items: completeItems } = await loadQuoteBundle(sb, qid);
  const summaryLines = (completeItems || []).map((it) => buildProductionLineSummaryRow(it, routeMeta));
  const split = routeMeta.customer_order === true && customerQuoteNeedsSplitCards(summaryLines);
  const routePatch = { updated_at: now };
  if (split && lineSet) {
    const segment_cards = {
      ...(routeMeta.segment_cards && typeof routeMeta.segment_cards === 'object' ? routeMeta.segment_cards : {}),
      [lineSet]: { completed_at: now },
    };
    routePatch.metadata = { ...routeMeta, segment_cards };
    const otherSet = lineSet === QUOTE_LINE_SET_FLOOR2 ? QUOTE_LINE_SET_CATALOG : QUOTE_LINE_SET_FLOOR2;
    if (segment_cards[otherSet]?.completed_at) {
      routePatch.completed_at = now;
    }
  } else {
    routePatch.completed_at = now;
    routePatch.metadata = { ...routeMeta, production_locked: true };
  }
  if (routePatch.metadata) {
    routePatch.metadata = { ...routePatch.metadata, finish_destination: dest };
  }
  const { error: routeDoneErr } = await sb.from(ROUTING).update(routePatch).eq('quote_id', qid);
  if (routeDoneErr) throw new Error(routeDoneErr.message || 'Failed to update routing completion');
  let floor1Credited = false;
  let floor1PendingApproval = false;
  const orderedLineQty = summaryLines.reduce((n, line) => n + quoteLineOrderedQty(line), 0);
  const finishQty = Math.max(1, orderedLineQty || Number(run.product_qty) || 1);
  const isCustomerOrder = routeMeta.customer_order === true;
  const { shouldCreditCustomerTempStock } = await import('./customerOrderFloor1Temp.js');
  const needsTempStock = shouldCreditCustomerTempStock(routeMeta, run.assembly_id);
  let floor1TempPrinted = false;
  if (dest === 'floor1' && (isCustomerOrder || needsTempStock)) {
    const { creditCustomerOrderTempFloor1 } = await import('./customerOrderFloor1Temp.js');
    const lineName = String(
      summaryLines.find((l) => String(l?.name || '').trim())?.name
      || routeMeta.lines?.[0]?.name
      || quoteRow?.quote_number
      || 'Customer order',
    ).trim();
    const routeName = String(routingRow?.route || run.metadata?.route || '').toLowerCase();
    const temp = await creditCustomerOrderTempFloor1(sb, {
      quoteId: qid,
      quoteNumber: quoteRow?.quote_number || routeMeta.quote_number,
      name: lineName,
      qty: finishQty,
      customerName: routeMeta.customer_name,
      customerPhone: routeMeta.customer_phone,
      quotationItemId: summaryLines[0]?.id || routeMeta.lines?.[0]?.id,
      quoteProductId: summaryLines[0]?.quote_product_id || routeMeta.lines?.[0]?.quote_product_id,
      printedBy: producedBy || 'Floor 1 stock',
      originDepartment: routeName,
      idempotencyKey: `temp_floor1:complete:${qid}:${summaryLines[0]?.id || 'line'}:${finishQty}`,
      routingMetadata: routeMeta,
    });
    floor1TempPrinted = true;
    floor1Credited = true;
    await sb.from(RUNS).update({ assembly_id: temp.assembly_id, updated_at: now }).eq('id', run.id);
    run.assembly_id = temp.assembly_id;
    const prevMeta = temp.ledger_metadata && typeof temp.ledger_metadata === 'object'
      ? temp.ledger_metadata
      : (routingRow?.metadata && typeof routingRow.metadata === 'object' ? routingRow.metadata : {});
    await sb.from(ROUTING).update({
      metadata: {
        ...prevMeta,
        finish_destination: 'floor1',
        factory_stock_added_at: now,
        floor1_awaiting_hassan: false,
        floor1_credited: true,
        production_locked: true,
        pending_floor1_credit: null,
        floor1_temp_assembly_id: temp.assembly_id,
        customer_order_temp_floor1: true,
      },
      updated_at: now,
    }).eq('quote_id', qid);
  } else if (dest === 'floor1' && run.assembly_id) {
    const { buildPendingFloor1Credit } = await import('./floor1CreditApproval.js');
    const prevMeta = routingRow?.metadata && typeof routingRow.metadata === 'object' ? routingRow.metadata : {};
    await sb.from(ROUTING).update({
      metadata: {
        ...prevMeta,
        finish_destination: 'floor1',
        factory_stock_added_at: null,
        floor1_awaiting_hassan: true,
        production_locked: true,
        pending_floor1_credit: buildPendingFloor1Credit({
          assemblyId: run.assembly_id,
          qty: finishQty,
          requestedBy: userId,
          source: 'quote_complete',
        }),
      },
      updated_at: now,
    }).eq('quote_id', qid);
    floor1PendingApproval = true;
  } else if (dest === 'delivery' && (isCustomerOrder || needsTempStock)) {
    const { creditCustomerOrderTempFloor1 } = await import('./customerOrderFloor1Temp.js');
    const lineName = String(
      summaryLines.find((l) => String(l?.name || '').trim())?.name
      || routeMeta.lines?.[0]?.name
      || quoteRow?.quote_number
      || 'Customer order',
    ).trim();
    const routeNameDelivery = String(routingRow?.route || run.metadata?.route || '').toLowerCase();
    const temp = await creditCustomerOrderTempFloor1(sb, {
      quoteId: qid,
      quoteNumber: quoteRow?.quote_number || routeMeta.quote_number,
      name: lineName,
      qty: finishQty,
      customerName: routeMeta.customer_name,
      customerPhone: routeMeta.customer_phone,
      quotationItemId: summaryLines[0]?.id || routeMeta.lines?.[0]?.id,
      quoteProductId: summaryLines[0]?.quote_product_id || routeMeta.lines?.[0]?.quote_product_id,
      printedBy: producedBy || 'Delivery queue',
      originDepartment: routeNameDelivery,
      idempotencyKey: `temp_floor1:delivery:${qid}:${summaryLines[0]?.id || 'line'}:${finishQty}`,
      routingMetadata: routeMeta,
      printLabels: false,
    });
    await sb.from(RUNS).update({ assembly_id: temp.assembly_id, updated_at: now }).eq('id', run.id);
    run.assembly_id = temp.assembly_id;
    Object.assign(routeMeta, temp.ledger_metadata && typeof temp.ledger_metadata === 'object'
      ? temp.ledger_metadata
      : {}, {
      finish_destination: 'delivery',
      floor1_temp_assembly_id: temp.assembly_id,
      floor1_temp_family_sku: temp.family_sku,
      customer_order_temp_floor1: true,
      floor1_credited: true,
    });
    await sb.from(ROUTING).update({
      metadata: routeMeta,
      updated_at: now,
    }).eq('quote_id', qid);
  }
  if (!skipDeliveryQueue) {
    const { registerQuoteOrderAwaitingDriver } = await import('./warehouseDeliveryAdminQueue.js');
    await registerQuoteOrderAwaitingDriver(sb, {
      quoteId: qid,
      assemblyId: run.assembly_id,
      qty: finishQty,
      route: routingRow?.route || run.metadata?.route || 'upholstery',
      quoteNumber: quoteRow?.quote_number || null,
      now,
      userId,
      queuedByAlias: producedBy,
    });
  }

  let labelJobId = null;
  const routeName = String(routingRow?.route || run.metadata?.route || '').toLowerCase();
  const progressMap = routeMeta.line_progress && typeof routeMeta.line_progress === 'object'
    ? routeMeta.line_progress
    : {};
  const hadLineSlices = Object.values(progressMap).some((entry) => Array.isArray(entry?.slices) && entry.slices.length);
  const skipLabelsForPaintingHandoff = skipDeliveryQueue && dest === 'delivery';
  if (
    !floor1TempPrinted
    && !skipLabelsForPaintingHandoff
    && (dest === 'floor1' || dest === 'labels' || dest === 'delivery')
  ) {
    try {
      const metaLines = Array.isArray(routeMeta.lines) ? routeMeta.lines : [];
      const sourceLines = (summaryLines || []).length ? summaryLines : metaLines;
      const labelLines = sourceLines
        .map((line) => {
          const unlabeled = quoteLineUnlabeledQty(line, routeMeta);
          const qty = unlabeled > 0
            ? unlabeled
            : (String(routingRow?.route || run.metadata?.route || '').toLowerCase() === 'carpentry'
              ? quoteLineOrderedQty(line)
              : 0);
          return { ...line, quantity: qty, qty };
        })
        .filter((line) => Math.max(0, Math.floor(Number(line.quantity) || 0)) > 0);
      if (labelLines.length) {
        const printed = await printQuoteOrderLineLabels(sb, {
          lines: labelLines.map((line) => ({
            ...line,
            sku: line.family_sku || line.sku || routeMeta.floor1_temp_family_sku,
            family_sku: line.family_sku || routeMeta.floor1_temp_family_sku,
          })),
          quoteNumber: quoteRow?.quote_number || routeMeta.quote_number,
          customerName: routeMeta.customer_name,
          customerPhone: routeMeta.customer_phone,
          qtyFallback: finishQty,
          printedBy: dest === 'floor1' ? 'Floor 1 stock' : 'Production complete',
          destination: dest,
          customerOrder: routeMeta.customer_order === true,
          showroomOrder: routeMeta.showroom_order === true,
          tempFloor1: false,
          quoteId: qid,
          originDepartment: routeName,
          idempotencyKeyPrefix: `quote_complete:${qid}:${dest}:${finishQty}`,
          routingMetadata: routeMeta,
        });
        labelJobId = printed?.label_job_id ?? null;
        if (printed?.ledger_metadata) {
          await sb.from(ROUTING).update({
            metadata: printed.ledger_metadata,
            updated_at: now,
          }).eq('quote_id', qid);
        }
      }
    } catch (labelErr) {
      console.warn('[completeQuoteProductionOrder] label print failed:', labelErr?.message || labelErr);
    }
  }

  if ((routeName === 'upholstery' || routeName === 'carpentry' || routeName === 'aluminum') && !hadLineSlices) {
    try {
      const alias = producedBy || (await (async () => {
        const { resolveUpholsteryWhatsAppAlias } = await import('./upholsteryProductionWhatsAppNotify.js');
        return resolveUpholsteryWhatsAppAlias(null, userId);
      })());
      const products = (summaryLines || []).map((ln) => ({
        name: String(ln.name || 'Product').trim(),
        qty: Math.max(1, Math.floor(Number(ln.quantity) || finishQty)),
        remainingQty: 0,
      }));
      const payload = {
        kind: 'orderComplete',
        producedBy: alias,
        customerName: routeMeta.customer_name,
        customerPhone: routeMeta.customer_phone,
        status: 'Completed',
        products: products.length ? products : [{ name: routeMeta.quote_number || 'Order', qty: finishQty, remainingQty: 0 }],
      };
      if (routeName === 'carpentry') {
        const { queueCarpentryProductionWhatsApp, hassanOrderSourceFromMeta } = await import(
          './carpentryProductionWhatsAppNotify.js'
        );
        queueCarpentryProductionWhatsApp({
          ...payload,
          orderSource: hassanOrderSourceFromMeta(routeMeta),
        });
      } else if (routeName === 'aluminum') {
        const { queueAluminumProductionWhatsApp, hassanOrderSourceFromMeta } = await import(
          './aluminumProductionWhatsAppNotify.js'
        );
        queueAluminumProductionWhatsApp({
          ...payload,
          orderSource: hassanOrderSourceFromMeta(routeMeta),
        });
      } else {
        const { queueUpholsteryProductionWhatsApp, hassanOrderSourceFromMeta } = await import(
          './upholsteryProductionWhatsAppNotify.js'
        );
        queueUpholsteryProductionWhatsApp({
          ...payload,
          orderSource: hassanOrderSourceFromMeta(routeMeta),
        });
      }
    } catch (waErr) {
      console.warn('[completeQuoteProductionOrder] WhatsApp notify failed:', waErr?.message || waErr);
    }
  }

  return {
    run_id: run.id,
    completed_at: now,
    deferred_delivery_queue: skipDeliveryQueue,
    finish_destination: dest,
    floor1_credited: floor1Credited,
    floor1_pending_approval: floor1PendingApproval,
    production_locked: true,
    label_job_id: labelJobId,
  };
}

/** Undo mistaken workshop complete — returns order to Carpentry/Upholstery Quotes & Jobs. */
export async function reopenQuoteProductionOrder(sb, {
  quoteId,
  userId = null,
  reason = '',
  allowReopen = false,
} = {}) {
  void userId;
  const qid = String(quoteId || '').trim();
  if (!qid) throw new Error('quote_id required');
  if (!allowReopen) {
    throw new Error('Completed production orders are locked and cannot be reopened from the workshop.');
  }

  const { routing } = await loadQuoteBundle(sb, qid);
  if (!routing?.sent_to_production_at) throw new Error('Quote has not been sent to production');

  const run = await findLatestQuoteOrderRun(sb, qid);
  if (!run) throw new Error('No production run for this quote');

  const routingOpen = !routing.completed_at && !routing.metadata?.delivery_admin?.stage;
  if (routingOpen && !run.completed_at) {
    return { quote_id: qid, already_open: true };
  }

  const now = new Date().toISOString();
  const meta = { ...(routing.metadata || {}) };
  if (meta.segment_cards && typeof meta.segment_cards === 'object') {
    const segment_cards = { ...meta.segment_cards };
    for (const key of Object.keys(segment_cards)) {
      const card = segment_cards[key];
      if (card && typeof card === 'object' && card.completed_at) {
        segment_cards[key] = { ...card, completed_at: null };
      }
    }
    meta.segment_cards = segment_cards;
  }
  const prevAdmin = meta.delivery_admin;
  if (prevAdmin && typeof prevAdmin === 'object') {
    meta.delivery_admin_cancelled = { ...prevAdmin, cancelled_at: now };
  }
  meta.delivery_admin = null;
  meta.production_reopened_at = now;
  const note = String(reason || '').trim();
  if (note) meta.production_reopen_reason = note;

  const { error: routeErr } = await sb.from(ROUTING).update({
    completed_at: null,
    metadata: meta,
    updated_at: now,
  }).eq('quote_id', qid);
  if (routeErr) throw new Error(routeErr.message || 'Failed to reopen routing');

  const runMeta = quoteRunMeta(run);
  let accumulated = Math.max(0, Number(runMeta.accumulated_ms) || 0);
  if (run.completed_at && run.started_at) {
    const a = new Date(run.started_at).getTime();
    const b = new Date(run.completed_at).getTime();
    if (Number.isFinite(a) && Number.isFinite(b) && b >= a) {
      accumulated = Math.max(accumulated, b - a);
    }
  }

  const { error: runErr } = await sb.from(RUNS).update({
    completed_at: null,
    metadata: {
      ...runMeta,
      timer_status: 'paused',
      paused_at: now,
      accumulated_ms: accumulated,
      production_reopened_at: now,
    },
    updated_at: now,
  }).eq('id', run.id);
  if (runErr) throw new Error(runErr.message || 'Failed to reopen production run');

  return {
    quote_id: qid,
    run_id: run.id,
    reopened_at: now,
    accumulated_ms: accumulated,
    delivery_admin_cleared: Boolean(prevAdmin),
  };
}

async function resolveMaterialAssemblyFromScan(sb, scan) {
  const raw = String(scan || '').trim();
  if (!raw) throw new Error('Scan value required');
  const [{ data: packets }, { data: assemblies }] = await Promise.all([
    sb.from('warehouse_packets').select('id, sku, name, assembly_id'),
    sb.from('warehouse_assemblies').select('id, name, family_sku'),
  ]);
  let assemblyId = null;
  for (const candidate of productionScanResolveCandidates(raw)) {
    const packet = resolvePacketFromScan(candidate, packets || []);
    if (packet?.assembly_id) {
      assemblyId = packet.assembly_id;
      break;
    }
  }
  if (!assemblyId) {
    const productKeys = expandWarehouseSkuMatchKeys(normalizeWarehouseProductSku(raw));
    const assembly = (assemblies || []).find((a) => {
      const stored = expandWarehouseSkuMatchKeys(normalizeWarehouseProductSku(a.family_sku));
      for (const k of productKeys) {
        if (k && stored.has(k)) return true;
      }
      return false;
    });
    assemblyId = assembly?.id || null;
  }
  if (!assemblyId) throw new Error('No warehouse product matches this scan');
  return assemblyId;
}

export async function scanQuoteProductionMaterial(sb, {
  quoteId,
  route,
  scan,
  quantity = 1,
  userId = null,
}) {
  const qid = String(quoteId || '').trim();
  const normalized = normalizeProductionRoute(route);
  const qty = Math.max(0.0001, Number(quantity) || 1);
  if (!qid || !normalized) throw new Error('quote_id and route required');

  const { routing } = await loadQuoteBundle(sb, qid);
  if (!routing?.sent_to_production_at) throw new Error('Quote not sent to production');
  if (routing.route !== normalized) throw new Error('Route mismatch');
  if (routing.completed_at) throw new Error('Quote already completed');

  let run = await findActiveQuoteRun(sb, qid);
  if (!run || run.completed_at) {
    const started = await acceptQuoteProductionOrder(sb, { quoteId: qid, route: normalized, userId });
    run = await findActiveQuoteRun(sb, qid);
    if (!run) throw new Error(started?.run_id ? 'Run created but not found' : 'Could not start run');
  }

  const materialAssemblyId = await resolveMaterialAssemblyFromScan(sb, scan);
  const usageRows = [];
  const now = new Date().toISOString();

  if (normalized === 'carpentry') {
    const carpentryLocs = await resolveCarpentryWarehouseLocations(sb);
    if (!carpentryLocs.length) throw new Error('Carpentry warehouses not configured');
    const order = carpentryLocs.map((l) => String(l.id));
    const byLoc = new Map();
    for (const locId of order) {
      byLoc.set(locId, await loadAssemblyInventoryQty(sb, materialAssemblyId, locId));
    }
    const moves = allocateAcrossWarehouses(qty, byLoc, order);
    for (const move of moves) {
      await adjustAssemblyInventory(sb, materialAssemblyId, move.warehouse_location_id, -move.quantity);
      usageRows.push({
        material_assembly_id: materialAssemblyId,
        warehouse_location_id: move.warehouse_location_id,
        quantity: move.quantity,
        uom: normalizeCarpentryUom('ea'),
      });
    }
    for (const loc of carpentryLocs) {
      await recomputeWarehouseLocationStockServer(sb, loc.id);
    }
  } else if (normalized === 'upholstery') {
    const { resolveCarpentryStoreroomLocations } = await import('./storeroomBomDeduction.js');
    const storeroomLocs = await resolveCarpentryStoreroomLocations(sb);
    if (!storeroomLocs.length) throw new Error('Storerooms not configured — run seedCarpentryWarehouseLocations.js');
    const order = storeroomLocs.map((l) => String(l.id));
    const byLoc = new Map();
    for (const locId of order) {
      byLoc.set(locId, await loadAssemblyInventoryQty(sb, materialAssemblyId, locId));
    }
    const moves = allocateAcrossWarehouses(qty, byLoc, order);
    if (!moves.length) throw new Error('Insufficient storeroom stock for this material');
    for (const move of moves) {
      await adjustAssemblyInventory(sb, materialAssemblyId, move.warehouse_location_id, -move.quantity);
      usageRows.push({
        material_assembly_id: materialAssemblyId,
        warehouse_location_id: move.warehouse_location_id,
        quantity: move.quantity,
        uom: normalizeCarpentryUom('ea'),
      });
    }
    for (const loc of storeroomLocs) {
      await recomputeWarehouseLocationStockServer(sb, loc.id);
    }
  } else {
    const have = await loadAssemblyInventoryQty(sb, materialAssemblyId, WAREHOUSE_FACTORY_LOCATION_ID);
    if (have + 0.000001 < qty) throw new Error('Insufficient factory stock for this material');
    await adjustAssemblyInventory(sb, materialAssemblyId, WAREHOUSE_FACTORY_LOCATION_ID, -qty);
    usageRows.push({
      material_assembly_id: materialAssemblyId,
      warehouse_location_id: WAREHOUSE_FACTORY_LOCATION_ID,
      quantity: qty,
      uom: normalizeCarpentryUom('ea'),
    });
    await recomputeWarehouseLocationStockServer(sb, WAREHOUSE_FACTORY_LOCATION_ID);
  }

  for (const row of usageRows) {
    const { error: uErr } = await sb.from(USAGE).insert({
      id: newUuid(),
      run_id: run.id,
      material_assembly_id: row.material_assembly_id,
      warehouse_location_id: row.warehouse_location_id,
      quantity: row.quantity,
      uom: row.uom,
      created_at: now,
    });
    if (uErr) throw new Error(uErr.message || 'Failed to record material usage');
  }

  return {
    run_id: run.id,
    material_assembly_id: materialAssemblyId,
    lines: usageRows.length,
  };
}
