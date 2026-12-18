import { newUuid } from './uuid.js';
import {
  applyPartialLineProgressPatch,
  allQuoteLinesFullyCompleted,
  lineRemainingQty,
  lineProgressEntry,
  quoteLineHandedOffQty,
  quoteLineOrderedQty,
} from '../../src/utils/quoteProductionLineProgress.js';
import { quoteLineFloor2AssemblyId } from '../../src/utils/quoteProductionLineSet.js';
import { buildProductionLineSummaryRow } from '../../src/utils/quoteProductionItemFields.js';
import {
  filterLinesForProductionLineSet,
  normalizeProductionLineSet,
} from '../../src/utils/quoteProductionLineSet.js';
import {
  DELIVERY_ADMIN_KIND,
  DELIVERY_ADMIN_STAGE,
} from '../../src/utils/warehouseDeliveryAdminQueue.js';
import { getQuoteProductionRouting } from './quoteProductionRouting.js';
import { shouldCreditCustomerTempStock } from './customerOrderFloor1Temp.js';

const ROUTING = 'quote_production_routing';
const RUNS = 'carpentry_production_runs';

async function loadQuoteItems(sb, quoteId) {
  const { data, error } = await sb
    .from('quotation_items')
    .select('*')
    .eq('quotation_id', String(quoteId))
    .order('sort_order');
  if (error) throw new Error(error.message || 'Failed to load quote lines');
  return data || [];
}

function findQuoteLine(items, itemId) {
  const id = String(itemId || '').trim();
  return (items || []).find((it) => String(it.id) === id) || null;
}

async function findActiveQuoteRun(sb, quoteId, productionLineSet = null) {
  const { findActiveQuoteRun: findRun } = await import('./quoteProductionRouting.js');
  return findRun(sb, quoteId, productionLineSet);
}

