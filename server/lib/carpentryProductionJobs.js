import { resolveWarehouseFloor2Location } from '../../src/constants/warehouseFloorLocations.js';
import { requireWarehouseFloor2Location } from './productionFloor1StockPolicy.js';
import { newUuid } from './uuid.js';
import { recomputeWarehouseLocationStockServer } from './warehouseLocationStockRecompute.js';
import {
  listCarpentryCatalogProducts,
} from './carpentryCatalog.js';
import { readWarehouseFloor2WipImageUrl } from '../../src/utils/warehouseFloor2WipImage.js';
import { formatAssemblyDimensions } from '../../src/utils/warehouseAssemblySpecs.js';
import {
  adjustAssemblyInventory,
  resolveCarpentryStoreroomLocations,
} from './storeroomBomDeduction.js';
import {
  enrichManualMaterialLines,
  manualMaterialLinesNeedMetadataRepair,
} from './productionJobMaterials.js';
import { HANDOFF_EVENT, stampHandoffForUser } from './jobHandoffTrailWrite.js';

const JOBS = 'carpentry_production_jobs';
const RUNS = 'carpentry_production_runs';
const USAGE = 'carpentry_production_material_usage';
const ASSEMBLIES = 'warehouse_assemblies';
const LOCATIONS = 'locations';

const ACTIVE_STATUSES = new Set(['ready', 'running', 'paused']);

function stripUndefinedDeep(value) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (Array.isArray(value)) return value.map(stripUndefinedDeep).filter((v) => v !== undefined);
  if (typeof value !== 'object') return value;
  const out = {};
  for (const [key, val] of Object.entries(value)) {
    if (val === undefined) continue;
    out[key] = stripUndefinedDeep(val);
  }
  return out;
}

function normalizeJobStatus(status) {
  return String(status || '').trim().toLowerCase();
}

function computeElapsedMs(job, nowMs = Date.now()) {
  let ms = Math.max(0, Number(job.accumulated_ms) || 0);
  if (job.status === 'running' && job.timer_started_at) {
    const started = new Date(job.timer_started_at).getTime();
    if (Number.isFinite(started)) ms += Math.max(0, nowMs - started);
  }
  return ms;
}

async function enrichCarpentryJobsWithAssemblyPhotos(sb, jobs) {
  const list = Array.isArray(jobs) ? jobs : [jobs];
  const assemblyIds = [...new Set(
    list.map((j) => String(j.assembly_id || '').trim()).filter(Boolean),
  )];
  if (!assemblyIds.length) return list;
  const { data: assemblies } = await sb
    .from(ASSEMBLIES)
    .select('id, metadata, dim_length, dim_width, dim_height')
    .in('id', assemblyIds);
  const byId = new Map((assemblies || []).map((row) => [String(row.id), row]));
  return list.map((job) => {
    const asm = byId.get(String(job.assembly_id || ''));
    const wip = readWarehouseFloor2WipImageUrl(asm);
    const next = {
      ...job,
      floor2_image_url: wip || job.floor2_image_url || '',
      image_url: wip || job.image_url || '',
      product_image_url: wip || job.product_image_url || '',
    };
    if (asm) {
      next.dim_length = asm.dim_length ?? job.dim_length ?? null;
      next.dim_width = asm.dim_width ?? job.dim_width ?? null;
      next.dim_height = asm.dim_height ?? job.dim_height ?? null;
      const dims = formatAssemblyDimensions(asm);
      if (dims) next.dimensions_display = dims;
    }
    return next;
  });
}

async function serializeCarpentryJobForClient(sb, job) {
  const base = serializeJob(job);
  const [enriched] = await enrichCarpentryJobsWithAssemblyPhotos(sb, [base]);
  return enriched;
}

