/**
 * Customer-order Floor 1 holding product: real warehouse assembly + Floor 1 qty + Zebra label.
 * Retired (hidden) after Floor 1 stock is sent on a delivery.
 */
import { WAREHOUSE_FACTORY_LOCATION_ID } from '../../src/constants/warehouseShowroomLocations.js';
import { PRODUCTION_COMPLETION_LABEL_KIND } from '../../src/utils/productionCompletionLabelKind.js';
import { newUuid } from './uuid.js';
import { recomputeWarehouseLocationStockServer } from './warehouseLocationStockRecompute.js';
import {
  applyLabelPrintLedgerPatch,
  labelPrintLedgerJobId,
  printProductionCompletionLabels,
} from './productionCompletionLabelPrint.js';

const ASSEMBLIES = 'warehouse_assemblies';
const PACKETS = 'warehouse_packets';
const LINKS = 'warehouse_assembly_packets';
const INVENTORY = 'warehouse_assembly_inventory';
const PACKET_INVENTORY = 'warehouse_packet_inventory';

async function creditTempFloor1PacketUnits(sb, { packetId, qty, now }) {
  const pid = String(packetId || '').trim();
  const n = Math.max(1, Math.floor(Number(qty) || 1));
  if (!pid) return;
  const { data: pktInv } = await sb
    .from(PACKET_INVENTORY)
    .select('quantity')
    .eq('packet_id', pid)
    .eq('location_id', WAREHOUSE_FACTORY_LOCATION_ID)
    .maybeSingle();
  const prevPkt = Math.max(0, Number(pktInv?.quantity) || 0);
  await sb.from(PACKET_INVENTORY).upsert({
    packet_id: pid,
    location_id: WAREHOUSE_FACTORY_LOCATION_ID,
    quantity: prevPkt + n,
    updated_at: now,
  }, { onConflict: 'packet_id,location_id' });
}

export function isCustomerOrderTempFloor1Meta(meta) {
  const m = meta && typeof meta === 'object' ? meta : {};
  return m.customer_order_temp_floor1 === true || m.delete_after_floor1_delivery === true;
}

/** Catalog / Hassan customer lines have no warehouse_assemblies row until we mint a temp SKU. */
export function shouldCreditCustomerTempStock(meta, assemblyId) {
  if (meta?.customer_order === true) return true;
  if (meta?.showroom_order === true && String(assemblyId || '').trim()) return false;
  return !String(assemblyId || '').trim();
}