/** Mark qty ready on one line; does not end order timer or routing.completed_at. */
export async function markQuoteLinePartialReady(sb, {
  quoteId,
  route,
  itemId,
  readyQty,
  userId = null,
  producedBy = '',
  productionLineSet = null,
} = {}) {
  const qid = String(quoteId || '').trim();
  const normalizedRoute = String(route || '').trim().toLowerCase();
  if (!qid || !itemId) throw new Error('quote_id and item_id required');

  const routing = await getQuoteProductionRouting(sb, qid);
  if (!routing?.sent_to_production_at) throw new Error('Quote has not been sent to production');
  if (routing.route !== normalizedRoute) throw new Error('Quote route mismatch');
  if (routing.completed_at) throw new Error('Quote production already completed');

  const { ensureActiveQuoteRun } = await import('./quoteProductionRouting.js');
  await ensureActiveQuoteRun(sb, {
    quoteId: qid,
    route: normalizedRoute,
    userId,
    productionLineSet,
  });

  const items = await loadQuoteItems(sb, qid);
  const raw = findQuoteLine(items, itemId);
  if (!raw) throw new Error('Quote line not found');

  const meta = routing.metadata && typeof routing.metadata === 'object' ? { ...routing.metadata } : {};
  const summary = buildProductionLineSummaryRow(raw, meta);
  const remaining = lineRemainingQty(summary, meta);
  let add = Math.max(1, Math.floor(Number(readyQty) || 0));
  if (normalizedRoute === 'carpentry') {
    add = Math.min(1, add);
  }
  if (add > remaining) {
    throw new Error(`Only ${remaining} remaining on this line.`);
  }

  const requestedReadyQty = add;
  const { deductFloor2ForQuoteLineReady } = await import('./quoteProductionFloor2LineDeduct.js');
  const floor2 = await deductFloor2ForQuoteLineReady(sb, summary, add);
  const floor2QtyCapped = floor2.deducted > 0 && floor2.ready_qty < requestedReadyQty;
  if (floor2.ready_qty < add) add = floor2.ready_qty;

  if (!meta.line_progress?.[String(itemId)]?.ordered_qty) {
    const seeded = meta.line_progress && typeof meta.line_progress === 'object'
      ? { ...meta.line_progress }
      : {};
    const id = String(itemId);
    seeded[id] = {
      ...(seeded[id] || {}),
      ordered_qty: quoteLineOrderedQty(summary),
      completed_qty: Math.max(0, Number(seeded[id]?.completed_qty) || 0),
      slices: Array.isArray(seeded[id]?.slices) ? seeded[id].slices : [],
    };
    meta.line_progress = seeded;
  }
  const progressPatch = applyPartialLineProgressPatch(meta, itemId, add, { userId });

  const now = new Date().toISOString();
  const { error: upErr } = await sb.from(ROUTING).update({
    metadata: progressPatch,
    updated_at: now,
  }).eq('quote_id', qid);
  if (upErr) throw new Error(upErr.message || 'Failed to save line progress');

  const lines = items.map((it) => buildProductionLineSummaryRow(it, progressPatch));
  if (normalizedRoute === 'upholstery' || normalizedRoute === 'carpentry') {
    try {
      const summary = lines.find((ln) => String(ln.id) === String(itemId)) || {};
      const remaining = lineRemainingQty(summary, progressPatch);
      const orderDone = allQuoteLinesFullyCompleted(lines, progressPatch);
      const payload = {
        kind: 'orderComplete',
        producedBy,
        customerName: progressPatch.customer_name,
        customerPhone: progressPatch.customer_phone,
        status: orderDone ? 'Completed' : 'Partial',
        products: [{
          name: String(summary.name || 'Product').trim(),
          qty: add,
          remainingQty: remaining,
        }],
      };
      if (normalizedRoute === 'upholstery') {
        const { queueUpholsteryProductionWhatsApp, hassanOrderSourceFromMeta } = await import(
          './upholsteryProductionWhatsAppNotify.js'
        );
        queueUpholsteryProductionWhatsApp({
          ...payload,
          orderSource: hassanOrderSourceFromMeta(progressPatch),
        });
      } else {
        const { queueCarpentryProductionWhatsApp, hassanOrderSourceFromMeta } = await import(
          './carpentryProductionWhatsAppNotify.js'
        );
        queueCarpentryProductionWhatsApp({
          ...payload,
          orderSource: hassanOrderSourceFromMeta(progressPatch),
        });
      }
    } catch (waErr) {
      console.warn('[quote-line-ready] WhatsApp notify failed:', waErr?.message || waErr);
    }
  }
  return {
    quote_id: qid,
    item_id: String(itemId),
    ready_qty: add,
    requested_ready_qty: requestedReadyQty,
    floor2_qty_capped: floor2QtyCapped,
    floor2_deducted: Math.max(0, Number(floor2.deducted) || 0),
    lines,
    line_progress: progressPatch.line_progress,
  };
}

