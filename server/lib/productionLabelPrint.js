/**
 * Warehouse production labels: Zebra Weblink (SendFileToPrinter) when configured,
 * otherwise Windows label worker via label_print_jobs (pre-built ZPL per item).
 */
import {
  isZebraWeblinkPrintConfigured,
  sendWarehouseProductionLabelToZebra,
  sendZplToZebraPrinter,
} from './zebraSendFileToPrinter.js';
import { buildProductPhotoQrUrl } from './productPhotoBySku.js';
import { resolveLabelPhotoFloor } from './warehouseLabelPhotoFloor.js';
import { buildWarehouseProductionLabelZpl } from './zebraProductionLabelZpl.js';
import { buildWarehouseReturnCustomerLabelZpl } from './zebraReturnCustomerLabelZpl.js';
import { formatProductionLabelBlockDate } from './warehouseProductionLabelCatTime.js';
import { PRODUCTION_COMPLETION_LABEL_KIND } from '../../src/utils/productionCompletionLabelKind.js';

export async function enqueueWarehouseProductionLabelJob(db, {
  name,
  sku,
  qty = 1,
  printedBy,
  source = 'warehouse_production_kiosk',
  printedAt: printedAtInput,
  color,
  boxUnitsPerCarton,
  boxLine,
  boxRowKind,
  boxRowLabel,
  dimLength,
  dimWidth,
  dimHeight,
  dimensionsLine,
  photoFloor: photoFloorInput,
  catalogNumber: catalogNumberInput,
  customerName: customerNameInput,
  customerPhone: customerPhoneInput,
  quoteNumber: quoteNumberInput,
  labelKind = null,
  destinationBanner = '',
  originDepartment = '',
  completionIdempotencyKey = null,
  quoteId = null,
  itemId = null,
} = {}) {
  const labelName = String(name || '').trim();
  const copies = Math.max(1, Math.floor(Number(qty) || 0));
  const customerName = String(customerNameInput || '').trim();
  const customerPhone = String(customerPhoneInput || '').trim();
  const quoteNumber = String(quoteNumberInput || '').trim();
  const kind = String(labelKind || '').trim().toLowerCase();
  const useCustomerTemplate =
    kind === PRODUCTION_COMPLETION_LABEL_KIND.CUSTOMER_DELIVERY
    || kind === PRODUCTION_COMPLETION_LABEL_KIND.CUSTOMER_PAINTING
    || (Boolean(customerName) && !kind);
  const useTempWarehouseTemplate =
    kind === PRODUCTION_COMPLETION_LABEL_KIND.TEMP_CUSTOMER_FLOOR1;
  const labelSku = String(sku || '').trim() || quoteNumber;
  if (!labelName || !labelSku) return null;

  const printedAtEarly = printedAtInput ? new Date(printedAtInput) : new Date();
  try {
    const routing = await import('./labelPrintRouting.js');
    const resolved = await routing.resolveRouteLayout(db, {
      source,
      labelKind: kind,
      handler: 'production-label-print',
    });
    if (resolved?.layout?.template && (resolved.layout.roll || resolved.roll)) {
      const { renderResolvedLabel } = await import('./labelTemplateRender.js');
      const rendered = await renderResolvedLabel({
        template: resolved.layout.template,
        roll: resolved.layout.roll || resolved.roll,
        input: {
          sku: labelSku,
          product_name: labelName,
          name: labelName,
          copies,
          printed_at: printedAtEarly.toISOString(),
          customer_name: customerName,
          customer_phone: customerPhone,
          quote_number: quoteNumber,
          destination_banner: destinationBanner,
        },
      });
      if (!String(rendered?.zpl || '').trim()) {
        const empty = new Error('Assigned template produced empty ZPL. Refusing generic substitute.');
        empty.code = 'label-assigned-zpl-missing';
        empty.status = 500;
        throw empty;
      }
      if (String(process.env.LABEL_PRINT_MOCK || '').trim() === '1') return 'mock-printer';
      if (isZebraWeblinkPrintConfigured()) {
        await sendZplToZebraPrinter({ zpl: rendered.zpl });
        return 'zebra-weblink';
      }
      const preferAssignedQueue = String(process.env.WAREHOUSE_LABEL_CLOUD_ONLY || 'true').trim().toLowerCase() === 'false';
      if (!preferAssignedQueue) {
        console.warn('[productionLabelPrint] assigned layout rendered; Weblink not configured; label skipped (set ZEBRA_PRINT_* or WAREHOUSE_LABEL_CLOUD_ONLY=false).');
        return null;
      }
      const queued = await db
        .from('label_print_jobs')
        .insert([{
          payload: {
            job_type: 'warehouse_production',
            source,
            label_kind: kind || null,
            assigned_template_id: resolved.layout.template_id || null,
            printed_at: printedAtEarly.toISOString(),
            items: [{ name: labelName, sku: labelSku, qty: copies, zpl: rendered.zpl }],
          },
        }])
        .select('id')
        .single();
      if (queued.error) {
        console.warn('[productionLabelPrint] assigned enqueue failed:', queued.error.message || queued.error);
        return null;
      }
      return queued.data?.id ? String(queued.data.id) : null;
    }
  } catch (err) {
    if (err?.code === 'label-unassigned' || err?.code === 'label-incompatible') throw err;
  }
  const bannerLine = String(destinationBanner || '').trim();
  const tempReserveLine = useTempWarehouseTemplate
    ? 'CUSTOMER RESERVED — NOT FOR SALE'
    : '';
  const tempBoxLine = useTempWarehouseTemplate && quoteNumber
    ? `Order: ${quoteNumber}${originDepartment ? ` | ${originDepartment}` : ''}`
    : boxLine;

  if (useCustomerTemplate) {
    const zpl = buildWarehouseReturnCustomerLabelZpl({
      name: labelName,
      sku: labelSku,
      quoteNumber,
      customerName,
      customerPhone,
      printedAt: printedAtEarly,
      copies,
      destinationBanner: bannerLine,
    });
    if (isZebraWeblinkPrintConfigured()) {
      await sendZplToZebraPrinter({ zpl });
      return 'zebra-weblink';
    }
    const { data, error } = await db
      .from('label_print_jobs')
      .insert([{
        payload: {
          job_type: 'warehouse_customer_order',
          source,
          label_kind: kind || PRODUCTION_COMPLETION_LABEL_KIND.CUSTOMER_DELIVERY,
          completion_idempotency_key: completionIdempotencyKey,
          quote_id: quoteId,
          item_id: itemId,
          printed_at: printedAtEarly.toISOString(),
          items: [{ name: labelName, sku: labelSku, qty: copies, zpl }],
        },
      }])
      .select('id')
      .single();
    if (error) {
      console.warn('[productionLabelPrint] customer label enqueue failed:', error.message || error);
      return null;
    }
    return data?.id ? String(data.id) : null;
  }

  const printedAt = printedAtInput ? new Date(printedAtInput) : new Date();
  if (Number.isNaN(printedAt.getTime())) {
    throw new Error('Invalid printedAt');
  }
  const operator = String(printedBy || '').trim() || 'Production kiosk';
  const photoFloor = resolveLabelPhotoFloor({
    explicit: photoFloorInput,
    clientSource: source,
  });
  const imageQrUrl = buildProductPhotoQrUrl(labelSku, { photoFloor });
  const catalogNumber = String(catalogNumberInput || '').trim().toUpperCase();

  const preferCloudOnly = String(process.env.WAREHOUSE_LABEL_CLOUD_ONLY || 'true').trim().toLowerCase() !== 'false';

  if (isZebraWeblinkPrintConfigured()) {
    try {
      await sendWarehouseProductionLabelToZebra({
        name: labelName,
        sku: labelSku,
        qty: copies,
        printedBy: operator,
        printedAt,
        imageQrUrl,
        color,
        boxUnitsPerCarton,
        boxLine: tempBoxLine,
        boxRowKind: useTempWarehouseTemplate ? 'order' : boxRowKind,
        boxRowLabel,
        dimLength,
        dimWidth,
        dimHeight,
        dimensionsLine,
        photoFloor,
        catalogNumber,
        destinationBanner: bannerLine,
        reserveLine: tempReserveLine,
      });
      return 'zebra-weblink';
    } catch (err) {
      console.warn('[productionLabelPrint] Zebra Weblink print failed:', err?.message || err);
      if (String(process.env.ZEBRA_PRINT_FALLBACK_QUEUE || '').trim().toLowerCase() !== 'true') {
        throw err;
      }
    }
  }

  if (preferCloudOnly && !isZebraWeblinkPrintConfigured()) {
    console.warn('[productionLabelPrint] Zebra Weblink not configured; label skipped (set ZEBRA_PRINT_* on Vercel).');
    return null;
  }

  const zpl = buildWarehouseProductionLabelZpl({
    name: labelName,
    sku: labelSku,
    printedAt,
    imageQrUrl,
    color,
    boxUnitsPerCarton,
    boxLine: tempBoxLine,
    boxRowKind: useTempWarehouseTemplate ? 'order' : boxRowKind,
    boxRowLabel,
    dimLength,
    dimWidth,
    dimHeight,
    dimensionsLine,
    photoFloor,
    catalogNumber,
    destinationBanner: bannerLine,
    reserveLine: tempReserveLine,
    copies: 1,
  });

  const payload = {
    job_type: 'warehouse_production',
    source,
    label_kind: kind || PRODUCTION_COMPLETION_LABEL_KIND.PERMANENT_FLOOR1,
    completion_idempotency_key: completionIdempotencyKey,
    quote_id: quoteId,
    item_id: itemId,
    print_date: formatProductionLabelBlockDate(printedAt),
    printed_at: printedAt.toISOString(),
    printed_by: operator,
    items: [{ name: labelName, sku: labelSku, qty: copies, zpl, image_qr_url: imageQrUrl }],
  };

  const { data, error } = await db
    .from('label_print_jobs')
    .insert([{ payload }])
    .select('id')
    .single();
  if (error) {
    console.warn('[productionLabelPrint] enqueue failed:', error.message || error);
    return null;
  }
  return data?.id ? String(data.id) : null;
}
