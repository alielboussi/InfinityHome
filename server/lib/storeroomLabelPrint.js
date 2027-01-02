import { readCountryOfOrigin } from '../../src/utils/countryOfOrigin.js';
import { isZebraWeblinkPrintConfigured, sendZplToZebraPrinter } from './zebraSendFileToPrinter.js';
import { previewNeedsPhotoWarning } from './storeroomLabelV2Render.js';
import { renderResolvedLabel } from './labelTemplateRender.js';
import { snapshotLabelJob } from './labelSettingsStore.js';
import { resolveRouteLayout } from './labelPrintRouting.js';
import {
  STOREROOM_LABEL_KIND,
  dedupeStoreroomLabelSelections,
  validateStoreroomLabelCopies,
} from '../../src/utils/storeroomLabelV2.js';
import { listStoreroomLocations } from '../../src/constants/carpentryWarehouses.js';
import { parseStoreroomMaterialMeta } from '../../src/utils/productionPortalCatalog.js';
import { packagingFromAssembly } from '../../src/utils/storeroomPackaging.js';
import { readProductGroupId, readVariantName } from '../../src/utils/warehouseProductGroups.js';
import { formatZebraPrintError } from './formatZebraPrintError.js';

const recentPrintIds = new Map();
const PRINT_ID_TTL_MS = 10 * 60 * 1000;

function rememberPrintId(id) {
  const key = String(id || '').trim();
  if (!key) return false;
  const now = Date.now();
  for (const [k, at] of recentPrintIds) {
    if (now - at > PRINT_ID_TTL_MS) recentPrintIds.delete(k);
  }
  if (recentPrintIds.has(key)) return true;
  recentPrintIds.set(key, now);
  return false;
}

export function isStoreroomMaterialAssembly(assembly) {
  return assembly?.metadata?.storeroom?.is_storeroom_material === true;
}

export async function assertStoreroomLocationScope(sb, locationId) {
  const lid = String(locationId || '').trim();
  if (!lid) {
    const err = new Error('Select a specific storeroom before printing.');
    err.status = 400;
    throw err;
  }
  const { data: locs, error } = await sb.from('locations').select('id, name, metadata');
  if (error) throw new Error(error.message || 'Failed to load locations');
  const rooms = listStoreroomLocations(locs || []);
  const room = rooms.find((r) => String(r.id) === lid);
  if (!room) {
    const err = new Error('Print location is not a storeroom.');
    err.status = 403;
    throw err;
  }
  return room;
}

export async function loadAuthoritativeStoreroomAssembly(sb, assemblyId, locationId) {
  const id = String(assemblyId || '').trim();
  if (!id) throw new Error('assembly_id is required.');
  const { data: assembly, error } = await sb
    .from('warehouse_assemblies')
    .select('id, name, family_sku, metadata, dim_length, dim_width, dim_height')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(error.message || 'Failed to load product');
  if (!assembly || !isStoreroomMaterialAssembly(assembly)) {
    const err = new Error('Item is not a storeroom product.');
    err.status = 400;
    throw err;
  }
  const sku = String(assembly.family_sku || '');
  if (!sku.trim() || sku.trim() === '—') {
    const err = new Error('This parent has no SKU. Select a variation.');
    err.status = 400;
    err.code = 'need-variant';
    throw err;
  }
  const { data: inv, error: invErr } = await sb
    .from('warehouse_assembly_inventory')
    .select('assembly_id, location_id')
    .eq('assembly_id', id)
    .eq('location_id', locationId)
    .limit(1);
  if (invErr) throw new Error(invErr.message || 'Failed to check location stock');
  if (!inv?.length) {
    const err = new Error('Item is not in the selected storeroom.');
    err.status = 403;
    throw err;
  }
  return assembly;
}

function sizeFromAssembly(assembly) {
  const meta = assembly.metadata && typeof assembly.metadata === 'object' ? assembly.metadata : {};
  const store = meta.storeroom && typeof meta.storeroom === 'object' ? meta.storeroom : {};
  return {
    length: assembly.dim_length,
    width: assembly.dim_width,
    height: assembly.dim_height,
    thickness: store.dim_thickness ?? meta.dim_thickness,
    diameter: store.dim_diameter ?? meta.dim_diameter,
    unit: store.dim_unit || meta.dim_unit || '',
  };
}

