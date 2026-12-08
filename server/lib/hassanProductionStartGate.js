import { HASSAN_AWAD } from '../../src/accessControl.js';

export function isHassanOriginatedProductionOrder(routing = {}) {
  const sentBy = String(routing?.sent_by || '').trim().toLowerCase();
  const hassanId = String(HASSAN_AWAD.id || '').trim().toLowerCase();
  return Boolean(sentBy && hassanId && sentBy === hassanId);
}

function materialLinesFromMeta(meta = {}) {
  const manual = Array.isArray(meta.manual_material_lines) ? meta.manual_material_lines : [];
  const usage = Array.isArray(meta.material_usage_rows) ? meta.material_usage_rows : [];
  return { manual, usage };
}

/** Hassan showroom orders: at least one accepted material line before Start Order. */
export async function assertHassanShowroomMaterialsBeforeStart(sb, routing = {}) {
  if (!isHassanOriginatedProductionOrder(routing)) return;
  const meta = routing.metadata && typeof routing.metadata === 'object' ? routing.metadata : {};
  if (meta.showroom_order !== true) return;
  if (meta.customer_order === true) return;

  const { manual, usage } = materialLinesFromMeta(meta);
  const hasManual = manual.some((row) => row && (Number(row.quantity) > 0 || row.material_assembly_id || row.assembly_id));
  const hasUsage = usage.some((row) => row && Number(row.quantity) > 0);
  if (hasManual || hasUsage) return;

  const qid = String(routing.quote_id || '').trim();
  if (qid) {
    const { data: runs } = await sb
      .from('carpentry_production_runs')
      .select('id')
      .eq('quote_id', qid)
      .is('completed_at', null)
      .limit(1);
    const runId = runs?.[0]?.id;
    if (runId) {
      const { count } = await sb
        .from('carpentry_production_material_usage')
        .select('id', { count: 'exact', head: true })
        .eq('run_id', runId);
      if (Number(count) > 0) return;
    }
  }

  throw new Error('Scan required materials before starting this showroom order.');
}

/** Hassan customer orders may start before materials (exception). */
export function assertHassanCustomerOrderMayStartWithoutMaterials(routing = {}) {
  if (!isHassanOriginatedProductionOrder(routing)) return;
  const meta = routing.metadata && typeof routing.metadata === 'object' ? routing.metadata : {};
  if (meta.showroom_order === true) return;
  // customer / named orders: no material prerequisite on accept
}