/** Set absolute completed qty on a line; can reduce only undispatched units (restores Floor 2 WIP). */
export async function setQuoteLineCompletedCount(sb, {
  quoteId,
  route,
  itemId,
  completedQty,
  userId = null,
  productionLineSet = null,
} = {}) {
  const qid = String(quoteId || '').trim();
  const normalizedRoute = String(route || '').trim().toLowerCase();
  const iid = String(itemId || '').trim();
  if (!qid || !iid) throw new Error('quote_id and item_id required');

  const routing = await getQuoteProductionRouting(sb, qid);
  if (!routing?.sent_to_production_at) throw new Error('Quote has not been sent to production');
  if (routing.route !== normalizedRoute) throw new Error('Quote route mismatch');
  if (routing.completed_at) throw new Error('Quote production already completed');

  const { ensureActiveQuoteRun } = await import('./quoteProductionRouting.js');
  await ensureActiveQuoteRun(sb, {
    quoteId: qid,
    route: normalizedRoute,
    userId,
    productionLineSet,
  });

  const items = await loadQuoteItems(sb, qid);
  const raw = findQuoteLine(items, itemId);
  if (!raw) throw new Error('Quote line not found');

  const meta = routing.metadata && typeof routing.metadata === 'object' ? { ...routing.metadata } : {};
  const summary = buildProductionLineSummaryRow(raw, meta);
  const ordered = quoteLineOrderedQty(summary);
  const target = Math.max(0, Math.min(ordered, Math.floor(Number(completedQty) || 0)));

  const entry = lineProgressEntry(meta, iid) || {};
  const current = Math.max(0, Number(entry.completed_qty) || 0);
  if (target === current) {
    return { quote_id: qid, item_id: iid, completed_qty: current, changed: false };
  }
  if (target > current) {
    return markQuoteLinePartialReady(sb, {
      quoteId: qid,
      route: normalizedRoute,
      itemId: iid,
      readyQty: target - current,
      userId,
      productionLineSet,
    });
  }

  const handed = quoteLineHandedOffQty(summary, meta);
  if (target < handed) {
    throw new Error(
      `Cannot set completed qty below ${handed} — those units were already sent to painting, delivery, or Floor 2.`,
    );
  }

  let toRemove = current - target;
  const slices = Array.isArray(entry.slices) ? [...entry.slices] : [];
  const keptRev = [];
  let floor2Restore = 0;
  for (let i = slices.length - 1; i >= 0; i -= 1) {
    const slice = slices[i];
    const disposition = String(slice?.disposition || '').trim();
    const q = Math.max(1, Math.floor(Number(slice?.qty) || 0));
    if (toRemove > 0 && !disposition) {
      if (toRemove >= q) {
        toRemove -= q;
        floor2Restore += q;
        continue;
      }
      throw new Error('Cannot partially undo this ready batch — set completed qty to 0 or contact support.');
    }
    keptRev.push(slice);
  }
  if (toRemove > 0) {
    throw new Error('Cannot reduce completed qty — remove handoff destinations first or contact support.');
  }
  const newSlices = keptRev.reverse();
  const now = new Date().toISOString();
  const map = { ...(meta.line_progress || {}) };
  map[iid] = {
    ...entry,
    ordered_qty: Math.max(ordered, Number(entry.ordered_qty) || ordered),
    completed_qty: target,
    slices: newSlices,
    updated_at: now,
    reverted_by: userId || null,
    reverted_at: now,
  };
  const progressPatch = { ...meta, line_progress: map };

  if (floor2Restore > 0) {
    const assemblyId = quoteLineFloor2AssemblyId(raw) || run?.assembly_id || meta.primary_assembly_id;
    if (assemblyId) {
      const { creditFloor2ForQuoteLineHandoff } = await import('./quoteProductionFloor2LineDeduct.js');
      await creditFloor2ForQuoteLineHandoff(sb, assemblyId, floor2Restore);
    }
  }

  const { error: upErr } = await sb.from(ROUTING).update({
    metadata: progressPatch,
    updated_at: now,
  }).eq('quote_id', qid);
  if (upErr) throw new Error(upErr.message || 'Failed to save line progress');

  const lines = items.map((it) => buildProductionLineSummaryRow(it, progressPatch));
  return {
    quote_id: qid,
    item_id: iid,
    completed_qty: target,
    changed: true,
    floor2_restored: floor2Restore,
    lines,
    line_progress: progressPatch.line_progress,
  };
}

function appendPartialDeliveryHold(meta, patch) {
  const list = Array.isArray(meta.partial_delivery_holds) ? [...meta.partial_delivery_holds] : [];
  list.push(patch);
  return { ...meta, partial_delivery_holds: list };
}

async function completeQuoteOrderIfAllLinesDone(sb, {
  quoteId,
  userId,
  destination,
  metadata,
}) {
  const items = await loadQuoteItems(sb, quoteId);
  const lines = items.map((it) => buildProductionLineSummaryRow(it, metadata));
  if (!allQuoteLinesFullyCompleted(lines, metadata)) {
    return null;
  }
  const routing = await getQuoteProductionRouting(sb, quoteId);
  if (routing?.completed_at) {
    return { already_completed: true, quote_id: quoteId };
  }
  const { ensureActiveQuoteRun, completeQuoteProductionOrder } = await import('./quoteProductionRouting.js');
  await ensureActiveQuoteRun(sb, {
    quoteId,
    route: routing?.route,
    userId,
  });
  return completeQuoteProductionOrder(sb, {
    quoteId,
    userId,
    destination: destination === 'floor1' ? 'floor1' : 'delivery',
  });
}

function tagLastLineSliceDisposition(meta, itemId, disposition) {
  const id = String(itemId || '').trim();
  const next = meta && typeof meta === 'object' ? { ...meta } : {};
  const map = { ...(next.line_progress || {}) };
  const entry = map[id] && typeof map[id] === 'object' ? { ...map[id] } : null;
  if (!entry) return next;
  const slices = Array.isArray(entry.slices) ? [...entry.slices] : [];
  if (!slices.length) return next;
  const now = new Date().toISOString();
  slices[slices.length - 1] = {
    ...slices[slices.length - 1],
    disposition: String(disposition || '').trim(),
    handoff_at: now,
  };
  map[id] = { ...entry, slices, updated_at: now };
  return { ...next, line_progress: map };
}

