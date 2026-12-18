import {
  computeProductionFlowStatus,
  productTitleForTrackingJob,
  productionDepartmentLabel,
} from '../../src/utils/productionJobFlowStatus.js';
import {
  collapseProductionTrackingDisplayRows,
  sortProductionTrackingJobs,
} from '../../src/utils/productionTrackingListUi.js';
import { reconstructHandoffTrail } from '../../src/utils/jobHandoffTrail.js';
import { loadQuoteOrderDisplayLinesByIds } from './quoteOrderDisplayName.js';
import { quoteLineOrderDisplayName } from '../../src/utils/quoteProductionItemFields.js';

const TABLES = Object.freeze({
  upholstery: 'upholstery_production_jobs',
  carpentry: 'carpentry_production_jobs',
  painting: 'painting_production_jobs',
});

function normalizeDepartmentFilter(raw) {
  const d = String(raw || '').trim().toLowerCase();
  if (!d || d === 'all') return null;
  if (d === 'upholstery' || d === 'carpentry' || d === 'painting' || d === 'aluminum') return d;
  return null;
}

function computeElapsedMs(job, nowMs = Date.now()) {
  let ms = Math.max(0, Number(job.accumulated_ms) || 0);
  if (job.status === 'running' && job.timer_started_at) {
    const started = new Date(job.timer_started_at).getTime();
    if (Number.isFinite(started)) ms += Math.max(0, nowMs - started);
  }
  return ms;
}

function assemblyKeyForRow(department, row) {
  if (department === 'upholstery') {
    return String(row.finished_assembly_id || row.assembly_id || '').trim();
  }
  return String(row.assembly_id || '').trim();
}

function deliveryAdminStage(meta) {
  const admin = meta?.delivery_admin && typeof meta.delivery_admin === 'object' ? meta.delivery_admin : {};
  return String(admin.stage || '').trim().toLowerCase();
}

function quoteOrderFlowStatus(routing, run) {
  const meta = routing?.metadata && typeof routing.metadata === 'object' ? routing.metadata : {};
  const deptWord = productionDepartmentLabel(routing?.route);
  const stage = deliveryAdminStage(meta);
  if (stage === 'delivery_completed') return 'Delivered';
  if (stage === 'collected_by_driver') return 'With driver';
  if (stage === 'awaiting_driver') return 'Ready For Delivery';
  if (routing?.completed_at) {
    const floor1Fulfill = meta.floor1_order_fulfillment === true;
    if (!floor1Fulfill && (meta.pending_floor1_credit?.assembly_id || meta.floor1_awaiting_hassan === true)) {
      return 'Awaiting Floor 1 approval';
    }
    return 'Production complete';
  }
  if (routing?.accepted_at || run?.started_at) {
    const runMeta = run?.metadata && typeof run.metadata === 'object' ? run.metadata : {};
    const paused = String(runMeta.timer_status || '').toLowerCase() === 'paused'
      || Boolean(runMeta.paused_at)
      || String(meta.timer_status || '').toLowerCase() === 'paused';
    if (paused) return `In ${deptWord} (paused)`;
    return `In ${deptWord}`;
  }
  return `Awaiting ${deptWord}`;
}

function factoryOrderFlags(row, meta = {}) {
  const showroom = row?.showroom_order === true || meta.showroom_order === true;
  const customerName = String(row?.customer_name || meta.customer_name || '').trim();
  const customerPhone = String(row?.customer_phone || meta.customer_phone || '').trim();
  const quoteId = String(meta.carpentry_quote_id || meta.quote_id || row?.quote_id || '').trim();
  const customer = !showroom && (
    row?.customer_order === true || meta.customer_order === true || Boolean(customerName) || Boolean(quoteId)
  );
  return {
    customer_name: customerName || null,
    customer_phone: customerPhone || null,
    showroom_order: showroom,
    customer_order: customer,
    catalog_manufacture: meta.catalog_manufacture === true || row?.catalog_manufacture === true,
    quote_number: String(row?.quote_number || meta.quote_number || '').trim() || null,
  };
}

