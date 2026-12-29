export function normalizePalletLocationNumber(raw) {
  return String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 48);
}

export function readPalletLocationNumber(assembly) {
  const meta = assembly?.metadata && typeof assembly.metadata === 'object' ? assembly.metadata : {};
  return normalizePalletLocationNumber(
    assembly?.pallet_location_number
    || meta.pallet_location_number
    || meta.pallet_location
    || meta.palletLocationNumber
    || '',
  );
}