/** User chose Floor 1 storage for a slice already recorded in line_progress. */
export async function handoffQuoteLinePartialToFloor1(sb, {
  quoteId,
  route,
  itemId,
  qty = null,
  userId = null,
} = {}) {
  const qid = String(quoteId || '').trim();
  const normalizedRoute = String(route || '').trim().toLowerCase();
  const { assertProductionHandoffTargetAllowed } = await import('../../src/utils/productionFinishDestination.js');
  assertProductionHandoffTargetAllowed(normalizedRoute, 'floor1');
  const routing = await getQuoteProductionRouting(sb, qid);
  if (!routing) throw new Error('Quote routing not found');

  const meta = routing.metadata && typeof routing.metadata === 'object' ? { ...routing.metadata } : {};
  const entry = meta.line_progress?.[String(itemId)];
  if (!entry) throw new Error('No completed qty on this line yet');

  const sliceQty = qty != null
    ? Math.max(1, Math.floor(Number(qty)))
    : Math.max(1, Number(entry.slices?.[entry.slices.length - 1]?.qty) || 0);

  const { ensureActiveQuoteRun } = await import('./quoteProductionRouting.js');
  const floor1Run = await ensureActiveQuoteRun(sb, {
    quoteId: qid,
    route: normalizedRoute,
    userId,
  });

  let nextMeta = tagLastLineSliceDisposition(meta, itemId, 'floor1');
  const now = new Date().toISOString();

  const orderComplete = await completeQuoteOrderIfAllLinesDone(sb, {
    quoteId: qid,
    userId,
    destination: 'floor1',
    metadata: nextMeta,
  });
  if (orderComplete) {
    const { error } = await sb.from(ROUTING).update({
      metadata: nextMeta,
      updated_at: now,
    }).eq('quote_id', qid);
    if (error) throw new Error(error.message || 'Failed to save Floor 1 handoff');
    return {
      metadata: nextMeta,
      order_completed: true,
      ...orderComplete,
    };
  }

  const items = await loadQuoteItems(sb, qid);
  const raw = findQuoteLine(items, itemId);
  const summary = raw ? buildProductionLineSummaryRow(raw, meta) : null;
  const lineName = String(summary?.name || '').trim();
  const slice = entry.slices?.[entry.slices.length - 1];
  const sliceKey = slice?.completed_at || now;
  const dept = String(route || routing.route || 'upholstery').toLowerCase();
  const linkedAssembly = floor1Run?.assembly_id || meta.primary_assembly_id || null;
  const isCustomerOrder = shouldCreditCustomerTempStock(meta, linkedAssembly);

  if (isCustomerOrder) {
    const { creditCustomerOrderTempFloor1 } = await import('./customerOrderFloor1Temp.js');
    const { data: quoteRow } = await sb.from('quotations').select('quote_number').eq('id', qid).maybeSingle();
    const temp = await creditCustomerOrderTempFloor1(sb, {
      quoteId: qid,
      quoteNumber: quoteRow?.quote_number || meta.quote_number,
      name: lineName || meta.quote_number || 'Customer order',
      qty: sliceQty,
      customerName: meta.customer_name,
      customerPhone: meta.customer_phone,
      quotationItemId: String(itemId),
      quoteProductId: summary?.quote_product_id,
      printedBy: 'Floor 1 stock',
      originDepartment: dept,
      idempotencyKey: `temp_floor1:partial:${qid}:${itemId}:${sliceKey}:${sliceQty}`,
      routingMetadata: nextMeta,
    });
    const ledgerMeta = temp.ledger_metadata && typeof temp.ledger_metadata === 'object'
      ? temp.ledger_metadata
      : nextMeta;
    const receipts = Array.isArray(ledgerMeta.partial_floor1_receipts) ? [...ledgerMeta.partial_floor1_receipts] : [];
    receipts.push({
      id: newUuid(),
      quote_id: qid,
      item_id: String(itemId),
      quantity: sliceQty,
      assembly_id: String(temp.assembly_id),
      registered_at: now,
      by: userId || null,
      pending_approval: false,
      customer_temp_floor1: true,
      department: dept,
    });
    ledgerMeta.partial_floor1_receipts = receipts;
    ledgerMeta.floor1_temp_assembly_id = temp.assembly_id;
    ledgerMeta.floor1_credited = true;
    ledgerMeta.floor1_awaiting_hassan = false;
    ledgerMeta.pending_floor1_credit = null;
    const { error } = await sb.from(ROUTING).update({
      metadata: ledgerMeta,
      updated_at: now,
    }).eq('quote_id', qid);
    if (error) throw new Error(error.message || 'Failed to save Floor 1 handoff');
    return {
      metadata: ledgerMeta,
      floor1_credited: true,
      quantity: sliceQty,
      temp_assembly_id: temp.assembly_id,
      label_job_id: temp.label_job_id,
      order_completed: false,
    };
  }

  let labelLedgerMeta = nextMeta;
  try {
    const { printQuoteOrderLineLabels } = await import('./quoteProductionRouting.js');
    const printed = await printQuoteOrderLineLabels(sb, {
      lines: [{
        ...raw,
        name: lineName,
        quantity: sliceQty,
      }],
      quoteNumber: meta.quote_number,
      customerName: meta.customer_name,
      customerPhone: meta.customer_phone,
      qtyFallback: sliceQty,
      printedBy: 'Floor 1 stock',
      destination: 'floor1',
      customerOrder: false,
      showroomOrder: meta.showroom_order === true,
      quoteId: qid,
      originDepartment: dept,
      idempotencyKeyPrefix: `partial_floor1:${qid}:${itemId}:${sliceKey}:${sliceQty}`,
      routingMetadata: nextMeta,
    });
    if (printed?.ledger_metadata) labelLedgerMeta = printed.ledger_metadata;
  } catch (labelErr) {
    console.warn('[handoffQuoteLinePartialToFloor1] label print failed:', labelErr?.message || labelErr);
  }

  let assemblyId = floor1Run?.assembly_id || meta.primary_assembly_id || null;
  if (!assemblyId) {
    const { creditCustomerOrderTempFloor1 } = await import('./customerOrderFloor1Temp.js');
    const { data: quoteRow } = await sb.from('quotations').select('quote_number').eq('id', qid).maybeSingle();
    const temp = await creditCustomerOrderTempFloor1(sb, {
      quoteId: qid,
      quoteNumber: quoteRow?.quote_number || meta.quote_number,
      name: lineName || meta.quote_number || 'Customer order',
      qty: sliceQty,
      customerName: meta.customer_name,
      customerPhone: meta.customer_phone,
      quotationItemId: String(itemId),
      quoteProductId: summary?.quote_product_id,
      printedBy: 'Floor 1 stock',
      originDepartment: dept,
      idempotencyKey: `temp_floor1:partial_fallback:${qid}:${itemId}:${sliceKey}:${sliceQty}`,
      routingMetadata: nextMeta,
    });
    assemblyId = temp.assembly_id;
  }

  nextMeta = {
    ...labelLedgerMeta,
    ...nextMeta,
    label_print_ledger: labelLedgerMeta.label_print_ledger || nextMeta.label_print_ledger,
  };
  const { buildPendingFloor1Credit } = await import('./floor1CreditApproval.js');
  nextMeta.pending_floor1_credit = buildPendingFloor1Credit({
    assemblyId,
    qty: sliceQty,
    requestedBy: userId,
    source: 'quote_partial',
  });
  nextMeta.floor1_awaiting_hassan = true;
  const receipts = Array.isArray(nextMeta.partial_floor1_receipts) ? [...nextMeta.partial_floor1_receipts] : [];
  receipts.push({
    id: newUuid(),
    quote_id: qid,
    item_id: String(itemId),
    quantity: sliceQty,
    assembly_id: String(assemblyId),
    registered_at: now,
    by: userId || null,
    pending_approval: true,
    department: String(route || routing.route || 'upholstery').toLowerCase(),
  });
  nextMeta.partial_floor1_receipts = receipts;

  const { error } = await sb.from(ROUTING).update({
    metadata: nextMeta,
    updated_at: now,
  }).eq('quote_id', qid);
  if (error) throw new Error(error.message || 'Failed to save Floor 1 handoff');

  return { metadata: nextMeta, floor1_credited: false, floor1_pending_approval: true, quantity: sliceQty, order_completed: false };
}