function serializeJob(job) {
  if (!job) return null;
  const qty = Math.max(1, Math.floor(Number(job.product_qty) || 1));
  return {
    job_id: job.id,
    id: job.id,
    assembly_id: job.assembly_id,
    product_name: job.product_name || '',
    product_sku: job.product_sku || '',
    product_qty: qty,
    status: job.status,
    accumulated_ms: Number(job.accumulated_ms) || 0,
    elapsed_ms: computeElapsedMs(job),
    timer_started_at: job.timer_started_at || null,
    started_at: job.started_at || null,
    completed_at: job.completed_at || null,
    accepted_by: job.accepted_by || null,
    manual_material_lines: Array.isArray(job.metadata?.manual_material_lines)
      ? job.metadata.manual_material_lines
      : [],
    floor2_push: Boolean(job.metadata?.floor2_push),
    floor2_image_url: String(job.floor2_image_url || '').trim(),
    image_url: String(job.image_url || job.floor2_image_url || '').trim(),
    dim_length: job.dim_length ?? null,
    dim_width: job.dim_width ?? null,
    dim_height: job.dim_height ?? null,
    dimensions_display: String(job.dimensions_display || '').trim() || undefined,
  };
}

async function loadJob(sb, jobId) {
  const id = String(jobId || '').trim();
  if (!id) throw new Error('job_id required');
  const { data, error } = await sb.from(JOBS).select('*').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message || 'Failed to load job');
  if (!data?.id) throw new Error('Job not found');
  return data;
}

async function saveJobPatch(sb, jobId, patch) {
  const now = new Date().toISOString();
  const { data, error } = await sb.from(JOBS).update({ ...patch, updated_at: now }).eq('id', jobId).select('*');
  if (error) throw new Error(error.message || 'Failed to update job');
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.id) return loadJob(sb, jobId);
  return row;
}

async function loadCarpentryProductContext(sb, assemblyId) {
  const productId = String(assemblyId || '').trim();
  if (!productId) throw new Error('assembly_id required');

  const [{ data: assembly, error: aErr }, carpentryLocs] = await Promise.all([
    sb.from(ASSEMBLIES).select('id, name, family_sku, metadata, item_kind').eq('id', productId).maybeSingle(),
    resolveCarpentryStoreroomLocations(sb),
  ]);
  if (aErr) throw new Error(aErr.message || 'Failed to load product');
  if (!assembly?.id) throw new Error('Product not found');
  if (carpentryLocs.length < 1) {
    throw new Error('Carpentry warehouses not configured — run seedCarpentryWarehouseLocations.js');
  }

  const catalog = listCarpentryCatalogProducts([assembly]);
  const product = catalog[0];
  if (!product) throw new Error('Product is not in the Carpentry catalog');
  return { productId, product, carpentryLocs, assembly };
}

export async function startCarpentryProductionJob(sb, {
  assemblyId,
  productQty = 1,
  userId = null,
}) {
  const requestedQty = Math.floor(Number(productQty) || 1);
  if (requestedQty !== 1) {
    throw new Error('Each job is one product only (qty 1). Start a new job for another unit.');
  }

  const ctx = await loadCarpentryProductContext(sb, assemblyId);

  const now = new Date().toISOString();
  const jobId = newUuid();
  const metadata = await stampHandoffForUser({
    channel: 'carpentry_workshop_app',
    material_usage_rows: [],
    manual_material_lines: [],
    storeroom_location_ids: ctx.carpentryLocs.map((l) => l.id).filter(Boolean),
  }, HANDOFF_EVENT.RECEIVED_ACCEPTED, userId, now);
  const row = stripUndefinedDeep({
    id: jobId,
    assembly_id: ctx.productId,
    product_name: String(ctx.assembly.name || '').trim(),
    product_sku: String(ctx.assembly.family_sku || '').trim(),
    product_qty: 1,
    status: 'ready',
    accumulated_ms: 0,
    timer_started_at: null,
    started_at: now,
    completed_at: null,
    accepted_by: userId || null,
    metadata,
    created_at: now,
    updated_at: now,
  });

  const { data: inserted, error: insErr } = await sb.from(JOBS).insert(row).select('*').single();
  if (insErr) throw new Error(insErr.message || 'Failed to create carpentry job');
  if (!inserted?.id) throw new Error('Failed to create carpentry job (no row returned)');

  return { job: await serializeCarpentryJobForClient(sb, inserted) };
}

