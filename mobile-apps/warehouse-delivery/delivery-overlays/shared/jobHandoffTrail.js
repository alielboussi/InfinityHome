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

export function reconstructHandoffTrail(opts = {}) {
  const stored = normalizeHandoffTrail(opts.storedTrail);
  const steps = [];
  const push = (key, alias) => {
    const name = cleanAlias(alias);
    if (!name) return;
    if (steps.some((row) => row.key === key && row.alias.toLowerCase() === name.toLowerCase())) return;
    steps.push({ key, alias: name });
  };

  const department = String(opts.department || '').toLowerCase();
  const sender = cleanAlias(opts.sentByAlias);
  const accepted = cleanAlias(opts.acceptedByAlias);
  const origin = sender || (department !== 'painting' ? accepted : '');
  const queued = cleanAlias(opts.queuedByAlias);
  const painter = cleanAlias(opts.paintingAcceptedAlias)
    || (department === 'painting' && accepted && sender && accepted.toLowerCase() !== sender.toLowerCase()
      ? accepted
      : '')
    || (queued && sender && queued.toLowerCase() !== sender.toLowerCase() ? queued : '');

  if (origin) push('received_accepted', origin);
  else if (accepted) push('received_accepted', accepted);

  const wentThroughPainting = department === 'painting'
    || Boolean(painter)
    || Boolean(sender && (opts.paintingAcceptedAlias || queued));
  if (wentThroughPainting) {
    if (sender || origin) push('sent_to_painting', sender || origin);
    if (painter) push('painting_accepted', painter);
    else if (department === 'painting' && accepted) push('painting_accepted', accepted);
  }

  if (queued) push('sent_to_delivery', queued);

  const stage = String(opts.adminStage || '').toLowerCase();
  if (opts.driverName && (stage === 'collected_by_driver' || stage === 'delivery_completed' || opts.deliveredByAlias)) {
    push('collected_by_driver', opts.driverName);
  }
  if (opts.deliveredByAlias || stage === 'delivery_completed') {
    push('delivered', opts.deliveredByAlias || opts.driverName);
  }

  if (stored.length) {
    const keys = new Set(stored.map((row) => row.key));
    return [...stored, ...steps.filter((row) => !keys.has(row.key))];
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
  return fallback[step.key] || alias;
}
