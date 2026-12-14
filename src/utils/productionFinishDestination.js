/** Central production product completion destinations (PRODUCTION_WORKFLOW_REFACTOR). */

export const PRODUCTION_ROUTE = Object.freeze({
  CARPENTRY: 'carpentry',
  UPHOLSTERY: 'upholstery',
  PAINTING: 'painting',
  ALUMINUM: 'aluminum',
});

export const FINISH_DESTINATION = Object.freeze({
  PAINTING: 'painting',
  DELIVERY: 'delivery',
  FLOOR1: 'floor1',
  FLOOR2: 'floor2',
  LABELS: 'labels',
});

const CARPENTRY_ALLOWED = new Set([FINISH_DESTINATION.PAINTING, FINISH_DESTINATION.DELIVERY, FINISH_DESTINATION.LABELS]);
const UPHOLSTERY_ALLOWED = new Set([FINISH_DESTINATION.FLOOR1, FINISH_DESTINATION.DELIVERY]);
const PAINTING_ALLOWED = new Set([FINISH_DESTINATION.FLOOR1, FINISH_DESTINATION.DELIVERY]);

export function normalizeProductionFinishDestination(raw, { sendToPainting = false } = {}) {
  if (sendToPainting) return FINISH_DESTINATION.PAINTING;
  const v = String(raw || '').trim().toLowerCase();
  if (!v) return FINISH_DESTINATION.DELIVERY;
  if (v === 'delivery' || v === 'delivery_queue' || v === 'delivery-queue' || v === 'queue') {
    return FINISH_DESTINATION.DELIVERY;
  }
  if (v === 'painting' || v === 'paint') return FINISH_DESTINATION.PAINTING;
  if (v === 'floor1' || v === 'floor_1' || v === 'warehouse_floor_1' || v === 'storage') {
    return FINISH_DESTINATION.FLOOR1;
  }
  if (v === 'floor2' || v === 'floor_2' || v === 'warehouse_floor_2' || v === 'wip') {
    return FINISH_DESTINATION.FLOOR2;
  }
  if (v === 'labels' || v === 'label' || v === 'print_labels' || v === 'print-label') {
    return FINISH_DESTINATION.LABELS;
  }
  return v;
}

export function normalizeProductionHandoffTarget(raw) {
  const v = String(raw || '').trim().toLowerCase();
  if (v === 'delivery' || v === 'delivery_queue') return FINISH_DESTINATION.DELIVERY;
  if (v === 'painting') return FINISH_DESTINATION.PAINTING;
  if (v === 'floor1' || v === 'floor_1') return FINISH_DESTINATION.FLOOR1;
  return v;
}

export function allowedFinishDestinationsForRoute(route) {
  const r = String(route || '').trim().toLowerCase();
  if (r === PRODUCTION_ROUTE.CARPENTRY) return [...CARPENTRY_ALLOWED];
  if (r === PRODUCTION_ROUTE.UPHOLSTERY) return [...UPHOLSTERY_ALLOWED];
  if (r === PRODUCTION_ROUTE.PAINTING) return [...PAINTING_ALLOWED];
  return [];
}

export function isProductionFinishDestinationAllowed(route, destination, options = {}) {
  const r = String(route || '').trim().toLowerCase();
  const dest = normalizeProductionFinishDestination(destination, options);
  if (r === PRODUCTION_ROUTE.CARPENTRY) return CARPENTRY_ALLOWED.has(dest);
  if (r === PRODUCTION_ROUTE.UPHOLSTERY) return UPHOLSTERY_ALLOWED.has(dest);
  if (r === PRODUCTION_ROUTE.PAINTING) return PAINTING_ALLOWED.has(dest);
  return false;
}

export function assertProductionFinishDestinationAllowed(route, destination, options = {}) {
  const r = String(route || '').trim().toLowerCase();
  const dest = normalizeProductionFinishDestination(destination, options);
  if (!isProductionFinishDestinationAllowed(r, dest, options)) {
    const label = dest || String(destination || '').trim() || 'destination';
    throw new Error(`${label} is not a permitted completion destination for ${r || 'this'} workshop.`);
  }
  return dest;
}

export function assertProductionHandoffTargetAllowed(route, target) {
  const r = String(route || '').trim().toLowerCase();
  const t = normalizeProductionHandoffTarget(target);
  if (r === PRODUCTION_ROUTE.CARPENTRY) {
    if (t === FINISH_DESTINATION.PAINTING || t === FINISH_DESTINATION.DELIVERY) return t;
    throw new Error('Carpentry completions may only go to Painting or Delivery Queue.');
  }
  if (r === PRODUCTION_ROUTE.UPHOLSTERY) {
    if (t === FINISH_DESTINATION.FLOOR1 || t === FINISH_DESTINATION.DELIVERY) return t;
    throw new Error('Upholstery completions may only go to Floor 1 storage or Delivery Queue.');
  }
  if (r === PRODUCTION_ROUTE.PAINTING) {
    if (t === FINISH_DESTINATION.FLOOR1 || t === FINISH_DESTINATION.DELIVERY) return t;
    throw new Error('Painting completions may only go to Floor 1 or Delivery Queue.');
  }
  throw new Error('Invalid production handoff for this workshop.');
}