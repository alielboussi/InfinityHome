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
  printHandler = 'production-label-print',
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
  const bannerLine = String(destinationBanner || '').trim();
  const tempReserveLine = useTempWarehouseTemplate
    ? 'CUSTOMER RESERVED — NOT FOR SALE'
    : '';
  const tempBoxLine = useTempWarehouseTemplate && quoteNumber
    ? `Order: ${quoteNumber}${originDepartment ? ` | ${originDepartment}` : ''}`
    : boxLine;

  const { resolveRouteLayout } = await import('./labelPrintRouting.js');
  const { layout } = await resolveRouteLayout(db, {
    source, labelKind: kind || (useCustomerTemplate ? 'customer_order' : ''), handler: printHandler,
  });
  if (!layout.original) {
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

    const { renderResolvedLabel } = await import('./labelTemplateRender.js');
    const { zpl } = await renderResolvedLabel({
        template: layout.template, roll: layout.roll,
        input: {
          sku: labelSku, product_name: labelName, name: labelName, copies,
          printed_at: printedAt.toISOString(), customer_name: customerName,
          customer_phone: customerPhone, quote_number: quoteNumber,
          destination_banner: bannerLine, photo_qr_url: imageQrUrl,
          color, catalog_number: catalogNumber, size_line: dimensionsLine,
          packaging_lines: tempBoxLine ? [tempBoxLine] : [],
        },
    });
    if (!String(zpl || '').trim()) {
      throw Object.assign(new Error('Assigned template produced empty ZPL. Refusing generic substitute.'), {
        code: 'label-assigned-zpl-missing', status: 500,
      });
    }
    if (String(process.env.LABEL_PRINT_MOCK || '').trim() === '1') return 'mock-printer';
    if (isZebraWeblinkPrintConfigured()) {
      await sendZplToZebraPrinter({ zpl });
      return 'zebra-weblink';
    }
    if (String(process.env.WAREHOUSE_LABEL_CLOUD_ONLY || 'true').trim().toLowerCase() !== 'false') {
      throw new Error('Zebra printer is not configured on the server.');
    }

    const payload = {
      job_type: useCustomerTemplate ? 'warehouse_customer_order' : 'warehouse_production',
      assigned_template_id: layout.template_id,
      source,
      label_kind: kind || (useCustomerTemplate ? PRODUCTION_COMPLETION_LABEL_KIND.CUSTOMER_DELIVERY : PRODUCTION_COMPLETION_LABEL_KIND.PERMANENT_FLOOR1),
      completion_idempotency_key: completionIdempotencyKey,
      quote_id: quoteId,
      item_id: itemId,
      print_date: formatProductionLabelBlockDate(printedAt),
      printed_at: printedAt.toISOString(),
      printed_by: operator,
      items: [{ name: labelName, sku: labelSku, qty: copies, assigned_template_id: layout.template_id, zpl, image_qr_url: imageQrUrl }],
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
