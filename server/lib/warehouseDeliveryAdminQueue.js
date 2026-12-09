import {
  DELIVERY_ADMIN_KIND,
  DELIVERY_ADMIN_STAGE,
  parseWarehouseReturnMetadata,
  repairEligibleForMobileDeliveryQueue,
} from '../../src/utils/warehouseDeliveryAdminQueue.js';
import { WAREHOUSE_RETURN_STATUSES } from '../../src/utils/warehouseReturnOrder.js';
import { loadQuoteOrderDisplayLines, loadQuoteOrderDisplayLinesByIds } from './quoteOrderDisplayName.js';
import { quoteLineOrderDisplayName } from '../../src/utils/quoteProductionItemFields.js';
import {
  assertHassanQuoteDeliveryQueueReady,
  hassanDeliveryQuoteOrderRowComplete,
} from '../../src/utils/hassanOrderProductionSend.js';
import {
  WAREHOUSE_FROM_LOCATION_ID,
  WAREHOUSE_TO_LOCATION_ID,
  deliveryEntrySentToCustomer,
  deliveryEntrySkipKitweRetailCatalog,
} from '../../src/utils/warehouseDelivery.js';
import {
  HANDOFF_EVENT,
  appendHandoffTrail,
  reconstructHandoffTrail,
} from '../../src/utils/jobHandoffTrail.js';

async function returnStockMutations() {
  return import('./warehouseReturnStock.js');
}

const RETURNS = 'warehouse_return_orders';
const CARPENTRY_JOBS = 'carpentry_production_jobs';
const UPHOLSTERY_JOBS = 'upholstery_production_jobs';
const PAINTING_JOBS = 'painting_production_jobs';
const QUOTE_ROUTING = 'quote_production_routing';
const ASSEMBLIES = 'warehouse_assemblies';

function nowIso(now = new Date()) {
  return now instanceof Date ? now.toISOString() : String(now || new Date().toISOString());
}

function buildAdminPatch(kind, stage, extra = {}) {
  return {
    delivery_admin: {
      kind,
      stage,
      updated_at: nowIso(),
      ...extra,
    },
  };
}

async function resolveQueuedByAlias(userId) {
  const uid = String(userId || '').trim();
  if (!uid) return '';
  try {
    const { getLoginAccessRecord } = await import('./loginAccess.js');
    const { resolveWarehouseMobileDisplayName } = await import('../../src/utils/warehouseMobileDisplayName.js');
    const record = await getLoginAccessRecord(uid);
    return String(resolveWarehouseMobileDisplayName({ id: uid }, record) || '').trim();
  } catch {
    return '';
  }
}

export function readDeliveryQueuedByAlias(meta, job = null) {
  const parsed = meta && typeof meta === 'object' ? meta : {};
  const admin = parsed.delivery_admin && typeof parsed.delivery_admin === 'object'
    ? parsed.delivery_admin
    : {};
  return String(
    admin.queued_by_alias
    || parsed.delivery_queued_by_alias
    || parsed.sent_by_name
    || job?.sent_by_alias
    || '',
  ).trim() || null;
}

/** Workshop repair timer stopped — register for Delivery app / admin (no warehouse floors). */
export async function markRepairWorkCompleteAwaitingDriver(sb, row, { now = new Date().toISOString() } = {}) {
  const prevMeta = row?.metadata || {};
  return {
    ...prevMeta,
    ...buildAdminPatch(DELIVERY_ADMIN_KIND.REPAIR, DELIVERY_ADMIN_STAGE.AWAITING_DRIVER, {
      registered_at: now,
      return_order_id: String(row.id),
      return_number: row.return_number || null,
      assembly_id: row.assembly_id,
      assembly_name: row.assembly_name,
      quantity: Math.max(1, Number(row.quantity) || 1),
    }),
    ready_for_delivery_app: true,
    floor2_repair_staged_at: null,
    floor1_awaiting_hassan: false,
    factory_stock_added_at: null,
  };
}

function emptyQuoteCustomer() {
  return {
    customer_name: null,
    customer_phone: null,
    customer_order: false,
    showroom_order: false,
    quote_number: null,
  };
}

function quoteIdFromJobFields(job, meta = null) {
  const parsed = meta || parseRowMetadata(job?.metadata);
  const admin = parsed.delivery_admin || {};
  return String(
    job?.quote_id
    || job?.carpentry_quote_id
    || admin.quote_id
    || parsed.quote_id
    || parsed.carpentry_quote_id
    || '',
  ).trim();
}

async function loadCustomerContactById(sb, customerId) {
  const cid = String(customerId || '').trim();
  if (!cid) return { name: null, phone: null };
  const { data: cust } = await sb.from('customers').select('name, phone').eq('id', cid).maybeSingle();
  if (cust?.name) {
    return { name: String(cust.name).trim() || null, phone: String(cust.phone || '').trim() || null };
  }
  const { data: qc } = await sb.from('quote_customers').select('name, phone').eq('id', cid).maybeSingle();
  return {
    name: String(qc?.name || '').trim() || null,
    phone: String(qc?.phone || '').trim() || null,
  };
}

async function resolveQuoteOrderCustomer(sb, quoteId) {
  const qid = String(quoteId || '').trim();
  if (!qid) return emptyQuoteCustomer();
  const [{ data: routing }, { data: quote }] = await Promise.all([
    sb.from(QUOTE_ROUTING).select('metadata').eq('quote_id', qid).maybeSingle(),
    sb.from('quotations').select('id, quote_number, customer_id').eq('id', qid).maybeSingle(),
  ]);
  const routingMeta = routing?.metadata || {};
  const showroom_order = routingMeta.showroom_order === true;
  let customer_name = String(routingMeta.customer_name || '').trim() || null;
  let customer_phone = String(routingMeta.customer_phone || '').trim() || null;
  if ((!customer_name || !customer_phone) && quote?.customer_id) {
    const contact = await loadCustomerContactById(sb, quote.customer_id);
    customer_name = customer_name || contact.name;
    customer_phone = customer_phone || contact.phone;
  }
  const quoteNumber = routingMeta.quote_number ?? quote?.quote_number;
  return {
    customer_name,
    customer_phone,
    customer_order: !showroom_order && Boolean(customer_name),
    showroom_order,
    quote_number: quoteNumber != null && String(quoteNumber).trim() ? String(quoteNumber).trim() : null,
  };
}

function routingAlreadyLeftDriverQueue(meta) {
  const stage = String(meta?.delivery_admin?.stage || '').toLowerCase();
  return stage === DELIVERY_ADMIN_STAGE.COLLECTED_BY_DRIVER
    || stage === DELIVERY_ADMIN_STAGE.DELIVERY_COMPLETED;
}

