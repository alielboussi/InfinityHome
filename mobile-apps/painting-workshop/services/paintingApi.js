import { warehouseMobileRequest } from '../shared/warehouseMobileApi';

export async function fetchPaintingAccess() {
  const payload = await warehouseMobileRequest('painting-access-self');
  return {
    allowed: Boolean(payload?.allowed),
    displayName: payload?.display_name || null,
    grant: payload?.grant || null,
  };
}

export async function fetchPaintingProductionJobs({ activeOnly = true } = {}) {
  const payload = await warehouseMobileRequest('painting-job-list', { active_only: activeOnly });
  return payload?.jobs || [];
}

export async function fetchPaintingReturnOrders() {
  const payload = await warehouseMobileRequest('return-order-list', {
    for_production: true,
    repair_department: 'painting',
  });
  return payload?.return_orders || [];
}

export async function pausePaintingProductionJob(jobId) {
  return warehouseMobileRequest('painting-job-pause', { job_id: jobId });
}

export async function resumePaintingProductionJob(jobId) {
  return warehouseMobileRequest('painting-job-resume', { job_id: jobId });
}

export async function setPaintingProductionJobPhase(jobId, phase) {
  return warehouseMobileRequest('painting-job-set-phase', { job_id: jobId, phase });
}

export async function setPaintingProductionJobUnitsCompleted(jobId, completedCount) {
  return warehouseMobileRequest('painting-job-check-unit', {
    job_id: jobId,
    completed_count: completedCount,
  });
}

export async function finishPaintingProductionJob(
  jobId,
  { destination = 'delivery', confirm_text: confirmText = 'OK' } = {},
) {
  const confirm = /^ok$/i.test(String(confirmText || '').trim()) ? 'OK' : String(confirmText || 'OK').trim() || 'OK';
  return warehouseMobileRequest('painting-job-finish', {
    job_id: jobId,
    destination: destination === 'floor1' ? 'floor1' : 'delivery',
    confirm_text: confirm,
    confirm_ok: confirm,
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