export async function buildStoreroomLabelRenderInput(sb, {
  assembly,
  room,
  printedAt,
  skipQr,
  copies,
}) {
  const meta = parseStoreroomMaterialMeta(assembly);
  const variantName = readVariantName(assembly);
  const groupId = readProductGroupId(assembly);
  let productName = String(assembly.name || '').trim();
  if (groupId) {
    const { data: group, error } = await sb.from('warehouse_product_groups')
      .select('id, name').eq('id', groupId).maybeSingle();
    if (error) throw new Error(error.message || 'Cannot read the product name.');
    const parent = String(group?.name || assembly.metadata?.parent_name || '').trim();
    if (parent) productName = parent;
    else if (variantName && productName.endsWith(' ' + variantName)) {
      productName = productName.slice(0, -variantName.length).trimEnd();
    }
  }
  const sku = String(assembly.family_sku || '');
  const missingPhoto = await previewNeedsPhotoWarning(sb, sku);
  return {
    sku,
    product_name: productName,
    country_of_origin: readCountryOfOrigin(assembly),
    variation_name: variantName,
    room_name: room.label || room.name,
    defaultUom: meta.default_uom,
    packaging: packagingFromAssembly(assembly),
    printed_at: printedAt,
    skip_qr: skipQr === true,
    copies,
    product_group_id: groupId,
    missing_photo: missingPhoto,
    ...sizeFromAssembly(assembly),
  };
}

function classifyPrintStatus({ jobId, error, queued }) {
  if (error && /timeout|timed out|abort/i.test(String(error.message || error))) {
    return { status: 'unknown', error: error.message };
  }
  if (error) return { status: 'unknown', error: formatZebraPrintError(error) };
  if (jobId === 'zebra-weblink') return { status: 'sent', job_id: jobId };
  if (queued && jobId) return { status: 'queued', job_id: jobId };
  if (!jobId) return { status: 'unknown', error: 'Printer did not confirm the job.' };
  return { status: 'sent', job_id: jobId };
}

async function submitZpl(sb, { zpl, copies, source, printedAt, sku, name, assignedTemplateId }) {
  if (!String(zpl || '').trim()) {
    const empty = new Error('Assigned template produced empty ZPL. Refusing generic substitute.');
    empty.code = 'label-assigned-zpl-missing';
    empty.status = 500;
    throw empty;
  }
  if (String(process.env.LABEL_PRINT_MOCK || '').trim() === '1') {
    return { jobId: 'mock-printer', queued: false };
  }
  if (isZebraWeblinkPrintConfigured()) {
    await sendZplToZebraPrinter({ zpl });
    return { jobId: 'zebra-weblink', queued: false };
  }
  const preferCloudOnly = String(process.env.WAREHOUSE_LABEL_CLOUD_ONLY || 'true').trim().toLowerCase() !== 'false';
  if (preferCloudOnly) {
    return { jobId: null, queued: false };
  }
  const { data, error } = await sb
    .from('label_print_jobs')
    .insert([{
      payload: {
        job_type: 'storeroom_label_v2',
        label_kind: STOREROOM_LABEL_KIND,
        source,
        printed_at: printedAt,
        assigned_template_id: assignedTemplateId || null,
        items: [{ name, sku, qty: copies, zpl }],
      },
    }])
    .select('id')
    .single();
  if (error) throw error;
  return { jobId: data?.id ? String(data.id) : null, queued: true };
}

export async function previewStoreroomLabels(sb, body, { calibration = false } = {}) {
  if (calibration) {
    const { renderStoreroomCalibrationLabel } = await import('./storeroomLabelV2Render.js');
    const cal = await renderStoreroomCalibrationLabel();
    return {
      status: 'preview',
      calibration: true,
      labels: [{
        png_base64: cal.png_base64,
        kind: cal.kind,
        geometry: cal.geometry,
        note: cal.note,
      }],
    };
  }
  const locationId = String(body.location_id || body.locationId || '').trim();
  const room = await assertStoreroomLocationScope(sb, locationId);
  const printedAt = body.printed_at || new Date().toISOString();
  const items = dedupeStoreroomLabelSelections(body.items || []);
  if (!items.length) throw new Error('Select at least one product.');
  const labels = [];
  for (const item of items) {
    const assembly = await loadAuthoritativeStoreroomAssembly(sb, item.assembly_id || item.id, locationId);
    const copies = validateStoreroomLabelCopies(item.copies ?? 1);
    const renderInput = await buildStoreroomLabelRenderInput(sb, {
      assembly,
      room,
      printedAt,
      skipQr: item.skip_qr === true,
      copies,
    });
    if (renderInput.missing_photo && item.skip_qr !== true && item.allow_missing_photo !== true) {
      labels.push({
        assembly_id: assembly.id,
        sku: renderInput.sku,
        status: 'preview',
        missing_photo: true,
        copies,
        error: 'No product photo. Skip QR or Print without QR.',
      });
      continue;
    }
    const routed = await resolveRouteLayout(sb, {
      routeId: 'storeroom.material.print',
      handler: 'storeroom-label-print',
      source: 'storeroom_portal',
    });
    const layout = routed.layout;
    const rendered = await renderResolvedLabel({
      template: layout.template,
      roll: layout.roll || routed.roll,
      input: {
        ...renderInput,
        skip_qr: item.skip_qr === true || item.allow_missing_photo === true,
      },
    });
    labels.push({
      assembly_id: assembly.id,
      sku: rendered.payload.sku,
      copies,
      status: 'preview',
      missing_photo: renderInput.missing_photo,
      png_base64: rendered.png_base64,
      printed_stamp: rendered.payload.printed_stamp,
      printed_at: rendered.payload.printed_at,
      size_line: rendered.payload.size_line,
      kind: STOREROOM_LABEL_KIND,
    });
  }
  return { status: 'preview', printed_at: printedAt, labels };
}