export async function registerProductionJobAwaitingDriver(sb, {
  jobsTable,
  jobRow,
  assemblyId,
  assemblyName,
  qty,
  department,
  quoteId = null,
  quoteNumber = null,
  userId = null,
  queuedByAlias = '',
  now = new Date().toISOString(),
}) {
  const meta = jobRow?.metadata || {};
  const resolvedQuoteId = String(
    quoteId || quoteIdFromJobFields(jobRow, meta) || '',
  ).trim() || null;
  const customerFields = resolvedQuoteId
    ? await resolveQuoteOrderCustomer(sb, resolvedQuoteId)
    : {
      customer_name: null,
      customer_phone: null,
      customer_order: false,
      showroom_order: false,
      quote_number: null,
    };
  const quoteDisplay = resolvedQuoteId
    ? await loadQuoteOrderDisplayLines(sb, resolvedQuoteId)
    : { title: '', quote_number: null };
  const catalogProductName = String(jobRow?.product_name || assemblyName || '').trim();
  const quoteTitle = String(quoteDisplay.title || '').trim();
  const orderName = String(quoteTitle || catalogProductName || '').trim();
  const queuedAlias = String(queuedByAlias || '').trim()
    || await resolveQueuedByAlias(userId)
    || readDeliveryQueuedByAlias(meta, jobRow)
    || '';
  const patch = {
    ...meta,
    ...(customerFields.showroom_order ? { showroom_order: true } : {}),
    ...(customerFields.customer_order ? { customer_order: true } : {}),
    ...(customerFields.customer_name ? {
      customer_name: customerFields.customer_name,
      customer_phone: customerFields.customer_phone,
    } : {}),
    delivery_queued_by_alias: queuedAlias || null,
    handoff_trail: appendHandoffTrail(
      meta.handoff_trail,
      HANDOFF_EVENT.SENT_TO_DELIVERY,
      queuedAlias,
      now,
    ),
    ...buildAdminPatch(DELIVERY_ADMIN_KIND.ORDER, DELIVERY_ADMIN_STAGE.AWAITING_DRIVER, {
      registered_at: now,
      production_job_id: String(jobRow.id),
      assembly_id: String(assemblyId),
      assembly_name: orderName,
      quantity: Math.max(1, Math.floor(Number(qty) || 1)),
      department,
      quote_id: resolvedQuoteId,
      quote_number: quoteNumber || quoteDisplay.quote_number || customerFields.quote_number,
      queued_by_alias: queuedAlias || null,
      queued_by_user_id: String(userId || '').trim() || null,
      ...(customerFields.customer_name ? {
        customer_name: customerFields.customer_name,
        customer_phone: customerFields.customer_phone,
        customer_order: true,
      } : {}),
    }),
  };
  await sb.from(jobsTable).update({
    metadata: patch,
    updated_at: now,
  }).eq('id', jobRow.id);

  try {
    const { notifyDeliveryOrderReadyForDriver } = await import('./productionExpoPush.js');
    await notifyDeliveryOrderReadyForDriver({
      assemblyName: orderName || assemblyName,
      qty,
      department,
      jobId: jobRow.id,
      quoteNumber,
    });
  } catch (err) {
    console.warn('[registerProductionJobAwaitingDriver] delivery push failed:', err?.message || err);
  }
}

function quoteRoutingLineItems(meta) {
  const raw = Array.isArray(meta?.lines) ? meta.lines : [];
  return raw.map((line) => {
    const name = quoteLineOrderDisplayName(line);
    if (!name) return null;
    return {
      ...line,
      name,
      quantity: Math.max(1, Math.floor(Number(line.quantity) || 1)),
      line_image_url: line.line_image_url || line.image_url || line.photo_url || null,
    };
  }).filter(Boolean);
}

function quoteLinesDisplayName(lines, fallback) {
  if (!lines.length) return String(fallback || '').trim();
  if (lines.length === 1) return lines[0].name;
  return lines.map((line) => `${line.name} × ${line.quantity}`).join(', ');
}

function quoteLinesTotalQty(lines, fallbackQty) {
  if (!lines.length) return Math.max(1, Math.floor(Number(fallbackQty) || 1));
  return Math.max(1, lines.reduce((sum, line) => sum + line.quantity, 0));
}

