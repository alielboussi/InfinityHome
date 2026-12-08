const PREFIX = 'ih-bulk-label-selected:';

export function readBulkLabelSelection(storageKey) {
  if (typeof sessionStorage === 'undefined') return new Set();
  try {
    const raw = sessionStorage.getItem(`${PREFIX}${storageKey}`);
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return new Set();
    return new Set(list.map((id) => String(id || '').trim()).filter(Boolean));
  } catch {
    return new Set();
  }
}

export function writeBulkLabelSelection(storageKey, selected) {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(
      `${PREFIX}${storageKey}`,
      JSON.stringify([...selected].map((id) => String(id))),
    );
  } catch {
    /* quota / private mode */
  }
}

export function addBulkLabelIds(prev, ids) {
  const next = new Set(prev);
  (ids || []).forEach((id) => {
    const key = String(id || '').trim();
    if (key) next.add(key);
  });
  return next;
}

export function removeBulkLabelIds(prev, ids) {
  const next = new Set(prev);
  (ids || []).forEach((id) => next.delete(String(id)));
  return next;
}