/** Carpentry app Manufacture — job only; BOM + Floor 2 WIP on finish (Floor 1 unchanged). */
export async function startCarpentryCatalogManufactureJob(sb, {
  assemblyId,
  productQty = 1,
  userId = null,
}) {
  const qty = Math.max(1, Math.floor(Number(productQty) || 1));
  const ctx = await loadCarpentryProductContext(sb, assemblyId);

  const { data: locRows, error: locErr } = await sb.from(LOCATIONS).select('id, name');
  if (locErr) throw new Error(locErr.message || 'Failed to load locations');
  requireWarehouseFloor2Location(locRows);

  const now = new Date().toISOString();
  const jobId = newUuid();
  const metadata = await stampHandoffForUser({
    channel: 'carpentry_workshop_app',
    catalog_manufacture: true,
    material_usage_rows: [],
    manual_material_lines: [],
    storeroom_location_ids: ctx.carpentryLocs.map((l) => l.id).filter(Boolean),
  }, HANDOFF_EVENT.RECEIVED_ACCEPTED, userId, now);
  const row = stripUndefinedDeep({
    id: jobId,
    assembly_id: ctx.productId,
    product_name: String(ctx.assembly.name || '').trim(),
    product_sku: String(ctx.assembly.family_sku || '').trim(),
    product_qty: qty,
    status: 'ready',
    accumulated_ms: 0,
    timer_started_at: null,
    started_at: now,
    completed_at: null,
    accepted_by: userId || null,
    metadata,
    created_at: now,
    updated_at: now,
  });

  const { data: inserted, error: insErr } = await sb.from(JOBS).insert(row).select('*').single();
  if (insErr) throw new Error(insErr.message || 'Failed to create carpentry manufacture job');
  if (!inserted?.id) throw new Error('Failed to create carpentry manufacture job (no row returned)');

  return {
    job: await serializeCarpentryJobForClient(sb, inserted),
    job_id: inserted.id,
    assembly_id: ctx.productId,
    product_qty: qty,
  };
}

export async function listCarpentryProductionJobs(sb, { activeOnly = true, limit = 200 } = {}) {
  const { data, error } = await sb.from(JOBS).select('*');
  if (error) {
    if (/not found|does not exist/i.test(String(error.message || ''))) {
      return { jobs: [], tableMissing: true };
    }
    throw new Error(error.message || 'Failed to list carpentry jobs');
  }
  let rows = data || [];
  if (activeOnly) {
    rows = rows.filter((r) => ACTIVE_STATUSES.has(normalizeJobStatus(r.status)));
  }
  rows.sort((a, b) => String(b.started_at || '').localeCompare(String(a.started_at || '')));
  const cap = Math.min(500, Math.max(1, Number(limit) || 200));
  const jobs = [];
  const now = new Date().toISOString();
  for (const row of rows.slice(0, cap)) {
    const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
    const lines = await enrichManualMaterialLines(sb, meta.manual_material_lines, {
      usageRows: meta.material_usage_rows,
    });
    if (manualMaterialLinesNeedMetadataRepair(meta.manual_material_lines, lines)) {
      await sb.from(JOBS).update({
        metadata: { ...meta, manual_material_lines: lines },
        updated_at: now,
      }).eq('id', row.id);
    }
    const base = serializeJob(row);
    jobs.push({ ...base, manual_material_lines: lines });
  }
  const withPhotos = await enrichCarpentryJobsWithAssemblyPhotos(sb, jobs);
  return { jobs: withPhotos };
}

export async function pauseCarpentryProductionJob(sb, { jobId, userId }) {
  const job = await loadJob(sb, jobId);
  if (!ACTIVE_STATUSES.has(normalizeJobStatus(job.status))) throw new Error('Job is not active');
  if (job.status !== 'running') return { job: await serializeCarpentryJobForClient(sb, job) };
  const now = Date.now();
  const accumulated = computeElapsedMs(job, now);
  const updated = await saveJobPatch(sb, job.id, {
    status: 'paused',
    accumulated_ms: accumulated,
    timer_started_at: null,
    paused_at: new Date(now).toISOString(),
  });
  return { job: await serializeCarpentryJobForClient(sb, updated) };
}

