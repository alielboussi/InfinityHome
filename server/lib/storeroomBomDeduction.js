import { CARPENTRY_WAREHOUSE_NAMES } from '../../src/constants/carpentryWarehouses.js';
import { normalizeCarpentryUom } from '../../src/constants/carpentryUom.js';
import { loadMaterialUomAllowedSet } from '../../src/utils/materialUomMutations.js';
import {
  applyStoreroomInventoryPlan,
  stockKey,
} from '../../src/utils/storeroomInventoryAtomic.js';

const ASSEMBLY_INVENTORY = 'warehouse_assembly_inventory';
const LOCATIONS = 'locations';

async function loadAssemblyInventoryQty(sb, assemblyId, locationId) {
  const { data } = await sb
    .from(ASSEMBLY_INVENTORY)
    .select('quantity')
    .eq('assembly_id', assemblyId)
    .eq('location_id', locationId)
    .maybeSingle();
  return Number(data?.quantity) || 0;
}

async function adjustAssemblyInventory(sb, assemblyId, locationId, delta, options = {}) {
  const aid = String(assemblyId || '').trim();
  const loc = String(locationId || '').trim();
  const d = Number(delta) || 0;
  if (!aid || !loc || !d) return;
  const result = await applyStoreroomInventoryPlan({
    operationId: options.stock_op_id,
    keys: [{ assemblyId: aid, locationId: loc }],
    reason: options.reason,
    compute: (qtyMap) => {
      const current = Number(qtyMap.get(stockKey(aid, loc)) || 0);
      if (d < 0 && current + d < -0.000001) {
        throw new Error(`Insufficient material stock (available ${current})`);
      }
      return {
        moves: [{ assemblyId: aid, locationId: loc, delta: d }],
      };
    },
  });
  if (result?.duplicate) return result;
  return result?.inventory?.[0] || result;
}

export async function resolveCarpentryStoreroomLocations(sb) {
  const { data, error } = await sb.from(LOCATIONS).select('id, name').order('name');
  if (error) throw new Error(error.message || 'Failed to load locations');
  const byName = new Map((data || []).map((r) => [String(r.name || '').trim(), r]));
  return CARPENTRY_WAREHOUSE_NAMES.map((name) => byName.get(name)).filter(Boolean);
}

function warehousePickOrder(carpentryLocs, preferredLocationId) {
  const ids = carpentryLocs.map((l) => String(l.id));
  const pref = String(preferredLocationId || '').trim();
  if (pref && ids.includes(pref)) {
    return [pref];
  }
  return ids;
}

function allocateAcrossWarehouses(needQty, qtyByLocationId, locationOrder) {
  const moves = [];
  let remaining = needQty;
  for (const locId of locationOrder) {
    if (remaining <= 0) break;
    const have = Number(qtyByLocationId.get(locId) ?? 0);
    if (have <= 0) continue;
    const take = Math.min(have, remaining);
    moves.push({ warehouse_location_id: locId, quantity: take });
    remaining -= take;
  }
  if (remaining > 0.000001) {
    throw new Error(`Insufficient material stock (short ${remaining})`);
  }
  return moves;
}

/**
 * Deduct BOM lines from Storerooms 1–3 in one inventory transaction.
 */
export async function deductStoreroomBomMaterials(sb, materials, productQty, storeroomLocs, options = {}) {
  const qty = Math.max(1, Number(productQty) || 1);
  const lines = materials || [];
  if (!lines.length) return [];
  if (!storeroomLocs?.length) {
    throw new Error('Storerooms not configured — run seedCarpentryWarehouseLocations.js');
  }

  const preferredDefault = String(options.preferredStoreroomLocationId || '').trim() || null;
  const uomAllowed = await loadMaterialUomAllowedSet(sb);
  const materialIds = [...new Set(lines.map((m) => String(m.material_assembly_id)))];
  const keys = [];
  for (const mid of materialIds) {
    for (const loc of storeroomLocs) {
      keys.push({ assemblyId: mid, locationId: loc.id });
    }
  }

  const plannedLines = lines.map((line) => ({
    mid: String(line.material_assembly_id),
    need: (Number(line.quantity) || 0) * qty,
    linePref: String(line.warehouse_location_id || '').trim() || preferredDefault || '',
    uom: normalizeCarpentryUom(line.uom, uomAllowed.size ? uomAllowed : undefined),
    name: String(line.name || line.material_name || '').trim(),
    family_sku: String(line.family_sku || line.sku || '').trim(),
  })).filter((row) => row.need > 0);

  const deductOp = String(options.stock_op_id || options.deduct_operation_id || '').trim();
  const result = await applyStoreroomInventoryPlan({
    operationId: deductOp,
    action: 'deduct',
    fingerprint: deductOp ? `deduct:${plannedLines.map((l) => `${l.mid}:${l.need}`).join(',')}` : '',
    keys,
    compute: (qtyMap) => {
      const moves = [];
      const usageRows = [];
      const working = new Map(qtyMap);
      for (const line of plannedLines) {
        const order = warehousePickOrder(storeroomLocs, line.linePref);
        const byLoc = new Map(order.map((locId) => [
          locId,
          Number(working.get(stockKey(line.mid, locId)) || 0),
        ]));
        const allocated = allocateAcrossWarehouses(line.need, byLoc, order);
        for (const move of allocated) {
          const key = stockKey(line.mid, move.warehouse_location_id);
          const before = Number(working.get(key) || 0);
          const after = before - move.quantity;
          working.set(key, after);
          moves.push({
            assemblyId: line.mid,
            locationId: move.warehouse_location_id,
            delta: -move.quantity,
          });
          usageRows.push({
            material_assembly_id: line.mid,
            warehouse_location_id: move.warehouse_location_id,
            quantity: move.quantity,
            uom: line.uom,
            name: line.name,
            family_sku: line.family_sku,
            qty_before: before,
            qty_after: after,
          });
        }
      }
      return { moves, extra: { usageRows } };
    },
  });

  const usageRows = result?.duplicate
    ? (result.extra?.usageRows || [])
    : (result.extra?.usageRows || []);

  if (options.scanOut && !result?.duplicate) {
    try {
      const { recordStoreroomScanOutEvents } = await import('./storeroomScanOutEvents.js');
      await recordStoreroomScanOutEvents(sb, usageRows, options.scanOut);
    } catch (err) {
      console.warn('[storeroom-scan-out] after BOM deduct:', err?.message || err);
    }
  }
  try {
    const { maybeNotifyStoreroomLowStock } = await import('../../src/utils/storeroomLowStockAlert.js');
    await Promise.all(materialIds.map((mid) => maybeNotifyStoreroomLowStock(sb, mid)));
  } catch (err) {
    console.warn('[storeroom-low-stock] after BOM deduct:', err?.message || err);
  }
  return usageRows;
}

export { adjustAssemblyInventory, loadAssemblyInventoryQty, warehousePickOrder, allocateAcrossWarehouses };