export async function registerQuoteOrderAwaitingDriver(sb, {
  quoteId,
  assemblyId,
  qty,
  route,
  quoteNumber = null,
  userId = null,
  queuedByAlias = '',
  now = new Date().toISOString(),
}) {
  const { data: routing } = await sb
    .from(QUOTE_ROUTING)
    .select('metadata')
    .eq('quote_id', String(quoteId))
    .maybeSingle();
  const prev = routing?.metadata || {};
  const lines = quoteRoutingLineItems(prev);
  const assemblyName = quoteLinesDisplayName(lines, '');
  const quantity = quoteLinesTotalQty(lines, qty);
  const realAssemblyId = String(
    assemblyId || prev.primary_assembly_id || lines.find((line) => line.assembly_id)?.assembly_id || '',
  ).trim();
  const quotationItemId = String(lines[0]?.id || '').trim() || null;
  let quoteProductId = String(lines[0]?.quote_product_id || '').trim() || null;
  if (!quoteProductId && quotationItemId) {
    const { data: itemRow } = await sb
      .from('quotation_items')
      .select('id, quote_product_id')
      .eq('id', quotationItemId)
      .maybeSingle();
    quoteProductId = String(itemRow?.quote_product_id || '').trim() || null;
  }
  let carpentryRunId = String(prev.carpentry_run_id || '').trim() || null;
  if (!carpentryRunId) {
    const { data: runRows } = await sb
      .from('carpentry_production_runs')
      .select('id, completed_at')
      .eq('quote_id', String(quoteId))
      .limit(8);
    const runRow = (runRows || []).find((row) => row?.completed_at) || (runRows || [])[0];
    carpentryRunId = String(runRow?.id || '').trim() || null;
  }
  const customerFields = await resolveQuoteOrderCustomer(sb, quoteId);
  const resolvedQuoteNumber = quoteNumber
    || prev.quote_number
    || customerFields.quote_number
    || null;
  const customerName = String(prev.customer_name || customerFields.customer_name || '').trim() || null;
  const customerPhone = String(prev.customer_phone || customerFields.customer_phone || '').trim() || null;
  const showroomOrder = prev.showroom_order === true || customerFields.showroom_order === true;
  const customerOrder = !showroomOrder && (
    prev.customer_order === true || customerFields.customer_order === true || Boolean(customerName)
  );
  assertHassanQuoteDeliveryQueueReady({
    showroom_order: showroomOrder,
    customer_order: customerOrder,
    quote_number: resolvedQuoteNumber || prev.quote_number,
    customer_name: customerName,
    customer_phone: customerPhone,
    lines,
  });
  const floor1Fulfill = prev.floor1_order_fulfillment === true
    || (prev.manual_material_lines || []).some(
      (row) => String(row?.warehouse_location_id || '') === String(WAREHOUSE_FROM_LOCATION_ID),
    );
  const queuedAlias = String(queuedByAlias || '').trim()
    || await resolveQueuedByAlias(userId)
    || readDeliveryQueuedByAlias(prev)
    || '';
  await sb.from(QUOTE_ROUTING).update({
    metadata: {
      ...prev,
      quote_number: resolvedQuoteNumber || prev.quote_number || null,
      ...(floor1Fulfill ? {
        floor1_order_fulfillment: true,
        pending_floor1_credit: null,
        floor1_awaiting_hassan: false,
        finish_destination: 'delivery',
      } : {}),
      ...(customerName ? { customer_name: customerName, customer_phone: customerPhone } : {}),
      ...(showroomOrder ? { showroom_order: true, customer_order: false } : {}),
      ...(!showroomOrder && customerName ? { customer_order: true } : {}),
      delivery_queued_by_alias: queuedAlias || null,
      handoff_trail: appendHandoffTrail(
        prev.handoff_trail,
        HANDOFF_EVENT.SENT_TO_DELIVERY,
        queuedAlias,
        now,
      ),
      ...buildAdminPatch(DELIVERY_ADMIN_KIND.ORDER, DELIVERY_ADMIN_STAGE.AWAITING_DRIVER, {
        registered_at: now,
        quote_id: String(quoteId),
        quote_number: resolvedQuoteNumber,
        assembly_id: realAssemblyId,
        assembly_name: assemblyName,
        quotation_item_id: quotationItemId,
        quote_product_id: quoteProductId,
        carpentry_run_id: carpentryRunId,
        quantity,
        department: String(route || 'upholstery').toLowerCase(),
        queued_by_alias: queuedAlias || null,
        queued_by_user_id: String(userId || '').trim() || null,
        ...(showroomOrder ? { showroom_order: true, customer_order: false } : {}),
        ...(!showroomOrder && customerName ? {
          customer_order: true,
          customer_name: customerName,
          customer_phone: customerPhone,
        } : {}),
        ...(floor1Fulfill ? {
          floor1_order_fulfillment: true,
          delivery_admin_hold: false,
          source_stock_deducted_at: now,
          stock_deduct_location_id: WAREHOUSE_FROM_LOCATION_ID,
        } : {}),
      }),
    },
    updated_at: now,
  }).eq('quote_id', String(quoteId));

  const result = {
    assembly_id: realAssemblyId,
    assembly_name: assemblyName,
    quote_id: String(quoteId),
    quote_number: resolvedQuoteNumber,
    quantity,
    department: String(route || 'upholstery').toLowerCase(),
    lines,
  };

  try {
    const { notifyDeliveryOrderReadyForDriver } = await import('./productionExpoPush.js');
    await notifyDeliveryOrderReadyForDriver({
      assemblyName: result.assembly_name,
      qty: result.quantity,
      department: result.department,
      jobId: result.quote_id,
      quoteNumber: result.quote_number,
    });
  } catch (err) {
    console.warn('[registerQuoteOrderAwaitingDriver] delivery push failed:', err?.message || err);
  }

  return result;
}

function parseRowMetadata(raw) {
  return parseWarehouseReturnMetadata(raw);
}

function rowAwaitingDriver(admin) {
  return admin
    && String(admin.stage || '').toLowerCase() === DELIVERY_ADMIN_STAGE.AWAITING_DRIVER;
}

export async function listRepairDeliveriesForMobile(sb) {
  const { data, error } = await sb
    .from(RETURNS)
    .select('id, return_number, assembly_id, assembly_name, quantity, status, metadata, customer_name, customer_phone')
    .eq('status', WAREHOUSE_RETURN_STATUSES.COMPLETED);
  if (error) throw new Error(error.message || 'Failed to load repair queue.');

  return (data || [])
    .filter((row) => repairEligibleForMobileDeliveryQueue(row))
    .map((row) => {
      const meta = parseRowMetadata(row.metadata);
      const hasCustomer = Boolean(String(row.customer_name || '').trim());
      const showroom_order = meta.showroom_order === true;
      const customer_order = !showroom_order && (meta.customer_order === true || hasCustomer);
      return {
        return_order_id: String(row.id),
        return_number: row.return_number,
        assembly_id: String(row.assembly_id),
        assembly_name: row.assembly_name,
        quantity: Math.max(1, Number(row.quantity) || 1),
        has_customer: hasCustomer,
        customer_name: String(row.customer_name || '').trim() || null,
        customer_phone: String(row.customer_phone || '').trim() || null,
        showroom_order,
        customer_order,
        department: String(meta.repair_department || meta.department || '').toLowerCase() || null,
        status: String(row.status || 'completed'),
        delivery_admin_stage: DELIVERY_ADMIN_STAGE.AWAITING_DRIVER,
        ready_for_delivery_app: true,
        metadata: meta,
      };
    });
}

function jobFinishDestination(meta, admin) {
  return String(meta?.finish_destination || admin?.finish_destination || '').trim().toLowerCase();
}

function jobListedOnDeliveryQueue(job, meta, admin) {
  const status = String(job?.status || '').trim().toLowerCase();
  if (status === 'cancelled') return false;
  const adminStage = String(admin?.stage || '').trim().toLowerCase();
  if (adminStage === 'cancelled' || meta?.cancelled_at) return false;
  if (
    adminStage === DELIVERY_ADMIN_STAGE.COLLECTED_BY_DRIVER
    || adminStage === DELIVERY_ADMIN_STAGE.DELIVERY_COMPLETED
  ) {
    return false;
  }
  if (meta?.catalog_manufacture === true) return false;
  if (!quoteIdFromJobFields(job, meta)) return false;
  const dest = jobFinishDestination(meta, admin);
  if (dest !== 'delivery') return false;
  const awaiting = rowAwaitingDriver(admin) || meta?.ready_for_delivery_app === true;
  if (awaiting) {
    const kind = String(admin?.kind || DELIVERY_ADMIN_KIND.ORDER).toLowerCase();
    return kind === DELIVERY_ADMIN_KIND.ORDER || !admin?.kind;
  }
  return !adminStage;
}