/** User chose delivery for a slice already recorded in line_progress. */
export async function handoffQuoteLinePartialToDelivery(sb, {
  quoteId,
  route,
  itemId,
  qty = null,
  userId = null,
} = {}) {
  const qid = String(quoteId || '').trim();
  const normalizedRoute = String(route || '').trim().toLowerCase();
  const { assertProductionHandoffTargetAllowed } = await import('../../src/utils/productionFinishDestination.js');
  assertProductionHandoffTargetAllowed(normalizedRoute, 'delivery');
  const routing = await getQuoteProductionRouting(sb, qid);
  if (!routing) throw new Error('Quote routing not found');

  const meta = routing.metadata && typeof routing.metadata === 'object' ? { ...routing.metadata } : {};
  const entry = meta.line_progress?.[String(itemId)];
  if (!entry) throw new Error('No completed qty on this line yet');

  const sliceQty = qty != null
    ? Math.max(1, Math.floor(Number(qty)))
    : Math.max(1, Number(entry.slices?.[entry.slices.length - 1]?.qty) || 0);

  const items = await loadQuoteItems(sb, qid);
  const raw = findQuoteLine(items, itemId);
  const summary = buildProductionLineSummaryRow(raw, meta);
  const name = String(summary?.name || '').trim();
  const { data: quoteRow } = await sb.from('quotations').select('quote_number').eq('id', qid).maybeSingle();

  const nextMetaTagged = tagLastLineSliceDisposition(meta, itemId, 'delivery');
  const now = new Date().toISOString();

  const orderComplete = await completeQuoteOrderIfAllLinesDone(sb, {
    quoteId: qid,
    userId,
    destination: 'delivery',
    metadata: nextMetaTagged,
  });
  if (orderComplete) {
    const { error } = await sb.from(ROUTING).update({
      metadata: nextMetaTagged,
      updated_at: now,
    }).eq('quote_id', qid);
    if (error) throw new Error(error.message || 'Failed to save delivery handoff');
    return {
      metadata: nextMetaTagged,
      order_completed: true,
      ...orderComplete,
    };
  }

  const { ensureActiveQuoteRun } = await import('./quoteProductionRouting.js');
  const run = await ensureActiveQuoteRun(sb, {
    quoteId: qid,
    route: normalizedRoute,
    userId,
  });
  let assemblyId = run?.assembly_id || meta.primary_assembly_id || meta.floor1_temp_assembly_id || null;
  let tempSku = String(meta.floor1_temp_family_sku || '').trim();
  if (shouldCreditCustomerTempStock(meta, assemblyId)) {
    const { creditCustomerOrderTempFloor1 } = await import('./customerOrderFloor1Temp.js');
    const temp = await creditCustomerOrderTempFloor1(sb, {
      quoteId: qid,
      quoteNumber: quoteRow?.quote_number || meta.quote_number,
      name: name || meta.quote_number || 'Customer order',
      qty: sliceQty,
      customerName: meta.customer_name,
      customerPhone: meta.customer_phone,
      quotationItemId: String(itemId),
      quoteProductId: summary?.quote_product_id,
      printedBy: 'Delivery queue',
      originDepartment: String(route || routing.route || 'upholstery').toLowerCase(),
      idempotencyKey: `temp_floor1:partial_delivery:${qid}:${itemId}:${sliceQty}`,
      routingMetadata: nextMetaTagged,
      printLabels: false,
    });
    assemblyId = temp.assembly_id;
    tempSku = String(temp.family_sku || '').trim();
    if (run?.id) {
      await sb.from('carpentry_production_runs').update({
        assembly_id: assemblyId,
        updated_at: now,
      }).eq('id', run.id);
    }
    nextMetaTagged.floor1_temp_assembly_id = assemblyId;
    nextMetaTagged.floor1_temp_family_sku = tempSku;
    nextMetaTagged.customer_order_temp_floor1 = true;
    if (temp.ledger_metadata && typeof temp.ledger_metadata === 'object') {
      Object.assign(nextMetaTagged, {
        label_print_ledger: temp.ledger_metadata.label_print_ledger || nextMetaTagged.label_print_ledger,
      });
    }
  }
  if (!assemblyId) {
    const { creditCustomerOrderTempFloor1 } = await import('./customerOrderFloor1Temp.js');
    const temp = await creditCustomerOrderTempFloor1(sb, {
      quoteId: qid,
      quoteNumber: quoteRow?.quote_number || meta.quote_number,
      name: name || meta.quote_number || 'Customer order',
      qty: sliceQty,
      customerName: meta.customer_name,
      customerPhone: meta.customer_phone,
      quotationItemId: String(itemId),
      quoteProductId: summary?.quote_product_id,
      printedBy: 'Delivery queue',
      originDepartment: String(route || routing.route || 'upholstery').toLowerCase(),
      idempotencyKey: `temp_floor1:partial_delivery_fallback:${qid}:${itemId}:${sliceQty}`,
      routingMetadata: nextMetaTagged,
      printLabels: false,
    });
    assemblyId = temp.assembly_id;
    tempSku = String(temp.family_sku || '').trim();
  }

  const holdId = newUuid();
  const orderedQty = quoteLineOrderedQty(summary);
  const hold = {
    id: holdId,
    quote_id: qid,
    quote_number: quoteRow?.quote_number || null,
    item_id: String(itemId),
    line_name: name,
    quantity: sliceQty,
    ordered_qty: orderedQty,
    department: String(route || routing.route || 'upholstery').toLowerCase(),
    assembly_id: String(assemblyId),
    registered_at: now,
    stage: DELIVERY_ADMIN_STAGE.AWAITING_DRIVER,
    kind: DELIVERY_ADMIN_KIND.ORDER,
    partial: true,
    customer_name: String(meta.customer_name || '').trim() || null,
    customer_phone: String(meta.customer_phone || '').trim() || null,
    showroom_order: meta.showroom_order === true,
    by: userId || null,
  };

  let nextMeta = appendPartialDeliveryHold(nextMetaTagged, hold);

  try {
    const { printQuoteOrderLineLabels } = await import('./quoteProductionRouting.js');
    const slice = entry.slices?.[entry.slices.length - 1];
    const sliceKey = slice?.completed_at || now;
    const printed = await printQuoteOrderLineLabels(sb, {
      lines: [{
        ...raw,
        name,
        quantity: sliceQty,
        sku: tempSku,
        family_sku: tempSku,
      }],
      quoteNumber: quoteRow?.quote_number || meta.quote_number,
      customerName: meta.customer_name,
      customerPhone: meta.customer_phone,
      qtyFallback: sliceQty,
      printedBy: 'Production complete',
      destination: 'delivery',
      customerOrder: meta.customer_order === true,
      showroomOrder: meta.showroom_order === true,
      quoteId: qid,
      originDepartment: String(route || routing.route || 'upholstery').toLowerCase(),
      idempotencyKeyPrefix: `partial_delivery:${qid}:${itemId}:${sliceKey}:${sliceQty}`,
      routingMetadata: nextMeta,
    });
    if (printed?.ledger_metadata) nextMeta = printed.ledger_metadata;
  } catch (labelErr) {
    console.warn('[handoffQuoteLinePartialToDelivery] label print failed:', labelErr?.message || labelErr);
  }

  const { error } = await sb.from(ROUTING).update({
    metadata: nextMeta,
    updated_at: now,
  }).eq('quote_id', qid);
  if (error) throw new Error(error.message || 'Failed to register partial delivery');

  try {
    const { notifyDeliveryOrderReadyForDriver } = await import('./productionExpoPush.js');
    await notifyDeliveryOrderReadyForDriver({
      assemblyName: `${name} × ${sliceQty}`,
      qty: sliceQty,
      department: hold.department,
      jobId: qid,
      quoteNumber: hold.quote_number,
    });
  } catch {
    // optional push
  }

  return { hold, metadata: nextMeta, order_completed: false };
}