export async function resumeCarpentryProductionJob(sb, { jobId, userId }) {
  const job = await loadJob(sb, jobId);
  if (!ACTIVE_STATUSES.has(normalizeJobStatus(job.status))) throw new Error('Job is not active');
  if (job.status === 'running') return { job: await serializeCarpentryJobForClient(sb, job) };
  if (job.status !== 'paused' && job.status !== 'ready') throw new Error('Job cannot be started');
  const nowIso = new Date().toISOString();
  const metadata = await stampHandoffForUser(job.metadata || {}, HANDOFF_EVENT.RECEIVED_ACCEPTED, userId, nowIso);
  const updated = await saveJobPatch(sb, job.id, {
    status: 'running',
    timer_started_at: nowIso,
    paused_at: null,
    metadata,
  });
  return { job: await serializeCarpentryJobForClient(sb, updated) };
}

export async function finishCarpentryProductionJob(sb, {
  jobId,
  userId = null,
  producedBy = '',
  preferredStoreroomLocationId = null,
  destination = 'delivery',
  stock_op_id: stockOpId = null,
}) {
  const destRaw = String(destination || 'delivery').trim().toLowerCase();
  const job = await loadJob(sb, jobId);
  if (!ACTIVE_STATUSES.has(normalizeJobStatus(job.status))) throw new Error('Job is not active');

  const productId = String(job.assembly_id || '').trim();
  const meta = job.metadata || {};
  const qty = Math.max(1, Math.floor(Number(job.product_qty) || 1));
  const linkedQuoteIdRaw = String(meta.quote_id || meta.carpentry_quote_id || job.quote_id || '').trim();
  const catalogManufacture = meta.catalog_manufacture === true || !linkedQuoteIdRaw;
  const dest = catalogManufacture
    ? 'floor2'
    : (destRaw === 'painting' ? 'painting' : 'delivery');
  const linkedQuoteId = dest === 'floor2' ? '' : linkedQuoteIdRaw;
  let materialUsageRows = Array.isArray(meta.material_usage_rows) ? meta.material_usage_rows : [];
  const storeroomIds = Array.isArray(meta.storeroom_location_ids) ? meta.storeroom_location_ids : [];

  const { data: locRows, error: locErr } = await sb.from(LOCATIONS).select('id, name');
  if (locErr) throw new Error(locErr.message || 'Failed to load locations');
  const outputLocationId = requireWarehouseFloor2Location(locRows);

  let runId = null;
  let manufactureResult = null;
  if (catalogManufacture) {
    if (meta.catalog_manufacture === true) {
      const { completeCarpentryCatalogManufacture } = await import('./carpentryManufacture.js');
      const finishOpId = String(stockOpId || meta.pending_manufacture_stock_op_id || '').trim() || newUuid();
      if (finishOpId !== meta.pending_manufacture_stock_op_id) {
        await sb.from(JOBS).update({
          metadata: { ...meta, pending_manufacture_stock_op_id: finishOpId },
          updated_at: new Date().toISOString(),
        }).eq('id', job.id);
      }
      manufactureResult = await completeCarpentryCatalogManufacture(sb, {
        assemblyId: productId,
        productQty: qty,
        userId,
        producedBy,
        carpentryJobId: job.id,
        preferredStoreroomLocationId,
        stock_op_id: finishOpId,
      });
      runId = manufactureResult.run_id;
    } else if (productId && outputLocationId) {
      const { adjustAssemblyInventory } = await import('./storeroomBomDeduction.js');
      await adjustAssemblyInventory(sb, productId, outputLocationId, qty);
      await recomputeWarehouseLocationStockServer(sb, outputLocationId);
    }
  }
  if (!catalogManufacture) {
    const now = new Date().toISOString();
    const finalElapsed = computeElapsedMs(job);
    runId = newUuid();
    const { error: runErr } = await sb.from(RUNS).insert({
      id: runId,
      source: 'carpentry_floor',
      quote_id: linkedQuoteId || null,
      assembly_id: productId,
      product_qty: qty,
      started_at: job.started_at || now,
      completed_at: now,
      accepted_by: userId,
      metadata: {
        channel: 'carpentry_workshop_app',
        carpentry_job_id: job.id,
        elapsed_ms: finalElapsed,
      },
      created_at: now,
    });
    if (runErr && !/not found|does not exist/i.test(String(runErr.message || ''))) {
      throw new Error(runErr.message || 'Failed to save production run');
    }
    if (!runErr && materialUsageRows.length) {
      for (const row of materialUsageRows) {
        await sb.from(USAGE).insert({
          id: newUuid(),
          run_id: runId,
          material_assembly_id: row.material_assembly_id,
          warehouse_location_id: row.warehouse_location_id,
          quantity: row.quantity,
          uom: row.uom,
          created_at: now,
        });
      }
    }

    for (const locId of storeroomIds) {
      if (locId) await recomputeWarehouseLocationStockServer(sb, locId);
    }
    if (meta.floor2_push && outputLocationId && !meta.delivery_admin) {
      await recomputeWarehouseLocationStockServer(sb, outputLocationId);
    }
  }

  const now = new Date().toISOString();
  const finalElapsed = computeElapsedMs(job);

  let floor1Credited = false;
  let deliveryQueued = false;
  let sentToPainting = false;

  const updated = await saveJobPatch(sb, job.id, {
    status: 'completed',
    completed_at: now,
    accumulated_ms: finalElapsed,
    timer_started_at: null,
    metadata: {
      ...meta,
      ...(linkedQuoteId ? { quote_id: linkedQuoteId, carpentry_quote_id: linkedQuoteId } : {}),
      production_run_id: runId || null,
      finish_destination: dest,
      floor1_credited: floor1Credited,
      floor2_wip_credited: dest === 'floor2' || catalogManufacture,
      catalog_manufacture: catalogManufacture || meta.catalog_manufacture === true,
      production_locked: true,
      floor1_awaiting_hassan: false,
      pending_floor1_credit: null,
    },
  });

  if (dest === 'delivery' && linkedQuoteId && !meta.catalog_manufacture) {
    try {
      const { printQuoteOrderLabelsForQuote } = await import('./quoteProductionRouting.js');
      await printQuoteOrderLabelsForQuote(sb, {
        quoteId: linkedQuoteId,
        printedBy: producedBy || 'Carpentry workshop',
        qtyFallback: qty,
      });
    } catch (labelErr) {
      console.warn('[carpentryProductionJobs] order label print failed:', labelErr?.message || labelErr);
    }
  } else if (dest === 'delivery' && !meta.catalog_manufacture) {
    try {
      const { enqueueWarehouseProductionLabelJob } = await import('./productionLabelPrint.js');
      const labelName = String(job.product_name || '').trim();
      if (labelName) {
        await enqueueWarehouseProductionLabelJob(sb, {
          name: labelName,
          sku: String(job.product_sku || meta.quote_number || labelName).trim(),
          qty,
          printedBy: producedBy || 'Carpentry workshop',
          source: 'quote_production_complete',
          printedAt: new Date(),
          customerName: meta.customer_name,
          customerPhone: meta.customer_phone,
          quoteNumber: meta.quote_number,
        });
      }
    } catch (labelErr) {
      console.warn('[carpentryProductionJobs] delivery label print failed:', labelErr?.message || labelErr);
    }
  }

  if (dest === 'painting' && !catalogManufacture) {
    if (linkedQuoteId) {
      const { sendCarpentryQuoteToPaintingDepartment } = await import('./paintingProductionJobs.js');
      await sendCarpentryQuoteToPaintingDepartment(sb, {
        quoteId: linkedQuoteId,
        productQty: qty,
        userId,
        skipClientEnrichment: true,
      });
      sentToPainting = true;
    } else if (productId) {
      const { sendAssemblyToPaintingDepartment } = await import('./paintingProductionJobs.js');
      await sendAssemblyToPaintingDepartment(sb, {
        assemblyId: productId,
        productQty: qty,
        userId,
      });
      sentToPainting = true;
    }
  } else if (productId && dest === 'delivery' && !catalogManufacture) {
    const { registerProductionJobAwaitingDriver } = await import('./warehouseDeliveryAdminQueue.js');
    await registerProductionJobAwaitingDriver(sb, {
      jobsTable: JOBS,
      jobRow: { id: job.id, product_name: job.product_name, metadata: updated?.metadata || meta },
      assemblyId: productId,
      assemblyName: String(job.product_name || '').trim(),
      qty,
      department: 'carpentry',
      quoteId: linkedQuoteId || null,
      userId,
      queuedByAlias: producedBy,
    });
    deliveryQueued = true;
  }

  if (!meta.catalog_manufacture) {
    try {
      const { queueCarpentryProductionWhatsApp, resolveCarpentryWhatsAppAlias } = await import(
        './carpentryProductionWhatsAppNotify.js'
      );
      const alias = producedBy || await resolveCarpentryWhatsAppAlias(null, userId);
      queueCarpentryProductionWhatsApp({
        kind: 'orderComplete',
        orderSource: 'manufacture',
        producedBy: alias,
        status: 'Completed',
        products: [{
          name: String(job.product_name || 'Product').trim(),
          qty,
          remainingQty: 0,
        }],
      });
    } catch (waErr) {
      console.warn('[carpentry-job-finish] WhatsApp notify failed:', waErr?.message || waErr);
    }
  }

  return {
    job: serializeJob(updated),
    run_id: runId || null,
    assembly_id: productId,
    finish_destination: dest,
    floor1_credited: floor1Credited,
    sent_to_painting: sentToPainting,
    delivery_admin_awaiting_driver: deliveryQueued,
    ...(manufactureResult ? { product_qty: manufactureResult.product_qty } : {}),
  };
}