export async function printStoreroomLabels(sb, body) {
  const clientPrintId = String(body.client_print_id || body.print_batch_id || '').trim();
  if (clientPrintId && rememberPrintId(clientPrintId)) {
    const err = new Error('This print batch was already submitted.');
    err.status = 409;
    err.code = 'duplicate-submit';
    throw err;
  }
  const locationId = String(body.location_id || body.locationId || '').trim();
  const room = await assertStoreroomLocationScope(sb, locationId);
  const printedAt = body.printed_at || new Date().toISOString();
  const source = String(body.client_source || 'storeroom_portal');
  const items = dedupeStoreroomLabelSelections(body.items || []);
  if (!items.length) throw new Error('Select at least one product.');
  const results = [];
  for (const item of items) {
    const assemblyId = String(item.assembly_id || item.id || '');
    try {
      const assembly = await loadAuthoritativeStoreroomAssembly(sb, assemblyId, locationId);
      const copies = validateStoreroomLabelCopies(item.copies ?? 1);
      const renderInput = await buildStoreroomLabelRenderInput(sb, {
        assembly,
        room,
        printedAt,
        skipQr: item.skip_qr === true || item.allow_missing_photo === true,
        copies,
      });
      if (renderInput.missing_photo && item.skip_qr !== true && item.allow_missing_photo !== true) {
        results.push({
          assembly_id: assembly.id,
          sku: renderInput.sku,
          status: 'failed',
          copies,
          error: 'No product photo. Skip QR or Print without QR.',
        });
        continue;
      }
      const routed = await resolveRouteLayout(sb, {
        routeId: 'storeroom.material.print',
        handler: 'storeroom-label-print',
        source,
      });
      const layout = routed.layout;
      const rendered = await renderResolvedLabel({
        template: layout.template,
        roll: layout.roll || routed.roll,
        input: renderInput,
      });
      await snapshotLabelJob(sb, {
        kind: STOREROOM_LABEL_KIND,
        printer_id: layout.printer_id,
        roll_id: layout.roll?.id,
        template_id: layout.template_id,
        template_revision: layout.template_revision,
        dpi: layout.dpi,
        sku: rendered.payload.sku,
        copies,
        printed_at: printedAt,
      });
      let jobId = null;
      let queued = false;
      try {
        const sent = await submitZpl(sb, {
          zpl: rendered.zpl,
          copies,
          source,
          printedAt,
          sku: rendered.payload.sku,
          name: rendered.payload.product_name,
          assignedTemplateId: layout.template_id,
        });
        jobId = sent.jobId;
        queued = sent.queued;
      } catch (printErr) {
        results.push({
          assembly_id: assembly.id,
          sku: rendered.payload.sku,
          copies,
          ...classifyPrintStatus({ error: printErr }),
        });
        continue;
      }
      results.push({
        assembly_id: assembly.id,
        sku: rendered.payload.sku,
        copies,
        printed_stamp: rendered.payload.printed_stamp,
        ...classifyPrintStatus({ jobId, queued }),
      });
    } catch (err) {
      results.push({
        assembly_id: assemblyId,
        sku: String(item.sku || ''),
        status: err.code === 'label-fit' ? 'failed' : 'failed',
        error: err.message,
        field: err.field || null,
      });
    }
  }
  return {
    kind: STOREROOM_LABEL_KIND,
    printed_at: printedAt,
    results,
    stock_mutated: false,
  };
}
