/** Display / parse warehouse product specs on list cards. */

import { packagingFromAssembly, packagingIsEnabled } from './storeroomPackaging.js';
import { occupiedVolumeForAssembly } from './storeroomVolume.js';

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

function positiveDim(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

/** Volume in cm³ from length × width × height (all in cm) for one unit. */
export function assemblyUnitVolumeCm3(assembly) {
  const l = positiveDim(assembly?.dim_length);
  const w = positiveDim(assembly?.dim_width);
  const h = positiveDim(assembly?.dim_height);
  if (l == null || w == null || h == null) return null;
  const vol = l * w * h;
  return Number.isFinite(vol) ? vol : null;
}

/** Area in cm² from L × W (cm). Height is not required. */
export function assemblyUnitAreaCm2(assembly) {
  const l = positiveDim(assembly?.dim_length);
  const w = positiveDim(assembly?.dim_width);
  if (l == null || w == null) return null;
  const area = l * w;
  return Number.isFinite(area) ? area : null;
}

/** Total area in m²: L×W (cm) × qty ÷ 10,000. */
export function assemblyAreaM2(assembly, stockQty) {
  const cm2 = assemblyUnitAreaCm2(assembly);
  if (cm2 == null) return null;
  const area = (cm2 * assemblyStockQty(stockQty)) / 10_000;
  return Number.isFinite(area) ? area : null;
}

/** Occupancy in m³ (L×W×H, or L×W with 1 m height when H is omitted). */
export function assemblySpaceMeasure(assembly, stockQty) {
  const m3 = assemblyVolumeM3(assembly, stockQty);
  if (m3 != null) return { unit: 'm3', value: m3 };
  return null;
}

export function addAssemblySpaceToTotals(vol, assembly, stockQty) {
  const next = vol || { stockM3: 0, stockM2: 0, linesWithVolume: 0, linesMissingDims: 0 };
  if (next.stockM2 == null) next.stockM2 = 0;
  const pkg = packagingFromAssembly(assembly);
  if (packagingIsEnabled(pkg) && (pkg.levels || []).length) {
    const result = occupiedVolumeForAssembly(assembly, stockQty);
    if (result.occupiedM3 > 0) {
      next.stockM3 += result.occupiedM3;
      next.linesWithVolume += 1;
    }
    if (!result.complete) next.linesMissingDims += 1;
    return next;
  }
  const space = assemblySpaceMeasure(assembly, stockQty);
  if (!space) {
    next.linesMissingDims += 1;
    return next;
  }
  next.stockM3 += space.value;
  next.linesWithVolume += 1;
  return next;
}

/** @deprecated unit volume; prefer assemblyUnitVolumeCm3 */
export function assemblyVolumeCm3(assembly) {
  return assemblyUnitVolumeCm3(assembly);
}

/** Total volume in m³: L×W×H (cm) × qty ÷ 1,000,000. L×W only uses 1 m height (= area in m² as m³). */
export function assemblyVolumeM3(assembly, stockQty) {
  const cm3 = assemblyUnitVolumeCm3(assembly);
  if (cm3 != null) {
    return (cm3 * assemblyStockQty(stockQty)) / 1_000_000;
  }
  const m2 = assemblyAreaM2(assembly, stockQty);
  return m2;
}

function formatSpaceNumber(value) {
  return Number(value).toLocaleString('en-US', { maximumFractionDigits: 2 });
}

/** Formatted numeric amount (no unit suffix). Prefers m³, then m² from L×W. */
export function formatAssemblyVolumeAmount(assembly, stockQty) {
  const space = assemblySpaceMeasure(assembly, stockQty);
  if (!space) return null;
  return formatSpaceNumber(space.value);
}

export function formatAssemblyVolume(assembly, stockQty) {
  const space = assemblySpaceMeasure(assembly, stockQty);
  if (!space) return '';
  return `${formatSpaceNumber(space.value)} m³`;
}

export function formatAssemblyVolumeLine(assembly, stockQty) {
  return formatAssemblyVolume(assembly, stockQty);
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
  const num = raw.replace(/\s*m[³²2]\s*$/i, '').trim();
  if (/\bm²\b|\bm2\b/i.test(raw)) return `Total m²: ${num || '—'}`;
  return `Total m³: ${num || '—'}`;
}