export async function listCarpentryManufactureCandidates(sb) {
  const [{ data: assemblies, error: aErr }, { data: locRows, error: locErr }] = await Promise.all([
    sb.from(ASSEMBLIES).select('id, name, family_sku, item_kind, metadata, category_id, image_url, dim_length, dim_width, dim_height'),
    sb.from(LOCATIONS).select('id, name'),
  ]);
  if (aErr) throw new Error(aErr.message || 'Failed to load catalog');
  if (locErr) throw new Error(locErr.message || 'Failed to load locations');

  const carpentryRows = listCarpentryCatalogProducts(assemblies || []);
  const floor2Loc = resolveWarehouseFloor2Location(locRows || []);
  const floor2Id = floor2Loc?.id ? String(floor2Loc.id) : '';
  let floor2QtyByAssembly = new Map();
  if (floor2Id) {
    const { data: invRows } = await sb
      .from('warehouse_assembly_inventory')
      .select('assembly_id, quantity')
      .eq('location_id', floor2Id);
    floor2QtyByAssembly = new Map(
      (invRows || []).map((r) => [String(r.assembly_id), Math.max(0, Number(r.quantity) || 0)]),
    );
  }

  const assemblyById = new Map((assemblies || []).map((row) => [String(row.id), row]));
  const products = carpentryRows.map((p) => {
    const id = String(p.id);
    const raw = assemblyById.get(id) || {};
    const floor2ImageUrl = readWarehouseFloor2WipImageUrl(raw);
    return {
      id,
      raw_assembly_id: id,
      name: p.name,
      raw_name: p.name,
      family_sku: p.family_sku || '',
      material_count: (p.materials || []).length,
      materials: p.materials || [],
      floor2_qty: floor2QtyByAssembly.get(id) || 0,
      image_url: '',
      floor2_image_url: floor2ImageUrl,
      metadata: raw?.metadata || {},
      dim_length: raw?.dim_length ?? null,
      dim_width: raw?.dim_width ?? null,
      dim_height: raw?.dim_height ?? null,
    };
  });

  return { products };
}