export async function handoffQuoteLinePartialToPainting(sb, {
  quoteId,
  itemId,
  qty = null,
  userId = null,
  productionLineSet = null,
} = {}) {
  const qid = String(quoteId || '').trim();
  const { assertProductionHandoffTargetAllowed } = await import('../../src/utils/productionFinishDestination.js');
  assertProductionHandoffTargetAllowed('carpentry', 'painting');
  const routing = await getQuoteProductionRouting(sb, qid);
  if (!routing) throw new Error('Quote routing not found');
  const meta = routing.metadata && typeof routing.metadata === 'object' ? { ...routing.metadata } : {};
  const entry = meta.line_progress?.[String(itemId)];
  if (!entry) throw new Error('No completed qty on this line yet');
  const sliceQty = qty != null
    ? Math.max(1, Math.floor(Number(qty)))
    : Math.max(1, Number(entry.slices?.[entry.slices.length - 1]?.qty) || 0);
  const nextMeta = tagLastLineSliceDisposition(meta, itemId, 'painting');
  const now = new Date().toISOString();

  const { sendPartialCarpentryQuoteLineToPainting } = await import('./paintingProductionJobs.js');
  const painted = await sendPartialCarpentryQuoteLineToPainting(sb, {
    quoteId: qid,
    itemId,
    productQty: sliceQty,
    userId,
    productionLineSet,
  });

  const { error } = await sb.from(ROUTING).update({
    metadata: nextMeta,
    updated_at: now,
  }).eq('quote_id', qid);
  if (error) throw new Error(error.message || 'Failed to save painting handoff');

  return { ...painted, metadata: nextMeta };
}

