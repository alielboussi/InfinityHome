import { recomputeWarehouseLocationStockServer } from './warehouseLocationStockRecompute.js';
import {
  isQuoteLineFloor2Wip,
  quoteLineFloor2AssemblyId,
} from '../../src/utils/quoteProductionLineSet.js';
import { loadFloor2QtyMap } from './showroomQuoteOrder.js';
import { resolveWarehouseFloor2LocationId } from './warehouseProductionDeliveryStaging.js';

async function loadAssemblyInventoryQty(sb, assemblyId, locationId) {
  const { data } = await sb
    .from('warehouse_assembly_inventory')
    .select('quantity')
    .eq('assembly_id', assemblyId)
    .eq('location_id', locationId)
    .maybeSingle();
  return Number(data?.quantity) || 0;
}

async function adjustAssemblyInventory(sb, assemblyId, locationId, delta) {
  const aid = String(assemblyId || '').trim();
  const loc = String(locationId || '').trim();
  const d = Number(delta) || 0;
  if (!aid || !loc || !d) return;
  const current = await loadAssemblyInventoryQty(sb, aid, loc);
  const next = Math.max(0, current + d);
  const now = new Date().toISOString();
  await sb.from('warehouse_assembly_inventory').upsert({
    assembly_id: aid,
    location_id: loc,
    quantity: next,
    updated_at: now,
  }, { onConflict: 'assembly_id,location_id' });
}

/** Any Floor 2 assembly on these lines with on-hand qty > 0. */
export async function floor2CardHasAnyStock(sb, lines = []) {
  const aids = [...new Set(
    (lines || [])
      .filter(isQuoteLineFloor2Wip)
      .map(quoteLineFloor2AssemblyId)
      .filter(Boolean),
  )];
  if (!aids.length) return false;
  const qtyMap = await loadFloor2QtyMap(sb, aids);
  return aids.some((aid) => (qtyMap.get(aid) ?? 0) > 0);
}

export async function assertFloor2CardCanStartTimer(sb, lines = []) {
  const ok = await floor2CardHasAnyStock(sb, lines);
  if (!ok) {
    throw new Error('Not enough Floor 2 WIP stock to start this order. Manufacture or add stock on Floor 2 first.');
  }
}

/**
 * Hassan / Orders app: scanning Floor 2 WIP into a showroom order deducts stock immediately.
 */
export async function debitFloor2ForShowroomOrderCreate(sb, lines = []) {
  const floor2Id = await resolveWarehouseFloor2LocationId(sb);
  if (!floor2Id) {
    throw new Error('Warehouse Floor 2 location is not configured — stock cannot be deducted.');
  }
  const needed = new Map();
  const nameById = new Map();
  for (const line of lines || []) {
    const aid = String(line.assembly_id || line.floor2_assembly_id || '').trim();
    if (!aid) continue;
    const qty = Math.max(1, Math.floor(Number(line.quantity) || 0));
    needed.set(aid, (needed.get(aid) || 0) + qty);
    if (!nameById.has(aid)) {
      nameById.set(aid, String(line.name || line.assembly?.name || aid).trim());
    }
  }
  if (!needed.size) return { floor2_location_id: floor2Id, debited: [] };
  for (const [aid, need] of needed.entries()) {
    const have = await loadAssemblyInventoryQty(sb, aid, floor2Id);
    if (have < need) {
      throw new Error(
        `Insufficient Floor 2 stock for "${nameById.get(aid) || aid}" (need ${need}, have ${have}).`,
      );
    }
  }
  const debited = [];
  for (const [aid, need] of needed.entries()) {
    await adjustAssemblyInventory(sb, aid, floor2Id, -need);
    debited.push([aid, need]);
  }
  await recomputeWarehouseLocationStockServer(sb, floor2Id);
  return { floor2_location_id: floor2Id, debited };
}

export async function restoreFloor2ShowroomOrderDebit(sb, debited = []) {
  const rows = Array.isArray(debited) ? debited : [];
  if (!rows.length) return;
  const floor2Id = await resolveWarehouseFloor2LocationId(sb);
  if (!floor2Id) return;
  for (const [aid, qty] of rows) {
    const n = Math.max(0, Math.floor(Number(qty) || 0));
    if (!aid || !n) continue;
    await adjustAssemblyInventory(sb, String(aid), floor2Id, n);
  }
  await recomputeWarehouseLocationStockServer(sb, floor2Id);
}

function lineAlreadyDebitedAtShowroomCreate(rawItem) {
  const meta = rawItem?.metadata && typeof rawItem.metadata === 'object' ? rawItem.metadata : {};
  return Math.max(0, Math.floor(Number(meta.floor2_debited_qty) || 0)) > 0
    || meta.floor2_debited_at_order === true;
}

/** Cap partial ready qty by Floor 2 on-hand; deduct immediately (not via materials). */
export async function deductFloor2ForQuoteLineReady(sb, rawItem, requestedQty) {
  if (!isQuoteLineFloor2Wip(rawItem)) {
    return { deducted: 0, ready_qty: Math.max(1, Math.floor(Number(requestedQty) || 0)) };
  }
  const want = Math.max(1, Math.floor(Number(requestedQty) || 0));
  if (lineAlreadyDebitedAtShowroomCreate(rawItem)) {
    return { deducted: 0, ready_qty: want, already_debited: true };
  }
  const aid = quoteLineFloor2AssemblyId(rawItem);
  if (!aid) throw new Error('Floor 2 product is missing assembly id on this line.');
  const floor2Id = await resolveWarehouseFloor2LocationId(sb);
  if (!floor2Id) {
    throw new Error('Warehouse Floor 2 location is not configured — stock cannot be checked.');
  }
  const have = await loadAssemblyInventoryQty(sb, aid, floor2Id);
  if (have <= 0) {
    throw new Error('Not enough Floor 2 WIP stock for this product.');
  }
  const take = Math.min(want, Math.floor(have));
  if (take <= 0) {
    throw new Error('Not enough Floor 2 WIP stock for this product.');
  }
  await adjustAssemblyInventory(sb, aid, floor2Id, -take);
  await recomputeWarehouseLocationStockServer(sb, floor2Id);
  const remaining = await loadAssemblyInventoryQty(sb, aid, floor2Id);
  return { deducted: take, ready_qty: take, assembly_id: aid, remaining };
}

export async function floor2AvailableForQuoteLine(sb, rawItem) {
  if (!isQuoteLineFloor2Wip(rawItem)) return null;
  const aid = quoteLineFloor2AssemblyId(rawItem);
  if (!aid) return 0;
  const floor2Id = await resolveWarehouseFloor2LocationId(sb);
  if (!floor2Id) return 0;
  return await loadAssemblyInventoryQty(sb, aid, floor2Id);
}

/** Credit finished carpentry units back onto Warehouse Floor 2 (same assembly SKU). */
export async function creditFloor2ForQuoteLineHandoff(sb, assemblyId, qty) {
  const aid = String(assemblyId || '').trim();
  const n = Math.max(1, Math.floor(Number(qty) || 1));
  if (!aid) throw new Error('assembly_id required for Floor 2 credit.');
  const floor2Id = await resolveWarehouseFloor2LocationId(sb);
  if (!floor2Id) throw new Error('Warehouse Floor 2 location is not configured.');
  await adjustAssemblyInventory(sb, aid, floor2Id, n);
  await recomputeWarehouseLocationStockServer(sb, floor2Id);
  const remaining = await loadAssemblyInventoryQty(sb, aid, floor2Id);
  return { assembly_id: aid, credited: n, remaining, floor2_location_id: floor2Id };
}