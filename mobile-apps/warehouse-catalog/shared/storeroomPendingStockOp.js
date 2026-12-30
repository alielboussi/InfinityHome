import { uuid as newUuid } from './uuid.js';

/** Unique ID for one intentional stock submission. Retry reuses; a new payload gets a new ID. */
export function createStoreroomStockOpId() {
  return `stockop_${newUuid()}`;
}

export function storeroomStockDraftKey(kind, assemblyId, locationId) {
  return `${String(kind || '')}:${String(assemblyId || '')}:${String(locationId || '')}`;
}

export function fingerprintStockOpPayload(payload = {}) {
  return JSON.stringify({
    boxes: payload.boxes ?? null,
    packets: payload.packets ?? null,
    loose: payload.loose ?? null,
    quantity: payload.quantity ?? null,
    correct: payload.correct === true,
    expected: payload.expected_quantity ?? payload.expected ?? null,
  });
}

/**
 * @param {Record<string, { id: string, payloadFp: string }>} store
 * @returns {string} operation id
 */
export function takePendingStockOp(store, draftKey, payloadFp) {
  const key = String(draftKey || '');
  const fp = String(payloadFp || '');
  const existing = store && store[key];
  if (existing?.id && existing.payloadFp === fp) return existing.id;
  const id = createStoreroomStockOpId();
  if (store) store[key] = { id, payloadFp: fp };
  return id;
}

export function clearPendingStockOp(store, draftKey) {
  if (store && draftKey) delete store[draftKey];
}
