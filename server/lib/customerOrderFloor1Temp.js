/**
 * Customer-order Floor 1 holding product: real warehouse assembly + Floor 1 qty + Zebra label.
 * Retired (hidden) after Floor 1 stock is sent on a delivery.
 */
import { WAREHOUSE_FACTORY_LOCATION_ID } from '../../src/constants/warehouseShowroomLocations.js';
import { newUuid } from './uuid.js';
import { recomputeWarehouseLocationStockServer } from './warehouseLocationStockRecompute.js';

const ASSEMBLIES = 'warehouse_assemblies';
const PACKETS = 'warehouse_packets';
const LINKS = 'warehouse_assembly_packets';
const INVENTORY = 'warehouse_assembly_inventory';

export function isCustomerOrderTempFloor1Meta(meta) {
  const m = meta && typeof meta === 'object' ? meta : {};
  return m.customer_order_temp_floor1 === true || m.delete_after_floor1_delivery === true;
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

  await sb.from(INVENTORY).upsert({
    assembly_id: assemblyId,
    location_id: WAREHOUSE_FACTORY_LOCATION_ID,
    quantity: n,
    updated_at: now,
  }, { onConflict: 'assembly_id,location_id' });
  await recomputeWarehouseLocationStockServer(sb, WAREHOUSE_FACTORY_LOCATION_ID);

  let labelJobId = null;
  try {
    const { enqueueWarehouseProductionLabelJob } = await import('./productionLabelPrint.js');
    labelJobId = await enqueueWarehouseProductionLabelJob(sb, {
      name: displayName,
      sku,
      qty: n,
      printedBy,
      source: 'customer_order_floor1_temp',
      printedAt: new Date(),
      customerName,
      customerPhone,
      quoteNumber: quoteNumber || null,
    });
  } catch (labelErr) {
    console.warn('[createAndCreditCustomerOrderTempFloor1] label print failed:', labelErr?.message || labelErr);
  }

  return {
    assembly_id: assemblyId,
    packet_id: packetId,
    family_sku: sku,
    name: displayName,
    qty: n,
    label_job_id: labelJobId,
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
  await sb.from(ASSEMBLIES).update({
    metadata: {
      ...prev,
      retired_at: now,
      delete_after_floor1_delivery: true,
      customer_order_temp_floor1: true,
    },
    updated_at: now,
    name: String(asm.name || '').startsWith('[sent]')
      ? asm.name
      : `[sent] ${String(asm.name || 'order').trim()}`,
  }).eq('id', aid);
  await recomputeWarehouseLocationStockServer(sb, WAREHOUSE_FACTORY_LOCATION_ID);
  return { retired: true, assembly_id: aid };
}
