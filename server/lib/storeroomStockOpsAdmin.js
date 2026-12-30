import { getFirestore, docIdForRow } from './firestoreDb.js';
import {
  executeStockOpTransaction,
  stockKey,
} from '../../src/utils/storeroomInventoryAtomic.js';

export function isServerFirestoreAvailable() {
  try {
    return Boolean(getFirestore());
  } catch {
    return false;
  }
}

export async function applyStoreroomStockOpsAtomicAdmin(args = {}) {
  const db = getFirestore();
  if (!db) {
    return { data: null, error: { message: 'Server Firestore is not configured', code: 'no-admin' } };
  }
  if (typeof args.compute !== 'function') {
    return { data: null, error: { message: 'Stock compute function is required', code: 'invalid' } };
  }
  try {
    const result = await db.runTransaction(async (tx) => {
      const io = {
        async getOp(id) {
          const snap = await tx.get(db.collection('warehouse_stock_operations').doc(id));
          return snap.exists ? snap.data() : null;
        },
        async setOp(id, payload) {
          tx.set(db.collection('warehouse_stock_operations').doc(id), payload);
        },
        async getQtyMap(keys) {
          const qtyMap = new Map();
          for (const k of keys || []) {
            const aid = String(k.assemblyId || k.assembly_id || '').trim();
            const loc = String(k.locationId || k.location_id || '').trim();
            if (!aid || !loc) continue;
            const docId = docIdForRow('warehouse_assembly_inventory', { assembly_id: aid, location_id: loc });
            const snap = await tx.get(db.collection('warehouse_assembly_inventory').doc(docId));
            const data = snap.exists ? snap.data() : null;
            qtyMap.set(stockKey(aid, loc), Math.max(0, Number(data?.quantity) || 0));
            if (!io.inventoryMeta) io.inventoryMeta = new Map();
            io.inventoryMeta.set(stockKey(aid, loc), {
              inventory_revision: Number(data?.inventory_revision) || 0,
              physical_occupancy: data?.physical_occupancy || null,
            });
          }
          return qtyMap;
        },
        async setInventory(writes) {
          const now = new Date().toISOString();
          for (const w of writes || []) {
            const docId = docIdForRow('warehouse_assembly_inventory', {
              assembly_id: w.assemblyId,
              location_id: w.locationId,
            });
            const occupancy = w.physical_occupancy && typeof w.physical_occupancy === 'object'
              ? w.physical_occupancy
              : { invalidated: true, inventory_revision: w.inventory_revision || 0, base_qty: w.quantity };
            tx.set(db.collection('warehouse_assembly_inventory').doc(docId), {
              id: docId,
              assembly_id: w.assemblyId,
              location_id: w.locationId,
              quantity: w.quantity,
              inventory_revision: w.inventory_revision || 0,
              physical_occupancy: occupancy,
              storeroom_material: true,
              updated_at: now,
              ...(w.reason ? { last_stock_reason: String(w.reason).trim() } : {}),
            }, { merge: true });
          }
        },
        async getRelated(gets) {
          const related = {};
          for (const g of gets || []) {
            const id = String(g.id || '').trim();
            const table = String(g.table || '').trim();
            if (!id || !table) continue;
            const ref = db.collection(table).doc(id);
            const snap = await tx.get(ref);
            related[g.key || id] = { ref, id, table, data: snap.exists ? { id, ...snap.data() } : null };
          }
          return related;
        },
        async setRelated(sets) {
          const now = new Date().toISOString();
          for (const s of sets || []) {
            const table = String(s.table || '').trim();
            const id = String(s.id || '').trim();
            if (!table || !id || !s.data) continue;
            tx.set(db.collection(table).doc(id), { ...s.data, updated_at: now }, { merge: true });
          }
        },
      };
      return executeStockOpTransaction(io, args);
    });
    return { data: result, error: null };
  } catch (err) {
    return { data: null, error: { message: err?.message || String(err), code: err?.code || 'firestore' } };
  }
}

export async function createDocIfAbsentAdmin(table, id, data) {
  const db = getFirestore();
  const docId = String(id || '').trim();
  if (!db) return { data: null, error: { message: 'Server Firestore is not configured', code: 'no-admin' } };
  if (!docId) return { data: null, error: { message: 'Document id is required', code: 'invalid' } };
  try {
    await db.runTransaction(async (tx) => {
      const ref = db.collection(table).doc(docId);
      const snap = await tx.get(ref);
      if (snap.exists) {
        const err = new Error('ALREADY_EXISTS');
        err.code = 'already-exists';
        throw err;
      }
      tx.set(ref, { id: docId, ...data });
    });
    return { data: { id: docId, ...data }, error: null };
  } catch (err) {
    return { data: null, error: { message: err?.message || String(err), code: err?.code || 'firestore' } };
  }
}

export async function applyOpeningInventoryIfSafeAdmin({
  assemblyId,
  locationId,
  quantity,
  operationId,
  occupancy,
} = {}) {
  const { decideOpeningInventoryWrite } = await import('../../src/utils/warehouseProductGroups.js');
  const db = getFirestore();
  const aid = String(assemblyId || '').trim();
  const loc = String(locationId || '').trim();
  if (!db) return { data: null, error: { message: 'Server Firestore is not configured', code: 'no-admin' } };
  if (!aid || !loc) {
    return { data: null, error: { message: 'Product and location are required', code: 'invalid' } };
  }
  const docId = docIdForRow('warehouse_assembly_inventory', { assembly_id: aid, location_id: loc });
  try {
    const result = await db.runTransaction(async (tx) => {
      const ref = db.collection('warehouse_assembly_inventory').doc(docId);
      const snap = await tx.get(ref);
      const existing = snap.exists ? { id: snap.id, ...snap.data() } : null;
      const decision = decideOpeningInventoryWrite(existing, {
        assemblyId: aid,
        locationId: loc,
        quantity,
        operationId,
        occupancy,
      });
      if (decision.action === 'skip') return { skipped: true };
      if (decision.action === 'conflict') {
        const err = new Error(decision.message);
        err.code = 'opening-stock-conflict';
        err.currentQty = decision.currentQty;
        throw err;
      }
      tx.set(ref, { id: docId, ...decision.row, storeroom_material: true }, { merge: true });
      return { skipped: false, wrote: true };
    });
    return { data: result, error: null };
  } catch (err) {
    return { data: null, error: { message: err?.message || String(err), code: err?.code || 'firestore' } };
  }
}
