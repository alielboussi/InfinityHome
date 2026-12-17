/** Canonical aluminum measurement math. Store mm; display m² with 3 decimals. */

export const UNIT_TO_MM = Object.freeze({ mm: 1, cm: 10, m: 1000 });
export const MEASUREMENT_UNITS = Object.freeze(['mm', 'cm', 'm']);

export function normalizeMeasurementUnit(raw, fallback = 'mm') {
  const v = String(raw || '').trim().toLowerCase();
  if (v === 'mm' || v === 'cm' || v === 'm') return v;
  return fallback;
}

export function toMillimeters(value, unit) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error('Dimension must be a positive finite number.');
  }
  const u = normalizeMeasurementUnit(unit);
  return n * UNIT_TO_MM[u];
}

export function convertMeasurement(value, fromUnit, toUnit) {
  const mm = toMillimeters(value, fromUnit);
  const to = normalizeMeasurementUnit(toUnit);
  return mm / UNIT_TO_MM[to];
}

export function formatAreaM2(areaM2) {
  const n = Number(areaM2);
  if (!Number.isFinite(n)) return '0.000';
  return n.toFixed(3);
}

export function rectangleAreaM2(width, widthUnit, height, heightUnit) {
  const widthMm = toMillimeters(width, widthUnit);
  const heightMm = toMillimeters(height, heightUnit);
  return (widthMm * heightMm) / 1_000_000;
}

export function sectionTotalM2({
  width,
  widthUnit,
  height,
  heightUnit,
  quantity = 1,
  deductionAreaM2 = 0,
} = {}) {
  const qty = Math.floor(Number(quantity) || 0);
  if (!Number.isFinite(qty) || qty < 1) {
    throw new Error('Section quantity must be a positive integer.');
  }
  const gross = rectangleAreaM2(width, widthUnit, height, heightUnit);
  const deduct = Math.max(0, Number(deductionAreaM2) || 0);
  const net = gross - deduct;
  if (net < 0) throw new Error('Net area cannot be negative.');
  return {
    grossAreaM2: gross,
    deductionAreaM2: deduct,
    netAreaM2: net,
    sectionTotalM2: net * qty,
    quantity: qty,
  };
}

export function projectTotalM2(sections = []) {
  let total = 0;
  for (const section of sections) {
    const row = sectionTotalM2(section);
    total += row.sectionTotalM2;
  }
  return total;
}

export function formatDimensionLabel(value, unit, displayUnit = 'original') {
  const orig = normalizeMeasurementUnit(unit);
  if (displayUnit === 'original' || !displayUnit) {
    return `${value} ${orig}`;
  }
  const shown = convertMeasurement(value, orig, displayUnit);
  const rounded = Number(shown.toPrecision(12));
  const text = String(rounded).replace(/\.?0+$/, '');
  return `${text} ${normalizeMeasurementUnit(displayUnit)}`;
}
