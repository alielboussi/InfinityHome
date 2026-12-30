export function assertStoreroomReceiveOrCorrectAccess({
  correct = false,
  delta,
  quantity,
  canReceive = false,
  canCorrect = false,
  reason = '',
} = {}) {
  const isCorrect = correct === true;
  if (isCorrect) {
    if (!canCorrect) {
      const err = new Error('Storeroom stock correction is disabled for your account in User Access.');
      err.status = 403;
      throw err;
    }
    if (!String(reason || '').trim()) {
      throw new Error('A reason is required for stock corrections.');
    }
    if (quantity === '' || quantity == null) {
      throw new Error('Correction quantity is required.');
    }
    const qty = Number(quantity);
    if (!Number.isFinite(qty)) {
      throw new Error('Correction quantity is invalid.');
    }
    if (qty < 0) {
      throw new Error('Correction quantity cannot be negative.');
    }
    return 'correct';
  }
  const d = Number(delta);
  if (!Number.isFinite(d) || d === 0) {
    throw new Error('Enter a quantity greater than zero to receive stock.');
  }
  if (d < 0) {
    const err = new Error('Receiving stock cannot reduce quantity. Use stock correction.');
    err.status = 403;
    throw err;
  }
  if (!canReceive) {
    const err = new Error('Storeroom stock receiving is disabled for your account in User Access.');
    err.status = 403;
    throw err;
  }
  return 'receive';
}
