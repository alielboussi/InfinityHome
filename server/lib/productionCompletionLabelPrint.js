/**
 * Central production-completion label printing (destination-specific, idempotent).
 */
import {
  PRODUCTION_COMPLETION_LABEL_KIND,
  productionLabelDestinationBanner,
  resolveProductionCompletionLabelKind,
} from '../../src/utils/productionCompletionLabelKind.js';
import { enqueueWarehouseProductionLabelJob } from './productionLabelPrint.js';

export { PRODUCTION_COMPLETION_LABEL_KIND, resolveProductionCompletionLabelKind };

function ledgerFromMeta(meta) {
  const m = meta && typeof meta === 'object' ? meta : {};
  const raw = m.label_print_ledger;
  return raw && typeof raw === 'object' ? { ...raw } : {};
}

export function labelPrintLedgerHasKey(meta, idempotencyKey) {
  const key = String(idempotencyKey || '').trim();
  if (!key) return false;
  return Boolean(ledgerFromMeta(meta)[key]);
}

export function labelPrintLedgerJobId(meta, idempotencyKey) {
  const key = String(idempotencyKey || '').trim();
  if (!key) return null;
  const v = ledgerFromMeta(meta)[key];
  return v != null && String(v).trim() ? String(v).trim() : null;
}

export function applyLabelPrintLedgerPatch(meta, idempotencyKey, labelJobId) {
  const key = String(idempotencyKey || '').trim();
  const job = String(labelJobId || '').trim();
  if (!key || !job) return meta && typeof meta === 'object' ? { ...meta } : {};
  const m = meta && typeof meta === 'object' ? { ...meta } : {};
  const ledger = ledgerFromMeta(m);
  ledger[key] = job;
  return { ...m, label_print_ledger: ledger };
}

/**
 * Print labels for a successful production completion slice.
 * @returns {{ label_job_id: string|null, skipped_duplicate?: boolean, label_kind: string }}
 */
export async function printProductionCompletionLabels(sb, {
  kind = null,
  destination = 'delivery',
  customerOrder = false,
  showroomOrder = false,
  tempFloor1 = false,
  name,
  sku,
  qty = 1,
  printedBy = 'Production',
  source = 'production_completion',
  printedAt = null,
  customerName = '',
  customerPhone = '',
  quoteNumber = '',
  quoteId = '',
  itemId = '',
  originDepartment = '',
  idempotencyKey = '',
  routingMetadata = null,
  color,
  dimLength,
  dimWidth,
  dimHeight,
  dimensionsLine,
  photoFloor,
  catalogNumber,
} = {}) {
  const labelKind = kind || resolveProductionCompletionLabelKind({
    destination,
    customerOrder,
    showroomOrder,
    tempFloor1,
  });

  let ledgerMeta = routingMetadata && typeof routingMetadata === 'object'
    ? { ...routingMetadata }
    : null;
  if (ledgerMeta && idempotencyKey) {
    const existing = labelPrintLedgerJobId(ledgerMeta, idempotencyKey);
    if (existing) {
      return {
        label_job_id: existing,
        skipped_duplicate: true,
        label_kind: labelKind,
        ledger_metadata: ledgerMeta,
      };
    }
  }

  const copies = Math.max(1, Math.floor(Number(qty) || 1));
  const banner = productionLabelDestinationBanner(labelKind);
  const useCustomerTemplate =
    labelKind === PRODUCTION_COMPLETION_LABEL_KIND.CUSTOMER_DELIVERY
    || labelKind === PRODUCTION_COMPLETION_LABEL_KIND.CUSTOMER_PAINTING;

  const labelJobId = await enqueueWarehouseProductionLabelJob(sb, {
    name,
    sku,
    qty: copies,
    printedBy,
    source,
    printedAt: printedAt || new Date(),
    customerName: useCustomerTemplate ? customerName : '',
    customerPhone: useCustomerTemplate ? customerPhone : '',
    quoteNumber: quoteNumber || null,
    labelKind,
    destinationBanner: banner,
    originDepartment,
    color,
    dimLength,
    dimWidth,
    dimHeight,
    dimensionsLine,
    photoFloor,
    catalogNumber,
    completionIdempotencyKey: idempotencyKey || null,
    quoteId: quoteId || null,
    itemId: itemId || null,
  });

  if (idempotencyKey && labelJobId && ledgerMeta) {
    ledgerMeta = applyLabelPrintLedgerPatch(ledgerMeta, idempotencyKey, labelJobId);
  }
  return {
    label_job_id: labelJobId,
    skipped_duplicate: false,
    label_kind: labelKind,
    ledger_metadata: ledgerMeta,
  };
}

export async function printQuoteLineCompletionLabels(sb, {
  lines,
  quoteNumber,
  customerName,
  customerPhone,
  qtyFallback = 1,
  printedBy = 'Production',
  destination = 'delivery',
  customerOrder = true,
  showroomOrder = false,
  tempFloor1 = false,
  quoteId = '',
  itemId = '',
  originDepartment = '',
  idempotencyKey = '',
  routingMetadata = null,
} = {}) {
  const list = Array.isArray(lines) ? lines : [];
  let lastId = null;
  let lastKind = null;
  let ledgerMeta = routingMetadata && typeof routingMetadata === 'object'
    ? { ...routingMetadata }
    : null;
  for (const line of list) {
    const name = String(line?.name || '').trim();
    if (!name) continue;
    const qty = Math.max(1, Math.floor(Number(line.quantity ?? line.qty) || qtyFallback || 1));
    const key = idempotencyKey
      ? `${idempotencyKey}:${String(line.id || name)}:${qty}`
      : '';
    const result = await printProductionCompletionLabels(sb, {
      destination,
      customerOrder,
      showroomOrder,
      tempFloor1,
      name,
      sku: String(line?.family_sku || line?.sku || '').trim() || quoteNumber || name,
      qty,
      printedBy,
      source: 'quote_production_complete',
      customerName,
      customerPhone,
      quoteNumber,
      quoteId,
      itemId: itemId || line.id,
      originDepartment,
      idempotencyKey: key,
      routingMetadata: ledgerMeta,
    });
    if (result.label_job_id) lastId = result.label_job_id;
    lastKind = result.label_kind;
    if (result.ledger_metadata && typeof result.ledger_metadata === 'object') {
      ledgerMeta = result.ledger_metadata;
    }
  }
  return { label_job_id: lastId, label_kind: lastKind, ledger_metadata: ledgerMeta };
}