function quoteSkuToken(quoteNumber, quoteId) {
  const digits = String(quoteNumber || '')
    .replace(/^qt[#\s-]*/i, '')
    .replace(/[^a-z0-9]/gi, '')
    .slice(0, 12)
    .toUpperCase();
  const fallback = String(quoteId || '').replace(/-/g, '').slice(0, 8).toUpperCase();
  return digits || fallback || 'TEMP';
}

async function findExistingCustomerOrderTempAssembly(sb, { quoteId, quotationItemId }) {
  const qid = String(quoteId || '').trim();
  if (!qid) return null;
  const itemId = String(quotationItemId || '').trim();
  const { data, error } = await sb
    .from(ASSEMBLIES)
    .select('id, name, family_sku, metadata');
  if (error || !data?.length) return null;
  const rows = data.filter((row) => {
    const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
    if (String(meta.quote_id || '').trim() !== qid) return false;
    return isCustomerOrderTempFloor1Meta(meta);
  });
  if (!itemId) return rows[0] || null;
  const matched = rows.find((row) => {
    const m = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
    const line = String(m.quotation_item_id || '').trim();
    return line === itemId || !line;
  });
  return matched || null;
}

async function printTempFloor1Labels(sb, {
  displayName,
  sku,
  n,
  printedBy,
  customerName,
  customerPhone,
  quoteNumber,
  quoteId,
  quotationItemId,
  originDepartment,
  idempotencyKey,
  routingMetadata,
}) {
  let meta = routingMetadata;
  const existingJob = idempotencyKey && meta ? labelPrintLedgerJobId(meta, idempotencyKey) : null;
  if (existingJob) return { label_job_id: existingJob, ledger_meta: meta };

  const result = await printProductionCompletionLabels(sb, {
    kind: PRODUCTION_COMPLETION_LABEL_KIND.TEMP_CUSTOMER_FLOOR1,
    tempFloor1: true,
    destination: 'floor1',
    customerOrder: true,
    name: displayName,
    sku,
    qty: n,
    printedBy,
    source: 'customer_order_floor1_temp',
    customerName,
    customerPhone,
    quoteNumber,
    quoteId,
    itemId: quotationItemId,
    originDepartment,
    idempotencyKey,
    routingMetadata: meta,
  });
  if (idempotencyKey && result.label_job_id && meta) {
    meta = applyLabelPrintLedgerPatch(meta, idempotencyKey, result.label_job_id);
  }
  return { label_job_id: result.label_job_id, ledger_meta: meta };
}

/**
 * Create or top-up customer-order temp Floor 1 stock and print temp SKU labels (one per unit).
 */
export async function creditCustomerOrderTempFloor1(sb, {
  quoteId,
  quoteNumber = '',
  name,
  qty = 1,
  customerName = '',
  customerPhone = '',
  quotationItemId = '',
  quoteProductId = '',
  printedBy = 'Floor 1 stock',
  originDepartment = '',
  idempotencyKey = '',
  routingMetadata = null,
  printLabels = true,
} = {}) {
  const qid = String(quoteId || '').trim();
  const displayName = String(name || '').trim() || String(quoteNumber || '').trim() || 'Customer order';
  const n = Math.max(1, Math.floor(Number(qty) || 1));
  if (!qid) throw new Error('quote_id required for Floor 1 customer product');

  const existing = await findExistingCustomerOrderTempAssembly(sb, { quoteId: qid, quotationItemId });
  const now = new Date().toISOString();

  if (existing?.id) {
    const sku = String(existing.family_sku || '').trim();
    const { data: pktRow } = await sb
      .from(PACKETS)
      .select('id')
      .eq('assembly_id', existing.id)
      .limit(1)
      .maybeSingle();
    await creditTempFloor1PacketUnits(sb, { packetId: pktRow?.id, qty: n, now });
    await recomputeWarehouseLocationStockServer(sb, WAREHOUSE_FACTORY_LOCATION_ID);
    const { data: invRow } = await sb
      .from(INVENTORY)
      .select('quantity')
      .eq('assembly_id', existing.id)
      .eq('location_id', WAREHOUSE_FACTORY_LOCATION_ID)
      .maybeSingle();
    const totalQty = Math.max(0, Number(invRow?.quantity) || 0);

    let printMeta = { label_job_id: null, ledger_meta: routingMetadata };
    if (printLabels) {
      printMeta = await printTempFloor1Labels(sb, {
        displayName: String(existing.name || displayName).trim(),
        sku,
        n,
        printedBy,
        customerName,
        customerPhone,
        quoteNumber,
        quoteId: qid,
        quotationItemId,
        originDepartment,
        idempotencyKey: idempotencyKey || `temp_floor1:${qid}:${quotationItemId || 'line'}:${n}:${now}`,
        routingMetadata,
      });
    }

    return {
      assembly_id: existing.id,
      family_sku: sku,
      name: String(existing.name || displayName).trim(),
      qty: n,
      total_qty: totalQty,
      label_job_id: printMeta.label_job_id,
      ledger_metadata: printMeta.ledger_meta,
      reused: true,
    };
  }

  return createAndCreditCustomerOrderTempFloor1(sb, {
    quoteId: qid,
    quoteNumber,
    name: displayName,
    qty: n,
    customerName,
    customerPhone,
    quotationItemId,
    quoteProductId,
    printedBy,
    originDepartment,
    idempotencyKey,
    routingMetadata,
    printLabels,
  });
}

export async function createAndCreditCustomerOrderTempFloor1(sb, {
  quoteId,
  quoteNumber = '',
  name,
  qty = 1,
  customerName = '',
  customerPhone = '',
  quotationItemId = '',
  quoteProductId = '',
  printedBy = 'Floor 1 stock',
  originDepartment = '',
  idempotencyKey = '',
  routingMetadata = null,
  printLabels = true,
} = {}) {
  const qid = String(quoteId || '').trim();
  const displayName = String(name || '').trim() || String(quoteNumber || '').trim() || 'Customer order';
  const n = Math.max(1, Math.floor(Number(qty) || 1));
  if (!qid) throw new Error('quote_id required for Floor 1 customer product');

  const assemblyId = newUuid();
  const packetId = newUuid();
  const now = new Date().toISOString();
  const sku = `QT-TEMP-${quoteSkuToken(quoteNumber, qid)}-${assemblyId.slice(0, 6).toUpperCase()}`;
  const meta = {
    customer_order_temp_floor1: true,
    delete_after_floor1_delivery: true,
    quote_id: qid,
    quote_number: String(quoteNumber || '').trim() || null,
    quotation_item_id: String(quotationItemId || '').trim() || null,
    quote_product_id: String(quoteProductId || '').trim() || null,
    customer_name: String(customerName || '').trim() || null,
    customer_phone: String(customerPhone || '').trim() || null,
    created_at: now,
  };

  const { error: asmErr } = await sb.from(ASSEMBLIES).insert({
    id: assemblyId,
    name: displayName,
    family_sku: sku,
    packet_count: 1,
    item_kind: 'product',
    inventory_mode: 'finished',
    metadata: meta,
    created_at: now,
    updated_at: now,
  });
  if (asmErr) throw new Error(asmErr.message || 'Failed to create Floor 1 customer product.');

  const { error: pktErr } = await sb.from(PACKETS).insert({
    id: packetId,
    sku,
    name: displayName,
    packet_number: 1,
    assembly_id: assemblyId,
    qty_per_unit: 1,
    created_at: now,
    updated_at: now,
  });
  if (pktErr) throw new Error(pktErr.message || 'Failed to create Floor 1 customer packet.');

  await sb.from(LINKS).insert({
    id: newUuid(),
    assembly_id: assemblyId,
    packet_id: packetId,
    qty_per_unit: 1,
    created_at: now,
  });

  await creditTempFloor1PacketUnits(sb, { packetId, qty: n, now });
  await recomputeWarehouseLocationStockServer(sb, WAREHOUSE_FACTORY_LOCATION_ID);

  let labelJobId = null;
  let ledgerMeta = routingMetadata;
  if (printLabels) {
    try {
      const key = idempotencyKey || `temp_floor1:create:${qid}:${quotationItemId || 'line'}:${assemblyId}:${n}`;
      const printMeta = await printTempFloor1Labels(sb, {
        displayName,
        sku,
        n,
        printedBy,
        customerName,
        customerPhone,
        quoteNumber,
        quoteId: qid,
        quotationItemId,
        originDepartment,
        idempotencyKey: key,
        routingMetadata: ledgerMeta,
      });
      labelJobId = printMeta.label_job_id;
      ledgerMeta = printMeta.ledger_meta;
    } catch (labelErr) {
      console.warn('[createAndCreditCustomerOrderTempFloor1] label print failed:', labelErr?.message || labelErr);
    }
  }

  return {
    assembly_id: assemblyId,
    packet_id: packetId,
    family_sku: sku,
    name: displayName,
    qty: n,
    label_job_id: labelJobId,
    ledger_metadata: ledgerMeta,
    reused: false,
  };
}

export async function retireCustomerOrderTempFloor1IfEmpty(sb, assemblyId) {
  const aid = String(assemblyId || '').trim();
  if (!aid) return { retired: false };
  const { data: asm } = await sb
    .from(ASSEMBLIES)
    .select('id, metadata, name')
    .eq('id', aid)
    .maybeSingle();
  if (!asm?.id || !isCustomerOrderTempFloor1Meta(asm.metadata)) {
    return { retired: false };
  }
  const { data: inv } = await sb
    .from(INVENTORY)
    .select('quantity')
    .eq('assembly_id', aid)
    .eq('location_id', WAREHOUSE_FACTORY_LOCATION_ID)
    .maybeSingle();
  const qty = Math.max(0, Number(inv?.quantity) || 0);
  if (qty > 0) return { retired: false, remaining: qty };

  const now = new Date().toISOString();
  const prev = asm.metadata && typeof asm.metadata === 'object' ? asm.metadata : {};
  await sb.from(INVENTORY).delete().eq('assembly_id', aid);
  const { data: pkts } = await sb.from(PACKETS).select('id').eq('assembly_id', aid);
  for (const pkt of pkts || []) {
    await sb.from(PACKET_INVENTORY).delete().eq('packet_id', pkt.id);
  }
  await sb.from(LINKS).delete().eq('assembly_id', aid);
  await sb.from(PACKETS).delete().eq('assembly_id', aid);
  const { error: delErr } = await sb.from(ASSEMBLIES).delete().eq('id', aid);
  if (delErr) {
    await sb.from(ASSEMBLIES).update({
      metadata: {
        ...prev,
        retired_at: now,
        deleted_from_floor1: true,
        delete_after_floor1_delivery: true,
        customer_order_temp_floor1: true,
      },
      updated_at: now,
      name: String(asm.name || '').startsWith('[sent]')
        ? asm.name
        : `[sent] ${String(asm.name || 'order').trim()}`,
    }).eq('id', aid);
  }
  await recomputeWarehouseLocationStockServer(sb, WAREHOUSE_FACTORY_LOCATION_ID);
  return { retired: true, deleted: !delErr, assembly_id: aid };
}