async function listCompletedJobsAwaitingDriver(sb, table, department) {
  const { data, error } = await sb
    .from(table)
    .select('*')
    .eq('status', 'completed')
    .order('completed_at', { ascending: false })
    .limit(1500);
  if (error) return [];

  const awaiting = (data || []).map((job) => {
    const meta = parseRowMetadata(job?.metadata);
    const admin = meta.delivery_admin && typeof meta.delivery_admin === 'object'
      ? meta.delivery_admin
      : {};
    if (!jobListedOnDeliveryQueue(job, meta, admin)) return null;
    if (!String(admin.production_job_id || job.id || '').trim()) return null;
    const asmId = String(admin.assembly_id || job.assembly_id || '').trim();
    if (!asmId) return null;
    return { job, meta, admin, asmId };
  }).filter(Boolean);

  const asmIds = [...new Set(awaiting.map((row) => row.asmId))];
  const asmById = new Map();
  if (asmIds.length) {
    const { data: assemblies } = await sb.from(ASSEMBLIES).select('id, name, family_sku').in('id', asmIds);
    (assemblies || []).forEach((asm) => asmById.set(String(asm.id), asm));
  }

  const quoteIds = [...new Set(awaiting.map(({ job, meta }) => (
    quoteIdFromJobFields(job, meta)
  )).filter(Boolean))];
  const quoteDisplayById = await loadQuoteOrderDisplayLinesByIds(sb, quoteIds);

  const aliasByUid = new Map();
  const missingUids = [...new Set(awaiting.map(({ job, meta, admin }) => String(
    admin.queued_by_user_id
    || meta.sent_by_user_id
    || job.accepted_by
    || job.completed_by
    || '',
  ).trim()).filter(Boolean))];
  await Promise.all(missingUids.map(async (uid) => {
    aliasByUid.set(uid, await resolveQueuedByAlias(uid));
  }));

  return awaiting.map(({ job, meta, admin, asmId }) => {
    const catalog_manufacture = meta.catalog_manufacture === true;
    const asm = asmById.get(asmId);
    const showroom_order = admin.showroom_order === true || meta.showroom_order === true;
    const customer_name = String(admin.customer_name || meta.customer_name || job.customer_name || '').trim() || null;
    const customer_order = !showroom_order && (
      admin.customer_order === true
      || meta.customer_order === true
      || Boolean(customer_name)
    );
    const quote_id = catalog_manufacture
      ? null
      : (quoteIdFromJobFields(job, meta) || null);
    const quoteDisplay = quote_id ? quoteDisplayById.get(quote_id) : null;
    const namedLines = (quoteDisplay?.lines || []).filter((line) => String(line?.name || '').trim());
    const quoteTitle = String(quoteDisplay?.title || '').trim();
    const jobProductName = String(job.product_name || admin.assembly_name || '').trim();
    const assembly_name = jobProductName
      || (quote_id ? (quoteTitle || namedLines.map((line) => line.name).join(' · ')) : '');
    return {
      production_job_id: String(job.id),
      assembly_id: asmId,
      assembly_name,
      family_sku: asm?.family_sku || '',
      quantity: Math.max(1, Number(admin.quantity || job.product_qty) || 1),
      quote_id: quote_id || null,
      quote_number: quote_id
        ? (quoteDisplay?.quote_number || admin.quote_number || meta.quote_number || job.quote_number || null)
        : null,
      catalog_manufacture,
      customer_name,
      customer_phone: String(admin.customer_phone || meta.customer_phone || job.customer_phone || '').trim() || null,
      showroom_order,
      customer_order,
      department: admin.department || department,
      lines: namedLines.length
        ? namedLines
        : (assembly_name
          ? [{ name: assembly_name, quantity: Math.max(1, Number(admin.quantity || job.product_qty) || 1) }]
          : undefined),
      delivery_admin_stage: DELIVERY_ADMIN_STAGE.AWAITING_DRIVER,
      queued_by_alias: readDeliveryQueuedByAlias(meta, job)
        || aliasByUid.get(String(admin.queued_by_user_id || meta.sent_by_user_id || job.accepted_by || job.completed_by || '').trim())
        || null,
      handoff_trail: reconstructHandoffTrail({
        department,
        storedTrail: meta.handoff_trail,
        sentByAlias: meta.sent_by_name,
        acceptedByAlias: aliasByUid.get(String(job.accepted_by || '').trim()) || '',
        paintingAcceptedAlias: meta.painting_accepted_by_alias,
        queuedByAlias: readDeliveryQueuedByAlias(meta, job)
          || aliasByUid.get(String(admin.queued_by_user_id || meta.sent_by_user_id || job.accepted_by || job.completed_by || '').trim())
          || '',
        driverName: admin.driver_name,
        deliveredByAlias: admin.delivered_by_alias,
        adminStage: admin.stage,
      }),
    };
  });
}

async function listPartialQuoteDeliveryHolds(sb) {
  const { data, error } = await sb
    .from(QUOTE_ROUTING)
    .select('quote_id, route, metadata')
    .is('completed_at', null)
    .limit(500);
  if (error) return [];
  const out = [];
  for (const row of data || []) {
    const meta = parseRowMetadata(row?.metadata);
    const holds = Array.isArray(meta.partial_delivery_holds) ? meta.partial_delivery_holds : [];
    const metaName = String(meta.customer_name || '').trim() || null;
    const metaPhone = String(meta.customer_phone || '').trim() || null;
    const showroom_order = meta.showroom_order === true;
    const customer_order = !showroom_order && (meta.customer_order === true || Boolean(metaName));
    for (const hold of holds) {
      if (String(hold.stage || '').toLowerCase() !== DELIVERY_ADMIN_STAGE.AWAITING_DRIVER) continue;
      if (hold.collected_at) continue;
      const asmId = String(hold.assembly_id || '').trim();
      if (!asmId) continue;
      const qty = Math.max(1, Number(hold.quantity) || 1);
      const ordered = Math.max(qty, Number(hold.ordered_qty) || 0);
      const lineName = String(hold.line_name || 'Order').trim();
      const assemblyName = ordered > qty
        ? `${lineName} (partial ${qty} of ${ordered})`
        : `${lineName} × ${qty}`;
      out.push({
        quote_id: String(row.quote_id),
        assembly_id: asmId,
        assembly_name: assemblyName,
        quantity: qty,
        quote_number: hold.quote_number || meta.quote_number || null,
        customer_name: String(hold.customer_name || '').trim() || metaName,
        customer_phone: String(hold.customer_phone || '').trim() || metaPhone,
        showroom_order: hold.showroom_order === true || showroom_order,
        customer_order: !(hold.showroom_order === true || showroom_order)
          && (customer_order || Boolean(String(hold.customer_name || metaName || '').trim())),
        department: hold.department || row.route || 'upholstery',
        lines: [{
          id: hold.item_id,
          name: assemblyName,
          quantity: qty,
          ordered_qty: ordered,
        }],
        delivery_admin_stage: DELIVERY_ADMIN_STAGE.AWAITING_DRIVER,
        queued_by_alias: String(hold.queued_by_alias || '').trim() || readDeliveryQueuedByAlias(meta),
        partial_quote_hold_id: hold.id,
        partial: true,
      });
    }
  }
  return out;
}

