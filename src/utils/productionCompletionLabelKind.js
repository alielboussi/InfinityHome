/** Authoritative production-completion label kinds (ZEBRA_PRODUCTION_LABEL_INTEGRATION). */

export const PRODUCTION_COMPLETION_LABEL_KIND = Object.freeze({
  CUSTOMER_PAINTING: 'customer_painting',
  CUSTOMER_DELIVERY: 'customer_delivery',
  TEMP_CUSTOMER_FLOOR1: 'temp_customer_floor1',
  PERMANENT_FLOOR1: 'permanent_floor1',
});

export function resolveProductionCompletionLabelKind({
  destination,
  customerOrder = false,
  showroomOrder = false,
  tempFloor1 = false,
} = {}) {
  const dest = String(destination || '').trim().toLowerCase();
  if (tempFloor1 || (dest === 'floor1' && customerOrder && !showroomOrder)) {
    return PRODUCTION_COMPLETION_LABEL_KIND.TEMP_CUSTOMER_FLOOR1;
  }
  if (dest === 'floor1' || dest === 'floor1_stock' || dest === 'labels') {
    return PRODUCTION_COMPLETION_LABEL_KIND.PERMANENT_FLOOR1;
  }
  if (dest === 'painting' || dest === 'paint') {
    return PRODUCTION_COMPLETION_LABEL_KIND.CUSTOMER_PAINTING;
  }
  if (dest === 'delivery' || dest === 'delivery_queue') {
    return PRODUCTION_COMPLETION_LABEL_KIND.CUSTOMER_DELIVERY;
  }
  return PRODUCTION_COMPLETION_LABEL_KIND.CUSTOMER_DELIVERY;
}

export function productionLabelDestinationBanner(kind) {
  const k = String(kind || '').trim().toLowerCase();
  if (k === PRODUCTION_COMPLETION_LABEL_KIND.CUSTOMER_PAINTING) {
    return 'PAINTING QUEUE';
  }
  if (k === PRODUCTION_COMPLETION_LABEL_KIND.CUSTOMER_DELIVERY) {
    return 'DELIVERY QUEUE';
  }
  if (k === PRODUCTION_COMPLETION_LABEL_KIND.TEMP_CUSTOMER_FLOOR1) {
    return 'FLOOR 1 — TEMP CUSTOMER';
  }
  if (k === PRODUCTION_COMPLETION_LABEL_KIND.PERMANENT_FLOOR1) {
    return 'WAREHOUSE FLOOR 1';
  }
  return '';
}