function toTrackingRow(department, row, aliasByUid = new Map()) {
  const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  const qty = Math.max(1, Math.floor(Number(row.product_qty) || 1));
  const flowStatus = computeProductionFlowStatus(department, row);
  const quoteId = String(meta.carpentry_quote_id || meta.quote_id || '').trim() || null;
  const quoteLineId = String(meta.quote_line_id || '').trim() || null;
  const flags = factoryOrderFlags(row, meta);
  const acceptedAlias = aliasByUid.get(String(row.accepted_by || '').trim()) || '';
  const sentByAlias = String(meta.sent_by_name || meta.sent_by_alias || row.sent_by_alias || '').trim();
  const queuedByAlias = String(
    meta.delivery_admin?.queued_by_alias
    || meta.delivery_queued_by_alias
    || '',
  ).trim() || null;
  return {
    id: String(row.id),
    track_kind: 'factory',
    production_job_id: String(row.id),
    quote_id: quoteId,
    quote_line_id: quoteLineId,
    quote_number: flags.quote_number,
    department,
    department_label: productionDepartmentLabel(department),
    assembly_id: assemblyKeyForRow(department, row),
    product_name: productTitleForTrackingJob({
      product_name: row.product_name,
      finished_name: row.finished_name,
      raw_name: row.raw_name,
      assembly_id: row.assembly_id,
    }),
    product_sku: String(row.product_sku || row.finished_sku || '').trim(),
    product_qty: qty,
    timer_status: String(row.status || '').trim().toLowerCase(),
    flow_status: flowStatus,
    accumulated_ms: Number(row.accumulated_ms) || 0,
    elapsed_ms: computeElapsedMs(row),
    timer_started_at: row.timer_started_at || null,
    started_at: row.started_at || null,
    completed_at: row.completed_at || null,
    pending_floor1_credit: Boolean(meta.pending_floor1_credit?.assembly_id),
    floor1_awaiting_hassan: meta.floor1_awaiting_hassan === true,
    production_locked: meta.production_locked === true || Boolean(row.completed_at),
    customer_name: flags.customer_name,
    customer_phone: flags.customer_phone,
    showroom_order: flags.showroom_order,
    customer_order: flags.customer_order,
    catalog_manufacture: flags.catalog_manufacture,
    painting_phase: String(meta.painting_phase || '').trim() || null,
    queued_by_alias: queuedByAlias,
    sent_by_alias: sentByAlias || null,
    accepted_by_alias: acceptedAlias || null,
    painting_accepted_by_alias: String(meta.painting_accepted_by_alias || '').trim() || null,
    handoff_trail: reconstructHandoffTrail({
      department,
      storedTrail: meta.handoff_trail,
      sentByAlias,
      acceptedByAlias: acceptedAlias,
      paintingAcceptedAlias: meta.painting_accepted_by_alias,
      queuedByAlias,
      driverName: meta.delivery_admin?.driver_name,
      deliveredByAlias: meta.delivery_admin?.delivered_by_alias,
      adminStage: meta.delivery_admin?.stage,
    }),
  };
}

async function listQuoteOrdersForTracking(sb) {
  const { data: routes, error } = await sb
    .from('quote_production_routing')
    .select('quote_id, route, sent_to_production_at, accepted_at, completed_at, metadata')
    .not('sent_to_production_at', 'is', null)
    .order('sent_to_production_at', { ascending: false })
    .limit(400);
  if (error) return [];
  const quoteIds = (routes || []).map((r) => r.quote_id).filter(Boolean);
  if (!quoteIds.length) return [];
  const { data: runs } = await sb
    .from('carpentry_production_runs')
    .select('*')
    .eq('source', 'quote_order')
    .in('quote_id', quoteIds);
  const runByQuote = new Map((runs || []).map((r) => [String(r.quote_id), r]));
  const quoteDisplayById = await loadQuoteOrderDisplayLinesByIds(sb, quoteIds);
  const out = [];
  for (const routing of routes || []) {
    const qid = String(routing.quote_id);
    const meta = routing.metadata && typeof routing.metadata === 'object' ? routing.metadata : {};
    const run = runByQuote.get(qid) || null;
    const runMeta = run?.metadata && typeof run.metadata === 'object' ? run.metadata : {};
    const route = String(routing.route || 'upholstery').toLowerCase();
    const lines = Array.isArray(meta.lines) ? meta.lines : [];
    const firstLine = lines[0] || {};
    const quoteDisplay = quoteDisplayById.get(qid);
    const routingLineName = quoteLineOrderDisplayName(firstLine);
    const productName = String(
      quoteDisplay?.title
      || routingLineName
      || firstLine.name
      || meta.quote_number
      || `Quote ${qid.slice(0, 8)}`
    ).trim();
    const showroom = meta.showroom_order === true;
    const customerName = showroom ? '' : String(meta.customer_name || '').trim();
    let timerStatus = 'ready';
    if (routing.completed_at || run?.completed_at) {
      timerStatus = 'completed';
    } else if (run) {
      if (runMeta.paused_at || String(runMeta.timer_status || '').toLowerCase() === 'paused') timerStatus = 'paused';
      else if (run.started_at) timerStatus = 'running';
    } else if (routing.accepted_at) {
      const paused = String(meta.timer_status || '').toLowerCase() === 'paused' || Boolean(meta.paused_at);
      timerStatus = paused ? 'paused' : 'running';
    }
    const accumulated = Math.max(
      0,
      Number(runMeta.accumulated_ms) || Number(meta.accumulated_ms) || 0,
    );
    out.push({
      id: `quote:${qid}`,
      track_kind: showroom ? 'showroom_order' : 'quote_order',
      quote_id: qid,
      quote_number: meta.quote_number || null,
      showroom_order: showroom,
      customer_order: !showroom && (meta.customer_order === true || Boolean(customerName)),
      customer_name: customerName || null,
      customer_phone: showroom ? null : (String(meta.customer_phone || '').trim() || null),
      production_job_id: run?.id || null,
      department: route,
      department_label: productionDepartmentLabel(route),
      product_name: productName,
      product_sku: '',
      product_qty: Math.max(1, Number(firstLine.quantity) || 1),
      timer_status: timerStatus,
      flow_status: quoteOrderFlowStatus(routing, run),
      accumulated_ms: accumulated,
      elapsed_ms: run ? computeElapsedMs({
        accumulated_ms: accumulated,
        status: timerStatus,
        timer_started_at: run.started_at,
      }) : 0,
      timer_started_at: run?.started_at || null,
      started_at: routing.accepted_at || run?.started_at || routing.sent_to_production_at,
      completed_at: routing.completed_at || run?.completed_at || null,
      pending_floor1_credit: Boolean(meta.pending_floor1_credit?.assembly_id)
        && meta.floor1_order_fulfillment !== true,
      floor1_awaiting_hassan: meta.floor1_awaiting_hassan === true
        && meta.floor1_order_fulfillment !== true,
      production_locked: meta.production_locked === true || Boolean(routing.completed_at),
      queued_by_alias: String(
        meta.delivery_admin?.queued_by_alias
        || meta.delivery_queued_by_alias
        || meta.sent_by_name
        || '',
      ).trim() || null,
      handoff_trail: reconstructHandoffTrail({
        department: route,
        storedTrail: meta.handoff_trail,
        sentByAlias: meta.sent_by_name,
        queuedByAlias: meta.delivery_admin?.queued_by_alias || meta.delivery_queued_by_alias,
        driverName: meta.delivery_admin?.driver_name,
        deliveredByAlias: meta.delivery_admin?.delivered_by_alias,
        adminStage: meta.delivery_admin?.stage,
      }),
    });
  }
  return out;
}

