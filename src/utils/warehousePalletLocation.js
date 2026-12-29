/** Warehouse Floor 1 pallet / bay id stored on assembly metadata. */

export function normalizePalletLocationNumber(raw) {
  return String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 48);
}

export function readPalletLocationNumber(assembly) {
  const meta = assembly?.metadata && typeof assembly.metadata === 'object' ? assembly.metadata : {};
  return normalizePalletLocationNumber(
    meta.pallet_location_number
    || meta.pallet_location
    || meta.palletLocationNumber
    || '',
  );
}

export function withPalletLocationMetadata(existing, palletLocationNumber) {
  const prev = existing && typeof existing === 'object' ? { ...existing } : {};
  const next = normalizePalletLocationNumber(palletLocationNumber);
  if (next) prev.pallet_location_number = next;
  else delete prev.pallet_location_number;
  return prev;
}
