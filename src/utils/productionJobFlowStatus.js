/** Hassan portal + Orders app — unified workshop job lifecycle labels. */

const ACTIVE_STATUSES = new Set(['ready', 'running', 'paused']);

const DEPARTMENT_LABELS = Object.freeze({
  upholstery: 'Upholstery',
  carpentry: 'Carpentry',
  painting: 'Painting',
  aluminum: 'Aluminum',
});

export function productionDepartmentLabel(department) {
  const d = String(department || '').trim().toLowerCase();
  return DEPARTMENT_LABELS[d] || (d ? d.charAt(0).toUpperCase() + d.slice(1) : '—');
}

function deliveryAdminStage(meta) {
  const admin = meta?.delivery_admin && typeof meta.delivery_admin === 'object' ? meta.delivery_admin : {};
  return String(admin.stage || '').trim().toLowerCase();
}

/**
 * Flow status for a production job row (server metadata + timer status).
 * @param {'upholstery'|'carpentry'|'painting'|'aluminum'} department
 * @param {object} job — raw or serialized; needs status + metadata
 */
export function computeProductionFlowStatus(department, job) {
  const dept = String(department || '').trim().toLowerCase();
  const status = String(job?.status || '').trim().toLowerCase();
  const meta = job?.metadata && typeof job.metadata === 'object' ? job.metadata : {};

  if (dept === 'painting') {
    if (status === 'cancelled') return 'Cancelled';
    if (ACTIVE_STATUSES.has(status)) {
      const phase = String(meta.painting_phase || job.painting_phase || '').trim().toLowerCase();
      if (phase === 'finishing') return 'In Painting — Finishing';
      if (phase === 'foundation') return 'In Painting — Foundation';
      return 'In Painting';
    }
    if (status === 'completed') {
      const dest = String(meta.finish_destination || job.finish_destination || '').toLowerCase();
      const stage = deliveryAdminStage(meta);
      if (dest === 'floor1' || meta.floor1_credited === true) {
        return 'Sent to Floor 1 for Storage';
      }
      if (stage === 'delivery_completed') return 'Delivered';
      if (stage === 'collected_by_driver') return 'With driver';
      if (stage === 'awaiting_driver' || dest === 'delivery') return 'Ready For Delivery';
      return 'Completed';
    }
    return 'In Painting';
  }

  if (status === 'cancelled') return 'Cancelled';

  if (ACTIVE_STATUSES.has(status)) {
    if (dept === 'carpentry') return 'In Carpentry';
    if (dept === 'upholstery') return 'In Upholstery';
    if (dept === 'painting') return 'In Painting';
    if (dept === 'aluminum') return 'In Aluminum';
    return 'In production';
  }

  if (status === 'completed') {
    const stage = deliveryAdminStage(meta);
    if (stage === 'awaiting_driver') return 'Ready For Delivery';
    if (stage === 'collected_by_driver') return 'With driver';
    if (stage === 'delivery_completed') return 'Delivered';
    if (meta.catalog_manufacture) return 'Completed';
    return 'Completed';
  }

  return 'In production';
}

export function isActiveProductionJobStatus(status) {
  return ACTIVE_STATUSES.has(String(status || '').trim().toLowerCase());
}

/** Status text colors (Hassan tracking + Orders cards). */
export const PRODUCTION_FLOW_STATUS_COLORS = Object.freeze({
  painting: '#7c3aed',
  carpentry: '#ea580c',
  upholstery: '#0d9488',
  aluminum: '#0369a1',
  ready: '#16a34a',
  driver: '#d97706',
  delivered: '#16a34a',
  completed: '#16a34a',
  floor1: '#2563eb',
  cancelled: '#dc2626',
  active: '#0369a1',
});

/** CSS / card color key for a flow-status label. */
export function productionFlowStatusTone(flowStatus) {
  const s = String(flowStatus || '').trim().toLowerCase();
  if (s.includes('cancel')) return 'cancelled';
  if (s.includes('ready for delivery')) return 'ready';
  if (s.includes('with driver')) return 'driver';
  if (s === 'delivered' || s.startsWith('delivered')) return 'delivered';
  if (s.includes('floor 1')) return 'floor1';
  if (s.includes('painting')) return 'painting';
  if (s.includes('carpentry')) return 'carpentry';
  if (s.includes('upholstery')) return 'upholstery';
  if (s.includes('aluminum')) return 'aluminum';
  if (s.includes('completed')) return 'completed';
  return 'active';
}

export function productionFlowStatusColor(flowStatus) {
  const tone = productionFlowStatusTone(flowStatus);
  return PRODUCTION_FLOW_STATUS_COLORS[tone] || PRODUCTION_FLOW_STATUS_COLORS.active;
}

export function productTitleForTrackingJob(row) {
  if (!row) return '—';
  return (
    row.product_name
    || row.finished_name
    || row.raw_name
    || row.assembly_name
    || row.assembly_id
    || '—'
  );
}