async function listRepairsForTracking(sb) {
  const { listWarehouseReturnOrders } = await import('./warehouseReturnOrders.js');
  const { return_orders: repairs } = await listWarehouseReturnOrders(sb, { trackageOnly: true, limit: 400 });
  return (repairs || []).map((row) => {
    const dept = String(row.repair_department || 'carpentry').toLowerCase();
    const normalizedDept = dept.includes('uphol') ? 'upholstery' : (dept.includes('paint') ? 'painting' : 'carpentry');
    const customerName = String(row.customer_name || '').trim();
    const flow = String(row.lifecycle_badge || row.status || 'Repair').replace(/_/g, ' ');
    return {
      id: `repair:${row.id}`,
      track_kind: 'repair',
      return_number: row.return_number || row.id,
      repair_id: row.id,
      department: normalizedDept,
      department_label: productionDepartmentLabel(normalizedDept),
      product_name: String(row.assembly_name || row.customer_name || 'Repair').trim(),
      product_sku: '',
      product_qty: Math.max(1, Number(row.quantity) || 1),
      timer_status: row.timer_status || 'ready',
      flow_status: `${productionDepartmentLabel(normalizedDept)} · ${flow}`,
      accumulated_ms: Math.max(0, Number(row.accumulated_ms) || 0),
      elapsed_ms: Math.max(0, Number(row.elapsed_ms) || 0),
      timer_started_at: row.timer_started_at || null,
      started_at: row.work_started_at || row.created_at || null,
      completed_at: row.work_completed_at || null,
      customer_name: customerName || null,
      customer_phone: String(row.customer_phone || '').trim() || null,
      customer_order: Boolean(customerName),
      showroom_order: !customerName,
    };
  });
}

function normalizeTrackKindFilter(raw) {
  const k = String(raw || '').trim().toLowerCase();
  if (!k || k === 'all') return null;
  if (k === 'factory' || k === 'quote' || k === 'quote_order' || k === 'showroom' || k === 'repair') return k;
  return null;
}

function isCancelledFactoryJob(row) {
  return String(row?.status || '').trim().toLowerCase() === 'cancelled';
}

async function loadTableJobs(sb, table) {
  const ordered = await sb.from(table).select('*').order('started_at', { ascending: false }).limit(500);
  if (!ordered.error) return ordered.data || [];
  const { data, error } = await sb.from(table).select('*').limit(500);
  if (error) {
    if (/not found|does not exist/i.test(String(error.message || ''))) return [];
    throw new Error(error.message || `Failed to load ${table}`);
  }
  return data || [];
}

const DELIVERY_FLOW_RANK = Object.freeze({
  'ready for delivery': 1,
  'with driver': 2,
  delivered: 3,
});

