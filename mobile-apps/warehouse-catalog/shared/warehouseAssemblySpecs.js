/** L × W × H (cm) + total m³ — matches src/utils/warehouseAssemblySpecs.js (web catalog). */

import { farmDimensionVolumeQty } from './farmBoxStock.js';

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

function numOrEmpty(value) {
  if (value == null || value === '') return '';
  const n = Number(value);
  return Number.isFinite(n) ? String(n) : '';
}

export function assemblyDimsDraftFromItem(item) {
  return {
    dim_length: numOrEmpty(item?.dim_length),
    dim_width: numOrEmpty(item?.dim_width),
    dim_height: numOrEmpty(item?.dim_height),
  };
}

export function assemblyUnitVolumeCm3(assembly) {
  const l = Number(assembly?.dim_length);
  const w = Number(assembly?.dim_width);
  const h = Number(assembly?.dim_height);
  if (!Number.isFinite(l) || !Number.isFinite(w) || !Number.isFinite(h)) return null;
  if (l <= 0 || w <= 0 || h <= 0) return null;
  const vol = l * w * h;
  return Number.isFinite(vol) ? vol : null;
}

export function assemblyVolumeM3(assembly, stockQty) {
  const cm3 = assemblyUnitVolumeCm3(assembly);
  if (cm3 == null) return null;
  const n = Number(stockQty);
  const qty = Number.isFinite(n) && n > 0 ? n : 0;
  return (cm3 * qty) / 1_000_000;
}

export function formatAssemblyVolumeAmount(assembly, stockQty) {
  const m3 = assemblyVolumeM3(assembly, stockQty);
  if (m3 == null) return null;
  return m3.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

export function formatAssemblyVolumeLine(assembly, stockQty) {
  const amount = formatAssemblyVolumeAmount(assembly, stockQty);
  if (amount == null) return '';
  return `${amount} m³`;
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

/** Boxed farm / Floor 1 / Floor 2: L×W×H × boxes when pcs/box applies. */
export function warehouseDimensionVolumeQty(assembly, storedQty, peers = []) {
  return farmDimensionVolumeQty(assembly, storedQty, peers);
}
