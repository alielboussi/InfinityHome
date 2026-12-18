import {
  computeProductionFlowStatus,
  productTitleForTrackingJob,
  productionDepartmentLabel,
} from './productionJobFlowStatus';
import {
  collapseProductionTrackingDisplayRows,
  isProductionTrackingRowHidden,
} from './productionTrackingListUi';
import { reconstructHandoffTrail } from './jobHandoffTrail.js';

function assemblyKey(department, job) {
  if (department === 'upholstery') {
    return String(job.finished_assembly_id || job.assembly_id || '').trim();
  }
  return String(job.assembly_id || '').trim();
}

export function jobToTrackingRow(department, job) {
  const meta = job?.metadata && typeof job.metadata === 'object' ? job.metadata : {};
  const status = String(job?.status || '').trim().toLowerCase();
  const qty = Math.max(1, Math.floor(Number(job?.product_qty) || 1));
  const quoteId = String(meta.carpentry_quote_id || meta.quote_id || '').trim() || null;
  const quoteLineId = String(meta.quote_line_id || '').trim() || null;
  const showroom = job.showroom_order === true || meta.showroom_order === true;
  const customerName = String(job.customer_name || meta.customer_name || '').trim();
  const customerPhone = String(job.customer_phone || meta.customer_phone || '').trim();
  const customer = !showroom && (
    job.customer_order === true || meta.customer_order === true || Boolean(customerName) || Boolean(quoteId)
  );
  return {
    id: String(job.job_id || job.id || ''),
    track_kind: 'factory',
    production_job_id: String(job.job_id || job.id || ''),
    quote_id: quoteId,
    quote_line_id: quoteLineId,
    quote_number: String(job.quote_number || meta.quote_number || '').trim() || null,
    department,
    department_label: productionDepartmentLabel(department),
    assembly_id: assemblyKey(department, job),
    product_name: productTitleForTrackingJob({
      product_name: job.product_name,
      finished_name: job.finished_name,
      raw_name: job.raw_name,
      assembly_id: job.assembly_id,
    }),
    product_sku: String(job.product_sku || job.finished_sku || '').trim(),
    product_qty: qty,
    timer_status: status,
    flow_status: computeProductionFlowStatus(department, { status, metadata: meta, ...job }),
    accumulated_ms: Number(job.accumulated_ms) || 0,
    elapsed_ms: Number(job.elapsed_ms) || Number(job.accumulated_ms) || 0,
    timer_started_at: job.timer_started_at || null,
    started_at: job.started_at || null,
    completed_at: job.completed_at || null,
    customer_name: customerName || null,
    customer_phone: customerPhone || null,
    showroom_order: showroom,
    customer_order: customer,
    catalog_manufacture: meta.catalog_manufacture === true || job.catalog_manufacture === true,
    painting_phase: String(job.painting_phase || meta.painting_phase || '').trim() || null,
    sent_by_alias: String(job.sent_by_alias || meta.sent_by_name || '').trim() || null,
    queued_by_alias: String(
      meta.delivery_admin?.queued_by_alias || meta.delivery_queued_by_alias || '',
    ).trim() || null,
    handoff_trail: reconstructHandoffTrail({
      department,
      storedTrail: meta.handoff_trail,
      sentByAlias: job.sent_by_alias || meta.sent_by_name,
      acceptedByAlias: job.accepted_by_alias || '',
      paintingAcceptedAlias: meta.painting_accepted_by_alias,
      queuedByAlias: meta.delivery_admin?.queued_by_alias || meta.delivery_queued_by_alias,
      driverName: meta.delivery_admin?.driver_name,
      deliveredByAlias: meta.delivery_admin?.delivered_by_alias,
      adminStage: meta.delivery_admin?.stage,
    }),
  };
}

/** Client merge when `production-jobs-tracking-list` is not deployed yet. */
export function aluminumQuoteToTrackingRow(quote) {
  const q = quote || {};
  const status = String(q.status || q.timer_status || '').toLowerCase();
  const completed = Boolean(q.completed_at);
  const accepted = Boolean(q.accepted_at);
  let timerStatus = 'ready';
  if (completed) timerStatus = 'completed';
  else if (status === 'paused') timerStatus = 'paused';
  else if (accepted || status === 'running') timerStatus = 'running';
  return {
    id: `quote:${q.quote_id || q.id}`,
    track_kind: q.showroom_order ? 'showroom_order' : 'quote_order',
    quote_id: q.quote_id || q.id,
    quote_number: q.quote_number || null,
    department: 'aluminum',
    department_label: productionDepartmentLabel('aluminum'),
    product_name: q.quote_number || q.customer_name || 'Aluminum order',
    product_sku: '',
    product_qty: Math.max(1, Number(q.lines?.length) || 1),
    timer_status: timerStatus,
    flow_status: completed
      ? 'Production complete'
      : (accepted ? 'In Aluminum' : 'Awaiting Aluminum'),
    accumulated_ms: 0,
    elapsed_ms: 0,
    started_at: q.accepted_at || q.sent_to_production_at || null,
    completed_at: q.completed_at || null,
    customer_name: q.customer_name || null,
    customer_phone: q.customer_phone || null,
    showroom_order: q.showroom_order === true,
    customer_order: q.showroom_order !== true,
  };
}

export function mergeProductionJobsTrackingClient({
  upholstery = [],
  carpentry = [],
  painting = [],
  aluminum = [],
  department = null,
} = {}) {
  const deptFilter = String(department || '').trim().toLowerCase();
  const merged = [];
  if (!deptFilter || deptFilter === 'all' || deptFilter === 'upholstery') {
    for (const job of upholstery) {
      const row = jobToTrackingRow('upholstery', job);
      if (isProductionTrackingRowHidden(row)) continue;
      merged.push(row);
    }
  }
  if (!deptFilter || deptFilter === 'all' || deptFilter === 'carpentry') {
    for (const job of carpentry) {
      const row = jobToTrackingRow('carpentry', job);
      if (isProductionTrackingRowHidden(row)) continue;
      merged.push(row);
    }
  }
  if (!deptFilter || deptFilter === 'all' || deptFilter === 'painting') {
    for (const job of painting) {
      const row = jobToTrackingRow('painting', job);
      if (isProductionTrackingRowHidden(row)) continue;
      merged.push(row);
    }
  }
  if (!deptFilter || deptFilter === 'all' || deptFilter === 'aluminum') {
    for (const job of aluminum) {
      const row = aluminumQuoteToTrackingRow(job);
      if (isProductionTrackingRowHidden(row)) continue;
      merged.push(row);
    }
  }

  const jobs = collapseProductionTrackingDisplayRows(merged);
  return {
    jobs,
    departments: ['upholstery', 'carpentry', 'painting', 'aluminum'],
  };
}