async function listQuoteOrdersAwaitingDriver(sb) {
  const { data, error } = await sb
    .from(QUOTE_ROUTING)
    .select('quote_id, route, completed_at, metadata')
    .limit(800);
  if (error) return [];

  const out = [];
  for (const row of data || []) {
    const meta = parseRowMetadata(row?.metadata);
    const admin = meta.delivery_admin;
    if (!rowAwaitingDriver(admin)) continue;
    if (routingAlreadyLeftDriverQueue(meta)) continue;
    const finishDest = jobFinishDestination(meta, admin);
    if (finishDest && finishDest !== 'delivery') continue;
    const lines = quoteRoutingLineItems(meta);
    const qid = String(row.quote_id || admin.quote_id || '').trim();
    const asmId = String(
      admin.assembly_id
      || meta.primary_assembly_id
      || lines.find((line) => line.assembly_id || line.floor2_assembly_id)?.assembly_id
      || lines.find((line) => line.floor2_assembly_id)?.floor2_assembly_id
      || '',
    ).trim();
    if (!qid) continue;
    const showroom_order = meta.showroom_order === true || admin.showroom_order === true;
    const customer_name = String(admin.customer_name || meta.customer_name || '').trim() || null;
    const customer_order = !showroom_order && (admin.customer_order === true || meta.customer_order === true || Boolean(customer_name));
    out.push({
      quote_id: qid,
      assembly_id: asmId,
      assembly_name: quoteLinesDisplayName(lines, admin.assembly_name || ''),
      family_sku: '',
      quantity: quoteLinesTotalQty(lines, admin.quantity),
      quote_number: admin.quote_number || meta.quote_number || null,
      customer_name,
      customer_phone: String(admin.customer_phone || meta.customer_phone || '').trim() || null,
      customer_order,
      showroom_order,
      department: admin.department || row.route || 'upholstery',
      lines,
      delivery_admin_stage: DELIVERY_ADMIN_STAGE.AWAITING_DRIVER,
      quotation_item_id: admin.quotation_item_id || lines[0]?.id || null,
      quote_product_id: admin.quote_product_id || lines[0]?.quote_product_id || null,
      carpentry_run_id: admin.carpentry_run_id || meta.carpentry_run_id || null,
      queued_by_alias: readDeliveryQueuedByAlias(meta),
      handoff_trail: reconstructHandoffTrail({
        department: admin.department || row.route || 'upholstery',
        storedTrail: meta.handoff_trail,
        sentByAlias: meta.sent_by_name,
        queuedByAlias: readDeliveryQueuedByAlias(meta),
        driverName: admin.driver_name,
        deliveredByAlias: admin.delivered_by_alias,
        adminStage: admin.stage,
      }),
    });
  }
  return out.filter((row) => hassanDeliveryQuoteOrderRowComplete(row));
}

/** Repairs / production orders in Delivery app queue — held on delivery_admin, not warehouse floors. */
export async function assertAdminQueueDeliveryHold(sb, {
  repairStaging,
  orderStaging,
  assemblyId,
  requiredQty,
} = {}) {
  const need = Math.max(1, Math.floor(Number(requiredQty) || 1));
  const aid = String(assemblyId || '').trim();
  const orderQuoteId = String(orderStaging?.quote_id || '').trim();
  if (!aid && !repairStaging && !orderQuoteId) {
    throw new Error('Unknown product in shipment.');
  }

  if (repairStaging) {
    const rid = String(repairStaging.return_order_id || '').trim();
    if (!rid) throw new Error('Repair delivery is missing return order.');
    const { data: row } = await sb.from(RETURNS).select('*').eq('id', rid).maybeSingle();
    if (!row) throw new Error('Return order not found.');
    if (String(row.assembly_id) !== aid) {
      throw new Error('Return product does not match shipment.');
    }
    if (!repairEligibleForMobileDeliveryQueue(row)) {
      throw new Error('This repair is no longer waiting for driver delivery.');
    }
    const held = Math.max(1, Number(row.quantity) || 1);
    if (held < need) {
      throw new Error(`Repair hold qty ${held} is less than shipment ${need}.`);
    }
    return;
  }

  if (orderStaging) {
    const heldAsm = String(orderStaging.assembly_id || '').trim();
    if (aid && heldAsm && heldAsm !== aid) {
      throw new Error('Order product does not match shipment.');
    }
    if (orderQuoteId && !aid && !heldAsm) {
      /* catalog-only quote order — identity is quote_id */
    } else if (!orderQuoteId && heldAsm !== aid) {
      throw new Error('Order product does not match shipment.');
    }
    const held = Math.max(1, Number(orderStaging.quantity) || 1);
    if (held < need) {
      throw new Error(`Order hold qty ${held} is less than shipment ${need}.`);
    }
    const stage = String(
      orderStaging.delivery_admin_stage || DELIVERY_ADMIN_STAGE.AWAITING_DRIVER,
    ).toLowerCase();
    if (stage !== DELIVERY_ADMIN_STAGE.AWAITING_DRIVER) {
      throw new Error('This production order is no longer waiting for driver delivery.');
    }
    return;
  }

  throw new Error('Delivery admin hold not found for this product.');
}