function sliceDispositionForFinishDest(destination) {
  const dest = String(destination || '').trim().toLowerCase();
  if (dest === 'floor1' || dest === 'painting' || dest === 'delivery' || dest === 'floor2' || dest === 'labels') {
    return dest;
  }
  return 'delivery';
}

/**
 * End-order with no completed qty: treat remaining units as the full line qty
 * instead of locking the card at 0/x and skipping delivery.
 */
export async function fillUnspecifiedQuoteLineQtyOnEnd(sb, quoteId, {
  productionLineSet = null,
  userId = null,
  destination = 'delivery',
} = {}) {
  const qid = String(quoteId || '').trim();
  if (!qid) throw new Error('quote_id required');
  const routing = await getQuoteProductionRouting(sb, qid);
  if (!routing) throw new Error('Quote routing not found');
  const items = await loadQuoteItems(sb, qid);
  let meta = routing.metadata && typeof routing.metadata === 'object' ? { ...routing.metadata } : {};
  let lines = items.map((it) => buildProductionLineSummaryRow(it, meta));
  const lineSet = normalizeProductionLineSet(productionLineSet);
  if (lineSet) lines = filterLinesForProductionLineSet(lines, lineSet);
  if (!lines.length) return meta;
  const disposition = sliceDispositionForFinishDest(destination);
  let changed = false;
  for (const line of lines) {
    const remaining = lineRemainingQty(line, meta);
    if (remaining <= 0) continue;
    const id = String(line?.id || '').trim();
    if (!id) continue;
    meta = applyPartialLineProgressPatch(meta, id, remaining, { userId });
    meta = tagLastLineSliceDisposition(meta, id, disposition);
    changed = true;
  }
  if (!changed) return meta;
  const now = new Date().toISOString();
  const { error } = await sb.from(ROUTING).update({
    metadata: meta,
    updated_at: now,
  }).eq('quote_id', qid);
  if (error) throw new Error(error.message || 'Failed to fill remaining quote qty');
  return meta;
}

export async function assertQuoteReadyForFullComplete(sb, quoteId, { productionLineSet = null } = {}) {
  const routing = await getQuoteProductionRouting(sb, quoteId);
  const meta = routing?.metadata || {};
  const items = await loadQuoteItems(sb, quoteId);
  let lines = items.map((it) => buildProductionLineSummaryRow(it, meta));
  const lineSet = normalizeProductionLineSet(productionLineSet);
  if (lineSet) lines = filterLinesForProductionLineSet(lines, lineSet);
  if (!lines.length) return;
  if (!allQuoteLinesFullyCompleted(lines, meta)) {
    const pending = lines
      .filter((l) => lineRemainingQty(l, meta) > 0)
      .map((l) => `${l.name} (${lineRemainingQty(l, meta)} left)`)
      .join(', ');
    throw new Error(`Complete all lines before ending the order${pending ? `: ${pending}` : '.'}`);
  }
}