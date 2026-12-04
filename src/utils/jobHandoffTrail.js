/** Shared order handoff trail — aliases from first accept through delivery. */

export const HANDOFF_EVENT = {
  RECEIVED_ACCEPTED: 'received_accepted',
  SENT_TO_PAINTING: 'sent_to_painting',
  PAINTING_ACCEPTED: 'painting_accepted',
  SENT_TO_DELIVERY: 'sent_to_delivery',
  COLLECTED: 'collected_by_driver',
  DELIVERED: 'delivered',
};

function cleanAlias(value) {
  return String(value || '').trim();
}

function cleanStep(step) {
  if (!step || typeof step !== 'object') return null;
  const key = String(step.key || '').trim();
  const alias = cleanAlias(step.alias);
  if (!key || !alias) return null;
  return {
    key,
    alias,
    at: step.at || null,
  };
}

export function normalizeHandoffTrail(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const row of raw) {
    const step = cleanStep(row);
    if (!step) continue;
    const id = `${step.key}:${step.alias.toLowerCase()}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(step);
  }
  return out;
}

export function appendHandoffTrail(existing, key, alias, at = new Date().toISOString()) {
  const prev = normalizeHandoffTrail(existing);
  const step = cleanStep({ key, alias, at });
  if (!step) return prev;
  if (prev.some((row) => row.key === step.key && row.alias.toLowerCase() === step.alias.toLowerCase())) {
    return prev;
  }
  return [...prev, step];
}

export function reconstructHandoffTrail({
  department = '',
  storedTrail = [],
  sentByAlias = '',
  acceptedByAlias = '',
  paintingAcceptedAlias = '',
  queuedByAlias = '',
  driverName = '',
  deliveredByAlias = '',
  adminStage = '',
} = {}) {
  const stored = normalizeHandoffTrail(storedTrail);
  const steps = [];
  const push = (key, alias) => {
    const name = cleanAlias(alias);
    if (!name) return;
    if (steps.some((row) => row.key === key && row.alias.toLowerCase() === name.toLowerCase())) return;
    steps.push({ key, alias: name });
  };

  const dept = String(department || '').toLowerCase();
  const sender = cleanAlias(sentByAlias);
  const accepted = cleanAlias(acceptedByAlias);
  const origin = sender || (dept !== 'painting' ? accepted : '');
  const painter = cleanAlias(paintingAcceptedAlias)
    || (dept === 'painting' && accepted && sender && accepted.toLowerCase() !== sender.toLowerCase()
      ? accepted
      : '')
    || (cleanAlias(queuedByAlias) && sender
      && cleanAlias(queuedByAlias).toLowerCase() !== sender.toLowerCase()
      ? queuedByAlias
      : '');

  if (origin) push(HANDOFF_EVENT.RECEIVED_ACCEPTED, origin);
  else if (accepted) push(HANDOFF_EVENT.RECEIVED_ACCEPTED, accepted);

  const wentThroughPainting = dept === 'painting'
    || Boolean(painter)
    || Boolean(sender && (paintingAcceptedAlias || queuedByAlias));
  if (wentThroughPainting) {
    if (sender || origin) push(HANDOFF_EVENT.SENT_TO_PAINTING, sender || origin);
    if (painter) push(HANDOFF_EVENT.PAINTING_ACCEPTED, painter);
    else if (dept === 'painting' && accepted) push(HANDOFF_EVENT.PAINTING_ACCEPTED, accepted);
  }

  if (queuedByAlias) push(HANDOFF_EVENT.SENT_TO_DELIVERY, queuedByAlias);

  const stage = String(adminStage || '').toLowerCase();
  if (driverName && (stage === 'collected_by_driver' || stage === 'delivery_completed' || deliveredByAlias)) {
    push(HANDOFF_EVENT.COLLECTED, driverName);
  }
  if (deliveredByAlias || stage === 'delivery_completed') {
    push(HANDOFF_EVENT.DELIVERED, deliveredByAlias || driverName);
  }

  if (stored.length) {
    const keys = new Set(stored.map((row) => row.key));
    const extra = steps.filter((row) => !keys.has(row.key));
    return [...stored, ...extra];
  }
  return steps;
}

export function formatHandoffTrailLine(step, tUi, locale) {
  const alias = cleanAlias(step?.alias);
  if (!alias) return '';
  const key = `handoff_${step.key}`;
  const template = typeof tUi === 'function' ? tUi(key, locale) : '';
  if (template && template !== key) return String(template).split('{alias}').join(alias);
  const fallback = {
    received_accepted: `${alias} received & accepted the order`,
    sent_to_painting: `${alias} sent the order for painting`,
    painting_accepted: `${alias} accepted the order for painting`,
    sent_to_delivery: `${alias} sent the order to the delivery queue`,
    collected_by_driver: `${alias} collected the order`,
    delivered: `${alias} delivered the order`,
  };
  return fallback[step.key] || `${alias}`;
}