function quoteMergeKey(row) {
  const qid = String(row?.quote_id || '').trim();
  if (qid) return `id:${qid}`;
  const num = String(row?.quote_number || '')
    .trim()
    .toLowerCase()
    .replace(/^qt[#\s-]*/i, '')
    .replace(/[^a-z0-9]/g, '');
  if (num) return `num:${num}`;
  return '';
}

function stripQtySuffixFromLineName(name) {
  return String(name || '')
    .replace(/\s*[×x]\s*\d+(?:\s*\+\s*\d+)*\s*$/i, '')
    .replace(/\s*\(partial\s+\d+\s+of\s+\d+\)\s*$/i, '')
    .trim();
}

function mergeDeliveryLineLists(a, b) {
  const out = [];
  const indexByKey = new Map();
  const push = (line) => {
    const name = stripQtySuffixFromLineName(line?.name);
    if (!name) return;
    const qty = Math.max(1, Math.floor(Number(line.quantity) || 1));
    const key = name.toLowerCase();
    const prevIdx = indexByKey.get(key);
    if (prevIdx == null) {
      indexByKey.set(key, out.length);
      out.push({
        ...line,
        name,
        quantity: qty,
        line_image_url: line.line_image_url || line.image_url || null,
      });
      return;
    }
    const prev = out[prevIdx];
    out[prevIdx] = {
      ...prev,
      ...line,
      name: prev.name || name,
      quantity: Math.max(prev.quantity, qty),
      line_image_url: prev.line_image_url || line.line_image_url || line.image_url || null,
    };
  };
  (Array.isArray(a) ? a : []).forEach(push);
  (Array.isArray(b) ? b : []).forEach(push);
  return out;
}

function mergeDuplicateOrderRows(rows) {
  const completeByQuote = new Map();
  const partialByQuote = new Map();
  const leftover = [];
  for (const row of rows || []) {
    const qid = quoteMergeKey(row);
    if (row.partial_quote_hold_id) {
      if (!qid) {
        leftover.push(row);
        continue;
      }
      const prev = partialByQuote.get(qid);
      if (!prev) {
        partialByQuote.set(qid, { ...row, partial: true });
        continue;
      }
      const lines = mergeDeliveryLineLists(prev.lines, row.lines);
      partialByQuote.set(qid, {
        ...prev,
        ...row,
        partial: true,
        lines,
        quantity: quoteLinesTotalQty(lines, Number(prev.quantity || 0) + Number(row.quantity || 0)),
        assembly_name: quoteLinesDisplayName(lines, row.assembly_name || prev.assembly_name),
        queued_by_alias: row.queued_by_alias || prev.queued_by_alias,
      });
      continue;
    }
    if (!qid) {
      leftover.push(row);
      continue;
    }
    const prev = completeByQuote.get(qid);
    if (!prev) {
      completeByQuote.set(qid, { ...row });
      continue;
    }
    const preferJob = row.production_job_id && !prev.production_job_id ? row : prev;
    const other = preferJob === row ? prev : row;
    const lines = mergeDeliveryLineLists(other.lines, preferJob.lines);
    completeByQuote.set(qid, {
      ...other,
      ...preferJob,
      quote_number: preferJob.quote_number || other.quote_number || null,
      customer_name: preferJob.customer_name || other.customer_name || null,
      customer_phone: preferJob.customer_phone || other.customer_phone || null,
      queued_by_alias: preferJob.queued_by_alias || other.queued_by_alias || null,
      handoff_trail: (preferJob.handoff_trail && preferJob.handoff_trail.length)
        ? preferJob.handoff_trail
        : (other.handoff_trail || []),
      lines,
      quantity: quoteLinesTotalQty(lines, Number(preferJob.quantity || 0) + Number(other.quantity || 0)),
      assembly_name: quoteLinesDisplayName(lines, preferJob.assembly_name || other.assembly_name),
    });
  }
  const partials = [...partialByQuote.values()].filter((row) => {
    const qid = quoteMergeKey(row);
    return !qid || !completeByQuote.has(qid);
  });
  return [...completeByQuote.values(), ...partials, ...leftover];
}

async function reclaimMisqueuedCarpentryManufactureJobs(sb) {
  const { data, error } = await sb
    .from(CARPENTRY_JOBS)
    .select('*')
    .eq('status', 'completed')
    .limit(1500);
  if (error || !data?.length) return;
  let floor2Id = null;
  try {
    const { requireWarehouseFloor2Location } = await import('./productionFloor1StockPolicy.js');
    const { data: locRows } = await sb.from('locations').select('id, name');
    floor2Id = requireWarehouseFloor2Location(locRows || []);
  } catch {
    return;
  }
  const { adjustAssemblyInventory } = await import('./storeroomBomDeduction.js');
  const { recomputeWarehouseLocationStockServer } = await import('./warehouseLocationStockRecompute.js');
  const now = nowIso();
  for (const job of data) {
    const meta = parseRowMetadata(job.metadata);
    const qid = quoteIdFromJobFields(job, meta);
    const isManufacture = meta.catalog_manufacture === true || !qid;
    if (!isManufacture) continue;
    const admin = meta.delivery_admin && typeof meta.delivery_admin === 'object'
      ? meta.delivery_admin
      : {};
    const dest = jobFinishDestination(meta, admin);
    const queued = rowAwaitingDriver(admin) || dest === 'delivery';
    if (!queued) continue;
    const alreadyOnFloor2 = meta.floor2_wip_credited === true
      || meta.catalog_manufacture === true
      || dest === 'floor2';
    const productId = String(job.assembly_id || admin.assembly_id || '').trim();
    const qty = Math.max(1, Math.floor(Number(admin.quantity || job.product_qty) || 1));
    if (!alreadyOnFloor2 && productId && floor2Id) {
      try {
        await adjustAssemblyInventory(sb, productId, floor2Id, qty);
        await recomputeWarehouseLocationStockServer(sb, floor2Id);
      } catch (err) {
        console.warn('[reclaimMisqueuedCarpentryManufactureJobs]', err?.message || err);
      }
    }
    await sb.from(CARPENTRY_JOBS).update({
      metadata: {
        ...meta,
        catalog_manufacture: true,
        finish_destination: 'floor2',
        floor2_wip_credited: true,
        ready_for_delivery_app: false,
        delivery_admin: {
          ...admin,
          stage: 'cancelled',
          cancelled_at: now,
          cancelled_reason: 'carpentry_manufacture_floor2_only',
        },
      },
      updated_at: now,
    }).eq('id', job.id);
  }
}

export async function listOrderDeliveriesForMobile(sb) {
  await reclaimMisqueuedCarpentryManufactureJobs(sb);
  const [carpentry, upholstery, painting, quoteOrders, partials] = await Promise.all([
    listCompletedJobsAwaitingDriver(sb, CARPENTRY_JOBS, 'carpentry'),
    listCompletedJobsAwaitingDriver(sb, UPHOLSTERY_JOBS, 'upholstery'),
    listCompletedJobsAwaitingDriver(sb, PAINTING_JOBS, 'painting'),
    listQuoteOrdersAwaitingDriver(sb),
    listPartialQuoteDeliveryHolds(sb),
  ]);
  const hydrated = await hydrateQuoteCustomerAndNumber(sb, [
    ...carpentry,
    ...upholstery,
    ...painting,
    ...quoteOrders,
    ...partials,
  ]);
  const merged = mergeDuplicateOrderRows(hydrated);
  const seen = new Set();
  const unique = merged.filter((row) => {
    const qk = quoteMergeKey(row);
    const key = row.partial_quote_hold_id
      ? `partial:${qk || row.partial_quote_hold_id}`
      : (qk || `${row.assembly_id}:${row.production_job_id || ''}`);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return unique.filter((row) => {
    if (row.showroom_order === true) return true;
    if (row.production_job_id) return true;
    if (row.partial_quote_hold_id) return true;
    const quoteLabel = String(row.quote_number || '').trim();
    if (quoteLabel && !String(row.customer_name || '').trim()) return false;
    return true;
  });
}

async function hydrateQuoteCustomerAndNumber(sb, rows) {
  const list = Array.isArray(rows) ? rows : [];
  const ids = [...new Set(list.map((r) => String(r.quote_id || '').trim()).filter(Boolean))];
  if (!ids.length) return list.map((row) => (
    row.catalog_manufacture === true
      ? { ...row, quote_id: null, quote_number: null }
      : row
  ));

  const quoteById = new Map();
  const { data: quotes } = await sb
    .from('quotations')
    .select('id, quote_number, customer_id')
    .in('id', ids);
  (quotes || []).forEach((q) => quoteById.set(String(q.id), q));

  const routingByQuoteId = new Map();
  const { data: routingRows } = await sb
    .from(QUOTE_ROUTING)
    .select('quote_id, metadata')
    .in('quote_id', ids.slice(0, 400));
  (routingRows || []).forEach((row) => {
    routingByQuoteId.set(String(row.quote_id), parseRowMetadata(row.metadata));
  });

  const customerIds = [...new Set([...quoteById.values()].map((q) => String(q.customer_id || '').trim()).filter(Boolean))];
  const contactById = new Map();
  if (customerIds.length) {
    const { data: customers } = await sb.from('customers').select('id, name, phone').in('id', customerIds);
    (customers || []).forEach((c) => contactById.set(String(c.id), c));
    const missing = customerIds.filter((id) => !contactById.get(id)?.name);
    if (missing.length) {
      const { data: qc } = await sb.from('quote_customers').select('id, name, phone').in('id', missing);
      (qc || []).forEach((c) => {
        if (!contactById.get(String(c.id))?.name) contactById.set(String(c.id), c);
      });
    }
  }

  return list.map((row) => {
    if (row.catalog_manufacture === true && !String(row.quote_id || '').trim()) {
      return {
        ...row,
        quote_id: null,
        quote_number: null,
      };
    }
    const q = quoteById.get(String(row.quote_id || '').trim());
    const routingMeta = routingByQuoteId.get(String((q?.id || row.quote_id || '')).trim()) || {};
    const contact = q ? contactById.get(String(q.customer_id || '').trim()) : null;
    const quoteNumber = String(
      row.quote_number
      || q?.quote_number
      || routingMeta.quote_number
      || routingMeta.delivery_admin?.quote_number
      || '',
    ).trim() || null;
    const customerName = String(
      row.customer_name
      || contact?.name
      || routingMeta.customer_name
      || '',
    ).trim() || null;
    const customerPhone = String(
      row.customer_phone
      || contact?.phone
      || routingMeta.customer_phone
      || '',
    ).trim() || null;
    return {
      ...row,
      quote_id: String(row.quote_id || '').trim() || null,
      quote_number: quoteNumber,
      customer_name: customerName,
      customer_phone: customerPhone,
      customer_order: row.showroom_order === true ? false : (row.customer_order === true || Boolean(customerName)),
      queued_by_alias: String(
        row.queued_by_alias
        || routingMeta.delivery_admin?.queued_by_alias
        || routingMeta.delivery_queued_by_alias
        || routingMeta.sent_by_name
        || '',
      ).trim() || null,
    };
  });
}

export async function listDeliveryAdminRegistry(sb) {
  const repairs = (await sb.from(RETURNS).select('*').order('created_at', { ascending: false }).limit(500)).data || [];
  const repairRows = repairs.map((row) => ({
    kind: DELIVERY_ADMIN_KIND.REPAIR,
    id: row.id,
    label: row.return_number,
    assembly_name: row.assembly_name,
    quantity: row.quantity,
    status: row.status,
    delivery_admin: row.metadata?.delivery_admin || null,
    created_at: row.created_at,
    customer_name: row.customer_name,
    reason: row.reason,
  }));

  const orders = await listOrderDeliveriesForMobile(sb);
  const orderRows = orders.map((o) => ({
    kind: DELIVERY_ADMIN_KIND.ORDER,
    id: o.production_job_id || o.quote_id,
    label: o.quote_number || o.production_job_id || o.assembly_id,
    assembly_name: o.assembly_name,
    quantity: o.quantity,
    status: 'completed',
    delivery_admin: { stage: DELIVERY_ADMIN_STAGE.AWAITING_DRIVER, ...o },
    department: o.department,
  }));

  const collectedRepairs = repairs
    .filter((r) => String(r.metadata?.delivery_admin?.stage) === DELIVERY_ADMIN_STAGE.COLLECTED_BY_DRIVER)
    .map((row) => ({
      kind: DELIVERY_ADMIN_KIND.REPAIR,
      id: row.id,
      label: row.return_number,
      assembly_name: row.assembly_name,
      quantity: row.quantity,
      status: row.status,
      delivery_admin: row.metadata?.delivery_admin,
      created_at: row.created_at,
    }));

  return { repairs: [...repairRows, ...collectedRepairs], orders: orderRows };
}

export async function advanceAdminQueueOnDeliverySubmit(sb, entries, {
  submittedAt = new Date().toISOString(),
  driverName = '',
  customerDriverName = '',
  customerDriverPhone = '',
} = {}) {
  for (const line of entries || []) {
    if (line?.metadata?.admin_queue_delivery !== true) continue;
    const returnOrderId = String(line.metadata?.return_order_id || '').trim();
    const productionJobId = String(line.metadata?.production_job_id || '').trim();
    const quoteId = String(line.metadata?.quote_id || '').trim();
    const driverLabel = String(customerDriverName || driverName || '').trim();

    if (returnOrderId) {
      const { data: row } = await sb.from(RETURNS).select('metadata').eq('id', returnOrderId).maybeSingle();
      const meta = row?.metadata || {};
      await sb.from(RETURNS).update({
        updated_at: submittedAt,
        metadata: {
          ...meta,
          delivery_submitted_at: submittedAt,
          delivery_admin: {
            ...(meta.delivery_admin || {}),
            kind: DELIVERY_ADMIN_KIND.REPAIR,
            stage: DELIVERY_ADMIN_STAGE.COLLECTED_BY_DRIVER,
            collected_at: submittedAt,
            driver_name: driverLabel,
            customer_driver_phone: customerDriverPhone || null,
            updated_at: submittedAt,
          },
        },
      }).eq('id', returnOrderId);
    }

    const patchCollected = (prev) => ({
      ...(prev || {}),
      handoff_trail: appendHandoffTrail(
        prev?.handoff_trail,
        HANDOFF_EVENT.COLLECTED,
        driverLabel,
        submittedAt,
      ),
      ...buildAdminPatch(DELIVERY_ADMIN_KIND.ORDER, DELIVERY_ADMIN_STAGE.COLLECTED_BY_DRIVER, {
        collected_at: submittedAt,
        driver_name: driverLabel,
        customer_driver_phone: customerDriverPhone || null,
      }),
    });

    if (productionJobId) {
      for (const table of [CARPENTRY_JOBS, UPHOLSTERY_JOBS, PAINTING_JOBS]) {
        const { data: job } = await sb.from(table).select('metadata').eq('id', productionJobId).maybeSingle();
        if (!job) continue;
        await sb.from(table).update({
          metadata: {
            ...patchCollected(job.metadata),
          },
          updated_at: submittedAt,
        }).eq('id', productionJobId);
        break;
      }
    }

    if (quoteId) {
      const holdId = String(line.metadata?.partial_quote_hold_id || '').trim();
      const { data: routing } = await sb.from(QUOTE_ROUTING).select('metadata').eq('quote_id', quoteId).maybeSingle();
      if (routing) {
        const prev = routing.metadata && typeof routing.metadata === 'object' ? routing.metadata : {};
        let nextMeta = prev;
        if (holdId && Array.isArray(prev.partial_delivery_holds)) {
          nextMeta = {
            ...prev,
            partial_delivery_holds: prev.partial_delivery_holds.map((hold) => (
              String(hold?.id) === holdId
                ? {
                  ...hold,
                  collected_at: submittedAt,
                  stage: DELIVERY_ADMIN_STAGE.COLLECTED_BY_DRIVER,
                }
                : hold
            )),
          };
        } else {
          nextMeta = patchCollected(prev);
        }
        await sb.from(QUOTE_ROUTING).update({
          metadata: nextMeta,
          updated_at: submittedAt,
        }).eq('quote_id', quoteId);
      }
    }
  }
}

export async function moveAdminQueueLineToKitwe(sb, line) {
  if (line?.metadata?.admin_queue_delivery !== true) return null;
  const aid = String(line.metadata?.assembly_id || '').trim();
  const qty = Math.max(1, Number(line.quantity) || 1);
  if (!aid || qty < 1) return null;
  const customerRepair = line.metadata?.return_has_customer === true;
  if (customerRepair || deliveryEntrySentToCustomer(line) || deliveryEntrySkipKitweRetailCatalog(line)) {
    return { assemblyId: aid, qty, kitweAdded: 0 };
  }
  const virtualHold = line.metadata?.delivery_admin_hold === true;
  const { adjustAssemblyStock } = await returnStockMutations();
  if (!virtualHold) {
    const deductLoc = String(line.metadata?.stock_deduct_location_id || WAREHOUSE_FROM_LOCATION_ID).trim()
      || WAREHOUSE_FROM_LOCATION_ID;
    const alreadyLeftSendLoc = Boolean(line.metadata?.source_stock_deducted_at);
    if (!alreadyLeftSendLoc) {
      try {
        await adjustAssemblyStock(sb, aid, deductLoc, -qty);
      } catch (err) {
        if (!/Not enough finished product stock/i.test(String(err?.message || ''))) throw err;
      }
    }
  }
  await adjustAssemblyStock(sb, aid, WAREHOUSE_TO_LOCATION_ID, qty);
  return { assemblyId: aid, qty, kitweAdded: qty };
}

export async function finalizeAdminQueueOnKitweAccept(sb, lines, {
  acceptedAt = new Date().toISOString(),
} = {}) {
  const RETURNS_TABLE = RETURNS;
  for (const line of lines || []) {
    if (line?.metadata?.admin_queue_delivery !== true) continue;
    const returnOrderId = String(line.metadata?.return_order_id || '').trim();
    const productionJobId = String(line.metadata?.production_job_id || '').trim();
    const quoteId = String(line.metadata?.quote_id || '').trim();

    const completedPatch = (prev, kind) => ({
      ...(prev || {}),
      handoff_trail: appendHandoffTrail(
        prev?.handoff_trail,
        HANDOFF_EVENT.DELIVERED,
        String(prev?.delivery_admin?.driver_name || prev?.delivery_admin?.delivered_by_alias || '').trim(),
        acceptedAt,
      ),
      delivery_admin: {
        ...(prev?.delivery_admin || {}),
        kind,
        stage: DELIVERY_ADMIN_STAGE.DELIVERY_COMPLETED,
        completed_at: acceptedAt,
        updated_at: acceptedAt,
      },
    });

    if (returnOrderId) {
      const { data: row } = await sb.from(RETURNS_TABLE).select('*').eq('id', returnOrderId).maybeSingle();
      if (!row) continue;
      const hasCustomer = Boolean(String(row.customer_name || '').trim());
      const prevMeta = row.metadata || {};
      await sb.from(RETURNS_TABLE).update({
        status: hasCustomer
          ? WAREHOUSE_RETURN_STATUSES.CUSTOMER_DELIVERED
          : WAREHOUSE_RETURN_STATUSES.SHIPPED,
        updated_at: acceptedAt,
        metadata: {
          ...prevMeta,
          customer_fulfilled_at: hasCustomer ? acceptedAt : prevMeta.customer_fulfilled_at,
          driver_delivery_completed_at: acceptedAt,
          ...completedPatch(prevMeta, DELIVERY_ADMIN_KIND.REPAIR),
        },
      }).eq('id', returnOrderId);
    }

    if (productionJobId) {
      for (const table of [CARPENTRY_JOBS, UPHOLSTERY_JOBS, PAINTING_JOBS]) {
        const { data: job } = await sb.from(table).select('metadata').eq('id', productionJobId).maybeSingle();
        if (!job) continue;
        await sb.from(table).update({
          metadata: completedPatch(job.metadata, DELIVERY_ADMIN_KIND.ORDER),
          updated_at: acceptedAt,
        }).eq('id', productionJobId);
        break;
      }
    }

    if (quoteId) {
      const { data: routing } = await sb.from(QUOTE_ROUTING).select('metadata').eq('quote_id', quoteId).maybeSingle();
      if (routing) {
        await sb.from(QUOTE_ROUTING).update({
          metadata: completedPatch(routing.metadata, DELIVERY_ADMIN_KIND.ORDER),
          updated_at: acceptedAt,
        }).eq('quote_id', quoteId);
      }
    }
  }
}

/** @deprecated Floor stock — scrub legacy ghost qty on Floor 1 only when cleaning old data */
export async function scrubLegacyFloor1Ghost(sb, assemblyId, qty) {
  const aid = String(assemblyId || '').trim();
  const cap = Math.max(0, Math.floor(Number(qty) || 0));
  if (!aid || cap < 1) return;
  const { getAssemblyStockQty, adjustAssemblyStock } = await returnStockMutations();
  const floor1Qty = await getAssemblyStockQty(sb, aid, WAREHOUSE_FROM_LOCATION_ID);
  const remove = Math.min(cap, floor1Qty);
  if (remove > 0) {
    await adjustAssemblyStock(sb, aid, WAREHOUSE_FROM_LOCATION_ID, -remove);
  }
}
