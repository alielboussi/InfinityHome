/** Display / parse warehouse product specs on list cards. */

/** True when L/W/H exist on the assembly (Floor 1 / warehouse products list). */
export function assemblyHasDimensions(assembly) {
  return [assembly?.dim_length, assembly?.dim_width, assembly?.dim_height].some(
    (v) => v != null && v !== '' && Number.isFinite(Number(v)),
  );
}

export function formatAssemblyDimensions(assembly) {
  const l = assembly?.dim_length;
  const w = assembly?.dim_width;
  const h = assembly?.dim_height;
  const hasAny = [l, w, h].some((v) => v != null && v !== '' && Number.isFinite(Number(v)));
  if (!hasAny) return '';
  const fmt = (v) => {
    if (v == null || v === '') return '—';
    const n = Number(v);
    return Number.isFinite(n) ? String(n) : '—';
  };
  return `${fmt(l)} × ${fmt(w)} × ${fmt(h)} cm`;
}

/** On-hand qty used for total volume. Missing/invalid → 0 (no silent unit volume). */
export function assemblyStockQty(stockQty) {
  const n = Number(stockQty);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return n;
}

/** Volume in cm³ from length × width × height (all in cm) for one unit. */
export function assemblyUnitVolumeCm3(assembly) {
  const l = Number(assembly?.dim_length);
  const w = Number(assembly?.dim_width);
  const h = Number(assembly?.dim_height);
  if (!Number.isFinite(l) || !Number.isFinite(w) || !Number.isFinite(h)) return null;
  if (l <= 0 || w <= 0 || h <= 0) return null;
  const vol = l * w * h;
  return Number.isFinite(vol) ? vol : null;
}

/** @deprecated unit volume; prefer assemblyUnitVolumeCm3 */
export function assemblyVolumeCm3(assembly) {
  return assemblyUnitVolumeCm3(assembly);
}

/** Total volume in m³: L×W×H (cm) × qty in stock ÷ 1,000,000. */
export function assemblyVolumeM3(assembly, stockQty) {
  const cm3 = assemblyUnitVolumeCm3(assembly);
  if (cm3 == null) return null;
  return (cm3 * assemblyStockQty(stockQty)) / 1_000_000;
}

/** Formatted numeric amount in cubic metres (no unit suffix). Total = unit × stock qty. */
export function formatAssemblyVolumeAmount(assembly, stockQty) {
  const m3 = assemblyVolumeM3(assembly, stockQty);
  if (m3 == null) return null;
  return m3.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

export function formatAssemblyVolume(assembly, stockQty) {
  const display = formatAssemblyVolumeAmount(assembly, stockQty);
  if (display == null) return '';
  return `${display} m³`;
}

export function productGridDimensionLabel(dimsText) {
  const d = String(dimsText || '').trim();
  if (!d) return 'Dimension: —';
  if (/^dimension/i.test(d)) return d;
  return `Dimension: ${d}`;
}

export function productGridVolumeLabel(volumeText) {
  const raw = String(volumeText || '').trim();
  if (!raw) return 'Total m³: —';
  if (/^total m/i.test(raw)) return raw;
  const num = raw.replace(/\s*m³\s*$/i, '').trim();
  return `Total m³: ${num || '—'}`;
}
