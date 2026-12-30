import {
  getApplyStoreroomStockOpsAtomic,
} from './warehouseCatalogPersistence.js';

/** Mark recorded occupancy stale when a qty write does not supply a new occupancy snapshot. */
export function attachQtyWriteOccupancy(table, row) {
  if (String(table || '') !== 'warehouse_assembly_inventory' || !row || typeof row !== 'object') {
    return row;
  }
  if (row.physical_occupancy && typeof row.physical_occupancy === 'object') return row;
  if (row.quantity == null || row.quantity === '') return row;
  const qty = Number(row.quantity);
  if (!Number.isFinite(qty)) return row;
  const nextRev = (Number(row.inventory_revision) || 0) + 1;
  return {
    ...row,
    inventory_revision: nextRev,
    physical_occupancy: {
      invalidated: true,
      inventory_revision: nextRev,
      base_qty: qty,
    },
  };
}

export function stockKey(assemblyId, locationId) {
  return `${String(assemblyId)}:${String(locationId)}`;
}

export function mergeDuplicateStockOpResult(stored) {
  return { ...(stored && typeof stored === 'object' ? stored : {}), duplicate: true };
}

export function stockOpFingerprint(action, moves = []) {
  const normalized = (Array.isArray(moves) ? moves : [])
    .map((m) => ({
      a: String(m.assemblyId || m.assembly_id || ''),
      l: String(m.locationId || m.location_id || ''),
      d: Number(m.delta) || 0,
    }))
    .sort((x, y) => `${x.a}:${x.l}`.localeCompare(`${y.a}:${y.l}`));
  return `${String(action || '')}|${JSON.stringify(normalized)}`;
}

export function resolveExistingStockOp(stored, { action = '', fingerprint = '' } = {}) {
  if (!stored) return null;
  const nextAction = String(action || '').trim();
  const nextFp = String(fingerprint || '').trim();
  if (nextAction && stored.action && String(stored.action) !== nextAction) {
    const err = new Error('This operation ID was already used for a different stock action.');
    err.code = 'stock-op-conflict';
    throw err;
  }
  if (nextFp && stored.fingerprint && String(stored.fingerprint) !== nextFp) {
    const err = new Error('This operation ID was already used for a different stock payload.');
    err.code = 'stock-op-conflict';
    throw err;
  }
  return mergeDuplicateStockOpResult(stored);
}

/**
 * Shared transaction body used by the client adapter, server Admin SDK, and tests.
 * `io` methods must run inside one database transaction.
 */
export async function executeStockOpTransaction(io, args = {}) {
  const op = String(args.operationId || '').trim();
  const action = String(args.action || '').trim();
  const requestFp = String(args.fingerprint || '').trim();
  if (op) {
    const stored = await io.getOp(op);
    if (stored) {
      return resolveExistingStockOp(stored, { action, fingerprint: requestFp });
    }
  }
  const qtyMap = await io.getQtyMap(args.keys || []);
  const related = args.relatedGets?.length ? await io.getRelated(args.relatedGets) : {};
  const planned = (typeof args.compute === 'function'
    ? args.compute(qtyMap, { ...related, inventoryMeta: io.inventoryMeta || new Map() })
    : null) || {};
  const moves = Array.isArray(planned.moves) ? planned.moves : [];
  const fp = requestFp || stockOpFingerprint(action, moves);
  const working = new Map(qtyMap);
  const inventory = [];
  const writes = [];
  for (const move of moves) {
    const aid = String(move.assemblyId || move.assembly_id || '').trim();
    const loc = String(move.locationId || move.location_id || '').trim();
    const delta = Number(move.delta) || 0;
    if (!aid || !loc) continue;
    if (!Number.isFinite(delta)) continue;
    const key = stockKey(aid, loc);
    const current = Number(working.get(key) || 0);
    if (move.expected != null && String(move.expected).trim() !== ''
      && Number(move.expected) !== current) {
      throw new Error('Stock changed. Refresh and try again.');
    }
    const next = current + delta;
    if (next < -0.000001) {
      const err = new Error(`Insufficient material stock (available ${current})`);
      err.code = 'insufficient-stock';
      throw err;
    }
    const quantity = Math.max(0, next);
    working.set(key, quantity);
    const prevMeta = io.inventoryMeta instanceof Map ? (io.inventoryMeta.get(key) || {}) : {};
    const nextRev = (Number(prevMeta.inventory_revision) || 0) + 1;
    const occupancy = move.occupancy && typeof move.occupancy === 'object'
      ? { ...move.occupancy, inventory_revision: nextRev, base_qty: quantity }
      : { invalidated: true, inventory_revision: nextRev, base_qty: quantity };
    writes.push({
      assemblyId: aid,
      locationId: loc,
      quantity,
      reason: args.reason,
      inventory_revision: nextRev,
      physical_occupancy: occupancy,
    });
    inventory.push({
      assembly_id: aid,
      location_id: loc,
      previous: current,
      quantity,
      delta,
    });
  }
  if (Array.isArray(planned.relatedSets) && planned.relatedSets.length && typeof io.getRelated === 'function') {
    await io.getRelated(planned.relatedSets.map((s) => ({
      table: s.table,
      id: s.id,
      key: String(s.id || ''),
    })));
  }
  await io.setInventory(writes);
  if (Array.isArray(planned.relatedSets) && planned.relatedSets.length) {
    await io.setRelated(planned.relatedSets);
  }
  const payload = {
    id: op || null,
    duplicate: false,
    action: action || null,
    fingerprint: fp,
    inventory,
    extra: planned.extra || null,
    job_history_applied: Boolean(planned.relatedSets?.length),
    created_at: new Date().toISOString(),
  };
  if (op) await io.setOp(op, payload);
  return payload;
}

export async function applyStoreroomInventoryPlan(args) {
  const injected = getApplyStoreroomStockOpsAtomic(null);
  if (injected) {
    const result = await injected(args);
    if (result?.error) {
      const err = new Error(
        result.error.code === 'no-admin'
          ? 'Server Firestore Admin is not configured. Cannot mutate storeroom inventory.'
          : (result.error.message || 'Stock transaction failed'),
      );
      err.code = result.error.code;
      throw err;
    }
    return result?.data || result;
  }
  if (typeof window === 'undefined') {
    const fail = new Error(
      'Server inventory persistence is not configured. Cannot mutate storeroom inventory.',
    );
    fail.code = 'no-admin';
    throw fail;
  }
  const impl = (await import('../db/firestoreAdapter.js')).applyStoreroomStockOpsAtomic;
  const result = await impl(args);
  if (result?.error) {
    const err = new Error(result.error.message || 'Stock transaction failed');
    err.code = result.error.code;
    throw err;
  }
  return result?.data || result;
}