function deliveryFlowRank(flowStatus) {
  return DELIVERY_FLOW_RANK[String(flowStatus || '').trim().toLowerCase()] || 0;
}

function applyQuoteCustomerToFactoryRow(row, quoteById) {
  const qid = String(row?.quote_id || '').trim();
  if (!qid) return row;
  const q = quoteById.get(qid);
  if (!q) return row;
  const quoteRank = deliveryFlowRank(q.flow_status);
  const jobRank = deliveryFlowRank(row.flow_status);
  const useQuoteDelivery = quoteRank > jobRank;
  return {
    ...row,
    product_name: q.product_name || row.product_name,
    quote_number: row.quote_number || q.quote_number || null,
    customer_name: row.customer_name || q.customer_name || null,
    customer_phone: row.customer_phone || q.customer_phone || null,
    showroom_order: row.showroom_order === true || q.showroom_order === true,
    customer_order: row.customer_order === true || q.customer_order === true,
    flow_status: useQuoteDelivery ? q.flow_status : row.flow_status,
    queued_by_alias: row.queued_by_alias || q.queued_by_alias || null,
    handoff_trail: (useQuoteDelivery && Array.isArray(q.handoff_trail) && q.handoff_trail.length)
      ? q.handoff_trail
      : row.handoff_trail,
  };
}

/** Unified Hassan / Orders tracking — all departments, flow status, no materials. */
export async function listProductionJobsForTracking(sb, {
  department = null,
  track_kind = null,
  limit = 500,
} = {}) {
  const deptFilter = normalizeDepartmentFilter(department);
  const kindFilter = normalizeTrackKindFilter(track_kind);
  const cap = Math.min(800, Math.max(1, Number(limit) || 500));

  const includeFactory = !kindFilter || kindFilter === 'factory';
  const includeQuote = !kindFilter || kindFilter === 'quote' || kindFilter === 'quote_order' || kindFilter === 'showroom';
  const includeRepair = !kindFilter || kindFilter === 'repair';

  const [upholstery, carpentry, painting, quoteRows, repairRows] = await Promise.all([
    !includeFactory || (deptFilter && deptFilter !== 'upholstery') ? [] : loadTableJobs(sb, TABLES.upholstery),
    !includeFactory || (deptFilter && deptFilter !== 'carpentry') ? [] : loadTableJobs(sb, TABLES.carpentry),
    !includeFactory || (deptFilter && deptFilter !== 'painting') ? [] : loadTableJobs(sb, TABLES.painting),
    includeQuote ? listQuoteOrdersForTracking(sb) : [],
    includeRepair ? listRepairsForTracking(sb) : [],
  ]);

  const quoteById = new Map((quoteRows || []).map((q) => [String(q.quote_id || ''), q]));
  const aliasByUid = new Map();
  const uids = [...new Set(
    [...upholstery, ...carpentry, ...painting]
      .map((row) => String(row?.accepted_by || '').trim())
      .filter(Boolean),
  )];
  if (uids.length) {
    try {
      const { getLoginAccessRecord } = await import('./loginAccess.js');
      const { resolveWarehouseMobileDisplayName } = await import('../../src/utils/warehouseMobileDisplayName.js');
      await Promise.all(uids.map(async (uid) => {
        const record = await getLoginAccessRecord(uid);
        const name = String(resolveWarehouseMobileDisplayName({ id: uid }, record) || '').trim();
        if (name) aliasByUid.set(uid, name);
      }));
    } catch {
      /* trail still reconstructs from stored names */
    }
  }

  const merged = [];

  for (const row of upholstery) {
    if (isCancelledFactoryJob(row)) continue;
    merged.push(applyQuoteCustomerToFactoryRow(toTrackingRow('upholstery', row, aliasByUid), quoteById));
  }
  for (const row of carpentry) {
    if (isCancelledFactoryJob(row)) continue;
    merged.push(applyQuoteCustomerToFactoryRow(toTrackingRow('carpentry', row, aliasByUid), quoteById));
  }
  for (const row of painting) {
    if (isCancelledFactoryJob(row)) continue;
    merged.push(applyQuoteCustomerToFactoryRow(toTrackingRow('painting', row, aliasByUid), quoteById));
  }

  for (const row of quoteRows) {
    if (kindFilter === 'showroom' && !row.showroom_order) continue;
    if (deptFilter && row.department !== deptFilter) continue;
    merged.push(row);
  }
  for (const row of repairRows) {
    if (deptFilter && row.department !== deptFilter) continue;
    merged.push(row);
  }

  const sorted = collapseProductionTrackingDisplayRows(sortProductionTrackingJobs(merged));

  return {
    jobs: sorted.slice(0, cap),
    departments: ['upholstery', 'carpentry', 'painting', 'aluminum'],
  };
}
