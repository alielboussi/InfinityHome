/** Per-product reorder minimum on storeroom materials (`metadata.storeroom.min_qty`). */

export function parseStoreroomMinQty(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.floor(n);
}

export function parseStoreroomMinQtyFromAssembly(assembly) {
  const block = assembly?.metadata?.storeroom;
  if (!block || typeof block !== 'object') return 0;
  return parseStoreroomMinQty(block.min_qty);
}

export function isStoreroomLowStockAlerted(assembly) {
  return assembly?.metadata?.storeroom?.low_stock_alerted === true;
}

/**
 * Alert once when on-hand first reaches/falls to min. Restock above min clears the latch.
 * min_qty <= 0 means no rule.
 */
export function storeroomLowStockShouldAlert({ minQty, onHand, alreadyAlerted }) {
  const min = parseStoreroomMinQty(minQty);
  const qty = Math.max(0, Number(onHand) || 0);
  if (min <= 0) return false;
  if (qty > min) return false;
  if (alreadyAlerted) return false;
  return true;
}

export function storeroomLowStockShouldClear({ minQty, onHand, alreadyAlerted }) {
  const min = parseStoreroomMinQty(minQty);
  const qty = Math.max(0, Number(onHand) || 0);
  return Boolean(alreadyAlerted && (min <= 0 || qty > min));
}

export function buildStoreroomLowStockMessage({
  name,
  sku,
  onHand,
  minQty,
  uom,
}) {
  const lines = [
    'Storeroom low stock',
    `Product: ${String(name || '').trim() || '—'}`,
    `SKU: ${String(sku || '').trim() || '—'}`,
    `On hand: ${Math.max(0, Number(onHand) || 0)} (min ${parseStoreroomMinQty(minQty)})`,
  ];
  const unit = String(uom || '').trim();
  if (unit) lines.push(`UOM: ${unit}`);
  return lines.join('\n');
}

export function isWhatsAppPersonalRecipient(raw) {
  const to = String(raw || '').trim();
  if (!to) return false;
  if (/@g\.us$/i.test(to)) return false;
  return true;
}
